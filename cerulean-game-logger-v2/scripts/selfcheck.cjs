'use strict';

/**
 * Local self-check used by setup.py.
 *
 * Uses a small in-memory mock of the Upstash Redis REST API, starts the local
 * server on a random port, calls every public route and checks the results.
 * Exit code 0 means all checks passed.
 */

const http = require('node:http');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const BUILD_DIR = path.resolve(ROOT, process.env.LOGGER_BUILD_DIR || '.setup-build');

const WRITE_KEY = 'selfcheck-write-key-4c0ffee4c0ffee4c0ffee4c0ffee4c0ffee4c0ffee4c0ffee';
const READ_KEY = 'selfcheck-read-key-9a11ce9a11ce9a11ce9a11ce9a11ce9a11ce9a11ce9a11ce';
const ALLOWED_ORIGIN = 'https://panel.example';

function startMockRedis() {
  const hash = new Map();
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let data = '';
      req.on('data', (chunk) => { data += chunk; });
      req.on('end', () => {
        res.setHeader('Content-Type', 'application/json');
        try {
          const args = JSON.parse(data);
          if (!Array.isArray(args)) throw new Error('bad command');
          const cmd = String(args[0] || '').toUpperCase();
          const key = String(args[1] || '');
          let result = null;
          if (cmd === 'HSET') {
            if (!hash.has(key)) hash.set(key, new Map());
            hash.get(key).set(String(args[2]), String(args[3]));
            result = 1;
          } else if (cmd === 'HGET') {
            const bucket = hash.get(key);
            result = bucket && bucket.has(String(args[2])) ? bucket.get(String(args[2])) : null;
          } else if (cmd === 'HGETALL') {
            const bucket = hash.get(key);
            const flat = [];
            if (bucket) {
              for (const [field, value] of bucket.entries()) flat.push(field, value);
            }
            result = flat;
          } else {
            throw new Error(`unsupported command ${cmd}`);
          }
          res.end(JSON.stringify({ result }));
        } catch (err) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: String(err && err.message ? err.message : err) }));
        }
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function main() {
  const redis = await startMockRedis();
  const redisPort = redis.address().port;

  process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${redisPort}`;
  process.env.UPSTASH_REDIS_REST_TOKEN = 'selfcheck-storage-token';
  process.env.GAME_LOGGER_WRITE_KEY = WRITE_KEY;
  process.env.GAME_LOGGER_READ_KEY = READ_KEY;
  process.env.ALLOWED_ORIGINS = ALLOWED_ORIGIN;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;

  const { createLocalServer } = require('./local-server.cjs');
  const server = createLocalServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  const results = [];
  async function check(name, fn) {
    try {
      await fn();
      results.push({ name, ok: true });
    } catch (err) {
      results.push({ name, ok: false, error: String(err && err.message ? err.message : err) });
    }
  }
  function expect(condition, message) {
    if (!condition) throw new Error(message);
  }

  await check('GET / shows Hello World', async () => {
    const res = await fetch(`${base}/`);
    const text = await res.text();
    expect(res.status === 200, `status ${res.status}`);
    expect((res.headers.get('content-type') || '').includes('text/html'), 'not html');
    expect(text.includes('Hello World'), 'missing Hello World');
    expect(res.headers.get('cache-control') === 'no-store', 'missing cache-control');
    expect(res.headers.get('x-content-type-options') === 'nosniff', 'missing nosniff');
  });

  await check('HEAD / works', async () => {
    const res = await fetch(`${base}/`, { method: 'HEAD' });
    const text = await res.text();
    expect(res.status === 200, `status ${res.status}`);
    expect(text === '', 'HEAD must have no body');
    expect((res.headers.get('content-type') || '').includes('text/html'), 'not html');
  });

  await check('POST / is rejected', async () => {
    const res = await fetch(`${base}/`, { method: 'POST' });
    expect(res.status === 405, `status ${res.status}`);
  });

  await check('GET /health returns ok', async () => {
    const res = await fetch(`${base}/health`);
    expect(res.status === 200, `status ${res.status}`);
    expect((await res.text()) === 'ok', 'body is not ok');
  });

  await check('POST /api/report without key is 401', async () => {
    const res = await fetch(`${base}/api/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ placeId: '155615604', name: 'Test Game', players: 1 }),
    });
    expect(res.status === 401, `status ${res.status}`);
  });

  await check('POST /api/report with wrong key is 401', async () => {
    const res = await fetch(`${base}/api/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Logger-Key': READ_KEY },
      body: JSON.stringify({ placeId: '155615604', name: 'Test Game', players: 1 }),
    });
    expect(res.status === 401, `status ${res.status}`);
  });

  await check('POST /api/report stores a valid game', async () => {
    const res = await fetch(`${base}/api/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Logger-Key': WRITE_KEY },
      body: JSON.stringify({
        placeId: '155615604',
        name: 'Natural Disaster Survival',
        players: 1240,
        category: 'survival',
        description: 'Quickly, run around in circles!',
      }),
    });
    const body = await res.json();
    expect(res.status === 200, `status ${res.status}`);
    expect(body.ok === true && body.placeId === '155615604', 'bad response body');
  });

  await check('POST /api/report rejects invalid JSON', async () => {
    const res = await fetch(`${base}/api/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Logger-Key': WRITE_KEY },
      body: '{not json',
    });
    expect(res.status === 400, `status ${res.status}`);
  });

  await check('POST /api/report rejects a large body', async () => {
    const res = await fetch(`${base}/api/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Logger-Key': WRITE_KEY },
      body: JSON.stringify({ placeId: '1', name: 'x'.repeat(5000), players: 1 }),
    });
    expect(res.status === 413, `status ${res.status}`);
  });

  await check('GET /api/games returns the stored game', async () => {
    const res = await fetch(`${base}/api/games?include_stale=1`, {
      headers: { 'X-Logger-Key': READ_KEY },
    });
    const body = await res.json();
    expect(res.status === 200, `status ${res.status}`);
    expect(body.ok === true && Array.isArray(body.games), 'bad response body');
    const game = body.games.find((item) => item.placeId === '155615604');
    expect(Boolean(game), 'stored game not found');
    expect(game.name === 'Natural Disaster Survival', 'wrong game name');
    expect(game.players === 1240, 'wrong player count');
  });

  await check('GET /api/games without key is 401', async () => {
    const res = await fetch(`${base}/api/games`);
    expect(res.status === 401, `status ${res.status}`);
  });

  await check('GET /api/games/:placeId returns one game', async () => {
    const res = await fetch(`${base}/api/games/155615604`, {
      headers: { 'X-Logger-Key': READ_KEY },
    });
    const body = await res.json();
    expect(res.status === 200, `status ${res.status}`);
    expect(body.ok === true && body.game && body.game.placeId === '155615604', 'bad response body');
  });

  await check('GET /api/games rejects a bad place id', async () => {
    const res = await fetch(`${base}/api/games/not-a-number`, {
      headers: { 'X-Logger-Key': READ_KEY },
    });
    expect(res.status === 400, `status ${res.status}`);
  });

  await check('CORS blocks an unknown origin', async () => {
    const res = await fetch(`${base}/api/games`, {
      headers: { 'X-Logger-Key': READ_KEY, Origin: 'https://evil.example' },
    });
    expect(res.status === 403, `status ${res.status}`);
  });

  await check('CORS allows a listed origin', async () => {
    const res = await fetch(`${base}/api/games?include_stale=1`, {
      headers: { 'X-Logger-Key': READ_KEY, Origin: ALLOWED_ORIGIN },
    });
    expect(res.status === 200, `status ${res.status}`);
    expect(res.headers.get('access-control-allow-origin') === ALLOWED_ORIGIN, 'missing CORS header');
  });

  await check('Unknown paths return 404', async () => {
    const res = await fetch(`${base}/src/auth.ts`);
    expect(res.status === 404, `status ${res.status}`);
  });

  await new Promise((resolve) => server.close(resolve));
  await new Promise((resolve) => redis.close(resolve));

  const failed = results.filter((item) => !item.ok);
  for (const item of results) {
    console.log(`  ${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : ` (${item.error})`}`);
  }
  console.log(`Self-check: ${results.length - failed.length}/${results.length} passed`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(`Self-check failed to run: ${err && err.message ? err.message : err}`);
  process.exitCode = 1;
});
