package com.queuelite.service;

import com.queuelite.config.AppConfig;
import com.queuelite.exception.ApiException;
import com.queuelite.model.Clinic;
import com.queuelite.model.StaffSession;
import com.queuelite.model.StaffTeam;
import com.queuelite.repository.StaffRepository;
import com.queuelite.security.Scrypt;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** One owner configured outside the desk. Every account the desk creates is reception only. */
@Service
public class NamedAccess {
    public static final int IDLE_SECONDS = 900;
    private static final SecureRandom RANDOM = new SecureRandom();
    private final StaffRepository staffRepository;
    private final AppConfig config;
    private final ClinicService clinics;
    private final AuthService auth;
    private final Clock clock;
    private final StaffAudit audit;

    public NamedAccess(StaffRepository staffRepository, AppConfig config, ClinicService clinics,
                       AuthService auth, Clock clock, StaffAudit audit) {
        this.staffRepository = staffRepository;
        this.config = config;
        this.clinics = clinics;
        this.auth = auth;
        this.clock = clock;
        this.audit = audit;
    }

    public record Setup(String username, String code, OffsetDateTime expiresAt) {}
    public record Login(StaffSession staff, String cookie) {}

    private OffsetDateTime now() {
        return clock.instant().atOffset(ZoneOffset.UTC);
    }

    private static String random(int bytes) {
        byte[] value = new byte[bytes];
        RANDOM.nextBytes(value);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(value);
    }

    private byte[] digest(String cookie) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(config.sessionSecret().getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            String input = String.join("|", "staff-v1", config.managerId(), config.managerHash(), cookie);
            return mac.doFinal(input.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static ApiException invalid() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "Check your staff ID and credentials or ask the manager.");
    }

    private static boolean validId(String id) {
        return id != null && id.matches("[a-z][a-z0-9._-]{2,31}");
    }

    @Transactional
    public Login signIn(String id, String password, String code, boolean activate) {
        if (!config.namedAccess()) throw ApiException.notFound("Not found");
        if (!validId(id) || password == null || password.isBlank() || password.length() < 12
                || password.length() > 128) throw invalid();
        Clinic clinic = clinics.configured();
        boolean manager = id.equals(config.managerId());
        var entry = staffRepository.lockAccount(clinic.id(), id);
        if (manager && entry != null) throw invalid(); // a configuration change cannot promote an existing ID
        if (activate) {
            if (code == null || code.length() != 22 || manager) throw invalid();
            String setup = entry == null ? null : entry.setup();
            if (!verify(code, setup) || !entry.until().isAfter(now()) || code.equals(password)) throw invalid();
            staffRepository.activate(clinic.id(), id, Scrypt.hash(password));
        } else {
            String hash = manager ? config.managerHash() : entry == null ? null : entry.password();
            if (!verify(password, hash)) throw invalid();
        }

        String cookie = random(32);
        String role = manager ? "manager" : "reception";
        OffsetDateTime time = now();
        staffRepository.deleteExpiredSessions(clinic.id(), time);
        UUID session = staffRepository.createSession(clinic.id(), id, role, digest(cookie),
                time.plus(auth.sessionTtl()), time.plusSeconds(IDLE_SECONDS));
        StaffSession staff = new StaffSession(role, clinic.slug(), "named", id, session,
                Math.min(IDLE_SECONDS, auth.sessionTtl().toSeconds()));
        audit.event(clinic, staff, activate ? "activated" : "sign_in", null, null);
        return new Login(staff, cookie);
    }

    private boolean verify(String value, String hash) {
        // Spend the same scrypt work on an unknown or disabled username.
        return Scrypt.verify(value, hash == null ? config.managerHash() : hash, "staff") && hash != null;
    }

    public StaffSession readSession(String cookie) {
        if (!config.namedAccess() || cookie == null || !cookie.matches("[A-Za-z0-9_-]{43}")) return null;
        OffsetDateTime time = now();
        return staffRepository.findSession(config.clinicSlug(), digest(cookie), config.managerId(), time);
    }

    public long active(StaffSession staff) {
        OffsetDateTime time = now();
        OffsetDateTime until = staffRepository.extendSession(staff.sessionId(), time, time.plusSeconds(IDLE_SECONDS))
                .orElseThrow(StaffAudit::signedOut);
        return Duration.between(time, until).toSeconds();
    }

    @Transactional
    public void logout(String cookie, String expectedUser) {
        StaffSession staff = readSession(cookie);
        if (staff == null) return;
        if (expectedUser != null && !staff.username().equals(expectedUser)) throw StaffAudit.signedOut();
        if (staffRepository.deleteSession(staff.sessionId()))
            audit.event(clinics.configured(), staff, "sign_out", null, null);
    }

    @Transactional
    public Setup manage(Clinic clinic, String id, String action, Integer revision) {
        audit.requireManager();
        if (!validId(id) || id.equals(config.managerId()))
            throw ApiException.badRequest("Choose a unique staff ID starting with a lowercase letter.");
        boolean disable = "disable".equals(action);
        boolean create = "create".equals(action);
        if (!create && (!disable && !"reset".equals(action) || revision == null || revision < 0))
            throw ApiException.badRequest("Select an account and action.");
        String code = disable ? null : random(16);
        OffsetDateTime expiry = disable ? null : now().plusMinutes(15);
        String hash = disable ? null : Scrypt.hash(code);
        if (!staffRepository.saveSetup(clinic.id(), id, create, revision, hash, expiry))
            throw new ApiException(HttpStatus.CONFLICT, "Account exists or changed. Refresh the team list.");
        staffRepository.revokeSessions(clinic.id(), id);
        audit.recordAs(clinic, "account_" + action, null, id);
        return new Setup(id, code, expiry);
    }

    public StaffTeam team(Clinic clinic) {
        audit.requireManager();
        return new StaffTeam(staffRepository.accounts(clinic.id(), now()), staffRepository.events(clinic.id()));
    }
}
