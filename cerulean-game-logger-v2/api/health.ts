import {
  applySecurityHeaders,
  sendText,
  type ApiRequest,
  type ApiResponse,
} from '../src/auth';

export default function handler(req: ApiRequest, res: ApiResponse): void {
  applySecurityHeaders(res);
  const method = (req.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendText(res, 405, 'method not allowed');
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  sendText(res, 200, 'ok');
}
