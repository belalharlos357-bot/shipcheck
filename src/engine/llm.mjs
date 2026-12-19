// 确定性兜底点评（无 API Key 或远程模型超时时无缝降级）
function buildDeterministicReview(summary) {
  const { displayTarget, score, tier, topIssues } = summary;
  let verdict;
  if (score >= 85) {
    verdict = `${displayTarget} scored ${score}/100 and earned a spot on Santa's Nice List. Core launch hygiene is solid — ship it publicly and collect real user feedback today.`;
  } else if (score >= 65) {
    verdict = `${displayTarget} scored ${score}/100 (${tier.label}). The foundation works, but fixing a couple of preview or polish gaps will noticeably boost conversion on launch day.`;
  } else {
    verdict = `${displayTarget} scored ${score}/100 and triggered a Coal Alert. Resolve the launch blockers below before posting to Hacker News or Reddit so first-time visitors don't bounce.`;
  }

  const topFixes =
    topIssues.length > 0
      ? topIssues
      : ['Add a clear one-line value proposition above the fold.', 'Share a 30-second demo GIF in your launch post.', 'Verify mobile layout on a real phone screen.'];

  const launchHook = `Just ran a 60s pre-launch audit on ${displayTarget} with ShipCheck — scored ${score}/100 (${tier.badge}). Fixing the last gaps before shipping!`;

  return {
    aiMode: 'deterministic',
    provider: 'ShipCheck Deterministic Engine',
    model: 'rules-v0.1',
    verdict,
    topFixes,
    launchHook
  };
}

function selectLlmConfig() {
  if (process.env.NEBIUS_API_KEY) {
    return {
      provider: 'Nebius Token Factory',
      baseUrl: (process.env.NEBIUS_BASE_URL || 'https://api.tokenfactory.nebius.com/v1').replace(/\/+$/, ''),
      apiKey: process.env.NEBIUS_API_KEY,
      model: process.env.NEBIUS_MODEL || 'Qwen/Qwen2.5-72B-Instruct'
    };
  }
  if (process.env.OPENAI_API_KEY) {
    return {
      provider: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: process.env.OPENAI_API_KEY,
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini'
    };
  }
  return null;
}

// 调用 Nebius Token Factory 开源模型（或 OpenAI 备用）生成毒舌但实用的圣诞上线点评
export async function generateLaunchReview(summary) {
  const fallback = buildDeterministicReview(summary);
  const config = selectLlmConfig();
  if (!config) {
    return fallback;
  }

  const failedChecks = summary.checks
    .filter((c) => c.status !== 'pass')
    .slice(0, 8)
    .map((c) => `- [${c.status.toUpperCase()}] ${c.label}: ${c.detail}`)
    .join('\n');

  const prompt = [
    `Target: ${summary.displayTarget} (${summary.targetType})`,
    `Score: ${summary.score}/100 (${summary.tier.label})`,
    `Pillars: Reachability=${summary.pillars.reachability.score}, Social=${summary.pillars.social.score}, Security=${summary.pillars.security.score}, UX=${summary.pillars.ux.score}`,
    failedChecks ? `Issues:\n${failedChecks}` : 'Issues: None (all checks passed)',
    '',
    'Return strict JSON with keys:',
    '- "verdict": crisp 2-sentence launch readiness verdict in playful Santa-reviewer tone (no fluff).',
    '- "topFixes": array of exactly 3 short concrete action strings prioritized by impact.',
    '- "launchHook": 1 short punchy social post hook (under 200 chars) the builder can share.'
  ].join('\n');

  try {
    const res = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.apiKey}`
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.4,
        max_tokens: 350,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: 'You are SantaAudit, a concise senior developer advocate reviewing indie launches. Always return valid JSON.'
          },
          { role: 'user', content: prompt }
        ]
      }),
      signal: AbortSignal.timeout(9000)
    });

    if (!res.ok) {
      return fallback;
    }

    const payload = await res.json();
    const rawContent = payload?.choices?.[0]?.message?.content;
    if (!rawContent) {
      return fallback;
    }

    const parsed = JSON.parse(rawContent);
    if (typeof parsed.verdict !== 'string' || !Array.isArray(parsed.topFixes) || typeof parsed.launchHook !== 'string') {
      return fallback;
    }

    return {
      aiMode: 'llm',
      provider: config.provider,
      model: config.model,
      verdict: parsed.verdict.trim(),
      topFixes: parsed.topFixes.slice(0, 3).map((x) => String(x).trim()).filter(Boolean),
      launchHook: parsed.launchHook.trim()
    };
  } catch {
    return fallback;
  }
}
