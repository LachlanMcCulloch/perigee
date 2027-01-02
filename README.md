# Perigee
*Words worth returning to.*

Perigee is a self-hosted vocabulary companion for people who read with KOReader. Capture a word in a book, revisit it on your phone, and keep each meaning on its own review schedule. BookOrbit enrichment is optional. This is an independent community project.

**Pre-alpha implementation.** The single-server app includes a React PWA, local WordNet 3.1 lookups, SQLite storage, FSRS replay and a KOReader plugin. The [execution tracker](PROGRESS.md) lists tested paths and remaining device checks. [Design](DESIGN.md), [motion](MOTION.md) and the [prototype](docs/prototype.html) remain the approved references.

## Synthetic development and verification

Use Node 24, npm and Python 3 with SQLite. Run `npm ci`, `npm test` and `npm run build`. With Chromium installed, run `npm run test:browser` to exercise a temporary loopback app using synthetic accounts. Set CHROMIUM to override /usr/bin/chromium. The test checks an offline restart, agreement with Node scheduling and touch review after undo. It uses an in-memory database.

For the built server use `npm start -w apps/server` with a private BOOTSTRAP_TOKEN and a new DATABASE_PATH. The default bind is 127.0.0.1 on port 3000. Put a trusted HTTPS proxy in front and preserve Host. Production cookies require HTTPS. Use First-time setup to create the administrator and remove the bootstrap secret afterwards. Keep readers’ files private. Operators with database or backup access can read them.

- [Container checks](docker/README.md) cover the loopback Compose configuration and disposable restart drill.
- [Identity](apps/server/identity.md) covers local sessions, reader provisioning and explicit OIDC links. The OIDC environment variables are OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET and OIDC_REDIRECT_URI.
- [KOReader](plugins/perigee.koplugin/README.md) requires PUBLIC_ORIGIN for personalised downloads. Use only a synthetic library until device testing and pilot approval.
- For optional BookOrbit, add a trusted server in Settings or supply a preset. Under Settings → BookOrbit, paste a read-only key, choose Find libraries, select a library by name and choose Connect library. Use Change library or key to switch with the saved key or replace it. Omit the origin for standalone operation.
- [Backups and reminders](apps/server/backup.md) are opt-in. [WordNet terms](packages/dictionary/WORDNET-LICENSE.txt) apply to the bundled English database.

## Start contributing
Read [AGENTS](AGENTS.md), [orchestration](ORCHESTRATOR.md), [current state](PROGRESS.md), [roadmap](ROADMAP.md) and [queue](TASKS.md). See [research](docs/RESEARCH.md) for evidence and remaining device checks. [Issues](https://github.com/LachlanMcCulloch/perigee/issues) track release gates.

Licensed under [AGPLv3](LICENSE). Third-party data, libraries and fonts retain their own terms.

### Local development on macOS

With Node 24 installed, run `npm run dev` from the repository root.
Open http://localhost:5173/sign-in in Chrome. Wait for the API to start before signing in.
The launcher installs dependencies on first run and after lockfile changes.
It uses the same local UAT database as `bash run-local.sh`. Stop one mode with
Control-C before starting the other. On a fresh database, use the setup token printed in Terminal.

Vite serves the web app and proxies API calls to Fastify on loopback port 4318.
CSS and compatible React component edits update in place. Other edits can reload
the page. Node watches imported server files and restarts the API on changes.
After pulling new commits, restart the command. Use `bash run-local.sh` on port
4317 to test the built offline app and service worker.

To check Fast Refresh, start dev mode in a clean disposable checkout with a
fresh local database. Run `node tests/web/hot-reload.mjs` from another terminal.
The test temporarily edits views.tsx and restores it. Set CHROMIUM to your browser executable.

## BookOrbit connections

No environment variables are required. In Settings → BookOrbit, an administrator can add a server address, such as `https://books.example.com`. With existing servers, choose Manage servers. Addresses are shared across the installation. Approve only trusted BookOrbit servers. Each reader uses a private read-only key, chooses Find libraries and connects a library by name.

Use Add another library to keep the current library and add another from the same or a different server. Choose Connected library to switch the shelf, covers and matches. Change library or key replaces the selected connection. Switching its library clears only that connection’s confirmed matches. Disconnect library leaves vocabulary intact.

For optional presets, use `BOOKORBIT_ORIGINS=https://books.example.com,https://other.example.com`. The original `BOOKORBIT_ORIGIN` also works. Both are combined with in-app servers and duplicates are hidden. Environment presets are managed at startup. Removing a preset makes its connections unavailable until the address is approved again or the reader disconnects.

For an HTTP-only trusted server, explicitly accept unencrypted HTTP in the app, or use `BOOKORBIT_ALLOW_HTTP=1 BOOKORBIT_ORIGIN=http://bookorbit:3000 npm run dev` with a hostname and port reachable from Perigee. The key and book data cross the network unencrypted. Use a trusted home network and dedicated read-only key. Redirects are rejected. This does not change KOReader pairing.

Before upgrading, stop the writer and back up SQLite. Migration 0013 retains existing keys and confirmed matches. Older connections show a numbered label until reselected by name. To roll back, restore the matching pre-upgrade backup with the previous server version.
