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
- Weekly/monthly goals and progress
- Casting website shortcuts
- Daily rotating marketing and travel suggestions, with save and task actions
- A daily rotating curated fun fact, with a direct Wikipedia article link
- Local browser storage and JSON export

This is **not a secure production application**: there is no sign-in, cloud sync, or live discovery feed yet. Do not deploy publicly or store sensitive information in it. No production data, secrets or test submissions are included in source control.

## Next milestones

1. Implement a server-side authentication and persistent data layer, with owner-only authorization and a proper data model.
2. Connect an authenticated daily discovery feed, preserving the existing independent integration prototype until the new writer is verified.
3. Implement project-linked tasks, recurring tasks, more granular goals, robust date rollover, and the acting application tracker.
4. Add secure, authorized MCP discovery ingestion and retrieval, idempotency, integration tests and export/import.
5. Validate mobile and desktop behavior and access control before private deployment. Set up the requested custom subdomain only after hosting and DNS authorization.

The existing public portfolio is unaffected.
