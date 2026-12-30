// 其它格式导入：OpenAPI/Swagger、HAR、cURL 命令

import { newRequest, uid, applyParams } from './store.js';

function schemaExample(schema, depth = 0) {
  if (!schema || typeof schema !== 'object' || depth > 4) return null;
  if (schema.example !== undefined) return schema.example;
  const t = schema.type || (schema.properties ? 'object' : undefined);
  if (t === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(schema.properties || {})) out[k] = schemaExample(v, depth + 1);
    return out;
  }
  if (t === 'array') return [];
  if (t === 'integer' || t === 'number') return 0;
  if (t === 'boolean') return false;
  if (t === 'string') return '';
  return null;
}

/** OpenAPI 3 / Swagger 2 → Pulse 请求列表 */
export function fromOpenApi(json) {
  const paths = json.paths || {};
  const base = (json.servers && json.servers[0] && json.servers[0].url) || '';
  const items = [];
  for (const [p, ops] of Object.entries(paths)) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']) {
      const op = ops && ops[method];
      if (!op) continue;
      let url = (base && base !== '/' ? base.replace(/\/$/, '') : '') + p;
      const req = newRequest({
        name: op.summary || op.operationId || `${method.toUpperCase()} ${p}`,
        method: method.toUpperCase(),
        url,
        description: op.description || '',
      });
      const params = [];
      for (const prm of [...(ops.parameters || []), ...(op.parameters || [])]) {
        if (!prm || !prm.name) continue;
        if (prm.in === 'query') params.push({ key: prm.name, value: String(prm.example !== undefined ? prm.example : ''), enabled: true });
        else if (prm.in === 'header') req.headers.push({ key: prm.name, value: String(prm.example !== undefined ? prm.example : ''), enabled: true });
      }
      if (params.length) {
        req.params = params;
        req.url = applyParams(req.url, params);
      }
      const rb = op.requestBody && op.requestBody.content;
      if (rb) {
        if (rb['application/json']) {
          req.bodyMode = 'json';
          req.bodyText = JSON.stringify(schemaExample(rb['application/json'].schema), null, 2);
        } else if (rb['application/x-www-form-urlencoded']) {
          const sch = rb['application/x-www-form-urlencoded'].schema || {};
          req.bodyMode = 'form';
          req.bodyForm = Object.keys(sch.properties || {}).map((k) => ({ key: k, value: '', enabled: true }));
        }
      }
      items.push(req);
    }
  }
  return { name: (json.info && json.info.title) || 'OpenAPI 导入', items, variables: [] };
}

function shortName(url) {
  try {
    const u = new URL(url);
    return u.pathname + (u.search ? '' : '');
  } catch {
    return url;
  }
}

/** HAR 1.2 → Pulse 请求列表（同时把响应存为示例） */
export function fromHar(json) {
  const entries = (json.log && json.log.entries) || [];
  const items = [];
  for (const e of entries) {
    const r = e.request || {};
    const url = r.url || '';
    if (!url) continue;
    const req = newRequest({
      name: `${(r.method || 'GET').toUpperCase()} ${shortName(url)}`,
      method: (r.method || 'GET').toUpperCase(),
      url,
    });
    for (const h of r.headers || []) {
      if (!h || !h.name) continue;
      if (/^(cookie|content-length|host|accept-encoding|connection)$/i.test(h.name)) continue;
      req.headers.push({ key: h.name, value: h.value == null ? '' : String(h.value), enabled: true });
    }
    const bodyText = (r.postData && r.postData.text) || '';
    if (bodyText) {
      const ct = ((r.headers || []).find((h) => h && String(h.name).toLowerCase() === 'content-type') || {}).value || '';
      if (String(ct).includes('json')) {
        req.bodyMode = 'json';
        req.bodyText = bodyText;
      } else if (String(ct).includes('x-www-form-urlencoded')) {
        req.bodyMode = 'form';
        req.bodyForm = bodyText.split('&').filter(Boolean).map((p) => {
          const i = p.indexOf('=');
          const k = i < 0 ? p : p.slice(0, i);
          const v = i < 0 ? '' : p.slice(i + 1);
          let dk = k;
          let dv = v;
          try { dk = decodeURIComponent(k); } catch { /* keep */ }
          try { dv = decodeURIComponent(v); } catch { /* keep */ }
          return { key: dk, value: dv, enabled: true };
        });
      } else {
        req.bodyMode = 'text';
        req.bodyText = bodyText;
      }
    }
    const resp = e.response;
    if (resp && resp.content && typeof resp.content.text === 'string' && resp.content.text) {
      const ct = ((resp.headers || []).find((h) => h && String(h.name).toLowerCase() === 'content-type') || {}).value;
      req.examples = [
        {
          name: 'HAR 示例',
          status: resp.status || 200,
          headers: ct ? [['Content-Type', String(ct)]] : [],
          body: resp.content.text,
        },
      ];
    }
    items.push(req);
  }
  return { name: 'HAR 导入', items, variables: [] };
}

// ---------------------------------------------------------------- cURL

function shellSplit(s) {
  const parts = [];
  let cur = '';
  let quote = null;
  let has = false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quote) {
      if (c === quote) { quote = null; continue; }
      if (quote === '"' && c === '\\' && i + 1 < s.length) {
        const n = s[i + 1];
        if (n === '"' || n === '\\' || n === '$' || n === '`') { cur += n; i += 1; continue; }
      }
      cur += c;
      continue;
    }
    if (c === "'" || c === '"') { quote = c; has = true; continue; }
    if (c === ' ' || c === '\n' || c === '\r' || c === '\t') {
      if (cur !== '' || has) { parts.push(cur); cur = ''; has = false; }
      continue;
    }
    if (c === '\\' && i + 1 < s.length) { cur += s[i + 1]; i += 1; continue; }
    cur += c;
  }
  if (cur !== '' || has) parts.push(cur);
  return parts;
}

/** 解析 curl 命令 → Pulse 请求 */
export function parseCurl(text) {
  const raw = String(text || '').trim().replace(/\\\r?\n/g, ' ');
  if (!/^curl(\s|$)/i.test(raw)) throw new Error('不是 curl 命令（应以 curl 开头）');
  const parts = shellSplit(raw);
  let method = '';
  let url = '';
  const headers = [];
  const dataParts = [];
  let basic = null;

  for (let i = 1; i < parts.length; i += 1) {
    const p = parts[i];
    if (p === '-X' || p === '--request') { method = (parts[++i] || '').toUpperCase(); }
    else if (p === '-H' || p === '--header') {
      const h = parts[++i] || '';
      const j = h.indexOf(':');
      if (j > 0) headers.push([h.slice(0, j).trim(), h.slice(j + 1).trim()]);
    }
    else if (p === '-d' || p === '--data' || p === '--data-raw' || p === '--data-binary' || p === '--data-ascii') { dataParts.push(parts[++i] || ''); }
    else if (p === '--data-urlencode') { dataParts.push(parts[++i] || ''); }
    else if (p === '-u' || p === '--user') {
      const cred = parts[++i] || '';
      const k = cred.indexOf(':');
      basic = { username: k < 0 ? cred : cred.slice(0, k), password: k < 0 ? '' : cred.slice(k + 1) };
    }
    else if (p === '--url') { url = parts[++i] || ''; }
    else if (p === '-F' || p === '--form') { /* multipart 暂不支持解析，忽略 */ parts[++i]; }
    else if (p === '-b' || p === '--cookie') { headers.push(['Cookie', parts[++i] || '']); }
    else if (p === '-A' || p === '--user-agent') { headers.push(['User-Agent', parts[++i] || '']); }
    else if (p === '-e' || p === '--referer') { headers.push(['Referer', parts[++i] || '']); }
    else if (p.startsWith('http://') || p.startsWith('https://')) { url = p; }
    else if (p.startsWith('-')) { /* 其余开关忽略（--compressed -k -L 等） */ }
    else if (!url) url = p;
  }

  if (!url) throw new Error('curl 里没找到 URL');
  const body = dataParts.join('&');
  const req = newRequest({
    name: `${method || (body ? 'POST' : 'GET')} ${shortName(url)}`,
    method: method || (body ? 'POST' : 'GET'),
    url,
  });
  for (const [k, v] of headers) req.headers.push({ key: k, value: v, enabled: true });
  if (basic) req.auth = { type: 'basic', username: basic.username, password: basic.password, token: '' };
  if (body) {
    const ct = (headers.find(([k]) => k.toLowerCase() === 'content-type') || [])[1] || '';
    try {
      JSON.parse(body);
      req.bodyMode = 'json';
      req.bodyText = body;
    } catch {
      req.bodyMode = ct.includes('json') ? 'json' : 'text';
      req.bodyText = body;
    }
  }
  return { name: `cURL ${uid().slice(0, 4)}`, items: [req], variables: [] };
}
