package com.queuelite.integration;

import org.junit.jupiter.api.Test;

/** Two separate browser contexts using the real application and disposable staff accounts. */
class NamedBrowserIT extends NamedDeskBase {
    @Test void exerciseManagerAndReception() throws Exception {
        ClinicBrowser.run(port, PASSWORD, MANAGER);
    }
}
