package com.queuelite.integration;

import static org.assertj.core.api.Assertions.assertThat;
import com.queuelite.support.ApiTestBase;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.CompletableFuture;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

/** Explicit local diagnostic, no timing threshold in CI. Run with -Dtest=PerformanceIT. */
class PerformanceIT extends ApiTestBase {
    @Test void measureSyntheticTwoHundredVisitDay() {
        resetDay();
        var staff = signedIn();
        int queries = tokens.todayReads();
        long[] writes = new long[200];
        String last = "";
        for (int i=0; i<writes.length; i++) {
            long start = System.nanoTime();
            var response = issue(staff, "Synthetic " + i, "0000000%03d".formatted(i));
            writes[i] = System.nanoTime() - start;
            assertThat(response.status()).isEqualTo(201);
            last = response.data().get("id").asText();
        }
        Arrays.sort(writes);
        int writeQueries = tokens.todayReads()-queries;
        queue.invalidate(com.queuelite.support.TestDatabase.CLINIC_ID);
        queries = tokens.todayReads();
        String url = CLINIC + "/tokens/" + last;
        long start = System.nanoTime();
        var polls = IntStream.range(0,100).mapToObj(i ->
                CompletableFuture.supplyAsync(() -> api.get(url))).toList();
        for (var poll : polls) assertThat(poll.join().status()).isEqualTo(200);
        double wall = (System.nanoTime()-start)/1e6;
        System.out.printf(Locale.ROOT,"LOCAL_OPD createP50Ms=%.2f createP95Ms=%.2f writeDayReads=%d "
                + "poll100WallMs=%.2f pollDayReads=%d%n",writes[99]/1e6,writes[189]/1e6,
                writeQueries,wall,tokens.todayReads()-queries);
        assertThat(tokens.todayReads()-queries).isEqualTo(1);
    }
}
