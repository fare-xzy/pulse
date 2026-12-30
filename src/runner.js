// Collection Runner 的纯函数部分：数据文件解析、请求扁平化、结果导出

/** 把集合树按顺序拍平成请求列表（含祖先链，给脚本继承用） */
export function flattenRequests(items, ancestors = []) {
  const out = [];
  for (const it of items || []) {
    if (it.kind === 'folder' || Array.isArray(it.items)) {
      out.push(...flattenRequests(it.items, [...ancestors, it]));
    } else if (it && it.kind !== 'folder') {
      out.push({ req: it, ancestors });
    }
  }
  return out;
}

/** 简单 CSV 解析（支持双引号字段、转义引号、CRLF、UTF-8 BOM） */
export function parseCsv(text) {
  const s = String(text).replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i += 1; } else { inQuotes = false; }
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0].trim() !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    if (row.length > 1 || row[0].trim() !== '') rows.push(row);
  }
  if (!rows.length) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const o = {};
    headers.forEach((h, i) => { o[h] = (r[i] ?? '').trim(); });
    return o;
  });
}

/** 数据文件：.json（对象数组）或 .csv */
export function parseDataFile(path, text) {
  const low = String(path).toLowerCase();
  if (low.endsWith('.json')) {
    const data = JSON.parse(text);
    if (!Array.isArray(data)) throw new Error('JSON 数据文件必须是数组（每项一个对象）');
    return data.map((x) => {
      if (!x || typeof x !== 'object') return {};
      const o = {};
      for (const [k, v] of Object.entries(x)) o[k] = typeof v === 'string' ? v : JSON.stringify(v);
      return o;
    });
  }
  return parseCsv(text);
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** JUnit XML（CI 可读） */
export function buildJUnit(results, summary) {
  const lines = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push(`<testsuites name="Pulse Runner" tests="${summary.totalTests}" failures="${summary.failedTests}" time="${(summary.totalMs / 1000).toFixed(3)}">`);
  for (const r of results) {
    const tests = r.tests && r.tests.length ? r.tests : [];
    const failures = tests.filter((t) => !t.pass).length + (!r.ok ? 1 : 0);
    lines.push(`  <testsuite name="${esc(r.name)}" tests="${tests.length + (r.ok ? 0 : 1)}" failures="${failures}" time="${((r.durationMs || 0) / 1000).toFixed(3)}">`);
    if (!r.ok) {
      lines.push(`    <testcase classname="${esc(r.name)}" name="请求成功"><failure message="${esc(r.error || '请求失败')}">HTTP ${esc(r.status)} ${esc(r.error || '')}</failure></testcase>`);
    }
    for (const t of tests) {
      if (t.pass) {
        lines.push(`    <testcase classname="${esc(r.name)}" name="${esc(t.name)}" time="${((t.durationMs || 0) / 1000).toFixed(3)}"/>`);
      } else {
        lines.push(`    <testcase classname="${esc(r.name)}" name="${esc(t.name)}" time="${((t.durationMs || 0) / 1000).toFixed(3)}"><failure message="${esc(t.error || '断言失败')}">${esc(t.error || '')}</failure></testcase>`);
      }
    }
    lines.push('  </testsuite>');
  }
  lines.push('</testsuites>');
  return lines.join('\n');
}

/** 自包含 HTML 报告 */
export function buildHtmlReport(results, summary, title) {
  const rows = results.map((r) => {
    const tests = r.tests || [];
    const pass = tests.filter((t) => t.pass).length;
    const okCls = r.ok && pass === tests.length ? 'ok' : 'bad';
    const testsHtml = tests.length
      ? '<ul>' + tests.map((t) => `<li class="${t.pass ? 'ok' : 'bad'}">${t.pass ? '✓' : '✗'} ${esc(t.name)}${t.pass ? '' : ' — ' + esc(t.error || '')}</li>`).join('') + '</ul>'
      : '<span class="muted">—</span>';
    return `<tr>
      <td>${r.iteration || 1}</td>
      <td><span class="method">${esc(r.method)}</span> ${esc(r.name)}</td>
      <td class="${okCls}">${r.ok ? r.status : '失败'}</td>
      <td>${pass}/${tests.length}</td>
      <td>${r.durationMs || 0} ms</td>
      <td>${esc(r.error || '')}</td>
    </tr>
    <tr class="detail"><td></td><td colspan="5">${testsHtml}</td></tr>`;
  }).join('\n');

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(title || 'Pulse 运行报告')}</title>
<style>
body{font-family:-apple-system,"PingFang SC",sans-serif;margin:24px;color:#1b2130;font-size:13px}
h1{font-size:18px;margin:0 0 8px}
.summary{margin-bottom:16px;color:#555}
.summary b{color:#111}
table{border-collapse:collapse;width:100%}
th,td{border-bottom:1px solid #e5e7eb;padding:6px 8px;text-align:left;vertical-align:top}
th{background:#f7f8fa;font-weight:600}
td.ok{color:#16a34a;font-weight:600}.bad{color:#dc2626}
.method{font-family:monospace;font-weight:700}
ul{margin:0;padding-left:16px}
li.ok{color:#16a34a}li.bad{color:#dc2626}
tr.detail td{padding-top:0;font-size:12px}
.muted{color:#9ca3af}
</style></head><body>
<h1>${esc(title || 'Pulse 运行报告')}</h1>
<div class="summary">共 <b>${summary.totalRequests}</b> 次请求 · 通过 <b>${summary.passedRequests}</b> · 失败 <b class="bad">${summary.failedRequests}</b> · 断言 <b>${summary.totalTests}</b> 条（通过 ${summary.passedTests}，失败 ${summary.failedTests}）· 总耗时 <b>${summary.totalMs} ms</b> · ${esc(summary.finishedAt || '')}</div>
<table>
<thead><tr><th>迭代</th><th>请求</th><th>状态</th><th>断言</th><th>耗时</th><th>错误</th></tr></thead>
<tbody>
${rows}
</tbody></table>
</body></html>`;
}
