package com.queuelite.service;

import com.queuelite.config.AppConfig;
import com.queuelite.exception.ApiException;
import com.queuelite.model.Clinic;
import com.queuelite.repository.ClinicRepository;
import java.util.Optional;
import org.springframework.stereotype.Service;

/**
 * This deployment serves exactly one clinic. Refusing any other slug keeps a
 * guessed URL from reaching another clinic's queue.
 */
@Service
public class ClinicService {

    private final AppConfig config;
    private final ClinicRepository clinics;

    public ClinicService(AppConfig config, ClinicRepository clinics) {
        this.config = config;
        this.clinics = clinics;
    }

    /** Looks a clinic up by slug, without the single-clinic check. */
    public Optional<Clinic> find(String slug) {
        return clinics.findBySlug(slug);
    }

    /** The clinic a request names, or 404 when it is not the one this deployment serves. */
    public Clinic resolve(String slug) {
        if (!config.clinicSlug().equals(slug)) {
            throw ApiException.notFound("Clinic not found");
        }
        return find(slug).orElseThrow(() -> ApiException.notFound("Clinic not found"));
    }

    public Clinic configured() {
        return resolve(config.clinicSlug());
    }
}
