import { parseAndValidateTarget } from './validate.mjs';
import { runWebAudit } from './webAudit.mjs';
import { runRepoAudit } from './repoAudit.mjs';
import { scoreAuditChecks, buildActionableArtifacts } from './scorer.mjs';
import { generateLaunchReview } from './llm.mjs';
import { renderLaunchCardSvg } from './cardSvg.mjs';
import { recordAuditEvent } from './stats.mjs';

// 统一调度输入校验、网站/仓库检测、评分、AI 点评与卡片生成
export async function runAudit(rawTarget, options = {}) {
  const parsed = await parseAndValidateTarget(rawTarget, options);

  let auditData;
  if (parsed.type === 'github') {
    auditData = await runRepoAudit(parsed.owner, parsed.repo, options);
  } else {
    auditData = await runWebAudit(parsed.normalizedUrl, options);
  }

  const scored = scoreAuditChecks(auditData.checks);

  const summaryForReview = {
    displayTarget: parsed.displayTarget,
    targetType: parsed.type,
    normalizedUrl: parsed.normalizedUrl,
    score: scored.score,
    tier: scored.tier,
    pillars: scored.pillars,
    topIssues: scored.topIssues,
    checks: auditData.checks
  };

  const review = options.skipLlm
    ? {
        aiMode: 'deterministic',
        provider: 'ShipCheck Deterministic Engine',
        model: 'rules-v0.1',
        verdict: `${parsed.displayTarget} scored ${scored.score}/100 (${scored.tier.label}).`,
        topFixes: scored.topIssues,
        launchHook: `Scored ${scored.score}/100 on ShipCheck!`
      }
    : await generateLaunchReview(summaryForReview);

  const artifacts = buildActionableArtifacts({
    displayTarget: parsed.displayTarget,
    normalizedUrl: parsed.normalizedUrl,
    targetType: parsed.type,
    socialPreview: auditData.socialPreview || null,
    checks: auditData.checks,
    score: scored.score,
    tier: scored.tier
  });

  const result = {
    version: '0.2.0',
    auditedAt: new Date().toISOString(),
    targetType: parsed.type,
    displayTarget: parsed.displayTarget,
    normalizedUrl: parsed.normalizedUrl,
    score: scored.score,
    tier: scored.tier,
    counts: scored.counts,
    pillars: scored.pillars,
    checks: auditData.checks,
    snippets: scored.snippets,
    topIssues: scored.topIssues,
    socialPreview: auditData.socialPreview || null,
    artifacts,
    review,
    meta:
      parsed.type === 'github'
        ? { repo: auditData.repo, latencyMs: auditData.homepageAudit?.latencyMs ?? null }
        : { finalUrl: auditData.finalUrl, statusCode: auditData.statusCode, latencyMs: auditData.latencyMs }
  };

  result.cardSvg = renderLaunchCardSvg(result);

  if (options.recordStats !== false) {
    await recordAuditEvent({
      target: parsed.displayTarget,
      targetType: parsed.type,
      score: scored.score,
      visitorIp: options.visitorIp,
      isTest: Boolean(options.isTest)
    });
  }

  return result;
}
