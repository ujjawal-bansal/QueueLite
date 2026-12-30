package com.queuelite.repository;

import com.queuelite.model.Token;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * Every SQL statement the API runs against {@code tokens}.
 *
 * Plain SQL over JDBC: the queries are few, and seeing them as written is
 * worth more here than an ORM's convenience.
 */
@Repository
public class TokenRepository {

    static final RowMapper<Token> TOKEN = (rs, row) -> {
        boolean opd = RowColumns.contains(rs, "revision");
        return new Token(
                rs.getObject("id", UUID.class),
                rs.getObject("clinic_id", UUID.class),
                rs.getInt("token_number"),
                rs.getString("patient_name"),
                rs.getString("patient_phone"),
                rs.getString("status"),
                timestamp(rs, "created_at"),
                rs.getObject("token_day", LocalDate.class),
                timestamp(rs, "called_in_at"),
                timestamp(rs, "completed_at"),
                rs.getBigDecimal("queue_position"),
                rs.getObject("follow_up_due_on", LocalDate.class),
                rs.getString("follow_up_note"),
                rs.getString("follow_up_status"),
                timestamp(rs, "heads_up_sent_at"),
                timestamp(rs, "turn_notified_at"),
                opd ? rs.getInt("revision") : 0, opd && rs.getBoolean("remote"),
                opd ? timestamp(rs, "checked_in_at") : null, opd && rs.getBoolean("notify_allowed"),
                opd ? rs.getObject("passed_at_check_in", Boolean.class) : null);
    };

    private final JdbcClient jdbc;
    /** How many times today's queue was read from the database; the tests watch it. */
    private final AtomicInteger todayReads = new AtomicInteger();

    public TokenRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Today's tokens, by the day stored on the row: the day a token counts
     * towards is written once when it is issued, so nothing re-derives it.
     */
    public List<Token> findForDay(UUID clinicId, LocalDate day) {
        todayReads.incrementAndGet();
        return jdbc.sql("select * from tokens where clinic_id = :clinic and token_day = :day order by token_number")
                .param("clinic", clinicId)
                .param("day", day)
                .query(TOKEN)
                .list();
    }

    /** Number allocation runs under the clinic row lock. Read only the indexed key. */
    public int lastNumber(UUID clinic, LocalDate day) {
        return jdbc.sql("""
                select coalesce(max(token_number),0) from tokens where clinic_id=:clinic and token_day=:day
                """).param("clinic", clinic).param("day", day).query(Integer.class).single();
    }

    public List<String> activeNames(UUID clinic, LocalDate day, String phone) {
        return jdbc.sql("""
                select patient_name from tokens where clinic_id=:clinic and token_day=:day
                and patient_phone=:phone and status in ('waiting','reserved','in_progress')
                """).param("clinic", clinic).param("day", day).param("phone", phone).query(String.class).list();
    }

    public int todayReads() {
        return todayReads.get();
    }

    public Optional<Token> findById(UUID clinicId, UUID tokenId) {
        return jdbc.sql("select * from tokens where id = :id and clinic_id = :clinic")
                .param("id", tokenId)
                .param("clinic", clinicId)
                .query(TOKEN)
                .optional();
    }

    /**
     * Inserts a token with the given number. The unique index on
     * (clinic_id, token_day, token_number) refuses a number already issued,
     * which surfaces as a DuplicateKeyException for the caller to retry.
     */
    public Token insert(UUID clinicId, int tokenNumber, String name, String phone, LocalDate day, Instant now) {
        return insert(clinicId, tokenNumber, name, phone, day, now, null, false, false);
    }

    public Optional<Token> registration(UUID clinic, UUID key) {
        return jdbc.sql("select * from tokens where clinic_id=:clinic and registration_key=:key")
                .param("clinic", clinic).param("key", key).query(TOKEN).optional();
    }

    public Token insert(UUID clinicId, int tokenNumber, String name, String phone, LocalDate day, Instant now,
                        UUID key, boolean remote, boolean notify) {
        return jdbc.sql("""
                        insert into tokens (clinic_id, token_number, patient_name, patient_phone, status, token_day,
                                            created_at, registration_key, remote, checked_in_at, notify_allowed)
                        values (:clinic, :number, :name, :phone, :status, :day, :now, :key, :remote,
                                case when :remote then null else cast(:now as timestamptz) end, :notify)
                        returning *""")
                .param("clinic", clinicId)
                .param("number", tokenNumber)
                .param("key", key).param("remote", remote).param("notify", notify)
                .param("status", remote ? Token.RESERVED : Token.WAITING)
                .param("name", name)
                .param("phone", phone)
                .param("day", day)
                .param("now", utc(now))
                .query(TOKEN)
                .single();
    }

    /**
     * Closes out whoever is being seen and calls in the given token, in one
     * transaction, so a failure between the two cannot leave the clinic with
     * nobody marked as being seen.
     */
    @Transactional
    public Optional<Token> callIn(UUID clinicId, UUID tokenId, LocalDate day, Instant now) {
        jdbc.sql("""
                        update tokens set status = 'done', completed_at = :now, revision = revision + 1
                         where clinic_id = :clinic and status = 'in_progress' and id <> :id and token_day = :day""")
                .param("clinic", clinicId)
                .param("id", tokenId)
                .param("day", day).param("now", utc(now))
                .update();

        return jdbc.sql("""
                        update tokens set status = 'in_progress', called_in_at = :now, revision = revision + 1
                         where id = :id and clinic_id = :clinic and token_day = :day and status = 'waiting'
                        returning *""")
                .param("now", utc(now)).param("day", day)
                .param("id", tokenId)
                .param("clinic", clinicId)
                .query(TOKEN)
                .optional();
    }

    /**
     * Back in the queue at a new position. They were not actually seen, so the
     * call-in must not count towards the measured pace, and whatever they were
     * told about their old position no longer holds.
     */
    public Optional<Token> pushBack(UUID clinicId, UUID tokenId, BigDecimal position) {
        return jdbc.sql("""
                        update tokens
                           set queue_position = :position, status = 'waiting', revision = revision + 1,
                               called_in_at = null, completed_at = null,
                               heads_up_sent_at = null, turn_notified_at = null
                         where id = :id and clinic_id = :clinic
                        returning *""")
                .param("position", position)
                .param("id", tokenId)
                .param("clinic", clinicId)
                .query(TOKEN)
                .optional();
    }

    public Optional<Token> setStatus(UUID clinicId, UUID tokenId, String status, Instant now, int revision) {
        String extra = switch (status) {
            // The only honest record of when a visit ended.
            case Token.DONE -> ", completed_at = :now";
            // Back in the queue means back to being un-notified.
            case Token.WAITING -> ", heads_up_sent_at = null, turn_notified_at = null, called_in_at = null, completed_at = null";
            default -> "";
        };

        // A follow-up can be scheduled concurrently without taking the queue lock.
        // Reject a restore if that writer changed this visit since we read it.
        var statement = jdbc.sql("update tokens set revision = revision + 1, status = :status" + extra
                        + " where id = :id and clinic_id = :clinic and revision = :expected returning *")
                .param("expected", revision)
                .param("status", status)
                .param("id", tokenId)
                .param("clinic", clinicId);

        if (status.equals(Token.DONE)) {
            statement = statement.param("now", utc(now));
        }

        return statement.query(TOKEN).optional();
    }

    public Token checkIn(UUID clinic, UUID token, BigDecimal position, boolean passed, Instant now) {
        return jdbc.sql("""
                update tokens set status='waiting', checked_in_at=:now, queue_position=:position,
                    passed_at_check_in=:passed, revision=revision+1
                 where id=:id and clinic_id=:clinic and status='reserved' returning *
                """).param("now", utc(now)).param("position", position).param("passed", passed)
                .param("id", token).param("clinic", clinic).query(TOKEN).single();
    }

    /**
     * Claims a reminder, returning true only for the caller that won.
     *
     * A conditional update: whoever flips the null wins, everyone else gets zero
     * rows and sends nothing. That holds across a retried request and across
     * the two instances a redeploy briefly runs.
     */
    public boolean claimReminder(Token token, String kind, Instant now) {
        String column = reminderColumn(kind);
        return jdbc.sql("update tokens set " + column + " = :now where id = :id and " + column + " is null " + """
                 and notify_allowed and revision=:revision and status='waiting' and token_day=:day
                 and clinic_id=:clinic and not exists
                 (select 1 from clinics where id=:clinic and paused_until>:now)
                """).param("now", utc(now)).param("id", token.id())
                .param("revision", token.revision()).param("clinic", token.clinicId())
                .param("day", com.queuelite.util.IstTime.today(now)).update() > 0;
    }

    public void releaseReminder(Token token, String kind) {
        String column = reminderColumn(kind);
        jdbc.sql("update tokens set " + column + " = null where id=:id and clinic_id=:clinic and revision=:revision")
                .param("id", token.id()).param("clinic", token.clinicId()).param("revision", token.revision()).update();
    }

    public record CallIn(Instant calledInAt, Instant createdAt) {}

    /** Call-in times from before today, for seeding the measured pace. */
    public List<CallIn> callInsBetween(UUID clinicId, Instant from, Instant to) {
        return jdbc.sql("""
                        select called_in_at, created_at from tokens
                         where clinic_id = :clinic and called_in_at is not null
                           and created_at >= :from and created_at < :to
                         order by called_in_at""")
                .param("clinic", clinicId)
                .param("from", utc(from))
                .param("to", utc(to))
                .query((rs, row) -> new CallIn(
                        timestamp(rs, "called_in_at").toInstant(),
                        timestamp(rs, "created_at").toInstant()))
                .list();
    }

    // ---- follow-ups: stored on the visit they were given at ----

    public Optional<Token> setFollowUp(UUID clinicId, UUID tokenId, LocalDate dueOn, String note) {
        return jdbc.sql("""
                        update tokens
                           set follow_up_due_on = :due, follow_up_note = :note,
                               follow_up_status = 'scheduled', revision = revision + 1
                         where id = :id and clinic_id = :clinic and status = 'done' and follow_up_status is null
                        returning *""")
                .param("clinic", clinicId).param("due", dueOn)
                .param("note", note)
                .param("id", tokenId)
                .query(TOKEN)
                .optional();
    }

    /** Open follow-ups due on or before {@code until}, overdue ones included. */
    public List<Token> openFollowUps(UUID clinicId, LocalDate until) {
        return jdbc.sql("""
                        select * from tokens
                         where clinic_id = :clinic and follow_up_status = 'scheduled' and follow_up_due_on <= :until
                         order by follow_up_due_on""")
                .param("clinic", clinicId)
                .param("until", until)
                .query(TOKEN)
                .list();
    }

    /** Only a token that actually carries a follow-up can have one closed. */
    public Optional<Token> setFollowUpStatus(UUID clinicId, UUID tokenId, String status) {
        return jdbc.sql("""
                        update tokens set follow_up_status = :status, revision = revision + 1
                         where id = :id and clinic_id = :clinic and follow_up_status = 'scheduled'
                        returning *""")
                .param("status", status)
                .param("id", tokenId)
                .param("clinic", clinicId)
                .query(TOKEN)
                .optional();
    }

    private static String reminderColumn(String kind) {
        return switch (kind) {
            case "heads_up" -> "heads_up_sent_at";
            case "your_turn" -> "turn_notified_at";
            default -> throw new IllegalArgumentException("unknown reminder kind: " + kind);
        };
    }

    private static OffsetDateTime timestamp(ResultSet rs, String column) throws SQLException {
        OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.withOffsetSameInstant(ZoneOffset.UTC);
    }

    private static OffsetDateTime utc(Instant instant) {
        return instant.atOffset(ZoneOffset.UTC);
    }

    public int countRemote(UUID clinicId, LocalDate day) {
        return jdbc.sql("""
                select count(*) from tokens where clinic_id=:clinic and remote and token_day=:day
                """).param("clinic", clinicId).param("day", day).query(Integer.class).single();
    }

    public int mute(UUID clinicId, UUID id, LocalDate day) {
        return jdbc.sql("""
                update tokens set notify_allowed=false
                 where clinic_id=:clinic and id=:id and token_day=:day
                """).param("clinic", clinicId).param("id", id).param("day", day).update();
    }
}
