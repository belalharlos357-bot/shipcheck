import { getAuditStats } from '../src/engine/stats.mjs';
import { sendJson, setCorsHeaders } from '../src/httpHelpers.mjs';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    setCorsHeaders(res);
    res.statusCode = 204;
    return res.end();
  }
  const stats = await getAuditStats();
  return sendJson(res, 200, stats);
}
