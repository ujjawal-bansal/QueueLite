# QueueLite web app

React 19 and Vite power the reception desk, private registration, bilingual patient tracker and public queue board. See the [deployment status](../README.md#deployment-status) for the hosted app. For development, follow the [backend setup](../README.md#java-and-react-development-servers) first and use fictional visits in a local test database.

## Run locally

From `frontend/`, use Node.js 22.12+ and npm.

```bash
npm ci
cp -n .env.example .env
npm run dev
```

If you already have a local `.env`, edit it instead of copying over it. Open [localhost:5173](http://localhost:5173) or the address printed by Vite.

The [API client](src/api/queue.js) distinguishes an empty value from a missing variable. Choose one setting and restart Vite after editing it.

| Setting in `.env` | Where requests go |
| --- | --- |
| `VITE_API_BASE_URL=http://localhost:3001` | Directly to the local Spring Boot server, as in [.env.example](.env.example) |
| `VITE_API_BASE_URL=` | To the same origin. The [Vite dev proxy](vite.config.js) forwards `/api` to port 3001. |

Leaving the variable unset causes the client to reject requests. For a separate deployment, review [vercel.json](vercel.json) before building. Its rewrite targets the live clinic API.

If the clinic listing loads but the board shows “Queue updates are paused”, check `queue_read_only` in the board response. See [troubleshooting](../README.md#troubleshooting-the-deployed-app) before changing the frontend configuration.

## Checks

```bash
npm test
npm run lint
npm run build
```

For browser tests, run `npx playwright install chromium` once, then `npm run test:browser`. [Playwright](playwright.config.mjs) builds the app and starts a preview on port 4178.

## Source map

- [Pages](src/pages/) and [components](src/components/) implement the desk, board and ticket views.
- [usePublicQueue](src/hooks/usePublicQueue.js) manages refreshes, retries and page visibility.
- [Shared logic](src/lib/) includes queue ordering, input validation and report formatting.
- [Design notes](docs/redesign.md) include screenshots and browser test details.
