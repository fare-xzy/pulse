// Postman Collection v2.1 <-> Pulse 集合 互转

import { uid, urlParams, applyParams } from './store.js';

function descText(d) {
  if (!d) return '';
  if (typeof d === 'string') return d;
  return d.content || '';
}

// ---------------------------------------------------------------- 导入

export function fromPostman(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error('不是有效的 JSON 对象');
  }
  if (!json.info && !json.item) {
    throw new Error('不是 Postman Collection（缺少 info / item 字段）');
  }
  const warnings = { scripts: 0, files: 0, badAuth: 0 };
  const ctx = { auth: json.auth || null };

  // Postman 里脚本写在 event 数组里（prerequest / test）
  if (Array.isArray(json.event)) warnings.scripts += json.event.length;

  const variables = [];
  if (Array.isArray(json.variable)) {
    for (const v of json.variable) {
      if (v && v.key && v.enabled !== false) {
        variables.push({ key: v.key, value: v.value ?? '', enabled: true });
      }
    }
  }

  const items = convertItems(json.item || [], ctx, warnings);
  return {
    name: (json.info && json.info.name) || '导入的集合',
    description: descText(json.info && json.info.description),
    items,
    variables,
    warnings,
  };
}

function convertItems(list, ctx, warnings) {
  const out = [];
  for (const it of list || []) {
    if (!it) continue;
    if (Array.isArray(it.item)) {
      if (Array.isArray(it.event)) warnings.scripts += it.event.length;
      out.push({
        kind: 'folder',
        id: uid(),
        name: it.name || '未命名文件夹',
        description: descText(it.description),
        items: convertItems(it.item, ctx, warnings),
      });
    } else if (it.request) {
      out.push(convertRequest(it, ctx, warnings));
    }
  }
  return out;
}

function phVal(arr, key) {
  if (!Array.isArray(arr)) return '';
  const f = arr.find((x) => x && x.key === key);
  return f ? (f.value ?? '') : '';
}

function convertRequest(item, ctx, warnings) {
  const r = typeof item.request === 'string' ? { method: 'GET', url: item.request } : item.request;
  const method = String(r.method || 'GET').toUpperCase();
  if (Array.isArray(item.event)) warnings.scripts += item.event.length;

  // ---- url ----
  let raw = '';
  if (typeof r.url === 'string') {
    raw = r.url;
  } else if (r.url && typeof r.url === 'object') {
    if (typeof r.url.raw === 'string' && r.url.raw) {
      raw = r.url.raw;
    } else {
      const proto = r.url.protocol || 'https';
      const host = Array.isArray(r.url.host) ? r.url.host.join('.') : (r.url.host || '');
      let path = Array.isArray(r.url.path) ? r.url.path.join('/') : (r.url.path || '');
      path = path.replace(/^\//, '');
      raw = host ? `${proto}://${host}${path ? '/' + path : ''}` : '';
      const q = (r.url.query || [])
        .filter((x) => x && !x.disabled && x.key)
        .map((x) => `${encodeURIComponent(x.key)}=${encodeURIComponent(x.value ?? '')}`)
        .join('&');
      if (q) raw += '?' + q;
    }
  }
  let params = urlParams(raw);

  // ---- headers ----
  const headers = [];
  for (const hh of r.header || []) {
    if (!hh || hh.disabled) continue;
    const k = hh.key || '';
    if (!k) continue;
    headers.push({ key: k, value: hh.value ?? '', enabled: true });
  }

  // ---- auth（请求级优先，继承集合级）----
  let auth = { type: 'none', token: '', username: '', password: '' };
  const src = r.auth && r.auth.type && r.auth.type !== 'inherit' ? r.auth : ctx.auth;
  if (src && src.type && src.type !== 'noauth') {
    if (src.type === 'bearer') {
      auth = { ...auth, type: 'bearer', token: phVal(src.bearer, 'token') };
    } else if (src.type === 'basic') {
      auth = { ...auth, type: 'basic', username: phVal(src.basic, 'username'), password: phVal(src.basic, 'password') };
    } else if (src.type === 'apikey') {
      const k = phVal(src.apikey, 'key');
      const v = phVal(src.apikey, 'value');
      const where = phVal(src.apikey, 'in') || 'header';
      if (k) {
        if (where === 'query') {
          params.push({ key: k, value: v, enabled: true });
          raw = applyParams(raw, params);
        } else {
          headers.push({ key: k, value: v, enabled: true });
        }
      }
    } else {
      warnings.badAuth += 1;
    }
  }

  // ---- body ----
  let bodyMode = 'none';
  let bodyText = '';
  let bodyForm = [];
  let graphqlQuery = '';
  let graphqlVariables = '';
  const b = r.body;
  if (b && b.mode) {
    if (b.mode === 'raw') {
      bodyText = typeof b.raw === 'string' ? b.raw : '';
      const lang = (b.options && b.options.raw && b.options.raw.language) || '';
      const trimmed = bodyText.trim();
      if (lang === 'json' || (!lang && (trimmed.startsWith('{') || trimmed.startsWith('[')))) bodyMode = 'json';
      else if (bodyText !== '') bodyMode = 'text';
    } else if (b.mode === 'urlencoded') {
      for (const x of b.urlencoded || []) {
        if (!x || x.disabled) continue;
        bodyForm.push({ key: x.key || '', value: x.value ?? '', enabled: true });
      }
      bodyMode = bodyForm.length ? 'form' : 'none';
    } else if (b.mode === 'formdata') {
      for (const x of b.formdata || []) {
        if (!x || x.disabled) continue;
        if (x.type === 'file') {
          warnings.files += 1;
          continue;
        }
        bodyForm.push({ key: x.key || '', value: x.value ?? '', enabled: true });
      }
      bodyMode = bodyForm.length ? 'form' : 'none';
    } else if (b.mode === 'graphql') {
      graphqlQuery = (b.graphql && b.graphql.query) || '';
      graphqlVariables = (b.graphql && b.graphql.variables) || '';
      bodyMode = 'graphql';
    } else if (b.mode === 'file') {
      warnings.files += 1;
    }
  }

  return {
    kind: 'request',
    id: uid(),
    name: item.name || raw || '未命名请求',
    method,
    url: raw,
    params,
    headers,
    bodyMode,
    bodyText,
    bodyForm,
    graphqlQuery,
    graphqlVariables,
    auth,
    description: descText(item.description),
  };
}

// ---------------------------------------------------------------- 导出

export function toPostman(col) {
  return {
    info: {
      _postman_id: col.id,
      name: col.name || '未命名集合',
      description: col.description || '',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: (col.items || []).map(itemToPostman),
  };
}

function itemToPostman(it) {
  if (it.kind === 'folder' || Array.isArray(it.items)) {
    return {
      name: it.name || '未命名文件夹',
      description: it.description || '',
      item: (it.items || []).map(itemToPostman),
    };
  }
  const url = it.url || '';
  const query = (it.params || [])
    .filter((p) => p.enabled !== false && (p.key || p.value))
    .map((p) => ({ key: p.key || '', value: p.value ?? '' }));
  const u = { raw: url };
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]+)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(url);
  if (m) {
    u.protocol = m[1];
    u.host = m[2].split('.');
    u.path = m[3].split('/').filter(Boolean);
    if (query.length) u.query = query;
  }
  const request = {
    method: it.method || 'GET',
    header: (it.headers || [])
      .filter((hh) => hh.enabled !== false && hh.key)
      .map((hh) => ({ key: hh.key, value: hh.value ?? '', type: 'text' })),
    url: u,
  };
  if (it.bodyMode === 'graphql') {
    request.body = { mode: 'graphql', graphql: { query: it.graphqlQuery || '', variables: it.graphqlVariables || '' } };
  } else if (it.bodyMode === 'json') {
    request.body = { mode: 'raw', raw: it.bodyText || '', options: { raw: { language: 'json' } } };
  } else if (it.bodyMode === 'text') {
    request.body = { mode: 'raw', raw: it.bodyText || '', options: { raw: { language: 'text' } } };
  } else if (it.bodyMode === 'form') {
    request.body = {
      mode: 'urlencoded',
      urlencoded: (it.bodyForm || [])
        .filter((x) => x.enabled !== false && (x.key || x.value))
        .map((x) => ({ key: x.key || '', value: x.value ?? '', type: 'text' })),
    };
  }
  if (it.auth && it.auth.type === 'bearer') {
    request.auth = { type: 'bearer', bearer: [{ key: 'token', value: it.auth.token || '', type: 'string' }] };
  } else if (it.auth && it.auth.type === 'basic') {
    request.auth = {
      type: 'basic',
      basic: [
        { key: 'username', value: it.auth.username || '', type: 'string' },
        { key: 'password', value: it.auth.password || '', type: 'string' },
      ],
    };
  }
  if (it.description) request.description = it.description;
  return { name: it.name || '未命名请求', request };
}
