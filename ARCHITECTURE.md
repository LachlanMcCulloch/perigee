# Architecture
One portable Docker image serves Vite-built React assets and Fastify /api/v1. Tailwind and shadcn/ui supply customisable components. SQLite on a local persistent volume, Drizzle migrations, one writer process. No external queue. Background jobs persist leases and retry counts. See DATABASE.md, API.md and SYNC.md.

| Boundary | Owns | Must avoid |
|---|---|---|
| apps/web | React, IndexedDB via Dexie, service worker, interaction and accessible UI | server secrets or shared reader caches |
| apps/server | authentication, authorisation, storage, jobs, adapters and plugin delivery | trusting client owner IDs |
| packages/shared | versioned wire schemas and fixture builders | platform dependencies |
| packages/scheduling | pure FSRS transition and daily metrics | system clock and network |
| packages/dictionary | canonical forms, senses, provenance, provider contracts | mutating original text |
| packages/sync | event reduction and conflict rules | platform-specific persistence |
| plugins/perigee.koplugin | Lua hooks, durable outbox, explicit sync and optional import | changing KOReader data |

Bind local credentials and OIDC issuer/subject to a reader. Never auto-link by unverified email. Use maintained authentication libraries, secure sessions, CSRF checks, scoped device tokens and revocation. Require authorisation at every object read and write including covers and exports. Test two-reader isolation at API and database boundaries. Keep server-side BookOrbit keys per reader, restricted to the intended origin and library. Match by stable identifier before title and author. Require confirmation for ambiguity. Failure leaves vocabulary available.

Serve behind a trusted HTTPS endpoint. Keep deployments private by default. No inbound Kindle listener. Validate connectivity from the isolated device without changing isolation. Release multi-platform images to GHCR only after gates. Pin migration and scheduler versions, include source and notices. Plan rollback by restoring the matching pre-upgrade snapshot and image.
