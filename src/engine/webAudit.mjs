import { assertSafePublicUrl } from './validate.mjs';

const BOT_USER_AGENT = 'ShipCheck-Bot/0.2 (+https://merryshipmas.com)';
const MAX_HTML_BYTES = 512 * 1024;
const MAX_JS_BUNDLE_BYTES = 256 * 1024;

// 从标签属性中提取键值（兼容单引号、双引号及不同属性顺序）
function parseAttributes(tagString) {
  const attrs = {};
  const attrRegex = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match;
  while ((match = attrRegex.exec(tagString)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = val.trim();
  }
  return attrs;
}

// 简单解码 HTML 实体，避免误判长度
function decodeBasicEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

// 统一扫描文本中的常见明文密钥模式（仅返回类型名称，绝不回显原始密钥明文）
export function scanTextForSecrets(text) {
  const secretPatterns = [
    { name: 'Anthropic API Key', regex: /\bsk-ant-api03-[A-Za-z0-9_-]{20,}\b/ },
    { name: 'Stripe Live Key', regex: /\bsk_live_[0-9a-zA-Z]{16,}\b/ },
    { name: 'OpenAI-style key', regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/ },
    { name: 'GitHub PAT', regex: /\bgh[pousr]_[A-Za-z0-9]{25,}\b/ },
    { name: 'AWS Access Key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
    { name: 'Google API Key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/ },
    { name: 'Slack Token', regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
    { name: 'Private Key Header', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
    {
      name: 'Supabase Service Role Key',
      regex: /service_role[\s\S]{0,120}\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{15,}\b/i
    }
  ];

  const found = [];
  for (const item of secretPatterns) {
    if (item.regex.test(text)) {
      found.push(item.name);
    }
  }
  return found;
}

// 从 HTML 中提取元信息、图片、结构化数据、同源脚本与外链
export function extractHtmlSignals(html, baseUrl) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeBasicEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : '';

  const htmlTagMatch = html.match(/<html\b([^>]*)>/i);
  const htmlAttrs = htmlTagMatch ? parseAttributes(htmlTagMatch[1]) : {};

  const metas = {};
  const metaRegex = /<meta\b([^>]*)>/gi;
  let m;
  while ((m = metaRegex.exec(html)) !== null) {
    const attrs = parseAttributes(m[1]);
    const key = (attrs.name || attrs.property || '').toLowerCase();
    if (key && attrs.content !== undefined && metas[key] === undefined) {
      metas[key] = decodeBasicEntities(attrs.content);
    }
  }

  let canonical = '';
  let hasFavicon = false;
  const linkRegex = /<link\b([^>]*)>/gi;
  while ((m = linkRegex.exec(html)) !== null) {
    const attrs = parseAttributes(m[1]);
    const rel = (attrs.rel || '').toLowerCase();
    if (rel.split(/\s+/).includes('canonical') && attrs.href && !canonical) {
      canonical = attrs.href;
    }
    if (rel.includes('icon') && attrs.href) {
      hasFavicon = true;
    }
  }

  const h1Count = (html.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi) || []).length;
  const hasJsonLd = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>/i.test(html);

  let imgTotal = 0;
  let imgMissingAlt = 0;
  const imgRegex = /<img\b([^>]*)>/gi;
  while ((m = imgRegex.exec(html)) !== null) {
    imgTotal += 1;
    const attrs = parseAttributes(m[1]);
    if (attrs.alt === undefined || attrs.alt === '') {
      imgMissingAlt += 1;
    }
  }

  // 提取最多 6 个去重后的 http(s) 链接用于抽样死链检测
  const links = [];
  const seen = new Set();
  const aRegex = /<a\b([^>]*)>/gi;
  while ((m = aRegex.exec(html)) !== null && links.length < 6) {
    const attrs = parseAttributes(m[1]);
    const href = attrs.href;
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) {
      continue;
    }
    try {
      const resolved = new URL(href, baseUrl);
      if ((resolved.protocol === 'http:' || resolved.protocol === 'https:') && !seen.has(resolved.href)) {
        seen.add(resolved.href);
        links.push(resolved.href);
      }
    } catch {
      // 忽略无效 href
    }
  }

  // 提取最多 5 个同源 JS 脚本 URL 用于前端 Bundle 密钥扫描
  const baseParsed = new URL(baseUrl);
  const sameOriginScripts = [];
  const seenScripts = new Set();
  const scriptRegex = /<script\b([^>]*)>/gi;
  while ((m = scriptRegex.exec(html)) !== null && sameOriginScripts.length < 5) {
    const attrs = parseAttributes(m[1]);
    if (!attrs.src) continue;
    try {
      const resolved = new URL(attrs.src, baseUrl);
      if (
        (resolved.protocol === 'http:' || resolved.protocol === 'https:') &&
        resolved.origin === baseParsed.origin &&
        !seenScripts.has(resolved.href)
      ) {
        seenScripts.add(resolved.href);
        sameOriginScripts.push(resolved.href);
      }
    } catch {
      // 忽略无效 script src
    }
  }

  return {
    title,
    htmlLang: htmlAttrs.lang || '',
    description: metas.description || '',
    ogSiteName: metas['og:site_name'] || '',
    ogTitle: metas['og:title'] || '',
    ogDescription: metas['og:description'] || '',
    ogImage: metas['og:image'] || '',
    twitterCard: metas['twitter:card'] || '',
    twitterTitle: metas['twitter:title'] || '',
    twitterDescription: metas['twitter:description'] || '',
    twitterImage: metas['twitter:image'] || '',
    viewport: metas.viewport || '',
    canonical,
    hasFavicon,
    hasJsonLd,
    h1Count,
    imgTotal,
    imgMissingAlt,
    sampleLinks: links,
    sameOriginScripts
  };
}

// 扫描 HTML 源码中的敏感 Key 与开发残留
export function scanHtmlHygiene(html) {
  const exposedSecrets = scanTextForSecrets(html);
  const devLeftovers = [];
  if (/https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/i.test(html)) {
    devLeftovers.push('localhost/127.0.0.1 URL');
  }
  if (/\blorem ipsum\b/i.test(html)) {
    devLeftovers.push('Lorem ipsum placeholder');
  }
  return { exposedSecrets, devLeftovers };
}

// 安全读取文本响应并限制体积，防止超大页面或超大 Bundle 撑爆内存
async function readBoundedText(response, maxBytes = MAX_HTML_BYTES) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      const remaining = maxBytes - total;
      if (remaining <= 0) break;
      chunks.push(value.byteLength > remaining ? value.subarray(0, remaining) : value);
      total += Math.min(value.byteLength, remaining);
      if (total >= maxBytes) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
  }

  return Buffer.concat(chunks).toString('utf8');
}

// 轻量检查单个 URL 可达性与 Content-Type（先 HEAD，405/501 时回退 GET）
async function probeUrlStatus(url, options = {}) {
  const timeoutMs = options.timeoutMs ?? 4000;
  try {
    await assertSafePublicUrl(url, options);
    let res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      headers: { 'user-agent': BOT_USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (res.status === 405 || res.status === 501) {
      res = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        headers: { 'user-agent': BOT_USER_AGENT },
        signal: AbortSignal.timeout(timeoutMs)
      });
    }
    return {
      ok: res.ok,
      status: res.status,
      contentType: res.headers.get('content-type') || ''
    };
  } catch (err) {
    return { ok: false, status: 0, contentType: '', error: err?.message || 'Request failed' };
  }
}

// 抓取并扫描单个同源前端 JS Bundle（绝不回显原始密钥字符串）
async function scanScriptBundle(scriptUrl, options = {}) {
  try {
    await assertSafePublicUrl(scriptUrl, options);
    const res = await fetch(scriptUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'user-agent': BOT_USER_AGENT },
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) {
      return { url: scriptUrl, fetched: false, secrets: [], hasLocalhost: false };
    }
    const code = await readBoundedText(res, MAX_JS_BUNDLE_BYTES);
    const secrets = scanTextForSecrets(code);
    const hasLocalhost = /https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/i.test(code);
    return { url: scriptUrl, fetched: true, secrets, hasLocalhost };
  } catch {
    return { url: scriptUrl, fetched: false, secrets: [], hasLocalhost: false };
  }
}

function makeCheck(id, category, label, status, detail, snippetId = null) {
  return { id, category, label, status, detail, ...(snippetId ? { snippetId } : {}) };
}

function shortScriptName(url) {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    return parts.length > 0 ? parts[parts.length - 1] : u.pathname;
  } catch {
    return 'bundle.js';
  }
}

// 构建供前端 X / Reddit / Discord 真实分享卡片模拟器使用的结构化诊断数据
function buildSocialPreview({ finalParsed, signals, previewImageUrl, previewImageProbe }) {
  const title = signals.ogTitle || signals.twitterTitle || signals.title || finalParsed.hostname;
  const description = signals.ogDescription || signals.twitterDescription || signals.description || '';
  const warnings = [];

  if (!signals.ogTitle && !signals.twitterTitle) {
    warnings.push('Missing og:title (falling back to <title>)');
  }
  if (!description) {
    warnings.push('Missing og:description — cards show blank body');
  }
  if (!previewImageUrl) {
    warnings.push('No og:image — X & Discord render text-only cards');
  } else if (!previewImageProbe?.ok) {
    warnings.push(`Preview image returned HTTP ${previewImageProbe?.status || 'error'}`);
  }
  if (!signals.twitterCard) {
    warnings.push('Missing twitter:card="summary_large_image"');
  }

  return {
    siteName: signals.ogSiteName || finalParsed.hostname,
    domain: finalParsed.hostname,
    url: finalParsed.href,
    title,
    description,
    image: previewImageUrl || '',
    imageReachable: Boolean(previewImageUrl && previewImageProbe?.ok),
    imageStatus: previewImageProbe?.status || 0,
    imageContentType: previewImageProbe?.contentType || '',
    twitterCard: signals.twitterCard || '',
    warnings
  };
}

// 执行完整网站发布前体检
export async function runWebAudit(targetUrl, options = {}) {
  const startedAt = Date.now();
  const checks = [];

  await assertSafePublicUrl(targetUrl, options);

  let response;
  try {
    response = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'user-agent': BOT_USER_AGENT,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      },
      signal: AbortSignal.timeout(8000)
    });
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    checks.push(
      makeCheck('http_status', 'reachability', 'Page Reachable', 'fail', `Could not connect: ${err?.message || 'timeout or network error'}`),
      makeCheck('https_enabled', 'reachability', 'HTTPS Enabled', targetUrl.startsWith('https://') ? 'pass' : 'warn', 'Could not verify over live response'),
      makeCheck('ttfb_speed', 'reachability', 'Response Speed', 'fail', `Failed after ${latencyMs}ms`)
    );
    return {
      targetUrl,
      finalUrl: targetUrl,
      latencyMs,
      statusCode: 0,
      signals: null,
      socialPreview: null,
      checks
    };
  }

  const latencyMs = Date.now() - startedAt;
  const finalUrl = response.url || targetUrl;
  await assertSafePublicUrl(finalUrl, options);

  const html = await readBoundedText(response);
  const finalParsed = new URL(finalUrl);
  const origin = finalParsed.origin;

  // 1. Reachability & Speed
  checks.push(
    makeCheck(
      'http_status',
      'reachability',
      'HTTP Status',
      response.ok ? 'pass' : 'fail',
      response.ok ? `HTTP ${response.status} OK` : `Returned HTTP ${response.status}`
    ),
    makeCheck(
      'https_enabled',
      'reachability',
      'HTTPS Enabled',
      finalParsed.protocol === 'https:' ? 'pass' : 'fail',
      finalParsed.protocol === 'https:' ? 'Served over HTTPS' : 'Not served over HTTPS — browsers mark as Not Secure'
    ),
    makeCheck(
      'ttfb_speed',
      'reachability',
      'Initial Response Speed',
      latencyMs < 800 ? 'pass' : latencyMs < 2000 ? 'warn' : 'fail',
      `${latencyMs}ms initial response`
    )
  );

  const signals = extractHtmlSignals(html, finalUrl);

  // 2. Social & Discoverability
  const titleLen = signals.title.length;
  checks.push(
    makeCheck(
      'page_title',
      'social',
      'Page <title>',
      titleLen >= 10 && titleLen <= 70 ? 'pass' : titleLen > 0 ? 'warn' : 'fail',
      titleLen === 0 ? 'Missing <title> tag' : `"${signals.title.slice(0, 60)}" (${titleLen} chars)`,
      titleLen === 0 ? 'og_meta' : null
    ),
    makeCheck(
      'meta_description',
      'social',
      'Meta Description',
      signals.description.length >= 40 ? 'pass' : signals.description.length > 0 ? 'warn' : 'fail',
      signals.description ? `${signals.description.length} chars` : 'Missing <meta name="description">',
      signals.description ? null : 'og_meta'
    ),
    makeCheck(
      'og_tags',
      'social',
      'OpenGraph Title & Description',
      signals.ogTitle && signals.ogDescription ? 'pass' : signals.ogTitle || signals.ogDescription ? 'warn' : 'fail',
      signals.ogTitle && signals.ogDescription
        ? 'og:title and og:description present'
        : 'Missing og:title or og:description — social shares look broken',
      signals.ogTitle && signals.ogDescription ? null : 'og_meta'
    ),
    makeCheck(
      'twitter_card',
      'social',
      'Twitter / X Card',
      signals.twitterCard ? 'pass' : 'warn',
      signals.twitterCard ? `twitter:card="${signals.twitterCard}"` : 'Missing twitter:card meta tag',
      signals.twitterCard ? null : 'og_meta'
    ),
    makeCheck(
      'canonical_link',
      'social',
      'Canonical & Favicon',
      signals.canonical && signals.hasFavicon ? 'pass' : 'warn',
      `Canonical: ${signals.canonical ? 'yes' : 'no'} · Favicon: ${signals.hasFavicon ? 'yes' : 'no'}`
    ),
    makeCheck(
      'structured_data',
      'social',
      'Structured Data (JSON-LD)',
      signals.hasJsonLd ? 'pass' : 'warn',
      signals.hasJsonLd ? 'application/ld+json schema detected' : 'No JSON-LD structured data found (optional SEO boost)'
    )
  );

  // 并行校验预览图、robots.txt、sitemap.xml、抽样外链及同源 JS Bundle
  const rawPreviewImage = signals.ogImage || signals.twitterImage;
  let previewImageUrl = null;
  if (rawPreviewImage) {
    try {
      previewImageUrl = new URL(rawPreviewImage, finalUrl).href;
    } catch {
      previewImageUrl = null;
    }
  }

  const [previewImageProbe, robotsProbe, sitemapProbe, linkProbes, bundleResults] = await Promise.all([
    previewImageUrl ? probeUrlStatus(previewImageUrl, options) : Promise.resolve(null),
    probeUrlStatus(`${origin}/robots.txt`, options),
    probeUrlStatus(`${origin}/sitemap.xml`, options),
    Promise.all(signals.sampleLinks.map(async (url) => ({ url, ...(await probeUrlStatus(url, options)) }))),
    Promise.all(signals.sameOriginScripts.map((scriptUrl) => scanScriptBundle(scriptUrl, options)))
  ]);

  if (!previewImageUrl) {
    checks.push(makeCheck('og_image', 'social', 'OpenGraph Preview Image', 'fail', 'Missing og:image — links shared on X/Reddit/Discord show no preview', 'og_meta'));
  } else if (previewImageProbe?.ok) {
    checks.push(makeCheck('og_image', 'social', 'OpenGraph Preview Image', 'pass', `og:image resolved (HTTP ${previewImageProbe.status})`));
  } else {
    checks.push(makeCheck('og_image', 'social', 'OpenGraph Preview Image', 'fail', `og:image failed (${previewImageProbe?.status || previewImageProbe?.error || 'unreachable'})`, 'og_meta'));
  }

  checks.push(
    makeCheck(
      'robots_sitemap',
      'social',
      'robots.txt & sitemap.xml',
      robotsProbe.ok && sitemapProbe.ok ? 'pass' : 'warn',
      `robots.txt: ${robotsProbe.ok ? 'found' : 'missing'} · sitemap.xml: ${sitemapProbe.ok ? 'found' : 'missing'}`,
      robotsProbe.ok ? null : 'robots_txt'
    )
  );

  // 3. Security & Hygiene（含 HTML 与前端 JS Bundle 深度扫描）
  const hsts = response.headers.get('strict-transport-security');
  const xcto = response.headers.get('x-content-type-options');
  const csp = response.headers.get('content-security-policy');
  const headerCount = [hsts, xcto, csp].filter(Boolean).length;

  checks.push(
    makeCheck(
      'security_headers',
      'security',
      'Security Headers (HSTS / XCTO / CSP)',
      headerCount >= 2 ? 'pass' : 'warn',
      `${headerCount}/3 key headers present (HSTS:${hsts ? '✓' : '✗'} XCTO:${xcto ? '✓' : '✗'} CSP:${csp ? '✓' : '✗'})`
    )
  );

  const hygiene = scanHtmlHygiene(html);
  checks.push(
    makeCheck(
      'exposed_secrets',
      'security',
      'Exposed API Keys in HTML',
      hygiene.exposedSecrets.length === 0 ? 'pass' : 'fail',
      hygiene.exposedSecrets.length === 0
        ? 'No common API key patterns detected in HTML'
        : `Potential secret exposed in HTML: ${hygiene.exposedSecrets.join(', ')}`
    ),
    makeCheck(
      'dev_leftovers',
      'security',
      'Dev Leftovers (localhost / Lorem ipsum)',
      hygiene.devLeftovers.length === 0 ? 'pass' : 'fail',
      hygiene.devLeftovers.length === 0
        ? 'No localhost URLs or placeholder text found'
        : `Found leftover artifacts: ${hygiene.devLeftovers.join(', ')}`
    )
  );

  const scannedBundles = bundleResults.filter((b) => b.fetched);
  const leakedBundles = scannedBundles.filter((b) => b.secrets.length > 0);
  const localhostBundles = scannedBundles.filter((b) => b.hasLocalhost);

  checks.push(
    makeCheck(
      'js_bundle_secrets',
      'security',
      'Frontend JS Bundle Secret Scan',
      leakedBundles.length === 0 ? 'pass' : 'fail',
      scannedBundles.length === 0
        ? 'No same-origin external <script src> bundles found'
        : leakedBundles.length === 0
          ? `Scanned ${scannedBundles.length} same-origin JS bundle(s) — 0 leaked keys`
          : `Leaked key pattern in ${leakedBundles.map((b) => `${shortScriptName(b.url)} (${b.secrets.join(', ')})`).join('; ')}`
    ),
    makeCheck(
      'js_bundle_localhost',
      'security',
      'JS Bundle Localhost URL Check',
      localhostBundles.length === 0 ? 'pass' : 'warn',
      scannedBundles.length === 0
        ? 'No same-origin JS bundles to scan'
        : localhostBundles.length === 0
          ? `No localhost/127.0.0.1 API endpoints found in ${scannedBundles.length} JS bundle(s)`
          : `Hardcoded localhost/127.0.0.1 endpoint found in ${localhostBundles.map((b) => shortScriptName(b.url)).join(', ')}`
    )
  );

  // 4. UX & Polish
  checks.push(
    makeCheck(
      'viewport_meta',
      'ux',
      'Mobile Viewport Meta',
      signals.viewport ? 'pass' : 'fail',
      signals.viewport ? 'Mobile viewport meta present' : 'Missing <meta name="viewport"> — broken on mobile',
      signals.viewport ? null : 'viewport_meta'
    ),
    makeCheck(
      'html_lang_h1',
      'ux',
      'Language & Primary <h1>',
      signals.htmlLang && signals.h1Count >= 1 ? 'pass' : 'warn',
      `<html lang>: ${signals.htmlLang || 'missing'} · <h1> count: ${signals.h1Count}`
    ),
    makeCheck(
      'image_alt',
      'ux',
      'Image Alt Accessibility',
      signals.imgTotal === 0 || signals.imgMissingAlt === 0 ? 'pass' : 'warn',
      signals.imgTotal === 0
        ? 'No <img> tags in initial HTML'
        : `${signals.imgTotal - signals.imgMissingAlt}/${signals.imgTotal} images have alt text`
    )
  );

  const brokenLinks = linkProbes.filter((item) => !item.ok);
  checks.push(
    makeCheck(
      'broken_links',
      'ux',
      'Sampled Links Reachability',
      linkProbes.length === 0 ? 'pass' : brokenLinks.length === 0 ? 'pass' : 'fail',
      linkProbes.length === 0
        ? 'No external/internal http links sampled'
        : brokenLinks.length === 0
          ? `${linkProbes.length}/${linkProbes.length} sampled links returned OK`
          : `${brokenLinks.length}/${linkProbes.length} sampled links broken (${brokenLinks[0].url})`
    )
  );

  const socialPreview = buildSocialPreview({
    finalParsed,
    signals,
    previewImageUrl,
    previewImageProbe
  });

  return {
    targetUrl,
    finalUrl,
    latencyMs,
    statusCode: response.status,
    signals,
    socialPreview,
    checks
  };
}
