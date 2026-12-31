import {
  applySecurityHeaders,
  envValue,
  handleCors,
  keyMatches,
  queryValue,
  rateLimit,
  sendJson,
  sendRateLimited,
  type ApiRequest,
  type ApiResponse,
} from '../src/auth';
import {
  StorageNotConfiguredError,
  getAllGames,
  getGame,
  type StoredGame,
} from '../src/storage';

type GameStatus = 'online' | 'inactive' | 'stale';
type GameSort = 'players' | 'recent' | 'alpha';

const ONLINE_LIMIT_SECONDS = 120;
const STALE_LIMIT_SECONDS = 300;

interface GameDto {
  placeId: string;
  name: string;
  icon: string;
  players: number;
  category: string;
  description: string;
  url: string;
  lastSeen: number;
  status: GameStatus;
}

function statusOf(lastSeen: number, nowSec: number): GameStatus {
  const age = nowSec - lastSeen;
  if (age <= ONLINE_LIMIT_SECONDS) return 'online';
  if (age <= STALE_LIMIT_SECONDS) return 'inactive';
  return 'stale';
}

function toDto(game: StoredGame, nowSec: number): GameDto {
  return {
    placeId: game.place_id,
    name: game.name,
    icon: game.icon_url,
    players: game.player_count,
    category: game.category,
    description: game.description,
    url: game.url,
    lastSeen: game.last_seen,
    status: statusOf(game.last_seen, nowSec),
  };
}

function parseSort(raw: string): GameSort {
  if (raw === 'recent' || raw === 'alpha') return raw;
  return 'players';
}

function singlePlaceId(req: ApiRequest): string {
  const fromQuery = queryValue(req, 'placeId').trim();
  if (fromQuery) return fromQuery;
  let pathname = '';
  try {
    pathname = new URL(req.url ?? '/api/games', 'https://logger.local').pathname;
  } catch {
    pathname = '';
  }
  const match = pathname.match(/^\/api\/games\/([^/]+)\/?$/);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return '';
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  applySecurityHeaders(res);
  const cors = handleCors(req, res);
  if (!cors.allowed) {
    sendJson(res, 403, { ok: false, error: 'origin_not_allowed' });
    return;
  }
  if (cors.preflight) return;

  if ((req.method ?? 'GET').toUpperCase() !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
    return;
  }

  const limit = rateLimit(req, 'games', 120, 60_000);
  if (!limit.ok) {
    sendRateLimited(res, limit.retryAfter);
    return;
  }

  const readKey = (envValue('GAME_LOGGER_READ_KEY') ?? '').trim();
  if (!readKey) {
    sendJson(res, 503, { ok: false, error: 'logger_not_configured', message: 'GAME_LOGGER_READ_KEY is not set.' });
    return;
  }
  if (!(await keyMatches(req, readKey))) {
    sendJson(res, 401, { ok: false, error: 'unauthorized' });
    return;
  }

  const placeId = singlePlaceId(req);
  if (placeId && !/^\d{1,30}$/.test(placeId)) {
    sendJson(res, 400, { ok: false, error: 'invalid_place_id' });
    return;
  }

  try {
    const nowSec = Math.floor(Date.now() / 1000);

    if (placeId) {
      const game = await getGame(placeId);
      if (!game) {
        sendJson(res, 404, { ok: false, error: 'game_not_found' });
        return;
      }
      const dto = toDto(game, nowSec);
      sendJson(res, 200, {
        ok: true,
        game: dto,
        counts: {
          online: dto.status === 'online' ? 1 : 0,
          inactive: dto.status === 'inactive' ? 1 : 0,
          stale: dto.status === 'stale' ? 1 : 0,
        },
        activeCount: dto.status === 'stale' ? 0 : 1,
      });
      return;
    }

    const stored = await getAllGames();
    const all = stored.map((game) => toDto(game, nowSec));
    const counts = {
      online: all.filter((game) => game.status === 'online').length,
      inactive: all.filter((game) => game.status === 'inactive').length,
      stale: all.filter((game) => game.status === 'stale').length,
    };
    const activeCount = counts.online + counts.inactive;

    const includeStaleRaw = queryValue(req, 'include_stale').trim().toLowerCase();
    const includeStale = includeStaleRaw === '1' || includeStaleRaw === 'true';
    const sort = parseSort(queryValue(req, 'sort').trim());

    let games = includeStale ? all.slice() : all.filter((game) => game.status !== 'stale');
    if (sort === 'recent') {
      games.sort((a, b) => b.lastSeen - a.lastSeen || a.name.localeCompare(b.name));
    } else if (sort === 'alpha') {
      games.sort((a, b) => a.name.localeCompare(b.name));
    } else {
      games.sort((a, b) => b.players - a.players || a.name.localeCompare(b.name));
    }

    sendJson(res, 200, { ok: true, games, counts, activeCount });
  } catch (err) {
    if (err instanceof StorageNotConfiguredError) {
      sendJson(res, 503, {
        ok: false,
        error: 'storage_not_configured',
        message: 'Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.',
      });
      return;
    }
    sendJson(res, 502, { ok: false, error: 'storage_unavailable' });
  }
}
