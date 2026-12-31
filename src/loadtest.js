// 压测（负载测试）的纯函数：统计汇总 + 报告生成

/** 线性插值不需要，这里用最近秩法求百分位 */
export function percentile(sortedMs, p) {
  if (!sortedMs.length) return 0;
  const idx = Math.ceil((p / 100) * sortedMs.length) - 1;
  const i = Math.min(sortedMs.length - 1, Math.max(0, idx));
  return sortedMs[i];
}

function shortError(e) {
  const s = String(e || '').split('\n')[0].trim();
  return s.length > 80 ? s.slice(0, 77) + '…' : s;
}

/**
 * 汇总压测样本。
 * samples: [{ ok: boolean, status: number, ms: number, error?: string }]
 * wallMs: 实际经过的墙钟时间（用于算 RPS）
 */
export function summarizeLoad(samples, wallMs) {
  const list = samples || [];
  const n = list.length;
  const ok = list.filter((s) => s.ok).length;
  const times = list.map((s) => Math.max(0, Math.round(Number(s.ms) || 0))).sort((a, b) => a - b);
  const sum = times.reduce((a, b) => a + b, 0);
  const statuses = {};
  const errors = {};
  const slow5xx = list.filter((s) => s.ok && s.status >= 400).length;
  for (const s of list) {
    if (s.ok) {
      const k = String(s.status || 0);
      statuses[k] = (statuses[k] || 0) + 1;
    } else {
      const k = shortError(s.error) || '请求失败';
      errors[k] = (errors[k] || 0) + 1;
    }
  }
  const failed = n - ok;
  const successOk = ok - slow5xx; // 2xx/3xx 才算真成功（4xx/5xx 归到「非成功」里单列）
  return {
    total: n,
    ok,
    failed,
    success: successOk,
    nonSuccessStatus: slow5xx,
    successRate: n ? +(((successOk / n) * 100).toFixed(1)) : 0,
    rps: wallMs > 0 ? +((n / (wallMs / 1000)).toFixed(1)) : 0,
    min: times[0] || 0,
    avg: n ? Math.round(sum / n) : 0,
    p50: percentile(times, 50),
    p90: percentile(times, 90),
    p95: percentile(times, 95),
    p99: percentile(times, 99),
    max: times[times.length - 1] || 0,
    statuses,
    errors,
    wallMs: Math.round(wallMs || 0),
  };
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 压测 HTML 报告 */
export function buildLoadHtmlReport(meta, summary) {
  const statusRows = Object.entries(summary.statuses || {})
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`)
    .join('');
  const errorRows = Object.entries(summary.errors || {})
    .map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`)
    .join('');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>Pulse 压测报告 · ${esc(meta.name || '')}</title>
<style>
body{font-family:-apple-system,"PingFang SC",sans-serif;max-width:860px;margin:28px auto;padding:0 18px;color:#1b2130;font-size:14px}
h1{font-size:20px;margin-bottom:4px}
.sub{color:#666;margin-bottom:18px}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:18px}
.kpi{border:1px solid #e5e7eb;border-radius:8px;padding:10px 12px}
.kpi .v{font-size:20px;font-weight:700}
.kpi .l{color:#6b7280;font-size:12px}
table{border-collapse:collapse;width:100%;margin-bottom:16px}
td,th{border:1px solid #e5e7eb;padding:5px 10px;text-align:left;font-size:13px}
th{background:#f7f8fa}
.bad{color:#dc2626}
</style></head><body>
<h1>Pulse 压测报告 · ${esc(meta.name || '')}</h1>
<div class="sub">${esc(meta.method || '')} ${esc(meta.url || '')} · 并发 ${esc(meta.concurrency)} · 持续 ${(summary.wallMs / 1000).toFixed(1)}s · ${esc(meta.finishedAt || '')}</div>
<div class="kpis">
  <div class="kpi"><div class="v">${summary.total}</div><div class="l">总请求数</div></div>
  <div class="kpi"><div class="v">${summary.rps}</div><div class="l">RPS（每秒请求）</div></div>
  <div class="kpi"><div class="v ${summary.failed ? 'bad' : ''}">${summary.failed}</div><div class="l">失败数（错误率 ${summary.total ? ((summary.failed / summary.total) * 100).toFixed(1) : 0}%）</div></div>
  <div class="kpi"><div class="v">${summary.successRate}%</div><div class="l">2xx/3xx 成功率</div></div>
</div>
<h3>延迟（毫秒）</h3>
<table>
<tr><th>最小</th><th>平均</th><th>P50</th><th>P90</th><th>P95</th><th>P99</th><th>最大</th></tr>
<tr><td>${summary.min}</td><td>${summary.avg}</td><td>${summary.p50}</td><td>${summary.p90}</td><td>${summary.p95}</td><td>${summary.p99}</td><td>${summary.max}</td></tr>
</table>
<h3>状态码分布</h3>
<table><tr><th>状态码</th><th>次数</th></tr>${statusRows || '<tr><td colspan="2">无</td></tr>'}</table>
<h3>错误分布</h3>
<table><tr><th>错误</th><th>次数</th></tr>${errorRows || '<tr><td colspan="2">无</td></tr>'}</table>
</body></html>`;
}
