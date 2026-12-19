import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

// 获取统计文件路径（支持通过环境变量覆盖以便测试隔离）
function getStatsFilePath() {
  return process.env.STATS_FILE || '/tmp/shipcheck-stats.jsonl';
}

// 对访客标识做单向加盐哈希，不落盘任何原始 IP
export function hashVisitorId(rawIp) {
  const salt = process.env.STATS_SALT || 'shipcheck-merry-shipmas';
  return crypto.createHash('sha256').update(`${salt}:${rawIp || 'anon'}`).digest('hex').slice(0, 16);
}

// 追加一次外部使用记录（探活测试 test=1 不计入真实用户数）
export async function recordAuditEvent({ target, targetType, score, visitorIp, isTest = false }) {
  if (isTest) return;

  const entry = {
    ts: new Date().toISOString(),
    target: String(target || '').slice(0, 120),
    targetType,
    score,
    visitorHash: hashVisitorId(visitorIp)
  };

  const filePath = getStatsFilePath();
  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.appendFile(filePath, `${JSON.stringify(entry)}\n`, 'utf8');
  } catch {
    // 若运行环境为只读文件系统，静默跳过落盘，不影响主流程
  }
}

// 读取汇总统计用于黑客松真实用户证明展示
export async function getAuditStats() {
  const filePath = getStatsFilePath();
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const lines = raw.split('\n').filter(Boolean);
    const visitors = new Set();
    const recent = [];

    for (const line of lines) {
      try {
        const row = JSON.parse(line);
        if (row.visitorHash) visitors.add(row.visitorHash);
        recent.push({
          ts: row.ts,
          target: row.target,
          targetType: row.targetType,
          score: row.score
        });
      } catch {
        // 跳过损坏行
      }
    }

    return {
      totalAudits: recent.length,
      uniqueVisitors: visitors.size,
      recentAudits: recent.slice(-8).reverse()
    };
  } catch {
    return {
      totalAudits: 0,
      uniqueVisitors: 0,
      recentAudits: []
    };
  }
}
