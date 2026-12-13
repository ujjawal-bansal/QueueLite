# From review branch to a measured clinic pilot

[Engineering report](README.md) · [Experiments](EVALUATION.md) · [Progress](PROGRESS.md)

**Decision on 13 December 2026 — keep this build in isolated review.** Dev Eye Care, Moradabad is a proposed first partner. No participation, outcomes, deployment or operating budget have been assumed.

## Cost of one month

An isolated clinic could serve the built frontend and Spring from one container. Budget $25 per month for one always-on 1 CPU / 2 GB [Render service](https://render.com/pricing) and $25 for a separate [Supabase Pro database project and plan](https://supabase.com/pricing). This is a planning envelope with a separate paid setup per clinic. Verify plan terms, location, compute credits, billing currency, retention and taxes with each provider. Free hosting plus disposable PostgreSQL is enough for a synthetic demonstration. A sleeping service, a paused database or a backup without a recovery drill is a poor fit for a busy reception.

**Assumptions.** 26 working days per month, same daily volume at each clinic. App and database costs are in US dollars. The three messaging columns are additional rupees for one billable utility message per visit on average. ₹0.115 is an illustrative India rate based on a [provider rate table](https://www.ycloud.com/blog/whatsapp-api-message-pricing-update-effective-january-1-2027) that describes the India rate as unchanged. Recheck Meta's actual account rate, template classification, service window and taxes at activation.

| Clinics | App | Database | Monthly infrastructure | Messaging at 40/day each | At 100/day each | At 200/day each |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | $25 | $25 | $50 | ₹119.60 | ₹299 | ₹598 |
| 10 | $250 | $250 | $500 | ₹1,196 | ₹2,990 | ₹5,980 |
| 100 | $2,500 | $2,500 | $5,000 | ₹11,960 | ₹29,900 | ₹59,800 |

- Monthly billable units equal clinics × visits per day × 26 × average paid sends per visit. With automation off, automated messaging is ₹0. With three paid sends per visit, triple the example. For instance, 100 visits a day at one clinic would cost ₹897 at three sends. An intermediary such as [Twilio](https://www.twilio.com/en-us/whatsapp/pricing) can add per-message fees. This implementation uses the existing direct integration. No broker, paid inference, routing or SMS gateway is required.
- Add operator support, incident coverage, devices, connectivity, domains, backups beyond the plan, retention, logs, egress, high availability and taxes. These are excluded and need quotes. A second application instance per clinic would add at least the compute line again. The table is a budget scenario, with no proof the listed capacity meets a production SLA. The 200-visit column illustrates demand above the modeled capacity of one clinician.
- To estimate transfer before rollout, multiply active devices by polls per minute, average compressed response size and minutes open. For example, 100 continuously open trackers at six polls per minute and 1 KB each for 480 minutes on 26 days is roughly 7.5 GB of response bodies. This excludes headers, staff lists, static assets and database traffic. Measure actual client intervals and SQL traffic separately.

### Scaling decision

1. **One clinic.** Keep one clinic and one doctor per deployment. Separate secrets, staff sessions, message number, backup and database role. Set local hours, average pace and total limit from observations. Confirm the IST calendar assumption.
2. **Ten clinics.** Automate provisioning and per-clinic restore drills for isolated deployments. Add named operators, role checks, access history and per-clinic operational dashboards. Test separation of exports, follow-ups, webhook routing and reminder claims before any pooling.
3. **One hundred clinics.** Consider pooling only after independent isolation tests. Resolve membership from authenticated staff, scope every query and cache key, use database policies as an additional boundary, partition quotas and route provider callbacks by tenant. Give each doctor a separate session and lock. Add durable reminder events, delivery reconciliation and tenant-level recovery before sharing workers. Benchmark peak morning arrivals and database-pool contention. The current single-slug authentication and in-memory budgets cannot provide these guarantees.

## Privacy and operational prerequisites

This is an engineering assessment for India, subject to local legal review. The [government commencement notification](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf) phases the Digital Personal Data Protection Act. The one-year provisions include section 6(9) and section 27(1)(d). Under the published schedule, sections 3–5, most of section 6 and sections 7–17 take effect 18 months after November 2025 publication, in May 2027. [The Rules](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf) also have phased dates. Consult [MeitY's index and corrigendum](https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa) for the current text and check for later changes before a pilot. Ask counsel to assess continuing IT Act and [SPDI Rules](https://www.meity.gov.in/sites/upload_files/dit/files/GSR313E_10511%281%29.pdf) obligations, medical confidentiality and any applicable record-retention rules. There is no claim of certified compliance.

| Before real records | Required evidence |
|---|---|
| Establish responsibility | Name the responsible clinic contact and processors. Review purpose, provider terms, data locations, access, incident escalation and vendor deletion. |
| Explain the choice | Approve Hindi and English notices with purpose, fields, recipients, retention, contact, withdrawal and grievance routes. Record version, time and scope of consent. The current checkbox and messaging flag alone are insufficient evidence. Establish separate guardian and assisted pathways. The online adult instruction does not verify age. |
| Limit exposure | Replace shared passcodes with individually attributable roles before a multi-user pilot. Record access, exports, overrides and corrections. Set inactivity locks. Redact ticket paths and bodies at edge, analytics and error services. Keep private QR codes out of communal spaces. |
| Define retention | Agree a lawful retention schedule for contact details, follow-ups, links, logs, exports and backups. Add scheduled expiry, ticket revocation, verified correction and erasure workflows and reconciliation after restore. Today only the invite has a timed expiry. Do not enter diagnoses or clinical history in free text. |
| Make operations recoverable | Confirm database network restrictions, encrypted backups and a separate restore environment. Choose recovery objectives with the clinic. Rehearse an interruption and reconciliation with synthetic records before authorizing patient use. |

## Suggested Dev Eye Care pilot

**Preparation.** Obtain written authorization covering roles, dates, data handling and measurement. Resolve the gates above. Walk through a typical opening, rush, lunch interruption and closing with the receptionist. Confirm where visitors actually wait and what determines service order. Count companions separately. Keep a paper number option for people without a smartphone or a usable phone number. No diagnosis is needed.

**Baseline for ten comparable working days.** Record anonymous timestamps for arrival, registration, call and finish, plus doctor availability. Count people waiting every 15 minutes, queue questions, registration handling time, paperwork, exceptions, interruptions and unserved arrivals. Record weekday, staffing, session hours and volume. Agree on definitions before looking at the comparison.

**Dry run and staff training.** On a synthetic clinic practice duplicate recovery, family members sharing a phone, a late arrival, a cancellation, a missed call, undo, staff handover, pausing, closing and a lost connection. Staff must be able to explain why a later token may enter first. Place a public board QR by the entrance and a help sign at reception. Issue each registration or ticket QR privately. Never mount a reusable personal code on a wall.

**Supervised rollout only after approval.** Start with desk-only registration for three comparable shifts and a reconciled backup register. Use `OPD_REMOTE_LIMIT=0` initially. If accurate, try five invitations per day in a busy session where the early bound exceeds travel plus buffer. Keep the travel check manual at the desk until validated. Set the total cap from observed throughput, work remaining, closing time and a reserve agreed with the clinician. For example, 420 usable minutes divided by seven minutes each gives 60 visits before a reserve. Keep messaging automation off. Increase only after reviewing late check-ins and walk-in outcomes. Retire parallel routine entry only after the clinic accepts reconciliation and recovery.

| Measure | Collection and proposed decision |
|---|---|
| On-site wait | Compare check-in to call by comparable shifts, walk-in versus remote. Target at least 15% lower overall median, with walk-in p90 no more than five minutes worse. Record unserved people separately. |
| Crowding | Compare median and peak waiting-room headcounts on matched days. Count physical occupants in addition to tokens. |
| Reception effort | Time registrations and count questions, manual entries and exception handling per 100 arrivals. Target at least 20% fewer repetitive inquiries without longer handling time. Count invitation sharing and check-in. |
| Forecast and equity | Record minimal de-identified forecast snapshots at issuance and ten-minute intervals. Compare MAE, RMSE, median error, range coverage and width by position and time. Track remote guests passed before arrival. Pause expansion above 10% after 20 attended remote visits. Review individual complaints immediately. |
| Adoption and trust | Track assisted use, remote completion, cancellations and people unable to register. Offer an optional anonymous 1–5 question on clarity and ask staff what slowed them down. |
| Reliability | Reconcile all visit numbers and changes daily. Track failures, stale screens, conflicts, time to recover and confirmed delivery if a channel is eventually authorized. Stop on any unexplained missing visit, duplicate live number, privacy incident or unsafe queue instruction. |

The clinic would set the final thresholds. Actual effects are unknown. Review at least ten matched intervention days. Compare by day as well as by patient so one busy shift does not dominate. Show denominators, report missing timestamps and variation between days. Voluntary remote use creates selection bias. No causal claim follows from this simple comparison.

## Release and rollback runbook

These instructions describe a future authorized rollout. No production commands were executed. Use a new synthetic database and a private preview with separate secrets and a recording notifier for every rehearsal. A frontend preview pointing to the production API is unsuitable.

1. **Preflight.** Confirm migration 006 and a working restore of a recent encrypted backup. Document current versions, active clients, operator roles and the last issued number. Inspect duplicate in-progress visits per clinic and day, inconsistent dates and legacy positions above the highest issued number. Ask the clinic to reconcile anomalies. The migration refuses duplicates. Verify that previous automatic messaging is disabled before any rollback.
2. **Rehearse.** Run [the test sequence](EVALUATION.md) and rehearse interrupted submissions and unsuccessful rollback. For a completely new synthetic instance use [schema.sql](../../backend/sql/schema.sql). For an existing 006 copy stop all writers including older clients, integrations and jobs, then apply [007_opd.sql](../../backend/sql/migrations/007_opd.sql) once with stop-on-error. It is transactional, with a five-second lock wait limit. Abort on a lock or constraint failure. Verify columns, check constraints, both unique indexes, invite digest storage, grants and row security. There is no need to reissue historic visits.
3. **Cutover after authorization.** Upgrade server and client together during a clinic break. Keep remote intake and messaging disabled initially. Check authenticated and anonymous routes, day, timezone, capacity and reminder settings. Verify a full synthetic visit on the isolated environment, never by adding a test patient to live records. Confirm no older desk session remains.
4. **Observe.** The health endpoint is a liveness signal. It does not demonstrate database or delivery readiness. Monitor time since the last valid queue refresh, write latency, count of status 409 and 429, failed sends, database pool and lock waits, successful backups and failed logins. Keep ticket URLs, names and phone numbers out of telemetry. Alert on sustained failures and document the clinic contact and technical owner. Dedicated readiness checks and monitoring integrations are pending.
5. **Failure at the desk.** Stop new invitations. If able, close registration and pause calls as appropriate. Announce that the board may be stale. Assign a single staff member a paper log with an unmistakable temporary prefix and timestamp. Never issue competing digital numbers. On recovery, refresh all desks, verify the last confirmed number, resolve uncertain requests against existing visits, reconcile temporary entries once in order and confirm the counts with a second person. Staff must handle exceptions to ordering manually.
6. **Rollback before activity.** Stop all writers. With a verified snapshot and zero use of the new features, [rollback_007.sql](../../backend/sql/rollback_007.sql) checks for evidence of use under exclusive table locks. If it succeeds, reinstall the matching previous API and web build and repeat the checks. Keep automatic sending disabled because the older code lacks the new consent checks.
7. **After activity.** The down script deliberately refuses to drop OPD data. Keep the schema and preserve the data. Disable intake and messaging, retain an incident snapshot, reconcile reservations and consents and use a forward fix. Never force the down script or overwrite a live clinic with an older backup. Restore separately, compare records and reconcile changes after the backup with authorized operators before any approved recovery.

**Interview takeaway.** A rollback script is useful only while it can preserve the information people have entrusted to the system. Once an invitation has become a visit, deleting the new fields would discard its arrival state and messaging choice.
