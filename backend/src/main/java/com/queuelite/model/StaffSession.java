package com.queuelite.model;

/** Verified staff identity and remaining idle allowance for the current request. */
public record StaffSession(String role, String clinic, String via, String username,
                           java.util.UUID sessionId, long remainingSeconds, String email) {

    public StaffSession(String role, String clinic, String via) {
        this(role, clinic, via, null);
    }

    public StaffSession(String role, String clinic, String via, String email) {
        this(role, clinic, via, null, null, 0, email);
    }

    public StaffSession(String role, String clinic, String via, String username,
                        java.util.UUID sessionId, long remainingSeconds) {
        this(role, clinic, via, username, sessionId, remainingSeconds, null);
    }

    public boolean manager() { return "manager".equals(role); }
    public boolean reception() { return "reception".equals(role); }

    public static final String REQUEST_ATTRIBUTE = "queuelite.staff";
}
