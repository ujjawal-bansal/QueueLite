# QueueLite handover · 13 December 2026

**State** · Implemented on `feature/intelligent-opd-automation`, stacked on [redesign PR #6](https://github.com/ujjawal-bansal/QueueLite/pull/6) at `937c7f3`. [Find the automation PR by its branch](https://github.com/ujjawal-bansal/QueueLite/pulls?q=is%3Apr+head%3Afeature%2Fintelligent-opd-automation). Leave both unmerged pending review. No production rollout or clinic trial.

| Phase | Outcome | Next review |
|---|---|---|
| Understand and stabilize | [Audit, research and diagrams](README.md). Same-day writes are serialized. Version conflicts, retries, repeat deferrals, midnight and follow-up races covered. | Retire unguarded old clients. Review explicit calls and audit exceptions. |
| Core automation | Private home registration, consent, reception check-in, pause, closure, daily caps, cancellation, opt-in and mute. | Test low-connectivity use with staff. Validate no-phone and guardian procedures. |
| Intelligent operations | [Interpretable wait windows, departure planning and evidence](EVALUATION.md). Daily report distinguishes on-site and pre-arrival time. | Measure remote misses, coverage by queue depth and physical occupancy. |
| Advanced capabilities | Compared fixed, rolling, exponential and adaptive baselines. Deferred ML due to absence of authorized data and limited advantage over fixed pace. | Evaluate forecast errors on future weeks before considering a model. Avoid clinical features or personal identifiers. |
| Commercial readiness | [Cost model, release gates and incident plan](PILOT.md). Per-clinic deployment retained. | Close access, retention, revocation, readiness and restore gaps. Review India privacy obligations with counsel. |
| Validation | 131 Java, 52 frontend unit, 66 fixture browser tests and two explicit ITs passed locally. Lint, build and production dependency audit passed. 72 synthetic paired days. | Check hosted CI on the PR. Run rehearsal in separate infrastructure with no live integrations before seeking pilot approval. |

## Work in priority order

1. **Before live use** — Individually attributable sessions, staff permissions and change audit, notice and consent evidence, retention and link expiry, guardian handling, restore drill and reconciliation. Decide who reviews priority calls. Review application, proxy and provider logs.
2. **Before expanding invitations** — Test a journey-aware invitation cutoff versus a brief grace policy. At 40 synthetic requests, 4.88 of 12 arriving remote patients per day reached the desk after being passed. Show staff the tradeoff with walk-in p90 and utilization. Keep adjustable daily limits.
3. **Before automatic outreach** — Align bot closing behavior with the tracker, verify number ownership and consent, add durable delivery tracking, bounded retries and a mute reconciliation check. Use separate channel approval. The visible-tab alert cannot wake a closed browser.
4. **Before wider sales** — Assess fixed slots for follow-ups, multiple doctors and per-session staffing only if observation supports them. Benchmark real database round trips, low-end Android, Safari, shared phones and accessibility with consenting users. Implement tenant isolation before shared hosting.

The tests and simulation can be repeated from the [evaluation instructions](EVALUATION.md). Hosted CI runs the Maven default suite, lint, unit tests and build. Run browser, performance and Spring browser checks separately. Keep pilot metrics and feedback blank until participation and measurement are authorized.
