package com.queuelite.service;

import com.queuelite.config.AppConfig;
import com.queuelite.exception.ApiException;
import com.queuelite.model.Clinic;
import com.queuelite.model.StaffSession;
import com.queuelite.model.Token;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.time.ZoneOffset;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Record only action codes and desk references. Never put request bodies or patient text here. */
@Service
public class StaffAudit {
    private final AppConfig config;
    private final JdbcClient db;
    private final Clock clock;
    private final HttpServletRequest request;

    public StaffAudit(AppConfig config, JdbcClient db, Clock clock, HttpServletRequest request) {
        this.config = config;
        this.db = db;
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
        boolean active = db.sql("""
                select id from staff_sessions where id=:id and clinic_id=:clinic and idle_until>:now
                for share
                """).param("id", staff.sessionId()).param("clinic", clinic.id())
                .param("now", clock.instant().atOffset(ZoneOffset.UTC)).query(UUID.class).optional().isPresent();
        if (!active || !clinic.slug().equals(staff.clinic())) throw signedOut();
        event(clinic, staff, action, token, colleague);
    }

    void event(Clinic clinic, StaffSession staff, String action, Token token, String colleague) {
        db.sql("""
                insert into staff_events(clinic_id,happened_at,actor,access_role,action,colleague,token_day,token_number)
                values (:clinic,:now,:actor,:role,:action,:colleague,:day,:number)
                """).param("clinic", clinic.id()).param("now", clock.instant().atOffset(ZoneOffset.UTC))
                .param("actor", staff.username()).param("role", staff.role()).param("action", action)
                .param("colleague", colleague).param("day", token == null ? null : token.tokenDay())
                .param("number", token == null ? null : token.tokenNumber()).update();
    }
}
