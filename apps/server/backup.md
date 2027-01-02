# SQLite backup and restore

Run these commands with Node 24 and use an existing private directory for the destination.

```sh
node apps/server/backup.ts backup /path/to/perigee.sqlite /private/backup.sqlite
node apps/server/backup.ts restore /private/backup.sqlite /private/restored.sqlite
```

Backup uses SQLite’s online backup API, so it includes committed WAL changes while the server is running. Both commands verify the snapshot with SQLite integrity and foreign key checks and publish it as a new file with owner-only permissions. Choose a new destination for each run.

To use a restored database, stop the server and start the matching server version with `DATABASE_PATH` pointing to the verified restored file. Keep the previous database until you have checked the restored state. Store backups in a private location because they contain reader data and authentication records.

Set BACKUP_DIRECTORY to a private, dedicated path to enable daily backups on startup and at UTC day changes. The server keeps seven files named perigee-daily-YYYY-MM-DD.sqlite and only rotates after a verified copy. A failed job retries on subsequent maintenance ticks. POST /api/v1/admin/backups creates a separate, manually retained snapshot for administrators. Neither path overwrites the running database.

### Optional notifications

Set NOTIFICATION_CONFIG to the absolute path of a private, read-only JSON file outside the repository. The optional readers object maps each reader ID to email and/or ntfy (a private HTTPS topic URL). The optional smtp object contains an smtps:// URL in url and a sender address in from. The optional vapid object contains subject (a mailto URI), publicKey and privateKey. Configure only the transports you intend to use. No channels are enabled for a reader until they opt in. Treat the file and all database backups as secrets.

The worker checks once per minute. Local delivery time and quiet hours use each reader's selected timezone. Failed deliveries use bounded exponential backoff. A crash after delivery but before acknowledgement can cause a repeat. Daily reminders expire at local midnight. Backup failure notifications are administrator-only. Test with synthetic accounts before enabling any real destinations.
