package com.queuelite.service;

import com.queuelite.exception.ApiException;
import com.queuelite.model.Clinic;
import com.queuelite.model.Token;
import com.queuelite.repository.TokenRepository;
import com.queuelite.util.IstTime;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Every decision about the order of one clinic is made under the same row lock.
 * Use the database directly here. A cached queue is for display only. Transactions
 * finish before TokenService invalidates snapshots or contacts a provider.
 */
@Service
@Transactional
public class QueueWriter {
    private final JdbcClient db;
    private final TokenRepository tokens;
    private final QueueService queue;
    private final ClinicService clinics;
    private final int dailyRemoteLimit;
    private final int dailyLimit;
    private final StaffAudit audit;

    public QueueWriter(JdbcClient db, TokenRepository tokens, QueueService queue, ClinicService clinics, StaffAudit audit,
                       @Value("${OPD_REMOTE_LIMIT:20}") int dailyRemoteLimit,
                       @Value("${OPD_DAILY_LIMIT:0}") int dailyLimit) {
        this.db = db;
        this.audit = audit;
        this.tokens = tokens;
        this.queue = queue;
        this.clinics = clinics;
        if (dailyLimit < 0 || dailyRemoteLimit < 0) throw new IllegalArgumentException("Invalid registration limit");
        this.dailyLimit = dailyLimit;
        this.dailyRemoteLimit = dailyRemoteLimit;
    }

    private Clinic lock(Clinic clinic) {
        db.sql("select id from clinics where id=:id for update")
                .param("id", clinic.id()).query(UUID.class).single();
        Clinic current = clinics.resolve(clinic.slug());
        ClinicService.requireQueueUpdates(current);
        return current;
    }

    public record Registration(String name, String phone, UUID key, boolean notifyAllowed,
                               boolean separate, UUID invite) {}
    public record Receipt(Token token, boolean replay) {}
    public record Invitation(UUID code, Instant expiresAt) {}
    public record Expected(UUID next, UUID current, Integer revision, Integer currentRevision) {}

    private static ApiException conflict(String reason) {
        return new ApiException(HttpStatus.CONFLICT, reason);
    }

    private static ApiException changed() {
        return conflict("Queue changed. Refresh before continuing.");
    }

    private static byte[] digest(UUID code) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(code.toString().getBytes(StandardCharsets.US_ASCII));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    public int capacity() { return dailyLimit; }

    public boolean full(int issued) { return dailyLimit > 0 && issued >= dailyLimit; }

    private void remoteOpen(Clinic clinic, Instant now) {
        Instant closing = IstTime.instantToday(clinic.closesAt(), now);
        if (IstTime.today(now).equals(clinic.closedOn()) || closing == null || !now.isBefore(closing)
                || dailyRemoteLimit <= 0) {
            throw conflict("Remote registration is closed. Contact reception.");
        }
        int issued = db.sql("""
                select count(*) from tokens where clinic_id=:clinic and remote and token_day=:day
                """).param("clinic", clinic.id()).param("day", IstTime.today(now)).query(Integer.class).single();
        if (issued >= dailyRemoteLimit) throw conflict("Remote limit reached. Contact reception.");
    }

    public Invitation invite(Clinic input) {
        Clinic clinic = lock(input);
        Instant now = queue.now();
        remoteOpen(clinic, now);
        if (dailyLimit > 0 && full(tokens.lastNumber(clinic.id(), IstTime.today(now))))
            throw conflict("Daily capacity reached. Contact reception.");
        db.sql("delete from opd_invites where clinic_id=:id and expires_at<=:now")
                .param("id", clinic.id()).param("now", now.atOffset(ZoneOffset.UTC)).update();
        Instant closing = IstTime.instantToday(clinic.closesAt(), now);
        Instant expiry = now.plusSeconds(900);
        if (closing.isBefore(expiry)) expiry = closing;
        UUID code = UUID.randomUUID();
        db.sql("insert into opd_invites(digest,clinic_id,expires_at) values (:digest,:id,:expires)")
                .param("digest", digest(code)).param("id", clinic.id())
                .param("expires", expiry.atOffset(ZoneOffset.UTC)).update();
        audit.record(clinic, "invite", null);
        return new Invitation(code, expiry);
    }

    public record JourneyPreview(Clinic.Public clinic, Instant expiresAt, Instant asOf,
                                 Instant earliestReadyAt, Instant estimatedReadyAt, Instant latestReadyAt,
                                 Instant pausedUntil, boolean estimateAfterClosing) {}

    // The code stays out of API paths and query strings. This read grants no rank and consumes no capacity.
    // The eventual join still validates the invitation and limits under the clinic lock.
    @Transactional(readOnly = true)
    public JourneyPreview preview(Clinic clinic, UUID code) {
        ClinicService.requireQueueUpdates(clinic);
        Instant now = queue.now();
        Instant expiry = db.sql("""
                select expires_at from opd_invites
                where clinic_id=:clinic and digest=:digest and token_id is null and expires_at>:now
                """).param("clinic", clinic.id()).param("digest", digest(code))
                .param("now", now.atOffset(ZoneOffset.UTC))
                .query((row, i) -> row.getTimestamp("expires_at").toInstant())
                .optional().orElseThrow(() -> conflict("This link is unavailable. Contact reception."));
        remoteOpen(clinic, now);
        if (dailyLimit > 0 && full(tokens.lastNumber(clinic.id(), IstTime.today(now))))
            throw conflict("Daily capacity reached. Contact reception.");
        WaitWindow window = WaitWindow.forNewArrival(clinic, queue.state(clinic, false), now);
        Instant closing = IstTime.instantToday(clinic.closesAt(), now);
        return new JourneyPreview(clinic.toPublic(), expiry, now, window.earliest(), window.estimate(), window.latest(),
                clinic.paused(now) ? clinic.pausedUntil() : null,
                closing == null || window.latest().isAfter(closing));
    }

    private static String identity(String name) {
        return name.strip().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    public Receipt register(Clinic input, Registration request) {
        Clinic clinic = lock(input);
        Instant now = queue.now();
        LocalDate day = IstTime.today(now);
        boolean remote = request.invite() != null;
        Token existing = request.key() == null ? null : tokens.registration(clinic.id(), request.key()).orElse(null);
        if (remote) {
            // A key alone cannot be used to retrieve a private ticket. Require the same live
            // invitation, and only allow its original key to recover a lost HTTP response.
            var ids = db.sql("""
                    select coalesce(token_id::text,'') from opd_invites
                    where clinic_id=:clinic and digest=:digest and expires_at>:now
                    """).param("clinic", clinic.id()).param("digest", digest(request.invite()))
                    .param("now", now.atOffset(ZoneOffset.UTC)).query(String.class).list();
            if (ids.isEmpty() || !ids.getFirst().equals(existing == null ? "" : existing.id().toString()))
                throw conflict("This link is unavailable. Contact reception.");
        }
        if (existing != null) {
            if (!day.equals(existing.tokenDay()) || !existing.patientPhone().equals(request.phone())
                    || !existing.patientName().equals(request.name()) || existing.remote() != remote)
                throw conflict("Registration details changed. Check the existing receipt.");
            return new Receipt(existing, true);
        }
        if (day.equals(clinic.closedOn())) throw conflict("Registration is closed for today.");
        if (remote) remoteOpen(clinic, now);
        int last = tokens.lastNumber(clinic.id(), day);
        if (full(last)) throw conflict("Daily capacity reached. Contact reception.");
        if (!request.separate() && tokens.activeNames(clinic.id(), day, request.phone()).stream()
                .anyMatch(name -> identity(name).equals(identity(request.name())))) {
            throw conflict(remote ? "Contact reception to complete registration."
                    : "A matching visit just appeared. Refresh and review it first.");
        }
        int number = last + 1;
        Token created = tokens.insert(clinic.id(), number, request.name(), request.phone(), day, now,
                request.key(), remote, !remote && request.notifyAllowed());
        if (remote) {
            int used = db.sql("""
                    update opd_invites set token_id=:token where digest=:digest and clinic_id=:clinic and token_id is null
                    """).param("token", created.id()).param("digest", digest(request.invite()))
                    .param("clinic", clinic.id()).update();
            if (used != 1) throw changed();
        }
        if (!remote) audit.record(clinic, "register", created);
        return new Receipt(created, false);
    }

    /** A break stops new calls. Closing intake still lets the doctor finish today's work. */
    public void policy(Clinic input, int version, String action) {
        Clinic clinic = lock(input);
        if ("open".equals(action) || "close".equals(action)) audit.requireManager();
        if (clinic.policyVersion() != version) throw changed();
        Instant now = queue.now();
        Instant pause = clinic.pausedUntil();
        LocalDate closed = clinic.closedOn();
        switch (action) {
            case "pause" -> pause = now.plusSeconds(900);
            case "resume" -> pause = null;
            case "close" -> closed = IstTime.today(now);
            case "open" -> closed = null;
            default -> throw ApiException.badRequest("Unknown clinic action");
        }
        db.sql("""
                update clinics set closed_on=:day, paused_until=:pause, policy_version=policy_version+1
                where id=:id
                """).param("day", closed).param("pause", pause == null ? null : pause.atOffset(ZoneOffset.UTC))
                .param("id", clinic.id()).update();
        audit.record(clinic, action, null);
    }

    private Token visit(List<Token> today, UUID id, Integer revision) {
        Token visit = today.stream().filter(t -> t.id().equals(id)).findFirst()
                .orElseThrow(() -> ApiException.notFound("Token not found"));
        if (revision != null && revision != visit.revision()) throw changed();
        return visit;
    }

    public Token call(Clinic input, UUID explicit, Expected expected) {
        Clinic clinic = lock(input);
        Instant now = queue.now();
        if (clinic.paused(now)) throw conflict("Consultations paused. Resume before calling.");
        LocalDate day = IstTime.today(now);
        var today = tokens.findForDay(clinic.id(), day);
        Token target = explicit == null ? QueueRules.waitingInOrder(today).stream().findFirst()
                .orElseThrow(() -> conflict("Nobody is waiting")) : visit(today, explicit, null);
        if (!target.isWaiting()) throw changed();
        if (expected != null) {
            Token active = today.stream().filter(t -> Token.IN_PROGRESS.equals(t.status())).findFirst().orElse(null);
            if (!target.id().equals(expected.next()) || !Objects.equals(active == null ? null : active.id(), expected.current())
                    || (expected.revision() != null && expected.revision() != target.revision())
                    || (active != null && expected.currentRevision() != null && active.revision() != expected.currentRevision()))
                throw changed();
        }
        audit.record(clinic, explicit == null ? "call_next" : "call_explicit", target);
        return tokens.callIn(clinic.id(), target.id(), day, now).orElseThrow(QueueWriter::changed);
    }

    public void mute(Clinic input, UUID id) {
        Clinic clinic = lock(input);
        int matched = db.sql("""
                update tokens set notify_allowed=false
                 where clinic_id=:clinic and id=:id and token_day=:day
                """).param("clinic", clinic.id()).param("id", id).param("day", queue.today()).update();
        if (matched == 0) throw ApiException.notFound("Token not found");
    }

    public Token change(Clinic input, UUID id, Integer revision, String action, int places) {
        Clinic clinic = lock(input);
        Instant now = queue.now();
        var today = tokens.findForDay(clinic.id(), IstTime.today(now));
        Token visit = visit(today, id, revision);
        String previous = visit.status();
        audit.record(clinic, action, visit);
        if ("check-in".equals(action)) {
            if (!Token.RESERVED.equals(previous)) throw changed();
            // Once a later number has already gone in, rejoin behind all currently waiting people.
            boolean passed = QueueRules.missedWindow(today, visit);
            BigDecimal position = null;
            if (passed) {
                BigDecimal tail = QueueRules.waitingInOrder(today).stream().map(QueueRules::effectivePosition)
                        .max(BigDecimal::compareTo).orElse(BigDecimal.ZERO);
                position = QueueRules.tailPosition(today, tail);
            }
            return tokens.checkIn(clinic.id(), id, position, passed, now);
        }
        if ("push-back".equals(action)) {
            if (!visit.isActive() && !Token.NO_SHOW.equals(previous)) throw changed();
            return tokens.pushBack(clinic.id(), id, QueueRules.positionAfter(today, visit, places))
                    .orElseThrow(QueueWriter::changed);
        }
        boolean allowed = switch (action) {
            case Token.DONE -> Token.IN_PROGRESS.equals(previous);
            case Token.NO_SHOW -> visit.isActive();
            case Token.WAITING -> (Token.DONE.equals(previous) || Token.NO_SHOW.equals(previous)
                    || Token.IN_PROGRESS.equals(previous)) && visit.followUpStatus() == null;
            case Token.CANCELLED -> Token.RESERVED.equals(previous);
            default -> false;
        };
        if (!allowed) throw changed();
        return tokens.setStatus(clinic.id(), id, action, now, visit.revision()).orElseThrow(QueueWriter::changed);
    }
}
