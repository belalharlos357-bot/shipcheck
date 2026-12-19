import { runAudit } from '../src/engine/index.mjs';
import { renderLaunchCardSvg } from '../src/engine/cardSvg.mjs';
import { mapAuditErrorStatus, sendJson, sendSvg, setCorsHeaders } from '../src/httpHelpers.mjs';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    setCorsHeaders(res);
    res.statusCode = 204;
    return res.end();
  }

  const reqUrl = new URL(req.url, 'http://localhost');
  const target = reqUrl.searchParams.get('target');

  // 若直接传入静态渲染参数，支持无状态快速出图
  if (!target) {
    const score = Number(reqUrl.searchParams.get('score') || 88);
    const title = reqUrl.searchParams.get('title') || 'your-project.com';
    const svg = renderLaunchCardSvg({
      displayTarget: title,
      score,
      tier: {
        label: score >= 85 ? 'Nice List — Ready to Ship' : score >= 65 ? 'Almost Wrapped' : 'Coal Alert',
        accent: score >= 85 ? '#22c55e' : score >= 65 ? '#eab308' : '#ef4444'
      },
      pillars: {
        reachability: { score },
        social: { score },
        security: { score },
        ux: { score }
      },
      topIssues: ['Run a live audit at ShipCheck to inspect your own site or repo!']
    });
    return sendSvg(res, 200, svg);
  }

  try {
    const result = await runAudit(target, {
      skipLlm: true,
      recordStats: false
    });
    return sendSvg(res, 200, result.cardSvg);
  } catch (err) {
    return sendJson(res, mapAuditErrorStatus(err), { error: err?.message || 'Could not generate card.' });
  }
}
