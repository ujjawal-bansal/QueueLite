# QueueLite handover · 28 December 2026

**State** · [Redesign PR #6](https://github.com/ujjawal-bansal/QueueLite/pull/6) has merged. [Automation PR #7](https://github.com/ujjawal-bansal/QueueLite/pull/7) incorporates main through `be143b3` on `feature/intelligent-opd-automation`. This feature remains under review. No production rollout or clinic trial.

| Phase | Outcome | Next review |
|---|---|---|
| Understand and stabilize | [Audit, research and diagrams](README.md). Same-day writes are serialized. Version conflicts, retries, repeat deferrals, midnight and follow-up races covered. | Retire unguarded old clients. Review explicit calls and audit exceptions. |
| Core automation | Private invitation preview, local travel check, consent, home registration, reception check-in, pause, closure, daily caps, cancellation, opt-in and mute. | Test low-connectivity use with staff. Validate no-phone and guardian procedures. |
| Intelligent operations | [Interpretable wait windows, departure planning and evidence](EVALUATION.md). Daily report distinguishes on-site and pre-arrival time. | Measure remote misses, coverage by queue depth and physical occupancy. |
| Advanced capabilities | Compared fixed, rolling, exponential and adaptive baselines. Deferred ML due to absence of authorized data and limited advantage over fixed pace. | Evaluate forecast errors on future weeks before considering a model. Avoid clinical features or personal identifiers. |
| Commercial readiness | [Cost model, release gates and incident plan](PILOT.md). Per-clinic deployment retained. [Named staff access](STAFF.md) adds revocation, a manager role and transactional history. | Review read access, retention, readiness and restore gaps. Review India privacy obligations with counsel. |
| Validation | 157 Java, 54 frontend unit, 70 distinct fixture browser tests and three explicit integration tests passed locally. Lint and build passed. The 14 December production dependency audit passed. 72 synthetic schedules per seed, two seeds and five policies. | Check hosted CI on the PR. Run rehearsal in separate infrastructure with no live integrations before seeking pilot approval. |

## Latest review

On 28 December, the integration preserved shared-mode Google sign-in and separated cached clinic details from live pause and registration decisions. Regression checks cover both access modes and immediate visibility of policy changes.

The [individual access rehearsal](STAFF.md) covered two devices, a one-use setup code, role limits, a real synthetic CSV export, revocation and private activity history. Shared sign-in remains the compatibility default. Named mode requires 008 and a separate manager identity. The first sign-in creates history and blocks destructive rollback.

The 14 December change adds a journey preview before sharing contact details, distinguishes a short buffer from a likely missed turn and preserves lost-reply recovery. A second synthetic seed produced 26 correctly flagged misses and six false alarms at 100 requests per day. See the [full comparison](EVALUATION.md). Existing rehearsal databases on the earlier unmerged 007 draft need the current 007 reapplied while writers are stopped. No live data changed.

## Work in priority order

1. **Before live use** — Rehearse named access, verify staff responsibilities and review history gaps. Resolve notice and consent evidence, retention and link expiry, guardian handling, restore drill and reconciliation. Decide who reviews priority calls. Review application, proxy and provider logs.
2. **Before expanding invitations** — The new synthetic comparison favored optional advice over compulsory diversion or restoring priority. Test comprehension, monitor the staff report for people passed before arrival, and verify walk-in p90. At 40 synthetic requests, 4.88 of 12 arriving remote patients per day reached the desk after being passed. Show staff the tradeoff with walk-in p90 and utilization. Keep adjustable daily limits.
3. **Before automatic outreach** — Align bot closing behavior with the tracker, verify number ownership and consent, add durable delivery tracking, bounded retries and a mute reconciliation check. Use separate channel approval. The visible-tab alert cannot wake a closed browser.
4. **Before wider sales** — Assess fixed slots for follow-ups, multiple doctors and per-session staffing only if observation supports them. Benchmark real database round trips, low-end Android, Safari, shared phones and accessibility with consenting users. Implement tenant isolation before shared hosting.

The tests and simulation can be repeated from the [evaluation instructions](EVALUATION.md). Hosted CI runs the Maven default suite, lint, unit tests and build. Run browser, performance and Spring browser checks separately. Keep pilot metrics and feedback blank until participation and measurement are authorized.
