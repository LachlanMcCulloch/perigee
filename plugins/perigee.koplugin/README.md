# Perigee KOReader plugin

The plugin observes KOReader's `WordLookedUp` event and stores lookup captures
in `perigee/captures.json` under KOReader's data directory. Queue updates use a
temporary file and rename. Every retry sends the same v1 item ID. Items are
removed only after an `accepted` or `duplicate` acknowledgement; `rejected`,
`conflict`, missing acknowledgements, and network errors stay queued for
recovery.

The upstream lookup event arrives before dictionary results and does not expose
a selected sense or surrounding text. Automatic captures therefore include the
word and book title when available, without inventing a definition or context.

The transport expects the normal plugin connection settings (`server_url` and
`device_key`) to be provided by setup before syncing. Requests are deferred out of the dictionary
event handler and sent as outbound HTTPS POSTs to `/api/v1/captures` with
`Authorization: Bearer <device_key>`;
credentials and payloads are never logged.
The queue module is exposed as `Plugin.Queue` so its persistence and retry
behavior can be exercised without KOReader or a server.

Run the synthetic queue test with `fengari-node-cli tests/plugin/queue.lua`.
