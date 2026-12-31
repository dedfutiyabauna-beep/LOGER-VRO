/**
 * Strict validation for POST /api/report payloads.
 */

export interface ReportInput {
  placeId: string;
  name: string;
  icon: string;
  players: number;
  category: string;
  description: string;
  serverId: string;
}

export type ValidateResult =
  | { ok: true; value: ReportInput }
  | { ok: false; error: string; message: string };

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validHttpsUrl(value: string): boolean {
  if (value.length === 0 || value.length > 300) return false;
  if (!/^https:\/\//i.test(value)) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function validateReport(body: unknown): ValidateResult {
  if (!isPlainObject(body)) {
    return { ok: false, error: 'invalid_body', message: 'Send a JSON object.' };
  }

  const rawPlace = body.placeId;
  if (typeof rawPlace !== 'string' || !/^\d{1,30}$/.test(rawPlace)) {
    return { ok: false, error: 'invalid_place_id', message: 'placeId must be digits only.' };
  }

  const rawName = body.name;
  if (typeof rawName !== 'string') {
    return { ok: false, error: 'invalid_name', message: 'name must be a string.' };
  }
  const name = rawName.trim();
  if (name.length < 1 || name.length > 80 || CONTROL_CHARS.test(name)) {
    return { ok: false, error: 'invalid_name', message: 'name must be 1 to 80 characters.' };
  }

  let icon = '';
  if (body.icon !== undefined && body.icon !== null && body.icon !== '') {
    if (typeof body.icon !== 'string') {
      return { ok: false, error: 'invalid_icon', message: 'icon must be an https URL.' };
    }
    icon = body.icon.trim();
    if (!validHttpsUrl(icon)) {
      return { ok: false, error: 'invalid_icon', message: 'icon must be an https URL of at most 300 characters.' };
    }
  }

  const rawPlayers = body.players;
  if (
    typeof rawPlayers !== 'number' ||
    !Number.isInteger(rawPlayers) ||
    rawPlayers < 0 ||
    rawPlayers > 100000
  ) {
    return { ok: false, error: 'invalid_players', message: 'players must be an integer from 0 to 100000.' };
  }
  const players = rawPlayers;

  let category = 'Game';
  if (body.category !== undefined && body.category !== null && body.category !== '') {
    if (typeof body.category !== 'string') {
      return { ok: false, error: 'invalid_category', message: 'category must be a string.' };
    }
    category = body.category.trim();
    if (category.length < 1 || category.length > 24 || CONTROL_CHARS.test(category)) {
      return { ok: false, error: 'invalid_category', message: 'category must be 1 to 24 characters.' };
    }
  }

  let description = '';
  if (body.description !== undefined && body.description !== null) {
    if (typeof body.description !== 'string') {
      return { ok: false, error: 'invalid_description', message: 'description must be a string.' };
    }
    description = body.description.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim();
    if (description.length > 200) {
      return { ok: false, error: 'invalid_description', message: 'description must be 200 characters or fewer.' };
    }
  }

  let serverId = '';
  if (body.serverId !== undefined && body.serverId !== null && body.serverId !== '') {
    if (typeof body.serverId !== 'string') {
      return { ok: false, error: 'invalid_server_id', message: 'serverId must be a string.' };
    }
    serverId = body.serverId.trim();
    if (serverId.length > 64 || CONTROL_CHARS.test(serverId)) {
      return { ok: false, error: 'invalid_server_id', message: 'serverId must be 64 characters or fewer.' };
    }
  }

  return {
    ok: true,
    value: { placeId: rawPlace, name, icon, players, category, description, serverId },
  };
}
