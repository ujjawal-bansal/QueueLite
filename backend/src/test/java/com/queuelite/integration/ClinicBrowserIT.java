package com.queuelite.integration;

import static org.assertj.core.api.Assertions.assertThat;
import com.queuelite.support.ApiTestBase;
import com.queuelite.support.TestDatabase;
import java.time.Duration;
import org.junit.jupiter.api.Test;

/** Opt-in browser suite. A real isolated Spring server, recording notifier and disposable database. */
class ClinicBrowserIT extends ApiTestBase {
    @Test void exercisePatientAndDesk() throws Exception {
        resetDay();
        TestDatabase.execute("""
            update clinics set doctor_name='Dr. A. Kumar',phone='+910000000000',maps_url=null
              where slug='test-clinic'
            """);
        clock.advance(Duration.ofMinutes(-24));
        var desk = signedIn();
        for (int i = 0; i < 12; i++) {
            assertThat(issue(desk, "Visitor " + (i + 1), "00000000%02d".formatted(i)).status()).isEqualTo(201);
            clock.advance(Duration.ofMinutes(2));
        }
        notifier.reset();
        ClinicBrowser.run(port, PASSCODE, null);
    }
}
