# QueueLite frontend v2

Work starts at ef282ea on main. All fixtures under tests/browser are synthetic. No clinic credentials, messages or patient records are needed.

## Progress

- [x] Inspect public routes, sign-in gate, Spring controllers, session cookie, retries, notifications, queue order and IST clock. Capture baseline build and run 31 unit tests.
- [x] Shared layout, typography, status and dialog components
- [x] Reception, registration, QR and missed visits
- [x] Public board and patient tracker
- [x] Clinic home, access, report and follow-up pages
- [x] Verify screenshots, flows, bundle, accessibility and narrow screens
- [x] Reproduce lost replies, malformed responses, phone-entry errors and old tracking links. Check recovery at 320 px.
- [x] Exercise two independent reception desks against one synthetic queue and verify conflicting actions, follow-up dates and stalled reads.
- [x] Verify Hindi number entry and TV mode. Simulate a phone going offline, a hidden board, a stalled request and a link that stops working.

## Priorities

1. A single call can finish another visit. Make both effects explicit and reserve a confirmation for this transition. A long list also puts a reopened QR or missed visit out of sight. Show the handoff at the point of use and keep missed visits near the queue controls.
2. Search disappears below 26 waiting patients, including mid-search. Position disappears while filtering. Keep the unfiltered index and a visible search field. Keep the default limit of 25.
3. The board uses 680 px of a 1440 px display. Give the called number the most space. The public endpoint provides recent calls, counts and a single lookup. Never extrapolate the next number from the last call.
4. Distinguish a failed request from an empty clinic, an uncertain estimate from an appointment, and a closed visit from one that still refreshes.
5. Replace repeated headers and heavy stacked controls with consistent landmarks, short labels, responsive rows and keyboard-accessible dialogs.

## Before and after

The live home, public board and passcode gate were inspected read-only. All captures below come from local builds with simulated visits, names and phone numbers. The original and new screens use the same scenario. The newer fixture corrects example dates and the number ahead to agree with the desk.

| Screen | Original | Redesign | What changed |
| --- | --- | --- | --- |
| Desk, 1440 px | [Before](screens/before-desk-1440.png) | [After](screens/after-desk-1440.png) | At a height of 900 px the old submit button fell below the fold. A parallel registration column keeps both actions in view. |
| Desk, 390 px | [Before](screens/before-desk-390.png) | [After](screens/after-desk-390.png) | The next visit stays with the current one. A jump link skips the form. |
| Patient, 390 px | [Before](screens/before-patient-390.png) | [After](screens/after-patient-390.png) | Read your token, what to do and the estimated time without scanning repeated facts. [Hindi at 320 px](screens/after-hindi-320.png) |
| Board, 1440 px | [Before](screens/before-board-1440.png) | [After](screens/after-board-1440.png) | One large number, separate recent history, counts and last-update warnings. TV mode removes contact and lookup controls. |
| Home | [Before](screens/before-home-1440.png) | [After](screens/after-home-1440.png) | Clinic details and board access for patients. Staff have a distinct entrance. |
| Staff access | [Before](screens/before-login-390.png) | [After](screens/after-login-390.png) | Session errors allow a retry. Recovery replaces the passcode form and points staff to the administrator when unavailable. |
| Daily report | [Before](screens/before-report-1440.png) | [After](screens/after-report-1440.png) | Counts, typical times, filter, individual visits. Export explicitly covers all patients. |
| Follow-ups | [Before](screens/before-follow-1440.png) | [After](screens/after-follow-1440.png) | Due groups in urgency order. Show notes beside drafts and confirm closing a follow-up. |

The [QR handoff](screens/after-handoff-390.png) opens where staff are working, including when they need to send a link again. The image is generated locally when needed. A failed QR never hides SMS, WhatsApp or the copy action. A failed clipboard operation reveals a selectable link.

### What patients see when checking a number

| Situation | Screen | Expected behaviour |
| --- | --- | --- |
| A patient enters #४५ | [Hindi lookup, 390 px](screens/after-lookup-hi-390.png) | The result uses #45 to match the printed slip. Editing removes the previous answer at once. |
| The phone loses its connection | [Offline ticket, 390 px](screens/after-offline-390.png) | The patient keeps their number, the time of the last update and the clinic phone button. Travel advice and calls disappear. |
| Staff switch to the shared TV | [Hindi display, 1920 × 1080](screens/after-tv-hi-1920.png) | The board clears the form and stops requesting the individual number. It shows aggregate counts and called numbers without patient names or contact details. |

## Engineering decisions for review

**One queue, different responsibilities.** Spring chooses who goes in next. The desk renders the server order, including deferred positions. Filtering starts from already indexed rows so the first search match never becomes “next” by mistake. The combined action checks the active and next IDs again when the operator confirms. The endpoint still resolves the actual front patient. A server-side precondition would be needed to eliminate races between separate desks completely.

**Two reception desks.** Suppose both desks see #42 inside and #43 waiting. The first calls #43. The second still has its confirmation open. When that receptionist confirms, the desk reads the latest queue, sees that #43 is inside and [shows the updated queue](screens/after-shared-call-390.png) without sending a second call. It checks the active visit and the front of the line. An unrelated arrival at the back can go ahead without interrupting the call. For undo, completion and missed visits, it checks the specific token and its timestamps. The return message reports the number actually ahead, even when the queue is shorter than the selected delay.

**Possible duplicates.** A matching name and mobile number on a waiting or active visit prompts a [token review](screens/after-shared-registration-320.png). Name matching ignores case and repeated spaces. A shared family phone alone never triggers this prompt. Staff can intentionally issue a separate token. The check runs again before submission in case a third visit arrived while staff were reviewing.

**Follow-up changes.** Saving checks the original visit, and closing checks the open list, date and note. A change by another desk prompts a review. The form accepts whole days from 1 through 365 and preserves invalid input for correction. The server returns overdue visits and those due within 30 days. The [90-day example](screens/after-schedule-390.png) explains when the appointment will appear. The confirmation uses the due date returned by the server.

**Recoverability.** Registration and queue actions cannot overwrite one another while a write is pending. The desk keeps the eight-second undo for Done and No show, including inside the follow-up prompt. Saving a follow-up clears the undo, so restoring the visit cannot leave a scheduled reminder attached by mistake. The confirmation for a combined call directs users to Done when they need to schedule a return.

**When registration loses a reply.** A network error can mean that the clinic issued a token and the response never arrived. The desk retains the form and IDs of existing visits in memory. On the usual refresh it checks for new tokens with the same name and phone. A single waiting match gives staff a [review action at 320 px](screens/after-recovery-320.png). Multiple matches direct staff to the report. A second submission of the same details requires confirmation. Staff should confirm the match with the patient before sharing. This safeguard covers the last uncertain submission in this tab. Preventing duplicates across devices or reloads would require server support for a unique request ID.

**When the queue changes.** Moving a patient back is relative to their current position. Repeating the same request can move them twice, so the API client sends that action once. If a write cannot be confirmed, the last readable list stays in place and patient moves pause until a fresh queue arrives. An earlier poll cannot unlock the actions. Staff can refresh immediately or wait for the regular poll. A malformed response also leaves the list intact. Pasted Indian phone prefixes are removed only when ten local digits remain. The API and sharing links use those same digits.

**Trust in the display.** One stepped-back token can break numeric order. A public display that prints the next integers would misdirect people. The existing public API exposes counts, recent calls and an anonymous look-up. An ordered next-token feed would require a backend change. Previous lookup timers and responses cannot replace a newer selection. The board labels stale data, and the patient ticket suppresses outdated travel instructions.

**A number must have one meaning.** The lookup accepts a printed #, leading zeroes and Devanagari digits. A range such as 4-5 prompts a correction because joining the digits would select someone else's token. Editing cancels the pending lookup and any delayed retries. Clearing a valid result keeps the next board refresh on its existing schedule. The client checks the clinic and requested number, or the private visit ID, before showing a response.

**A lost connection.** The tracker and board share one React hook. Each mounted screen owns one refresh timer. A hidden tab or an offline event cancels the pending request. An active screen checks again on return. A 15-second deadline bounds each read attempt, including reading the response body. The existing backoff still handles a server waking up between attempts. During a retry, an outage or an invalid response the screen labels the last confirmed number and suppresses instructions. A 404 clears the data and stops automatic reads. The patient can retry manually.

**Polling and estimates.** The desk polls every nine seconds, skips polls during a change and ignores older responses. The visible board retains ten-second polling. Patient intervals remain 10, 25, 60 or 120 seconds, with visibility and terminal-state checks. The tracker uses the API estimate in IST and flags a possible overrun at closing even when the patient is next. With a valid estimate and one to three waiting patients ahead, it suggests leaving for the clinic. This matches the repository’s default reminder threshold. The tracking contract omits custom staff reminder settings and location data. The prompt cannot predict a journey or guarantee a consultation time.

**Old links and missed turns.** The tracker compares the issue date with the HTTP response date in Asia/Kolkata, using the device clock if the header is unavailable. Earlier active visits show a previous-visit message in English or Hindi without today's queue or travel advice. Completed visits keep their closing message. After a missed turn, the patient can request a status check. Regular polling resumes if staff have restored the visit.

**Shared interface.** The clinic keeps its eye mark. QueueLite’s Q identifies the product. Dark navy (#113540) frames the currently actionable token. Teal (#006C61) identifies primary controls on light surfaces and mint (#89EFD0) marks the next action on navy. Text accompanies status colours. The base stylesheet owns shared controls, focus rings, notices, skeletons and dialog rules. Route styles handle layout. Lucide supplies consistent line icons through named imports. A self-hosted variable DM Sans font gives staff forms consistent metrics. Public visitors use system fonts. The native dialog handles modal semantics and the shared wrapper manages keyboard cycling and dismissal.

## Performance

For a cold visit to each route, the Chromium layout tests collect unique requested assets before interaction. Node gzipSync compresses each production JS and CSS file separately with default settings. WOFF2 bytes are already compressed and shown separately. These are asset sizes in decimal KB. They exclude HTML, API traffic and HTTP headers. They are not wall-clock timings or field measurements.

| First visit | JS + CSS before | JS + CSS after | New font | Total after |
| --- | ---: | ---: | ---: | ---: |
| Home | 99.02 | 81.85 | 0 | 81.85 |
| Patient | 99.02 | 87.92 | 0 | 87.92 |
| Board | 99.02 | 88.63 | 0 | 88.63 |
| Sign-in | 99.02 | 83.33 | 0 | 83.33 |
| Staff desk | 99.02 | 98.98 | 36.93 | 135.91 |
| Report | 99.02 | 90.20 | 36.93 | 127.13 |
| Follow-ups | 99.02 | 90.81 | 36.93 | 127.75 |

The old single bundle loaded 93,763 bytes of JS plus 5,260 of CSS everywhere. The patient route dropped 11.2%. The first staff desk visit grew 37.3% including its font. The same hashed font can be reused across staff pages. The Vite build reports the QR generator separately at about 8.9 KB gzip, loaded only on handoff. For an especially bandwidth-limited deployment, system typography on staff screens is the first tradeoff to revisit.

### Request cost and remaining race

Before a guarded desk action, the client makes one extra read of the existing queue or follow-up endpoint. This adds a network round trip to protect against stale decisions. A test with 120 synthetic visits measured one verification response of 27,758 bytes before compression. The clinic response can differ in size. The read times out after eight seconds. A failed check leaves the form or last readable list available and sends no change. Normal reads retain cold-start retries. The client never automatically replays a write, since a second status change could undo another desk’s work.

The Spring queue snapshot can be cached for 2.5 seconds and staff writes invalidate it. Two desks can still both read before either writes. If the call endpoint returns a different patient, the desk identifies the actual token and pauses further moves until the next refresh. An atomic server check of the expected front and active visit, plus a unique request ID for each registration, would close the remaining gaps. These require separate backend work.

## Verification and handoff

From the frontend directory, use Node 22.12+ or 24. The test command builds with a same-origin API URL and serves the output on loopback. Tests intercept the clinic API and block non-local traffic. A preview connected to the standard Vercel rewrite may still use the real clinic API. Avoid entering test patients on that deployment.

```sh
npm ci
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:browser -- --fully-parallel --workers=3
```

- Clean install, lint, 49 Node tests and the Vite production build passed. All 66 Chromium tests passed using the local Chromium executable through CHROMIUM_PATH.
- Eight layouts at 320, 360, 390, 480, 768, 1280, 1440, 1920 and 2560 px. All 72 checks passed without horizontal page overflow. Screenshots were reviewed at phone, tablet and desktop sizes.
- Axe reported no violations for the selected WCAG 2.0, 2.1 and 2.2 A/AA rule tags at 390 and 1440 px across the eight layouts and in the Hindi TV view at 1920 px, for 17 scans in total. The keyboard check caught a reverse-tab escape and now verifies cycling, Escape and focus restoration. No unexpected console errors in the layout checks. A 401 is expected for a signed-out session.
- Tested sign-in, recovery unavailable, sign-out and expiry, token creation and reopening, QR generation and draft destinations, call, no-show, undo, push-back, completion, schedule failure and retry, follow-up confirmation, CSV download, delayed or failed requests, changed queues, empty and 120-patient days, tracker language and polling, stale links, anonymous lookups and TV mode.
- Ten browser tests in the reliability suite cover pasted prefixes, extra digits, a lost receipt, two uncertain queue actions, a restored turn, earlier visits, exhausted retries and invalid write and refresh responses. The receipt review also passed at 320 px.
- Seventeen shared-desk tests include a pair of browser contexts with independent request logs, a lost status reply, duplicate review, changed follow-ups, navigation during verification, a timeout, a conflicting server reply and a short queue.
- Thirteen public-screen tests cover the offline and reconnect transitions, a revoked link, an incorrect visit, a stalled request, incomplete data, input correction, TV mode, closing warnings, tab visibility, Hindi lookup, a missed visit and cancelled retries. The Hindi lookup also fit at 320, 390, 768 and 1280 px.
- Production staff actions, actual cookie issuance by Spring, message delivery, device QR scanning, physical TV legibility, Safari, real screen readers and clinical usability sessions remain unverified. Test these with clinic staff on a separate staging API and validate the Hindi copy with local readers before release.

## Public interface references

The design review used public product surfaces, feature overviews, interface guides and component examples. The last column records what was applied in QueueLite.

| Reference | Design question | Decision |
| --- | --- | --- |
| [Linear](https://linear.app/docs/display-options) | How much belongs on a row? | Keep identity, position, time and handoff. Omit secondary fields on phones. |
| [Stripe](https://docs.stripe.com/dashboard/basics) | How do staff inspect a record? | Open details from the row and label the scope of exports. |
| [Vercel](https://vercel.com/docs/deployments/managing-deployments) | How can status narrow a long record list? | Put status filters directly above the register. |
| [Notion](https://www.notion.com/help/views-filters-and-sorts) | Can two views share the same data? | Derive waiting and missed groups from one queue snapshot. |
| [Cliniko](https://www.cliniko.com/features/) | When is a return visit easiest to arrange? | Offer common intervals at completion. |
| [Zocdoc](https://www.zocdoc.com/) | What does a patient need to recognise? | Lead with clinic and doctor, then the immediate action. |
| [Doctolib](https://www.doctolib.fr/) | Where should help live? | Keep phone and directions near the visit. |
| [Cal.com](https://cal.com/) | How should time be presented? | Display a short local time and make uncertainty explicit. |
| [NHS](https://service-manual.nhs.uk/design-system/components/action-link) | How does a visitor enter a service? | One direct action leads to the board. |
| [GOV.UK](https://design-system.service.gov.uk/components/tag/) | Which labels can users press? | Separate status labels from controls and use words alongside colour. |
| [Qminder](https://www.qminder.com/features/waiting-room-tv/) | What needs to be readable across a room? | Give the called token the largest area and remove interaction controls in TV mode. |
