// Postman Collection v2.1 <-> Pulse 集合 互转（脚本 / 认证 / 各种 body / 变量 / 示例）

import { uid, urlParams } from './store.js';

function descText(d) {
  if (!d) return '';
  if (typeof d === 'string') return d;
  return d.content || '';
}

function rowDesc(d) {
  return descText(d);
}

// ---------------------------------------------------------------- 脚本（event）

function scriptFromEvents(events, listen) {
  if (!Array.isArray(events)) return '';
  const ev = events.find((e) => e && e.listen === listen);
  if (!ev) return '';
  const script = ev.script;
  if (!script) return '';
  if (typeof script === 'string') return script;
  const exec = script.exec;
  if (Array.isArray(exec)) return exec.join('\n');
  return typeof exec === 'string' ? exec : '';
}

function eventsFromScripts(pre, test) {
  const out = [];
  const mk = (listen, text) => ({ listen, script: { type: 'text/javascript', exec: String(text).split('\n') } });
  if (pre && String(pre).trim()) out.push(mk('prerequest', pre));
  if (test && String(test).trim()) out.push(mk('test', test));
  return out;
}

// ---------------------------------------------------------------- 认证

const EMPTY_AUTH = { type: 'none', token: '', username: '', password: '' };

function phVal(arr, key) {
  if (!Array.isArray(arr)) return '';
  const f = arr.find((x) => x && x.key === key);
  return f ? (f.value ?? '') : '';
}

/** Postman auth 对象 → Pulse auth；不认识的类型返回 null 并计数 */
export function parseAuth(src, warnings) {
  if (!src || !src.type || src.type === 'noauth' || src.type === 'inherit') return null;
  if (src.type === 'bearer') return { ...EMPTY_AUTH, type: 'bearer', token: phVal(src.bearer, 'token') };
  if (src.type === 'basic') return { ...EMPTY_AUTH, type: 'basic', username: phVal(src.basic, 'username'), password: phVal(src.basic, 'password') };
  if (src.type === 'digest') return { ...EMPTY_AUTH, type: 'digest', username: phVal(src.digest, 'username'), password: phVal(src.digest, 'password') };
  if (src.type === 'apikey') {
    return {
      ...EMPTY_AUTH,
      type: 'apikey',
      apiKey: {
        key: phVal(src.apikey, 'key'),
        value: phVal(src.apikey, 'value'),
        placement: phVal(src.apikey, 'in') === 'query' ? 'query' : 'header',
      },
    };
  }
  if (src.type === 'oauth2') {
    const g = (k) => phVal(src.oauth2, k);
    return {
      ...EMPTY_AUTH,
      type: 'oauth2',
      oauth2: {
        mode: g('grant_type') === 'authorization_code' ? 'authcode' : 'client_credentials',
        tokenUrl: g('accessTokenUrl') || '',
        authUrl: g('authUrl') || '',
        clientId: g('clientId') || '',
        clientSecret: g('clientSecret') || '',
        scope: g('scope') || '',
        redirectUri: g('redirect_uri') || g('redirectUri') || 'http://127.0.0.1:18365/callback',
        accessToken: '',
        expiresAt: 0,
      },
    };
  }
  if (warnings) warnings.badAuth += 1;
  return null;
}

/** Pulse auth → Postman auth（none / inherit 返回 undefined） */
export function authToPostman(a) {
  if (!a || !a.type || a.type === 'none' || a.type === 'inherit') return undefined;
  const kv = (arr) => arr.map(([k, v]) => ({ key: k, value: v ?? '', type: 'string' }));
  if (a.type === 'bearer') return { type: 'bearer', bearer: kv([['token', a.token]]) };
  if (a.type === 'basic') return { type: 'basic', basic: kv([['username', a.username], ['password', a.password]]) };
  if (a.type === 'digest') return { type: 'digest', digest: kv([['username', a.username], ['password', a.password]]) };
  if (a.type === 'apikey') {
    const k = a.apiKey || {};
    return { type: 'apikey', apikey: kv([['key', k.key], ['value', k.value], ['in', k.placement === 'query' ? 'query' : 'header']]) };
  }
  if (a.type === 'oauth2') {
    const o = a.oauth2 || {};
    return {
      type: 'oauth2',
      oauth2: kv([
        ['grant_type', o.mode === 'authcode' ? 'authorization_code' : 'client_credentials'],
        ['accessTokenUrl', o.tokenUrl],
        ['authUrl', o.authUrl],
        ['clientId', o.clientId],
        ['clientSecret', o.clientSecret],
        ['scope', o.scope],
        ['redirect_uri', o.redirectUri],
      ]),
    };
  }
  return undefined;
}

// ---------------------------------------------------------------- 导入

export function fromPostman(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error('不是有效的 JSON 对象');
  }
  if (!json.info && !json.item) {
    throw new Error('不是 Postman Collection（缺少 info / item 字段）');
  }
  const warnings = { files: 0, badAuth: 0 };
  const colAuth = parseAuth(json.auth, warnings);

  const variables = [];
  if (Array.isArray(json.variable)) {
    for (const v of json.variable) {
      if (v && v.key && v.enabled !== false && v.disabled !== true) {
        variables.push({ key: v.key, value: v.value ?? '', enabled: true });
      }
    }
  }

  const items = convertItems(json.item || [], { auth: colAuth }, warnings);
  return {
    name: (json.info && json.info.name) || '导入的集合',
    description: descText(json.info && json.info.description),
    items,
    variables,
    auth: colAuth,
    preRequestScript: scriptFromEvents(json.event, 'prerequest'),
    testScript: scriptFromEvents(json.event, 'test'),
    warnings,
  };
}

function convertItems(list, ctx, warnings) {
  const out = [];
  for (const it of list || []) {
    if (!it) continue;
    if (Array.isArray(it.item)) {
      out.push({
        kind: 'folder',
        id: uid(),
        name: it.name || '未命名文件夹',
        description: descText(it.description),
        preRequestScript: scriptFromEvents(it.event, 'prerequest'),
        testScript: scriptFromEvents(it.event, 'test'),
        items: convertItems(it.item, ctx, warnings),
      });
    } else if (it.request) {
      out.push(convertRequest(it, ctx, warnings));
    }
  }
  return out;
}

function rawLangOfBody(b, bodyText) {
  const lang = (b.options && b.options.raw && b.options.raw.language) || '';
  if (lang === 'json') return 'json';
  if (lang === 'javascript' || lang === 'html' || lang === 'xml') return lang;
  if (lang === 'text' || lang === '') {
    const trimmed = bodyText.trim();
    if (!lang && (trimmed.startsWith('{') || trimmed.startsWith('['))) return 'json';
    return 'text';
  }
  return 'text';
}

function convertRequest(item, ctx, warnings) {
  const r = typeof item.request === 'string' ? { method: 'GET', url: item.request } : item.request;
  const method = String(r.method || 'GET').toUpperCase();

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
  const params = urlParams(raw);
  if (r.url && typeof r.url === 'object' && Array.isArray(r.url.query)) {
    for (const q of r.url.query) {
      if (!q || !q.key) continue;
      const hit = params.find((p) => p.key === q.key);
      const d = rowDesc(q.description);
      if (hit && d) hit.description = d;
    }
  }

  // ---- headers ----
  const headers = [];
  for (const hh of r.header || []) {
    if (!hh || hh.disabled) continue;
    const k = typeof hh === 'string' ? hh.split(':')[0] : (hh.key || '');
    if (!k) continue;
    const v = typeof hh === 'string' ? hh.slice(hh.indexOf(':') + 1).trim() : (hh.value ?? '');
    const row = { key: k, value: v, enabled: true };
    const d = typeof hh === 'object' ? rowDesc(hh.description) : '';
    if (d) row.description = d;
    headers.push(row);
  }

  // ---- auth：请求有自己的用请求的；没有但集合有 → inherit；集合没有 → none ----
  const own = r.auth && r.auth.type && r.auth.type !== 'inherit' ? r.auth : null;
  let auth = { ...EMPTY_AUTH };
  if (own) {
    if (own.type === 'noauth') auth = { ...EMPTY_AUTH, type: 'none' };
    else auth = parseAuth(own, warnings) || { ...EMPTY_AUTH, type: 'none' };
  } else if (ctx.auth) {
    auth = { ...EMPTY_AUTH, type: 'inherit' };
  }

  // ---- body ----
  let bodyMode = 'none';
  let rawLang = '';
  let bodyText = '';
  let bodyForm = [];
  let bodyMultipart = [];
  let bodyFile = '';
  let graphqlQuery = '';
  let graphqlVariables = '';
  const b = r.body;
  if (b && b.mode) {
    if (b.mode === 'raw') {
      bodyText = typeof b.raw === 'string' ? b.raw : '';
      if (bodyText !== '') {
        rawLang = rawLangOfBody(b, bodyText);
        bodyMode = rawLang === 'json' ? 'json' : 'text';
      }
    } else if (b.mode === 'urlencoded') {
      for (const x of b.urlencoded || []) {
        if (!x || x.disabled) continue;
        const row = { key: x.key || '', value: x.value ?? '', type: 'text', description: rowDesc(x.description), enabled: true };
        bodyForm.push(row);
      }
      bodyMode = bodyForm.length ? 'form' : 'none';
    } else if (b.mode === 'formdata') {
      for (const x of b.formdata || []) {
        if (!x || x.disabled) continue;
        const desc = rowDesc(x.description);
        if (x.type === 'file') {
          let src = x.src;
          if (Array.isArray(src)) src = src[0] || '';
          if (src && typeof src === 'object') src = src.src || '';
          if (!src || typeof src !== 'string') warnings.files += 1;
          bodyMultipart.push({
            key: x.key || '',
            value: '',
            type: 'file',
            filePath: typeof src === 'string' ? src : '',
            description: desc,
            enabled: true,
          });
        } else {
          bodyMultipart.push({ key: x.key || '', value: x.value ?? '', type: 'text', filePath: '', description: desc, enabled: true });
        }
      }
      bodyMode = bodyMultipart.length ? 'multipart' : 'none';
    } else if (b.mode === 'graphql') {
      graphqlQuery = (b.graphql && b.graphql.query) || '';
      graphqlVariables = (b.graphql && b.graphql.variables) || '';
      bodyMode = 'graphql';
    } else if (b.mode === 'file') {
      const src = b.file && b.file.src;
      bodyFile = typeof src === 'string' ? src : '';
      if (bodyFile) bodyMode = 'binary';
      else warnings.files += 1;
    }
  }

  // ---- 示例响应（item.response）----
  const examples = [];
  for (const res of item.response || []) {
    if (!res) continue;
    examples.push({
      name: res.name || `示例 ${examples.length + 1}`,
      status: Number(res.code) || 200,
      headers: (res.header || []).filter((hh) => hh && !hh.disabled).map((hh) => [hh.key || '', hh.value ?? '']),
      body: typeof res.body === 'string' ? res.body : '',
    });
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
    rawLang,
    bodyText,
    bodyForm,
    bodyMultipart,
    bodyFile,
    graphqlQuery,
    graphqlVariables,
    auth,
    description: descText(item.description),
    preRequestScript: scriptFromEvents(item.event, 'prerequest'),
    testScript: scriptFromEvents(item.event, 'test'),
    examples,
  };
}

/** Postman 环境文件（Export Environment）→ { name, vars } */
export function fromPostmanEnvironment(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.values)) {
    throw new Error('不是 Postman 环境文件（缺少 values 字段）');
  }
  const vars = [];
  for (const v of json.values) {
    if (!v || !v.key || v.enabled === false || v.disabled === true) continue;
    vars.push({ key: v.key, value: v.value ?? '', enabled: true });
  }
  return { name: json.name || '导入的环境', vars };
}

// ---------------------------------------------------------------- 导出

export function toPostman(col) {
  const out = {
    info: {
      _postman_id: col.id,
      name: col.name || '未命名集合',
      description: col.description || '',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: (col.items || []).map(itemToPostman),
  };
  const vars = (col.variables || [])
    .filter((v) => v && v.key)
    .map((v) => (v.enabled === false ? { key: v.key, value: v.value ?? '', type: 'string', disabled: true } : { key: v.key, value: v.value ?? '', type: 'string' }));
  if (vars.length) out.variable = vars;
  const ev = eventsFromScripts(col.preRequestScript, col.testScript);
  if (ev.length) out.event = ev;
  const colAuth = authToPostman(col.auth);
  if (colAuth) out.auth = colAuth;
  return out;
}

function bodyToPostman(it) {
  if (it.bodyMode === 'graphql') {
    return { mode: 'graphql', graphql: { query: it.graphqlQuery || '', variables: it.graphqlVariables || '' } };
  }
  if (it.bodyMode === 'json') {
    return { mode: 'raw', raw: it.bodyText || '', options: { raw: { language: 'json' } } };
  }
  if (it.bodyMode === 'text') {
    const allowed = ['text', 'javascript', 'html', 'xml'];
    const lang = allowed.includes(it.rawLang) ? it.rawLang : 'text';
    return { mode: 'raw', raw: it.bodyText || '', options: { raw: { language: lang } } };
  }
  if (it.bodyMode === 'form') {
    const rows = (it.bodyForm || [])
      .filter((x) => x.enabled !== false && (x.key || x.value))
      .map((x) => {
        const row = { key: x.key || '', value: x.value ?? '', type: 'text' };
        if (x.description) row.description = x.description;
        return row;
      });
    return rows.length ? { mode: 'urlencoded', urlencoded: rows } : undefined;
  }
  if (it.bodyMode === 'multipart') {
    const rows = (it.bodyMultipart || [])
      .filter((x) => x.enabled !== false && (x.key || x.value || x.filePath))
      .map((x) => {
        if (x.type === 'file') {
          const row = { key: x.key || '', type: 'file', src: x.filePath || '' };
          if (x.description) row.description = x.description;
          return row;
        }
        const row = { key: x.key || '', value: x.value ?? '', type: 'text' };
        if (x.description) row.description = x.description;
        return row;
      });
    return rows.length ? { mode: 'formdata', formdata: rows } : undefined;
  }
  if (it.bodyMode === 'binary' && it.bodyFile) {
    return { mode: 'file', file: { src: it.bodyFile } };
  }
  return undefined;
}

function itemToPostman(it) {
  if (it.kind === 'folder' || Array.isArray(it.items)) {
    const folder = {
      name: it.name || '未命名文件夹',
      description: it.description || '',
      item: (it.items || []).map(itemToPostman),
    };
    const ev = eventsFromScripts(it.preRequestScript, it.testScript);
    if (ev.length) folder.event = ev;
    return folder;
  }
  const url = it.url || '';
  const query = (it.params || [])
    .filter((p) => p.enabled !== false && (p.key || p.value))
    .map((p) => {
      const row = { key: p.key || '', value: p.value ?? '' };
      if (p.description) row.description = p.description;
      return row;
    });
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
      .map((hh) => {
        const row = { key: hh.key, value: hh.value ?? '', type: 'text' };
        if (hh.description) row.description = hh.description;
        return row;
      }),
    url: u,
  };
  const body = bodyToPostman(it);
  if (body) request.body = body;
  if (it.auth && it.auth.type === 'none') {
    request.auth = { type: 'noauth' };
  } else if (it.auth && it.auth.type && it.auth.type !== 'inherit') {
    const pa = authToPostman(it.auth);
    if (pa) request.auth = pa;
  }
  if (it.description) request.description = it.description;

  const out = { name: it.name || '未命名请求', request };
  if (it.description) out.description = it.description;
  const ev = eventsFromScripts(it.preRequestScript, it.testScript);
  if (ev.length) out.event = ev;
  if (Array.isArray(it.examples) && it.examples.length) {
    out.response = it.examples.map((ex) => ({
      name: ex.name || '示例',
      originalRequest: { method: request.method, header: request.header, url: request.url },
      status: 'OK',
      code: Number(ex.status) || 200,
      _postman_previewlanguage: 'text',
      header: (ex.headers || []).map(([k, v]) => ({ key: k, value: v ?? '' })),
      body: ex.body || '',
    }));
  }
  return out;
}
