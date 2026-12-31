# Implementation queue

Each row is a parent issue. Split by module before dispatch. Record each child’s owner, dependency, test and result in PROGRESS.md.

### 1. Foundation
Ready to begin with [slice 1A](HANDOVER.md).

Freeze shared schemas, then implement Fastify, Drizzle migrations, local login, OIDC and PWA shell.

Acceptance — Bootstrap once, deny cross-reader access, run one container from clean storage, test local and OIDC login.

### 2. Discovery
Depends on 1 contracts.

Build WordNet adapter, meaning library, manual and bulk capture and snapshot import.

Acceptance — Restore source backup, import twice without duplication, retain context and historical fields, test split and merge.

### 3. Learning
Depends on 1 contracts and 2 fixtures. Design and review motion are approved.

Share FSRS replay across clients and build daily sessions, dashboard and undo.

Acceptance — Compare browser and Node replay, test DST, repeated attempts, backlog mix and undo after reload.

### 4. Capture
Depends on 1 device contract, 2 ingestion.

Package Lua plugin with independent queue and optional onboarding import.

Acceptance — Capture with Vocabulary Builder off, reconnect twice without duplication, revoke device, validate on hardware.

### 5. Offline
Depends on 1 contracts, 3 replay, 4 events.

Implement Dexie outbox, full personal cache, service worker and reconciliation.

Acceptance — Pass two-device concurrent edits, lost acknowledgements, tombstones, clock skew, logout and iPhone offline restart.

### 6. Orbit
Depends on 1 identity, 2 books.

Implement optional BookOrbit adapter and book statistics.

Acceptance — Verify restricted library, ambiguous matches, cover fallback, deep links where supported and disconnected operation.

### 7. Insights
Depends on 3 events, 5 reconciliation.

Implement tags, saved filters, analytics and free practice.

Acceptance — Show correct heatmap and streak across timezones without free practice changing FSRS or goal.

### 8. Operations
Depends on 1 storage, 4 plugin, 5 events.

Build backups, restores, JSON and CSV portability, notifications and upgrades.

Acceptance — Restore into clean instance and compare schedules, test quiet hours, failed backup, plugin compatibility and unsynced upgrades.

### 9. Beta
Depends on 1–8.

Audit isolation, accessibility, licences and operational readiness.

Acceptance — Pass iPhone and desktop journeys, two-reader privacy tests, recovery drill, dependency review and visual signoff.

### 10. Launch
Depends on 9.

Document onboarding and upgrades, build release images and plugin.

Acceptance — Verify fresh deployment on amd64 and arm64, check release notes and rollback, obtain release approval.
