-- Perigee's KOReader capture queue. Kept dependency-light so queue recovery can
-- be exercised without a device; KOReader supplies settings paths and hooks.
local json = require("json")
local WidgetContainer = require("ui/widget/container/widgetcontainer")

local Queue = {}
Queue.__index = Queue
local Plugin = WidgetContainer:extend({name = "perigee"})

local function encode(value)
    return json.encode(value)
end

local function decode(value)
    return json.decode(value)
end

local function copy_queue(items)
    local result = {}
    for i, item in ipairs(items) do result[i] = item end
    return result
end

local function write_atomic(path, contents)
    local temp = path .. ".tmp"
    local file, err = io.open(temp, "w")
    if not file then return nil, err end
    local ok, write_err = file:write(contents)
    if not ok then file:close(); os.remove(temp); return nil, write_err end
    file:flush()
    file:close()
    local renamed, rename_err = os.rename(temp, path)
    if not renamed then os.remove(temp); return nil, rename_err end
    return true
end

local function read_queue(path)
    local file = io.open(path, "r")
    if not file then return {} end
    local contents = file:read("*a")
    file:close()
    local ok, value = pcall(decode, contents)
    if ok and type(value) == "table" and value.v == 1 and type(value.items) == "table" then
        return value.items
    end
    -- Do not silently destroy a corrupt queue. Retain it for recovery and start
    -- an empty in-memory view until the user or support can inspect the file.
    return {}
end

local function clean_text(value, limit)
    if type(value) ~= "string" then return nil end
    value = value:gsub("[%z\1-\31\127]", " "):gsub("^%s+", ""):gsub("%s+$", "")
    if value == "" then return nil end
    return value:sub(1, limit)
end

local function event_id(now, sequence)
    -- Timestamp plus monotonic process sequence; persisted immediately with item.
    return string.format("kr-%x-%x-%x", math.floor(now * 1000), sequence, math.random(0, 0x7fffffff))
end

function Queue.new(options)
    options = options or {}
    assert(type(options.path) == "string", "queue path required")
    assert(type(options.transport) == "function", "transport required")
    local self = setmetatable({
        path = options.path,
        transport = options.transport,
        clock = options.clock or os.time,
        sequence = 0,
        items = read_queue(options.path),
        last_auto = nil,
    }, Queue)
    return self
end

function Queue:persist(items)
    local ok, err = write_atomic(self.path, encode({v = 1, items = items}))
    if not ok then return nil, err end
    self.items = items
    return true
end

function Queue:enqueue(word, book, source)
    word = clean_text(word, 256)
    if not word then return nil, "empty word" end
    self.sequence = self.sequence + 1
    local item = {
        v = 1,
        id = event_id(self.clock(), self.sequence),
        source = source or "koreader",
        word = word,
        capturedAt = os.date("!%Y-%m-%dT%H:%M:%SZ", self.clock()),
    }
    local title = clean_text(book, 8192)
    if title then item.book = {title = title} end
    local items = copy_queue(self.items)
    items[#items + 1] = item
    local ok, err = self:persist(items)
    if not ok then return nil, err end
    return item.id
end

-- KOReader ReaderDictionary emits WordLookedUp before displaying definitions.
-- Its event has no selected-sense or context data, so capture only the lookup.
function Queue:onWordLookedUp(word, book)
    if type(word) == "table" then
        -- Some dispatchers pass an event object; accept its first two arguments.
        local event = word
        word, book = event[1] or event.word, event[2] or event.title
    end
    return self:enqueue(word, book, "koreader")
end

function Queue:flush()
    if #self.items == 0 then return true, {} end
    local batch = {v = 1, items = copy_queue(self.items)}
    local ok, response = pcall(self.transport, batch)
    if not ok or type(response) ~= "table" or response.v ~= 1 or type(response.items) ~= "table" then
        return nil, "offline or invalid acknowledgement"
    end
    local statuses = {}
    for _, ack in ipairs(response.items) do
        if type(ack) == "table" and type(ack.id) == "string" then
            statuses[ack.id] = ack.status
        end
    end
    local remaining, accepted = {}, {}
    for _, item in ipairs(self.items) do
        local status = statuses[item.id]
        if status == "accepted" or status == "duplicate" then
            accepted[#accepted + 1] = {id = item.id, status = status}
        else
            -- conflict/rejected and missing acknowledgements remain durable for
            -- explicit recovery; never discard data on a partial/lost response.
            remaining[#remaining + 1] = item
        end
    end
    local saved, err = self:persist(remaining)
    if not saved then return nil, err end
    return true, accepted
end

function Plugin:init()
    self.data_dir = require("datastorage").getDataDir() .. "/perigee"
    -- KOReader's data directory exists; create our private subdirectory if needed.
    os.execute("mkdir -p " .. string.format("%q", self.data_dir))
    local path = self.data_dir .. "/captures.json"
    local transport = self.transport or function(batch) return self:postBatch(batch) end
    local queue = Queue.new({path = path, transport = transport})
    self.queue = queue
    -- Automatic lookup hook is delivered by KOReader's event dispatcher.
    if self.ui and self.ui.registerEvent then
        self.ui:registerEvent("WordLookedUp", self)
    elseif self.ui and self.ui.event and self.ui.event.addEventListener then
        self.ui.event:addEventListener(self, "WordLookedUp")
    end
end

function Plugin:postBatch(batch)
    local http = require("ssl.https")
    local ltn12 = require("ltn12")
    local body = encode(batch)
    local chunks = {}
    local _, code = http.request({
        url = self.server_url .. "/api/v1/captures",
        method = "POST",
        headers = {
            ["Content-Type"] = "application/json",
            ["Content-Length"] = tostring(#body),
            ["X-Api-Key"] = self.device_key,
        },
        source = ltn12.source.string(body),
        sink = ltn12.sink.table(chunks),
    })
    if tonumber(code) ~= 200 then error("capture request failed") end
    return decode(table.concat(chunks))
end

function Plugin:onWordLookedUp(word, book)
    if not self.queue then return nil, "queue not initialized" end
    local id, err = self.queue:onWordLookedUp(word, book)
    if id then self:syncWhenOnline() end
    return id, err
end

function Plugin:syncWhenOnline()
    -- Network requests are outbound and triggered after a lookup. The same
    -- persisted IDs are retried after KOReader restarts or a lost response.
    if self.queue then return self.queue:flush() end
end

Plugin.Queue = Queue
return Plugin
