# QueueLite

[![CI](https://github.com/ujjawal-bansal/QueueLite/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ujjawal-bansal/QueueLite/actions/workflows/ci.yml)
**Java 21 · Spring Boot 3.5 · React 19 · Vite · PostgreSQL**

QueueLite manages a single doctor's outpatient queue. Reception can issue a walk-in token or invite a patient to register from home. Patients can track their turn in English or Hindi, estimate when to leave and check in at reception. The doctor calls patients who are present.

[Clinic home](https://queuelite.vercel.app/) · [Live queue board](https://queuelite.vercel.app/board/dev-eye-care) · [Staff sign-in](https://queuelite.vercel.app/staff/dev-eye-care) · [Run locally](#run-locally) · [Architecture](#architecture) · [Tests](#testing) · [API](#api)

## Deployment status

**Dev Eye Care, Moradabad · Verified 28 December 2026.** The homepage and public queue loaded in Chrome. At the time of the check, the board reported `queue_read_only: false` and `registration_closed: false`.

| Area | Release status |
|---|---|
| Application | [OPD automation #7](https://github.com/ujjawal-bansal/QueueLite/pull/7) and [clinic loading fix #8](https://github.com/ujjawal-bansal/QueueLite/pull/8) merged and deployed. [CI passed](https://github.com/ujjawal-bansal/QueueLite/actions/runs/52321705857). |
| Database | Supabase migrations [007](backend/sql/migrations/007_opd.sql) and [008](backend/sql/migrations/008_staff.sql) are applied. They cover queue controls, invitations, staff accounts, sessions and activity history. |
| Staff access | The deployed desk uses a shared passcode. [Individual manager and reception accounts](docs/opd/STAFF.md) require separate configuration. |
| WhatsApp | The API reports WhatsApp as its configured channel. End-to-end delivery still needs an authorized test. |

**Before a clinic pilot**, rehearse backup recovery and agree on consent and retention procedures. The [evaluation](docs/opd/EVALUATION.md) uses synthetic visits. Validate wait estimates during supervised shifts. See the [pilot checklist](docs/opd/PILOT.md) and [remaining work](docs/opd/PROGRESS.md#work-in-priority-order).

![Reception desk with walk-in registration, invitation controls, expected arrivals and the waiting list](docs/opd/reception.png)

*The screenshot uses fictional visitors. Use the [local setup](#run-locally) for practice. The links at the top open the live clinic.*

## A visit from start to finish

| Step | What happens |
|---|---|
| 1. Register | Reception issues a walk-in token or selects **Invite patient** to share a private link or QR code. The invitation expires after 15 minutes or at closing, whichever comes first. Patients can preview travel advice before registering. A successful registration reserves their place. |
| 2. Track the queue | Patients open their link in English or Hindi. Anyone with a printed number can check the [public board](https://queuelite.vercel.app/board/dev-eye-care), which accepts both `45` and `४५`. TV mode clears the lookup and hides the search form and clinic contact links. |
| 3. Arrive | Reception verifies the reservation and checks in the visitor. Only people present can be called. A visitor whose turn has passed joins behind those already waiting. |
| 4. Call the next patient | The desk shows the current and next visits together. If a patient misses a call, staff can put them back a few places down without changing their printed number. |
| 5. Close the visit | Staff can schedule a follow-up. In named mode the manager can review the day's report and export a CSV. |

[Hindi registration](docs/opd/registration-hi.png) · [Travel warning](docs/opd/trip-warning.png) · [Patient ticket](frontend/docs/screens/after-patient-390.png) · [TV mode](frontend/docs/screens/after-tv-hi-1920.png) · [Daily report](docs/opd/report.png) · [Design notes](frontend/docs/redesign.md)

## Architecture

```mermaid
flowchart TD
    Desk["Reception desk"] --> UI["React and Vite"]
    Phone["Patient phone"] --> UI
    TV["Waiting-room TV"] --> UI
    UI -->|"Same-origin /api requests"| API["Spring Boot API"]
    API -->|"JDBC"| DB["PostgreSQL"]
    API -->|"Optional reminders"| WA["WhatsApp Cloud API"]
    WA -->|"Signed webhooks"| API
```

The hosted frontend runs on Vercel and proxies API calls to Spring Boot on Render. The backend connects to PostgreSQL on Supabase through JDBC. The [Docker image](Dockerfile) can also serve the compiled React app and API together. The [engineering report](docs/opd/README.md#architecture-and-data-flow) covers registration, queue ordering and visit state transitions.

### How the queue works

- **Daily numbering.** The API stores the clinic's date in `token_day` using `Asia/Kolkata`. A unique index on `(clinic_id, token_day, token_number)` rejects duplicate numbers. A clinic-row lock serializes allocation, and a repeated request key returns the original receipt. Visit revisions guard against changes made at another desk.
- **Late arrivals.** `token_number` identifies the printed ticket. A separate `queue_position` lets staff move a returning patient between two others without renumbering the queue.
- **Wait estimates.** The API estimates a range from the work ahead, the active consultation, pauses and the clinic's usual pace. The patient can subtract travel time and a buffer on their device. With measured pace enabled, it uses the median of recent call-in gaps, then falls back to the previous seven days or the configured average when samples are scarce.
- **Shared reads.** Concurrent readers share a 2.5-second snapshot of the day's tokens. Staff changes invalidate it. The clinic listing uses a separate 60-second cache. Live decisions read current intake and pause settings. Patient pages poll every 10–120 seconds depending on position and pause in hidden tabs.
- **Reminders.** A background task claims each reminder with a conditional database update before sending it. A failed send releases the claim so the next queue change can retry. Moving a patient back can make them eligible for a new reminder.

The [schema](backend/sql/schema.sql) stores clinic settings in `clinics` and visits in `tokens`. Expiring invitations store a digest. Named access adds reception accounts, sessions and an activity log. A follow-up belongs to its original visit. Its due date, note and status stay on that row.

| Code | Responsibility |
|---|---|
| [Controllers](backend/src/main/java/com/queuelite/controller) | Handle HTTP requests, validate input and format responses |
| [Services](backend/src/main/java/com/queuelite/service) | Run queue operations, authentication, follow-ups and notifications |
| [Repositories](backend/src/main/java/com/queuelite/repository) | Execute SQL through JDBC |
| [React pages](frontend/src/pages) and [components](frontend/src/components) | Render the clinic, staff, patient and board views |
| [API client](frontend/src/api/queue.js) and [polling hook](frontend/src/hooks/usePublicQueue.js) | Handle requests, retries and page visibility |

## Run locally

Clone the repository and run the commands below from its root. Use synthetic names and numbers for testing.

```bash
git clone https://github.com/ujjawal-bansal/QueueLite.git
cd QueueLite
```

### Docker Compose

Docker Compose builds the app and starts PostgreSQL 16. You can generate the staff credentials with the same image, without a local Java installation.

```bash
cp -n docker/app.env.example docker/app.env
docker compose build app
docker run --rm queuelite-java:local generate-secrets
docker run --rm -it queuelite-java:local hash-passcode
```

Choose a passcode when prompted. The tools **print** the values. Paste the `SESSION_SECRET` and `STAFF_PASSCODE_HASH` values into `docker/app.env` using the [example format](docker/app.env.example). Keep the single quotes around each value so Compose preserves the dollar signs in the hash.

```bash
docker compose up
```

Open the [local staff desk](http://localhost:8080/staff/dev-eye-care) and sign in with the passcode you chose. Issue a sample token, open its tracking link in a second tab and call it from the desk. The [local board](http://localhost:8080/board/dev-eye-care) should show the same number.

The local stack uses `NOTIFIER=console`. It initializes the schema and sample clinic on the first start with an empty database volume. `docker compose down` stops the stack and keeps the data.

### Java and React development servers

Use **JDK 21**, **Node.js 22.12+** and a dedicated PostgreSQL database. The repository includes the Maven wrapper.

1. **Prepare the database.** Apply [schema.sql](backend/sql/schema.sql) to an empty database. On standalone PostgreSQL, create the two roles in [00-roles.sql](docker/db-init/00-roles.sql) first if they are missing. Supabase already provides them. For an existing QueueLite database, apply only the outstanding [migrations](backend/sql/migrations) in order through [007](backend/sql/migrations/007_opd.sql). Add [008](backend/sql/migrations/008_staff.sql) before enabling named access.
2. **Generate local credentials.** Run these commands in the first terminal.

   ```bash
   cd backend
   cp -n .env.example .env
   ./mvnw package -DskipTests
   java -jar target/queuelite-api.jar generate-secrets
   java -jar target/queuelite-api.jar hash-passcode
   ```

3. **Start the API.** In `backend/.env`, replace the sample `DATABASE_URL` and paste the printed `SESSION_SECRET` and `STAFF_PASSCODE_HASH` values without surrounding quotes. Keep `NOTIFIER=console`. In that same terminal, run `./mvnw spring-boot:run` and check [API health](http://localhost:3001/api/health).
4. **Start the frontend.** In a second terminal at the repository root, run the following commands.

   ```bash
   cd frontend
   cp -n .env.example .env
   npm ci
   npm run dev
   ```

Open [localhost:5173](http://localhost:5173). The [frontend example](frontend/.env.example) points directly to port 3001. Set `VITE_API_BASE_URL=` explicitly to use the [Vite proxy](frontend/vite.config.js) instead. Restart the relevant process after editing an environment file.

## Testing

**28 December 2026 release checks.** The local run passed 158 Java tests, 54 frontend unit tests, 74 Chromium scenarios with API fixtures and two browser journeys against Spring Boot and disposable PostgreSQL. [GitHub CI](.github/workflows/ci.yml) runs the default Java suite, frontend unit tests, lint and the production build. Browser journeys and performance measurements run separately. See the [evaluation report](docs/opd/EVALUATION.md) for results and [reproduction instructions](docs/opd/EVALUATION.md#reproduction).

From the repository root, run each command independently.

```bash
(cd backend && ./mvnw test)
(cd frontend && npm ci && npm test && npm run lint && npm run build)
```

| Suite | What it checks |
|---|---|
| [Backend integration](backend/src/test/java/com/queuelite/integration) | The [006 to 007 upgrade](backend/src/test/java/com/queuelite/integration/ClinicRolloutTest.java), a simulated 100-patient day, concurrent token issuance, IST midnight, staff access, tracking, follow-ups and reminder retries |
| [Backend services](backend/src/test/java/com/queuelite/service) | Queue ordering, wait estimates, cache expiry, signed sessions and Google account checks |
| [Frontend](frontend/tests) | Hindi and English inputs, ticket states, queue updates, registration, report calculations and CSV escaping |

The backend tests start an embedded PostgreSQL instance and use a recording notifier. Google credential verification is mocked in the sign-in unit tests. These checks do not require a live clinic database, Google account or WhatsApp delivery.

For the [Chromium scenarios](frontend/tests/browser), install frontend dependencies as above, then run the following command.

```bash
(cd frontend && npx playwright install chromium && npm run test:browser)
```

After the fixture suite exits, run the shared and named staff journeys. These tests also use port 4178.

```bash
(cd backend && ./mvnw -B -Dtest=ClinicBrowserIT,NamedBrowserIT test)
```

## Configuration

See [backend/.env.example](backend/.env.example) for the full list. Keep database credentials, signing secrets, passcode hashes and provider tokens on the server.

| Setting | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection URI or JDBC URL |
| `CLINIC_SLUG` | Required. Must match the clinic row. The sample schema seeds `dev-eye-care`. |
| `FRONTEND_URL` | Public origin for tracking links and browser access. Use HTTPS in production. |
| `ALLOWED_ORIGINS` | Additional browser origins, separated by commas |
| `APP_ENV` | Defaults to `development`. Production enables secure cookies and structured logs. |
| `SESSION_SECRET` · `STAFF_PASSCODE_HASH` | Session secret for both modes. Shared access also needs a passcode hash. |
| `STAFF_ACCESS_MODE` | Defaults to `shared`. Set `named` after migration 008 for individual access. |
| `STAFF_MANAGER_ID` · `STAFF_MANAGER_HASH` | Required only in named mode. Generate the hash with the interactive `hash-manager` command. |
| `OPD_REMOTE_LIMIT` · `OPD_DAILY_LIMIT` | Daily remote and overall limits. Defaults are 20 remote and no overall cap. A remote limit of zero disables invitations. |
| `SESSION_TTL_HOURS` | Staff session lifetime, 12 hours by default |
| `STAFF_RECOVERY_CODE_HASH` | Optional. Leaving it empty disables recovery sign-in. |
| `GOOGLE_CLIENT_ID` · `STAFF_GOOGLE_EMAILS` | Optional pair for Google staff access |
| `AVG_CONSULT_MINUTES` · `USE_MEASURED_PACE` | Fallback of 15 minutes. The clinic row takes precedence. Measured pace defaults to `false`. |
| `REMINDER_LEAD_PATIENTS` | Heads-up window, three waiting patients by default. Set to `0` to disable it. |
| `NOTIFIER` | Use `console` locally or `whatsapp` with configured credentials and templates. |

### Staff sign-in

**Named mode.** Follow the [manager setup and rehearsal guide](docs/opd/STAFF.md). One manager issues individual reception accounts and can revoke access on all devices. Sessions lock after 15 idle minutes. Only the manager can open or close registration, call a specific waiting token via the API, administer accounts or request the daily report and CSV. Shared passcodes, recovery, Google login and old JWTs are disabled in this mode.

**Shared mode.** Staff can sign in with the clinic passcode. The API issues a signed JWT in the `HttpOnly` cookie `ql_session`. To set up recovery, run `java -jar target/queuelite-api.jar generate-recovery` from `backend/` after building the JAR. Store the recovery code separately and copy only its hash into the environment.

**Shared mode also supports optional Google sign-in.** Register the staff site's exact JavaScript origin with a Google OAuth web client. Set `GOOGLE_CLIENT_ID` and a comma-separated `STAFF_GOOGLE_EMAILS` list of individual Gmail or Google Workspace addresses together. Restart the API. Leave both unset to hide the button.

The API verifies the ID token and checks the verified email against the staff list. It rechecks membership when reading a Google session. The login page receives the public client ID. The staff list stays on the server.

### WhatsApp

The desk can share a QR code or open a prefilled message manually. Automated notifications require explicit opt-in at reception. Remote registrations start with automation off. Automatic sending uses the WhatsApp Cloud API. Set `NOTIFIER=whatsapp`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET` and `WHATSAPP_VERIFY_TOKEN` on the server. Configure the webhook at `/api/whatsapp/webhook`.

Match the template names and locale to the templates approved for your account. The [notifier](backend/src/main/java/com/queuelite/service/notification/MessagingNotifier.java) sends variables in this order.

| Template setting | Trigger | Variables |
|---|---|---|
| `WHATSAPP_TEMPLATE_TOKEN_ISSUED` | Staff issue a token | Issued number |
| `WHATSAPP_TEMPLATE_HEADS_UP` | The patient is within the reminder window | Current number, patients ahead |
| `WHATSAPP_TEMPLATE_YOUR_TURN` | The patient is next | Current number, patient's number |

Leave the heads-up template blank until it is ready. The automatic issue message carries the token number. Staff can share the tracking URL separately. Follow-up reminders are manual.

## API

The routes below use `/api` as their prefix. Replace `:slug` with the configured clinic slug. The [controllers](backend/src/main/java/com/queuelite/controller) define request bodies and response fields.

| Method | Route after `/api` | Access |
|---|---|---|
| GET | `/health`, `/clinic` | Public |
| GET | `/clinics/:slug/board`, optionally with `?token=45` | Public |
| GET | `/clinics/:slug/tokens/:tokenId` | Anyone with the tracking link |
| GET | `/auth/methods` | Public |
| POST | `/auth/login`, `/auth/logout` | Public |
| POST | `/auth/recover`, `/auth/google` | Shared mode when configured |
| POST | `/auth/activate` | One-time setup code in named mode |
| POST | `/auth/active` | Signed-in named staff |
| GET, POST | `/clinics/:slug/staff` | Named manager |
| GET | `/clinics/:slug/report` | Named manager |
| POST | `/clinics/:slug/report/export` | Named manager |
| POST | `/clinics/:slug/invitations` | Staff |
| POST | `/clinics/:slug/join/preview`, `/clinics/:slug/join` | Private invitation holder |
| POST | `/clinics/:slug/availability` | Staff may pause and resume. In named mode only managers may open or close intake. |
| POST | `/clinics/:slug/tokens/:tokenId/mute` | Same-day ticket holder |
| GET | `/auth/session` | Staff |
| GET | `/clinics/:slug/queue/today` | Staff |
| POST | `/clinics/:slug/tokens`, `/clinics/:slug/call-next` | Staff |
| PATCH | `/clinics/:slug/tokens/:tokenId/{done,no-show,restore,push-back,check-in,cancel}` | Staff |
| PATCH | `/clinics/:slug/tokens/:tokenId/call-in` | Shared staff or named manager |
| GET | `/clinics/:slug/follow-ups` | Staff |
| POST | `/clinics/:slug/tokens/:tokenId/follow-up` | Staff |
| PATCH | `/clinics/:slug/follow-ups/:followUpId/{done,cancel}` | Staff |
| GET | `/whatsapp/webhook` | Webhook verification token |
| POST | `/whatsapp/webhook` | Signed webhook requests |

## Privacy and access

- **Public board.** The board and number lookup omit patient names and phone numbers. The clinic's contact details are public.
- **Tracking links.** Anyone with the full URL can open the ticket. Active same-day tickets can display the first name. The API omits patient phone numbers. Treat the link and its QR code as private.
- **Staff records.** The desk and CSV export include patient names and phone numbers. Restrict access to downloaded reports. The [exporter](frontend/src/lib/report.js) escapes cells that could be interpreted as spreadsheet formulas.
- **Logs.** Request paths can contain tracking IDs. The console notifier can print tracking URLs. Restrict access to logs and use synthetic records for local testing.
- **Rate limits.** The API groups requests by client address and action. The [request limits](backend/src/main/java/com/queuelite/security/RateLimiter.java) allow 30 sign-in attempts per 15 minutes and 10 recovery attempts per hour. Per-minute limits are 120 invitation previews, 40 joins, 240 other rate-limited writes and 3,000 public reads. Clients behind a proxy may share a limit.

## Deployment

1. **Database.** Use a fresh schema or upgrade an existing database through migration 007, then 008 for named mode. Follow the [rehearsal and rollback plan](docs/opd/PILOT.md) before a coordinated release. Spring Boot does not run the SQL migrations automatically.
2. **API.** Build the root [Dockerfile](Dockerfile) or use the [Render Blueprint](render.yaml). Set the database URL, staff credentials and public frontend origin. The Blueprint selects WhatsApp, so switch to `console` if you are deploying without messaging credentials.
3. **Frontend.** Serve the bundled UI from the API image or deploy `frontend/` to Vercel. For a separate deployment, update the API destination in [vercel.json](frontend/vercel.json) to your own backend before testing. The checked-in rewrite points to the live clinic.
4. **Verify.** Check [API health](https://queuelite-api.onrender.com/api/health), then open `/api/clinic` and `/api/clinics/:slug/board` through the frontend host. Health checks the process alone. Confirm the expected listing, a successful board read and `queue_read_only: false` before accepting patients.

### Homepage startup

On [queuelite.vercel.app](https://queuelite.vercel.app/), patients can [see the public listing](frontend/docs/screens/home-during-startup.png), call the clinic, get directions or open the board while the API starts. The homepage refreshes the listing from `/api/clinic` in the background. Staff sign-in and live queue data still require the server. Other hosts and builds with a separate API origin load their own clinic from the API.

When the clinic changes its public contact details, hours or slug, update the [bundled listing](frontend/src/lib/publicClinic.js) alongside the backend configuration. The [startup tests](frontend/tests/browser/home.spec.mjs) exercise a first visit, a delayed refresh, retry and a removed clinic using local files and simulated API responses.

### Staff sign-in after an idle period

The desk displays the sign-in form immediately while it checks the session cookie. Staff can type and press **Sign In** once. An existing session opens the desk directly. A shared passcode is sent only after the API confirms the desk is signed out and uses shared access. **Cancel sign-in**, switching tabs or leaving the page cancels a pending submission. In named mode, use the staff ID form when it appears.

The initial session check allows up to eight seconds per read and retries temporary connectivity failures for up to 70 seconds overall. A failed check leaves the desk locked and clears the typed passcode. Sign-in requests are never automatically retried. The [startup tests](frontend/tests/browser/staff-startup.spec.mjs) cover these cases with simulated responses.

The [Docker image](Dockerfile) uses Java 21 Class Data Sharing to reduce startup work. It builds the archive with a local placeholder configuration. No clinic credentials or database access are needed to generate it. The JVM can start normally if it cannot use the archive. A sleeping host still needs time to wake up. Scheduled health checks can be delayed.

### Troubleshooting the deployed app

| What you see | What to check |
|---|---|
| “Showing saved details” or “Opening the clinic…” | The Render service may be starting. Allow about a minute for automatic retries, then check [health](https://queuelite.vercel.app/api/health). |
| “Couldn’t refresh clinic details” | The saved listing may be outdated. Use **Try again** to refresh it in place. A 404 or 410 from the API removes the listing and its links. |
| “Clinic information is temporarily unavailable” | Check the [clinic listing](https://queuelite.vercel.app/api/clinic) through the same host. If health succeeds but the listing fails, verify the database connection, `CLINIC_SLUG` and schema version in the API environment. |
| “Queue updates are paused” | Check the [board response](https://queuelite.vercel.app/api/clinics/dev-eye-care/board). `queue_read_only: true` indicates the compatibility mode below. A future `paused_until` is a temporary pause in calls. `registration_closed` indicates closed intake or a full day. |
| No registration form on the homepage | Remote registration requires a private invitation from reception. The homepage links to the public board and staff sign-in. |

### If the API is deployed before migration 007

On a database at 006, the homepage still shows the clinic's saved contact details, hours and links. The board and private tickets show the last recorded state without advising patients to travel. The desk and follow-ups are read only. The API refuses queue changes and invitation previews with HTTP 503 until the database can enforce visit revisions, registration keys and messaging consent.

Use the [release runbook](docs/opd/PILOT.md#release-and-rollback-runbook) for the authorized upgrade. Refresh the board and desk afterward. The API detects the new columns on the next live lookup. This fallback covers a complete 006 schema. For a missing clinic, an inaccessible database or a partial manual migration, check the API logs and configuration. The service never substitutes a sample listing or runs migrations automatically.

### Operating the clinic

- **Clinic details.** Edit the matching row in `clinics` to change the doctor, contact details, opening hours or average consultation time. Allow up to a minute for the API cache to refresh.
- **Shared staff access.** Generate a new passcode hash, replace `STAFF_PASSCODE_HASH` and restart the API. Rotate `SESSION_SECRET` too if all existing sessions must end.
- **Messaging outage.** Staff can still issue tokens. Share the QR code or copy the tracking link if an automatic message fails.
- **Daily reporting.** The [staff desk](https://queuelite.vercel.app/staff/dev-eye-care), [daily report](https://queuelite.vercel.app/staff/dev-eye-care/today) and [follow-ups](https://queuelite.vercel.app/staff/dev-eye-care/follow-ups) require a staff session. The report covers the current clinic day.

Each deployment serves one clinic. Numbering restarts at midnight IST. Patients can track a token received at the desk or through a private invitation.
