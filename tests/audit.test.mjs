import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { assertSafePublicUrl, parseAndValidateTarget, isBlockedIp } from '../src/engine/validate.mjs';
import { runWebAudit, extractHtmlSignals, scanHtmlHygiene } from '../src/engine/webAudit.mjs';
import { scoreAuditChecks, buildActionableArtifacts } from '../src/engine/scorer.mjs';
import { renderLaunchCardSvg } from '../src/engine/cardSvg.mjs';
import { createAppServer } from '../server.mjs';

function startMockTargetServer() {
  const server = http.createServer((req, res) => {
    const url = req.url || '/';
    if (url === '/good') {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'strict-transport-security': 'max-age=31536000',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'self'"
      });
      res.end(`<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Awesome Indie Tool — Launch Ready</title>
    <meta name="description" content="A clean developer tool that solves real problems in under sixty seconds." />
    <meta property="og:title" content="Awesome Indie Tool" />
    <meta property="og:description" content="A clean developer tool that solves real problems." />
    <meta property="og:image" content="/og.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="canonical" href="/good" />
    <link rel="icon" href="/favicon.ico" />
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebApplication"}</script>
  </head>
  <body>
    <h1>Awesome Indie Tool</h1>
    <img src="/og.png" alt="Product screenshot" />
    <a href="/docs">Docs</a>
    <script src="/app.js"></script>
  </body>
</html>`);
      return;
    }

    if (url === '/bad') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<html><head><meta property="og:image" content="/missing-og.png" /></head><body>
        <h1>Draft App</h1>
        <p>Lorem ipsum dolor sit amet.</p>
        <script>const k = "sk-proj-abc12345678901234567890"; fetch("http://localhost:3000/api");</script>
        <script src="/leak.js"></script>
        <img src="/pic.png" />
        <a href="/missing-404">Broken Link</a>
      </body></html>`);
      return;
    }

    if (url === '/app.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end('console.log("ShipCheck clean bundle");');
      return;
    }

    if (url === '/leak.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end('const stripe="sk_live_1234567890abcdefghijkl"; fetch("http://localhost:8000/v1");');
      return;
    }

    if (url === '/og.png' || url === '/docs' || url === '/robots.txt' || url === '/sitemap.xml' || url === '/favicon.ico') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('ok');
      return;
    }

    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('SSRF protection blocks loopback, private, link-local, metadata IP, and bad schemes', async () => {
  assert.equal(isBlockedIp('127.0.0.1'), true);
  assert.equal(isBlockedIp('10.24.1.5'), true);
  assert.equal(isBlockedIp('172.16.0.1'), true);
  assert.equal(isBlockedIp('192.168.1.10'), true);
  assert.equal(isBlockedIp('169.254.169.254'), true);
  assert.equal(isBlockedIp('::1'), true);
  assert.equal(isBlockedIp('8.8.8.8'), false);

  await assert.rejects(() => assertSafePublicUrl('http://127.0.0.1:3000', { allowLocal: false }), /blocked/i);
  await assert.rejects(() => assertSafePublicUrl('http://169.254.169.254/latest/meta-data/', { allowLocal: false }), /blocked/i);
  await assert.rejects(() => assertSafePublicUrl('http://localhost:8080', { allowLocal: false }), /blocked/i);
  await assert.rejects(() => assertSafePublicUrl('https://user:pass@example.com', { allowLocal: false }), /credentials/i);
  await assert.rejects(() => parseAndValidateTarget('file:///etc/passwd', { allowLocal: false }), /Unsupported protocol/i);
  await assert.rejects(() => parseAndValidateTarget('javascript:alert(1)', { allowLocal: false }), /Invalid|Unsupported/i);
});

test('GitHub shorthand and full URLs parse accurately', async () => {
  const gh1 = await parseAndValidateTarget('fetchai/uAgents');
  assert.equal(gh1.type, 'github');
  assert.equal(gh1.owner, 'fetchai');
  assert.equal(gh1.repo, 'uAgents');

  const gh2 = await parseAndValidateTarget('https://github.com/vercel/next.js.git');
  assert.equal(gh2.type, 'github');
  assert.equal(gh2.displayTarget, 'vercel/next.js');
});

test('HTML extraction and hygiene scanner detect secrets, dev leftovers, and meta tags', () => {
  const html = `<html lang="en"><head><title>ShipCheck Demo App</title><meta property="og:title" content="ShipCheck"></head>
  <body><h1>Hi</h1><p>Lorem ipsum</p><a href="/about">About</a><script>const t="ghp_abcdefghijklmnopqrstuvwxyz123456";</script></body></html>`;

  const signals = extractHtmlSignals(html, 'https://example.com');
  assert.equal(signals.title, 'ShipCheck Demo App');
  assert.equal(signals.ogTitle, 'ShipCheck');
  assert.equal(signals.htmlLang, 'en');
  assert.deepEqual(signals.sampleLinks, ['https://example.com/about']);

  const hygiene = scanHtmlHygiene(html);
  assert.ok(hygiene.exposedSecrets.includes('GitHub PAT'));
  assert.ok(hygiene.devLeftovers.includes('Lorem ipsum placeholder'));
});

test('Web audit and scorer differentiate clean vs broken sites accurately', async () => {
  const mock = await startMockTargetServer();
  try {
    const goodAudit = await runWebAudit(`${mock.baseUrl}/good`, { allowLocal: true });
    const goodScored = scoreAuditChecks(goodAudit.checks);
    assert.ok(goodScored.score >= 85, `Expected good site >= 85, got ${goodScored.score}`);
    assert.equal(goodScored.tier.id, 'nice');
    assert.equal(goodAudit.socialPreview.imageReachable, true);

    const goodCheckMap = Object.fromEntries(goodAudit.checks.map((c) => [c.id, c]));
    assert.equal(goodCheckMap.structured_data.status, 'pass');
    assert.equal(goodCheckMap.js_bundle_secrets.status, 'pass');
    assert.equal(goodCheckMap.js_bundle_localhost.status, 'pass');

    const badAudit = await runWebAudit(`${mock.baseUrl}/bad`, { allowLocal: true });
    const badScored = scoreAuditChecks(badAudit.checks);
    assert.ok(badScored.score <= 55, `Expected secret-leaking site capped <= 55, got ${badScored.score}`);
    assert.equal(badScored.tier.id, 'coal');
    assert.equal(badAudit.socialPreview.imageReachable, false);
    assert.ok(badAudit.socialPreview.warnings.some((w) => w.includes('404')));

    const checkMap = Object.fromEntries(badAudit.checks.map((c) => [c.id, c]));
    assert.equal(checkMap.exposed_secrets.status, 'fail');
    assert.equal(checkMap.js_bundle_secrets.status, 'fail');
    assert.ok(checkMap.js_bundle_secrets.detail.includes('leak.js'));
    assert.ok(checkMap.js_bundle_secrets.detail.includes('Stripe Live Key'));
    assert.equal(checkMap.js_bundle_secrets.detail.includes('sk_live_1234567890abcdefghijkl'), false);
    assert.equal(checkMap.js_bundle_localhost.status, 'warn');
    assert.equal(checkMap.dev_leftovers.status, 'fail');
    assert.equal(checkMap.viewport_meta.status, 'fail');
    assert.equal(checkMap.og_image.status, 'fail');
    assert.equal(checkMap.broken_links.status, 'fail');
    assert.ok(badScored.snippets.some((s) => s.id === 'og_meta'));
    assert.ok(badScored.snippets.some((s) => s.id === 'viewport_meta'));

    const artifacts = buildActionableArtifacts({
      displayTarget: 'bad-site.test',
      normalizedUrl: `${mock.baseUrl}/bad`,
      socialPreview: badAudit.socialPreview,
      checks: badAudit.checks,
      score: badScored.score,
      tier: badScored.tier
    });
    assert.ok(artifacts.headPatch.includes('og:title'));
    assert.ok(artifacts.githubIssueChecklist.includes('- [ ] **Frontend JS Bundle Secret Scan**'));
  } finally {
    mock.server.close();
  }
});

test('SVG launch card safely XML-escapes untrusted strings', () => {
  const svg = renderLaunchCardSvg({
    displayTarget: '<script>alert("xss")</script>',
    score: 91,
    tier: { label: 'Nice & Ready', accent: '#22c55e' },
    pillars: {
      reachability: { score: 90 },
      social: { score: 92 },
      security: { score: 95 },
      ux: { score: 88 }
    },
    review: {
      provider: 'Nebius & Open Models',
      verdict: 'Looks <great> & "ready"!',
      topFixes: ['Check <meta> tags & "alt" text']
    }
  });

  assert.ok(svg.startsWith('<?xml version="1.0"'));
  assert.equal(svg.includes('<script>'), false);
  assert.ok(svg.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
});

test('End-to-end HTTP server serves UI, health, audit, card SVG, and stats', async () => {
  const mock = await startMockTargetServer();
  const tmpStats = path.join(os.tmpdir(), `shipcheck-test-stats-${Date.now()}.jsonl`);
  const prevAllow = process.env.ALLOW_LOCAL_TEST_TARGETS;
  const prevStats = process.env.STATS_FILE;

  process.env.ALLOW_LOCAL_TEST_TARGETS = '1';
  process.env.STATS_FILE = tmpStats;

  const appServer = createAppServer();
  await new Promise((resolve) => appServer.listen(0, '127.0.0.1', resolve));
  const appUrl = `http://127.0.0.1:${appServer.address().port}`;

  try {
    // 1. 静态首页
    const homeRes = await fetch(`${appUrl}/`);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.ok(homeHtml.includes('ShipCheck'));

    // 2. 健康检查
    const healthRes = await fetch(`${appUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);

    // 3. test=1 探活不计入 stats
    const probeRes = await fetch(`${appUrl}/api/audit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ target: `${mock.baseUrl}/good`, test: true })
    });
    assert.equal(probeRes.status, 200);

    let statsRes = await fetch(`${appUrl}/api/stats`);
    let stats = await statsRes.json();
    assert.equal(stats.totalAudits, 0);

    // 4. 正常审计计入 stats
    const auditRes = await fetch(`${appUrl}/api/audit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ target: `${mock.baseUrl}/good` })
    });
    assert.equal(auditRes.status, 200);
    const auditJson = await auditRes.json();
    assert.equal(auditJson.version, '0.2.0');
    assert.ok(auditJson.score >= 85);
    assert.ok(auditJson.cardSvg.includes('<svg'));
    assert.equal(auditJson.socialPreview.imageReachable, true);
    assert.ok(auditJson.artifacts.headPatch.includes('<meta property="og:image"'));
    assert.ok(auditJson.artifacts.githubIssueChecklist.includes('Pre-Launch Audit'));

    statsRes = await fetch(`${appUrl}/api/stats`);
    stats = await statsRes.json();
    assert.equal(stats.totalAudits, 1);
    assert.equal(stats.uniqueVisitors, 1);

    // 5. SVG 卡片接口
    const cardRes = await fetch(`${appUrl}/api/card?title=example.com&score=94`);
    assert.equal(cardRes.status, 200);
    assert.ok((cardRes.headers.get('content-type') || '').includes('image/svg+xml'));
    const cardSvg = await cardRes.text();
    assert.ok(cardSvg.includes('example.com'));
  } finally {
    appServer.close();
    mock.server.close();
    if (prevAllow === undefined) delete process.env.ALLOW_LOCAL_TEST_TARGETS;
    else process.env.ALLOW_LOCAL_TEST_TARGETS = prevAllow;
    if (prevStats === undefined) delete process.env.STATS_FILE;
    else process.env.STATS_FILE = prevStats;
    await fs.rm(tmpStats, { force: true });
  }
});
