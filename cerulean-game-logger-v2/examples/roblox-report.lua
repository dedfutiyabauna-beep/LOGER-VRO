-- Cerulean Game Logger
-- Place inside ServerScriptService.
-- Enable Allow HTTP Requests in Game Settings -> Security.

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local MarketplaceService = game:GetService("MarketplaceService")

local GAME_LOGGER_URL = "https://your-game-logger.vercel.app"
local GAME_LOGGER_WRITE_KEY = "YOUR_WRITE_KEY"

local function getGameInfo()
	local info = {
		placeId = tostring(game.PlaceId),
		name = "Unknown Game",
		icon = "",
		category = "other",
		description = "",
	}

	local success, result = pcall(function()
		return MarketplaceService:GetProductInfo(game.PlaceId)
	end)

	if success and result then
		info.name = string.sub(result.Name or "Unknown Game", 1, 80)
		info.description = string.sub(result.Description or "", 1, 200)

		info.icon = "https://thumbnails.roblox.com/v1/places/gameicons?placeIds="
			.. tostring(game.PlaceId)
			.. "&size=512x512&format=Png&isCircular=false"
	end

	return info
end

local GAME_INFO = getGameInfo()

local function report()
	local payload = {
		placeId = GAME_INFO.placeId,
		name = GAME_INFO.name,
		icon = GAME_INFO.icon,
		players = #Players:GetPlayers(),
		category = GAME_INFO.category,
		description = GAME_INFO.description,
		serverId = game.JobId,
	}

	pcall(function()
		HttpService:RequestAsync({
			Url = GAME_LOGGER_URL .. "/api/report",
			Method = "POST",
			Headers = {
				["Content-Type"] = "application/json",
				["X-Logger-Key"] = GAME_LOGGER_WRITE_KEY,
			},
			Body = HttpService:JSONEncode(payload),
		})
	end)
end

report()

task.spawn(function()
	while true do
		task.wait(30)
		report()
	end
end)
