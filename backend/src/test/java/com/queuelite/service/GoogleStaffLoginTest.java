package com.queuelite.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import com.google.api.client.googleapis.auth.oauth2.GoogleIdToken;
import com.google.api.client.googleapis.auth.oauth2.GoogleIdTokenVerifier;
import com.queuelite.config.AppConfig;
import com.queuelite.exception.ApiException;
import com.queuelite.support.MutableClock;
import java.io.IOException;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class GoogleStaffLoginTest {
    private final AppConfig config = mock(AppConfig.class);
    private final GoogleIdTokenVerifier verifier = mock(GoogleIdTokenVerifier.class);
    private final GoogleStaffLogin login = new GoogleStaffLogin(config, verifier);

    @BeforeEach
    void setup() {
        when(config.googleEnabled()).thenReturn(true);
        when(config.staffGoogleEmails()).thenReturn(List.of("desk@gmail.com", "desk@example.org"));
    }

    private void verified(String email, boolean confirmed, String domain) throws Exception {
        GoogleIdToken token = mock(GoogleIdToken.class);
        GoogleIdToken.Payload claims = new GoogleIdToken.Payload();
        claims.setEmail(email);
        claims.setEmailVerified(confirmed);
        if (domain != null) claims.setHostedDomain(domain);
        when(token.getPayload()).thenReturn(claims);
        when(verifier.verify("signed")).thenReturn(token);
    }

    @Test
    void aListedAccountGetsARevocableSession() throws Exception {
        verified("Desk@Gmail.com", true, null);
        String email = login.verify("signed");
        assertThat(email).isEqualTo("desk@gmail.com");
        when(config.sessionSecret()).thenReturn("a".repeat(48));
        when(config.sessionTtlHours()).thenReturn(12.0);
        when(config.clinicSlug()).thenReturn("desk");
        AuthService auth = new AuthService(config, new MutableClock());
        String cookie = auth.issueSession("google", email);
        assertThat(auth.readSession(cookie).email()).isEqualTo(email);
        when(config.staffGoogleEmails()).thenReturn(List.of());
        assertThat(auth.readSession(cookie)).isNull();
    }

    @Test
    void aWorkspaceAccountNeedsGoogleAuthorityOverTheEmail() throws Exception {
        verified("desk@example.org", true, null);
        assertThatThrownBy(() -> login.verify("signed")).isInstanceOf(ApiException.class);
        verified("desk@example.org", true, "example.org");
        assertThat(login.verify("signed")).isEqualTo("desk@example.org");
    }

    @Test
    void unverifiedAndUnlistedEmailsCannotEnter() throws Exception {
        verified("desk@gmail.com", false, null);
        assertThatThrownBy(() -> login.verify("signed")).isInstanceOf(ApiException.class);
        verified("other@gmail.com", true, null);
        assertThatThrownBy(() -> login.verify("signed")).isInstanceOf(ApiException.class);
    }

    @Test
    void invalidTokensAndVerificationFailuresAreRejected() throws Exception {
        assertThatThrownBy(() -> login.verify(false)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> login.verify("invalid")).isInstanceOf(ApiException.class);
        when(verifier.verify("unavailable")).thenThrow(new IOException("private detail"));
        assertThatThrownBy(() -> login.verify("unavailable")).isInstanceOf(ApiException.class)
                .hasMessageNotContaining("private detail");
    }
}
