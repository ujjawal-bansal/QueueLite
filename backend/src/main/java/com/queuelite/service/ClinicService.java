package com.queuelite.service;

import com.queuelite.config.AppConfig;
import com.queuelite.exception.ApiException;
import com.queuelite.model.Clinic;
import com.queuelite.repository.ClinicRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * This deployment serves exactly one clinic. Refusing any other slug keeps a
 * guessed URL from reaching another clinic's queue.
 */
@Service
public class ClinicService {

    private final AppConfig config;
    private final ClinicRepository clinics;

    private final Clock clock;
    private Clinic cached;
    private Instant loadedAt;

    public ClinicService(AppConfig config, ClinicRepository clinics, Clock clock) {
        this.clock = clock;
        this.config = config;
        this.clinics = clinics;
    }

    /** Looks a clinic up by slug, without the single-clinic check. */
    public Optional<Clinic> find(String slug) {
        return clinics.findBySlug(slug);
    }

    // Only the public listing and identity lookups use this cache. Concurrent readers share the first
    // successful load. Never keep a lookup failure or a missing row.
    private synchronized Optional<Clinic> configuredRow() {
        Instant now = clock.instant();
        if (cached != null && !now.isBefore(loadedAt)
                && now.isBefore(loadedAt.plus(Duration.ofMinutes(1)))) {
            return Optional.of(cached);
        }
        cached = null;
        Optional<Clinic> row = clinics.findBySlug(config.clinicSlug());
        cached = row.orElse(null);
        loadedAt = clock.instant();
        return row;
    }

    /** Live operations need the current pause, intake and policy version, especially after taking the clinic lock. */
    public Clinic resolve(String slug) {
        if (!config.clinicSlug().equals(slug)) {
            throw ApiException.notFound("Clinic not found");
        }
        return find(slug).orElseThrow(() -> ApiException.notFound("Clinic not found"));
    }

    static void requireQueueUpdates(Clinic clinic) {
        if (clinic.queueReadOnly()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Queue updates are temporarily unavailable. Please check with reception.");
        }
    }

    public Clinic configured() {
        return configuredRow().orElseThrow(() -> ApiException.notFound("Clinic not found"));
    }
}
