# Cerulean Game Logger v2

A small standalone Vercel project that receives game telemetry from Roblox game
servers and serves the logged games to the Cerulean web panel.

Version 2 adds:

- **Python setup script** (`setup.py`) — installs, typechecks, creates `.env`,
  generates strong logger keys, compiles and runs a self-check.
- **Hello World site** — `GET /` serves `public/index.html`, a static
  "Hello World" page. It needs no database and no key.

The API is unchanged:

- `POST /api/report` — a game server sends the game info and current player count.
  Needs the header `X-Logger-Key: <GAME_LOGGER_WRITE_KEY>`.
- `GET /api/games` — the Cerulean backend reads the logged games.
  Needs the header `X-Logger-Key: <GAME_LOGGER_READ_KEY>`.
- `GET /api/games/:placeId` — one game record (same read key).
- `GET /` — Hello World page (HTML).
- `GET /health` — answers `ok`.

Storage is Upstash Redis over its REST API (free tier). A Vercel KV / Marketplace
Redis store uses the same REST API and env names, so both work. No SDK is
installed: the project has no runtime dependencies.

The site root is a static file: `public/index.html`. Vercel serves it at `/`.
The TypeScript functions in `api/` are found automatically.

---

## Quick setup with Python

You need Python 3.9 or newer, Node.js 20 or newer and npm.

```bash
cd cerulean-game-logger-v2
python3 setup.py
```

`setup.py` uses only the Python standard library. It does these steps and stops
with a clear message if any step fails:

1. Checks Python, Node.js (20+) and npm.
2. Checks the required files and validates `package.json`, `package-lock.json`,
   `tsconfig.json` and `vercel.json`.
3. Runs `npm ci` when `node_modules` is missing.
4. Runs `npm run build` (`tsc --noEmit`).
5. Copies `.env.example` to `.env` if needed, and generates long random values
   for `GAME_LOGGER_WRITE_KEY` and `GAME_LOGGER_READ_KEY`. Existing real keys are
   kept. Keys are never printed.
6. Compiles the API to `.setup-build/` and runs `scripts/selfcheck.cjs`. The
   self-check uses a local mock Redis, starts the local server and calls `/`,
   `/health`, `/api/report`, `/api/games`, `/api/games/:placeId`, checks keys,
   validation, CORS and the Hello World page.
7. Prints the result. If everything works, the site root shows **Hello World**.

Options:

```bash
python3 setup.py --serve          # after the checks, start the local site on port 3000
python3 setup.py --serve --port 8080
python3 setup.py --deploy         # after the checks, deploy with Vercel CLI (needs VERCEL_TOKEN)
```

On Windows use `python setup.py` instead of `python3 setup.py`.

### See the site

```bash
python3 setup.py --serve
```

Open <http://localhost:3000/>. The page shows **Hello World**. Check
<http://localhost:3000/health> for `ok`.

`.env` holds the two generated keys and the storage settings. Fill in the real
`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to use `/api/report` and
`/api/games` on the local server. The Hello World page and `/health` do not need
storage. `.env` is in `.gitignore` and must never be committed.

`scripts/local-server.cjs` runs the same compiled handlers as Vercel. It maps
`/`, `/health`, `/api/report`, `/api/games` and `/api/games/:placeId`.

---

## Deploy steps for Vercel

### 1. Create the Redis store

- **Option A (Upstash):** sign up at <https://upstash.com>, create a free Redis
  database, open **REST API** and copy the URL and token.
- **Option B (Vercel KV / Marketplace Redis):** in the Vercel dashboard open
  **Storage** (or Marketplace), create a free Upstash for Redis / KV store and
  link it to the project. Vercel adds `KV_REST_API_URL` and
  `KV_REST_API_TOKEN`.

### 2. Push this folder to GitHub

Put the contents of this folder at the root of the repository (or set the Vercel
Root Directory to this folder). Do not commit `.env`, `.setup-build/` or
`node_modules/`.

### 3. Import the repository in Vercel

Use these project settings:

| Setting | Value |
| --- | --- |
| Framework Preset | **Other** |
| Root Directory | The folder that contains `vercel.json` (`cerulean-game-logger-v2` or the repository root) |
| Build Command | `npm run typecheck` (set in `vercel.json`) |
| Output Directory | `public` (set in `vercel.json`) |
| Install Command | Default (`npm install`) |
| Node.js Version | **20.x or newer** (`package.json` has `"engines": { "node": ">=20" }`) |

`vercel.json` declares:

```json
{
  "framework": null,
  "buildCommand": "npm run typecheck",
  "outputDirectory": "public",
  "rewrites": [
    { "source": "/health", "destination": "/api/health" },
    { "source": "/api/games/:placeId", "destination": "/api/games?placeId=:placeId" }
  ]
}
```

`public/index.html` is the Hello World page. Vercel serves it at `/` as a real
file, so no rewrite is needed for the root. `vercel.json` sets the framework to
none, the build command to `npm run typecheck` and the output directory to
`public`. Vercel then treats `public/` as the static output and creates one
Node.js function for each file in `api/`.

> Do not add a legacy `builds` property to `vercel.json`. `builds` turns off
> static file serving, and `/` can then return `404: NOT_FOUND` even when the
> build succeeds. `setup.py` rejects `builds` for this reason.

Only `public/` is published as static files. The files in `src/`, `scripts/`,
`examples/` and the configuration files are not published as static files.

If the project already exists in Vercel with old settings, open **Settings →
Build and Deployment** and set Framework Preset to **Other**, Output Directory
to `public`, Build Command to `npm run typecheck` and Root Directory to the
folder that holds `vercel.json`. Then redeploy.

### 4. Set environment variables

In Vercel → Project → **Settings → Environment Variables** (Production, and
Preview if you want):

| Name | Required | Purpose |
| --- | --- | --- |
| `GAME_LOGGER_WRITE_KEY` | Yes | Secret for `POST /api/report`. Give it only to your game servers / poller. |
| `GAME_LOGGER_READ_KEY` | Yes | Secret for `GET /api/games` and `GET /api/games/:placeId`. Give it only to the Cerulean backend. Use a different value from the write key. |
| `UPSTASH_REDIS_REST_URL` | Yes* | Upstash Redis REST URL. |
| `UPSTASH_REDIS_REST_TOKEN` | Yes* | Upstash Redis REST token. |
| `KV_REST_API_URL` | Fallback* | Vercel KV REST URL. Used when `UPSTASH_REDIS_REST_URL` is empty. |
| `KV_REST_API_TOKEN` | Fallback* | Vercel KV REST token. Used when `UPSTASH_REDIS_REST_TOKEN` is empty. |
| `ALLOWED_ORIGINS` | No | Comma separated browser origins allowed to call the API. Server-to-server calls need no origin. A wildcard `*` is ignored. Leave empty to allow only server-to-server calls. |

\* Set either the `UPSTASH_*` pair or the `KV_REST_API_*` pair.

`python3 setup.py` generates local keys in `.env` for you. You can copy those
values into Vercel, or generate new ones with `openssl rand -hex 32`. Use
different values for the write key and the read key. See `.env.example`.

Do not put any of these keys in the repository, in `examples/roblox-report.lua`
committed to a public place, or in a Roblox `LocalScript`. Environment variables
are read at runtime on the server and are never returned in a response or
logged.

### 5. Deploy

Open `https://your-game-logger.vercel.app/` and check that it shows
**Hello World**. Then open `https://your-game-logger.vercel.app/health` and check
that it shows `ok`.

Quick checks from a terminal:

```bash
curl https://your-game-logger.vercel.app/health
# ok

curl https://your-game-logger.vercel.app/
# HTML page with "Hello World"

curl -H "X-Logger-Key: $GAME_LOGGER_READ_KEY" \
  "https://your-game-logger.vercel.app/api/games"
# {"ok":true,"games":[...],"counts":{...},"activeCount":...}
```

You can also deploy from your computer after the checks pass:

```bash
export VERCEL_TOKEN=your-token
python3 setup.py --deploy
```

`setup.py` runs the same checks first. It deploys only when they pass.

### 6. Connect Cerulean

Copy the deployed URL into Cerulean `config.json`:
`services.GAME_LOGGER_URL = "https://your-game-logger.vercel.app"`.
Also put the read key in `secrets.GAME_LOGGER_READ_KEY` (Cloudflare) or in the
Vercel environment variable `GAME_LOGGER_READ_KEY` (Vercel). Never put the write
key in Cerulean.

### 7. Report from the game

Use `examples/roblox-report.lua` in a server-side Script
(`ServerScriptService`), fill in the URL, write key and game info, and enable
**Game Settings → Security → Allow HTTP Requests**. It posts every 30 seconds
(and once on start).

The Cerulean backend calls `GET /api/games` on this project with the read key.
The browser never sees the logger URL, the read key or the write key.

---

## API

### `GET /`

Answers `200` with `Content-Type: text/html; charset=utf-8` and a small page
that shows **Hello World**. `HEAD` is also allowed. This route needs no key and
no storage.

### `POST /api/report`

Header: `X-Logger-Key: <GAME_LOGGER_WRITE_KEY>`

```json
{
  "placeId": "155615604",
  "name": "Natural Disaster Survival",
  "icon": "https://tr.rbxcdn.com/icon.png",
  "players": 1240,
  "category": "survival",
  "description": "Quickly, run around in circles! Your life depends on it!",
  "serverId": "optional"
}
```

Validation:

- `placeId` — digits only, 1 to 30 digits.
- `name` — required, 1 to 80 characters.
- `icon` — optional, `https://` URL, 300 characters or fewer.
- `players` — required integer, 0 to 100000.
- `category` — optional, 1 to 24 characters (default `Game`).
- `description` — optional, 200 characters or fewer.
- `serverId` — optional, 64 characters or fewer.

The request body must be a JSON object of at most 4096 characters. The limit is
checked for raw strings, buffers and already-parsed bodies.

Each report upserts the record and sets `last_seen` to the current Unix time in
seconds. The stored URL is `https://www.roblox.com/games/<placeId>`.

Answer: `{ "ok": true, "placeId": "155615604", "last_seen": 1767225600 }`.

Errors: `400` invalid JSON or invalid fields, `401` wrong or missing key,
`403` origin not allowed, `405` wrong method, `413` body too large, `429` rate
limited, `503` key or storage not configured, `502` storage unavailable.

### `GET /api/games`

Header: `X-Logger-Key: <GAME_LOGGER_READ_KEY>`

Query: `?sort=players|recent|alpha` (default `players`),
`?include_stale=1` (default excludes games with `last_seen` older than 300 s).

```json
{
  "ok": true,
  "games": [
    {
      "placeId": "155615604",
      "name": "Natural Disaster Survival",
      "icon": "https://tr.rbxcdn.com/icon.png",
      "players": 1240,
      "category": "survival",
      "description": "Quickly, run around in circles! Your life depends on it!",
      "url": "https://www.roblox.com/games/155615604",
      "lastSeen": 1767225600,
      "status": "online"
    }
  ],
  "counts": { "online": 1, "inactive": 0, "stale": 0 },
  "activeCount": 1
}
```

Status rule: `online` when `last_seen` is 120 seconds old or less, `inactive`
from 120 to 300 seconds, `stale` after 300 seconds. `activeCount` is
`counts.online + counts.inactive`.

### `GET /api/games/:placeId`

Same read key. Answers `{ "ok": true, "game": {...}, "counts": {...}, "activeCount": 0 }`,
or `404` when the place has not reported yet. `vercel.json` rewrites this path
to `/api/games?placeId=:placeId`.

### `GET /health`

Answers the text `ok`. `HEAD` is also allowed.

---

## Security

- `X-Logger-Key` is required on `/api/report` (write key) and `/api/games` (read
  key). Both are compared in constant time (SHA-256 digests, no early exit).
- If the matching key env var is missing, the endpoint answers
  `503 logger_not_configured` instead of allowing access. A request without a
  valid key cannot change game data.
- Secrets come only from environment variables. They are never returned in a
  response and never logged. `setup.py` does not print the generated keys.
- `.env` is ignored by git. Only `.env.example` is committed.
- Rate limit: 120 requests per minute per IP on `/api/report` and on
  `/api/games`, per serverless instance. The client IP is read from Vercel
  platform headers first (`x-vercel-forwarded-for`, `x-real-ip`) before
  `x-forwarded-for`.
- Strict field validation and a 4 KB body limit on `/api/report`.
- CORS: only origins in `ALLOWED_ORIGINS` get CORS headers (origin compare is
  case-insensitive). Requests with an origin not in the list get
  `403 origin_not_allowed`. Server-to-server calls (no `Origin` header) are
  allowed. A wildcard `*` is ignored.
- Every answer sets `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and
  `Cache-Control: no-store`. The Hello World page also sets a strict
  `Content-Security-Policy`. `vercel.json` adds the same headers at the edge.
- Storage errors answer `502 storage_unavailable` without internal details.

---

## Example Roblox report script

See [`examples/roblox-report.lua`](examples/roblox-report.lua). Put it in
`ServerScriptService` as a server `Script`, fill in `GAME_LOGGER_URL`,
`GAME_LOGGER_WRITE_KEY` and the game info, and enable
**Game Settings → Security → Allow HTTP Requests**. It posts every 30 seconds
(and once on start), so the game stays Online while a server is running and
turns Inactive / Stale after the server stops.

---

## Files

| Path | Purpose |
| --- | --- |
| `setup.py` | Python setup script (install, typecheck, `.env`, self-check, `--serve`, `--deploy`). |
| `scripts/local-server.cjs` | Local HTTP server for the site and API. Runs the compiled handlers. |
| `scripts/selfcheck.cjs` | Automated checks used by `setup.py`, with a local mock Redis. |
| `public/index.html` | Static Hello World page served at `/` on Vercel. |
| `api/index.ts` | Hello World page at `/api/index` (also used by the local server). |
| `api/health.ts` | `GET /health`. |
| `api/report.ts` | `POST /api/report`. |
| `api/games.ts` | `GET /api/games` and `GET /api/games/:placeId`. |
| `src/auth.ts` | Env, constant-time keys, CORS, rate limit, response headers. |
| `src/storage.ts` | Upstash Redis REST storage (also KV env names). |
| `src/validate.ts` | Report payload validation. |
| `vercel.json` | Output directory, build command, rewrites and headers. |
| `.env.example` | Env names and placeholder values. |

Local check without the setup script:

```bash
npm install
npm run build      # TypeScript typecheck (tsc --noEmit)
npm run typecheck  # Same check
```

`npm run build` only type-checks. It does not create the site. The static site
lives in `public/`, and `vercel.json` sets `outputDirectory` to `public`.
`python3 setup.py` also checks `public/index.html` and rejects a legacy `builds`
block in `vercel.json`.
