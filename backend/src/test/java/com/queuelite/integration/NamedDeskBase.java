package com.queuelite.integration;

import com.queuelite.security.Scrypt;
import com.queuelite.support.ApiTestBase;
import com.queuelite.support.TestDatabase;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

abstract class NamedDeskBase extends ApiTestBase {
    protected static final String MANAGER = "clinic.test";
    protected static final String PASSWORD = "synthetic manager fixture";
    private static final String HASH = Scrypt.hash(PASSWORD);

    @DynamicPropertySource
    static void named(DynamicPropertyRegistry registry) {
        registry.add("STAFF_ACCESS_MODE", () -> "named");
        registry.add("STAFF_MANAGER_ID", () -> MANAGER);
        registry.add("STAFF_MANAGER_HASH", () -> HASH);
        registry.add("STAFF_RECOVERY_CODE_HASH", () -> Scrypt.hash("test recovery code"));
    }

    @BeforeEach
    void freshStaff() {
        resetDay();
        TestDatabase.execute("delete from staff_events;delete from staff_sessions;delete from staff_accounts");
    }
}
