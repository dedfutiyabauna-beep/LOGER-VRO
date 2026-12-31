import {
  applySecurityHeaders,
  envValue,
  handleCors,
  keyMatches,
  rateLimit,
  sendJson,
  sendRateLimited,
  type ApiRequest,
  type ApiResponse,
} from '../src/auth';
import { validateReport } from '../src/validate';
import { StorageNotConfiguredError, upsertGame, type StoredGame } from '../src/storage';

const MAX_BODY_CHARS = 4096;

type BodyResult =
  | { kind: 'ok'; value: unknown }
  | { kind: 'too_large' }
  | { kind: 'invalid' };

function parseBody(body: unknown): BodyResult {
  let raw: unknown = body;
  if (raw instanceof Uint8Array) {
    raw = new TextDecoder().decode(raw);
  }
  if (typeof raw === 'string') {
    if (raw.length > MAX_BODY_CHARS) return { kind: 'too_large' };
    try {
      raw = JSON.parse(raw) as unknown;
    } catch {
      return { kind: 'invalid' };
    }
  }
  if (raw && typeof raw === 'object') {
    let serialized: string;
    try {
      serialized = JSON.stringify(raw);
    } catch {
      return { kind: 'invalid' };
    }
    if (typeof serialized !== 'string') return { kind: 'invalid' };
    if (serialized.length > MAX_BODY_CHARS) return { kind: 'too_large' };
    return { kind: 'ok', value: raw };
  }
  return { kind: 'invalid' };
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  applySecurityHeaders(res);
  const cors = handleCors(req, res);
  if (!cors.allowed) {
    sendJson(res, 403, { ok: false, error: 'origin_not_allowed' });
    return;
  }
  if (cors.preflight) return;

  if ((req.method ?? 'GET').toUpperCase() !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
    return;
  }

  const limit = rateLimit(req, 'report', 120, 60_000);
  if (!limit.ok) {
    sendRateLimited(res, limit.retryAfter);
    return;
  }

  const writeKey = (envValue('GAME_LOGGER_WRITE_KEY') ?? '').trim();
  if (!writeKey) {
    sendJson(res, 503, { ok: false, error: 'logger_not_configured', message: 'GAME_LOGGER_WRITE_KEY is not set.' });
    return;
  }
  if (!(await keyMatches(req, writeKey))) {
    sendJson(res, 401, { ok: false, error: 'unauthorized' });
    return;
  }

  const parsed = parseBody(req.body);
  if (parsed.kind === 'too_large') {
    sendJson(res, 413, { ok: false, error: 'payload_too_large' });
    return;
  }
  if (parsed.kind === 'invalid') {
    sendJson(res, 400, { ok: false, error: 'invalid_json', message: 'Send a valid JSON object.' });
    return;
  }
  const result = validateReport(parsed.value);
  if (!result.ok) {
    sendJson(res, 400, { ok: false, error: result.error, message: result.message });
    return;
  }

  const input = result.value;
  const lastSeen = Math.floor(Date.now() / 1000);
  const record: StoredGame = {
    place_id: input.placeId,
    name: input.name,
    icon_url: input.icon,
    player_count: input.players,
    category: input.category,
    description: input.description,
    server_id: input.serverId,
    last_seen: lastSeen,
    url: `https://www.roblox.com/games/${input.placeId}`,
  };

  try {
    await upsertGame(record);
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
    return;
  }

  sendJson(res, 200, { ok: true, placeId: input.placeId, last_seen: lastSeen });
}
