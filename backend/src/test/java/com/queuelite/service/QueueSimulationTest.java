package com.queuelite.service;

import static org.assertj.core.api.Assertions.assertThat;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Random;
import org.junit.jupiter.api.Test;

/**
 * Paired, synthetic one-minute event simulation. Only past calls, current queue,
 * elapsed consultation and an announced interruption are visible to the forecast.
 * This experiment exercises the production prediction function, not HTTP or SQL.
 */
class QueueSimulationTest {
    static final int DAYS = 24;
    static final long SEED = Long.getLong("opd.seed", 20271213L);
    static final Instant ZERO = Instant.parse("2026-08-28T04:30:00Z");
    record Visit(int id, int registered, int service, boolean absent, int journey, int late) {}
    record Forecast(int id, double old, double fixed, double mean, double ewma, double adjusted, double newer, double early, double late) {}

    static class Stats {
        final List<Double> errors = new ArrayList<>();
        double squares;
        int covered;
        void score(double value, double actual, boolean inside) {
            errors.add(Math.abs(value-actual));
            squares += Math.pow(value-actual, 2);
            if (inside) covered++;
        }
        String describe() {
            return String.format(Locale.ROOT,"MAE=%.2f RMSE=%.2f MedAE=%.2f",
                    errors.stream().mapToDouble(v->v).average().orElseThrow(),
                    Math.sqrt(squares/errors.size()), QueueRules.median(errors));
        }
    }
    enum Policy { DESK, MIXED, TRAVEL_CHECK, HIGH_RISK_ONLY, GRACE }
    static class Results {
        int invited, diverted, graceReturns, overtaken, firstContactMinutes;
        final int[] byRisk = new int[4], passedByRisk = new int[4];
        final List<Integer> walkInWaits = new ArrayList<>();
        final List<Integer> guestWaits = new ArrayList<>();

        double mean(List<Integer> waits) {
            return waits.stream().mapToInt(Integer::intValue).average().orElseThrow();
        }

        int p90(List<Integer> waits) {
            return waits.stream().sorted().toList().get((int) Math.ceil(.9 * waits.size()) - 1);
        }

        void compare(int size, Policy policy) {
            if (policy == Policy.MIXED) {
                System.out.printf(Locale.ROOT, "RISK %d attendees=%s passed=%s%n", size,
                        Arrays.toString(byRisk), Arrays.toString(passedByRisk));
            }
            System.out.printf(Locale.ROOT, "JOURNEY %d %s offered=%d diverted=%d checked=%d passed=%d "
                    + "grace=%d overtaken=%d walkMean=%.2f walkP90=%d guestMean=%.2f guestP90=%d "
                    + "contactToCall=%.2f servedByClose=%.2f allOnSite=%.2f%n",
                    size, policy, invited, diverted, checkedIn, late, graceReturns, overtaken,
                    mean(walkInWaits), p90(walkInWaits), mean(guestWaits), p90(guestWaits),
                    firstContactMinutes / (double) invited, beforeClose / (double) DAYS, waitSum / (double) served);
        }

        int served, remote, checkedIn, peakSum, waitSum, queueMinutes, finish, missed, late, beforeClose;
        final Stats fixed = new Stats(), ewma = new Stats(), adjusted = new Stats();
        final Stats old = new Stats(), mean = new Stats(), updated = new Stats();

        String summary() {
            return String.format(Locale.ROOT,"served/day=%.2f servedBy480=%.2f onSiteMin=%.2f meanRoom=%.2f "
                    + "meanPeak=%.2f finishMin=%.2f invites/day=%.2f checkIns/day=%.2f passed/day=%.2f noShows/day=%.2f",
                    served/(double) DAYS, beforeClose/(double)DAYS, waitSum/(double)served, queueMinutes/(double)finish,
                    peakSum/(double)DAYS, finish/(double)DAYS, remote/(double)DAYS, checkedIn/(double)DAYS, late/(double)DAYS, missed/(double)DAYS);
        }
    }

    static List<Visit> visits(int size, int day) {
        Random rng = new Random(SEED+1000L*size+day);
        int[] times = new int[size];
        for (int i=0; i<size; i++) times[i] = rng.nextDouble()<0.4 ? rng.nextInt(65) : rng.nextInt(360);
        Arrays.sort(times);
        List<Visit> list = new ArrayList<>();
        for (int i=0; i<size; i++) {
            int service = (int)Math.round(Math.max(2, Math.min(22, 5.4*Math.exp(0.45*rng.nextGaussian()))));
            list.add(new Visit(i,times[i],service,rng.nextDouble()<0.08,5+rng.nextInt(21),rng.nextDouble()<0.15 ? 12 : 0));
        }
        return list;
    }

    private static double minute(Instant time) { return (time.toEpochMilli()-ZERO.toEpochMilli())/60000.0; }

    static void run(List<Visit> day, Policy policy, Results out) {
        boolean mixed = policy != Policy.DESK;
        int n=day.size(), next=0, activeEnd=0, activeStart=0, peak=0, passed=-1, quota=0;
        int[] calls=new int[n], arrival=new int[n], rank=new int[n];
        int[] issued = new int[n], passedAt = new int[n], risk = new int[n];
        boolean[] guest = new boolean[n];
        Arrays.fill(passedAt, -1);
        int serial = 0;
        Arrays.fill(calls,-1);
        Arrays.fill(arrival,-1);
        List<Integer> pending=new ArrayList<>(), room=new ArrayList<>();
        List<Integer> travellingToDesk = new ArrayList<>();
        List<Double> gaps=new ArrayList<>();
        List<Forecast> forecasts=new ArrayList<>();
        double smoothed = 6;
        int lastCall=-1;
        int minute=0;
        for (; minute<5000; minute++) {
            int pause=minute>=95 && minute<110 ? 110-minute : 0;
            // The closure affects calls only. Staff complete the ongoing visit.
            boolean occupied=minute<activeEnd;
            Instant now=ZERO.plusSeconds(minute*60L);
            var recent=gaps.subList(Math.max(0,gaps.size()-12),gaps.size());
            double pace=recent.size()<3?6:QueueRules.roundToTenth(QueueRules.median(recent));
            while (next<n && day.get(next).registered()==minute) {
                Visit visit=day.get(next++);
                int id=visit.id();
                boolean invited=mixed && id%3==2 && quota<20;
                if (invited) quota++;
                if (visit.absent()) {out.missed++; continue;}
                guest[id] = invited;
                if (invited) out.invited++;
                if (invited && policy != Policy.GRACE) {
                    // Model a choice, never a denial. Every guest still makes the trip.
                    var forecast = WaitWindow.predict(now, room.size(), pace, recent, occupied,
                            minute - activeStart, pause, pending.size());
                    // Keep all visitors in the denominator, including paused/closing windows.
                    if (pause > 0 || minute(forecast.latest()) > 480) risk[id] = 3;
                    else if (minute(forecast.estimate()) <= minute + visit.journey()) risk[id] = 2;
                    else if (minute(forecast.earliest()) <= minute + visit.journey() + 10) risk[id] = 1;
                    out.byRisk[risk[id]]++;
                    if ((policy == Policy.TRAVEL_CHECK && risk[id] != 0)
                            || (policy == Policy.HIGH_RISK_ONLY && risk[id] == 2)) {
                        out.diverted++;
                        arrival[id] = minute + pause + visit.journey() + visit.late();
                        travellingToDesk.add(id);
                        continue;
                    }
                }
                issued[id] = ++serial;
                if (invited) pending.add(id);
                else {arrival[id]=minute;rank[id]=issued[id]*1000;room.add(id);}
            }
            // Issue a normal walk-in number only when a diverted guest physically arrives.
            for (int i = 0; i < travellingToDesk.size();) {
                int id = travellingToDesk.get(i);
                if (arrival[id] != minute) { i++; continue; }
                issued[id] = ++serial;
                rank[id] = issued[id] * 1000;
                room.add(id);
                travellingToDesk.remove(i);
            }
            for (int i=0; i<pending.size();) {
                int id=pending.get(i);
                Visit v=day.get(id);
                if (arrival[id]<0) {
                    int ahead = issued[id] < passed ? room.size() : (int) room.stream().filter(k->rank[k]<issued[id]*1000).count();
                    int earlierRemote = (int) pending.stream().filter(k->k<id).count();
                    var window=WaitWindow.predict(now,ahead,pace,recent,occupied,minute-activeStart,pause,earlierRemote);
                    // Approximate two-minute tracker refresh. Outside closing, model a
                    // patient who calls reception and comes straight in.
                    if ((minute-v.registered())%2==0 && (issued[id]<passed || minute(window.latest())>480 ||
                            (pause==0 && minute(window.earliest())<=minute+v.journey()+10))) {
                        arrival[id]=minute+v.journey()+v.late();
                    }
                }
                if (arrival[id]!=minute) {i++;continue;}
                out.checkedIn++;
                rank[id] = issued[id] * 1000;
                if (issued[id] < passed) {
                    out.late++;
                    out.passedByRisk[risk[id]]++;
                    if (policy == Policy.GRACE && minute - passedAt[id] <= 5) {
                        out.graceReturns++;
                        out.overtaken += (int) room.stream().filter(k -> rank[k] > rank[id]).count();
                    } else {
                        rank[id] = Math.max(serial * 1000, room.stream().mapToInt(k->rank[k]).max().orElse(0)) + 1;
                    }
                }
                room.add(id);
                room.sort(Comparator.comparingInt(k->rank[k]));
                pending.remove(i);
            }
            if (!occupied && pause==0 && !room.isEmpty()) {
                int id=room.removeFirst();
                calls[id]=minute;
                if (lastCall>=0 && minute-lastCall<=40) {
                    gaps.add((double)(minute-lastCall));
                    smoothed = .25 * (minute-lastCall) + .75 * smoothed;
                }
                lastCall=minute;
                passed = Math.max(passed, issued[id]);
                for (int waiting : pending) {
                    if (issued[waiting] < passed && passedAt[waiting] < 0) passedAt[waiting] = minute;
                }
                int waited = minute - arrival[id];
                if (guest[id]) {
                    out.guestWaits.add(waited);
                    out.firstContactMinutes += minute - day.get(id).registered();
                } else out.walkInWaits.add(waited);
                out.waitSum += waited;
                activeStart=minute;
                activeEnd=minute+day.get(id).service();
                out.served++;
                if (activeEnd<=480) out.beforeClose++;
                occupied=true;
            }
            peak=Math.max(peak,room.size());
            out.queueMinutes+=room.size();
            if (next==n && pending.isEmpty() && travellingToDesk.isEmpty() && room.isEmpty() && !occupied) break;
            // Compare at identical points in the walk-in run, within ten places.
            if (!mixed && minute%10==0) {
                var history=gaps.subList(Math.max(0,gaps.size()-12),gaps.size());
                pace=history.size()<3?6:QueueRules.roundToTenth(QueueRules.median(history));
                double rolling=history.size()<3?6:history.stream().mapToDouble(x->x).average().orElseThrow();
                double residual = occupied ? Math.max(.25 * pace, pace - (minute - activeStart)) : 0;
                for(int ahead=0; ahead<Math.min(10,room.size()); ahead++){
                    var window=WaitWindow.predict(now,ahead,pace,history,occupied,minute-activeStart,pause,0);
                    forecasts.add(new Forecast(room.get(ahead),minute(QueueRules.estimateReadyAt(ahead,pace,now)),
                            minute+ahead*6, minute+ahead*rolling, minute+ahead*smoothed,
                            minute+ahead*pace+Math.max(residual,pause), minute(window.estimate()),minute(window.earliest()),minute(window.latest())));
                }
            }
        }
        assertThat(minute).isLessThan(5000);
        out.remote += quota;
        out.finish+=minute;
        out.peakSum+=peak;
        for(Forecast f:forecasts){
            int actual=calls[f.id()];
            assertThat(actual).isGreaterThanOrEqualTo(0);
            out.old.score(f.old(),actual,false);
            out.fixed.score(f.fixed(),actual,false);
            out.ewma.score(f.ewma(),actual,false);
            out.adjusted.score(f.adjusted(),actual,false);
            out.mean.score(f.mean(),actual,false);
            out.updated.score(f.newer(),actual,actual>=f.early() && actual<=f.late());
        }
    }

    @Test void replayIdenticalDemandWithAndWithoutInvitations() {
        for (int size:new int[]{40,100,200}) {
            Results base=new Results(), mixed=new Results();
            Results travel = new Results(), grace = new Results(), highRisk = new Results();
            for(int day=0;day<DAYS;day++) {
                var schedule=visits(size,day);
                run(schedule, Policy.DESK, base);
                run(schedule, Policy.MIXED, mixed);
                run(schedule, Policy.TRAVEL_CHECK, travel);
                run(schedule, Policy.HIGH_RISK_ONLY, highRisk);
                run(schedule, Policy.GRACE, grace);
            }
            assertThat(base.served).isEqualTo(mixed.served).isEqualTo(travel.served).isEqualTo(grace.served);
            assertThat(travel.invited).isEqualTo(mixed.invited).isEqualTo(grace.invited);
            assertThat(travel.checkedIn + travel.diverted).isEqualTo(travel.invited);
            assertThat(travel.walkInWaits).hasSameSizeAs(mixed.walkInWaits);
            assertThat(travel.guestWaits).hasSameSizeAs(mixed.guestWaits);
            assertThat(Arrays.stream(mixed.byRisk).sum()).isEqualTo(mixed.invited);
            assertThat(Arrays.stream(mixed.passedByRisk).sum()).isEqualTo(mixed.late);
            mixed.compare(size, Policy.MIXED);
            assertThat(highRisk.served).isEqualTo(mixed.served);
            assertThat(highRisk.invited).isEqualTo(mixed.invited);
            assertThat(highRisk.checkedIn + highRisk.diverted).isEqualTo(highRisk.invited);
            travel.compare(size, Policy.TRAVEL_CHECK);
            highRisk.compare(size, Policy.HIGH_RISK_ONLY);
            grace.compare(size, Policy.GRACE);
            assertThat(base.served+base.missed).isEqualTo(size*DAYS);
            assertThat(mixed.remote).isLessThanOrEqualTo(20*DAYS);
            System.out.printf(Locale.ROOT,"SYNTHETIC %d desk %s%nSYNTHETIC %d mixed %s%n",size,base.summary(),size,mixed.summary());
            System.out.printf(Locale.ROOT,"BASELINES %d fixed %s ewma %s residualMedian %s%n",size,
                    base.fixed.describe(),base.ewma.describe(),base.adjusted.describe());
            System.out.printf(Locale.ROOT,"SYNTHETIC %d n=%d old %s rolling %s revised %s covered=%.1f%%%n",size,
                    base.updated.errors.size(),base.old.describe(),base.mean.describe(),base.updated.describe(),
                    100.0*base.updated.covered/base.updated.errors.size());
        }
    }
}
