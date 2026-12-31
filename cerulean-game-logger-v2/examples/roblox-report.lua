-- Cerulean Game Logger example (Roblox server-side Script, ServerScriptService).
--
-- Replace GAME_LOGGER_URL and GAME_LOGGER_WRITE_KEY with your values.
-- Never put the write key in a LocalScript or in a client-visible place.
-- Enable "Allow HTTP Requests" in Game Settings -> Security.
--
-- The script reports the current player count every 30 seconds. A report older
-- than 120 seconds is shown as Inactive, and older than 300 seconds as Stale.

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")

local GAME_LOGGER_URL = "https://your-game-logger.vercel.app"
local GAME_LOGGER_WRITE_KEY = "replace-with-your-write-key"

local PLACE_ID = tostring(game.PlaceId)
local GAME_NAME = "Natural Disaster Survival" -- your game name, max 80 chars
local GAME_ICON = "https://tr.rbxcdn.com/your-game-icon.png" -- https URL, max 300 chars
local GAME_CATEGORY = "survival" -- max 24 chars
local GAME_DESCRIPTION = "Quickly, run around in circles! Your life depends on it!" -- max 200 chars

local function report()
	local payload = {
		placeId = PLACE_ID,
		name = GAME_NAME,
		icon = GAME_ICON,
		players = #Players:GetPlayers(),
		category = GAME_CATEGORY,
		description = GAME_DESCRIPTION,
		serverId = game.JobId,
	}

	local ok, err = pcall(function()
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

	if not ok then
		warn("[Cerulean Logger] report failed: " .. tostring(err))
	end
end

report()
task.spawn(function()
	while true do
		task.wait(30)
		report()
	end
end)
