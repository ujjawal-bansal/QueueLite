package com.queuelite.repository;

import com.queuelite.model.Clinic;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Every SQL statement the API runs against {@code clinics}. */
@Repository
public class ClinicRepository {

    private static final RowMapper<Clinic> CLINIC = (rs, row) -> {
        boolean opd = RowColumns.contains(rs, "policy_version");
        var pause = opd ? rs.getTimestamp("paused_until") : null;
        return new Clinic(
                rs.getObject("id", UUID.class),
                rs.getString("name"),
                rs.getString("slug"),
                rs.getString("doctor_name"),
                rs.getString("address"),
                rs.getString("phone"),
                rs.getString("maps_url"),
                rs.getString("opens_at"),
                rs.getString("closes_at"),
                (Integer) rs.getObject("avg_consult_minutes"),
                pause == null ? null : pause.toInstant(),
                opd ? rs.getObject("closed_on", LocalDate.class) : null,
                opd ? rs.getInt("policy_version") : null);
    };

    private final JdbcClient jdbc;

    public ClinicRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<Clinic> findBySlug(String slug) {
        return jdbc.sql("select * from clinics where slug = :slug")
                .param("slug", slug)
                .query(CLINIC)
                .optional();
    }

    public void lock(UUID clinicId) {
        jdbc.sql("select id from clinics where id=:id for update")
                .param("id", clinicId).query(UUID.class).single();
    }

    public void updatePolicy(UUID clinicId, LocalDate closed, Instant pause) {
        jdbc.sql("""
                update clinics set closed_on=:day, paused_until=:pause, policy_version=policy_version+1
                where id=:id
                """).param("day", closed).param("pause", pause == null ? null : pause.atOffset(ZoneOffset.UTC))
                .param("id", clinicId).update();
    }
}
