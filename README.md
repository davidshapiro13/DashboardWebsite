# David's independent dashboard

GitHub Pages serves the React/Vite frontend from the `docs/` folder on the `standalone-pages` branch. The original private preview remains unchanged. The independently hosted Cloudflare Worker validates the owner's password and stores personal data in a dedicated D1 database. All checked-in files are application source or build artifacts; do not commit live data, exports, credentials, or .env files.

## Build and tests

```sh
npm ci
npm run build
npm run build:pages
node scripts/test-standalone.mjs
npx esbuild standalone/index.js --bundle --format=esm --platform=browser --target=es2022 --minify --outfile=standalone/worker.bundle.js
```

The tests use an empty in-memory SQLite database with fake credentials. They exercise owner login, denied anonymous requests, session revocation, planner persistence, revision conflicts, research-only access, and originating-site checks.

## Deployment checklist

1. In Cloudflare Workers, deploy the bundled `standalone/worker.bundle.js` to the dedicated API Worker. Bind the `david-dashboard` D1 database as `DB`. The code initializes empty tables on first authenticated use.
2. Set the encrypted runtime secret `DASHBOARD_PASSWORD` to your chosen password directly in Cloudflare, not in GitHub or a chat. Use a distinct, randomly generated `RESEARCH_API_KEY` secret for the daily researcher. Never put real secrets in frontend code. The login issues revocable 30-day tokens and rate-limits failed logins. The custom hostname remembers your login; the temporary GitHub Pages URL keeps it only in memory.
3. In GitHub repo Settings > Pages, choose Deploy from a branch; branch `standalone-pages`, folder `/docs`. Update `public/config.js` and rebuild if the worker endpoint changes. Verify a fresh browser is locked, wrong passwords fail, a real login works, and changes save. Test the research API separately.
4. Only after verification, set custom domain `dashboard.davidsshapiro.com` in GitHub Pages and update its Wix CNAME to `davidshapiro13.github.io`. Remove only obsolete dashboard-specific validation records once no longer needed; don't touch the apex domain or www. Enable HTTPS.
5. Move the daily scheduled research integration only after confirming its authorized connection to the new Worker. Existing local browser data and old private Site research are not automatically copied; export before migration.

The standalone service allows only the specified Pages origin and custom hostname in CORS. All data endpoints require an owner session or scoped research API key; the research key cannot read or alter the owner planner. Research-only endpoints are `GET /api/requests?due=1`, `POST /api/requests` (complete only), `GET/POST /api/daily`, and `POST /mcp`. The regular owner session can create and hide requests, read daily research, and read/write planner data. The auth API never logs passwords. The temporary Pages site uses a public static shell, not an encrypted HTML document; owner-only data is fetched after sign-in.

The old Worker in `worker/index.js` is reused behind the independent auth guard; never deploy it alone publicly.

## Publishing frontend updates

The live custom domain uses this branch (`standalone-pages`), not `main` or the separate Sites preview. Run `npm run build:pages`, commit the source and rebuilt `docs/` files, and push to `standalone-pages`. The build copies `public/CNAME` and `public/.nojekyll` so hosting settings survive rebuilds. Learning topic preferences stay in the browser; tasks, goals, and completed activities keep the existing account sync.

## Daily defaults

Planner manages daily task templates (add, edit, pause/resume, remove). Templates are stored in the existing account tasks collection with `kind: daily-template` and are excluded from task lists and counts. Occurrences have deterministic per-template/per-date IDs. Opening the dashboard, or leaving it open through local midnight, adds the current day's occurrences; missed days are not backfilled. Deleting an occurrence preserves a hidden skip marker so it does not reappear that day. Moving one retains its original occurrence identity. Pausing/removing affects future generation and preserves existing tasks. Export includes templates and skip markers. No backend migration is needed.

Run `node --experimental-strip-types scripts/test-recurring.mjs` to verify rollover and deduplication. SMS reminders are not enabled; see Nightly reminders for push notifications.

## Nightly reminders

The Notifications page subscribes a device to Web Push. At 9 PM Eastern the Worker's scheduled handler sends one notification per device, only if today's tasks (including daily defaults) are unfinished. On iPhone this requires iOS 16.4 or later and the dashboard added to the Home Screen.

Setup, in this order:

1. Generate one VAPID key pair (`npx web-push generate-vapid-keys`). Keep the private key out of the repository and chats. Replacing the pair later invalidates existing subscriptions, so each device must re-enable reminders.
2. In the API Worker's settings, add `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` as secrets.
3. Deploy `standalone/worker.bundle.js`, keeping the existing `DB` binding and secrets. The push tables are created automatically.
4. Add the Cron Trigger `0,5,10 1,2 * * *` (UTC). The two hours cover daylight and standard time; the handler ignores the one that isn't 9 PM Eastern. The 9:05 and 9:10 runs retry only sends that failed.
5. Publish the frontend, open Notifications on each device, enable reminders and send a test.

Run `node scripts/test-push.mjs` to verify the reminder logic.
