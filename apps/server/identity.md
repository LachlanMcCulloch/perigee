# Local identity and database recovery

Configure the server with a strong random bootstrap token before accepting requests. Submit it to `POST /api/v1/setup` as `bootstrapToken` with `username`, `password` and optional `timezone`. Setup is disabled without this configuration and accepts one administrator on empty storage. Remove the bootstrap token from deployment configuration after setup.

Log in with `username` and `password` at `POST /api/v1/sessions`. Setup and login set an HTTP-only session cookie. Serve behind HTTPS so browsers can send the secure cookie. Send `POST /api/v1/logout` to revoke the current session. An administrator can create a reader with `POST /api/v1/admin/readers`, supplying the reader’s `username`, `password` and optional `timezone`. Usernames are case-insensitive and local passwords require at least 12 characters.

Readers issue an enrolment grant with `POST /api/v1/devices`, supplying a `name`. The grant expires after 15 minutes. Send it as `grant` to `POST /api/v1/devices/exchange` to receive the device token once. Use that token in the Authorization header as a Bearer credential for device endpoints. Readers can revoke their own devices with `DELETE /api/v1/devices/{id}`.

Before upgrading, stop the writer and create a SQLite backup. Keep the backup with its matching server version. Startup applies pending migrations transactionally and checks the hash of applied migrations. If startup fails during migration, investigate on a separate copy. To roll back a completed upgrade, restore the matching pre-upgrade backup with the previous server version. Treat databases and backups as private data.

## OpenID Connect

Configure one trusted issuer, client ID, client secret and public HTTPS callback URL ending in `/api/v1/oidc/callback`. Register that exact URL with the provider and configure a confidential client using `client_secret_basic` authentication and RS256 ID tokens. Keep the client secret in the server’s private configuration.

An administrator can link the provider’s stable subject to an existing account with `POST /api/v1/admin/oidc-links`. Supply the local `readerId` and the provider’s exact `subject`. This link applies to the configured issuer. Readers start sign-in at `GET /api/v1/oidc/start`. A successful callback issues a local session and redirects to the library’s root URL.

When a trusted proxy rewrites Host, set WEB_ORIGIN to the exact external HTTPS origin without a trailing slash. The server uses PUBLIC_ORIGIN as the fallback when configured. Forwarded host headers do not authorise writes.

## Manage accounts

Open Settings → Manage accounts as an administrator. The directory exposes usernames, IDs, roles and disabled status only. The server checks the caller's active administrator session on every management request. Another administrator must manage your own account. This keeps at least one active administrator.

Revoke sessions, disable and password reset sign out the reader, remove browser push subscriptions and disconnect reading devices. Role changes sign out browsers and clear push subscriptions. Re-enabling restores sign-in access. Pair devices again and re-enrol for push. A password reset changes only the local credential. A linked identity provider retains its own credentials. Disabled accounts cannot sign in through either route.

Deletion requires the exact username and removes the reader's data in one database transaction. Existing backups and data cached offline on other devices may remain. For recovery, use the matching backup on an isolated instance. Migration 0012 adds the disabled reader registry. Follow the backup and rollback steps above before upgrading.
