package com.queuelite.model;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

public record StaffTeam(List<Account> accounts, List<Event> events) {
    public record Account(String username, String state, int revision) {}
    public record Event(OffsetDateTime happenedAt, String actor, String role, String action,
                        String colleague, LocalDate tokenDay, Integer tokenNumber) {}
}
