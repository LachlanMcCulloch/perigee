# Private pilot checklist

The pilot requires owner approval. Use a disposable, private HTTPS instance and two synthetic readers. Record versions, expected and observed results, and redacted error codes. Leave out device identifiers, credentials, account screenshots and reading data. Do not change network isolation.

## Mac pilot backend

From the repository root with Node.js 24 installed:

```sh
PERIGEE_LAN_HOST=192.0.2.10 PUBLIC_ORIGIN=https://perigee.home.example.com npm run dev:lan
```

Replace the example bind address with the Mac’s LAN address and the example
origin with the Perigee hostname served by the reverse proxy. The launcher builds
the web app and listens on port 4317. It keeps pilot SQLite data and backups in
`~/Library/Application Support/Perigee-Kindle-Pilot` and prints a setup key for
an empty pilot database. Open `/sign-in` through the HTTPS proxy for setup.
The Vite development server can run alongside the pilot on ports 5173 and 4318.

Configure the reverse proxy to forward to the Mac’s LAN address on port 4317.
Restrict access to the upstream to the proxy host using your network or host
firewall. Verify that the proxy can reach the upstream’s `/health` endpoint. Then
verify the HTTPS `/health` endpoint from a LAN client with normal certificate
checks before signing in through the proxy.

## Before pairing

1. Verify a clean install, a restart with the same database and rejection of repeat setup. Confirm that the second reader cannot see the first reader’s library or devices.
2. Create and verify a backup. Restore it into a separate empty destination using [the recovery instructions](../apps/server/backup.md). Compare synthetic review counts and due dates.
3. Set PUBLIC_ORIGIN to the trusted HTTPS origin. Verify the device can reach it outbound with normal certificate checks. Stop if the device cannot verify TLS.
4. Download the personalised archive under Settings, extract its plugin directory into KOReader’s plugins folder and restart within the grant lifetime. Verify pairing once. Keep the archive private.

## KOReader

- Disable **Auto add new words** in Vocabulary Builder. Look up one word and dismiss the lookup. It should stay out of Perigee. Look up another word and choose **Add to vocabulary builder**. Verify one capture with the book and any available surrounding selection. Repeat with **Save to Perigee** and verify the capture-all preference separately. Dictionary sense selection is a separate check.
- Disconnect, capture two words, suspend and restart the reader. Inspect pending status. Reconnect and let the queue sync automatically. Retry, including after a lost acknowledgement, and confirm each occurrence appears once. Revoke the device, retry a lookup and verify the unsent item remains recoverable.
- Verify an invalid certificate and an untrusted redirect never receive credentials. Stop on an unexpected prompt to change network access.
- Use **Import Vocabulary Builder** with a synthetic SQLite database that contains book and reading history fields. Download the original from Perigee and verify those fields, then repeat the import and check counts. Never copy an active WAL main file alone.

## Phone, tablet and desktop

- Install from HTTPS on an iPhone. Populate the library, disconnect, rate, terminate and reopen offline. Reconnect twice and compare the single accepted event and due time. Repeat under storage pressure. Verify logout protects pending work and clears the local reader cache.
- Edit the same meaning on two devices. Resolve both versions, test an offline edit against a trashed item and retry after a simulated expiry using a disposable database.
- Compare light, dark and system appearance with [DESIGN.md](../DESIGN.md) and [MOTION.md](../MOTION.md). Include Android, iPhone safe areas, desktop zoom, keyboard-only operation, screen readers and reduced motion. Verify long passages, empty search, pending state and errors. Obtain final visual approval separately.

Stop on cross-reader exposure, silent loss or unexpected duplication. Preserve the disposable instance for diagnosis. Do not proceed to live migration or release.
