# Private pilot checklist

The pilot requires owner approval. Use a disposable, private HTTPS instance and two synthetic readers. Record versions, expected and observed results, and redacted error codes. Leave out device identifiers, credentials, account screenshots and reading data. Do not change network isolation.

## Before pairing

1. Verify a clean install, a restart with the same database and rejection of repeat setup. Confirm that the second reader cannot see the first reader’s library or devices.
2. Create and verify a backup. Restore it into a separate empty destination using [the recovery instructions](../apps/server/backup.md). Compare synthetic review counts and due dates.
3. Set PUBLIC_ORIGIN to the trusted HTTPS origin. Verify the device can reach it outbound with normal certificate checks. Stop if the device cannot verify TLS.
4. Download the personalised archive under Settings, extract its plugin directory into KOReader’s plugins folder and restart within the grant lifetime. Verify pairing once. Keep the archive private.

## KOReader

- Disable Vocabulary Builder for this synthetic trial. Look up a word with multiple definitions, cancel another lookup and inspect what is captured. The automatic event precedes dictionary results. Do not infer selected sense or context.
- Disconnect, capture two words, suspend and restart the reader. Inspect pending status. Reconnect twice, including a lost acknowledgement, and confirm each occurrence appears once. Revoke the device, retry a lookup and verify the unsent item remains recoverable.
- Verify an invalid certificate and an untrusted redirect never receive credentials. Stop on an unexpected prompt to change network access.
- Test only a consistent closed or online-backed-up synthetic SQLite snapshot. Download the original and compare bytes. Repeat the import and check counts. Never copy an active WAL main file alone.

## Phone, tablet and desktop

- Install from HTTPS on an iPhone. Populate the library, disconnect, rate, terminate and reopen offline. Reconnect twice and compare the single accepted event and due time. Repeat under storage pressure. Verify logout protects pending work and clears the local reader cache.
- Edit the same meaning on two devices. Resolve both versions, test an offline edit against a trashed item and retry after a simulated expiry using a disposable database.
- Compare light, dark and system appearance with [DESIGN.md](../DESIGN.md) and [MOTION.md](../MOTION.md). Include Android, iPhone safe areas, desktop zoom, keyboard-only operation, screen readers and reduced motion. Verify long passages, empty search, pending state and errors. Obtain final visual approval separately.

Stop on cross-reader exposure, silent loss or unexpected duplication. Preserve the disposable instance for diagnosis. Do not proceed to live migration or release.
