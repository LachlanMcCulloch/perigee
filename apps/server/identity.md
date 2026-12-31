# Local identity and database recovery

Configure the server with a strong random bootstrap token before accepting requests. Submit it to `POST /api/v1/setup` as `bootstrapToken` with `username`, `password` and optional `timezone`. Setup is disabled without this configuration and accepts one administrator on empty storage. Remove the bootstrap token from deployment configuration after setup.

Log in with `username` and `password` at `POST /api/v1/sessions`. Setup and login set an HTTP-only session cookie. Serve behind HTTPS so browsers can send the secure cookie. Send `POST /api/v1/logout` to revoke the current session. An administrator can create a reader with `POST /api/v1/admin/readers`, supplying the reader’s `username`, `password` and optional `timezone`. Usernames are case-insensitive and local passwords require at least 12 characters.

Readers issue an enrolment grant with `POST /api/v1/devices`, supplying a `name`. The grant expires after 15 minutes. Send it as `grant` to `POST /api/v1/devices/exchange` to receive the device token once. Use that token in the Authorization header as a Bearer credential for device endpoints. Readers can revoke their own devices with `DELETE /api/v1/devices/{id}`.

Before upgrading, stop the writer and create a SQLite backup. Keep the backup with its matching server version. Startup applies pending migrations transactionally and checks the hash of applied migrations. If startup fails during migration, investigate on a separate copy. To roll back a completed upgrade, restore the matching pre-upgrade backup with the previous server version. Treat databases and backups as private data.
