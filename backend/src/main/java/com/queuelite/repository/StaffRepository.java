package com.queuelite.repository;

import com.queuelite.model.StaffSession;
import com.queuelite.model.StaffTeam.Account;
import com.queuelite.model.StaffTeam.Event;
import com.queuelite.model.Token;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class StaffRepository {
    private final JdbcClient db;

    public StaffRepository(JdbcClient db) {
        this.db = db;
    }

    public record Access(String password, String setup, OffsetDateTime until) {
        @Override public String toString() { return "Access[redacted]"; }
    }

    public Access lockAccount(UUID clinicId, String id) {
        return db.sql("""
                select password_hash, setup_hash, setup_expires_at from staff_accounts
                where clinic_id=:clinic and username=:id for update
                """).param("clinic", clinicId).param("id", id)
                .query((rs, n) -> new Access(rs.getString(1), rs.getString(2),
                        rs.getObject(3, OffsetDateTime.class))).optional().orElse(null);
    }

    public void activate(UUID clinicId, String id, String hash) {
        db.sql("""
                update staff_accounts set password_hash=:hash, setup_hash=null, setup_expires_at=null,
                revision=revision+1 where clinic_id=:clinic and username=:id
                """).param("hash", hash).param("clinic", clinicId).param("id", id).update();
    }

    public void deleteExpiredSessions(UUID clinicId, OffsetDateTime time) {
        db.sql("delete from staff_sessions where clinic_id=:clinic and idle_until<=:time")
                .param("clinic", clinicId).param("time", time).update();
    }

    public UUID createSession(UUID clinicId, String id, String role, byte[] digest,
                              OffsetDateTime end, OffsetDateTime idle) {
        return db.sql("""
                insert into staff_sessions(digest,clinic_id,username,access_role,expires_at,idle_until)
                values (:digest,:clinic,:id,:role,:end,least(:end,:idle)) returning id
                """).param("digest", digest).param("clinic", clinicId).param("id", id)
                .param("role", role).param("end", end).param("idle", idle)
                .query(UUID.class).single();
    }

    public StaffSession findSession(String slug, byte[] digest, String manager, OffsetDateTime time) {
        return db.sql("""
                select s.id, s.username, s.access_role, s.idle_until from staff_sessions s
                join clinics c on c.id=s.clinic_id
                where c.slug=:slug and s.digest=:digest and s.idle_until>:now
                and (s.access_role='manager') = (s.username=:manager)
                """).param("slug", slug).param("digest", digest)
                .param("manager", manager).param("now", time)
                .query((rs,n) -> new StaffSession(rs.getString(3), slug, "named",
                        rs.getString(2), rs.getObject(1, UUID.class),
                        Duration.between(time, rs.getObject(4, OffsetDateTime.class)).toSeconds())).optional().orElse(null);
    }

    public Optional<OffsetDateTime> extendSession(UUID sessionId, OffsetDateTime time, OffsetDateTime until) {
        return db.sql("""
                update staff_sessions set idle_until=least(expires_at,:until)
                where id=:id and idle_until>:now returning idle_until
                """).param("id", sessionId).param("now", time)
                .param("until", until)
                .query(OffsetDateTime.class).optional();
    }

    public boolean deleteSession(UUID sessionId) {
        return db.sql("delete from staff_sessions where id=:id").param("id", sessionId).update() == 1;
    }

    public boolean saveSetup(UUID clinicId, String id, boolean create, Integer revision,
                             String hash, OffsetDateTime expiry) {
        String sql = create ? """
                insert into staff_accounts(clinic_id,username,setup_hash,setup_expires_at)
                values (:clinic,:id,:hash,:expiry) on conflict do nothing
                """ : """
                update staff_accounts set password_hash=null, setup_hash=:hash, setup_expires_at=:expiry,
                revision=revision+1 where clinic_id=:clinic and username=:id and revision=:revision
                """;
        var update = db.sql(sql).param("clinic", clinicId).param("id", id)
                .param("hash", hash).param("expiry", expiry);
        if (!create) update.param("revision", revision);
        return update.update() == 1;
    }

    public void revokeSessions(UUID clinicId, String id) {
        db.sql("delete from staff_sessions where clinic_id=:clinic and username=:id")
                .param("clinic", clinicId).param("id", id).update();
    }

    public List<Account> accounts(UUID clinicId, OffsetDateTime now) {
        return db.sql("""
                select username, case when password_hash is not null then 'active'
                when setup_hash is null then 'disabled' when setup_expires_at<=:now then 'expired'
                else 'pending' end, revision from staff_accounts where clinic_id=:id order by username
                """).param("id", clinicId).param("now", now)
                .query((rs,n) -> new Account(rs.getString(1), rs.getString(2), rs.getInt(3))).list();
    }

    public List<Event> events(UUID clinicId) {
        return db.sql("""
                select happened_at, actor, access_role, action, colleague, token_day, token_number
                from staff_events where clinic_id=:id order by id desc limit 100
                """).param("id", clinicId).query((rs,n) -> new Event(rs.getObject(1, OffsetDateTime.class),
                        rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
                        rs.getObject(6, LocalDate.class), rs.getObject(7, Integer.class))).list();
    }

    public boolean lockActiveSession(UUID sessionId, UUID clinicId, OffsetDateTime now) {
        return db.sql("""
                select id from staff_sessions where id=:id and clinic_id=:clinic and idle_until>:now
                for share
                """).param("id", sessionId).param("clinic", clinicId)
                .param("now", now).query(UUID.class).optional().isPresent();
    }

    public void recordEvent(UUID clinicId, OffsetDateTime now, StaffSession staff,
                            String action, Token token, String colleague) {
        db.sql("""
                insert into staff_events(clinic_id,happened_at,actor,access_role,action,colleague,token_day,token_number)
                values (:clinic,:now,:actor,:role,:action,:colleague,:day,:number)
                """).param("clinic", clinicId).param("now", now)
                .param("actor", staff.username()).param("role", staff.role()).param("action", action)
                .param("colleague", colleague).param("day", token == null ? null : token.tokenDay())
                .param("number", token == null ? null : token.tokenNumber()).update();
    }
}
