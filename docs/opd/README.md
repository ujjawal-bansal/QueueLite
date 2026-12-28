# QueueLite · OPD automation engineering report

**28 December 2026 · [Deployment status](../../README.md#deployment-status)** · [Progress and handover](PROGRESS.md) · [Staff accounts](STAFF.md) · [Experiments and reproduction](EVALUATION.md) · [Costs, pilot and rollback](PILOT.md)

A person can now check whether the trip fits before giving their name or phone number, register at home through a private invitation, see a changing time range, plan the journey and check in at reception. The doctor can keep seeing people already present. In a busy synthetic day, average time waiting inside fell by 18.64 minutes. Capacity remained close to 78 completions per eight hours. The next decision is whether a clinic can make remote arrivals reliable enough without adding more work at reception.

The [frontend redesign #6](https://github.com/ujjawal-bansal/QueueLite/pull/6), [OPD automation #7](https://github.com/ujjawal-bansal/QueueLite/pull/7) and [clinic loading fix #8](https://github.com/ujjawal-bansal/QueueLite/pull/8) are merged. The release check confirmed that the deployed homepage and queue board loaded after migrations 007 and 008. The simulations and screenshots use a disposable clinic and fictional patients. A supervised pilot is still needed to measure outcomes at Dev Eye Care.

**28 December integration.** Shared mode retains the optional Google allow-list. Named mode disables the shared login methods and requires an individually revocable server session. The public clinic listing keeps its 60-second cache. Live queue and registration decisions fetch current clinic policy, including after the writer acquires the clinic lock. The controller reuses the post-commit queue snapshot when available, preserving retry and arrival checks.

## What the evidence supports

| Source | Design implication | Still unknown locally |
|---|---|---|
| [Indian Scan and Share implementation](https://pmc.ncbi.nlm.nih.gov/articles/PMC11774221/) and [national rollout](https://www.pib.gov.in/Pressreleaseshare.aspx?PRID=2039046) | QR registration can reduce duplicate typing. The published October 2024 snapshot attributed 1.3% of generated tokens to private facilities. Keep assisted entry and measure the wait after registration separately. | Whether a small private eye clinic would adopt this flow, and how many patients can scan unaided |
| [Kolkata outpatient time study](https://pmc.ncbi.nlm.nih.gov/articles/PMC11155927/) | Count separate stages of a visit. Registration time alone cannot explain waiting outside the consultation room. | How often tests, doctor interruptions or follow-up visits change service time in Moradabad |
| [Online Registration System](https://ors.gov.in/) and [Waitwhile](https://waitwhile.com/) | Appointment discovery and a live waiting list serve distinct purposes. Preserve walk-ins and issue a provisional place until arrival. | The share needing a fixed future appointment and the cost of operating two queues |
| [Airport security time slots](https://www.schiphol.nl/en/prepare-for-your-flight-at-schiphol/faq-security-timeslot/) and [appointment scheduling literature](https://journals.sagepub.com/doi/full/10.1111/j.1937-5956.2011.01297.x) | Limit intake, show a window, expect absences and keep an assisted path. A restaurant-style waitlist suggests calling people who are present while remote parties travel. | How to trade a grace period against delays for people already waiting |

Evidence from larger institutions and vendor descriptions informs design. It cannot establish adoption, commercial viability or effect size for Dev Eye Care. QueueLite does not depend on ABHA, a new patient account or a smartphone app.

## Audit of the previous build

The reviewed code is React 19 with Vite, a Java 21 Spring Boot application and JDBC against PostgreSQL. Supabase can host the database. The API serves polling clients, with a short in-process cache and an optional WhatsApp channel. The existing primary unit of work was a desk-issued visit for one clinic, one doctor and one Indian calendar day. The redesign already had bilingual tracking, a public board, desk verification, late-patient controls, follow-ups and daily reporting.

| Finding and consequence | Implemented change | Verification or remaining gap |
|---|---|---|
| Before migration 007, the API tried to read missing queue columns when loading the public clinic listing. | Detect the available columns, preserve existing reads and block queue changes until the required safeguards are present. | [Upgrade test](../../backend/src/test/java/com/queuelite/integration/ClinicRolloutTest.java) covers a populated 006 database, blocked writes and recovery after 007. |
| A browser could verify a queue just before another desk changed it. A second call could then advance the wrong person. | Lock the clinic row and compare the selected next and active IDs plus revisions inside the transaction. Completing the previous visit and starting the next share one timestamp. | The same two-desk confirmation produced one success and one conflict. Older unguarded clients still need retirement. |
| A lost response made re-registration ambiguous. A duplicate check on screen could race another desk. | Reuse a request UUID, return the same visit on a matching retry, check active same-name and phone under lock and allow a deliberate staff exception. | 12 simultaneous retries issued a single token and one recorded issuance. A refreshed form can lose its key. Inspect the desk before re-entering. |
| A waiting token represented presence. Entering everyone early would block people physically present. | Separate reserved, arrived and cancelled states. Only checked-in waiting people enter normal selection. | Expiry, single redemption, order after a late arrival and staff-only check-in tested. No identity verification service. |
| Ordering depended on a numeric position. Repeated moves to the end could take positions intended for future arrivals. | Put deferred visits between the tail and the next unused integer. Preserve token numbers. | Regression covers three consecutive deferrals followed by a new walk-in. Review legacy positions above the last issued number during migration. |
| The day boundary could leave a cached yesterday in memory briefly or allow an earlier visit to affect a current call. | Bind snapshots and operational mutations to the IST date. Hide historical identities and suppress historical wait forecasts. | Clock crossed midnight in a PostgreSQL integration test. There is no night-shift carryover. |
| A point estimate ignored work in progress. Registration-to-call could be mistaken for time in the building. | Account for residual work, pauses and uncertainty. Capture arrival separately. Display median and p90 on-site waits and the number measured. | [Paired comparison](EVALUATION.md) and real API-to-browser report test. |
| A slow day, an interruption and full intake needed separate staff responses. | Timed call pause, explicit resume, today-only intake closure and atomic daily quotas. | A pause preserves the current consultation. Closing intake allows work already accepted to finish. There is no bulk cancellation or mass alert. |
| Phone-based replies could be ambiguous. Holding a ticket link exposed unnecessary information. | Require one opted-in active phone match for a personalized inbound reply. Mute automation from the ticket. Reduce identifying fields and log route templates. | Test notifier only. Review logs beyond the application and manual sharing before any pilot. |
| A follow-up could be written after an incompatible visit change. | Scope the update by clinic and enforce the visit condition in SQL. | The existing staff follow-up register remains manual. A due date reserves no future place. |
| Multiple desks could act under one shared passcode. Revoking just one operator was impossible. | [Individual staff access](STAFF.md) adds a named manager, revocable reception sessions and action history. | Optional in this release. The clinic still needs to restrict physical access, review audit coverage and agree retention. |

## The two workflows

**At shift change.** With named access enabled, each operator signs in under their own ID. The manager can set up or revoke reception accounts and check recent actions in **Team**. Pausing calls is available at reception. Closing registration, selecting a specific waiting token via the API and requesting a CSV require a manager.

**At reception.** Register a walk-in with a name and ten-digit mobile, record an automatic messaging choice when available, and give a token number or private QR. A staff member can give the number verbally or on paper. People without a usable phone still need the clinic's assisted fallback. A desk registration records arrival immediately. For someone at home, select **Invite patient** and share the individual QR or link privately. The patient enters the two fields. Verify the name and mobile suffix on arrival, then select **Check in**. A cancellation is confirmed and irreversible in this interface.

**On the patient’s phone.** Choose English or Hindi. Opening a valid invitation shows an estimated call window, without booking a place. Enter optional travel minutes to see a warning if the trip may take longer than the wait. The estimate refreshes before the first submission. A worse warning pauses submission for review. Read the late-arrival rule, agree to share the information and submit. The returned private tracker shows the number and the changing estimate. The tracker starts with the travel minutes from the form. Adjust the time and buffer if useful. Both stay in this browser. An optional foreground browser alert asks the patient to check the departure time. The ticket explains when to contact reception. Show the number on arrival. After the visit, staff can record and share a follow-up date separately.

**During a disruption.** Pause calls for 15 minutes, resume early or let the pause lapse. The board and tracker change on refresh. Close registration separately when capacity runs out. If the doctor cannot return, stop intake, coordinate individually with accepted patients and use the downtime procedure. The software makes no medical urgency decisions. Staff escalate concerns to the clinician through the clinic’s existing process.

### Pre-registration warning

The [second synthetic comparison](EVALUATION.md#travel-check-and-alternatives) found a key tradeoff. At 100 requests per day the strong warning identified 26 of 30 missed turns. Forcing everyone who received any caution to join at the desk led to substantially longer on-site waits for the invited group. The warning stays optional and carries no automatic loss of rank.

<img src="trip-warning.png" width="310" alt="Private invitation warning and clinic contact before sharing a name or phone number">

| Private registration | Journey planning |
|---|---|
| <img src="registration-hi.png" width="310" alt="Hindi registration with consent and an assisted alternative"> | <img src="departure-hi.png" width="310" alt="Hindi tracker with a leave-by time calculated from a journey and buffer"> |

![Staff view with separate expected arrivals and waiting patients](reception.png)

![Synthetic day report with arrival metrics and their denominators](report.png)

![Manager reviewing a synthetic account and recent desk activity](staff.png)

## Architecture and data flow

The change keeps one deployable application. A single relational transaction can finish one visit, start another and enforce one active consultation. A separate queue broker, Redis cluster or Python model server would each introduce an additional failure mode and operating cost without evidence of a current need.

```mermaid
flowchart TD
  D["Reception and report"] --> A["Spring controllers and access checks"]
  P["Patient registration and tracker"] --> A
  B["Public board"] --> A
  A --> W["QueueWriter transaction"]
  W --> DB[("PostgreSQL")]
  A --> R["QueueService and WaitWindow"]
  R --> C["Short daily snapshot"]
  C --> DB
  W -->|"After commit"| N["TokenService and reminders"]
  N -->|"Invalidate"| C
  N -->|"Consent and claim"| M["Optional WhatsApp"]
  R -->|"Times and status"| T["Browser travel calculation"]
```

[QueueWriter](../../backend/src/main/java/com/queuelite/service/QueueWriter.java) serializes order-changing requests on a clinic row. [TokenRepository](../../backend/src/main/java/com/queuelite/repository/TokenRepository.java) scopes SQL to a clinic and where applicable a day. [QueueService](../../backend/src/main/java/com/queuelite/service/QueueService.java) shares a 2.5-second snapshot across concurrent readers and invalidates after a write. Browsers poll, so updates have measurable delay. The forecast is recalculated from an observation time. The cached response never grants permission to mutate a visit.

```mermaid
sequenceDiagram
  participant Desk
  participant API
  participant DB as PostgreSQL
  participant Patient
  Desk->>API: Request private invitation
  API->>DB: Store digest and expiry
  API-->>Desk: Return one code
  Desk-->>Patient: Share link privately
  Patient->>API: Preview using invitation code only
  API-->>Patient: Return times and clinic details
  Patient->>Patient: Compare local travel minutes
  Patient->>API: Recheck then submit consent, details, code and request ID
  API->>DB: Lock clinic and check link, limits and key
  alt First valid submission
    API->>DB: Insert reservation and consume code atomically
  else Same live code and matching retry
    DB-->>API: Return existing visit
  end
  API-->>Patient: Ticket ID and number
  Patient->>API: Poll ticket
  API-->>Patient: Range, queue status and server time
  Desk->>API: Confirm physical arrival
  API->>DB: Recheck state and assign effective rank
  Desk->>API: Confirm current and next visits
  API->>DB: Commit both transitions together
  API-->>Desk: Confirm selected number
```

### Visit state and fairness

```mermaid
stateDiagram-v2
  [*] --> Reserved: Private invitation
  [*] --> Waiting: Desk registration
  Reserved --> Cancelled: Cancel before arrival
  Reserved --> Waiting: Check in
  Waiting --> InProgress: Call
  Waiting --> Waiting: Defer
  InProgress --> Done: Finish
  Waiting --> NoShow: Absent
  InProgress --> NoShow: No answer
  NoShow --> Waiting: Return or undo
  InProgress --> Waiting: Correct or defer
  Done --> Waiting: Correct before follow-up
  Done --> [*]
  Cancelled --> [*]
```

A lower issued number keeps provisional rank until a higher number has been called. In that case, check-in joins behind everyone currently waiting. For example, if 12 is travelling, 13 enters and 14 waits, then 12 checks in, 14 stays next. A new 15 follows 12. The same rule drives the tracker. A deferral moves a patient back relative to their current position. An unavailable person never blocks the doctor. Staff can explicitly call an eligible waiting visit through the existing staff endpoint. That exception and manual deferrals require an audit trail before wider use. There is no automatic priority, emergency scoring, repeated-deferral limit or starvation guarantee.

The time to sort waiting visits is O(n log n). Scanning for a rank is O(n). A clinic lock serializes work for that clinic only. The database unique indexes still protect the invariants if another writer makes a mistake. A high number of independent clinics calls for tenant-aware authorization and operations first.

## API and database changes

Paths here follow `/api/clinics/{slug}`. [ClinicsController](../../backend/src/main/java/com/queuelite/controller/ClinicsController.java) is the contract. [Migration 007](../../backend/sql/migrations/007_opd.sql) adds the fields and predicates. Use a single consistent release of the client and the API.

| Operation | Caller and effect |
|---|---|
| `POST /invitations` | Signed-in staff. Returns a random one-use code and expiry, capped at 15 minutes or closing, whichever comes first. Creating an invitation reserves no capacity. |
| `POST /join/preview` | Valid unredeemed invitation only. Returns public clinic details, a new arrival forecast, expiry and timing flags. A separate preview budget protects join availability. The final join revalidates everything under the lock. |
| `POST /join` | Private code, request UUID, patient name, mobile and explicit consent. Returns only ticket ID and number. The live code and same key can recover a lost response with matching details until expiry. |
| `POST /tokens` | Staff. Send `request_id` for idempotency. A matching retry returns 200 and `replayed`, initial creation returns 201. `separate` confirms an intentional second matching visit. `notify_allowed` defaults to false. |
| `GET /queue/today` | Staff. Includes `queue_read_only`, visit revisions, expected arrivals, daily capacity, pause, closure, policy version and messaging capability. |
| `POST /availability` | Staff. Send `action` of `pause`, `resume`, `close` or `open` and the observed `policy_version`. Manual reopening cannot bypass the configured daily cap. |
| `PATCH /tokens/{id}/check-in` or `/cancel` | Staff. Send the reservation revision. Cancelling stops at the pre-arrival stage. |
| `POST /call-next` | Staff. Send `expected_next`, `expected_current` (may be null), `revision` and `current_revision` for an active consultation. The updated desk does this automatically. |
| `PATCH /tokens/{id}/done`, `/no-show`, `/restore` or `/push-back` | Staff. The desk supplies the observed revision. Deferrals accept 1–50 places. |
| `GET /board` and `GET /tokens/{id}` | Public numeric lookup and private visit tracker. Both responses include `queue_read_only`. Eligible forecasts have `as_of`, `earliest_ready_at`, `estimated_ready_at`, `latest_ready_at`, `missed_window`, `paused_until` and `estimate_after_closing`. |
| `POST /tokens/{id}/mute` | Holder of today's private link may disable automated updates. The link cannot enable them. |

A 409 means the requested transition or registration is incompatible with current state. Refresh and reconcile before retrying. Shared mode still accepts legacy empty call-next requests and optional revisions. Named mode requires versions for call-next and visit changes. The explicit call-in API can select a particular waiting patient. Named mode limits that override to the manager and records the target. Review its use before a pilot.

[Migration 008](../../backend/sql/migrations/008_staff.sql) adds clinic-scoped reception accounts, revocable sessions and a history of selected actions. [Staff access](STAFF.md) describes the authentication, manager endpoints, activation race, session lifetime, rollout and rollback. It adds a database lookup to protected requests and uses the existing database and scrypt support.

The schema adds `policy_version`, `closed_on` and `paused_until` to clinics. Visits gain `remote`, `checked_in_at`, `passed_at_check_in`, `registration_key`, `revision` and `notify_allowed`. A partial uniqueness constraint limits active consultations to one per clinic and day. Another prevents duplicate request keys in a clinic. Existing patients get no inferred messaging consent or historical arrival timestamp. Remote reservations must be checked in before becoming callable. The invitation table stores a SHA-256 digest, clinic, expiry and redeemed ticket reference. PostgreSQL row-level security is enabled on that table with no anonymous access policy. The server needs an authorized database role.

## Information boundaries

| Surface | What travels and what remains |
|---|---|
| Private QR | Code stays in the URL fragment until submitted in a request body. It can still be copied or photographed. Expired records are removed on subsequent invitation creation. |
| Patient page | A ticket ID works like a key. It exposes status and timing and can show the first name on an active same-day visit. It never returns the mobile. Older ticket metadata remains readable to a link holder. |
| Board | Token numbers, counts, clinic contact details and timing. The numeric lookup reveals visit state. No patient name, patient phone or private link. |
| Desk and report | Both roles can see names, contact details and follow-ups. Named mode restricts the daily report and built-in CSV to the manager. Shared mode still allows signed-in staff to export. Counts distinguish missing arrival evidence from zero minutes. The new nullable arrival outcome is captured atomically at check-in, excluded from public views and included in the staff CSV. It records if a later number had already been called according to queue state at check-in. |
| Travel and analytics | Journey and buffer stay on the device. The browser computes daily aggregates using the staff response. No GPS, external routing provider, symptom collection or model inference. |
| Notifications | New desk registrations require opt-in for automation. The patient can mute future updates. Remote visits remain opted out. A reminder rechecks status, revision, consent and pause when claiming. A message already in flight may arrive after a mute. |

The browser requests notification permission only on demand for its visible-page reminder. On phones without compatible support, keep the ticket open or call reception. Current automated WhatsApp delivery is best effort. A failed position reminder can retry on later activity. A claimed send interrupted by a crash may be lost. A timeout can mask delivery. A lapsed pause has no scheduled reminder job. The inbound bot still uses a point estimate and a 30-minute closing allowance in some replies. Align that wording with the tracker before enabling it for the pilot. Manual messaging, CSV downloads and shared devices need separate staff procedures.

## Interview guide

**Why store sessions in a database?** When someone leaves the team, the manager can invalidate that person's sessions while everyone else keeps working. The API checks a session again in the same transaction as a queue change. If revocation already committed or the history insert fails, the change rolls back. This buys a clear ordering between a desk action and revocation at the cost of a database lookup.

**Why split reservation from waiting?** A token identifies a visit. Presence determines who can be called. Keeping those facts separate means a patient can follow the queue from home without leaving the doctor idle.

**Why use a database lock if the frontend already checks?** Two desks can both see the same screen. Only the server can serialize the decisions and reject the stale one. The key handles repeat delivery of a registration. The revision handles a different decision against an old screen.

**What makes the estimate useful?** It accounts for the unfinished consultation and planned downtime, exposes uncertainty and turns the early end into a personalized departure time. On the simulated 100-request trace it beat the old measured median by 2.38 minutes of mean absolute error. The fixed baseline was competitive, so real evidence should decide whether to enable adaptation.

**What does this solve commercially?** It gives a small clinic a way to separate time spent travelling or waiting elsewhere from time spent in its waiting room. It leaves treatment and urgency to staff. One doctor still has finite capacity. A pilot must measure trust, staff effort and equitable access as well as average wait.
