// 严格 XML 转义，防止 SVG 注入 / XSS
export function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncate(str, maxLen) {
  const s = String(str ?? '').trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(0, maxLen - 1))}…`;
}

// 生成可分享的 1200x630 圣诞主题 "Naughty or Nice Launch Card" SVG
export function renderLaunchCardSvg(audit) {
  const target = escapeXml(truncate(audit.displayTarget || 'your-project.com', 44));
  const score = Math.max(0, Math.min(100, Number(audit.score ?? 0)));
  const tierLabel = escapeXml(truncate(audit.tier?.label || 'Launch Audit', 44));
  const accent = /^#[0-9a-fA-F]{6}$/.test(audit.tier?.accent || '') ? audit.tier.accent : '#22c55e';
  const verdict = escapeXml(truncate(audit.review?.verdict || 'Pre-launch readiness check complete.', 120));
  const providerTag = escapeXml(truncate(audit.review?.provider || 'ShipCheck', 32));

  const pillarList = [
    { name: 'Reachability', score: audit.pillars?.reachability?.score ?? 0 },
    { name: 'Social & SEO', score: audit.pillars?.social?.score ?? 0 },
    { name: 'Security', score: audit.pillars?.security?.score ?? 0 },
    { name: 'UX & Polish', score: audit.pillars?.ux?.score ?? 0 }
  ];

  const findings = (audit.review?.topFixes && audit.review.topFixes.length > 0
    ? audit.review.topFixes
    : audit.topIssues || ['All major launch checks passed!']
  ).slice(0, 3);

  const ringRadius = 78;
  const circumference = 2 * Math.PI * ringRadius;
  const dashOffset = circumference * (1 - score / 100);

  const pillarRows = pillarList
    .map((p, idx) => {
      const y = 250 + idx * 54;
      const barWidth = Math.round((Math.max(0, Math.min(100, p.score)) / 100) * 290);
      return `
    <g transform="translate(80, ${y})">
      <text x="0" y="16" fill="#cbd5e1" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="18" font-weight="600">${escapeXml(p.name)}</text>
      <text x="415" y="16" text-anchor="end" fill="#f8fafc" font-family="ui-monospace, SFMono-Regular, monospace" font-size="18" font-weight="700">${p.score}</text>
      <rect x="125" y="24" width="290" height="10" rx="5" fill="#1e3a30" />
      <rect x="125" y="24" width="${barWidth}" height="10" rx="5" fill="${accent}" />
    </g>`;
    })
    .join('\n');

  const findingRows = findings
    .map((item, idx) => {
      const y = 372 + idx * 44;
      return `
    <g transform="translate(560, ${y})">
      <circle cx="10" cy="-6" r="5" fill="${accent}" />
      <text x="26" y="0" fill="#e2e8f0" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="18">${escapeXml(truncate(item, 58))}</text>
    </g>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="ShipCheck Launch Card for ${target}">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#07130f" />
      <stop offset="100%" stop-color="#0f261e" />
    </linearGradient>
  </defs>

  <rect width="1200" height="630" fill="url(#bgGrad)" />
  <rect x="24" y="24" width="1152" height="582" rx="24" fill="#0d1d17" stroke="#23473a" stroke-width="2" />

  <!-- 顶部标题栏 -->
  <text x="80" y="88" fill="#eab308" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="22" font-weight="700" letter-spacing="1.2">SHIPCHECK · SANTA AUDIT REPORT</text>
  <rect x="875" y="58" width="245" height="40" rx="20" fill="#163127" stroke="${accent}" stroke-width="1.5" />
  <text x="997" y="84" text-anchor="middle" fill="${accent}" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="16" font-weight="700">${tierLabel}</text>

  <!-- 目标名称 -->
  <text x="80" y="150" fill="#ffffff" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="40" font-weight="800">${target}</text>
  <line x1="80" y1="184" x2="1120" y2="184" stroke="#1e3a30" stroke-width="2" />

  <!-- 左侧四维度得分条 -->
  <text x="80" y="224" fill="#94a3b8" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="16" font-weight="700" letter-spacing="1">PILLAR BREAKDOWN</text>
  ${pillarRows}

  <!-- 右上评分圆环与点评 -->
  <g transform="translate(650, 275)">
    <circle cx="0" cy="0" r="${ringRadius}" fill="none" stroke="#1e3a30" stroke-width="14" />
    <circle cx="0" cy="0" r="${ringRadius}" fill="none" stroke="${accent}" stroke-width="14"
      stroke-dasharray="${circumference.toFixed(2)}"
      stroke-dashoffset="${dashOffset.toFixed(2)}"
      stroke-linecap="round"
      transform="rotate(-90)" />
    <text x="0" y="12" text-anchor="middle" fill="#ffffff" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="48" font-weight="800">${score}</text>
    <text x="0" y="38" text-anchor="middle" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, monospace" font-size="14">/ 100</text>
  </g>

  <text x="765" y="238" fill="#94a3b8" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="16" font-weight="700" letter-spacing="1">SANTA VERDICT</text>
  <foreignObject x="765" y="250" width="350" height="90">
    <div xmlns="http://www.w3.org/1999/xhtml" style="color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif;font-size:17px;line-height:1.4;">
      ${verdict}
    </div>
  </foreignObject>

  <!-- 右下 Top Findings -->
  <text x="560" y="340" fill="#94a3b8" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="16" font-weight="700" letter-spacing="1">TOP ACTION ITEMS</text>
  ${findingRows}

  <!-- 底部栏 -->
  <line x1="80" y1="532" x2="1120" y2="532" stroke="#1e3a30" stroke-width="2" />
  <text x="80" y="572" fill="#94a3b8" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="17">Built for Merry Shipmas · Fetch.ai ASI:One + ${providerTag}</text>
  <text x="1120" y="572" text-anchor="end" fill="#eab308" font-family="ui-monospace, SFMono-Regular, monospace" font-size="17" font-weight="700">shipcheck.app</text>
</svg>`;
}
