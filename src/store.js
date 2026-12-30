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
    bodyMode: 'none', // none | json | text | form
    bodyText: '',
    bodyForm: [],
    auth: { type: 'none', token: '', username: '', password: '' },
    ...partial,
  };
}

export const db = {
  collections: [], // [{id, name, requests: [request]}]
  environments: [], // [{id, name, vars: [{key, value, enabled}]}]
  activeEnvId: null,
  history: [], // [{id, ts, method, url, status, ok, durationMs, request}]
  settings: { timeoutMs: 60000, followRedirects: true, verifyTls: true },
};

export async function loadDb() {
  try {
    const raw = await storeLoad();
    if (raw && raw.trim()) {
      const parsed = JSON.parse(raw);
      for (const k of Object.keys(db)) {
        if (parsed[k] !== undefined && parsed[k] !== null) db[k] = parsed[k];
      }
      db.settings = { ...{ timeoutMs: 60000, followRedirects: true, verifyTls: true }, ...db.settings };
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

export function activeVars() {
  const env = db.environments.find((e) => e.id === db.activeEnvId);
  const out = {};
  if (env) {
    for (const v of env.vars || []) {
      if (v.enabled !== false && v.key) out[v.key] = v.value ?? '';
    }
  }
  return out;
}

export function interpolate(str, vars) {
  if (!str) return str ?? '';
  return String(str).replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m, name) => (name in vars ? vars[name] : m));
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
