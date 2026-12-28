# QueueLite handover · 28 December 2026

**Deployed.** [OPD automation #7](https://github.com/ujjawal-bansal/QueueLite/pull/7) and [clinic loading fix #8](https://github.com/ujjawal-bansal/QueueLite/pull/8) are on main. Supabase recorded both migrations. The [public board](https://queuelite.vercel.app/board/dev-eye-care) displayed **Live board** after the upgrade. The [deployment summary](../../README.md#deployment-status) separates the release checks from the [proposed clinic pilot](PILOT.md#suggested-dev-eye-care-pilot).

| Phase | Outcome | Next review |
|---|---|---|
| Understand and stabilize | [Audit, research and diagrams](README.md). Same-day writes are serialized. Version conflicts, retries, repeat deferrals, midnight and follow-up races covered. | Retire unguarded old clients. Review explicit calls and audit exceptions. |
| Core automation | Private invitation preview, local travel check, consent, home registration, reception check-in, pause, closure, daily caps, cancellation, opt-in and mute. | Test low-connectivity use with staff. Validate no-phone and guardian procedures. |
| Intelligent operations | [Interpretable wait windows, departure planning and evidence](EVALUATION.md). Daily report distinguishes on-site and pre-arrival time. | Measure remote misses, coverage by queue depth and physical occupancy. |
| Advanced capabilities | Compared fixed, rolling, exponential and adaptive baselines. Deferred ML due to absence of authorized data and limited advantage over fixed pace. | Evaluate forecast errors on future weeks before considering a model. Avoid clinical features or personal identifiers. |
| Commercial readiness | [Cost model, release gates and incident plan](PILOT.md). Per-clinic deployment retained. [Named staff access](STAFF.md) adds revocation, a manager role and transactional history. | Review read access, retention, readiness and restore gaps. Review India privacy obligations with counsel. |
| Validation | [Local checks](EVALUATION.md#release-checks) and [hosted CI](https://github.com/ujjawal-bansal/QueueLite/actions/runs/52321705857) passed. The simulations used two seeds and five policies. | Rehearse the workflow with clinic staff using synthetic visits and a test notifier before inviting patients. |

## Release checks

On 28 December the public listing returned HTTP 500 before the compatibility fix. The API can now read a complete 006 schema in read-only mode. After the upgrade, the health, clinic and board endpoints all returned HTTP 200. The board reported `queue_read_only: false` and `registration_closed: false`. No production test visits were created and no real notifications were sent during verification.

The [individual access rehearsal](STAFF.md) covered two devices, a one-use setup code, role limits, a CSV export of synthetic visits, revocation and private activity history. The deployment uses shared access. Migration 008 created the staff tables. Switching to named mode still requires a separate manager identity and server configuration. The first sign-in creates history and blocks destructive rollback.

The 14 December change adds a journey preview before sharing contact details, distinguishes a short buffer from a likely missed turn and preserves lost-reply recovery. A second synthetic seed produced 26 correctly flagged misses and six false alarms at 100 requests per day. See the [full comparison](EVALUATION.md).

## Work in priority order

1. **Before a supervised pilot** — Rehearse named access, verify staff responsibilities and review history gaps. Resolve notice and consent evidence, retention and link expiry, guardian handling, restore drill and reconciliation. Decide who reviews priority calls. Review application, proxy and provider logs. Resolve the two existing Supabase function search path warnings and rehearse restoring a backup.
2. **Before expanding invitations** — The new synthetic comparison favored optional advice over compulsory diversion or restoring priority. Test comprehension, monitor the staff report for people passed before arrival, and verify walk-in p90. At 40 synthetic requests, 4.88 of 12 arriving remote patients per day reached the desk after being passed. Show staff the tradeoff with walk-in p90 and utilization. Keep adjustable daily limits.
3. **Before automatic outreach** — Validate delivery with an approved test recipient. Align bot closing behavior with the tracker, verify number ownership and consent, add durable delivery tracking, bounded retries and a mute reconciliation check. Use separate channel approval. The visible-tab alert cannot wake a closed browser.
4. **Before wider sales** — Assess fixed slots for follow-ups, multiple doctors and per-session staffing only if observation supports them. Benchmark real database round trips, low-end Android, Safari, shared phones and accessibility with consenting users. Implement tenant isolation before shared hosting.

The tests and simulation can be repeated from the [evaluation instructions](EVALUATION.md). Hosted CI runs the Maven default suite, lint, unit tests and build. Run browser, performance and Spring browser checks separately. Keep pilot metrics and feedback blank until participation and measurement are authorized.
