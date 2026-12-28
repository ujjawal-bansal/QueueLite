package com.queuelite.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.queuelite.dto.ApiResponse;
import com.queuelite.exception.ApiException;
import com.queuelite.model.Clinic;
import com.queuelite.model.FollowUp;
import com.queuelite.security.RateLimited;
import com.queuelite.security.RateLimiter.Budget;
import com.queuelite.security.StaffOnly;
import com.queuelite.service.ClinicService;
import com.queuelite.service.FollowUpService;
import com.queuelite.util.Requests;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Follow-ups. Staff only: patient names, numbers and the doctor's notes, with
 * no unguessable link standing in for authentication. Nothing here messages a
 * patient; the desk contacts them from the list.
 */
@RestController
@RequestMapping("/api/clinics/{slug}")
public class FollowUpsController {

    // A year is already well past any ophthalmology review interval, and a
    // typo that schedules somebody for 2031 is worse than one that is refused.
    static final int MAX_FOLLOW_UP_DAYS = 365;
    static final int MAX_NOTE_LENGTH = 500;

    private final ClinicService clinics;
    private final FollowUpService followUps;

    public FollowUpsController(ClinicService clinics, FollowUpService followUps) {
        this.clinics = clinics;
        this.followUps = followUps;
    }

    /** Records "come back in X days" against today's visit. */
    @PostMapping("/tokens/{tokenId}/follow-up")
    @StaffOnly
    @RateLimited(Budget.WRITE)
    public ResponseEntity<ApiResponse<FollowUp>> add(@PathVariable String slug, @PathVariable String tokenId,
                                                     @RequestBody(required = false) JsonNode body) {
        UUID id = Requests.uuid(tokenId, "Token not found");
        Long days = Requests.wholeNumber(body == null ? null : body.get("days"));
        String note = Requests.text(body, "note");

        if (days == null || days < 1 || days > MAX_FOLLOW_UP_DAYS) {
            throw ApiException.badRequest("days must be a whole number between 1 and " + MAX_FOLLOW_UP_DAYS);
        }
        if (note.length() > MAX_NOTE_LENGTH) {
            throw ApiException.badRequest("note must be " + MAX_NOTE_LENGTH + " characters or fewer");
        }

        FollowUp followUp = followUps.schedule(clinics.resolve(slug), id, days, note);
        return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.ok(followUp));
    }

    @GetMapping("/follow-ups")
    @StaffOnly
    public ApiResponse<Map<String, Object>> list(@PathVariable String slug) {
        Clinic clinic = clinics.resolve(slug);
        List<FollowUp> open = followUps.listOpen(clinic);
        return ApiResponse.ok(Map.of("follow_ups", open, "queue_read_only", clinic.queueReadOnly()));
    }

    @PatchMapping("/follow-ups/{followUpId}/done")
    @StaffOnly
    @RateLimited(Budget.WRITE)
    public ApiResponse<FollowUp> complete(@PathVariable String slug, @PathVariable String followUpId) {
        return setStatus(slug, followUpId, "completed", "follow-up completed");
    }

    @PatchMapping("/follow-ups/{followUpId}/cancel")
    @StaffOnly
    @RateLimited(Budget.WRITE)
    public ApiResponse<FollowUp> cancel(@PathVariable String slug, @PathVariable String followUpId) {
        return setStatus(slug, followUpId, "cancelled", "follow-up cancelled");
    }

    private ApiResponse<FollowUp> setStatus(String slug, String followUpId, String status, String logMessage) {
        UUID id = Requests.uuid(followUpId, "Follow-up not found");
        return ApiResponse.ok(followUps.setStatus(clinics.resolve(slug), id, status, logMessage));
    }
}
