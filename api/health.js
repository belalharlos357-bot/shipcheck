import { sendJson } from '../src/httpHelpers.mjs';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  return sendJson(res, 200, {
    ok: true,
    service: 'ShipCheck (SantaAudit)',
    version: '0.3.0',
    llmConfigured: Boolean(process.env.NEBIUS_API_KEY || process.env.OPENAI_API_KEY),
    provider: process.env.NEBIUS_API_KEY ? 'Nebius Token Factory' : process.env.OPENAI_API_KEY ? 'OpenAI' : 'Deterministic Engine'
  });
}
