# QueueLite frontend v2

Work starts at ef282ea on main. All fixtures under tests/browser are synthetic. No clinic credentials, messages or patient records are needed.

## Progress

- [x] Inspect public routes, sign-in gate, Spring controllers, session cookie, retries, notifications, queue order and IST clock. Capture baseline build and run 31 unit tests.
- [x] Shared layout, typography, status and dialog components
- [x] Reception, registration, QR and missed visits
- [x] Public board and patient tracker
- [ ] Clinic home, access, report and follow-up pages
- [ ] Verify screenshots, flows, bundle, accessibility and narrow screens

## Priorities

1. A single call can finish another visit. Make both effects explicit and reserve a confirmation for this transition. A long list also puts a reopened QR or missed visit out of sight. Show the handoff at the point of use and keep missed visits near the queue controls.
2. Search disappears below 26 waiting patients, including mid-search. Position disappears while filtering. Keep the unfiltered index and a visible search field. Keep the default limit of 25.
3. The board uses 680 px of a 1440 px display. Give the called number the most space. The public endpoint provides recent calls, counts and a single lookup. Never extrapolate the next number from the last call.
4. Distinguish a failed request from an empty clinic, an uncertain estimate from an appointment, and a closed visit from one that still refreshes.
5. Replace repeated headers and heavy stacked controls with consistent landmarks, short labels, responsive rows and keyboard-accessible dialogs.
