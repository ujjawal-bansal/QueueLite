package com.queuelite.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.queuelite.dto.ApiResponse;
import com.queuelite.model.Clinic;
import com.queuelite.model.StaffTeam;
import com.queuelite.security.RateLimited;
import com.queuelite.security.RateLimiter.Budget;
import com.queuelite.security.StaffOnly;
import com.queuelite.service.ClinicService;
import com.queuelite.service.NamedAccess;
import com.queuelite.service.QueueService;
import com.queuelite.service.StaffAudit;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/clinics/{slug}")
public class StaffController {
    private final NamedAccess named;
    private final StaffAudit audit;
    private final ClinicService clinics;
    private final QueueService queue;

    public StaffController(NamedAccess named, StaffAudit audit, ClinicService clinics, QueueService queue) {
        this.named = named;
        this.audit = audit;
        this.clinics = clinics;
        this.queue = queue;
    }

    @GetMapping("/staff")
    @StaffOnly(named = true, manager = true)
    public ApiResponse<StaffTeam> team(@PathVariable String slug) {
        return ApiResponse.ok(named.team(clinics.resolve(slug)));
    }

    @PostMapping("/staff")
    @StaffOnly(named = true, manager = true)
    @RateLimited(Budget.WRITE)
    public ApiResponse<NamedAccess.Setup> manage(@PathVariable String slug, @RequestBody JsonNode body) {
        JsonNode version = body.path("revision");
        return ApiResponse.ok(named.manage(clinics.resolve(slug), body.path("username").textValue(),
                body.path("action").textValue(), version.isIntegralNumber() && version.canConvertToInt()
                        ? version.intValue() : null));
    }

    @GetMapping("/report")
    @StaffOnly(named = true, manager = true)
    @RateLimited(Budget.WRITE)
    public ApiResponse<?> report(@PathVariable String slug) {
        return snapshot(clinics.resolve(slug), "report_view");
    }

    @PostMapping("/report/export")
    @StaffOnly(named = true, manager = true)
    @RateLimited(Budget.WRITE)
    public ApiResponse<?> export(@PathVariable String slug) {
        return snapshot(clinics.resolve(slug), "report_export");
    }

    private ApiResponse<?> snapshot(Clinic clinic, String action) {
        var tokens = queue.state(clinic, true).tokens();
        audit.record(clinic, action, null);
        return ApiResponse.ok(Map.of("tokens", tokens));
    }
}
