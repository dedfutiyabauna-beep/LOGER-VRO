/**
 * Game Logger request helpers: env, keys, CORS, rate limit, response headers.
 *
 * Keys are compared in constant time by hashing both values with SHA-256 and
 * comparing the fixed-size digests byte by byte without early exit.
 */

declare const process: { env: Record<string, string | undefined> };

export interface ApiRequest {
  method?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface ApiResponse {
  statusCode: number;
  setHeader(name: string, value: string | string[]): void;
  end(body?: string): void;
}

export function envValue(name: string): string | undefined {
  const value = process.env[name];
  return typeof value === 'string' ? value : undefined;
}

export function header(req: ApiRequest, name: string): string {
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(req.headers ?? {})) {
    if (key.toLowerCase() !== wanted || value === undefined) continue;
    return Array.isArray(value) ? value[0] ?? '' : value;
  }
  return '';
}

export function queryValue(req: ApiRequest, name: string): string {
  const value = req.query?.[name];
  if (Array.isArray(value)) return value[0] ?? '';
  if (typeof value === 'string') return value;
  return '';
}

export function clientIp(req: ApiRequest): string {
  // Vercel sets these headers on the edge. Prefer them over a client-supplied
  // X-Forwarded-For chain so the rate-limit key is harder to spoof.
  const platformCandidates = [
    header(req, 'x-vercel-forwarded-for'),
    header(req, 'x-real-ip'),
    header(req, 'x-forwarded-for'),
  ];
  for (const candidate of platformCandidates) {
    const first = candidate.split(',')[0].trim().slice(0, 64);
    if (first) return first;
  }
  return 'unknown';
}

/* ------------------------------------------------------------ security */

export function applySecurityHeaders(res: ApiResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
}

export function sendJson(res: ApiResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

export function sendText(res: ApiResponse, status: number, text: string): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end(text);
}

function normalizeOrigin(value: string): string {
  return value.trim().replace(/\/+$/, '').toLowerCase();
}

function allowedOriginList(): string[] {
  const raw = envValue('ALLOWED_ORIGINS') ?? '';
  return raw
    .split(',')
    .map(normalizeOrigin)
    .filter((item) => item.length > 0 && item !== '*');
}

export interface CorsResult {
  allowed: boolean;
  preflight: boolean;
}

/**
 * Server-to-server calls have no Origin header and are always allowed.
 * Browser calls are allowed only from origins listed in ALLOWED_ORIGINS.
 * A wildcard "*" is ignored.
 */
export function handleCors(req: ApiRequest, res: ApiResponse): CorsResult {
  const origin = header(req, 'origin').trim().replace(/\/+$/, '');
  const method = (req.method ?? 'GET').toUpperCase();
  if (!origin) return { allowed: true, preflight: false };
  const allowed = allowedOriginList().includes(normalizeOrigin(origin));
  if (!allowed) return { allowed: false, preflight: false };
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Logger-Key');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '600');
  if (method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return { allowed: true, preflight: true };
  }
  return { allowed: true, preflight: false };
}

/* ----------------------------------------------------------------- keys */

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

async function sha256(value: string): Promise<string> {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return toHex(digest);
}

/** Constant-time comparison of two secrets. Empty expected never matches. */
export async function secretEquals(provided: string, expected: string): Promise<boolean> {
  if (!provided || !expected) return false;
  const [a, b] = await Promise.all([sha256(provided), sha256(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function keyMatches(req: ApiRequest, expected: string): Promise<boolean> {
  const provided = header(req, 'x-logger-key').trim();
  return secretEquals(provided, expected);
}

/* ----------------------------------------------------------- rate limit */

interface Bucket {
  hits: number;
  resetAt: number;
}

const MAX_BUCKETS = 5000;
const buckets = new Map<string, Bucket>();

export interface RateResult {
  ok: boolean;
  retryAfter: number;
}

/**
 * Per-instance sliding-window counter. Serverless instances are short lived,
 * so this is a best-effort abuse guard in front of the key check.
 */
export function rateLimit(req: ApiRequest, name: string, limit = 120, windowMs = 60_000): RateResult {
  const now = Date.now();
  if (buckets.size > 1000) {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }
  const bucketKey = `${name}:${clientIp(req)}`;
  const retryAfter = Math.max(1, Math.ceil(windowMs / 1000));
  const existing = buckets.get(bucketKey);
  if (existing && existing.resetAt > now) {
    existing.hits += 1;
    return { ok: existing.hits <= limit, retryAfter: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
  }
  if (buckets.size >= MAX_BUCKETS) {
    // Table is full of live buckets: fail closed.
    return { ok: false, retryAfter };
  }
  buckets.set(bucketKey, { hits: 1, resetAt: now + windowMs });
  return { ok: true, retryAfter };
}

export function sendRateLimited(res: ApiResponse, retryAfter: number): void {
  res.setHeader('Retry-After', String(retryAfter));
  sendJson(res, 429, { ok: false, error: 'rate_limited', message: 'Too many requests. Try again shortly.' });
}
