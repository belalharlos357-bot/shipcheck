import { runWebAudit } from './webAudit.mjs';

const BOT_USER_AGENT = 'ShipCheck-Bot/0.1 (+https://merryshipmas.com)';

function makeCheck(id, category, label, status, detail, snippetId = null) {
  return { id, category, label, status, detail, ...(snippetId ? { snippetId } : {}) };
}

function githubHeaders() {
  const headers = {
    'user-agent': BOT_USER_AGENT,
    accept: 'application/vnd.github+json'
  };
  if (process.env.GITHUB_TOKEN) {
    headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

async function fetchGitHubJson(url) {
  const res = await fetch(url, {
    headers: githubHeaders(),
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) {
    const err = new Error(`GitHub API HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// 执行 GitHub 仓库上线前体检；若配置了公开主页则顺带做网站体检
export async function runRepoAudit(owner, repo, options = {}) {
  const apiBase = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const checks = [];

  let repoInfo;
  try {
    repoInfo = await fetchGitHubJson(apiBase);
  } catch (err) {
    const detail =
      err?.status === 404
        ? `Repository ${owner}/${repo} was not found or is private.`
        : err?.status === 403
          ? 'GitHub API rate limit reached. Try again later or add GITHUB_TOKEN.'
          : `GitHub API error: ${err?.message || 'request failed'}`;
    throw new Error(detail);
  }

  const [readmeResult, contentsResult] = await Promise.allSettled([
    fetchGitHubJson(`${apiBase}/readme`),
    fetchGitHubJson(`${apiBase}/contents`)
  ]);

  let readmeText = '';
  if (readmeResult.status === 'fulfilled' && readmeResult.value?.content) {
    readmeText = Buffer.from(readmeResult.value.content, 'base64').toString('utf8');
  }

  const rootFiles =
    contentsResult.status === 'fulfilled' && Array.isArray(contentsResult.value)
      ? contentsResult.value.map((f) => f.name)
      : [];

  // 1. Reachability & Discoverability
  checks.push(
    makeCheck('repo_public', 'reachability', 'Public Repository Accessible', 'pass', `${repoInfo.full_name} (★ ${repoInfo.stargazers_count ?? 0})`),
    makeCheck(
      'repo_description',
      'social',
      'Repository Description & Topics',
      repoInfo.description && (repoInfo.topics?.length || 0) > 0
        ? 'pass'
        : repoInfo.description
          ? 'warn'
          : 'fail',
      repoInfo.description
        ? `Description present · ${repoInfo.topics?.length || 0} topics`
        : 'Missing GitHub repository description — hurts discovery'
    ),
    makeCheck(
      'repo_homepage',
      'social',
      'Live Demo / Homepage URL',
      repoInfo.homepage ? 'pass' : 'warn',
      repoInfo.homepage ? `Homepage set: ${repoInfo.homepage}` : 'No homepage URL set in GitHub repo sidebar'
    )
  );

  // 2. Security & Hygiene
  const dangerousFiles = rootFiles.filter((name) => /^\.env(\..+)?$/i.test(name) && name !== '.env.example' || /^id_(rsa|ed25519)$/i.test(name));
  const hasGitignore = rootFiles.includes('.gitignore');
  checks.push(
    makeCheck(
      'repo_secrets_files',
      'security',
      'No Committed .env / Key Files',
      dangerousFiles.length === 0 ? 'pass' : 'fail',
      dangerousFiles.length === 0
        ? 'No .env or private key files found in repo root'
        : `Sensitive files committed in root: ${dangerousFiles.join(', ')}`,
      dangerousFiles.length === 0 ? null : 'gitignore_env'
    ),
    makeCheck(
      'repo_gitignore',
      'security',
      '.gitignore Present',
      hasGitignore ? 'pass' : 'warn',
      hasGitignore ? '.gitignore found' : 'Missing .gitignore — risk of committing .env or node_modules',
      hasGitignore ? null : 'gitignore_env'
    ),
    makeCheck(
      'repo_license',
      'security',
      'Open Source License',
      repoInfo.license?.spdx_id && repoInfo.license.spdx_id !== 'NOASSERTION' ? 'pass' : 'warn',
      repoInfo.license?.spdx_id && repoInfo.license.spdx_id !== 'NOASSERTION'
        ? `License: ${repoInfo.license.spdx_id}`
        : 'Missing LICENSE file — judges & contributors expect explicit licensing'
    )
  );

  // 3. UX & Polish (README & 可运行性)
  const hasQuickstart = /^#{1,3}\s+.*(install|setup|quick\s*start|usage|getting\s+started|run)/im.test(readmeText);
  const hasDemoOrMedia = /(https?:\/\/|!\[.*\]\(|<img|<video|demo)/i.test(readmeText);
  const manifestCandidates = ['package.json', 'pyproject.toml', 'requirements.txt', 'Cargo.toml', 'go.mod', 'Dockerfile'];
  const foundManifests = manifestCandidates.filter((m) => rootFiles.includes(m));

  checks.push(
    makeCheck(
      'repo_readme',
      'ux',
      'README Quality & Length',
      readmeText.length >= 400 ? 'pass' : readmeText.length > 0 ? 'warn' : 'fail',
      readmeText.length > 0 ? `README found (${readmeText.length} chars)` : 'Missing README.md',
      readmeText.length >= 400 ? null : 'readme_launch'
    ),
    makeCheck(
      'repo_quickstart',
      'ux',
      'Install / Quickstart Instructions',
      hasQuickstart ? 'pass' : 'warn',
      hasQuickstart ? 'Setup / Quickstart section found in README' : 'No clear Quickstart / Install heading found in README',
      hasQuickstart ? null : 'readme_launch'
    ),
    makeCheck(
      'repo_demo_media',
      'ux',
      'Demo Link or Screenshot in README',
      hasDemoOrMedia ? 'pass' : 'warn',
      hasDemoOrMedia ? 'Demo link or screenshot found in README' : 'Add a screenshot or live demo link to README for instant trust',
      hasDemoOrMedia ? null : 'readme_launch'
    ),
    makeCheck(
      'repo_manifest',
      'reachability',
      'Dependency / Build Manifest',
      foundManifests.length > 0 ? 'pass' : 'warn',
      foundManifests.length > 0 ? `Detected: ${foundManifests.join(', ')}` : 'No standard dependency manifest found in root'
    )
  );

  // 若仓库配置了外网 homepage，则串联官网体检（失败不拖垮主报告）
  let homepageAudit = null;
  if (repoInfo.homepage && options.includeHomepage !== false) {
    const homepageUrl = /^https?:\/\//i.test(repoInfo.homepage) ? repoInfo.homepage : `https://${repoInfo.homepage}`;
    try {
      homepageAudit = await runWebAudit(homepageUrl, options);
      for (const check of homepageAudit.checks) {
        checks.push({
          ...check,
          id: `live_${check.id}`,
          label: `Live Site · ${check.label}`
        });
      }
    } catch {
      checks.push(makeCheck('live_homepage_unreachable', 'reachability', 'Live Site Reachability', 'warn', `Could not audit homepage (${homepageUrl})`));
    }
  }

  return {
    repo: {
      fullName: repoInfo.full_name,
      description: repoInfo.description || '',
      homepage: repoInfo.homepage || '',
      stars: repoInfo.stargazers_count ?? 0,
      language: repoInfo.language || 'Unknown',
      license: repoInfo.license?.spdx_id || 'None'
    },
    homepageAudit,
    socialPreview: homepageAudit?.socialPreview || null,
    checks
  };
}
