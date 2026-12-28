package com.queuelite.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.queuelite.support.Api;
import com.queuelite.support.TestDatabase;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.Test;

class StaffAccessTest extends NamedDeskBase {
    private static final String TEAM = CLINIC + "/staff";
    private static final String SESSION = "/api/auth/session";
    private static final String USER = "desk.raj";
    private static final String PASS = "synthetic desk fixture";

    private Api.Response login(Api client, String id, String password) {
        return client.keepCookie(client.post("/api/auth/login",
                "{\"username\":\"%s\",\"passcode\":\"%s\",\"role\":\"manager\"}".formatted(id, password)));
    }

    private Api manager() {
        Api manager = new Api(port);
        assertThat(login(manager, MANAGER, PASSWORD).status()).isEqualTo(200);
        return manager;
    }

    private Api.Response manage(Api owner, String action, int revision) {
        return owner.post(TEAM, "{\"username\":\"%s\",\"action\":\"%s\",\"revision\":%d}"
                .formatted(USER, action, revision));
    }

    private String create(Api owner) {
        var response = manage(owner, "create", 0);
        assertThat(response.status()).isEqualTo(200);
        return response.data().get("code").asText();
    }

    private Api.Response activate(Api client, String code) {
        return client.keepCookie(client.post("/api/auth/activate",
                "{\"username\":\"%s\",\"code\":\"%s\",\"passcode\":\"%s\"}".formatted(USER, code, PASS)));
    }

    @Test void sharedCredentialsCannotEnterAndAnonymousResponseOnlyHintsTheMode() {
        var hint = api.get(SESSION);
        assertThat(hint.status()).isEqualTo(401);
        assertThat(hint.body().path("named_access").asBoolean()).isTrue();
        assertThat(hint.text()).doesNotContain(MANAGER, "accounts");
        assertThat(api.signIn(PASSCODE).status()).isEqualTo(401);
        assertThat(api.post("/api/auth/recover", "{\"code\":\"test recovery code\"}").status()).isEqualTo(404);
        assertThat(login(api, "unknown", PASSWORD).status()).isEqualTo(401);
        assertThat(login(api, MANAGER, PASS).status()).isEqualTo(401);
        assertThat(api.get(TEAM).status()).isEqualTo(401);
        Api owner = manager();
        assertThat(owner.get("/api/clinics/another/staff").status()).isEqualTo(404);
        assertThat(owner.post(TEAM, "{\"username\":\"clinic.test\",\"action\":\"create\"}").status()).isEqualTo(400);
        assertThat(owner.post(TEAM, "{\"username\":\"bad ID\",\"action\":\"create\"}").status()).isEqualTo(400);
        assertThat(owner.get(TEAM).text()).doesNotContain("unknown", "bad ID", PASSWORD);
    }

    @Test void googleCannotGrantSharedAccessInNamedMode() {
        assertThat(api.get("/api/auth/methods").data().path("google_client_id").asText("")).isEmpty();
        assertThat(api.post("/api/auth/google", "{}").status()).isEqualTo(404);
        assertThat(api.get(SESSION).status()).isEqualTo(401);
    }

    @Test void staleTabCannotChangeRecordsOrSignOutTheNewIdentity() {
        Api desk = manager();
        desk.visibleStaff(USER);
        assertThat(desk.get(TEAM).status()).isEqualTo(401);
        assertThat(issue(desk, "Fake Visit", "0000000000").status()).isEqualTo(401);
        assertThat(desk.post("/api/auth/logout", null).status()).isEqualTo(401);
        desk.visibleStaff(MANAGER);
        assertThat(desk.get(SESSION).status()).isEqualTo(200);
        assertThat(desk.get(CLINIC + "/queue/today").data().get("tokens").size()).isZero();
    }

    @Test void oneActivationWinsAndOnlyTheFirstResponseContainsTheSecret() throws Exception {
        Api owner = manager();
        String code = create(owner);
        assertThat(manage(owner, "create", 0).status()).isEqualTo(409);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var a = pool.submit(() -> activate(new Api(port), code).status());
            var b = pool.submit(() -> activate(new Api(port), code).status());
            assertThat(new int[]{a.get(), b.get()}).containsExactlyInAnyOrder(200, 401);
        }
        assertThat(activate(api, code).status()).isEqualTo(401);
        assertThat(owner.get(TEAM).text()).contains("active", "activated").doesNotContain(code, PASS, "hash", "scrypt");
        assertThat(login(api, USER, PASS).data().path("role").asText()).isEqualTo("reception");
    }

    @Test void receptionCanWorkTheQueueButCannotManageOrExportEvenByDirectRequest() {
        Api owner = manager();
        assertThat(activate(api, create(owner)).status()).isEqualTo(200);
        assertThat(api.get(TEAM).status()).isEqualTo(403);
        assertThat(manage(api, "disable", 1).status()).isEqualTo(403);
        assertThat(api.get(CLINIC + "/report").status()).isEqualTo(403);
        assertThat(api.post(CLINIC + "/report/export", null).status()).isEqualTo(403);
        String avail = CLINIC + "/availability";
        assertThat(api.post(avail, "{\"policy_version\":0,\"action\":\"close\"}").status()).isEqualTo(403);
        assertThat(api.post(avail, "{\"policy_version\":0,\"action\":\"pause\"}").status()).isEqualTo(200);
        assertThat(api.post(avail, "{\"policy_version\":1,\"action\":\"resume\"}").status()).isEqualTo(200);
        String body = """
                {"request_id":"b718c5d0-b910-4ce9-aedd-eae454a2f4ef","patient_name":"Synthetic Visitor",
                "patient_phone":"0000000012"}
                """;
        var token = api.post(CLINIC + "/tokens", body).data();
        assertThat(api.post(CLINIC + "/tokens", body).data().get("replayed").asBoolean()).isTrue();
        String path = CLINIC + "/tokens/" + token.path("id").asText();
        assertThat(api.patch(path + "/call-in", null).status()).isEqualTo(403);
        assertThat(api.post(CLINIC + "/call-next", null).status()).isEqualTo(400);
        assertThat(api.patch(path + "/done", "{}").status()).isEqualTo(400);
        assertThat(api.patch(path + "/done", "{\"revision\":0}").status()).isEqualTo(409);
        assertThat(api.post(CLINIC + "/call-next", "{\"expected_current\":null,\"revision\":0,\"expected_next\":"
                + token.get("id") + "}").status()).isEqualTo(200);
        assertThat(api.patch(path + "/done", "{\"revision\":1}").status()).isEqualTo(200);
        assertThat(api.post(path + "/follow-up", "{\"days\":3,\"note\":\"Private example\"}").status()).isEqualTo(201);
        assertThat(api.get(CLINIC + "/follow-ups").status()).isEqualTo(200);
        assertThat(owner.get(CLINIC + "/report").status()).isEqualTo(200);
        assertThat(owner.post(CLINIC + "/report/export", null).status()).isEqualTo(200);
        assertThat(owner.post(avail, "{\"policy_version\":2,\"action\":\"close\"}").status()).isEqualTo(200);
        assertThat(owner.get(TEAM).text()).containsOnlyOnce("\"register\"").containsOnlyOnce("\"done\"")
                .contains("report_view","report_export","call_next","follow_ups_view","follow_up","close",
                        "\"token_number\":1", "2026-08-28", USER)
                .doesNotContain("Synthetic Visitor","0000000012","Private example",token.get("id").asText());
    }

    @Test void staleAdministrationCannotDisableNewAccountAndResetRevokesAllDevices() {
        Api owner = manager();
        String code = create(owner);
        activate(api, code);
        Api second = new Api(port);
        assertThat(login(second, USER, PASS).status()).isEqualTo(200);
        assertThat(manage(owner, "disable", 0).status()).isEqualTo(409);
        assertThat(api.get(SESSION).status()).isEqualTo(200);
        String next = manage(owner, "reset", 1).data().get("code").asText();
        assertThat(api.get(SESSION).status()).isEqualTo(401);
        assertThat(second.get(CLINIC + "/queue/today").status()).isEqualTo(401);
        assertThat(login(api, USER, PASS).status()).isEqualTo(401);
        assertThat(activate(api, code).status()).isEqualTo(401);
        assertThat(activate(api, next).status()).isEqualTo(200);
        assertThat(manage(owner, "disable", 3).status()).isEqualTo(200);
        assertThat(api.get(SESSION).status()).isEqualTo(401);
        assertThat(login(api, USER, PASS).status()).isEqualTo(401);
        assertThat(owner.get(TEAM).text()).contains("disabled").doesNotContain(code, next);
    }

    @Test void backgroundPollingCannotExtendSessionsOrRedeemExpiredCode() {
        Api owner = manager();
        String code = create(owner);
        clock.advance(Duration.ofMinutes(14));
        assertThat(owner.get(CLINIC + "/queue/today").status()).isEqualTo(200);
        clock.advance(Duration.ofMinutes(1));
        assertThat(owner.get(SESSION).status()).isEqualTo(401);
        assertThat(owner.post("/api/auth/active", null).status()).isEqualTo(401);
        assertThat(activate(api, code).status()).isEqualTo(401);
        assertThat(manager().get(TEAM).text()).contains("expired");
    }

    @Test void activityExtendsIdleTimeOnlyUntilAbsoluteExpiryAndLogoutKillsCookie() {
        Api owner = manager();
        for (int i = 0; i < 51; i++) {
            clock.advance(Duration.ofMinutes(14));
            assertThat(owner.post("/api/auth/active", null).status()).isEqualTo(200);
        }
        clock.advance(Duration.ofMinutes(6));
        assertThat(owner.get(SESSION).status()).isEqualTo(401);
        owner = manager();
        assertThat(owner.post("/api/auth/logout", null).status()).isEqualTo(200);
        assertThat(owner.get(SESSION).status()).isEqualTo(401);
        assertThat(manager().get(TEAM).text()).contains("sign_out");
    }

    @Test void failedAuditRollsBackIssuance() {
        Api owner = manager();
        TestDatabase.execute("alter table staff_events add constraint synthetic_failure check (action <> 'register')");
        try {
            assertThat(issue(owner, "Fake Visit", "0000000000").status()).isEqualTo(500);
            assertThat(owner.get(CLINIC + "/queue/today").data().get("tokens").size()).isZero();
        } finally {
            TestDatabase.execute("alter table staff_events drop constraint synthetic_failure");
        }
    }

    @Test void migrationIsRepeatableAndRollbackProtectsHistory() throws Exception {
        String rollback = Files.readString(Path.of("sql/rollback_008.sql"));
        String migrate = Files.readString(Path.of("sql/migrations/008_staff.sql"));
        TestDatabase.execute(rollback);
        TestDatabase.execute(migrate);
        TestDatabase.execute(migrate);
        manager();
        assertThatThrownBy(() -> TestDatabase.execute(rollback)).hasMessageContaining("Preserve accounts");
        assertThat(manager().get(TEAM).text()).contains("sign_in");
    }

    @Test void activationAndSignInShareTheLoginBudget() {
        for (int i = 0; i < 30; i++) assertThat(api.post("/api/auth/activate", "{}").status()).isEqualTo(401);
        assertThat(login(api, MANAGER, PASSWORD).status()).isEqualTo(429);
    }
}
