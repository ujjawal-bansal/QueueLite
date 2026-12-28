package com.queuelite.integration;

import static org.assertj.core.api.Assertions.assertThat;
import java.io.File;
import java.util.concurrent.TimeUnit;

final class ClinicBrowser {
    private ClinicBrowser() {}

    static void run(int port, String passcode, String manager) throws Exception {
        var command = new ProcessBuilder("npm","run","test:browser","--","--workers=1")
                .directory(new File("../frontend")).redirectErrorStream(true)
                .redirectOutput(new File(manager == null ? "target/clinic-browser.log" : "target/named-browser.log"));
        command.environment().put("OPD_TEST_PORT", Integer.toString(port));
        command.environment().put("OPD_TEST_PASSCODE", passcode);
        if (manager == null) command.environment().remove("OPD_TEST_MANAGER");
        else command.environment().put("OPD_TEST_MANAGER", manager);
        Process browser = command.start();
        try {
            assertThat(browser.waitFor(110, TimeUnit.SECONDS)).isTrue();
            assertThat(browser.exitValue()).isZero();
        } finally {
            browser.destroyForcibly();
        }
    }
}
