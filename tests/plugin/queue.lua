-- Run with: fengari-node-cli tests/plugin/queue.lua
local files = {}
io.open = function(path, mode)
    if mode == "r" then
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
os.remove(path)
print("plugin queue recovery and acknowledgement tests passed")
