# Dashboard Website

First-phase React/TypeScript dashboard starter. The modern dashboard design uses the public portfolio’s sky-blue accents, a subdued white/blue-gray palette, responsive navigation, and separate Planner, Goals, Discoveries and Archive sections. The private preview is not the permanent production deployment.

## Local development

```sh
npm install
npm run dev
npm run build
```

## Current scope

- Today’s checklist, separate today/tomorrow planner, checkboxes, editing, ordering, moving and rollover, past days, daily notes and recent wins
- Weekly goal progress and monthly guiding priorities (no monthly checkboxes or completion counts), with editing in Planner
- Casting website shortcuts
- Daily researched marketing and travel suggestions, with curated fallbacks, save and task actions
- Daily researched fun fact, with a curated fallback and direct Wikipedia article link
- Completed activities in Discoveries, with completion dates, undo, browser persistence and JSON export
- Daily person with a real portrait, biography link and image credits; a date-seeded rotation through 20 curated profiles (repeats after 20 days)
- Local browser storage and JSON export

This is **not a secure production application**: there is no task or goal cloud sync yet. Do not deploy publicly or store sensitive information in it. No production data, secrets or test submissions are included in source control.

## Next milestones

1. Implement a server-side authentication and persistent data layer, with owner-only authorization and a proper data model.
2. Verify the owner-private daily discovery writer and unattended schedule before relying on the feed.
3. Implement project-linked tasks, recurring tasks, more granular goals, robust date rollover, and the acting application tracker.
4. Add secure, authorized MCP discovery ingestion and retrieval, idempotency, integration tests and export/import.
5. Validate mobile and desktop behavior and access control before private deployment. Set up the requested custom subdomain only after hosting and DNS authorization.

The existing public portfolio is unaffected.

## Daily research service

The private Site uses a Cloudflare Worker and D1. The worker exposes a same-origin /api/daily read and authorized JSON writer and a private Site MCP server (get_daily_discoveries and publish_daily_discoveries). The accepted edition date is America/New_York. The atomic write upserts by date; retries do not create duplicate entries. The frontend polls once a minute and uses curated fallbacks when the edition has not arrived. Scheduled service callers obtain the current access token through the owning Site’s get_site tool at run time and use it only in the OAI-Sites-Authorization header; never store or log it. No credentials are stored in the source. Do not change this site to public.

To build the deployable Worker: npm run build && node scripts/build-worker.mjs. The build embeds the existing Vite HTML, CSS and JavaScript in the Worker and packages the ordered D1 migration.

## Research requests

The Requests page persists a question and Eastern due date in D1, displays pending and completed results, and supports cancellation and archiving. The daily researcher reads due and overdue requests via get_research_requests or GET /api/requests?due=1 and saves a sourced result via complete_research_request or JSON POST /api/requests with action complete, id, result, sources. It does not execute external actions. Requests completed before are not overwritten. The owner-private Site access boundary remains in force.

## Daily people

`src/dailyPeople.json` contains concise biographies and Wikipedia/Wikimedia portrait metadata. The selection changes at local midnight and stays stable across reloads. Portraits load from Wikimedia; if unavailable, the card keeps the biography and shows initials. Each portrait links to its source and licensing credits. This feature runs independently of the daily research service and does not require a new scheduled job.

Learning now leads the Today page. The separate Learning topics page provides independent checkbox lists for facts and people, with Select all and Clear all. Preferences apply immediately, persist in browser storage, and are included in JSON export. Picks use the union of selected topics; selecting all fact topics allows the existing researched fact feed. Clearing a list pauses its card. Previous single-topic choices migrate automatically. Smaller collections repeat sooner. Existing monthly goal completion flags are ignored for display, preserving stored goals.
