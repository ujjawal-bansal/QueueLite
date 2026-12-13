package com.queuelite.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import com.fasterxml.jackson.databind.JsonNode;
import com.queuelite.support.Api;
import com.queuelite.support.ApiTestBase;
import com.queuelite.support.TestDatabase;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.stream.IntStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class AutomationTest extends ApiTestBase {
    private Api staff;
    private static final String REG = CLINIC + "/tokens";
    private static final String NEXT = CLINIC + "/call-next";
    private static final String JOIN = CLINIC + "/join";
    private static final String INVITE = CLINIC + "/invitations";

    @BeforeEach void start() {
        resetDay();
        staff = signedIn();
    }

    private String body(String name) {
        return """
                {"patient_name":"%s","patient_phone":"0000000001","request_id":"%s","notify_allowed":true}
                """.formatted(name, UUID.randomUUID()).trim();
    }

    private String invitation() {
        String code = staff.post(INVITE, null).data().get("code").asText();
        return body("Remote Person").replace("}", ",\"consent\":true,\"invite\":\"" + code + "\"}");
    }

    private String guarded(JsonNode next) {
        return "{\"expected_current\":null,\"revision\":0,\"expected_next\":" + next.get("id") + "}";
    }

    private String id(JsonNode token) { return token.get("id").asText(); }

    private List<Api.Response> race(int count, java.util.function.IntFunction<Api.Response> action) {
        try (var pool = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
            var jobs = IntStream.range(0, count).mapToObj(i ->
                    CompletableFuture.supplyAsync(() -> action.apply(i), pool)).toList();
            return jobs.stream().map(CompletableFuture::join).toList();
        }
    }

    @Test void retrySameRequestOnceAndOnlyOnceAcrossDesks() {
        String payload = body("Shared");
        var results = race(12, i -> staff.post(REG, payload));
        assertThat(results.stream().filter(r -> r.status() == 201)).hasSize(1);
        assertThat(results.stream().filter(r -> r.status() == 200)).hasSize(11);
        assertThat(results.stream().map(r -> id(r.data())).distinct()).hasSize(1);
        assertThat(notifier.of("issued")).hasSize(1);
        assertThat(staff.post(REG, payload.replace("Shared", "Other")).status()).isEqualTo(409);
        assertThat(staff.post(REG, body(" SHARED ")).status()).isEqualTo(409);
        assertThat(staff.post(REG, body("Shared").replace("}", ",\"separate\":true}")).status()).isEqualTo(201);
    }

    @Test void concurrentRegistrationsAreContiguousAndDistinct() {
        var results = race(24, i -> staff.post(REG, body("Visitor " + i)));
        assertThat(results).allMatch(r -> r.status() == 201);
        assertThat(results.stream().map(r -> r.data().get("token_number").asInt()).sorted().toList())
                .isEqualTo(IntStream.rangeClosed(1,24).boxed().toList());
    }

    @Test void twoStaffConfirmationsOnlyAdvanceOnceAndRecordDuration() {
        JsonNode first = staff.post(REG, body("First")).data();
        JsonNode second = staff.post(REG, body("Second")).data();
        Api other = signedIn();
        var calls = race(2, i -> (i == 0 ? staff : other).post(NEXT, guarded(first)));
        assertThat(calls.stream().map(Api.Response::status)).containsExactlyInAnyOrder(200,409);
        assertThat(staff.post(NEXT, guarded(second)).status()).isEqualTo(409);
        clock.advance(Duration.ofMinutes(5));
        assertThat(staff.post(NEXT, guarded(second).replace(":null", ":" + first.get("id"))).status()).isEqualTo(200);
        var visits = staff.get(CLINIC + "/queue/today").data().get("tokens");
        assertThat(visits.at("/0/completed_at").asText()).isEqualTo(visits.at("/1/called_in_at").asText());
        assertThat(visits.at("/0/status").asText()).isEqualTo("done");
        assertThat(staff.patch(REG + "/" + id(first) + "/restore", "{\"revision\":0}").status()).isEqualTo(409);
        assertThatThrownBy(() -> TestDatabase.execute("update tokens set status='in_progress'"))
                .hasMessageContaining("tokens_one_consultation");
    }

    private static final String PREVIEW = JOIN + "/preview";

    @Test void previewIsPrivateAndReservesNothingAndDoesNotPreventRecovery() {
        String code = staff.post(INVITE, null).data().get("code").asText();
        String request = "{\"invite\":\"" + code + "\"}";
        var result = api.post(PREVIEW, request);
        assertThat(result.status()).isEqualTo(200);
        assertThat(result.text()).doesNotContain(code, "patient_", "token_number", "tracking_url", "request_id");
        assertThat(result.data().path("as_of").asText()).isEqualTo(clock.instant().toString());
        assertThat(result.data().path("earliest_ready_at").asText()).isEqualTo(clock.instant().toString());
        assertThat(result.data().path("expires_at").asText()).isEqualTo(clock.instant().plusSeconds(900).toString());
        assertThat(api.post(PREVIEW, request.replace(code, UUID.randomUUID().toString())).status()).isEqualTo(409);
        assertThat(staff.get(CLINIC + "/queue/today").data().get("total_today").asInt()).isZero();
        for (int i = 0; i < 6; i++) staff.post(REG, body("Local " + i));
        var revised = api.post(PREVIEW, request).data();
        assertThat(Instant.parse(revised.path("earliest_ready_at").asText())).isAfter(clock.instant());
        String payload = body("Remote").replace("}", ",\"consent\":true," + request.substring(1));
        var joined = api.post(JOIN, payload).data();
        assertThat(joined.path("token_number").asInt()).isEqualTo(7);
        assertThat(api.post(PREVIEW, request).status()).isEqualTo(409);
        assertThat(api.post(JOIN, payload).data()).isEqualTo(joined);
        var tracker = api.get(REG + "/" + id(joined)).data();
        assertThat(tracker.get("earliest_ready_at")).isEqualTo(revised.get("earliest_ready_at"));
        assertThat(tracker.get("estimated_ready_at")).isEqualTo(revised.get("estimated_ready_at"));
        assertThat(tracker.get("latest_ready_at")).isEqualTo(revised.get("latest_ready_at"));
    }

    @Test void previewReflectsPauseClosingAndInvalidation() {
        String code = staff.post(INVITE, null).data().get("code").asText();
        String request = "{\"invite\":\"" + code + "\"}";
        String url = CLINIC + "/availability";
        staff.post(url, "{\"action\":\"pause\",\"policy_version\":0}");
        assertThat(api.post(PREVIEW, request).data().get("paused_until").isTextual()).isTrue();
        staff.post(url, "{\"action\":\"close\",\"policy_version\":1}");
        assertThat(api.post(PREVIEW, request).status()).isEqualTo(409);
        staff.post(url, "{\"action\":\"open\",\"policy_version\":2}");
        clock.advance(Duration.ofMinutes(15));
        assertThat(api.post(PREVIEW, request).status()).isEqualTo(409);
    }

    @Test void remoteRequiresConsentAndOneInvitationAndNeverAnnouncesAnAbsentPatient() {
        assertThat(api.post(INVITE, null).status()).isEqualTo(401);
        String payload = invitation();
        assertThat(api.post(JOIN, payload.replace("consent\":true","consent\":false")).status()).isEqualTo(400);
        var joined = api.post(JOIN, payload);
        assertThat(joined.status()).isEqualTo(200);
        assertThat(joined.text()).doesNotContain("name","phone","invite");
        assertThat(api.post(JOIN,payload).data()).isEqualTo(joined.data());
        assertThat(api.post(JOIN,payload.replace("request_id","other")).status()).isNotEqualTo(200);
        assertThat(api.post(JOIN,payload.replaceFirst("request_id\":\"[^\"]+", "request_id\":\"" + UUID.randomUUID())).status()).isEqualTo(409);
        String resource = REG + "/" + id(joined.data());
        assertThat(api.get(resource).data().at("/token/status").asText()).isEqualTo("reserved");
        assertThat(api.patch(resource+"/check-in", null).status()).isEqualTo(401);
        assertThat(staff.post(NEXT,null).status()).isEqualTo(409);
        assertThat(staff.patch(resource+"/call-in",null).status()).isEqualTo(409);
        assertThat(staff.patch(resource+"/check-in","{\"revision\":0}").data().get("passed_at_check_in"))
                .isEqualTo(com.fasterxml.jackson.databind.node.BooleanNode.FALSE);
        assertThat(staff.patch(resource+"/check-in",null).status()).isEqualTo(409);
        assertThat(staff.post(NEXT,null).status()).isEqualTo(200);
        assertThat(notifier.sent).isEmpty();
    }

    @Test void aLaterCallMovesALateArrivalBehindPeopleAlreadyWaiting() {
        String path = REG + "/" + id(api.post(JOIN,invitation()).data());
        staff.post(REG,body("Early"));
        JsonNode waiting = staff.post(REG,body("Still waiting")).data();
        staff.post(NEXT,null);
        var delayed = api.get(path).data();
        assertThat(delayed.get("missed_window").asBoolean()).isTrue();
        assertThat(delayed.get("patients_ahead").asInt()).isOne();
        assertThat(staff.patch(path+"/check-in",null).data().get("passed_at_check_in").booleanValue()).isTrue();
        assertThat(api.get(path).text()).doesNotContain("passed_at_check_in");
        assertThat(id(staff.post(NEXT,null).data())).isEqualTo(id(waiting));
        assertThat(api.get(path).data().at("/token/checked_in_at").isTextual()).isTrue();
    }

    @Test void restoringAndSchedulingTheSameVisitCannotBothWin() {
        String resource = REG + "/" + id(staff.post(REG, body("Follow Up")).data());
        staff.post(NEXT, null);
        assertThat(staff.patch(resource + "/done", null).status()).isEqualTo(200);
        var responses = race(2, i -> i == 0 ? staff.patch(resource + "/restore", null)
                : staff.post(resource + "/follow-up", "{\"days\":7}"));
        assertThat(responses.stream().filter(r -> r.status() == 409)).hasSize(1);
        assertThat(responses.stream().filter(r -> r.status() / 100 == 2)).hasSize(1);
        var visit = staff.get(CLINIC + "/queue/today").data().at("/tokens/0");
        boolean scheduled = "scheduled".equals(visit.path("follow_up_status").asText());
        assertThat(visit.get("status").asText()).isEqualTo(scheduled ? "done" : "waiting");
    }

    @Test void repeatedDeferralsKeepTheirPlaceBeforeFutureArrivals() {
        JsonNode first = staff.post(REG, body("First")).data();
        JsonNode second = staff.post(REG, body("Second")).data();
        JsonNode third = staff.post(REG, body("Third")).data();
        for (var visit : List.of(first, second, third))
            assertThat(staff.patch(REG + "/" + id(visit) + "/push-back", "{\"places\":5}").status()).isEqualTo(200);
        JsonNode fourth = staff.post(REG, body("New arrival")).data();
        for (var visit : List.of(first, second, third, fourth))
            assertThat(id(staff.post(NEXT, null).data())).isEqualTo(id(visit));
    }

    @Test void cancelledAndExpiredInvitationsCannotEnterTheQueue() {
        String path = REG + "/" + id(api.post(JOIN,invitation()).data());
        assertThat(staff.patch(path+"/cancel", null).status()).isEqualTo(200);
        assertThat(staff.patch(path+"/check-in",null).status()).isEqualTo(409);
        String expired = invitation();
        clock.advance(Duration.ofMinutes(16));
        assertThat(api.post(JOIN,expired).status()).isEqualTo(409);
    }

    @Test void pauseKeepsActiveVisitAndBlocksCallsAndClosureOnlyStopsIntake() {
        JsonNode active = staff.post(REG,body("First")).data();
        staff.post(NEXT,null);
        JsonNode later = staff.post(REG,body("Second")).data();
        String url = CLINIC + "/availability";
        String pause = "{\"action\":\"pause\",\"policy_version\":0}";
        assertThat(api.post(url,pause).status()).isEqualTo(401);
        assertThat(staff.post(url,pause).status()).isEqualTo(200);
        assertThat(staff.post(url,pause).status()).isEqualTo(409);
        assertThat(staff.post(NEXT,null).status()).isEqualTo(409);
        var status = api.get(REG + "/" + id(later)).data();
        assertThat(Instant.parse(status.get("earliest_ready_at").asText())).isEqualTo(clock.instant().plusSeconds(900));
        assertThat(staff.post(url,"{\"action\":\"close\",\"policy_version\":1}").status()).isEqualTo(200);
        assertThat(staff.post(REG,body("After close")).status()).isEqualTo(409);
        assertThat(staff.post(INVITE,null).status()).isEqualTo(409);
        clock.advance(Duration.ofMinutes(16));
        assertThat(api.get(REG + "/" + id(active)).data().at("/token/status").asText()).isEqualTo("in_progress");
        assertThat(staff.post(NEXT,null).status()).isEqualTo(200);
    }

    @Test void cacheCannotCrossMidnightAndOldVisitCannotAffectToday() {
        clock.set(Instant.parse("2026-08-28T18:29:59Z"));
        staff = signedIn();
        String yesterday = REG + "/" + id(staff.post(REG,body("Yesterday")).data());
        api.get(yesterday);
        clock.advance(Duration.ofSeconds(1));
        assertThat(api.get(CLINIC+"/board").data().get("waiting_count").asInt()).isZero();
        staff.post(REG,body("Today"));
        staff.post(NEXT,null);
        assertThat(staff.patch(yesterday+"/call-in",null).status()).isEqualTo(404);
        assertThat(api.get(yesterday).text()).doesNotContain("Yesterday");
        assertThat(api.get(yesterday).data().get("estimated_ready_at").isNull()).isTrue();
        assertThat(api.get(CLINIC+"/board").data().get("current_token_number").asInt()).isOne();
    }

    @Test void noAutomaticMessagesWithoutOptInAndPatientCanMuteLater() {
        staff.post(REG,body("No messages").replace("true","false"));
        assertThat(notifier.sent).isEmpty();
        JsonNode visit = staff.post(REG,body("Private Person")).data();
        String path = REG + "/" + id(visit);
        assertThat(api.get(path).headers().firstValue("Cache-Control").orElse("")).contains("no-store");
        assertThat(api.get(path).text()).doesNotContain("Person","0000000001","registration_key");
        assertThat(api.post(path+"/mute",null).status()).isEqualTo(200);
        staff.post(NEXT,null);
        assertThat(notifier.of("your_turn")).isEmpty();
        assertThat(api.get(path).data().get("estimated_ready_at").asText()).isEqualTo(clock.instant().plusSeconds(360).toString());
    }

    @Test void rollbackRefusesLiveDataAndCleanSchemaCanBeMigratedTwice() throws Exception {
        String up = Files.readString(Path.of("sql/migrations/007_opd.sql"));
        String down = Files.readString(Path.of("sql/rollback_007.sql"));
        TestDatabase.execute(down);
        TestDatabase.execute(up);
        TestDatabase.execute(up);
        staff.post(REG,body("Protect"));
        assertThatThrownBy(() -> TestDatabase.execute(down)).hasMessageContaining("OPD activity");
        assertThat(staff.get(CLINIC+"/queue/today").data().get("total_today").asInt()).isOne();
    }
}
