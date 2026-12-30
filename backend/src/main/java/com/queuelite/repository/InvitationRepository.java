package com.queuelite.repository;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class InvitationRepository {
    private final JdbcClient db;

    public InvitationRepository(JdbcClient db) {
        this.db = db;
    }

    public void deleteExpired(UUID clinicId, Instant now) {
        db.sql("delete from opd_invites where clinic_id=:id and expires_at<=:now")
                .param("id", clinicId).param("now", now.atOffset(ZoneOffset.UTC)).update();
    }

    public void create(UUID clinicId, byte[] digest, Instant expiry) {
        db.sql("insert into opd_invites(digest,clinic_id,expires_at) values (:digest,:id,:expires)")
                .param("digest", digest).param("id", clinicId)
                .param("expires", expiry.atOffset(ZoneOffset.UTC)).update();
    }

    public Optional<Instant> unusedExpiry(UUID clinicId, byte[] digest, Instant now) {
        return db.sql("""
                select expires_at from opd_invites
                where clinic_id=:clinic and digest=:digest and token_id is null and expires_at>:now
                """).param("clinic", clinicId).param("digest", digest)
                .param("now", now.atOffset(ZoneOffset.UTC))
                .query((row, i) -> row.getTimestamp("expires_at").toInstant())
                .optional();
    }

    public List<String> tokenIds(UUID clinicId, byte[] digest, Instant now) {
        return db.sql("""
                select coalesce(token_id::text,'') from opd_invites
                where clinic_id=:clinic and digest=:digest and expires_at>:now
                """).param("clinic", clinicId).param("digest", digest)
                .param("now", now.atOffset(ZoneOffset.UTC)).query(String.class).list();
    }

    public int consume(UUID clinicId, byte[] digest, UUID tokenId) {
        return db.sql("""
                update opd_invites set token_id=:token where digest=:digest and clinic_id=:clinic and token_id is null
                """).param("token", tokenId).param("digest", digest)
                .param("clinic", clinicId).update();
    }
}
