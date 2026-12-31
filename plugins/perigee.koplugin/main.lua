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
    return nil, "stored capture queue is corrupt; preserving it for recovery"
end

local function clean_text(value, limit)
    if type(value) ~= "string" then return nil end
    value = value:gsub("[%z\1-\31\127]", " "):gsub("^%s+", ""):gsub("%s+$", "")
    if value == "" then return nil end
    return value:sub(1, limit)
end

local function event_id(now, sequence)
    -- Timestamp plus monotonic process sequence; persisted immediately with item.
    return string.format("kr-%d-%d-%d", math.floor(now), sequence, math.random(0, 0x7fffffff))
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
        items = nil,
        load_error = nil,
    }, Queue)
    self.items, self.load_error = read_queue(options.path)
    return self
end

function Queue:persist(items)
    if self.load_error then return nil, self.load_error end
    local ok, err = write_atomic(self.path, encode({v = 1, items = items}))
    if not ok then return nil, err end
    self.items = items
    return true
end

function Queue:enqueue(word, book, source)
    if self.load_error then return nil, self.load_error end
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
    local details
    if type(book) == "string" then
        details = {title = clean_text(book, 8192)}
    elseif type(book) == "table" then
        local known = {title = true, author = true, externalId = true}
        local has_unknown = false
        for key in pairs(book) do if not known[key] then has_unknown = true end end
        local title = clean_text(book.title, 8192)
        local author = book.author == nil and nil or clean_text(book.author, 8192)
        local external_id = book.externalId
        local valid_external_id = external_id == nil or
            (type(external_id) == "string" and #external_id <= 96 and external_id:match("^[A-Za-z0-9_-]+$"))
        if not has_unknown and title and (book.author == nil or author) and valid_external_id then
            details = {title = title, author = author, externalId = external_id}
        end
    end
    if details and details.title then item.book = details end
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
    if self.load_error then return nil, self.load_error end
    if #self.items == 0 then return true, {} end
    local sent = {}
    for i = 1, math.min(#self.items, 100) do sent[i] = self.items[i] end
    local batch = {v = 1, items = sent}
    local sent_ids = {}
    for _, item in ipairs(sent) do sent_ids[item.id] = true end
    local ok, response = pcall(self.transport, batch)
    if not ok or type(response) ~= "table" or response.v ~= 1 or type(response.items) ~= "table" then
        return nil, "offline or invalid acknowledgement"
    end
    local statuses = {}
    for _, ack in ipairs(response.items) do
        if type(ack) == "table" and sent_ids[ack.id] then
            statuses[ack.id] = ack.status
        end
    end
    local remaining, accepted = {}, {}
    for _, item in ipairs(self.items) do
        local status = sent_ids[item.id] and statuses[item.id] or nil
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
    -- WidgetContainer's onWordLookedUp method is called by KOReader's normal
    -- reader event dispatch, like Vocabulary Builder's corresponding hook.
end

function Plugin:postBatch(batch)
    if type(self.server_url) ~= "string" or not self.server_url:match("^https://") then
        error("Perigee server URL must use HTTPS")
    end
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
            ["Authorization"] = "Bearer " .. self.device_key,
        },
        source = ltn12.source.string(body),
        sink = ltn12.sink.table(chunks),
    })
    if tonumber(code) ~= 200 then error("capture request failed") end
    return decode(table.concat(chunks))
end

function Plugin:onWordLookedUp(word, book, is_manual)
    -- Vocabulary Builder emits this event for explicit adds too. Those actions
    -- follow the automatic event and must not create a second capture.
    if is_manual or not self.queue then return end
    local id = self.queue:onWordLookedUp(word, book)
    if id then
        -- Keep file IO and network work out of the dictionary event dispatch.
        require("ui/uimanager"):scheduleIn(1, function() self:syncWhenOnline() end)
    end
    -- Event listeners must not claim the lookup or suppress other handlers.
end

function Plugin:syncWhenOnline()
    if not self.queue then return end
    local NetworkMgr = require("ui/network/manager")
    NetworkMgr:runWhenOnline(function() self.queue:flush() end)
end

Plugin.Queue = Queue
return Plugin
