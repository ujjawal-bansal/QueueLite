package com.queuelite.repository;

import com.queuelite.model.Clinic;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Every SQL statement the API runs against {@code clinics}. */
@Repository
public class ClinicRepository {

    private static final RowMapper<Clinic> CLINIC = (rs, row) -> new Clinic(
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
            rs.getTimestamp("paused_until") == null ? null : rs.getTimestamp("paused_until").toInstant(),
            rs.getObject("closed_on", java.time.LocalDate.class),
            rs.getInt("policy_version"));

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
}
