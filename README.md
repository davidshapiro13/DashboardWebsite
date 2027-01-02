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


## Reels dashboard

The Reels tab uses the existing AutomatedContentUpload repository as the single
source of truth. It displays the actual manifest and publisher state; it does
not run a second publishing service. The owner can upload videos, select
platforms, schedule, edit/replace or hold future posts, and inspect per-platform
results. The browser's current time zone is shown; dates are converted to UTC
before saving. The original AutoReel/Streamlit uploader still works.

### One-time setup for uploads

The live GitHub Pages frontend will display read-only publishing history until
the independent Worker is updated. In Cloudflare **Workers & Pages →
david-dashboard-api**:

1. Deploy the new `standalone/worker.bundle.js` as the Worker script. Preserve
   the current D1 binding, auth/research secrets, OAuth, and notification cron.
2. Add an R2 bucket binding named `REELS_MEDIA`, selecting the **existing**
   bucket used by the AutoReel uploader. Do not create a new bucket or expose
   any additional bucket publicly.
3. Set the Worker variable `REELS_PUBLIC_BASE_URL` to the existing R2 video URL
   base (currently `https://pub-17bd3244bebf4b55af2bbe9d5659f7bc.r2.dev`).
4. Create a fine-grained GitHub personal access token restricted to
   `davidshapiro13/AutomatedContentUpload`, with **Contents: Read and write**
   (and the default metadata permission). No Actions or Workflows permission
   is needed. Store it directly in Cloudflare as the encrypted secret
   `REELS_GITHUB_TOKEN`. Never put it in GitHub, client code or chat.
5. Verify anonymous and research-only requests to `/api/reels` are denied, then
   sign in to the dashboard. Open Reels and confirm upload is enabled; schedule
   a real reel only when you intend it to publish.

Uploads are sent as 8 MiB authenticated chunks via the Worker to the existing
R2 multipart upload API; the original video may be up to 1 GiB. This avoids
the per-request Cloudflare upload cap. Configure an R2 lifecycle rule to abort
incomplete multipart uploads if one is abandoned. No extra CORS setup is needed
for R2 itself because the browser never sends requests straight to the bucket.
The existing automation handles publication and Instagram size compression.

Manifest writes use the GitHub blob SHA to detect concurrent updates and retry,
and an upload ID to make a repeated schedule request safe. Editing/holding a
ready reel is restricted to schedules more than five minutes away to reduce
races with the publisher. No secret is returned to the frontend. The queue
remains subject to GitHub Actions' schedule delays.

Run `node scripts/test-reels.mjs` for the owner-only access, multipart upload,
CSV, optimistic concurrency, idempotency, edit/hold, and status tests. The tests
use in-memory SQLite and mocked GitHub/R2, never actual uploads.

### Dated reminders

The Reminders tab (existing `#notifications` link) supports dated, account-synced reminders. They are stored in the authenticated task collection with `reminder: true` and appear on their due date in Today and Planner. They are inserted first in the collection so upcoming reminders appear near the front of the existing nightly notification summary. On enabled devices, incomplete reminders are included in the 9 PM Eastern push on their date; completing or removing a reminder prevents that push. No new Worker deployment is required.

## Do Soon

The Today and Planner pages share an unscheduled backlog. Drag a backlog task into today's task list on desktop, or use its + Today button on touch devices and with a keyboard. Ordinary unfinished tasks may be sent back using their task menu. The existing private task collection stores undated items with a backlog marker and sentinel date, so they are excluded from daily counts, overdue tasks, archive, recurring generation, and nightly push reminders until scheduled. No Worker migration is needed.

Run `node --experimental-strip-types scripts/test-backlog.mjs` to test scheduling and deferral.

## Private daily video composer

The authenticated Daily video tab is separate from Reels. It records locally,
burns the optional headline into a portrait 720×1280 MP4 in the browser, and
publishes only after preview and explicit consent. Limit: 90 seconds, 45 MiB.
MP4 MediaRecorder and canvas capture support vary by browser; test the actual
phone and laptop before relying on this workflow. Uploading a clip is also supported.

No daily video media, account handles, captions, tokens or publishing history
are written to either GitHub repository. The Worker uses dedicated Zernio
credentials and stores private status in D1. Zernio temporarily hosts media
for delivery; the finished posts are public and may be recommended to acquaintances.
Bind a dedicated, non-public Standard R2 bucket as `DAILY_VIDEO_ARCHIVE` (never use the public Reels bucket). Finished MP4s are saved and verified before publishing; archive failure blocks posting. Only owner sessions can download the saved clips. Desktop browsers with directory-picker support can download all clips into a local folder. Drafts and unsubmitted raw footage remain on the device.

Setup: use a dedicated Zernio account with only the new Instagram and TikTok
accounts. Never use the existing Reels credentials. Set the encrypted Worker
secret `DAILY_VIDEO_ZERNIO_KEY`. In the authenticated Daily video tab, review
the two discovered handles and explicitly confirm them; their exact IDs and
profile are pinned in private D1 storage. The app does not automatically
switch if a connection changes. An optional `DAILY_VIDEO_DESTINATIONS` JSON
secret can pin the same IDs directly (profileId, instagram, tiktok).

Deploy the rebuilt `standalone/worker.bundle.js`, preserving existing settings,
bindings and secrets. The tab refuses publication unless both pinned IDs and
profile match the active account list and the user confirms the preview and
displayed destinations. YouTube is a separate direct Google API integration, with its own Worker secrets
`DAILY_VIDEO_YOUTUBE_CLIENT_ID`, `DAILY_VIDEO_YOUTUBE_CLIENT_SECRET` and
`DAILY_VIDEO_YOUTUBE_REFRESH_TOKEN` (upload and readonly scopes). The owner
confirms the channel shown by Google's authenticated channels API; its exact
channel ID is pinned in private D1, checked before each upload, and never
falls back to the existing uploader. The owner selects the audience designation.
Instagram and TikTok upload via Zernio v2 directly. YouTube uses a resumable
upload and tracks processing/public status independently.
Uncertain submissions are not automatically retried; inspect private history
and Zernio before a new attempt.

Run `node scripts/test-daily-video.mjs` for mocked API/auth/routing/duplicate tests.
