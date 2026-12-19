import dns from 'node:dns/promises';
import net from 'node:net';

// 私有、回环、链路本地及未指定 IPv4 网段检查
function isPrivateOrReservedIPv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8 未指定网段
  if (a === 10) return true; // 10.0.0.0/8 内网
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 回环
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 链路本地与云元数据
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 内网
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 内网
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 基准测试网段
  if (a >= 224) return true; // 组播及保留地址
  return false;
}

// 私有、回环及链路本地 IPv6 检查
function isPrivateOrReservedIPv6(ip) {
  const normalized = ip.toLowerCase().split('%')[0];
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
  if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
    return true; // fe80::/10 链路本地
  }
  // 处理 IPv4 映射地址 ::ffff:127.0.0.1
  if (normalized.startsWith('::ffff:')) {
    const v4Part = normalized.slice('::ffff:'.length);
    if (net.isIPv4(v4Part)) {
      return isPrivateOrReservedIPv4(v4Part);
    }
  }
  return false;
}

export function isBlockedIp(ip) {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateOrReservedIPv4(ip);
  if (family === 6) return isPrivateOrReservedIPv6(ip);
  return true;
}

// 校验目标 URL 是否安全且可公开访问（含 DNS 解析防重绑定初筛）
export async function assertSafePublicUrl(urlString, options = {}) {
  const allowLocal = options.allowLocal ?? process.env.ALLOW_LOCAL_TEST_TARGETS === '1';

  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    throw new Error('Invalid URL format. Provide a public http(s) URL or GitHub owner/repo.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol "${parsed.protocol}". Only http and https are allowed.`);
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs containing embedded credentials are not allowed.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    throw new Error('URL hostname is required.');
  }

  if (allowLocal) {
    return parsed.toString();
  }

  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Local or internal hostnames are blocked for security.');
  }

  // 若主机名本身就是 IP 字面量，直接拦截私有地址
  const cleanHost = hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
  if (net.isIP(cleanHost)) {
    if (isBlockedIp(cleanHost)) {
      throw new Error('Private, loopback, or link-local IP addresses are blocked.');
    }
    return parsed.toString();
  }

  // DNS 解析并检查所有返回地址，防止指向内网或云元数据 IP
  let records;
  try {
    records = await dns.lookup(cleanHost, { all: true, verbatim: true });
  } catch {
    throw new Error(`Could not resolve domain "${cleanHost}". Please check the URL.`);
  }

  if (!records || records.length === 0) {
    throw new Error(`Domain "${cleanHost}" returned no DNS records.`);
  }

  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new Error('Target domain resolves to a private or reserved IP address.');
    }
  }

  return parsed.toString();
}

// 识别用户输入是 GitHub 仓库还是普通网站 URL，并规范化
export async function parseAndValidateTarget(rawInput, options = {}) {
  if (typeof rawInput !== 'string') {
    throw new Error('Target input must be a string.');
  }

  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 500) {
    throw new Error('Please enter a valid website URL or GitHub owner/repo (max 500 chars).');
  }

  // 显式拒绝非 http/https 协议头（例如 file://, javascript:, ftp://）
  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//);
  if (schemeMatch && schemeMatch[1].toLowerCase() !== 'http' && schemeMatch[1].toLowerCase() !== 'https') {
    throw new Error(`Unsupported protocol "${schemeMatch[1]}:". Only http and https are allowed.`);
  }

  // 匹配 owner/repo 简写格式（不含协议与点号域名）
  const shorthandMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
  if (shorthandMatch && !shorthandMatch[1].includes('.')) {
    const owner = shorthandMatch[1];
    const repo = shorthandMatch[2];
    return {
      type: 'github',
      owner,
      repo,
      displayTarget: `${owner}/${repo}`,
      normalizedUrl: `https://github.com/${owner}/${repo}`
    };
  }

  // 补全缺失协议头的域名或 github.com/... 输入
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsedCandidate;
  try {
    parsedCandidate = new URL(candidate);
  } catch {
    throw new Error('Invalid target. Enter a domain (e.g. example.com) or GitHub repo (owner/repo).');
  }

  // 识别 github.com/owner/repo
  if (parsedCandidate.hostname.toLowerCase() === 'github.com' || parsedCandidate.hostname.toLowerCase() === 'www.github.com') {
    const segments = parsedCandidate.pathname.split('/').filter(Boolean);
    if (segments.length >= 2) {
      const owner = segments[0];
      const repo = segments[1].replace(/\.git$/i, '');
      return {
        type: 'github',
        owner,
        repo,
        displayTarget: `${owner}/${repo}`,
        normalizedUrl: `https://github.com/${owner}/${repo}`
      };
    }
  }

  const safeUrl = await assertSafePublicUrl(candidate, options);
  const finalParsed = new URL(safeUrl);
  return {
    type: 'website',
    displayTarget: finalParsed.hostname + (finalParsed.pathname !== '/' ? finalParsed.pathname : ''),
    normalizedUrl: safeUrl
  };
}
