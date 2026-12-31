/**
 * Storage for game reports.
 *
 * Uses Upstash Redis over its REST API (also Vercel KV compatible env names).
 * One Redis hash holds every game keyed by place_id. No SDK is needed: plain
 * fetch works in Vercel serverless functions and in local tests.
 *
 * Env:
 *   UPSTASH_REDIS_REST_URL    (or KV_REST_API_URL)
 *   UPSTASH_REDIS_REST_TOKEN  (or KV_REST_API_TOKEN)
 */

import { envValue } from './auth';

export const GAMES_KEY = 'cerulean:games';

export interface StoredGame {
  place_id: string;
  name: string;
  icon_url: string;
  player_count: number;
  category: string;
  description: string;
  server_id: string;
  last_seen: number;
  url: string;
}

export class StorageNotConfiguredError extends Error {
  constructor() {
    super('storage_not_configured');
    this.name = 'StorageNotConfiguredError';
  }
}

function storageConfig(): { url: string; token: string } | null {
  const url = (envValue('UPSTASH_REDIS_REST_URL') || envValue('KV_REST_API_URL') || '')
    .trim()
    .replace(/\/+$/, '');
  const token = (envValue('UPSTASH_REDIS_REST_TOKEN') || envValue('KV_REST_API_TOKEN') || '').trim();
  if (!url || !token) return null;
  return { url, token };
}

export function isStorageConfigured(): boolean {
  return storageConfig() !== null;
}

async function command(args: (string | number)[]): Promise<unknown> {
  const config = storageConfig();
  if (!config) throw new StorageNotConfiguredError();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(config.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`storage_http_${response.status}`);
    const data = (await response.json()) as { result?: unknown; error?: string };
    if (data.error) throw new Error('storage_error');
    return data.result;
  } finally {
    clearTimeout(timer);
  }
}

function parseStored(raw: unknown): StoredGame | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredGame>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.place_id !== 'string' || !/^\d{1,30}$/.test(parsed.place_id)) return null;
    if (typeof parsed.name !== 'string') return null;
    const players = Number(parsed.player_count);
    const lastSeen = Number(parsed.last_seen);
    if (!Number.isFinite(players) || !Number.isFinite(lastSeen)) return null;
    return {
      place_id: parsed.place_id,
      name: parsed.name,
      icon_url: typeof parsed.icon_url === 'string' ? parsed.icon_url : '',
      player_count: Math.max(0, Math.trunc(players)),
      category: typeof parsed.category === 'string' ? parsed.category : 'Game',
      description: typeof parsed.description === 'string' ? parsed.description : '',
      server_id: typeof parsed.server_id === 'string' ? parsed.server_id : '',
      last_seen: Math.trunc(lastSeen),
      url:
        typeof parsed.url === 'string' && parsed.url
          ? parsed.url
          : `https://www.roblox.com/games/${parsed.place_id}`,
    };
  } catch {
    return null;
  }
}

export async function upsertGame(game: StoredGame): Promise<void> {
  await command(['HSET', GAMES_KEY, game.place_id, JSON.stringify(game)]);
}

export async function getGame(placeId: string): Promise<StoredGame | null> {
  const result = await command(['HGET', GAMES_KEY, placeId]);
  return parseStored(result);
}

export async function getAllGames(): Promise<StoredGame[]> {
  const result = await command(['HGETALL', GAMES_KEY]);
  if (!Array.isArray(result)) return [];
  const games: StoredGame[] = [];
  for (let i = 1; i < result.length; i += 2) {
    const parsed = parseStored(result[i]);
    if (parsed) games.push(parsed);
  }
  return games;
}
