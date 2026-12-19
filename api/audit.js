import { runAudit } from '../src/engine/index.mjs';
import { extractClientIp, mapAuditErrorStatus, readJsonBody, sendJson, setCorsHeaders } from '../src/httpHelpers.mjs';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    setCorsHeaders(res);
    res.statusCode = 204;
    return res.end();
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed. Use GET or POST.' });
  }

  try {
    const reqUrl = new URL(req.url, 'http://localhost');
    let target = reqUrl.searchParams.get('target') || '';
    let isTest = reqUrl.searchParams.get('test') === '1';

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      if (body.target !== undefined) target = body.target;
      if (body.test === true || body.test === '1') isTest = true;
    }

    const result = await runAudit(target, {
      visitorIp: extractClientIp(req),
      isTest
    });
    return sendJson(res, 200, result);
  } catch (err) {
    const status = mapAuditErrorStatus(err);
    return sendJson(res, status, { error: err?.message || 'Audit failed.' });
  }
}
