# Perigee KOReader plugin

The plugin observes KOReader's `WordLookedUp` event and stores lookup captures
in `perigee/captures.json` under KOReader's data directory. Queue updates use a
temporary file and rename. Every retry sends the same v1 item ID. Items are
removed only after an `accepted` or `duplicate` acknowledgement; `rejected`,
`conflict`, missing acknowledgements, and network errors stay queued for
recovery.

By default, only **Add to vocabulary builder** and **Save to Perigee**
capture a word. To see the Vocabulary Builder button, enable its plugin and
turn off its own **Auto add new words** option. Perigee includes the surrounding
selection when the document supplies it. The lookup event does not identify a
selected dictionary sense.

Under **Tools → More tools → Perigee settings**, you can turn on capture of all
dictionary lookups, turn off reading context, or turn off automatic sync.
Automatic sync is on by default. It queues captures offline and retries after
reconnect, resume or a temporary failure without turning Wi-Fi on. **Perigee:
Sync Now** remains available.

Choose **Import Vocabulary Builder** and confirm to upload a consistent
snapshot from the Kindle to the paired reader. The source database stays on
the device and the server retains the original snapshot and historical fields.
Perigee uses its own review schedule for imported words. Import is explicit so
an existing vocabulary database is only transferred when requested.

The transport expects the normal plugin connection settings (`server_url` and
`device_key`) to be provided by setup before syncing. Requests are deferred out of the dictionary
event handler and sent as outbound HTTPS POSTs to `/api/v1/captures` with
`Authorization: Bearer <device_key>`;
credentials and payloads are never logged.
The queue module is exposed as `Plugin.Queue` so its persistence and retry
behavior can be exercised without KOReader or a server.

Run the synthetic queue test with `fengari-node-cli tests/plugin/queue.lua`.


## Pairing and sync

The generated plugin archive includes an `enrolment.lua` module with an HTTPS
server origin, one-time grant, and expected device ID. The plugin exchanges the
grant at `/api/v1/devices/exchange` and stores device tokens per HTTPS origin in
KOReader's private data directory. It pins requests to that origin, verifies TLS
peers through the platform LuaSec trust configuration, and disables redirects.
A new device identity cannot take over a nonempty queue. Use the KOReader menu
items **Perigee: Sync Now** and **Perigee status** to retry or inspect state.
