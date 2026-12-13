package com.queuelite.integration;

import static org.assertj.core.api.Assertions.assertThat;
import com.queuelite.support.ApiTestBase;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

@TestPropertySource(properties = {"OPD_DAILY_LIMIT=1","OPD_REMOTE_LIMIT=1"})
class IntakeLimitTest extends ApiTestBase {
    @Test void lastSlotIsAtomicAndManualReopeningCannotOverbook() {
        resetDay();
        var staff = signedIn();
        var first = CompletableFuture.supplyAsync(() -> issue(staff,"Test One","0000000011").status());
        var second = CompletableFuture.supplyAsync(() -> issue(staff,"Test Two","0000000022").status());
        assertThat(java.util.List.of(first.join(),second.join())).containsExactlyInAnyOrder(201,409);
        assertThat(staff.get(CLINIC+"/queue/today").data().get("at_capacity").asBoolean()).isTrue();
        assertThat(staff.post(CLINIC+"/invitations",null).status()).isEqualTo(409);
        assertThat(api.get(CLINIC+"/board").data().get("registration_closed").asBoolean()).isTrue();
        assertThat(staff.post(CLINIC+"/call-next",null).status()).isEqualTo(200);
    }
}
