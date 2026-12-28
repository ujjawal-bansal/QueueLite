package com.queuelite.model;

import java.util.UUID;
import java.time.Instant;
import java.time.LocalDate;

/**
 * The one clinic this deployment serves. Name, doctor, hours and pace all live
 * on the row, so changing any of them takes effect without a deploy.
 */
public record Clinic(
        UUID id,
        String name,
        String slug,
        String doctorName,
        String address,
        String phone,
        String mapsUrl,
        // Postgres `time` as text ("18:00:00"), the shape the frontend expects.
        String opensAt,
        String closesAt,
        Integer avgConsultMinutes,
        Instant pausedUntil, LocalDate closedOn, Integer policyVersion) {

    /** Migration 007 installs this non-null version atomically with the queue write safeguards. */
    public boolean queueReadOnly() {
        return policyVersion == null;
    }

    public Clinic(UUID id, String name, String slug, String doctorName, String address, String phone,
                  String mapsUrl, String opensAt, String closesAt, Integer avgConsultMinutes) {
        this(id, name, slug, doctorName, address, phone, mapsUrl, opensAt, closesAt,
                avgConsultMinutes, null, null, 0);
    }

    public boolean paused(Instant now) {
        return pausedUntil != null && pausedUntil.isAfter(now);
    }

    /** What a patient may see: everything on its Google listing, nothing about the queue. */
    public record Public(
            UUID id, String name, String slug, String doctorName, String address,
            String phone, String mapsUrl, String opensAt, String closesAt) {}

    public Public toPublic() {
        return new Public(id, name, slug, doctorName, address, phone, mapsUrl, opensAt, closesAt);
    }
}
