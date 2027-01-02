-- Perigee's KOReader capture queue. Kept dependency-light so queue recovery can
-- be exercised without a device; KOReader supplies settings paths and hooks.
local json = require("json")
local WidgetContainer = require("ui/widget/container/widgetcontainer")
local _ = require("gettext")

local Queue = {}
Queue.__index = Queue
local Plugin = WidgetContainer:extend({name = "perigee"})

local function encode(value)
    return json.encode(value)
end

local function decode(value)
    return json.decode(value)
end

local function origin(server_url)
    if type(server_url) ~= "string" then return nil end
    local authority = server_url:match("^(https://[%w%.%-]+:?%d*)/?$")
    if not authority or authority == "https://" then return nil end
    return authority
end

local function valid_device_id(value)
    return type(value) == "string" and #value <= 96 and value:match("^[A-Za-z0-9_-]+$") ~= nil
end

local function valid_token(value)
    return type(value) == "string" and value:match("^[A-Za-z0-9_-]+$") ~= nil and #value == 43
end

local function read_credentials(path)
    local file = io.open(path, "r")
    if not file then return {} end
    local contents = file:read("*a")
    file:close()
    local ok, value = pcall(decode, contents)
    if not ok or type(value) ~= "table" or value.v ~= 1 or type(value.devices) ~= "table" then
        return nil, "stored device credentials are corrupt"
    end
    for server, credential in pairs(value.devices) do
        if not origin(server) or origin(server) ~= server or type(credential) ~= "table" or
            not valid_device_id(credential.deviceId) or not valid_token(credential.token) then
            return nil, "stored device credentials are invalid"
        end
    end
    return value.devices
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
    os.execute("mkdir -p " .. string.format("%q", self.data_dir))
    os.execute("chmod 700 " .. string.format("%q", self.data_dir))
    self.queue_path = self.data_dir .. "/captures.json"
    self.credentials_path = self.data_dir .. "/devices.json"
    self.queue = Queue.new({path = self.queue_path, transport = function(batch) return self:postBatch(batch) end})
    self.credentials, self.credentials_error = read_credentials(self.credentials_path)
    self.credentials = self.credentials or {}
    self.status = self.queue.load_error or self.credentials_error or "Not paired"
    if self.ui and self.ui.menu then self.ui.menu:registerToMainMenu(self) end
    local ok, enrolment = pcall(require, "enrolment")
    if ok and type(enrolment) == "table" then
        self.enrolment = enrolment
        require("ui/uimanager"):scheduleIn(1, function() self:pairFromArchive() end)
    elseif next(self.credentials) then
        self.status = "Pairing archive unavailable; saved devices are retained"
    end
end

local function certificate_matches(cert, host)
    if not cert then return false end
    local extensions = cert:extensions()
    local san = extensions and extensions["2.5.29.17"]
    if not san then return false end
    if host:match("^%d+%.%d+%.%d+%.%d+$") then
        for _, address in ipairs(san.iPAddress or {}) do
            if address == host then return true end
        end
        return false
    end
    host = host:lower()
    for _, name in ipairs(san.dNSName or {}) do
        name = name:lower()
        if name == host or (name:sub(1, 2) == "*." and host:match("^[^.]+(%..+)$") == name:sub(2)) then
            return true
        end
    end
    return false
end

local function open_tls_socket(expected_host, expected_port)
    local socket = require("socket")
    local ssl = require("ssl")
    local stream = assert(socket.tcp())
    local connection = {}
    local timeout
    function connection:settimeout(value)
        timeout = value
        return stream:settimeout(value)
    end
    function connection:connect(host, port)
        if host ~= expected_host or tonumber(port) ~= expected_port then
            return nil, "Unexpected Perigee TLS destination"
        end
        local ok, err = stream:connect(host, port)
        if not ok then return nil, err end
        local tls
        tls, err = ssl.wrap(stream, {
            mode = "client", protocol = "any", verify = "peer", options = "all",
            cafile = "/etc/ssl/certs/ca-certificates.crt",
        })
        if not tls then return nil, err end
        stream = tls
        stream:sni(host)
        stream:settimeout(timeout)
        ok, err = stream:dohandshake()
        if not ok then return nil, err end
        if not certificate_matches(stream:getpeercertificate(), host) then
            return nil, "Perigee TLS hostname verification failed"
        end
        return 1
    end
    for _, method in ipairs({"close", "send", "receive", "getfd", "dirty"}) do
        connection[method] = function(_, ...) return stream[method](stream, ...) end
    end
    return connection
end

function Plugin:requestJSON(server_url, path, payload, token, expected_status)
    local base = origin(server_url)
    if not base then error("Perigee server must have an HTTPS origin") end
    local http = require("socket.http")
    local host, port = base:match("^https://([^:]+):?(%d*)$")
    port = tonumber(port) or 443
    if http.PROXY then error("Perigee HTTPS proxy is unsupported") end
    local ltn12 = require("ltn12")
    local body = encode(payload)
    local chunks = {}
    local headers = { ["Content-Type"] = "application/json", ["Content-Length"] = tostring(#body) }
    if token then headers.Authorization = "Bearer " .. token end
    local _, code = http.request({
        url = base .. path, method = "POST", headers = headers,
        source = ltn12.source.string(body), sink = ltn12.sink.table(chunks),
        port = port, redirect = false,
        create = function() return open_tls_socket(host, port) end,
    })
    if tonumber(code) ~= expected_status then
        if tonumber(code) then error("HTTP " .. tostring(tonumber(code)), 0) end
        if code == "Perigee TLS hostname verification failed" then error(code, 0) end
        if type(code) == "string" and code:lower():find("certificate", 1, true) then
            error("TLS certificate verification failed", 0)
        end
        error("HTTPS transport failed", 0)
    end
    return decode(table.concat(chunks))
end

function Plugin:exchangeGrant(config)
    return self:requestJSON(config.server_url, "/api/v1/devices/exchange", {grant = config.grant}, nil, 201)
end

function Plugin:saveCredentials()
    local ok, err = write_atomic(self.credentials_path, encode({v = 1, devices = self.credentials}))
    if not ok then return nil, err end
    os.execute("chmod 600 " .. string.format("%q", self.credentials_path))
    return true
end

function Plugin:installPairing(config, response)
    local server = origin(config.server_url)
    if not server or server ~= config.server_url:gsub("/$", "") then
        return nil, "Pairing archive must contain an HTTPS origin only"
    end
    if not valid_device_id(response and response.deviceId) or not valid_token(response and response.token) then
        return nil, "Pairing response is invalid"
    end
    if config.deviceId and response.deviceId ~= config.deviceId then
        return nil, "Pairing device does not match this archive"
    end
    if self.queue and self.queue.load_error then return nil, self.queue.load_error end
    local existing = self.credentials[server]
    local pending = self.queue and #self.queue.items > 0
    if pending and (not existing or existing.deviceId ~= response.deviceId) then
        return nil, "Pending captures belong to another device; sync or clear them before re-enrolment"
    end
    self.credentials[server] = {deviceId = response.deviceId, token = response.token}
    local saved, err = self:saveCredentials()
    if not saved then
        self.credentials[server] = existing
        return nil, err
    end
    self.server_url, self.device_key, self.device_id = server, response.token, response.deviceId
    self.status = "Paired"
    return true
end

function Plugin:pairFromArchive()
    if self.credentials_error then self.status = self.credentials_error; return nil end
    if self.queue and self.queue.load_error then self.status = "Capture queue needs recovery"; return nil end
    local config = self.enrolment
    if type(config) ~= "table" then self.status = "Pairing archive unavailable"; return nil end
    local server = origin(config.server_url)
    if not server or server ~= config.server_url:gsub("/$", "") then
        self.status = "Pairing archive has an invalid server URL"; return nil
    end
    local existing = self.credentials[server]
    if existing and config.deviceId == existing.deviceId then
        self.server_url, self.device_key, self.device_id = server, existing.token, existing.deviceId
        self.status = "Paired"
        if self.queue and #self.queue.items > 0 then self:syncWhenOnline() end
        return true
    end
    if self.queue and #self.queue.items > 0 then
        self.status = "Pending captures are protected; re-enrolment needs the same device"
        return nil
    end
    if not valid_device_id(config.deviceId) or not valid_token(config.grant) then
        self.status = "Pairing archive is incomplete"
        return nil
    end
    local ok, response = pcall(function() return self:exchangeGrant(config) end)
    if not ok then
        local detail = type(response) == "string" and (
            response:match("^HTTP %d%d%d$") or
            ((response == "TLS certificate verification failed" or
              response == "Perigee TLS hostname verification failed" or
              response == "HTTPS transport failed") and response))
        self.status = detail and ("Pairing failed: " .. detail) or "Pairing failed; retry with Sync Now"
        return nil
    end
    local paired, err = self:installPairing(config, response)
    if not paired then self.status = err; return nil end
    return true
end

function Plugin:postBatch(batch)
    if not self.server_url or not self.device_key then error("Perigee device is not paired") end
    return self:requestJSON(self.server_url, "/api/v1/captures", batch, self.device_key, 200)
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
    if not self.device_key then self.status = "Not paired"; return end
    local NetworkMgr = require("ui/network/manager")
    NetworkMgr:runWhenOnline(function()
        local ok, accepted = self.queue:flush()
        if ok then
            self.status = #self.queue.items == 0 and "Synced" or ("Sync pending: " .. #self.queue.items)
        elseif self.queue.load_error then
            self.status = "Capture queue needs recovery"
        else
            self.status = "Sync pending: " .. tostring(#self.queue.items)
        end
    end)
end

function Plugin:syncNow()
    if self.queue and self.device_key then
        self.status = "Syncing"
        self:syncWhenOnline()
    elseif self.enrolment then
        self:pairFromArchive()
    else
        self.status = "Not paired"
    end
    self:showStatus()
end

function Plugin:showStatus()
    local UIManager = require("ui/uimanager")
    local InfoMessage = require("ui/widget/infomessage")
    UIManager:show(InfoMessage:new{text = "Perigee: " .. (self.status or "Not paired")})
end

function Plugin:addToMainMenu(menu_items)
    menu_items.perigee_sync_now = {
        text = _("Perigee: Sync Now"),
        callback = function() self:syncNow() end,
    }
    menu_items.perigee_status = {
        text = _("Perigee status"),
        callback = function() self:showStatus() end,
    }
end

Plugin.Queue = Queue
return Plugin
