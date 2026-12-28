package com.queuelite.service;

import com.queuelite.config.AppConfig;
import com.queuelite.model.StaffSession;
import com.queuelite.security.Scrypt;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Date;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Service;

@Service
public class AuthService {

    public static final String SESSION_COOKIE = "ql_session";

    private final AppConfig config;
    private final Clock clock;
    private final SecretKey key;

    public AuthService(AppConfig config, Clock clock) {
        this.config = config;
        this.clock = clock;
        this.key = new SecretKeySpec(config.sessionSecret().getBytes(StandardCharsets.UTF_8), "HmacSHA256");
    }

    public boolean verifyPasscode(Object passcode) {
        return !config.namedAccess() && Scrypt.verify(passcode, config.staffPasscodeHash(), "STAFF_PASSCODE_HASH");
    }

    public boolean isRecoveryEnabled() {
        return !config.namedAccess() && !config.staffRecoveryCodeHash().isEmpty();
    }

    /**
     * The break-glass code. False rather than an exception when none is
     * configured, so a deployment that never set one simply has no second door.
     */
    public boolean verifyRecoveryCode(Object code) {
        if (!isRecoveryEnabled()) {
            return false;
        }
        return Scrypt.verify(code, config.staffRecoveryCodeHash(), "STAFF_RECOVERY_CODE_HASH");
    }

    /**
     * An HS256 JWT with the same claims the Node API issued, so a desk that was
     * signed in before the switch stays signed in after it.
     *
     * {@code via} records how the session was obtained, so the dashboard can
     * keep telling staff they are on the break-glass code.
     */
    public String issueSession(String via) {
        return issueSession(via, null);
    }

    public String issueSession(String via, String email) {
        Instant now = clock.instant();
        return Jwts.builder()
                .claim("role", "staff")
                .claim("clinic", config.clinicSlug())
                .claim("via", via)
                .claim("email", email)
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plus(sessionTtl())))
                .signWith(key, Jwts.SIG.HS256)
                .compact();
    }

    public StaffSession readSession(String token) {
        if (token == null || token.isEmpty()) {
            return null;
        }
        try {
            Claims claims = Jwts.parser()
                    .verifyWith(key)
                    .clock(() -> Date.from(clock.instant()))
                    .build()
                    .parseSignedClaims(token)
                    .getPayload();
            if (config.namedAccess() || !config.clinicSlug().equals(claims.get("clinic"))
                    || !"staff".equals(claims.get("role")) || claims.getExpiration() == null) return null;
            String via = claims.get("via", String.class);
            String email = claims.get("email", String.class);
            if ("google".equals(via) && (email == null || !config.staffGoogleEmails().contains(email))) {
                return null;
            }
            return new StaffSession(
                    claims.get("role", String.class),
                    claims.get("clinic", String.class),
                    via, email);
        } catch (JwtException | IllegalArgumentException error) {
            return null;
        }
    }

    public ResponseCookie sessionCookie(String value) {
        return cookie(value, sessionTtl());
    }

    public ResponseCookie clearedCookie() {
        return cookie("", Duration.ZERO);
    }

    private ResponseCookie cookie(String value, Duration maxAge) {
        return ResponseCookie.from(SESSION_COOKIE, value)
                .httpOnly(true)
                .secure(config.isProduction())
                .sameSite(config.isProduction() ? "None" : "Lax")
                .maxAge(maxAge)
                .path("/")
                .build();
    }

    public Duration sessionTtl() {
        return Duration.ofSeconds(Math.round(config.sessionTtlHours() * 3600));
    }
}
