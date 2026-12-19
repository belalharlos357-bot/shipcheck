import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import healthHandler from './api/health.js';
import auditHandler from './api/audit.js';
import cardHandler from './api/card.js';
import statsHandler from './api/stats.js';
import { sendJson } from './src/httpHelpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon'
};

// 提供静态资源服务并防止路径穿越
async function serveStatic(pathname, res) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, relative);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    return sendJson(res, 403, { error: 'Forbidden' });
  }

  try {
    const content = await fs.readFile(resolved);
    const ext = path.extname(resolved).toLowerCase();
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    res.end(content);
  } catch {
    return sendJson(res, 404, { error: 'Not found' });
  }
}

export function createAppServer() {
  return http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    const pathname = parsedUrl.pathname;

    if (pathname === '/api/health') return healthHandler(req, res);
    if (pathname === '/api/audit') return auditHandler(req, res);
    if (pathname === '/api/card') return cardHandler(req, res);
    if (pathname === '/api/stats') return statsHandler(req, res);

    return serveStatic(pathname, res);
  });
}

// 仅作为主模块直接运行时启动监听，方便测试导入 createAppServer
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const server = createAppServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(`ShipCheck server listening on http://127.0.0.1:${port}`);
  });
}
