# QueueLite web app

React 19 + Vite. See the [main README](../README.md) for the architecture,
deployment and the API this app talks to.

```bash
npm ci
npm run dev     # local dev server; proxies /api to the backend
npm test        # unit tests in tests/
npm run lint
npm run build
```

Layout: `src/pages` holds one component per route, `src/components` the shared
UI pieces, `src/api/queue.js` every call to the backend, and `src/lib` the pure
logic the pages share.

See the [frontend redesign notes](docs/redesign.md) for comparison screenshots, design decisions, bundle measurements and isolated browser tests.
