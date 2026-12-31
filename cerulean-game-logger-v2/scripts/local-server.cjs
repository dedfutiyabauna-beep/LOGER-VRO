'use strict';

/**
 * Local HTTP server that runs the same compiled API handlers as Vercel.
 *
 *   node scripts/local-server.cjs
 *
 * It loads .env from the project root (existing env values win), maps the
 * Vercel rewrites and listens on PORT (default 3000).
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const BUILD_DIR = path.resolve(ROOT, process.env.LOGGER_BUILD_DIR || '.setup-build');

function loadEnvFile() {
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const name = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[name] === undefined) process.env[name] = value;
  }
}

function loadHandler(name) {
  const mod = require(path.join(BUILD_DIR, 'api', `${name}.js`));
  return typeof mod.default === 'function' ? mod.default : mod;
}

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function createLocalServer() {
  loadEnvFile();
  if (!fs.existsSync(path.join(BUILD_DIR, 'api', 'index.js'))) {
    throw new Error(
      `Compiled files not found in ${BUILD_DIR}. Run "python3 setup.py" first (or "python setup.py --serve").`,
    );
  }
  const handlers = {
    index: loadHandler('index'),
    health: loadHandler('health'),
    report: loadHandler('report'),
    games: loadHandler('games'),
  };

  return http.createServer((nodeReq, nodeRes) => {
    const chunks = [];
    nodeReq.on('data', (chunk) => chunks.push(chunk));
    nodeReq.on('end', () => {
      let url;
      try {
        url = new URL(nodeReq.url || '/', 'http://localhost');
      } catch {
        sendJson(nodeRes, 400, { ok: false, error: 'bad_request' });
        return;
      }

      const query = {};
      for (const [key, value] of url.searchParams.entries()) {
        if (query[key] === undefined) query[key] = value;
      }

      let handlerName = '';
      let route = url.pathname.replace(/\/+$/, '') || '/';

      if (route === '/' || route === '/api/index') {
        handlerName = 'index';
      } else if (route === '/health' || route === '/api/health') {
        handlerName = 'health';
      } else if (route === '/api/report') {
        handlerName = 'report';
      } else if (route === '/api/games') {
        handlerName = 'games';
      } else {
        const match = route.match(/^\/api\/games\/([^/]+)$/);
        if (match) {
          handlerName = 'games';
          try {
            query.placeId = decodeURIComponent(match[1]);
          } catch {
            query.placeId = match[1];
          }
          route = '/api/games';
        }
      }

      if (!handlerName) {
        securityHeaders(nodeRes);
        sendJson(nodeRes, 404, { ok: false, error: 'not_found' });
        return;
      }

      const rawBody = Buffer.concat(chunks).toString('utf8');
      const headers = {};
      for (const [key, value] of Object.entries(nodeReq.headers)) headers[key] = value;

      const webReq = {
        method: nodeReq.method || 'GET',
        url: route + url.search,
        headers,
        query,
        body: rawBody.length > 0 ? rawBody : undefined,
      };

      const webRes = {
        statusCode: 200,
        headers: {},
        setHeader(name, value) {
          this.headers[String(name).toLowerCase()] = value;
        },
        end(body) {
          if (nodeRes.writableEnded) return;
          nodeRes.statusCode = this.statusCode;
          for (const [name, value] of Object.entries(this.headers)) {
            nodeRes.setHeader(name, value);
          }
          nodeRes.end(body === undefined ? undefined : String(body));
        },
      };

      Promise.resolve()
        .then(() => handlers[handlerName](webReq, webRes))
        .catch(() => {
          if (!nodeRes.writableEnded) {
            securityHeaders(nodeRes);
            sendJson(nodeRes, 500, { ok: false, error: 'internal_error' });
          }
        });
    });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';
  const server = createLocalServer();
  server.listen(port, host, () => {
    console.log(`Cerulean Game Logger site: http://localhost:${port}/  (shows Hello World)`);
    console.log(`Health check:               http://localhost:${port}/health`);
  });
}

module.exports = { createLocalServer };
