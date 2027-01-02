-- Run with: fengari-node-cli tests/plugin/queue.lua
local files = {}
os.execute = function() return 0 end
io.open = function(path, mode)
    if mode == "r" or mode == "rb" then
        local contents = files[path]
        if not contents then return nil end
        return {read = function() return contents end, close = function() end}
    end
    local chunks = {}
    return {
        write = function(_, value) chunks[#chunks + 1] = value; return true end,
        flush = function() return true end,
        close = function() files[path] = table.concat(chunks) end,
    }
end
os.rename = function(from, to)
    if not files[from] then return nil, "missing temp" end
    files[to], files[from] = files[from], nil
    return true
end
os.remove = function(path) files[path] = nil end
local next_token = 0
local saved = {}
package.preload.json = function()
    return {
        encode = function(value)
            next_token = next_token + 1
            local token = "json-" .. next_token
            saved[token] = value
            return token
        end,
        decode = function(token)
            assert(saved[token], "unknown serialized test value")
            return saved[token]
        end,
    }
end

package.preload.gettext = function() return function(value) return value end end
package.preload["ui/widget/container/widgetcontainer"] = function()
    local base = {}
    function base:extend(fields)
        fields = fields or {}
        fields.__index = fields
        return setmetatable(fields, {__index = self})
    end
    return base
end
local Plugin = dofile("plugins/perigee.koplugin/main.lua")
local Queue = Plugin.Queue
local path = "/tmp/perigee-plugin-queue-test.json"
os.remove(path)
local calls = 0
local function disconnected(_batch)
    calls = calls + 1
    error("network disconnected after server accepted request")
end
local queue = Queue.new({path = path, transport = disconnected, clock = function() return 1767225600 end})
local id = assert(queue:onWordLookedUp("leaves", "A book"))
assert(#queue.items == 1)
assert(queue.items[1].source == "koreader")
assert(queue.items[1].book.title == "A book")
assert(queue:enqueue("another", {title = "Title", author = "Writer", externalId = "book_1"}))
assert(queue.items[2].book.author == "Writer" and queue.items[2].book.externalId == "book_1")
local invalid_book_id = assert(queue:enqueue("third", {title = "Title", author = " ", extra = true}))
assert(queue.items[3].id == invalid_book_id and queue.items[3].book == nil)
-- Keep the lost-ack scenario isolated to the first item.
queue.items = {queue.items[1]}
assert(queue:persist(queue.items))
assert(queue:flush() == nil)

-- A process restart reloads the same stable event ID. The first response was
-- lost, so a second POST receives the server's idempotent duplicate outcome.
local response_status = "duplicate"
local function connected(batch)
    calls = calls + 1
    assert(batch.v == 1 and #batch.items == 1)
    assert(batch.items[1].id == id, "retry must preserve event ID")
    return {v = 1, items = {{v = 1, id = id, status = response_status}}}
end
queue = Queue.new({path = path, transport = connected, clock = function() return 1767225601 end})
assert(queue.items[1].id == id)
local ok, acks = queue:flush()
assert(ok and #acks == 1 and acks[1].status == "duplicate")
assert(#queue.items == 0)

-- Acknowledgement handling is per-item: only accepted/duplicate entries leave
-- the durable queue; rejected, conflicting and missing statuses remain queued.
local ids = {}
queue = Queue.new({path = path, transport = function(batch)
    local results = {}
    for i, item in ipairs(batch.items) do
        ids[i] = item.id
        local status = ({"accepted", "rejected", "conflict"})[i]
        results[i] = {v = 1, id = item.id, status = status}
    end
    return {v = 1, items = results}
end, clock = function() return 1767225602 end})
for _, word in ipairs({"one", "two", "three"}) do assert(queue:enqueue(word)) end
local _, remaining_acks = queue:flush()
assert(#remaining_acks == 1 and remaining_acks[1].status == "accepted")
assert(#queue.items == 2 and queue.items[1].id == ids[2] and queue.items[2].id == ids[3])
assert(calls == 2)

-- The server contract caps each batch at 100. An acknowledgement for a queued
-- item outside this request cannot delete it, even if it claims acceptance.
local all_ids = {}
local many_path = path .. ".many"
local many = Queue.new({path = many_path, transport = function(batch)
    assert(#batch.items == 100)
    local response = {v = 1, items = {}}
    for _, item in ipairs(batch.items) do
        response.items[#response.items + 1] = {v = 1, id = item.id, status = "accepted"}
    end
    response.items[#response.items + 1] = {v = 1, id = all_ids[101], status = "accepted"}
    return response
end, clock = function() return 1767225603 end})
for i = 1, 101 do all_ids[i] = assert(many:enqueue("word" .. i)) end
assert(many:flush())
assert(#many.items == 1 and many.items[1].id == all_ids[101])
os.remove(many_path)

-- Corrupt state fails closed and the original bytes remain untouched.
local corrupt_path = path .. ".corrupt"
files[corrupt_path] = "not-json"
local corrupt = Queue.new({path = corrupt_path, transport = connected})
assert(corrupt.load_error)
assert(corrupt:enqueue("preserve me") == nil)
assert(files[corrupt_path] == "not-json")

-- Default capture follows an explicit Vocabulary Builder add and retains the
-- selected reading context. Automatic mode queues the lookup only once.
local scheduled
local network_connected = false
package.preload["ui/uimanager"] = function()
    return {
        scheduleIn = function(_, delay, callback) scheduled = {delay = delay, run = callback} end,
        unschedule = function(_, callback) if scheduled and scheduled.run == callback then scheduled = nil end end,
    }
end
package.preload["ui/network/manager"] = function()
    return {isConnected = function() return network_connected end,
        runWhenConnected = function(_, callback) callback() end}
end
local hook_path = path .. ".hook"
local sends = 0
local hook_queue = Queue.new({path = hook_path, transport = function(batch)
    sends = sends + 1
    if sends == 1 then error("lost response") end
    return {v = 1, items = {{id = batch.items[1].id, status = "accepted"}}}
end})
local hook = setmetatable({
    queue = hook_queue, device_key = "fixture", settings_path = path .. ".settings",
    ui = {highlight = {getSelectedWordContext = function(_, count)
        assert(count == 15)
        return "Some ", " in a book."
    end}},
}, Plugin)
assert(hook:onWordLookedUp("lookup", "Book", false) == nil)
assert(#hook_queue.items == 0 and not scheduled)
assert(hook:onWordLookedUp("explicit", "Book", true) == nil)
assert(#hook_queue.items == 1 and scheduled.delay == 1)
assert(hook_queue.items[1].context.before == "Some ")
assert(hook_queue.items[1].context.after == " in a book.")
scheduled.run()
assert(sends == 0 and #hook_queue.items == 1)
network_connected = true
hook:onNetworkConnected()
scheduled.run()
assert(sends == 1 and #hook_queue.items == 1 and scheduled.delay == 10)
scheduled.run()
assert(sends == 2 and #hook_queue.items == 0)
hook:saveSetting("auto_capture", true)
hook:saveSetting("capture_context", false)
hook:saveSetting("auto_sync", false)
scheduled = nil
assert(hook:onWordLookedUp("automatic", "Book", false) == nil)
assert(hook:onWordLookedUp("automatic", "Book", true) == nil)
assert(#hook_queue.items == 1 and hook_queue.items[1].context == nil and not scheduled)
local settings = saved[files[hook.settings_path]]
assert(settings.auto_capture and not settings.capture_context and not settings.auto_sync)
os.remove(hook_path)

-- Import uses a consistent private snapshot and the scoped device credential.
local source_db = "/settings/vocabulary_builder.sqlite3"
local snapshot = "/private/vocabulary-import.sqlite3"
files[source_db] = "source database"
package.preload.datastorage = function()
    return {getSettingsDir = function() return "/settings" end}
end
package.preload["lua-ljsqlite3/init"] = function()
    return {open = function(name)
        assert(name == source_db)
        return {
            exec = function(_, statement)
                assert(statement == "VACUUM INTO '/private/vocabulary-import.sqlite3'")
                files[snapshot] = "SQLite format 3 snapshot bytes"
            end,
            close = function() end,
        }
    end}
end
local imported
local importer = setmetatable({
    device_key = "fixture", server_url = "https://reader.example.test", data_dir = "/private",
    showStatus = function() end,
    requestJSON = function(_, server, endpoint, body, token, expected, content_type)
        assert(server == "https://reader.example.test" and endpoint == "/api/v1/imports/koreader")
        assert(token == "fixture" and expected == 202)
        assert(content_type:match("^multipart/form%-data; boundary="))
        assert(body:find("SQLite format 3 snapshot bytes", 1, true))
        imported = true
        return {jobId = "fixture-job"}
    end,
}, Plugin)
importer:importVocabularyBuilder()
assert(imported and importer.status == "Vocabulary Builder import complete")
assert(files[snapshot] == nil and files[source_db] == "source database")

-- Device credentials use the server's Bearer contract, and cleartext URLs fail
-- before opening an HTTP request.
local request_options, tls_options, sni
local certificate_name = "*.example.test"
local handshake_ok = true
package.preload.socket = function()
    return {tcp = function()
        return {settimeout = function() return 1 end, connect = function() return 1 end}
    end}
end
package.preload.ssl = function()
    return {wrap = function(_, options)
        tls_options = options
        return {
            settimeout = function() return 1 end,
            sni = function(_, host) sni = host end,
            dohandshake = function() return handshake_ok end,
            getpeercertificate = function()
                return {extensions = function()
                    return {["2.5.29.17"] = {dNSName = {certificate_name}}}
                end}
            end,
        }
    end}
end
saved.ack = {v = 1, items = {}}
package.preload["socket.http"] = function()
    return {request = function(options)
        request_options = options
        assert(options.create():connect("reader.example.test", 443))
        options.sink("ack")
        return 1, 200
    end}
end
package.preload.ltn12 = function()
    return {source = {string = function(value) return value end},
        sink = {table = function(chunks)
            return function(value) chunks[#chunks + 1] = value; return 1 end
        end}}
end
local client = setmetatable({server_url = "https://reader.example.test", device_key = "device-token"}, Plugin)
client:postBatch({v = 1, items = {}})
assert(request_options.url == "https://reader.example.test/api/v1/captures")
assert(request_options.headers.Authorization == "Bearer device-token")
assert(request_options.headers["X-Api-Key"] == nil)
assert(tls_options.verify == "peer" and tls_options.cafile == "/etc/ssl/certs/ca-certificates.crt")
assert(sni == "reader.example.test" and request_options.redirect == false and request_options.port == 443)
certificate_name = "*.test"
assert(not pcall(function() client:postBatch({v = 1, items = {}}) end))
certificate_name = "reader.example.test"
assert(pcall(function() client:postBatch({v = 1, items = {}}) end))
handshake_ok = false
assert(not pcall(function() client:postBatch({v = 1, items = {}}) end))
handshake_ok = true
client.server_url = "http://example.test"
assert(not pcall(function() client:postBatch({v = 1, items = {}}) end))
-- Pairing installs an exchanged token only for the expected device and origin.
local pairing = setmetatable({
    queue = Queue.new({path = path .. ".pair", transport = connected}),
    credentials = {}, credentials_path = path .. ".devices", status = "Not paired",
}, Plugin)
local config = {server_url = "https://reader.example", deviceId = "device-1", grant = string.rep("g", 43)}
local response = {deviceId = "device-1", token = string.rep("a", 43)}
assert(pairing:installPairing(config, response))
assert(pairing.server_url == "https://reader.example" and pairing.device_key == response.token)
assert(saved[files[path .. ".devices"]].devices["https://reader.example"].token == response.token)
assert(pairing.queue:enqueue("pending before account switch"))
local other_config = {server_url = "https://reader.example", deviceId = "device-2"}
local other_response = {deviceId = "device-2", token = string.rep("b", 43)}
assert(pairing:installPairing(other_config, other_response) == nil)
assert(pairing.credentials["https://reader.example"].deviceId == "device-1")
assert(pairing:installPairing({server_url = "http://reader.example", deviceId = "device-1"}, response) == nil)
assert(pairing:installPairing({server_url = "https://reader.example/path", deviceId = "device-1"}, response) == nil)
-- A pending queue prevents pairing when credentials disappeared, and permits
-- renewal only when the exchange returns the existing device identity.
assert(pairing.queue:enqueue("pending"))
pairing.credentials = {}
assert(pairing:installPairing(config, response) == nil)
pairing.credentials["https://reader.example"] = {deviceId = "device-1", token = string.rep("c", 43)}
assert(pairing:installPairing(config, response))

local exchange_calls = 0
local setup = setmetatable({
    queue = Queue.new({path = path .. ".setup", transport = connected}),
    credentials = {}, credentials_path = path .. ".setup-devices",
    enrolment = config, status = "Not paired",
    exchangeGrant = function(_, archive)
        exchange_calls = exchange_calls + 1
        assert(archive.grant == string.rep("g", 43))
        return response
    end,
}, Plugin)
assert(setup:pairFromArchive() and exchange_calls == 1)
assert(setup.device_key == response.token and setup.device_id == "device-1")
local menu = {}
setup:addToMainMenu(menu)
assert(menu.perigee_sync_now and menu.perigee_status)
local protected = setmetatable({
    queue = Queue.new({path = path .. ".protected", transport = connected}),
    credentials = {["https://reader.example"] = {deviceId = "device-1", token = response.token}},
    credentials_path = path .. ".protected-devices",
    enrolment = other_config, exchangeGrant = function() error("must not exchange") end,
}, Plugin)
assert(protected.queue:enqueue("keep me"))
assert(protected:pairFromArchive() == nil)

os.remove(path .. ".pair")
os.remove(path .. ".devices")
os.remove(path .. ".setup")
os.remove(path .. ".setup-devices")
os.remove(path .. ".protected")
os.remove(path)
print("plugin queue, pairing, schema, and hook tests passed")
