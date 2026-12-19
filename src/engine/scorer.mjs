// 四大核心维度定义
export const PILLAR_META = {
  reachability: { label: 'Reachability & Speed', maxWeight: 25 },
  social: { label: 'Social & Discoverability', maxWeight: 25 },
  security: { label: 'Security & Hygiene', maxWeight: 25 },
  ux: { label: 'UX & Polish', maxWeight: 25 }
};

// 可一键复制的修复代码片段模板
const SNIPPET_CATALOG = {
  og_meta: {
    id: 'og_meta',
    title: 'Add OpenGraph + Twitter Preview Meta Tags',
    code: `<meta name="description" content="One-sentence pitch of what your product does and who it helps." />
<meta property="og:type" content="website" />
<meta property="og:title" content="Your Product Name — Clear Tagline" />
<meta property="og:description" content="One-sentence pitch of what your product does." />
<meta property="og:image" content="https://yourdomain.com/og-cover.png" />
<meta name="twitter:card" content="summary_large_image" />`
  },
  viewport_meta: {
    id: 'viewport_meta',
    title: 'Add Mobile Viewport Meta Tag',
    code: `<meta name="viewport" content="width=device-width, initial-scale=1.0" />`
  },
  robots_txt: {
    id: 'robots_txt',
    title: 'Create /robots.txt',
    code: `User-agent: *
Allow: /
Sitemap: https://yourdomain.com/sitemap.xml`
  },
  gitignore_env: {
    id: 'gitignore_env',
    title: 'Protect Secrets in .gitignore',
    code: `node_modules/
.env
.env.local
.env.*.local
*.pem
*.key`
  },
  readme_launch: {
    id: 'readme_launch',
    title: 'Launch-Ready README Section',
    code: `## Quickstart

\`\`\`bash
git clone https://github.com/you/your-project
cd your-project
npm install && npm start
\`\`\`

## Live Demo
- Live URL: https://your-live-demo.vercel.app`
  }
};

// 按四维度计算 0-100 总分与分项得分
export function scoreAuditChecks(checks) {
  const buckets = {
    reachability: [],
    social: [],
    security: [],
    ux: []
  };

  for (const check of checks) {
    if (buckets[check.category]) {
      buckets[check.category].push(check);
    }
  }

  const pillars = {};
  let weightedTotal = 0;

  for (const [key, meta] of Object.entries(PILLAR_META)) {
    const items = buckets[key];
    let ratio = 1;
    if (items.length > 0) {
      const sum = items.reduce((acc, item) => {
        if (item.status === 'pass') return acc + 1;
        if (item.status === 'warn') return acc + 0.5;
        return acc;
      }, 0);
      ratio = sum / items.length;
    }
    const pillarScore = Math.round(ratio * 100);
    pillars[key] = {
      key,
      label: meta.label,
      score: pillarScore,
      passed: items.filter((i) => i.status === 'pass').length,
      warned: items.filter((i) => i.status === 'warn').length,
      failed: items.filter((i) => i.status === 'fail').length,
      total: items.length
    };
    weightedTotal += ratio * meta.maxWeight;
  }

  // 若存在明确泄露的密钥（HTML、JS Bundle 或仓库根目录），总分封顶 55，强制归入 Coal Alert
  const secretCheckIds = new Set([
    'exposed_secrets',
    'js_bundle_secrets',
    'repo_secrets_files',
    'live_exposed_secrets',
    'live_js_bundle_secrets'
  ]);
  const hasSecretLeak = checks.some((c) => secretCheckIds.has(c.id) && c.status === 'fail');

  let score = Math.round(weightedTotal);
  const scoreCaps = [];
  if (hasSecretLeak && score > 55) {
    score = 55;
    scoreCaps.push('Capped at 55: leaked secret detected in page or JS bundle.');
  }
  // v2（@duc-34 反馈）：缺 meta description + og 标签的页面不能拿高分，
  // 占位页/空白页此前能到 79 分过于慷慨；双缺封顶 64，单缺封顶 74。
  const metaMissing = checks.some((c) => c.id === 'meta_description' && c.status === 'fail');
  const ogMissing = checks.some((c) => c.id === 'og_tags' && c.status === 'fail');
  if (metaMissing && ogMissing && score > 64) {
    score = 64;
    scoreCaps.push('Capped at 64: missing both meta description and OpenGraph tags — social shares will look broken. Copy the head patch below to fix.');
  } else if ((metaMissing || ogMissing) && score > 74) {
    score = 74;
    scoreCaps.push('Capped at 74: missing meta description or OpenGraph tags. Copy the head patch below to fix.');
  }

  let tier;
  if (score >= 85) {
    tier = {
      id: 'nice',
      label: 'Nice List — Ready to Ship',
      badge: 'Nice List 🎄',
      accent: '#22c55e'
    };
  } else if (score >= 65) {
    tier = {
      id: 'almost',
      label: 'Almost Wrapped — Quick Polish Needed',
      badge: 'Almost Wrapped 🎁',
      accent: '#eab308'
    };
  } else {
    tier = {
      id: 'coal',
      label: 'Coal Alert — Fix Launch Blockers First',
      badge: 'Coal Alert 🪨',
      accent: '#ef4444'
    };
  }

  // 根据失败/警告项提取不重复的修复代码片段
  const snippetIds = new Set();
  for (const c of checks) {
    if ((c.status === 'fail' || c.status === 'warn') && c.snippetId && SNIPPET_CATALOG[c.snippetId]) {
      snippetIds.add(c.snippetId);
    }
  }
  const snippets = Array.from(snippetIds).map((id) => SNIPPET_CATALOG[id]);

  // 汇总前三项最急需修复的问题
  const prioritized = [
    ...checks.filter((c) => c.status === 'fail'),
    ...checks.filter((c) => c.status === 'warn')
  ];
  const topIssues = [...scoreCaps, ...prioritized.map((c) => `${c.label}: ${c.detail}`)].slice(0, 3);

  return {
    score,
    scoreCaps,
    tier,
    pillars,
    snippets,
    topIssues,
    counts: {
      pass: checks.filter((c) => c.status === 'pass').length,
      warn: checks.filter((c) => c.status === 'warn').length,
      fail: checks.filter((c) => c.status === 'fail').length,
      total: checks.length
    }
  };
}

function escapeHtmlAttr(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// 生成可直接复制进代码库的 <head> 修复补丁与 GitHub Issue 检查清单
export function buildActionableArtifacts({
  displayTarget,
  normalizedUrl,
  socialPreview,
  checks,
  score,
  tier
}) {
  const titleVal = escapeHtmlAttr(socialPreview?.title || `${displayTarget} — Launch-Ready Product`);
  const descVal = escapeHtmlAttr(
    socialPreview?.description || 'TODO: Add a clear 1-sentence description of what your product does and who it helps.'
  );
  const urlVal = escapeHtmlAttr(socialPreview?.url || normalizedUrl);
  const imageVal = escapeHtmlAttr(
    socialPreview?.imageReachable && socialPreview?.image
      ? socialPreview.image
      : `${(socialPreview?.url || normalizedUrl).replace(/\/+$/, '')}/og-cover.png`
  );

  const headPatch = [
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    `<title>${titleVal}</title>`,
    `<meta name="description" content="${descVal}" />`,
    '<meta property="og:type" content="website" />',
    `<meta property="og:url" content="${urlVal}" />`,
    `<meta property="og:title" content="${titleVal}" />`,
    `<meta property="og:description" content="${descVal}" />`,
    `<meta property="og:image" content="${imageVal}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${titleVal}" />`,
    `<meta name="twitter:description" content="${descVal}" />`,
    `<meta name="twitter:image" content="${imageVal}" />`
  ].join('\n');

  const blockers = checks.filter((c) => c.status === 'fail');
  const polish = checks.filter((c) => c.status === 'warn');

  const issueLines = [
    `## Pre-Launch Audit: \`${displayTarget}\` (${score}/100 · ${tier.badge})`,
    '',
    'Generated by [ShipCheck](https://github.com) pre-launch audit.',
    ''
  ];

  if (blockers.length > 0) {
    issueLines.push('### Launch Blockers (Fix Before Posting)');
    for (const item of blockers) {
      issueLines.push(`- [ ] **${item.label}** — ${item.detail}`);
    }
    issueLines.push('');
  }

  if (polish.length > 0) {
    issueLines.push('### Polish & Conversion Improvements');
    for (const item of polish) {
      issueLines.push(`- [ ] **${item.label}** — ${item.detail}`);
    }
    issueLines.push('');
  }

  if (blockers.length === 0 && polish.length === 0) {
    issueLines.push('- [x] All automated launch checks passed!');
  }

  return {
    headPatch,
    githubIssueChecklist: issueLines.join('\n')
  };
}
