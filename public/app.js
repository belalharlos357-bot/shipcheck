const form = document.getElementById('auditForm');
const targetInput = document.getElementById('targetInput');
const submitBtn = document.getElementById('submitBtn');
const statusBanner = document.getElementById('statusBanner');
const resultsSection = document.getElementById('resultsSection');
const liveStatsPill = document.getElementById('liveStatsPill');

const resultTypeLabel = document.getElementById('resultTypeLabel');
const resultTargetTitle = document.getElementById('resultTargetTitle');
const tierBadge = document.getElementById('tierBadge');
const scoreNumber = document.getElementById('scoreNumber');
const providerTag = document.getElementById('providerTag');
const verdictText = document.getElementById('verdictText');
const pillarsGrid = document.getElementById('pillarsGrid');
const svgPreviewBox = document.getElementById('svgPreviewBox');
const launchHookPreview = document.getElementById('launchHookPreview');
const checksSummary = document.getElementById('checksSummary');
const checksList = document.getElementById('checksList');
const snippetsList = document.getElementById('snippetsList');
const downloadPngBtn = document.getElementById('downloadPngBtn');
const copyPostBtn = document.getElementById('copyPostBtn');
const socialSimulatorCard = document.getElementById('socialSimulatorCard');
const socialWarnings = document.getElementById('socialWarnings');
const socialPreviewStage = document.getElementById('socialPreviewStage');
const copyHeadPatchBtn = document.getElementById('copyHeadPatchBtn');
const copyIssueBtn = document.getElementById('copyIssueBtn');

let latestAudit = null;
let activePlatform = 'x';

function setStatus(message, isError = false) {
  if (!message) {
    statusBanner.classList.add('hidden');
    statusBanner.textContent = '';
    return;
  }
  statusBanner.textContent = message;
  statusBanner.classList.toggle('error', isError);
  statusBanner.classList.remove('hidden');
}

async function refreshStats() {
  try {
    const res = await fetch('/api/stats');
    if (!res.ok) return;
    const stats = await res.json();
    liveStatsPill.textContent = `${stats.totalAudits} audits · ${stats.uniqueVisitors} builders`;
  } catch {
    liveStatsPill.textContent = 'Ready to audit';
  }
}

function renderPillars(pillars, accent) {
  pillarsGrid.replaceChildren();
  for (const pillar of Object.values(pillars || {})) {
    const card = document.createElement('div');
    card.className = 'pillar-item';

    const top = document.createElement('div');
    top.className = 'pillar-top';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = pillar.label;
    const scoreSpan = document.createElement('span');
    scoreSpan.textContent = `${pillar.score}/100`;
    top.append(nameSpan, scoreSpan);

    const bg = document.createElement('div');
    bg.className = 'pillar-bar-bg';
    const fill = document.createElement('div');
    fill.className = 'pillar-bar-fill';
    fill.style.width = `${Math.max(0, Math.min(100, pillar.score))}%`;
    fill.style.background = accent;
    bg.append(fill);

    card.append(top, bg);
    pillarsGrid.append(card);
  }
}

function renderChecks(checks) {
  checksList.replaceChildren();
  const order = { fail: 0, warn: 1, pass: 2 };
  const sorted = [...checks].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));

  for (const item of sorted) {
    const row = document.createElement('div');
    row.className = 'check-row';

    const badge = document.createElement('span');
    badge.className = `check-badge badge-${item.status}`;
    badge.textContent = item.status;

    const textWrap = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'check-title';
    title.textContent = item.label;
    const detail = document.createElement('div');
    detail.className = 'check-detail';
    detail.textContent = item.detail;
    textWrap.append(title, detail);

    row.append(badge, textWrap);
    checksList.append(row);
  }
}

function renderSnippets(snippets) {
  snippetsList.replaceChildren();
  if (!snippets || snippets.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'label-muted';
    empty.textContent = 'No critical snippet fixes needed — nice job!';
    snippetsList.append(empty);
    return;
  }

  for (const snip of snippets) {
    const box = document.createElement('div');
    box.className = 'snippet-box';

    const top = document.createElement('div');
    top.className = 'snippet-top';
    const title = document.createElement('strong');
    title.textContent = snip.title;

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn-secondary';
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(snip.code);
      copyBtn.textContent = 'Copied!';
      setTimeout(() => {
        copyBtn.textContent = 'Copy';
      }, 1500);
    });

    top.append(title, copyBtn);

    const pre = document.createElement('pre');
    pre.textContent = snip.code;

    box.append(top, pre);
    snippetsList.append(box);
  }
}

function createPreviewMediaNode(preview) {
  const media = document.createElement('div');
  media.className = 'sim-media';

  if (preview.image && preview.imageReachable) {
    const img = document.createElement('img');
    img.src = preview.image;
    img.alt = preview.title || 'OpenGraph preview';
    img.addEventListener('error', () => {
      media.replaceChildren();
      const err = document.createElement('span');
      err.className = 'sim-media-missing';
      err.textContent = 'Preview image blocked or failed to load in browser';
      media.append(err);
    });
    media.append(img);
  } else {
    const missing = document.createElement('span');
    missing.className = 'sim-media-missing';
    missing.textContent = preview.image
      ? `og:image broken (HTTP ${preview.imageStatus || 'error'})`
      : 'No og:image — plain text link only';
    media.append(missing);
  }
  return media;
}

function renderSocialSimulator(preview) {
  if (!preview) {
    socialSimulatorCard.classList.add('hidden');
    return;
  }

  socialSimulatorCard.classList.remove('hidden');
  socialWarnings.replaceChildren();

  if (!preview.warnings || preview.warnings.length === 0) {
    const okPill = document.createElement('span');
    okPill.className = 'warning-pill ok';
    okPill.textContent = 'All major OG/Twitter preview tags look solid';
    socialWarnings.append(okPill);
  } else {
    for (const w of preview.warnings) {
      const pill = document.createElement('span');
      pill.className = 'warning-pill';
      pill.textContent = w;
      socialWarnings.append(pill);
    }
  }

  socialPreviewStage.replaceChildren();
  const card = document.createElement('div');
  card.className = `sim-card ${activePlatform}`;

  const body = document.createElement('div');
  body.className = 'sim-body';

  const domain = document.createElement('div');
  domain.className = 'sim-domain';
  domain.textContent = activePlatform === 'discord' ? preview.siteName : preview.domain;

  const title = document.createElement('div');
  title.className = 'sim-title';
  title.textContent = preview.title || preview.domain;

  const desc = document.createElement('div');
  desc.className = 'sim-desc';
  desc.textContent = preview.description || 'No description metadata — social platforms leave this blank.';

  const media = createPreviewMediaNode(preview);

  if (activePlatform === 'reddit') {
    body.append(domain, title, desc);
    card.append(body, media);
  } else if (activePlatform === 'discord') {
    body.append(domain, title, desc, media);
    card.append(body);
  } else {
    body.append(domain, title, desc);
    card.append(media, body);
  }

  socialPreviewStage.append(card);
}

function renderAuditResult(data) {
  latestAudit = data;
  resultsSection.classList.remove('hidden');

  const accent = data.tier?.accent || '#22c55e';
  resultTypeLabel.textContent = data.targetType === 'github' ? 'GITHUB REPO AUDIT' : 'WEBSITE LAUNCH AUDIT';
  resultTargetTitle.textContent = data.displayTarget;

  tierBadge.textContent = data.tier?.badge || data.tier?.label || 'Audited';
  tierBadge.style.color = accent;

  scoreNumber.textContent = String(data.score);
  scoreNumber.style.color = accent;

  providerTag.textContent = data.review?.provider || 'ShipCheck';
  verdictText.textContent = data.review?.verdict || '';

  renderPillars(data.pillars, accent);

  // 通过 data URL 在 <img> 中安全预览 SVG，避免直接注入 DOM
  svgPreviewBox.replaceChildren();
  if (data.cardSvg) {
    const img = document.createElement('img');
    img.alt = `Naughty or Nice Launch Card for ${data.displayTarget}`;
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(data.cardSvg)}`;
    svgPreviewBox.append(img);
  }

  launchHookPreview.textContent = data.review?.launchHook ? `Post hook: "${data.review.launchHook}"` : '';

  checksSummary.textContent = `${data.counts.pass} pass · ${data.counts.warn} warn · ${data.counts.fail} fail`;
  renderSocialSimulator(data.socialPreview || null);
  renderChecks(data.checks || []);
  renderSnippets(data.snippets || []);

  resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function runTargetAudit(rawTarget) {
  const target = rawTarget.trim();
  if (!target) {
    setStatus('Enter a website URL or GitHub owner/repo first.', true);
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Auditing…';
  setStatus(`Scanning ${target} (checking HTTP, OG tags, security hygiene, and UX)…`);

  try {
    const res = await fetch('/api/audit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ target })
    });
    const payload = await res.json();
    if (!res.ok) {
      throw new Error(payload.error || 'Audit failed.');
    }
    setStatus('');
    renderAuditResult(payload);
    refreshStats();
  } catch (err) {
    setStatus(err.message || 'Could not complete audit.', true);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Run Audit';
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  runTargetAudit(targetInput.value);
});

for (const btn of document.querySelectorAll('.demo-btn')) {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-target') || '';
    targetInput.value = target;
    runTargetAudit(target);
  });
}

// 浏览器端将 SVG 栅格化为 1200x630 PNG 下载
downloadPngBtn.addEventListener('click', async () => {
  if (!latestAudit?.cardSvg) return;
  const svgBlob = new Blob([latestAudit.cardSvg], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, 1200, 630);
    URL.revokeObjectURL(svgUrl);

    canvas.toBlob((pngBlob) => {
      if (!pngBlob) return;
      const dlUrl = URL.createObjectURL(pngBlob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = `shipcheck-${latestAudit.displayTarget.replace(/[^a-zA-Z0-9._-]+/g, '-')}.png`;
      a.click();
      URL.revokeObjectURL(dlUrl);
    }, 'image/png');
  };
  img.src = svgUrl;
});

copyPostBtn.addEventListener('click', async () => {
  if (!latestAudit) return;
  const hook =
    latestAudit.review?.launchHook ||
    `Ran a 60s pre-launch audit on ${latestAudit.displayTarget} with ShipCheck — scored ${latestAudit.score}/100!`;
  const text = `${hook}\n\nAudit your own launch free: ${window.location.origin}`;
  await navigator.clipboard.writeText(text);
  copyPostBtn.textContent = 'Copied!';
  setTimeout(() => {
    copyPostBtn.textContent = 'Copy Launch Post';
  }, 1500);
});

for (const tab of document.querySelectorAll('.tab-btn')) {
  tab.addEventListener('click', () => {
    activePlatform = tab.getAttribute('data-platform') || 'x';
    for (const t of document.querySelectorAll('.tab-btn')) {
      t.classList.toggle('active', t === tab);
    }
    if (latestAudit?.socialPreview) {
      renderSocialSimulator(latestAudit.socialPreview);
    }
  });
}

async function copyArtifactWithFeedback(button, text, defaultLabel) {
  if (!text) return;
  await navigator.clipboard.writeText(text);
  button.textContent = 'Copied!';
  setTimeout(() => {
    button.textContent = defaultLabel;
  }, 1500);
}

copyHeadPatchBtn.addEventListener('click', () => {
  copyArtifactWithFeedback(copyHeadPatchBtn, latestAudit?.artifacts?.headPatch, 'Copy <head> Patch');
});

copyIssueBtn.addEventListener('click', () => {
  copyArtifactWithFeedback(copyIssueBtn, latestAudit?.artifacts?.githubIssueChecklist, 'Copy GitHub Launch Issue');
});

refreshStats();
