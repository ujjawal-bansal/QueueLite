package com.queuelite.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.queuelite.support.ApiTestBase;
import com.queuelite.support.TestDatabase;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Exercise the deployed app with a populated pre-007 database and then the actual migration. */
class ClinicRolloutTest extends ApiTestBase {
    @Test
    void homepageAndQueueStayReadableWhileTheDatabaseUpgradeIsPending() throws Exception {
        resetDay();
        clock.advance(Duration.ofMinutes(2)); // expire any public listing cached by another test
        String upgrade = Files.readString(Path.of("sql/migrations/007_opd.sql"));
        UUID id = UUID.randomUUID();
        TestDatabase.execute(Files.readString(Path.of("sql/rollback_007.sql")));
        try {
            TestDatabase.execute("""
                    insert into tokens(id, clinic_id, token_number, patient_name, patient_phone, token_day, created_at)
                    values ('%s','%s',1,'Example Visitor','0000000000','%s','%s')
                    """.formatted(id, TestDatabase.CLINIC_ID, queue.today(), queue.now()));

            var listing = api.get("/api/clinic");
            assertThat(listing.status()).isEqualTo(200);
            assertThat(listing.data().path("name").asText()).isEqualTo("Dev Eye Care");
            assertThat(listing.data().has("policy_version")).isFalse();
            assertThat(api.get("/api/clinic").data()).isEqualTo(listing.data());
            assertThat(api.get("/api/clinics/another/board").status()).isEqualTo(404);

            var board = api.get(CLINIC + "/board?token=1");
            assertThat(board.status()).isEqualTo(200);
            assertThat(board.data().path("waiting_count").asInt()).isOne();
            assertThat(board.data().path("queue_read_only").asBoolean()).isTrue();
            assertThat(board.data().toString()).doesNotContain("Example Visitor", "patient_phone", "patient_name");
            var ticket = api.get(CLINIC + "/tokens/" + id);
            assertThat(ticket.status()).isEqualTo(200);
            assertThat(ticket.data().path("queue_read_only").asBoolean()).isTrue();
            assertThat(ticket.data().path("token").path("notify_allowed").asBoolean(true)).isFalse();

            var staff = signedIn();
            assertThat(staff.get(CLINIC + "/queue/today").data().path("queue_read_only").asBoolean()).isTrue();
            assertThat(staff.get(CLINIC + "/follow-ups").data().path("queue_read_only").asBoolean()).isTrue();
            assertThat(issue(staff, "Another Visitor", "0000000001").status()).isEqualTo(503);
            assertThat(staff.post(CLINIC + "/invitations", "{}").status()).isEqualTo(503);
            assertThat(api.post(CLINIC + "/join/preview", "{\"invite\":\"" + id + "\"}").status()).isEqualTo(503);
            assertThat(staff.post(CLINIC + "/tokens/" + id + "/follow-up", "{\"days\":2}").status()).isEqualTo(503);
            assertThat(tokens.findForDay(TestDatabase.CLINIC_ID, queue.today())).hasSize(1);
        } finally {
            TestDatabase.execute(upgrade);
            queue.invalidate(TestDatabase.CLINIC_ID);
        }

        var desk = signedIn();
        assertThat(desk.get(CLINIC + "/queue/today").data().path("policy_version").asInt(-1)).isZero();
        assertThat(api.get(CLINIC + "/board").data().path("queue_read_only").asBoolean()).isFalse();
        assertThat(issue(desk, "Another Visitor", "0000000001").status()).isEqualTo(201);
        resetDay();
    }
}
