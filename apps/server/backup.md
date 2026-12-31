# SQLite backup and restore

Run these commands with Node 24 and use an existing private directory for the destination.

```sh
node apps/server/backup.ts backup /path/to/perigee.sqlite /private/backup.sqlite
node apps/server/backup.ts restore /private/backup.sqlite /private/restored.sqlite
```

Backup uses SQLite’s online backup API, so it includes committed WAL changes while the server is running. Both commands verify the snapshot with SQLite integrity and foreign key checks and publish it as a new file with owner-only permissions. Choose a new destination for each run.

To use a restored database, stop the server and start the matching server version with `DATABASE_PATH` pointing to the verified restored file. Keep the previous database until you have checked the restored state. Store backups in a private location because they contain reader data and authentication records.
