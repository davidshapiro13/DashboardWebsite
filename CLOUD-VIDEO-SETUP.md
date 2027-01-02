# Daily video cloud rendering — setup and safeguards

This update is intentionally staged on `cloud-daily-video` before touching production. The browser saves the raw recording to IndexedDB, then resumes an 8 MiB multipart upload into the existing **private** `DAILY_VIDEO_ARCHIVE` R2 bucket. R2 confirmation precedes removal of the temporary device copy. The iPhone/iPad record control opens the native camera picker; FFmpeg obeys rotation metadata and fits the recording within 720×1280 instead of cropping it.

## No additional paid services

Use the standard Ubuntu GitHub-hosted runner in this existing **public** dashboard repository (free compute). Only a random UUID, generic success/failure, and workflow metadata appear in Actions. Real captions, media, social handles, owner credentials and publishing details never enter the repository, artifacts, or logs. The runner writes temporary files, cleans them up, and uses a render-only credential. There is no automatic public posting.

R2's account-wide free storage allowance is shared with all other buckets. Before enabling cloud uploading, check account-wide Standard R2 storage usage and subtract other existing usage from the free tier. Leave a safety margin. Set `DAILY_VIDEO_STORAGE_CAP_BYTES` to a suitable *lower* hard cap, e.g. **4000000000** if other buckets leave sufficient room. The code enforces a maximum of 6 GB and requires an explicit cap. It reserves each original's size and 45 MiB for its render, includes existing tracked archive files, and counts untracked objects in the daily-video bucket before admission. Old direct publishing also reserves space when the cap is set. This limits the dashboard bucket, not all account activity; changes elsewhere or shared account requests may still incur costs. Cloudflare billing limits/alerts should be reviewed separately.

## Deployment / credentials (one-time)

1. Verify the staging build and tests. Merge/publish `cloud-daily-video` into `standalone-pages` only after the Worker is ready. Deploy the new built `standalone/worker.bundle.js` to the existing independent Cloudflare Worker. Preserve its DB, R2 binding, OAuth, push, research and publishing secrets and triggers.
2. Add secret `DAILY_VIDEO_RENDER_SECRET` to both the Worker and the GitHub repository Actions secrets, using an identical random 64-character hex value. It grants only render-queue access. Never use the dashboard password or existing social API key.
3. Make a fine-grained GitHub token restricted to `DashboardWebsite`, permission Actions: read/write only; save it as Worker secret `DAILY_VIDEO_RENDER_GITHUB_TOKEN`. Install the dispatch workflow on the default `main` branch as well as the production branch. It checks out the production renderer script.
4. Set `DAILY_VIDEO_STORAGE_CAP_BYTES` as above. Do not enable paid Workers or larger runners. Keep the R2 bucket private. Check existing account storage before choosing the cap.
5. Test with a disposable 3–5 second vertical clip. Check native portrait preview, local recovery after close/reopen, actual stored original, caption rendering, archive preview, and storage cap rejection. Do not publish a test to social accounts. After one test, remove test backups explicitly. Verify real iPhone behavior before relying on the new flow.

The cloud queue is dispatched on demand, not polled by scheduled Actions, and each job has a 15 minute timeout. A queued/stalled job can be retried after 20 minutes. After upload confirmation, rendering continues independently of the app. If the R2 cap is reached, use the cloud archive's Download all to folder on desktop (or individual downloads on mobile), verify the downloaded files, and explicitly remove backups. Publishing history is retained. Old final-only files can be downloaded and removed in the legacy archive.

## Checks

`node scripts/test-cloud-video.mjs` exercises the D1 cap, multipart pause/resume, secret-isolated renderer calls, retry, pair removal and original/rendered data. The staging build runs this and existing daily-video tests. FFmpeg checks output format, dimensions, duration and full video decoding; detects unexpected freeze events compared to the source. The app still requires owner review and public posting consent. Local backup is best effort until cloud upload confirms (iOS can evict local browser storage).
