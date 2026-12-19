// 从请求头或连接提取访客 IP（仅用于单向哈希统计去重）
export function extractClientIp(req) {
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'anon';
}

export function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

export function sendJson(res, statusCode, data) {
  setCorsHeaders(res);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

export function sendSvg(res, statusCode, svg) {
  setCorsHeaders(res);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=120');
  res.end(svg);
}

// 读取请求体 JSON，限制体积防止滥用
export async function readJsonBody(req, maxBytes = 16 * 1024) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error('Request payload too large.');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('Invalid JSON request body.');
  }
}

export function mapAuditErrorStatus(err) {
  const msg = String(err?.message || '');
  if (
    msg.includes('Invalid') ||
    msg.includes('Unsupported protocol') ||
    msg.includes('blocked') ||
    msg.includes('required') ||
    msg.includes('private or reserved') ||
    msg.includes('resolve domain') ||
    msg.includes('not found') ||
    msg.includes('must be a string') ||
    msg.includes('Please enter')
  ) {
    return 400;
  }
  return 500;
}
