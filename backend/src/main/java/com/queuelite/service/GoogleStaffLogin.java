package com.queuelite.service;

import com.google.api.client.googleapis.auth.oauth2.GoogleIdToken;
import com.google.api.client.googleapis.auth.oauth2.GoogleIdTokenVerifier;
import com.google.api.client.http.javanet.NetHttpTransport;
import com.google.api.client.json.gson.GsonFactory;
import com.queuelite.config.AppConfig;
import com.queuelite.exception.ApiException;
import java.io.IOException;
import java.security.GeneralSecurityException;
import java.util.List;
import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

@Service
public class GoogleStaffLogin {
    private static final Logger log = LoggerFactory.getLogger(GoogleStaffLogin.class);
    private final AppConfig config;
    private final GoogleIdTokenVerifier verifier;

    @Autowired
    public GoogleStaffLogin(AppConfig config) {
        this(config, config.googleEnabled()
                ? new GoogleIdTokenVerifier.Builder(new NetHttpTransport(), GsonFactory.getDefaultInstance())
                    .setAudience(List.of(config.googleClientId())).build()
                : null);
    }

    GoogleStaffLogin(AppConfig config, GoogleIdTokenVerifier verifier) {
        this.config = config;
        this.verifier = verifier;
    }

    public String verify(Object credential) {
        if (!config.googleEnabled()) {
            throw ApiException.notFound("Not found");
        }
        if (!(credential instanceof String token) || token.isBlank() || token.length() > 16384) {
            throw rejected();
        }
        GoogleIdToken verified;
        try {
            // The shared verifier caches Google's keys and checks the signature,
            // issuer, audience and timestamps before we read any identity claims.
            verified = verifier.verify(token);
        } catch (GeneralSecurityException | IOException | RuntimeException ex) {
            // Neither the exception detail nor the credential belongs in the logs.
            throw rejected();
        }
        if (verified == null) throw rejected();
        GoogleIdToken.Payload payload = verified.getPayload();
        String email = payload.getEmail();
        if (email == null || !Boolean.TRUE.equals(payload.getEmailVerified())) {
            log.warn("Google staff login refused: unverified email");
            throw new ApiException(HttpStatus.FORBIDDEN, "A verified Google email is required.");
        }
        email = email.toLowerCase(Locale.ROOT);
        // A third-party email may have changed hands after initial verification.
        if (!email.endsWith("@gmail.com") && (payload.getHostedDomain() == null
                || payload.getHostedDomain().isBlank())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Use a Gmail or Google Workspace account.");
        }
        if (!config.staffGoogleEmails().contains(email)) {
            log.warn("Google staff login refused: account not listed");
            throw new ApiException(HttpStatus.FORBIDDEN, "This account is not on the clinic staff list.");
        }
        return email;
    }

    private static ApiException rejected() {
        log.warn("Google staff login refused: credential verification failed");
        return new ApiException(HttpStatus.UNAUTHORIZED, "Google sign-in failed. Try again or use the passcode.");
    }
}
