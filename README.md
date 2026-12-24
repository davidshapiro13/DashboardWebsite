# Dashboard Website

First-phase React/TypeScript dashboard starter. The newspaper-inspired design preserves the sky-blue and ink palette and Overlock typography of the public portfolio, with editorial serif headlines, a calmer front page and separate Planner, Goals, Discoveries and Archive sections. The private preview is not the permanent production deployment.

## Local development

```sh
npm install
npm run dev
npm run build
```

## Current scope

- Today’s three-task focus, separate today/tomorrow planner, checkboxes, editing, ordering, moving and rollover, past editions, daily notes and recent wins
- Weekly/monthly goals and progress
- Casting website shortcuts
- Discovery inbox shell and state model (Wendell, with clearly labeled sample headlines and a link to the integration test)
- Local browser storage and JSON export

This is **not a secure production application**: there is no sign-in, cloud sync, or live Wendel integration yet. Do not deploy publicly or store sensitive information in it. No production data, secrets or test submissions are included in source control.

## Next milestones

1. Implement a server-side authentication and persistent data layer, with owner-only authorization and a proper data model.
2. Connect to the already verified Wendel prototype, preserving its database and its manual/scheduled integration. Do not delete or change the prototype until a new writer has been verified.
3. Implement project-linked tasks, recurring tasks, more granular goals, robust date rollover, and the acting application tracker.
4. Add secure, authorized MCP discovery ingestion and retrieval, idempotency, integration tests and export/import.
5. Validate mobile and desktop behavior and access control before private deployment. Set up the requested custom subdomain only after hosting and DNS authorization.

The existing public portfolio is unaffected.
