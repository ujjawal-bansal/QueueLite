# QueueLite

> **OPD automation branch · awaiting review.** See the [engineering report](docs/opd/README.md),
> [synthetic evaluation](docs/opd/EVALUATION.md) and [pilot and rollback plan](docs/opd/PILOT.md).
> Requires schema 007 and a coordinated client and server release. Opt-in [individual staff access](docs/opd/STAFF.md)
> also requires migration 008. Live links below refer to the existing release.

Walk-in token queue for **Dev Eye Care**, Civil Lines, Moradabad
(Dr. Sachin Dev). The front desk issues numbered tokens; patients follow their
turn from a link, a public board, or by messaging the clinic on WhatsApp,
instead of sitting in the waiting room.

Built for a hundred-patient day, which is a different problem from a
ten-patient morning and is the reason behind most of what follows.

```
frontend/   React 19 + Vite                  ->  Vercel (or bundled into the API image)
backend/    Spring Boot 3.5 + Java 21        ->  Render (Docker)
            Supabase (Postgres, over JDBC)       data
            WhatsApp Cloud API                   notifications
```

The backend was originally Express on Node 20. It was ported to Spring Boot
with the same API, the same JSON shapes and the same database, so the React
app did not change. Existing staff passcode hashes and signed-in sessions keep
working across the switch; see [Moving from the Node API](#moving-from-the-node-api).

---

## Contents

- [Live](#live)
- [Architecture](#architecture)
- [Data model](#data-model)
- [API](#api)
- [Configuration](#configuration)
- [WhatsApp](#whatsapp)
- [Deploying](#deploying)
- [Moving from the Node API](#moving-from-the-node-api)
- [Operations](#operations)
- [Testing](#testing)
- [Security](#security)
- [Known limitations](#known-limitations)

---

## Live

**<https://queuelite.vercel.app>**

| Page | Link | Who can reach it |
|---|---|---|
| Waiting-room board | [queuelite.vercel.app/board/dev-eye-care](https://queuelite.vercel.app/board/dev-eye-care) | public |
| Staff desk | [queuelite.vercel.app/staff/dev-eye-care](https://queuelite.vercel.app/staff/dev-eye-care) | clinic passcode |
| End-of-day report | [/staff/dev-eye-care/today](https://queuelite.vercel.app/staff/dev-eye-care/today) | clinic passcode |
| Follow-ups | [/staff/dev-eye-care/follow-ups](https://queuelite.vercel.app/staff/dev-eye-care/follow-ups) | clinic passcode |
| Patient tracker | `/q/dev-eye-care/:tokenId` | anyone holding the link |

API health: <https://queuelite-api.onrender.com/api/health>

The board is the one worth opening first: it needs no sign-in and shows the
queue as the waiting room sees it. The free tier sleeps, so the first request
after a quiet spell takes half a minute while Render wakes; the app shows
loading placeholders rather than appearing stuck.

The queue day is an **Asia/Kolkata calendar day**: numbering restarts at IST
midnight wherever the server runs. One deployment serves one clinic;
`CLINIC_SLUG` names it and any other slug is refused, so a guessed URL cannot
reach another clinic's queue.

---

## Architecture

```
                    ┌──────────────────────────────────────┐
   patient's phone  │  Vercel                              │
   staff laptop ────┤    React SPA                         │
   waiting-room TV  │    /api/*  ──rewrite──┐              │
                    └───────────────────────┼──────────────┘
                                            │  same origin, so no CORS
                                            │  and a first-party cookie
                    ┌───────────────────────▼──────────────┐
                    │  Render                              │
                    │    Spring Boot API                   │
                    │      queue snapshot (2.5s, in-proc)  │
                    │      reminder engine                 │
                    └───┬──────────────────────────────┬───┘
                        │ JDBC (pooler)                │ Graph API
                    ┌───▼──────────────┐        ┌──────▼───────┐
                    │  Supabase        │        │  WhatsApp    │
                    │  Postgres        │        │  Cloud API   │
                    └──────────────────┘        └──────────────┘
```

**The browser holds no database credentials.** Everything goes through the
API, which connects to Postgres server-side. Vercel rewrites `/api/*` to Render, so
the browser makes same-origin requests: no CORS preflight to get wrong, and the
staff session cookie is first-party.

### Code layout

The backend is layered MVC. A request goes controller → service →
repository, and each layer only calls the one below it.

```
backend/src/main/java/com/queuelite/
  controller/    HTTP endpoints. Parse and validate input, call a service,
                 shape the JSON response. No SQL, no business rules.
  service/       Business logic: the queue snapshot, issuing and calling
                 tokens, follow-ups, reminders, auth, the WhatsApp bot.
                 QueueRules holds the pure ordering and estimate maths.
    notification/  Notifier and its WhatsApp-backed implementation
  repository/    Every SQL statement, one class per table (plain JDBC)
  model/         Records for the domain: Token, Clinic, FollowUp, QueueState
  dto/           Response envelope (ApiResponse)
  exception/     ApiException and the global handler that renders it
  security/      Staff guard, rate limiting, scrypt hashing
  filter/        Servlet filters: security headers, request logging
  client/        Outbound HTTP clients (WhatsApp Cloud API)
  config/        Environment config, Spring beans, CORS and interceptors
  util/          IST time helpers, request parsing helpers
  cli/           One-off command line tools (hash a passcode, etc.)

backend/src/test/java/com/queuelite/
  integration/   Full-app tests over HTTP against a real Postgres
  support/       Test harness (embedded DB, fake clock, recording notifier)
  …              Unit tests sit in the same package as the class they cover

frontend/src/
  pages/         One component per route (the views)
  components/    Shared UI pieces
  api/           Every call to the backend goes through queue.js
  lib/           Pure logic shared by pages, covered by frontend/tests
```

### Load, and why the snapshot exists

A hundred open tracking pages polling every nine seconds is roughly 700
requests a minute, and they all arrive from Vercel's edge as one caller. Two
things keep that flat:

- **Tracking pages poll on a schedule set by how close the patient is:** ten
  seconds at the front of the queue, two minutes forty back, nothing at all in
  a backgrounded tab or after the visit ends.
- **Every concurrent reader shares one snapshot** of the day's tokens, held in
  process for 2.5 seconds and dropped the moment staff change anything. A whole
  waiting room refreshing at once costs a single database read.

### Token numbering

Numbers are allocated **by the API**, not by a database function.

They used to come from a stored `create_token` that derived the clinic day
itself. It got the boundary wrong, so patients arriving after IST midnight were
all issued the previous day's last number, and replacing the function on the
live database proved unreliable. Now:

1. `token_day` is a **column**, written when the token is issued, so the clinic
   day is stored once rather than derived by two systems that can disagree.
2. The writer locks the clinic row, checks the request ID, duplicate and capacity, then allocates the next number.
3. Unique indexes enforce one number per clinic and day, one visit per registration key within a clinic and one active consultation per clinic and day.

Existing databases require migration 007 after 006. Use a separate test database to rehearse the [upgrade](docs/opd/PILOT.md).

### Reminders

Only opted-in waiting visits qualify for automatic reminders. Remote registration leaves messages off.

| Rung | When | Message |
|---|---|---|
| `heads_up` | `REMINDER_LEAD_PATIENTS` (3) ahead | "start heading over" |
| `your_turn` | nobody left ahead | "you're next" |

The turn notification alone is no use to someone waiting at home: it arrives
when they already need to be in the room.

Postgres claims a reminder before dispatch. A reported failure releases its claim for another attempt on queue activity. A provider timeout can hide actual delivery. Review the [delivery limits](docs/opd/README.md) before enabling WhatsApp.

### Wait estimates

The [forecast](docs/opd/EVALUATION.md) includes the current visit, opening time, a pause, and people waiting ahead. It gives a range. The tracker asks people to contact reception if the upper end exceeds closing time.
With `USE_MEASURED_PACE=true`, eligible call gaps from today or seven previous days can replace the clinic's configured pace. The default is off.

### Late patients

A patient who misses their call and returns had two possible outcomes, both
wrong: dropped from the queue, or restored to the *front*, because their token
number was the lowest one still waiting.

`queue_position` separates *which token you were issued* from *when you will be
seen*. It is `numeric`, so a patient can always be placed **between** two
others without renumbering anyone, and it stays null for everybody who turns up
when called. The flow is:

1. Called, nobody comes. **No Answer** marks a no-show; the desk moves on.
2. They turn up late. **Back to Queue** asks *after how many patients* and
   slots them in a few places down.

---

## Data model

Three active tables. Follow-ups stay on the visit. `opd_invites` holds short-lived, single-use registration digests and their redemption records.

**`clinics`**, one row per deployment. Name, doctor, address, phone, map link,
opening hours and `avg_consult_minutes` all live here, so changing any of them
takes effect without a deploy.

**`tokens`**, one row per issued visit.

| Column | Purpose |
|---|---|
| `token_number` | what the patient is told, restarts daily |
| `token_day` | the Kolkata day it counts towards, stored not derived |
| `status` | `reserved`, `waiting`, `in_progress`, `done`, `no_show`, `cancelled` |
| `registration_key`, `revision` | retry identity and version of a visit |
| `remote`, `checked_in_at`, `passed_at_check_in`, `notify_allowed` | source, arrival, order at check-in and messaging preference |
| `queue_position` | effective rank for deferred visits and late arrivals |
| `called_in_at`, `completed_at` | when they were called and when the visit ended |
| `heads_up_sent_at`, `turn_notified_at` | reminder claims, one send each |
| `follow_up_due_on`, `follow_up_note`, `follow_up_status` | the doctor's instruction to come back |

Indexes worth knowing: a **unique** one on `(clinic_id, token_day,
token_number)`, a read index on `(clinic_id, token_day, queue_position,
token_number)` for the queue, and a partial index on open follow-ups so the
~99% of tokens without one cost nothing to skip.

---

## API

All responses are `{ success, data }` or `{ success, error }`.

| Method | Path | Auth |
|---|---|---|
| `GET` | `/api/health` | public |
| `GET` | `/api/clinic` | public |
| `GET` | `/api/clinics/:slug/board` | public |
| `GET` | `/api/clinics/:slug/tokens/:tokenId` | public (tracking link) |
| `POST` | `/api/auth/login` \| `/recover` \| `/logout` | public |
| `GET` | `/api/auth/session` | staff |
| `GET` | `/api/clinics/:slug/queue/today` | **staff** |
| `POST` | `/api/clinics/:slug/tokens` | **staff** |
| `POST` | `/api/clinics/:slug/invitations` or `/availability` | **staff** |
| `POST` | `/api/clinics/:slug/join/preview` | unused private invitation |
| `POST` | `/api/clinics/:slug/join` | invitation and consent |
| `POST` | `/api/clinics/:slug/tokens/:id/mute` | tracking link |
| `PATCH` | `/api/clinics/:slug/tokens/:id/check-in` or `/cancel` | **staff** |
| `POST` | `/api/clinics/:slug/call-next` | **staff** |
| `PATCH` | `/api/clinics/:slug/tokens/:id/call-in` \| `/done` \| `/no-show` \| `/restore` \| `/push-back` | **staff** |
| `GET` | `/api/clinics/:slug/follow-ups` | **staff** |
| `POST` | `/api/clinics/:slug/tokens/:id/follow-up` | **staff** |
| `PATCH` | `/api/clinics/:slug/follow-ups/:id/done` \| `/cancel` | **staff** |
| `GET`/`POST` | `/api/whatsapp/webhook` | Meta (signature-verified) |

Calling a patient in closes out whoever was `in_progress` in the same
transaction, so at most one patient is ever being seen and a failure cannot
leave the clinic with nobody marked as seen.

### Auth

**Named mode** adds an individual manager, reception accounts, revocable
sessions, an idle lock and activity history. See the [permissions and setup guide](docs/opd/STAFF.md).
Named mode disables shared sign-in, old JWTs and the recovery code. Only the
manager can open or close registration, manage staff, view the report or
request the built-in CSV export.

**Shared mode** is the compatibility default. It exchanges the clinic passcode for a signed JWT in an **httpOnly**
cookie (`ql_session`, 12h). The passcode is stored only as a scrypt hash.

If the desk forgets it, `STAFF_RECOVERY_CODE_HASH` enables a break-glass
sign-in: rate limited to ten attempts an hour, constant-time compared, and
absent entirely (404, not 403) when no code is configured. A session opened
that way shows an amber banner on every page until the passcode is reset, so a
clinic does not quietly run on it for months.

The patient tracking route is deliberately public: the unguessable token UUID
is the capability, and that endpoint never returns a phone number.

---

## Configuration

`backend/.env`, and the same names on Render. See `.env.example` for the full
list.

| Setting | Default | What it does |
|---|---|---|
| `DATABASE_URL` | none | Supabase's Postgres connection string (URI or `jdbc:` form) |
| `APP_ENV` | `development` | `production` turns on secure cookies and JSON logs (`NODE_ENV` is still read) |
| `CLINIC_SLUG` | `dev-eye-care` | the one clinic this deployment serves |
| `FRONTEND_URL` | none | CORS allow-list *and* the base of every tracking link |
| `AVG_CONSULT_MINUTES` | `15` | fallback minutes per patient |
| `OPD_REMOTE_LIMIT` | `20` | max remote registrations per IST day, zero disables |
| `OPD_DAILY_LIMIT` | `0` | max total tokens per IST day, zero disables this cap |
| `USE_MEASURED_PACE` | `false` | override that with today's measured pace |
| `REMINDER_LEAD_PATIENTS` | `3` | how far ahead the "heading over" message goes; `0` disables |
| `SESSION_TTL_HOURS` | `12` | maximum session duration in hours. Named sessions also expire after 15 idle minutes |
| `STAFF_ACCESS_MODE` | `shared` | use `named` for individual accounts after migration 008 |
| `STAFF_MANAGER_ID` and `STAFF_MANAGER_HASH` | unset | required in named mode only. Generate the hash with the interactive `hash-manager` command |
| `NOTIFIER` | `console` | `console` logs messages, `whatsapp` sends them |
| `STAFF_RECOVERY_CODE_HASH` | unset | optional recovery in shared mode only |

The server refuses to start on a malformed value and names it, rather than
failing later at the moment somebody needs it.

---

## WhatsApp

Uses the **official Meta Cloud API**. Unofficial libraries that automate
WhatsApp Web (`whatsapp-web.js`, Baileys) violate WhatsApp's terms and get
numbers banned; do not put one behind a clinic.

### What works with no approval at all

Every issued token shows a **QR code** at the desk, and **Send on WhatsApp**
opens the desk's own WhatsApp with the patient's number and the message already
typed. That is an ordinary personal message: no template, no five-recipient
limit, no cost, and it reaches the patients who booked by phone and are not at
the counter to scan anything. The same button sends follow-up reminders.

### Automatic sending

Business-initiated messages need a template approved under **WhatsApp Manager,
Message Templates**, category *Utility*. Two constraints learned from
rejections: a raw URL cannot be a body variable, and the word "token" is read
as an authentication code. The business name cannot be a variable either.

```
queue_token_issued
  Dev Eye Care: your number today is {{1}}. Please keep this message.

queue_your_turn
  Dev Eye Care: now seeing number {{1}}. You are next, number {{2}}. Please come in.

queue_heads_up
  Dev Eye Care: number {{1}}, you are {{2}} patients away. Please start heading to the clinic.
```

Variable order is what the code sends; changing it means changing
`backend/src/main/java/com/queuelite/service/notification/MessagingNotifier.java`.

**Leave `WHATSAPP_TEMPLATE_HEADS_UP` empty until its template is approved.**
The heads-up then stays off rather than failing on every send, and nobody is
marked as reminded for a message that was never sent.

Reaching real patients automatically also needs a verified business number.
Test mode reaches five registered numbers only.

> **India / DLT:** WhatsApp Cloud API does **not** require TRAI DLT
> registration (that applies to SMS). A Meta-approved display name is needed.

---

## Deploying

### Backend to Render

`render.yaml` is checked in; create a **Blueprint** from the repo and set the
secrets marked `sync: false`. `CLINIC_SLUG` is already `dev-eye-care` and
`SESSION_SECRET` is generated by Render. Render builds the root `Dockerfile`:
it compiles the React app, bundles it into the Spring Boot jar and runs that on
a slim Java 21 runtime sized for the free tier's 512 MB.

`DATABASE_URL` is Supabase's **Session pooler** connection string (Project
Settings, Database, Connection string, URI). Render's free tier has no IPv6
and Supabase's direct host is IPv6-only, so the direct string will not
connect from Render.

Because the image also serves the React build, the Render URL on its own is a
complete deployment: the desk, the board and the tracker all load from it.
Keeping Vercel in front is optional.

Health check is `/api/health`. The free tier sleeps after inactivity, so the
checked-in GitHub Action pings it every ten minutes to keep the first request
of the morning fast.

### Frontend to Vercel

Import the repo with root directory `frontend`. `vercel.json` supplies the SPA
rewrite (without it, refreshing `/q/...` 404s), proxies `/api` to Render, and
sets security headers.

Render and Vercel each need the other's URL: deploy the backend with a
placeholder `FRONTEND_URL`, deploy the frontend, then correct it. It is the
CORS allow-list *and* the base of every tracking link, so a wrong value breaks
both sign-in and patient links.

### Order of operations

Rehearse migration 007 after 006 with all writers stopped. Follow the [release gates](docs/opd/PILOT.md) before any authorized rollout.

### Working on it locally

Needs Java 21 and Node 20+. Maven comes with the repo (`./mvnw`).

```bash
cd backend  && cp .env.example .env && ./mvnw spring-boot:run          # :3001
cd frontend && cp .env.example .env && npm install && npm run dev      # :5173
```

The setup tools are built into the jar. Build it once with
`./mvnw package -DskipTests`, then:

```bash
java -jar target/queuelite-api.jar generate-secrets     # SESSION_SECRET
java -jar target/queuelite-api.jar hash-passcode        # STAFF_PASSCODE_HASH
java -jar target/queuelite-api.jar generate-recovery    # optional break-glass code
java -jar target/queuelite-api.jar test-whatsapp 9876543210
```

They fill in the blanks in `backend/.env`.
`NOTIFIER=console` is the default and logs messages instead of sending them, so
the whole app works before WhatsApp is configured.

Apply `backend/sql/schema.sql` to a fresh test database, or run migrations through 007 in order for an existing copy. Add 008 for named access. Restart after editing the environment.

#### Running with Docker

`docker-compose.yml` runs the same image Render builds (API and React app
together) against a local Postgres 16 that loads `backend/sql/schema.sql` on
first start. It needs only Docker.

```bash
cp docker/app.env.example docker/app.env
# Fill in SESSION_SECRET (generate-secrets) and STAFF_PASSCODE_HASH
# (hash-passcode <passcode>), as above. Keep the single quotes: the hash
# contains $, which Compose would otherwise expand.
docker compose up --build        # http://localhost:8080
```

The staff desk is at `http://localhost:8080/staff/dev-eye-care`. Port 8080
leaves 3001 and 5173 free for the dev servers. `APP_ENV` stays `development`
here because production marks the session cookie Secure, which a browser drops
on plain `http://localhost`. `docker compose down -v` wipes the database; the
schema loads again on the next `up`.

---

## Moving from the Node API

The API surface is identical, so the React app, Vercel's rewrite and the
GitHub keep-alive need no changes. On the Render service:

1. **Runtime:** switch the service to Docker (or recreate it from the updated
   `render.yaml` Blueprint).
2. **Database:** add `DATABASE_URL` (Supabase's Session pooler URI).
   `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are no longer read and can be
   removed once the Java service is healthy.
3. **Everything else stays:** `STAFF_PASSCODE_HASH`, `STAFF_RECOVERY_CODE_HASH`
   and `SESSION_SECRET` are read exactly as before, so the desk's passcode and
   its current sign-in survive the switch. `NODE_ENV=production` is still
   honoured; `APP_ENV` is the new name.

What changed underneath:

- **Plain SQL over JDBC** instead of PostgREST. No more
  `notify pgrst, 'reload schema'` dance before the API sees a new column.
- **Call In is one transaction** in the API (close out whoever is being seen,
  call in the next), and reminder claims are conditional `UPDATE`s. The
  `call_in_token` and `claim_reminder` functions are no longer called; they can
  stay in the database harmlessly.
- **No `token_day` fallback** (see [Token numbering](#token-numbering)).
- **Start-up** is about 3 seconds on a warm machine; a cold Render free-tier
  wake-up takes a little longer than Node did, which the frontend's retry
  window already covers.

---

## Operations

**Clinic details** live in the `clinics` row, not in code. Editing it updates
the patient page, the board, the messages staff send and the bot's replies.

**Rotating the staff passcode:** `java -jar queuelite-api.jar hash-passcode`, update
`STAFF_PASSCODE_HASH` on Render, redeploy. Rotating `SESSION_SECRET` too signs
everyone out immediately.

**Daily rhythm:** nothing to reset. Numbering restarts at IST midnight and
yesterday's queue simply stops being today's.

**Logs:** structured JSON (Logstash format) in Render's log tab when
`APP_ENV=production`, readable lines locally. The API logs one line per request
(method, route template, status, time). Review proxy and provider logs separately. Each
reminder pass logs how many were due and how many went out; every
recovery-code attempt is logged at `warn`.

**If WhatsApp breaks:** the queue keeps working. Sends are best-effort and
failures are logged, never surfaced to the front desk. Unsent reminders retry
on the next queue movement, and staff fall back to the QR code and the
tap-to-send buttons.

---

## Testing

```bash
cd backend  && ./mvnw test  # 115 tests, starts its own Postgres
cd frontend && npm test     # 31 tests
cd frontend && npm run lint && npm run build
```

The backend suite drives the real Spring Boot app over HTTP against a **real
Postgres** (an embedded one the tests download and start themselves, so no
Docker and no Supabase project is needed). It applies `sql/schema.sql` as is,
unique index and all, so a change made to the SQL and not the code fails a test
rather than surprising you in production. Only the clock, the WhatsApp sender
and the background executor are swapped out.

What the tests are actually protecting, most of it written after something went
wrong:

- a simulated clinic day: 100 patients issued, called, pushed back, no-showed,
  restored and tracked
- numbering restarts at 1 on a new day, and two entries landing together take
  different numbers
- the clinic day rolls over at IST midnight, not UTC midnight
- passcode hashes and session cookies made by the Node API still verify
- a hundred simultaneous trackers cost one database read
- a WhatsApp outage does not cost a patient their notification
- the board never returns a name or a phone number
- dates that would otherwise crash `Intl` render as empty strings

---

## Security

- **Rate limits:** 30 sign-ins / 15 min, 10 recovery attempts / hour, 240
  writes / min, 3000 public reads / min. Every request arrives from Vercel's
  edge as one caller, so these are global budgets sized for a full waiting
  room.
- Only `FRONTEND_URL` (plus `ALLOWED_ORIGINS`) may call the API.
- Every response carries the headers `helmet` used to set: HSTS, `nosniff`,
  frame protection, a strict CSP and friends.
- The public board omits identity and contact data. A private ticket can show a first name during an active visit today. Protect this bearer link.
- The CSV export escapes cells beginning `=`, `+`, `-` or `@`, which Excel and
  Sheets would otherwise execute as formulas.
- `noindex` and a `robots.txt`: the tracker shows a patient's name to whoever
  holds the link, so none of this should be crawled.
- The database password belongs **only** in Render's environment. Never in
  the repo, never in the frontend.

---

## Known limitations

- **No automatic follow-up reminders.** The follow-up list is a staff record
  and the contact is made by hand, because the clinic has no approved template
  and no verified business number. Promising a message that never arrives is
  worse than promising nothing.
- **Automatic WhatsApp reaches five numbers** until Meta verifies the business.
  The tap-to-send buttons reach anyone, today.
- **Today only.** The report and the queue are scoped to the current IST day;
  there is no history view yet.
- **One clinic per deployment**, by design.
- **`public.follow_ups` is unused.** Migration 004 created it, 005 superseded
  it. Drop it once you are satisfied it is empty.
