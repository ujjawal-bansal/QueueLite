package com.queuelite.service;

import com.queuelite.config.AppConfig;
import com.queuelite.exception.ApiException;
import com.queuelite.model.Clinic;
import com.queuelite.model.StaffSession;
import com.queuelite.security.Scrypt;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** One owner configured outside the desk. Every account the desk creates is reception only. */
@Service
public class NamedAccess {
    public static final int IDLE_SECONDS = 900;
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JdbcClient db;
    private final AppConfig config;
    private final ClinicService clinics;
    private final AuthService auth;
    private final Clock clock;
    private final StaffAudit audit;

    public NamedAccess(JdbcClient db, AppConfig config, ClinicService clinics,
                       AuthService auth, Clock clock, StaffAudit audit) {
        this.db = db;
        this.config = config;
        this.clinics = clinics;
        this.auth = auth;
        this.clock = clock;
        this.audit = audit;
    }

    public record Account(String username, String state, int revision) {}
    public record Event(OffsetDateTime happenedAt, String actor, String role, String action,
                        String colleague, LocalDate tokenDay, Integer tokenNumber) {}
    public record Team(List<Account> accounts, List<Event> events) {}
    public record Setup(String username, String code, OffsetDateTime expiresAt) {}
    public record Login(StaffSession staff, String cookie) {}
    private record Access(String password, String setup, OffsetDateTime until) {}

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
        Access entry = db.sql("""
                select password_hash, setup_hash, setup_expires_at from staff_accounts
                where clinic_id=:clinic and username=:id for update
                """).param("clinic", clinic.id()).param("id", id)
                .query((rs, n) -> new Access(rs.getString(1), rs.getString(2),
                        rs.getObject(3, OffsetDateTime.class))).optional().orElse(null);
        if (manager && entry != null) throw invalid(); // a configuration change cannot promote an existing ID
        if (activate) {
            if (code == null || code.length() != 22 || manager) throw invalid();
            String setup = entry == null ? null : entry.setup();
            if (!verify(code, setup) || !entry.until().isAfter(now()) || code.equals(password)) throw invalid();
            db.sql("""
                    update staff_accounts set password_hash=:hash, setup_hash=null, setup_expires_at=null,
                    revision=revision+1 where clinic_id=:clinic and username=:id
                    """).param("hash", Scrypt.hash(password)).param("clinic", clinic.id()).param("id", id).update();
        } else {
            String hash = manager ? config.managerHash() : entry == null ? null : entry.password();
            if (!verify(password, hash)) throw invalid();
        }

        String cookie = random(32);
        String role = manager ? "manager" : "reception";
        OffsetDateTime time = now();
        db.sql("delete from staff_sessions where clinic_id=:clinic and idle_until<=:time")
                .param("clinic", clinic.id()).param("time", time).update();
        UUID session = db.sql("""
                insert into staff_sessions(digest,clinic_id,username,access_role,expires_at,idle_until)
                values (:digest,:clinic,:id,:role,:end,least(:end,:idle)) returning id
                """).param("digest", digest(cookie)).param("clinic", clinic.id()).param("id", id)
                .param("role", role).param("end", time.plus(auth.sessionTtl())).param("idle", time.plusSeconds(IDLE_SECONDS))
                .query(UUID.class).single();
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
        return db.sql("""
                select s.id, s.username, s.access_role, s.idle_until from staff_sessions s
                join clinics c on c.id=s.clinic_id
                where c.slug=:slug and s.digest=:digest and s.idle_until>:now
                and (s.access_role='manager') = (s.username=:manager)
                """).param("slug", config.clinicSlug()).param("digest", digest(cookie))
                .param("manager", config.managerId()).param("now", time)
                .query((rs,n) -> new StaffSession(rs.getString(3), config.clinicSlug(), "named",
                        rs.getString(2), rs.getObject(1, UUID.class),
                        Duration.between(time, rs.getObject(4, OffsetDateTime.class)).toSeconds())).optional().orElse(null);
    }

    public long active(StaffSession staff) {
        OffsetDateTime time = now();
        OffsetDateTime until = db.sql("""
                update staff_sessions set idle_until=least(expires_at,:until)
                where id=:id and idle_until>:now returning idle_until
                """).param("id", staff.sessionId()).param("now", time)
                .param("until", time.plusSeconds(IDLE_SECONDS))
                .query(OffsetDateTime.class).optional().orElseThrow(StaffAudit::signedOut);
        return Duration.between(time, until).toSeconds();
    }

    @Transactional
    public void logout(String cookie, String expectedUser) {
        StaffSession staff = readSession(cookie);
        if (staff == null) return;
        if (expectedUser != null && !staff.username().equals(expectedUser)) throw StaffAudit.signedOut();
        if (db.sql("delete from staff_sessions where id=:id").param("id", staff.sessionId()).update() == 1)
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
        String sql = create ? """
                insert into staff_accounts(clinic_id,username,setup_hash,setup_expires_at)
                values (:clinic,:id,:hash,:expiry) on conflict do nothing
                """ : """
                update staff_accounts set password_hash=null, setup_hash=:hash, setup_expires_at=:expiry,
                revision=revision+1 where clinic_id=:clinic and username=:id and revision=:revision
                """;
        var update = db.sql(sql).param("clinic", clinic.id()).param("id", id)
                .param("hash", disable ? null : Scrypt.hash(code)).param("expiry", expiry);
        if (!create) update.param("revision", revision);
        if (update.update() != 1)
            throw new ApiException(HttpStatus.CONFLICT, "Account exists or changed. Refresh the team list.");
        db.sql("delete from staff_sessions where clinic_id=:clinic and username=:id")
                .param("clinic", clinic.id()).param("id", id).update();
        audit.recordAs(clinic, "account_" + action, null, id);
        return new Setup(id, code, expiry);
    }

    public Team team(Clinic clinic) {
        audit.requireManager();
        var accounts = db.sql("""
                select username, case when password_hash is not null then 'active'
                when setup_hash is null then 'disabled' when setup_expires_at<=:now then 'expired'
                else 'pending' end, revision from staff_accounts where clinic_id=:id order by username
                """).param("id", clinic.id()).param("now", now())
                .query((rs,n) -> new Account(rs.getString(1), rs.getString(2), rs.getInt(3))).list();
        var events = db.sql("""
                select happened_at, actor, access_role, action, colleague, token_day, token_number
                from staff_events where clinic_id=:id order by id desc limit 100
                """).param("id", clinic.id()).query((rs,n) -> new Event(rs.getObject(1, OffsetDateTime.class),
                        rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
                        rs.getObject(6, LocalDate.class), rs.getObject(7, Integer.class))).list();
        return new Team(accounts, events);
    }
}
