# Execution state
Pre-alpha. Issues 1–10 are implementation gates. None is complete.

| Slice | Owner | State | Evidence or next action |
|---|---|---|---|
| Planning | Coordinator | Prepared | PRD, architecture, contracts, decision record and milestone issues |
| Feasibility | Coordinator | Partial | docs/RESEARCH.md records synthetic probes and outstanding hardware checks |
| Design 1 | Product owner | Approved — Equinox light and Eclipse dark | docs/directions.html |
| Design 2 | Product owner | Approved for implementation | [Prototype](docs/prototype.html) at cff27e6 and [motion](MOTION.md). Chrome emulation only |
| 1A | Coordinator | Passed | API and SQLite revision 1. npm ci, npm test (3 plus Python), npm run build (shared strict only). Owner checks follow in 1B |
| 1B, 2A, 3A | Scoped workers | Passed focused tests | See ORCHESTRATOR.md |
| Design 3 | Product owner | Before release | Final responsive polish |

## First dispatch
See [HANDOVER.md](HANDOVER.md) for assignments and the launch prompt. Resume from the latest checkpoint below. The third visual checkpoint concerns release polish.

## Continuation prompt
Read AGENTS.md, ORCHESTRATOR.md and PROGRESS.md. Implement Perigee from the first unblocked slice. Use up to three inexpensive scoped subagents where available, with isolated paths, deterministic checks and durable checkpoints. Continue independent work while waiting for visual approvals. Respect deployment and release boundaries. Report verified results, open risks and the next resume point.

- 2A (dictionary, after 1A) f7b522f passed focused node tests and strict workspace build. Synthetic senses only. Integrate at capture, licensed corpus still needed.
- 3A (scheduler, after 1A) 696fe1c passed four focused Node tests and strict scheduler build. Integrate dailyQueue and replay in server, browser parity pending.
- 1B (identity, after 1A) 310445a passed server strict build and three Node tests covering setup, login, device scope, owner isolation and transactional migration failure. OIDC and throttling separate.
- 2 ingestion + 3 replay (coordinator, after 1B/2A/3A) node --test tests/{server/identity,journey/restart}.test.mjs passed 4/4 using journal migrations. Lost ack, changed payload, cross-owner denial, restart and undo verified. Pagination and editing pending.
- 2B (coordinator after 1B and 2A) npm test passed 16 plus Python. Multipart import retains byte-identical snapshot and historical fields, rejects invalid input and deduplicates retries. Import executes synchronously within a 16 MiB limit. Missing capture times use Unix epoch. Hardware snapshot export unverified.
- 4A (plugin after 1A) 7cbd3f1 simulated queue test via Fengari. Additional transport compatibility, batching and hardware checks pending.
- Foundation OIDC (identity after 1B) 39291ae passed server build and synthetic provider tests for binding, signature, state and replay. No real provider used.
- 5 storage (coordinator after 3A and capture events) strict sync build and node --test tests/sync/cache.test.mjs passed. Dexie transaction, restart, pending overlay, logout guard. UI and service worker integration next.
- Foundation auth throttling (coordinator) node --test tests/server/throttle.test.mjs passed. Setup, sessions and exchange return 429 and Retry-After after 15 requests per minute per IP per route.
- 1C (web after 1A) c23cc55 passed strict web build and Vite. Browser journey and offline wiring follow.
- 2 grouping (scheduler worker after ingestion) 8f7feb8 and migration 0004 passed focused HTTP test, undo, atomicity and owner isolation. Moves apply to whole meanings. Identical definition collisions return 409.
- 4A follow-up a4f6308 passed Fengari hook, schema and recovery tests. Bearer header, batching and corrupt queue handling corrected. Device pairing UI and physical KOReader checks pending.
- 5 browser integration (coordinator) production Vite build passed. Headless Chromium with loopback HTTP test cookies performed setup, manual capture, keyboard reveal and rating offline, offline reload with one pending change, reconnect and one server review. Shell-only service worker. Manual capture still requires network. No iPhone run.
- Foundation container (coordinator) clean non-root image, shell and setup 201 then 409 after restart via sh tests/container.sh. Compose config passed. Registry inaccessible inside BuildKit, so verification used a temporary build variant mounting the npm cache with offline ci and prune. Standard online build and arm64 unverified.
- 4B archive (coordinator after 4A and 1B) tests/server/archive.test.mjs passed. Owner checks, configured HTTPS origin, one-use grant and Settings download/revoke controls. Device verification outstanding.
- 7 activity (coordinator, after events and cache) node --test tests/scheduling/activity.test.mjs passed. Reader-local annual activity, current/longest streak, weekly and monthly counts include practice and exclude undone reviews.
- 5 pull (coordinator after events) node --test tests/journey/restart.test.mjs passed. Opaque reader-bound cursors survive restart and expire after 30 days. Ordered capture/review/undo only. Web still refreshes whole projection.
- 3 and 5 parity (coordinator) npm run test:browser passed against production build. Chromium offline restart and reconnect, exact due instant vs Node replay, mobile dark width check. No physical mobile or visual signoff.
- 4B plugin 9ec5f9d passed Fengari exchange, credentials, TLS options and pending-owner checks. Physical trust store, hostname verification, reconnect and menu behaviour remain hardware gates.
- 8 backup (identity) d733c95 passed both tests/operations cases. SQLite online WAL backup, independent restore with schedule equality, refused overwrite and invalid DB. Automated rotation pending.
- 8 portability (scheduler, integrated by coordinator) tests/portability/restore.test.mjs passed. Preview, empty library restore and schedule replay, formula-safe CSV. Excludes raw snapshot files, credentials, device links and regroup undo metadata.
- 2 production dictionary (coordinator) pinned wordnet-db 3.1.14, preserved embedded WordNet 3.1 terms, real offset lookups and journey tests passed. Morphology is heuristic. Browser test passed with local corpus.
- 8 transfer (web) 38bee14 strict web build passed. Integrated personal exports, restore preview and KOReader snapshot upload in Settings.
- 2/5/7 editing (coordinator + editor 38ffff2) tests/server/edits, tests/sync and tests/portability passed. Whole-meaning definition, tag and status edits are durable, revision conflicts retain both versions, original occurrences preserved. Trash expiry and saved filters pending.
- 6A adapter (orbit worker) b272eaa passed 5 synthetic tests and strict server build. Verified against public BookOrbit source 432432a74c. No live library queried.
- 6B routes (coordinator) strict server build and 6 Orbit tests passed including credential isolation, ambiguity approval, scoped cover access and offline statistics. Origin pinned by BOOKORBIT_ORIGIN. Keys persist in private database and backups.
- 5 retention (coordinator) tests/server/edits passed at day 29 and day 31 with late edit and capture retry. Source snapshots and independent backups retain originals per DATABASE.md.
- 6C Settings (web) 3eed635 passed web build. Integrated opt-in configuration, local book statistics, ambiguity choices, deep links and cover fallback.
- 3 reload (coordinator) npm run test:browser passed with Activity undo after reload, mobile tap reveal/rating, unique goal 1, storage account-change reset and foreground refresh.
- 8 alerts (worker 1a8bfa1 + UI bb40fbd) and maintenance (coordinator) 7 alert/operation tests passed with synthetic data. Daily backup rotation, manual admin snapshots, quiet windows, dedupe, retries, ntfy, SMTP and push adapters. No real delivery tested.
- 2 bulk capture and notification settings integration (coordinator) npm run test:browser passed production build and review journey. Paste accepts up to 100 lines, with optional tab-separated definitions.
- 7 collections (coordinator) focused edits test and npm run test:browser passed. Dynamic state, text, book, source and tag filters saved per reader. Filtered scheduled sessions honour introduction caps. Free practice does not count toward the goal.
- 5 clock and retry (coordinator) journey test passed with future time adjustment and idempotent redelivery. Transient online errors use bounded exponential retry with jitter.
- 9 dependency and web checks (coordinator) removed @fastify/static after moderate glob advisories, registered explicit build assets. npm audit and npm audit --omit=dev both reported zero. Strict server build and Chromium journey passed. Added desktop inert card, mobile settings, long word, paste, empty search and logout assertions.
