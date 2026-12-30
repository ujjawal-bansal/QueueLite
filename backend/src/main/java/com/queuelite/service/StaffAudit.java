package com.queuelite.service;

import com.queuelite.config.AppConfig;
import com.queuelite.exception.ApiException;
import com.queuelite.model.Clinic;
import com.queuelite.model.StaffSession;
import com.queuelite.model.Token;
import com.queuelite.repository.StaffRepository;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.time.ZoneOffset;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Record only action codes and desk references. Never put request bodies or patient text here. */
@Service
public class StaffAudit {
    private final AppConfig config;
    private final StaffRepository staffRepository;
    private final Clock clock;
    private final HttpServletRequest request;

    public StaffAudit(AppConfig config, StaffRepository staffRepository, Clock clock, HttpServletRequest request) {
        this.config = config;
        this.staffRepository = staffRepository;
        this.clock = clock;
        this.request = request;
    }

    private StaffSession actor() {
        StaffSession staff = (StaffSession) request.getAttribute(StaffSession.REQUEST_ATTRIBUTE);
        if (staff == null || staff.sessionId() == null) throw signedOut();
        return staff;
    }

    static ApiException signedOut() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "Sign in again.");
    }

    public void requireManager() {
        if (config.namedAccess() && !actor().manager())
            throw new ApiException(HttpStatus.FORBIDDEN, "Ask the clinic manager.");
    }

    @Transactional
    public void record(Clinic clinic, String action, Token token) {
        if (config.namedAccess()) recordAs(clinic, action, token, null);
    }

    void recordAs(Clinic clinic, String action, Token token, String colleague) {
        StaffSession staff = actor();
        // Serialize a write with concurrent revocation, even if the request already passed the guard.
        boolean active = staffRepository.lockActiveSession(staff.sessionId(), clinic.id(),
                clock.instant().atOffset(ZoneOffset.UTC));
        if (!active || !clinic.slug().equals(staff.clinic())) throw signedOut();
        event(clinic, staff, action, token, colleague);
    }

    void event(Clinic clinic, StaffSession staff, String action, Token token, String colleague) {
        staffRepository.recordEvent(clinic.id(), clock.instant().atOffset(ZoneOffset.UTC), staff,
                action, token, colleague);
    }
}
