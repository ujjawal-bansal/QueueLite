# Individual staff access for a small OPD

[Engineering report](README.md) · [Rehearsal and rollback](PILOT.md) · [Test instructions](EVALUATION.md)

**28 December 2026.** The Dev Eye Care deployment uses a shared passcode. [Migration 008](../../backend/sql/migrations/008_staff.sql) created the staff tables. Enabling individual sign-in also requires manager credentials and `STAFF_ACCESS_MODE=named`. The [rehearsal](#rehearse-with-a-disposable-clinic) used a disposable database.

In named mode, each receptionist signs in with an individual ID. A manager can check who moved a token and revoke one person's access while the other desks keep working.

![Manager reviewing two synthetic staff IDs and the actions taken on token 1](staff.png)

## Who can do what

| Task in named mode | Reception | Manager |
|---|---|---|
| View today's queue, issue tokens and invitations, check in arrivals, cancel reservations | Yes | Yes |
| Call next, defer or restore a visit, record a no-show or completion, manage follow-ups | Yes | Yes |
| Pause calls for 15 minutes or resume early | Yes | Yes |
| Open or close registration for the day | No | Yes |
| Explicitly select a waiting token through the existing call-in API | No | Yes |
| Open the daily report or request a CSV export | No | Yes |
| Create, reset or disable reception accounts and view recent activity | No | Yes |

The API checks the session and permissions on every protected request. The browser also hides irrelevant controls. Reception still needs identifiable visit data for registration, calls and follow-ups. Restricting the built-in report and CSV routes cannot prevent someone copying data they can already see. Treat every signed-in desk as a private workspace.

## Rehearse with a disposable clinic

1. Use the [release checklist](PILOT.md#release-and-rollback-runbook), an isolated copy and a test notifier. A new database using [schema.sql](../../backend/sql/schema.sql) already has the staff tables. For an existing copy, complete migration 007 first. Stop writers and apply [008_staff.sql](../../backend/sql/migrations/008_staff.sql) with stop-on-error. Check row security and grants on all three new tables. The backend database role needs authorized access to the tables and identity sequence. Keep anonymous and browser database roles out.
2. Build the API in the backend folder. Run the following commands in a private interactive terminal. The second command prompts without echoing the passphrase. Store the printed hash in the deployment secret store. Never commit it, put the passphrase in command history or send it in a setup message.

```bash
./mvnw -B package -DskipTests
java -jar target/queuelite-api.jar hash-manager
```

3. Set `STAFF_ACCESS_MODE=named`, a unique `STAFF_MANAGER_ID` and the resulting `STAFF_MANAGER_HASH`. Keep a separate random `SESSION_SECRET` and the normal clinic settings. Choose an ID of 3–32 characters, starting with a lowercase letter and using lowercase letters, digits, dots, underscores or hyphens. Choose a new passphrase of 12–128 characters. Omit shared credentials. The optional Google allow-list is supported only for shared access. Named mode rejects Google sign-in and every legacy JWT, even when a Google client is configured. Avoid reusing an existing receptionist ID for the manager, as the server will reject that login. Apply identical settings to every instance. Switch browser and server together.
4. At `/staff/{slug}`, verify the shared passcode, recovery code and old shared sessions cannot enter. Sign in as the manager. Open **Team**, enter a new ID, then choose **Add staff**. Verify the recipient in person and give them the one-time code privately. It is visible for two minutes and usable for 15 minutes after issue. Clear the clipboard after any copy. A lost response requires a refresh and a reset if the account already exists.
5. On a separate device or browser profile, choose **Use a setup or reset code**, enter the ID and code, and choose a private passphrase. Issue a synthetic token. Confirm that **Report**, **Team** and registration closure are unavailable. Refresh **Team** on the manager's device and match the action to the test token. Download a synthetic CSV, confirm the export request and securely discard that file.
6. Choose **Reset access** to revoke all of that person's sessions and replace their credentials with a new one-time code. **Disable** revokes the sessions and leaves no usable password or code. **Enable access** issues a new code. Reserve the same ID for the same person to keep history attributable. Check that the disabled desk cannot load patient records after refresh.

For a lost manager passphrase, the authorized operator generates a fresh hash, updates the secret store and restarts every instance consistently. Rotating the manager hash, manager ID or session secret invalidates named sessions, including reception. Plan for every desk to sign back in. There is one configured manager per deployment. Assign a named backup operator for infrastructure recovery and rehearse the procedure.

## Why store sessions in PostgreSQL?

A shared passcode cannot distinguish two people or immediately revoke one person's signed cookie. The clinic already relies on PostgreSQL to serialize queue updates. A server-side session lets a reset take effect on the next protected request, without an additional identity service.

```mermaid
sequenceDiagram
    participant Desk as Staff browser
    participant API as Spring API
    participant DB as PostgreSQL
    Desk->>API: Request change with observed revision
    API->>DB: Look up active clinic session
    alt Revoked, expired, wrong identity or forbidden
        API-->>Desk: Refuse change and lock or show denial
    else Permitted
        API->>DB: Begin transaction and lock clinic
        API->>DB: Check visit state and session again
        alt Stale request or failed history write
            API->>DB: Roll back
            API-->>Desk: Refresh or reconcile
        else Valid change
            API->>DB: Save change and event together
            API->>DB: Commit
            API-->>Desk: Confirm change
        end
    end
```

The staff cookie holds a 256-bit random value. The server stores a keyed digest. Passwords and single-use setup codes are stored as salted scrypt hashes. Activation locks the account row. A second simultaneous redemption fails. Account changes compare revisions so an old admin screen cannot undo a newer change silently. Named call-next and status changes require the queue versions shown to the operator.

The server enforces a 15-minute idle limit and an absolute session lifetime of `SESSION_TTL_HOURS` (default 12 hours). Keyboard, pointer and wheel interaction can refresh the idle window. Background polls cannot. The desk also checks the session when returning to the page and every minute when visible. A local timer removes the workspace even if disconnected. A stale tab supplies its visible staff ID as a consistency check. The server derives authority solely from the cookie and stored role. Already displayed records may remain visible until the next check. Sign out and lock the device when leaving it.

## Interface and history

| Route | Meaning |
|---|---|
| `GET /api/auth/session` | Signed-in identity, role and remaining idle seconds. An anonymous 401 indicates whether to show named sign-in. |
| `POST /api/auth/login` and `/api/auth/activate` | Named sign-in accepts username and passcode. Activation also needs the setup code. Both share the login attempt limit. |
| `POST /api/auth/active` and `/api/auth/logout` | Record interaction or revoke the current session. |
| `GET /api/clinics/{slug}/staff` | Manager receives reception account states, revisions and the 100 latest events by database ID. |
| `POST /api/clinics/{slug}/staff` | Manager creates, disables or resets a reception account. Reset and disable require the current revision. |
| `GET /api/clinics/{slug}/report` and `POST /api/clinics/{slug}/report/export` | Manager requests a fresh report or export snapshot. The browser generates the CSV from the returned rows. |

The [access service](../../backend/src/main/java/com/queuelite/service/NamedAccess.java) records successful sign-ins, activations, sign-outs and account changes. The [audit service](../../backend/src/main/java/com/queuelite/service/StaffAudit.java) records invitations, new desk registrations, calls, visit corrections, intake controls, follow-up list access and changes, report views and export requests. Queue and follow-up writes commit with their events. Replayed registrations, rejected changes and rolled-back writes leave no successful action entry. An export request says nothing about whether a download completed.

Events contain staff IDs, role, action, time and, where relevant, the affected account or token number and day. They omit patient names, phone numbers, visit notes, private links and credentials. A token and day can still identify someone when joined with the register. Restrict access and include activity history in the retention plan. The latest 100 is a display limit. Older events stay in the database.

**Limits for the pilot.** This is an operational history. It omits individual queue reads, failed attempts, public activity and delivery outcomes. A call-next action identifies the person called in, while the prior visit may finish in the same change. History has no independent tamper-evident store, automatic expiry, reason codes or full before-and-after record. Agree on review responsibilities, retention, role boundaries and incident handling before using real data. There are no new paid services. Budget for a database lookup per protected request, occasional activity writes, scrypt work at sign-in and storage for events and backups. Measure latency on the intended infrastructure.

## Rollback boundary

The default `shared` mode keeps the existing passcode, optional Google login and recovery flow and does not require 008. It provides no individual history. For an unused rehearsal, stop all writers, verify the snapshot and run [rollback_008.sql](../../backend/sql/rollback_008.sql) before any 007 rollback. The script refuses to remove any staff account, session or event. Remove manager settings and use fresh secrets if returning an unused test deployment to shared mode.

After the first named sign-in, preserve the tables. Restrict staff access while investigating, rotate compromised credentials, reconcile recent actions and fix forward. Do not fall back silently to a shared passcode. When restoring backups, invalidate restored sessions and reconcile every disabled account and pending setup code before reopening access.
