package com.queuelite.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.queuelite.config.AppConfig;
import com.queuelite.dto.ApiResponse;
import com.queuelite.model.StaffSession;
import com.queuelite.security.RateLimited;
import com.queuelite.security.RateLimiter.Budget;
import com.queuelite.security.StaffOnly;
import com.queuelite.service.AuthService;
import com.queuelite.service.GoogleStaffLogin;
import com.queuelite.service.NamedAccess;
import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private static final Logger log = LoggerFactory.getLogger(AuthController.class);

    private final AuthService auth;
    private final AppConfig config;

    private final NamedAccess named;
    private final GoogleStaffLogin google;

    public AuthController(AuthService auth, AppConfig config, NamedAccess named, GoogleStaffLogin google) {
        this.named = named;
        this.google = google;
        this.auth = auth;
        this.config = config;
    }

    @GetMapping("/methods")
    public ApiResponse<?> methods() {
        Map<String, Object> methods = new LinkedHashMap<>();
        methods.put("google_client_id", config.googleEnabled() ? config.googleClientId() : null);
        return ApiResponse.ok(methods);
    }

    @PostMapping("/google")
    @RateLimited(Budget.LOGIN)
    public ResponseEntity<?> googleLogin(@RequestBody(required = false) JsonNode body) {
        String email = google.verify(text(body, "credential"));
        log.info("staff signed in with Google");
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, auth.sessionCookie(auth.issueSession("google", email)).toString())
                .body(ApiResponse.ok(Map.of("clinic_slug", config.clinicSlug(), "via", "google", "email", email)));
    }

    @PostMapping("/login")
    @RateLimited(Budget.LOGIN)
    public ResponseEntity<?> login(@RequestBody(required = false) JsonNode body, HttpServletRequest request) {
        if (config.namedAccess()) return signIn(body, false);
        if (!auth.verifyPasscode(text(body, "passcode"))) {
            log.warn("failed staff login ip={}", request.getRemoteAddr());
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(ApiResponse.error("Incorrect passcode"));
        }

        log.info("staff signed in ip={}", request.getRemoteAddr());

        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, auth.sessionCookie(auth.issueSession("passcode")).toString())
                .body(ApiResponse.ok(Map.of("clinic_slug", config.clinicSlug())));
    }

    /**
     * Break-glass sign-in with the recovery code. A second door into patient
     * data, so it is deliberately narrow: hard rate limited, constant-time
     * compared, absent entirely when no code is configured, and loudly logged.
     */
    @PostMapping("/recover")
    @RateLimited(Budget.RECOVERY)
    public ResponseEntity<?> recover(@RequestBody(required = false) JsonNode body, HttpServletRequest request) {
        if (!auth.isRecoveryEnabled()) {
            // 404 rather than 403: an endpoint that is switched off should not
            // confirm that it exists and might work with the right input.
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(ApiResponse.error("Not found"));
        }

        if (!auth.verifyRecoveryCode(text(body, "code"))) {
            log.warn("failed recovery sign-in ip={}", request.getRemoteAddr());
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(ApiResponse.error("Incorrect recovery code"));
        }

        log.warn("staff signed in with the RECOVERY CODE ip={}", request.getRemoteAddr());

        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, auth.sessionCookie(auth.issueSession("recovery")).toString())
                .body(ApiResponse.ok(Map.of("clinic_slug", config.clinicSlug(), "via", "recovery")));
    }

    @PostMapping("/activate")
    @RateLimited(Budget.LOGIN)
    public ResponseEntity<?> activate(@RequestBody(required = false) JsonNode body) {
        return signIn(body, true);
    }

    private ResponseEntity<?> signIn(JsonNode body, boolean activate) {
        var login = named.signIn(field(body, "username"), field(body, "passcode"), field(body, "code"), activate);
        return ResponseEntity.ok().header(HttpHeaders.SET_COOKIE, auth.sessionCookie(login.cookie()).toString())
                .body(session(login.staff()));
    }

    private static String field(JsonNode body, String key) {
        return body == null ? null : body.path(key).textValue();
    }

    @PostMapping("/active")
    @StaffOnly(named = true)
    @RateLimited(Budget.WRITE)
    public ApiResponse<Long> active(@RequestAttribute(StaffSession.REQUEST_ATTRIBUTE) StaffSession staff) {
        return ApiResponse.ok(named.active(staff));
    }

    @PostMapping("/logout")
    public ResponseEntity<?> logout(@CookieValue(name = AuthService.SESSION_COOKIE, required = false) String cookie,
                                    @RequestHeader(name = "X-Staff-ID", required = false) String expectedUser) {
        if (config.namedAccess()) named.logout(cookie, expectedUser);
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, auth.clearedCookie().toString())
                .body(ApiResponse.ok(Map.of("signed_out", true)));
    }

    @GetMapping("/session")
    @StaffOnly
    public ApiResponse<?> session(@RequestAttribute(StaffSession.REQUEST_ATTRIBUTE) StaffSession staff) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("signed_in", true);
        data.put("clinic_slug", staff.clinic());
        data.put("via", staff.via() == null ? "passcode" : staff.via());
        if (staff.email() != null) {
            data.put("email", staff.email());
        }
        data.put("recovery_available", auth.isRecoveryEnabled());
        if (config.namedAccess()) {
            data.put("role", staff.role());
            data.put("username", staff.username());
            data.put("idle_seconds", staff.remainingSeconds());
        }
        return ApiResponse.ok(data);
    }

    // A passcode that arrives as a number or an object is a wrong passcode, not
    // a crash, so anything but a JSON string is passed on as a non-string.
    private static Object text(JsonNode body, String field) {
        if (body == null || !body.has(field)) {
            return null;
        }
        JsonNode value = body.get(field);
        return value.isTextual() ? value.asText() : Boolean.FALSE;
    }
}
