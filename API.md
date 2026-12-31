# Proposed /api/v1 contract
Freeze executable request and response schemas in packages/shared before parallel implementation. JSON over HTTPS except uploads and downloads. Derive owner from authenticated session or device. Reject unknown write fields. Paginate with opaque cursors. Use stable machine codes, a safe message and requestId. Never include raw context in errors.

| Method and path | Contract |
|---|---|
| POST /setup, /sessions, /logout | one-time bootstrap, local login, session revocation. GET /oidc/start and /oidc/callback for validated redirects |
| POST /devices, DELETE /devices/{id} | issue single-use enrolment grant or revoke. POST /devices/exchange returns a scoped credential once |
| GET /plugin | compatible archive with server address and optional expiring enrolment grant, no reusable account password |
| POST /captures | batch of events with stable IDs, source, word, capturedAt and optional context, definition and book. Return per-item acknowledgement |
| POST /imports/koreader | bounded multipart snapshot. Return 202 and jobId. GET /imports/{id} for counts and errors |
| GET /entries, /entries/{id}, /reviews/due | filters, search, projections and cursor |
| POST /sync/push, GET /sync/pull?after= | versioned mutations and ordered changes. See SYNC.md |
| GET /exports/{format}, POST /imports/personal | JSON or CSV download, validated JSON restore with preview |
| GET /books/{id}/cover, /analytics | owner-scoped media and aggregates |
| PUT /preferences, /integrations/bookorbit | versioned settings and write-only secrets |
| POST /admin/backups, /admin/restores | separate role check, explicit restore confirmation and auditable job |

Example review event
```json
{"v":1,"id":"evt-42","type":"review","entityId":"sense-9","occurredAt":"2026-01-01T10:00:00Z","baseRevision":3,"payload":{"rating":"good","mode":"scheduled","schedulerVersion":"5.2.3"}}
```
Return 400 for validation errors, 401 for expired credentials, 403 for missing scope, 404 for inaccessible reader objects, 409 for conflicting revisions, 413 for oversized uploads and 429 with Retry-After for throttling. Explicitly restrict device scopes to capture, own import and sync status in v1.

### Implemented extensions
POST /entries/regroup accepts an operation id, moves containing meaningId and fromEntryId, and a target with entryId or lemma. Send { "undoId": "operation-id" } to reverse a move. The server rejects identical definition collisions and overlapping stale moves. Histories stay attached to meaning IDs.

GET /imports/{id}/snapshot returns the original SQLite bytes to the owning session. GET /entries currently returns the full reader projection and event history. X-Perigee-Reader optionally guards writes against a changed browser session. It never grants access.

GET /devices lists active devices for the current session. GET /plugin returns an unpaired archive. POST /plugin with a fresh grant in the JSON body returns a personalised archive when PUBLIC_ORIGIN is configured. No grant is placed in a URL. Exchange returns HTTP 201. Keep the archive private until the grant expires or is consumed.
