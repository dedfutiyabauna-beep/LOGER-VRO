import {
  applySecurityHeaders,
  type ApiRequest,
  type ApiResponse,
} from '../src/auth';

const PAGE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Cerulean Game Logger</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      color: #0b2a5b;
      background: linear-gradient(160deg, #dff3ff 0%, #7dd3fc 45%, #2563eb 100%);
      padding: 24px;
    }
    main {
      width: min(560px, 100%);
      background: rgba(255, 255, 255, 0.92);
      border: 1px solid rgba(37, 99, 235, 0.18);
      border-radius: 18px;
      padding: 40px 32px;
      text-align: center;
      box-shadow: 0 18px 50px rgba(11, 42, 91, 0.22);
    }
    h1 { margin: 0 0 12px; font-size: 2.4rem; letter-spacing: -0.02em; }
    p { margin: 0; color: #334e7a; line-height: 1.5; }
    .tag {
      display: inline-block;
      margin-bottom: 18px;
      padding: 5px 12px;
      border-radius: 999px;
      background: #e0f2fe;
      color: #1d4ed8;
      font-size: 0.8rem;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
  </style>
</head>
<body>
  <main>
    <div class="tag">Cerulean Game Logger</div>
    <h1>Hello World</h1>
    <p>Setup checks passed. This site is running.</p>
  </main>
</body>
</html>
`;

export default function handler(req: ApiRequest, res: ApiResponse): void {
  applySecurityHeaders(res);
  const method = (req.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.statusCode = 405;
    res.end('method not allowed');
    return;
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  );
  res.statusCode = 200;
  res.end(method === 'HEAD' ? undefined : PAGE);
}
