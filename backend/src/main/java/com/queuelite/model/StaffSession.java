package com.queuelite.model;

/** What a signed staff cookie says about its holder. */
public record StaffSession(String role, String clinic, String via, String email) {
    public StaffSession(String role, String clinic, String via) {
        this(role, clinic, via, null);
    }

    public static final String REQUEST_ATTRIBUTE = "queuelite.staff";
}
