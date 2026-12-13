package com.queuelite.service;

import com.queuelite.model.Clinic;
import com.queuelite.model.QueueState;
import com.queuelite.model.Token;
import com.queuelite.util.IstTime;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/** Operational range for a single doctor. It has no guaranteed statistical coverage. */
public record WaitWindow(Instant earliest, Instant estimate, Instant latest) {
    public static WaitWindow forecast(Clinic clinic, QueueState state, Token target, Instant now) {
        if (!(target.isWaiting() || Token.RESERVED.equals(target.status()))
                || !IstTime.today(now).equals(target.tokenDay())) return null;
        int ahead = QueueRules.projectedAhead(state.tokens(), target);
        long unconfirmed = state.tokens().stream().filter(t -> Token.RESERVED.equals(t.status())
                && QueueRules.QUEUE_ORDER.compare(t, target) < 0).count();
        return forecast(clinic, state, ahead, unconfirmed, now);
    }

    /** Forecast the next issued place without allocating a number or creating a visit. */
    public static WaitWindow forNewArrival(Clinic clinic, QueueState state, Instant now) {
        long pending = state.tokens().stream().filter(t -> Token.RESERVED.equals(t.status())).count();
        return forecast(clinic, state, state.waitingCount(), pending, now);
    }

    private static WaitWindow forecast(Clinic clinic, QueueState state, int ahead, long unconfirmed, Instant now) {
        var active = state.tokens().stream().filter(t -> Token.IN_PROGRESS.equals(t.status())).findFirst();
        double elapsed = active.filter(t -> t.calledInAt() != null)
                .map(t -> Duration.between(t.calledInAt().toInstant(), now).toMillis() / 60000.0).orElse(0.0);
        Instant start = IstTime.instantToday(clinic.opensAt(), now);
        double delay = clinic.paused(now) ? minutes(now, clinic.pausedUntil()) : 0;
        if (start != null) delay = Math.max(delay, minutes(now, start));
        List<Double> gaps = "today".equals(state.paceSource()) ? QueueRules.callInGapsOf(state.tokens()) : List.of();
        return predict(now, ahead, state.minutesPerPatient(), gaps, active.isPresent(), elapsed, delay, unconfirmed);
    }

    private static double minutes(Instant now, Instant future) {
        return Duration.between(now, future).toMillis() / 60000.0;
    }

    public static WaitWindow predict(Instant now, int ahead, double pace, List<Double> gaps,
                                     boolean occupied, double elapsed, double delay, long unconfirmed) {
        List<Double> recent = gaps.subList(Math.max(0, gaps.size() - QueueRules.PACE_SAMPLE_SIZE), gaps.size());
        double spread = pace * 0.5;
        double typical = pace;
        if (recent.size() >= 3) {
            // A few longer visits affect total work. Cap each at twice the median
            // so a single break cannot dominate the rest of the day.
            typical = recent.stream().mapToDouble(g -> Math.min(g, 2 * pace)).average().orElse(pace);
            double mad = QueueRules.median(recent.stream().map(g -> Math.abs(g - pace)).toList());
            spread = Math.max(0.25 * pace, 1.4826 * mad);
        }
        double remaining = occupied ? Math.max(typical * 0.25, typical - Math.max(0, elapsed)) : 0;
        double wait = Math.max(remaining, delay) + ahead * typical;
        // Variation accumulates across patients. Estimating the pace from just
        // a few observations adds uncertainty shared by all future visits.
        double effectiveSamples = recent.size() < 3 ? 6 : recent.size();
        double margin = Math.max(2, 1.9 * spread * Math.sqrt((ahead + 1.0) * (1 + ahead / effectiveSamples)));
        return new WaitWindow(at(now, Math.max(delay, wait - margin)), at(now, wait),
                at(now, wait + margin + unconfirmed * typical));
    }

    private static Instant at(Instant now, double minutes) {
        return now.plusMillis(Math.round(minutes * 60_000));
    }

    public static void describe(Map<String, Object> out, Clinic clinic, QueueState state, Token token, Instant now) {
        WaitWindow window = forecast(clinic, state, token, now);
        Instant estimate = window == null ? null : window.estimate();
        out.put("patients_ahead", window == null ? 0 : QueueRules.projectedAhead(state.tokens(), token));
        out.put("missed_window", window != null && QueueRules.missedWindow(state.tokens(), token));
        out.put("estimated_ready_at", estimate);
        out.put("earliest_ready_at", window == null ? null : window.earliest());
        out.put("latest_ready_at", window == null ? null : window.latest());
        out.put("as_of", now);
        Instant closing = IstTime.instantToday(clinic.closesAt(), now);
        out.put("estimate_after_closing", window != null && closing != null && window.latest().isAfter(closing));
        out.put("paused_until", clinic.paused(now) ? clinic.pausedUntil() : null);
    }
}
