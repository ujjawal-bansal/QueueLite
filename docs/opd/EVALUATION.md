# What changed in the queue

[Engineering report](README.md) · [Pilot and release plan](PILOT.md) · [Progress](PROGRESS.md)

**Synthetic evaluation, 13 December 2026.** The app can move some waiting away from the clinic. Under the assumptions below it barely changes the number of consultations. The most important warning came from quiet days. A patient travelling for 20 minutes can be overtaken even when they leave immediately.

## How one estimate works

[QueueRules](../../backend/src/main/java/com/queuelite/service/QueueRules.java) orders visits by effective position, breaking ties by token number. [WaitWindow](../../backend/src/main/java/com/queuelite/service/WaitWindow.java) takes that order, the current consultation, clinic hours and a snapshot of past calls. Each result has an observation time, a midpoint and two bounds.

1. **Cold start.** Use the clinic's minutes per patient, then the configured fallback. Measurement is opt-in with `USE_MEASURED_PACE=true`. It starts with the median of at least ten credible gaps within the previous seven days, when available. Overnight gaps are excluded. A history lookup failure falls back to configuration.
2. **Live pace.** Once three credible gaps exist today, keep the latest twelve between 0.5 and 40 minutes. Their median is the robust reference. Average the gaps after capping each at twice that median. This includes some long visits without letting one interruption dominate. A gap includes turnover and can also include idle time.
3. **Remaining work.** For a busy doctor, remaining minutes are the larger of a quarter of the typical interval and that interval minus elapsed time. This prevents a long consultation from producing an immediate call prediction indefinitely. Take the larger of remaining work and any known delay until opening or resume. Add one typical interval per checked-in person ahead. When a later number has already entered, a reservation projects from the back.
4. **Uncertainty.** Spread is the larger of one quarter of the median and 1.4826 times the median absolute deviation. Before three observations use half the configured or historical pace. For `a` people ahead and `n` recent gaps (use six as a cold-start heuristic), the margin is `max(2, 1.9 × spread × √((a + 1) × (1 + a/n)))` minutes. Clip the lower end to the known delay. Add one interval to the upper end per earlier pending reservation. The coefficient is a design heuristic. The range has no promised probability.
5. **Departure.** [The browser](../../frontend/src/lib/arrival.js) subtracts journey time and a patient-selected buffer from the early bound. With a window starting at 11:06, 20 minutes of travel and 10 minutes of buffer, leave by 10:36. Compare with the server's observation time. An elapsed result says to leave now. Invalid input, a passed turn, a stale update, a pause, a completed check-in or an upper bound past closing suppresses the planner. Refreshing loses local travel preferences. There is no background delivery guarantee.

An occupied room matters even when zero people are waiting ahead. For example, a six-minute pace and an active visit two minutes old leave four minutes of expected work. With three others waiting, the center is 22 minutes. A 15-minute pause replaces the four-minute residual, giving 33 minutes if pace stays constant.

## Paired experiment

Run [QueueSimulationTest](../../backend/src/test/java/com/queuelite/service/QueueSimulationTest.java). There are 24 paired days at each demand level. Base seed `20271213` plus `1000 × daily attempts + day index` generates 72 independent schedules and 144 runs. During development we used a different seed, corrected how later arrivals were counted and expanded the margin for uncertainty in pace. The replay here is a synthetic comparison, with no clinical training or validation data.

- One doctor, one-minute steps. Each arrival time has a 40% chance of falling in the first 65 minutes and otherwise falls within the first 360. Rounded service durations are `5.4 × exp(0.45 × Z)` minutes for standard normal Z, bounded to 2–22. No new calls from minute 95 through 109. An ongoing visit finishes normally.
- Each visit has an 8% absence probability. Absent people consume no doctor time and are identified immediately in both arms. There is no time penalty for searching for them. This optimistic assumption and zero desk processing time favor smooth operation.
- The desk arm checks in everyone present when registered. In the mixed arm every third registration is remote up to 20 per day. Travel is 5–25 minutes with a 15% chance of an extra 12 minutes. Patients check every two minutes, use a ten-minute buffer and travel immediately after contacting reception if already passed or beyond closing. These are behavioral assumptions. The simulation uses the production prediction function and models the queue separately from the HTTP tests.
- The total daily cap is deliberately off in both arms to reveal overload. We count completions by minute 480, then drain all demand even past closing. Long runs can exceed a calendar day. The deployed queue resets at IST midnight. Long drains are capacity stress tests only.
- Error is measured every ten minutes for up to ten checked-in people at the front of the **same desk trace**. Each comparator sees only evidence available at that moment. Repeated predictions for the same visit are correlated. These scores do not measure error for at-home patients, the back of a long line or future clinics.

## Error in minutes

Each cell shows **mean absolute error / root mean square error / median absolute error**. Lower is better. Coverage is the share of observed calls inside the displayed model bounds, including mathematically computed windows the UI would withhold after closing.

| Estimate | 40 requests | 100 requests | 200 requests |
|---|---:|---:|---:|
| Previous measured median × ahead | 8.54 / 11.60 / 6.00 | 8.76 / 11.49 / 7.00 | 8.18 / 10.93 / 6.00 |
| Fixed six minutes × ahead | 7.96 / 10.56 / 6.00 | 6.50 / 8.62 / 5.00 | 6.36 / 8.42 / 5.00 |
| Rolling mean × ahead | 7.46 / 10.14 / 5.00 | 7.27 / 9.69 / 5.50 | 7.11 / 9.49 / 5.33 |
| Exponentially weighted mean × ahead, weight 0.25 | 8.20 / 11.30 / 5.45 | 7.83 / 10.42 / 5.96 | 7.56 / 10.13 / 5.72 |
| Median with consultation residual and pause | 6.57 / 9.68 / 4.00 | 7.20 / 9.96 / 5.00 | 6.90 / 9.66 / 5.00 |
| **Revised adaptive estimate** | **6.20 / 8.96 / 4.00** | **6.38 / 8.83 / 4.50** | **6.35 / 8.76 / 4.50** |
| Observations | 2,097 | 12,539 | 25,787 |
| Revised window coverage | 80.5% | 81.7% | 83.3% |

The comparison uses the earlier measured mode and the new adaptive mode. Both start at six minutes here. The shipped default keeps adaptation off. The fixed six-minute baseline is very close to the simulated service mean and wins on squared error at 100 and 200. Even at 100 the revised MAE advantage over fixed is just 0.12 minutes. Keep fixed pace available and compare all three under real changes of pace before turning on adaptation. Training a forest, boosted trees or a regression on these invented visit durations would mainly learn the generator. No model or external inference service runs in this branch.

## Waiting room

Entries are **desk → mixed**, averaged across days except on-site wait (per called patient) and mean room (per minute until drained). Room counts exclude the consultation in progress and companions.

| Measure | 40 requests | 100 requests | 200 requests |
|---|---:|---:|---:|
| On-site wait in minutes | 24.94 → 20.92 | 158.79 → 140.21 | 435.61 → 425.71 |
| Mean room | 2.62 → 2.17 | 26.03 → 22.96 | 71.81 → 70.15 |
| Mean daily peak | 10.04 → 8.42 | 39.83 → 36.92 | 125.04 → 125.08 |
| Completed by eight hours | 36.88 → 36.88 | 78.54 → 78.50 | 78.42 → 78.21 |
| Minutes to drain | 350.63 → 356.13 | 567.00 → 567.63 | 1,111.67 → 1,112.00 |
| Assumed absences, both arms | 3.13 | 7.04 | 16.75 |
| Remote registrations → actual check-ins, mixed only | 13 → 12 | 20 → 18.21 | 20 → 18.13 |
| Remote arrivals passed before check-in, mixed only | 4.88 | 1.83 | 0.75 |

The largest difference in physical wait is 18.58 minutes at 100 requests. Total work is unchanged and the peak at 200 is slightly worse. At 40 requests, about **41%** of remote attendees were passed. Giving invitations only when the trip fits, improving the early bound, and testing a staff-approved grace period deserve a comparison before expansion. A grace period can cost on-site patients time. Monitor both groups, including the people who cannot use a smartphone.

In this model staff still issue 13 or 20 invitations and perform 12 to 18.21 check-ins per day. Those are extra interactions. Patients enter two fields themselves and a standard finish-and-call combines two queue changes. Phone sharing, staff time, skipped invitations, interruptions and paperwork saved were not observed. No gain in staff productivity or real-world waiting time has been established.

## Local performance and regression checks

The comparison uses the same [HTTP diagnostic](../../backend/src/test/java/com/queuelite/integration/PerformanceIT.java) on the redesign base and this branch with Java 21, loopback Spring, disposable PostgreSQL and an in-process recording notifier. It registers 200 different test people sequentially, invalidates the snapshot, then submits 100 tracking requests through Java's common pool. This is a burst with bounded concurrency. It excludes the network to a hosted database, client rendering, real messages and provider costs. The diagnostic uses the test helper with messages enabled, without a registration UUID. Real desk submissions add a key lookup.

Three runs per build in order base, revised, revised, base, base, revised. Each cell lists the three observations followed by their median in bold.

| Measure | Redesign base | Revised |
|---|---|---|
| Registration p50, ms | 11.59, 9.15, 9.42 · **9.42** | 13.56, 15.77, 14.33 · **14.33** |
| Registration p95, ms | 23.80, 17.14, 18.88 · **18.88** | 28.89, 31.90, 36.30 · **31.90** |
| Full-day token list reads during registration | **600** every run | **204** every run |
| Wall time for 100 tracking requests, ms | 163.37, 95.25, 88.21 · **95.25** | 86.06, 382.47, 132.58 · **132.58** |
| Full-day token list reads during burst | **1** every run | **1** every run |

The test counter measures `findForDay` only. It excludes other SQL including clinic resolution, locks, duplicate lookup, number lookup and reminder claims. The revised flow does 66% fewer full-list reads but took longer locally. Number allocation and duplicate checks now use focused queries. The receipt can reuse a post-commit reminder read. Serialization, validation and extra SQL carry costs. The 382 ms outlier also shows why these small samples cannot set an SLA. A later smoke run together with the browser IT also passed and recorded a registration p95 of 15.75 ms, further evidence of run-to-run variation. Next measure end-to-end percentiles with realistic database latency, key-bearing requests, opt-outs, simultaneous writes, pool wait and total SQL before tuning.

| Check | Local result | What it exercises |
|---|---|---|
| Java default suite | 131 passed, none skipped | Queue arithmetic, REST, isolated Postgres, login, reporting data, follow-ups, reminder claims, migration, rollback, simulation |
| Frontend unit | 52 passed | Form normalization, time handling, queue state, travel inputs and report cohorts |
| Chromium with API fixtures | 66 passed | Offline and uncertain replies, two desks, Hindi, wide and narrow layouts, keyboard and accessibility checks |
| Spring and Chromium together | 1 passed | Two independent contexts, invitation, consent, travel, pause, check-in, guarded call, completion and a measured 23-minute median. Four automated accessibility scans |
| Build checks | Passed | Lint, production Vite build, npm production audit with zero findings after routing dependency update |
| Separate HTTP diagnostic | Passed | 200 responses with status 201, 100 ticket responses with status 200 and one full-day read in each burst |

Targeted checks include 24 concurrent distinct creations, 12 submissions of the same key returning one new receipt and eleven replays, two desks racing on the same call, two contenders for the last slot, deferrals followed by new arrivals, cancellation, expiry, pause expiry, closing intake, midnight turnover a simultaneous restore and follow-up schedule, and refusal to erase used schema fields. [ClinicDayTest](../../backend/src/test/java/com/queuelite/integration/ClinicDayTest.java) injects a delivery failure and verifies retry after later activity. No real channel was connected. Device delivery rate, human accessibility, service recovery under a regional outage, Safari and real low-end phones remain unmeasured.

## Reproduction

Use a non-root test user, JDK 21, Node 22 and an isolated checkout. The test harness starts a disposable local database and substitutes the clock, notifier and executor. Do not point a preview at a live API. Run the browser suites sequentially because they share port 4178.

```bash
cd frontend
npm ci
npm run lint
npm test
npm run build
npm audit --omit=dev
npx playwright install chromium
npm run test:browser -- --fully-parallel --workers=3
cd ../backend
./mvnw -B test
./mvnw -B -Dtest=QueueSimulationTest -Dopd.seed=20271213 test
./mvnw -B -Dtest=PerformanceIT test
./mvnw -B -Dtest=ClinicBrowserIT test
```

For a preinstalled compatible Chromium set `CHROMIUM_PATH`. The integration suite supplies its own temporary server port and signs in only to the synthetic clinic. Output is in `backend/target/clinic-browser.log` and `frontend/test-results/spring`. For a historical comparison use a separate checkout at `937c7f3` with the same diagnostic class and test-only loopback database settings. Leave application code unchanged. Class names ending in IT are explicit runs outside the default Maven suite.
