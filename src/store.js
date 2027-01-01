// 数据模型 + 持久化（进程内全量 db，改动后 debounce 落盘）

import { storeLoad, storeSave } from './api.js';

export const uid = () =>
  Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

export function newRequest(partial = {}) {
  return {
    kind: 'request',
    id: uid(),
    name: '未命名请求',
    method: 'GET',
    url: '',
    params: [],
    headers: [],
    bodyMode: 'none', // none | json | text | form | multipart | binary | graphql
    rawLang: '', // raw 的内容类型：text | javascript | json | html | xml
    bodyText: '',
    bodyForm: [],
    bodyMultipart: [],
    bodyFile: '',
    graphqlQuery: '',
    graphqlVariables: '',
    auth: { type: 'none', token: '', username: '', password: '' },
    preRequestScript: '',
    testScript: '',
    examples: [],
    ...partial,
  };
}

export const db = {
  collections: [], // [{id, name, items: [...], variables?: [...]}]
  environments: [], // [{id, name, vars: [{key, value, enabled}]}]
  globals: [], // 全局变量 [{key, value, enabled}]
  activeEnvId: null,
  history: [], // [{id, ts, method, url, status, ok, durationMs, request}]
  cookies: [], // [{name, value, domain, path, expires}]
  monitors: [], // [{id, name, collectionId, intervalMin, enabled, lastRunAt, lastStatus, lastMsg, history}]
  runHistory: {}, // { collectionId: [{ts, total, failed, failedTests, failedKeys[]}] } 最近 5 次运行
  settings: { timeoutMs: 60000, followRedirects: true, verifyTls: true, proxy: '', clientCert: '', clientKey: '', caCert: '' },
};

export async function loadDb() {
  try {
    const raw = await storeLoad();
    if (raw && raw.trim()) {
      const parsed = JSON.parse(raw);
      for (const k of Object.keys(db)) {
        if (parsed[k] !== undefined && parsed[k] !== null) db[k] = parsed[k];
      }
      db.settings = { ...{ timeoutMs: 60000, followRedirects: true, verifyTls: true, proxy: '', clientCert: '', clientKey: '', caCert: '' }, ...db.settings };
      migrateDb();
    }
  } catch (e) {
    console.error('读取本地数据失败', e);
  }
}

/** 老数据 (collection.requests 平铺) → 树形 items (folder/request) */
export function migrateDb() {
  for (const col of db.collections || []) {
    if (!Array.isArray(col.items)) {
      col.items = (col.requests || []).map((r) => ({ kind: 'request', ...r }));
      delete col.requests;
    }
    fixKinds(col.items);
  }
}

function fixKinds(items) {
  for (const it of items || []) {
    if (!it.kind) it.kind = Array.isArray(it.items) ? 'folder' : 'request';
    if (Array.isArray(it.items)) fixKinds(it.items);
  }
}

// ---------- 集合树 helpers ----------

/** 在 items 树里按 id 找请求节点 */
export function findRequest(items, id) {
  for (const it of items || []) {
    if (it.kind === 'folder' || Array.isArray(it.items)) {
      const hit = findRequest(it.items, id);
      if (hit) return hit;
    } else if (it.id === id) {
      return it;
    }
  }
  return null;
}

/** 在 items 树里按 id 找请求节点，同时返回祖先文件夹链 */
export function findRequestWithAncestors(items, id, ancestors = []) {
  for (const it of items || []) {
    if (it.kind === 'folder' || Array.isArray(it.items)) {
      const hit = findRequestWithAncestors(it.items, id, [...ancestors, it]);
      if (hit) return hit;
    } else if (it.id === id) {
      return { item: it, ancestors };
    }
  }
  return null;
}

/** 定位节点：返回 { item, parentItems, index }（parentItems 就是它所在的那个数组，拖拽排序用） */
export function locateItem(collection, id) {
  function walk(arr) {
    for (let i = 0; i < arr.length; i += 1) {
      const it = arr[i];
      if (it.id === id) return { item: it, parentItems: arr, index: i };
      if (Array.isArray(it.items)) {
        const hit = walk(it.items);
        if (hit) return hit;
      }
    }
    return null;
  }
  return walk((collection && collection.items) || []);
}

/** 删掉 items 树里 id 对应的节点（递归） */
export function removeItemById(items, id) {
  if (!Array.isArray(items)) return false;
  const idx = items.findIndex((it) => it.id === id);
  if (idx >= 0) {
    items.splice(idx, 1);
    return true;
  }
  for (const it of items) {
    if (Array.isArray(it.items) && removeItemById(it.items, id)) return true;
  }
  return false;
}

/** 收集节点（文件夹则递归）下所有请求 id */
export function collectRequestIds(item) {
  const out = [];
  if (!item) return out;
  if (item.kind === 'folder' || Array.isArray(item.items)) {
    for (const c of item.items || []) out.push(...collectRequestIds(c));
  } else if (item.id) {
    out.push(item.id);
  }
  return out;
}

/** 统计文件夹/集合下有多少个请求 */
export function countRequests(items) {
  let n = 0;
  for (const it of items || []) {
    if (it.kind === 'folder' || Array.isArray(it.items)) n += countRequests(it.items);
    else n += 1;
  }
  return n;
}

let saveTimer = null;
export function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await storeSave(JSON.stringify(db));
    } catch (e) {
      console.error('保存失败', e);
    }
  }, 300);
}

// ---------- 环境变量 ----------

function collectVars(list, out) {
  for (const v of list || []) {
    if (v && v.enabled !== false && v.key) out[v.key] = v.value ?? '';
  }
}

/** 变量合并：全局 < 集合 < 环境（后者覆盖前者），跟 Postman 作用域一致 */
export function activeVars(collectionId) {
  const out = {};
  collectVars(db.globals, out);
  if (collectionId) {
    const col = (db.collections || []).find((c) => c.id === collectionId);
    if (col) collectVars(col.variables, out);
  }
  const env = (db.environments || []).find((e) => e.id === db.activeEnvId);
  if (env) collectVars(env.vars, out);
  return out;
}

function uuidv4() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** Postman 风格动态变量：$randomInt / $guid / $timestamp / $isoTimestamp / $randomEmail ... */
function dynamicVar(name) {
  switch (name) {
    case '$randomInt': return String(Math.floor(Math.random() * 1000));
    case '$guid':
    case '$randomUUID': return uuidv4();
    case '$timestamp': return String(Math.floor(Date.now() / 1000));
    case '$isoTimestamp': return new Date().toISOString();
    case '$randomEmail': return `user${Math.floor(Math.random() * 100000)}@example.com`;
    case '$randomBoolean': return Math.random() < 0.5 ? 'true' : 'false';
    default: return null;
  }
}

export function interpolate(str, vars) {
  if (str == null) return '';
  return String(str).replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m, name) => {
    if (vars && Object.prototype.hasOwnProperty.call(vars, name)) return vars[name];
    const d = dynamicVar(name);
    return d != null ? d : m;
  });
}

// ---------- Cookie Jar ----------

/** 解析响应里的 Set-Cookie，存进本地 cookie 罐 */
export function storeCookiesFromResponse(url, headers) {
  let host = '';
  try { host = new URL(url).hostname; } catch { return; }
  if (!host) return;
  for (const [k, v] of headers || []) {
    if (String(k).toLowerCase() !== 'set-cookie') continue;
    const parts = String(v).split(';').map((s) => s.trim());
    const nv = parts.shift() || '';
    const eq = nv.indexOf('=');
    if (eq <= 0) continue;
    const name = nv.slice(0, eq).trim();
    const value = nv.slice(eq + 1).trim();
    let domain = host;
    let path = '/';
    let expires = null;
    let httpOnly = false;
    let secure = false;
    for (const at of parts) {
      const i = at.indexOf('=');
      const key = (i < 0 ? at : at.slice(0, i)).toLowerCase();
      const val = i < 0 ? '' : at.slice(i + 1);
      if (key === 'domain') domain = val.replace(/^\./, '').toLowerCase();
      else if (key === 'path') path = val || '/';
      else if (key === 'max-age') { const n = Number(val); if (!Number.isNaN(n)) expires = Date.now() + n * 1000; }
      else if (key === 'expires') { const t = Date.parse(val); if (!Number.isNaN(t)) expires = t; }
      else if (key === 'httponly') httpOnly = true;
      else if (key === 'secure') secure = true;
    }
    db.cookies = (db.cookies || []).filter((c) => !(c.domain === domain && c.path === path && c.name === name));
    if (expires && expires < Date.now()) continue; // 过期即删除
    db.cookies.push({ name, value, domain, path, expires, httpOnly, secure });
  }
  if (db.cookies.length > 500) db.cookies = db.cookies.slice(-500);
}

/** 当前 URL 能带上的 Cookie 头 */
export function cookieHeaderFor(url) {
  let u;
  try { u = new URL(url); } catch { return ''; }
  const host = u.hostname.toLowerCase();
  const path = u.pathname || '/';
  const now = Date.now();
  const hit = (db.cookies || []).filter((c) => {
    const hostOk = host === c.domain || host.endsWith('.' + c.domain);
    const pathOk = path.startsWith(c.path || '/');
    const expOk = !c.expires || c.expires > now;
    return hostOk && pathOk && expOk;
  });
  return hit.map((c) => `${c.name}=${c.value}`).join('; ');
}

// ---------- URL <-> query params ----------

function dec(s) {
  try {
    return decodeURIComponent(String(s).replace(/\+/g, ' '));
  } catch {
    return String(s);
  }
}

export function urlParams(url) {
  const q = (url || '').split('#')[0];
  const qi = q.indexOf('?');
  if (qi < 0) return [];
  return q
    .slice(qi + 1)
    .split('&')
    .filter((p) => p.trim() !== '')
    .map((p) => {
      const i = p.indexOf('=');
      if (i < 0) return { key: dec(p), value: '', enabled: true };
      return { key: dec(p.slice(0, i)), value: dec(p.slice(i + 1)), enabled: true };
    });
}

export function applyParams(url, params) {
  const hashIdx = (url || '').indexOf('#');
  const hash = hashIdx >= 0 ? url.slice(hashIdx) : '';
  const base = (hashIdx >= 0 ? url.slice(0, hashIdx) : url || '').split('?')[0];
  const active = (params || []).filter((p) => p.enabled !== false && (p.key || p.value));
  if (!active.length) return base + hash;
  const qs = active
    .map((p) => `${encodeURIComponent(p.key || '')}=${encodeURIComponent(p.value ?? '')}`)
    .join('&');
  return `${base}?${qs}${hash}`;
}

export function clampHistory() {
  if (db.history.length > 300) db.history.length = 300;
}
