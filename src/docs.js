// 集合文档生成（Markdown / HTML）——「导出文档」用

function headersTable(headers) {
  const rows = (headers || []).filter((h) => h && h.enabled !== false && h.key);
  if (!rows.length) return '';
  return rows.map((h) => `| \`${h.key}\` | ${String(h.value ?? '').replace(/\|/g, '\\|')} |`).join('\n');
}

function requestDoc(req, depth) {
  const d = '#'.repeat(Math.min(6, depth + 3));
  const out = [];
  out.push(`${d} ${req.method || 'GET'} ${req.name || req.url || '未命名请求'}`);
  out.push('');
  out.push('```http');
  out.push(`${(req.method || 'GET').toUpperCase()} ${req.url || ''}`);
  out.push('```');
  if (req.description) {
    out.push('');
    out.push(String(req.description).trim());
  }
  const params = (req.params || []).filter((p) => p && p.enabled !== false && (p.key || p.value));
  if (params.length) {
    out.push('');
    out.push('**Query 参数**');
    out.push('');
    out.push('| 参数 | 示例值 |');
    out.push('| --- | --- |');
    out.push(params.map((p) => `| \`${p.key}\` | ${String(p.value ?? '').replace(/\|/g, '\\|')} |`).join('\n'));
  }
  const hs = headersTable(req.headers);
  if (hs) {
    out.push('');
    out.push('**请求头**');
    out.push('');
    out.push('| Header | 值 |');
    out.push('| --- | --- |');
    out.push(hs);
  }
  if (req.bodyMode === 'json' || req.bodyMode === 'text') {
    if (req.bodyText && req.bodyText.trim()) {
      out.push('');
      out.push(`**请求体（${req.bodyMode}）**`);
      out.push('');
      out.push('```' + (req.bodyMode === 'json' ? 'json' : ''));
      out.push(req.bodyText);
      out.push('```');
    }
  } else if (req.bodyMode === 'form' || req.bodyMode === 'multipart') {
    const rows = req.bodyMode === 'form' ? req.bodyForm || [] : req.bodyMultipart || [];
    const active = rows.filter((x) => x && x.enabled !== false && x.key);
    if (active.length) {
      out.push('');
      out.push(`**请求体（${req.bodyMode === 'form' ? 'x-www-form-urlencoded' : 'multipart/form-data'}）**`);
      out.push('');
      for (const x of active) out.push(`- \`${x.key}\`: ${x.type === 'file' ? '（文件）' + (x.filePath || '') : x.value ?? ''}`);
    }
  } else if (req.bodyMode === 'graphql') {
    if (req.graphqlQuery) {
      out.push('');
      out.push('**GraphQL Query**');
      out.push('');
      out.push('```graphql');
      out.push(req.graphqlQuery);
      out.push('```');
      if (req.graphqlVariables) {
        out.push('');
        out.push('**Variables**');
        out.push('');
        out.push('```json');
        out.push(req.graphqlVariables);
        out.push('```');
      }
    }
  } else if (req.bodyMode === 'binary' && req.bodyFile) {
    out.push('');
    out.push(`**二进制请求体**：\`${req.bodyFile}\``);
  }
  if (req.auth && req.auth.type && req.auth.type !== 'none') {
    out.push('');
    out.push(`**认证**：${req.auth.type}${req.auth.type === 'bearer' ? '（Bearer Token）' : ''}`);
  }
  if (req.testScript && req.testScript.trim()) {
    out.push('');
    out.push('**测试脚本 / 断言**');
    out.push('');
    out.push('```js');
    out.push(req.testScript);
    out.push('```');
  }
  if (req.preRequestScript && req.preRequestScript.trim()) {
    out.push('');
    out.push('**请求前脚本**');
    out.push('');
    out.push('```js');
    out.push(req.preRequestScript);
    out.push('```');
  }
  if (Array.isArray(req.examples) && req.examples.length) {
    out.push('');
    out.push(`**示例响应**：${req.examples.length} 个（首个状态码 ${req.examples[0].status || 200}）`);
  }
  out.push('');
  return out.join('\n');
}

function itemsDoc(items, depth) {
  const out = [];
  for (const it of items || []) {
    if (it.kind === 'folder' || Array.isArray(it.items)) {
      out.push(`${'#'.repeat(Math.min(6, depth + 2))} ${it.name || '文件夹'}`);
      out.push('');
      if (it.description) {
        out.push(String(it.description).trim());
        out.push('');
      }
      out.push(itemsDoc(it.items, depth + 1));
    } else {
      out.push(requestDoc(it, depth));
    }
  }
  return out.join('\n');
}

/** 集合 → Markdown 文档 */
export function toMarkdown(col) {
  const out = [];
  out.push(`# ${col.name || '未命名集合'}`);
  out.push('');
  if (col.description) {
    out.push(String(col.description).trim());
    out.push('');
  }
  if (Array.isArray(col.variables) && col.variables.length) {
    out.push('## 集合变量');
    out.push('');
    out.push('| 变量 | 值 |');
    out.push('| --- | --- |');
    for (const v of col.variables) if (v && v.key) out.push(`| \`${v.key}\` | ${String(v.value ?? '').replace(/\|/g, '\\|')} |`);
    out.push('');
  }
  out.push(itemsDoc(col.items, 0));
  out.push('');
  out.push(`> 由 Pulse 生成 · ${new Date().toLocaleString()}`);
  return out.join('\n');
}

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** 极简 Markdown → HTML（只处理我们生成的子集：标题/代码块/表格/列表/粗体/行内代码） */
export function markdownToHtml(md) {
  const lines = String(md).split('\n');
  const html = [];
  let inCode = false;
  let codeBuf = [];
  const flushCode = () => {
    if (codeBuf.length) html.push('<pre><code>' + esc(codeBuf.join('\n')) + '</code></pre>');
    codeBuf = [];
  };
  let inTable = false;
  const closeTable = () => {
    if (inTable) {
      html.push('</table>');
      inTable = false;
    }
  };
  const inline = (s) =>
    esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

  for (const raw of lines) {
    const line = raw;
    if (line.trim().startsWith('```')) {
      if (inCode) {
        flushCode();
        inCode = false;
      } else {
        inCode = true;
        codeBuf = [];
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      closeTable();
      flushCode();
      html.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      if (/^\s*\|\s*-{2,}/.test(line)) continue; // 分隔行
      if (!inTable) {
        html.push('<table>');
        inTable = true;
      }
      const cells = line.trim().slice(1, -1).split('|').map((c) => inline(c.trim()));
      html.push('<tr>' + cells.map((c) => `<td>${c}</td>`).join('') + '</tr>');
      continue;
    }
    closeTable();
    flushCode();
    if (/^\s*-\s+/.test(line)) {
      html.push(`<li>${inline(line.replace(/^\s*-\s+/, ''))}</li>`);
    } else if (line.startsWith('> ')) {
      html.push(`<blockquote>${inline(line.slice(2))}</blockquote>`);
    } else if (line.trim()) {
      html.push(`<p>${inline(line)}</p>`);
    }
  }
  flushCode();
  closeTable();
  return html.join('\n');
}

export function toHtmlDoc(col) {
  const body = markdownToHtml(toMarkdown(col));
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(col.name || 'Pulse 文档')}</title>
<style>
body{font-family:-apple-system,"PingFang SC",sans-serif;max-width:860px;margin:32px auto;padding:0 20px;color:#1b2130;line-height:1.6;font-size:14px}
h1{border-bottom:2px solid #2563eb;padding-bottom:6px}
h2{border-bottom:1px solid #e5e7eb;padding-bottom:4px;margin-top:28px}
h3{margin-top:20px}
code{font-family:ui-monospace,Menlo,monospace;background:#f3f4f6;border-radius:3px;padding:1px 4px;font-size:12.5px}
pre{background:#f6f8fa;border:1px solid #e5e7eb;border-radius:6px;padding:10px 12px;overflow:auto}
pre code{background:none;padding:0}
table{border-collapse:collapse;margin:8px 0}
td{border:1px solid #e5e7eb;padding:4px 10px;font-size:13px}
blockquote{color:#6b7280;border-left:3px solid #e5e7eb;margin:16px 0;padding:2px 12px}
</style></head><body>
${body}
</body></html>`;
}
