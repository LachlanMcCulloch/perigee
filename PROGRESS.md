# Execution state
Pre-alpha implementation based on f7a2e88. The evidence below is local and synthetic. No remote issues have been closed. No live migration, pilot, deployment or publication has taken place.

| Slice | Owner | State | Evidence or next action |
|---|---|---|---|
| Planning | Coordinator | Prepared | PRD, architecture, contracts, decision record and milestone issues |
| Feasibility | Coordinator | Partial | docs/RESEARCH.md records synthetic probes and outstanding hardware checks |
| Design 1 | Product owner | Approved — Equinox light and Eclipse dark | docs/directions.html |
| Design 2 | Product owner | Approved for implementation | [Prototype](docs/prototype.html) at cff27e6 and [motion](MOTION.md). Chrome emulation only |
| 1A | Coordinator | Passed | API and SQLite revision 1. npm ci, npm test (3 plus Python), npm run build (shared strict only). Owner checks follow in 1B |
| 1B, 2A, 3A | Scoped workers | Passed focused tests | See ORCHESTRATOR.md |
| Design 3 | Product owner | Before release | Final responsive polish |

## Resume point

Read [device checks](docs/DEVICE-CHECKS.md) before the private pilot. The handover assigns pilot approval to the owner. Do not use real libraries for validation. Main implementation files are in apps/server, apps/web, packages and plugins/perigee.koplugin.

| Gate | Local evidence | Outstanding |
|---|---|---|
| 1 Foundation | Bootstrap, local sessions, synthetic OIDC, scoped storage, clean container restart | Target proxy and provider compatibility |
| 2 Discovery | WordNet, capture, snapshot recovery, idempotence and whole-meaning regrouping | Device snapshot export, additional morphology and occurrence-level controls |
| 3 Learning | Node/browser due agreement, DST, review mix, repeat and undo after reload | Physical motion and assistive technology |
| 4 Capture | Lua simulation, signed-in archive delivery, enrolment and revocation | Approved Kindle pilot, reconnect and TLS trust |
| 5 Offline | IndexedDB overlay, conflicts, clock warning, retention and offline Chromium restart | Physical iPhone restart, low storage, interrupted updates. Browser refresh currently fetches the full reader projection. New manual captures require connectivity |
| 6 Orbit | Synthetic catalog, ambiguity, disconnect, credential and cover isolation | Real server compatibility if requested |
| 7 Insights | Activity, DST, practice isolation, tags and dynamic filters | Wider device checks |
| 8 Operations | Restore drills, retention, simulated delivery and quiet hours | Actual channel compatibility and user-controlled upgrades |
| 9 Beta | Browser and dependency checks | Device accessibility, final visual approval, licence and readiness review |
| 10 Launch | Local build only | Multi-architecture verification, release and deployment approval |

## Continuation prompt

Read AGENTS.md, ORCHESTRATOR.md, PROGRESS.md and HANDOVER.md. Resume from the verified Git head. Review outstanding gates without repeating completed assignments. Use only synthetic data and preserve the pilot, migration, release and deployment boundaries.

## Implementation log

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

## Integrated verification

- Clean npm ci --offline used the populated dependency cache. npm test passed 39 Node tests, the Python snapshot probe and the Lua queue, pairing and hook simulation. No physical hardware or production services were used.
- npm run build ran all six workspace scripts. node tests/web/journey.mjs passed offline reload, Node/browser schedule parity, reconnect, post-reload undo, touch, desktop controls, paste, search, mobile settings, long text and logout. docker compose config -q and git diff --check passed. Both npm audit and npm audit --omit=dev reported zero known vulnerabilities at verification.
- A concurrent Docker rebuild exhausted temporary disk and interrupted Vite. Removed matching ephemeral build cache and reran the workspace build and browser checks successfully. The final container check uses the same lockfile with a temporary local npm cache mount and offline install/prune because direct registry access in the builder failed.
- Final container build moved permission setup into the build stage to reduce duplicate filesystem layers. Image 47d320150e05 passed sh tests/container.sh perigee:checked with non-root execution, shell serving and setup 201 followed by 409 after restart.
- UAT A02 proxy setup fix. Four focused origin and identity tests passed with rewritten Host, secure session cookie and foreign-origin rejection. Configured the private preview with WEB_ORIGIN.
- UAT A02 setup validation. Added field-specific errors, password guidance and focus, and token whitespace trimming. Five focused server tests and the Chromium journey passed, including rejection at 11 characters and acceptance at 12. Verified the preview serves the hint and returns the password-specific error.
- UAT sign-in feedback. Replaced generic sign-in prompts for rejected credentials with a combined username/password error. Added field validation, password visibility, Caps Lock and separate session, origin, rate limit and availability guidance. npm run build and npm test passed (41 Node tests plus Python and Lua). node tests/web/journey.mjs passed with synthetic login, 320px layout, error cases and successful retry. Verified updated assets on the private preview. Actual user login remains unverified.
- UAT stale sign-in page. Online navigations now prefer the server and fall back to the offline shell. Replaced generic 401 text. Web build passed. After fixing stale fixture restoration, node tests/web/journey.mjs passed including stale cache recovery and offline restart. Verified preview index.html and worker.
- UAT direct sign-in. Added /sign-in with no-store outside legacy offline routes. Chromium passed stale-shell navigation, rejected credentials and successful synthetic sign-in. Verified preview route locally.
- Mac local UAT launcher. Exact localhost origin with Secure cookies. npm ci and web build passed in a clean archive. Chromium setup and reload passed on Linux with temporary data, three origin tests passed. macOS untested.
- UAT password feedback. Removed persistent hint from sign-in and setup. npm run test:browser passed including initial render, typing, invalid submission and correction.
- Local dev mode. npm run build and npm test passed (42 Node, Python and Lua checks). Chromium Fast Refresh preserved input. Confirmed Node watch restart and synthetic setup via the development proxy on Linux.
- UAT authentication feedback. Inline red validation on blur, native submission blocking, disabled invalid setup and token-specific feedback. npm run test:browser passed including zero invalid submit events and POSTs, token retry and sign-in. 1Password extension behaviour unverified.
- UAT password manager navigation. Sign-in uses /sign-in and replaces the document after cookie verification. Chromium confirmed one login POST and same-document Library, Today and Activity navigation. Server build, npm test (42 Node plus Python and Lua), focused identity tests and npm run test:browser passed. 1Password itself remains unverified.
- Mobile review sync feedback moved into header. Web build and Chromium journey passed, including failed sync, detail popover, successful retry, stable rating coordinates and single-line Retry in both layouts at 320, 390 and 458 px.
- UAT sync flicker. Keep Retry mounted through failed pushes and delay Saving by 350 ms. npm run test:browser passed including a delayed failure and recovery.
- UAT manual Retry feedback. Announce progress and outcome without shifting content, share active pushes and disable repeat taps. npm run test:browser passed including failure and recovery.
- UAT setup key wording and local reader creation. Run python3 add-reader.py --dev with npm run dev, or omit --dev with run-local.sh. Chromium journey and temporary server reader creation and sign-in passed.
- UAT orbital sync status. Header orbit with offline, reconnect, error and recovery states, reduced motion and Try now in the popover. npm run test:browser passed offline restart, reconnect, manual failure and recovery, and narrow mobile checks.
- UAT account administration and compact Settings. Added administrator-only lifecycle actions, self-protection, disabled account migration 0012 and recovery notes. Server build, 43 tests, snapshot and Lua checks passed. Chromium passed 320px menu fit, creation, blocked login, re-enable and reader isolation. No production deployment or live data migration.
- UAT BookOrbit local HTTP opt-in limited to .home.arpa with visible key exposure warning. Seven synthetic integration tests and workspace build passed. No home server or device accessed.
- UAT BookOrbit setup. Reusable key-first wizard lists permitted library names, supports switching with saved credentials and preserves matches for same-library changes. Server and web builds, eight Orbit tests and Chromium journey passed with synthetic responses.
- UAT multiple BookOrbit connections. Admin-managed servers and optional environment presets, reader-scoped library switching and isolated matches. Migration 0013 verified with a synthetic legacy database. Server/web builds, npm test, 10 focused Orbit checks and mobile Chromium passed. No live data accessed.
- UAT BookOrbit connection test and title-only matching. Reset active library filters on capture. Server/web builds, ten Orbit tests and Chromium save, cover, denied access and recovery checks passed with synthetic data.
- UAT BookOrbit covers on Today, book-specific free practice, optional hints, answer attribution, thumbnails and summary. All 47 Node tests, snapshot and plugin checks, web build and Chromium journey passed with synthetic data, including mobile ratings and unchanged scheduling.
- UAT circular initials for bookless words and separate accessible BookOrbit icon. Web build and Chromium journey passed with initial and link checks at mobile and desktop sizes.
- Kindle pilot backend. Added `npm run dev:lan` with an explicit bind address, validated HTTPS origin, built web app and separate SQLite data and backups. Workspace build, 47 Node tests, Python snapshot probe, Lua simulation and Chromium journey passed. A Linux launcher smoke test verified database isolation, origin rejection, HTTPS-origin setup with Secure cookies and a pairing archive containing the configured origin. Next owner checkpoint is validating the private reverse proxy and certificate chain, then running the physical KOReader checklist. No Darwin or Kindle changes have been made.
- Prepared a tag-triggered GitHub Actions release for Linux amd64. It gates publication on the workspace tests, build and a smoke test of the image, then pushes version and latest tags to GHCR and creates a GitHub pre-release. First publication, public registry access and the on-device checklist are separate verification steps.
- Kindle pilot TLS candidate. Device curl verified the production certificate with the system CA bundle, while KOReader's Perigee request reported a certificate verification failure. The plugin now loads that CA bundle explicitly, verifies the certificate's subject alternative name before sending data, rejects redirects, and reports safe pairing errors. The Lua simulation verifies chain configuration, wildcard and hostname checks, and failed handshakes. Physical verification is pending.
- Physical Kindle pilot. The tester reported successful KOReader pairing after installing the TLS fix from ac01643 and using a fresh grant. The tester subsequently reported that the online capture worked. BookOrbit matching, phone review and offline reconnect have not been confirmed individually.
- KOReader pilot follow-up. Explicit Vocabulary Builder adds and the Perigee dictionary button are the default capture actions. Captures retain available surrounding text, and the auto-sync setting drains the durable queue on capture, reconnect and resume. Added explicit on-device Vocabulary Builder snapshot import through the existing authenticated endpoint. Lua and synthetic device-upload checks passed. The new controls and snapshot generation still need physical verification.
- Main pages and Settings panels now have stable browser paths. Verified online and offline Settings refresh, the browser history, sign-in return, and account access after reconnect in Chromium. Replaced the placeholder account initial with a profile icon.
- BookOrbit accepts any administrator-approved HTTP origin after explicit consent and keeps HTTPS as the default. Origin pinning and redirect rejection passed the route tests. Darwin's separate Docker alias correction is in infrastructure PR 49; its rollout and live library discovery are pending.
- BookOrbit matching follow-up. Exact title and identifier matches still take priority. Punctuation, subtitles, author-prefixed titles, series labels and sufficiently similar shortened titles can now surface candidates from the selected library for confirmation. Synthetic BookOrbit tests and the workspace build passed. Live catalog verification and release are pending.
- Physical Darwin v0.1.2 pilot. The tester confirmed the deployed BookOrbit suggestion and refresh flow, plus explicit Kindle capture and automatic online sync with available context. Standalone on-device history import, offline restart/reconnect and phone review still need explicit results.
