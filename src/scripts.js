// 脚本引擎：pm.* shim（Postman 兼容子集）+ Chai 风格 expect
// 在前端 webview 里直接 new Function 执行用户脚本，支持 async/await。

import { db, interpolate } from './store.js';
import * as api from './api.js';
import CryptoJS from './cryptojs.js';

function errStr(e) {
  if (!e) return String(e);
  return e.message ? e.message : String(e);
}

function fmtVal(v) {
  if (typeof v === 'string') return JSON.stringify(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i]));
  }
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
}

/** Chai 风格轻量 expect：expect(x).to.equal(y) / .to.be.above(n) / .to.have.property(k) / .not... */
export function expect(actual) {
  const st = { negate: false, deep: false };

  const check = (cond, msg) => {
    const pass = st.negate ? !cond : cond;
    if (!pass) throw new Error(msg);
  };

  const self = {};

  // 链式修饰词（属性访问，无副作用）
  for (const key of ['to', 'be', 'been', 'is', 'that', 'which', 'and', 'has', 'have', 'with', 'at', 'of', 'same']) {
    Object.defineProperty(self, key, { get: () => self });
  }
  Object.defineProperty(self, 'not', { get: () => { st.negate = !st.negate; return self; } });
  Object.defineProperty(self, 'deep', { get: () => { st.deep = true; return self; } });

  self.equal = (v) => {
    check(st.deep ? deepEqual(actual, v) : actual === v, `期望 ${fmtVal(actual)} ${st.negate ? '不等于' : '等于'} ${fmtVal(v)}`);
    return self;
  };
  self.eql = (v) => {
    check(deepEqual(actual, v), `期望 ${fmtVal(actual)} 深等于 ${fmtVal(v)}`);
    return self;
  };
  self.equals = self.equal;
  self.a = (t) => {
    const type = String(t).toLowerCase();
    let ok;
    if (type === 'array') ok = Array.isArray(actual);
    else if (type === 'null') ok = actual === null;
    else if (type === 'object') ok = actual !== null && typeof actual === 'object' && !Array.isArray(actual);
    else ok = typeof actual === type;
    check(ok, `期望 ${fmtVal(actual)} 类型是 ${t}`);
    return self;
  };
  self.an = self.a;
  self.include = (v) => {
    let ok;
    if (typeof actual === 'string') ok = actual.includes(String(v));
    else if (Array.isArray(actual)) ok = actual.some((x) => (st.deep ? deepEqual(x, v) : x === v));
    else if (actual && typeof actual === 'object') ok = Object.prototype.hasOwnProperty.call(actual, v);
    else ok = false;
    check(ok, `期望 ${fmtVal(actual)} ${st.negate ? '不包含' : '包含'} ${fmtVal(v)}`);
    return self;
  };
  self.property = (key, val) => {
    const has = actual != null && Object.prototype.hasOwnProperty.call(Object(actual), key);
    check(has, `期望对象 ${st.negate ? '不' : ''}包含属性 ${key}`);
    if (arguments.length > 1) check(deepEqual(actual[key], val), `期望属性 ${key} 等于 ${fmtVal(val)}，实际 ${fmtVal(actual[key])}`);
    return self;
  };
  self.above = (n) => { check(actual > n, `期望 ${fmtVal(actual)} 大于 ${n}`); return self; };
  self.below = (n) => { check(actual < n, `期望 ${fmtVal(actual)} 小于 ${n}`); return self; };
  self.least = (n) => { check(actual >= n, `期望 ${fmtVal(actual)} 不小于 ${n}`); return self; };
  self.most = (n) => { check(actual <= n, `期望 ${fmtVal(actual)} 不大于 ${n}`); return self; };
  self.match = (re) => { check(new RegExp(re).test(String(actual)), `期望 ${fmtVal(actual)} 匹配 ${re}`); return self; };
  self.oneOf = (list) => { check(Array.isArray(list) && list.some((x) => deepEqual(x, actual)), `期望 ${fmtVal(actual)} 属于 ${fmtVal(list)}`); return self; };
  self.lengthOf = (n) => { check(actual != null && actual.length === n, `期望长度 ${n}，实际 ${actual == null ? 'undefined' : actual.length}`); return self; };

  for (const [key, expected] of [['true', true], ['false', false], ['null', null], ['undefined', undefined]]) {
    Object.defineProperty(self, key, {
      get: () => {
        check(actual === expected, `期望 ${fmtVal(actual)} 是 ${key}`);
        return self;
      },
    });
  }
  Object.defineProperty(self, 'empty', {
    get: () => {
      let isEmpty;
      if (typeof actual === 'string' || Array.isArray(actual)) isEmpty = actual.length === 0;
      else if (actual && typeof actual === 'object') isEmpty = Object.keys(actual).length === 0;
      else isEmpty = actual == null;
      check(isEmpty, `期望 ${fmtVal(actual)} 为空`);
      return self;
    },
  });
  Object.defineProperty(self, 'ok', { get: () => { check(!!actual, `期望 ${fmtVal(actual)} 为真`); return self; } });

  return self;
}

function scoped(listGetter) {
  return {
    get(name) {
      const row = (listGetter() || []).find((v) => v && v.key === name && v.enabled !== false);
      return row ? row.value : undefined;
    },
    set(name, value) {
      const list = listGetter();
      if (!list) return;
      let row = list.find((v) => v && v.key === name);
      if (!row) {
        row = { key: name, value: '', enabled: true };
        list.push(row);
      }
      row.value = value == null ? '' : String(value);
      row.enabled = true;
    },
    unset(name) {
      const list = listGetter();
      if (!list) return;
      const i = list.findIndex((v) => v && v.key === name);
      if (i >= 0) list.splice(i, 1);
    },
    has(name) {
      return (listGetter() || []).some((v) => v && v.key === name && v.enabled !== false);
    },
    toObject() {
      const o = {};
      for (const v of listGetter() || []) {
        if (v && v.enabled !== false && v.key) o[v.key] = v.value;
      }
      return o;
    },
  };
}

function makeResponseApi(response) {
  if (!response) return undefined;
  let parsed = false;
  let jsonVal;
  const headers = response.headers || [];
  const headerGet = (k) => {
    const hit = headers.find(([kk]) => String(kk).toLowerCase() === String(k).toLowerCase());
    return hit ? hit[1] : undefined;
  };
  return {
    code: response.status,
    status: response.statusText,
    responseTime: response.durationMs,
    size: response.sizeBytes,
    text: () => response.bodyText || '',
    json: () => {
      if (!parsed) {
        parsed = true;
        try {
          jsonVal = JSON.parse(response.bodyText || '');
        } catch (e) {
          throw new Error('响应不是合法 JSON: ' + e.message);
        }
      }
      return jsonVal;
    },
    headers: { get: headerGet, has: (k) => headerGet(k) !== undefined, toObject: () => Object.fromEntries(headers) },
    to: {
      get have() {
        return {
          status(code) {
            if (response.status !== code) throw new Error(`期望状态码 ${code}，实际 ${response.status}`);
          },
          header(k, v) {
            const got = headerGet(k);
            if (got === undefined) throw new Error(`期望包含响应头 ${k}`);
            if (v !== undefined && got !== v) throw new Error(`期望响应头 ${k} = ${v}，实际 ${got}`);
          },
        };
      },
      get not() {
        return {
          get have() {
            return {
              status(code) {
                if (response.status === code) throw new Error(`期望状态码不是 ${code}`);
              },
            };
          },
        };
      },
    },
  };
}

/**
 * 建一个脚本运行时。
 * opts: { phase: 'pre'|'test', built, draft, response, localVars, collectionId, requestName, iteration }
 * 返回 { pm, console, logs, errors, hdrOps, run(codes) }
 */
export function createScriptRuntime(opts = {}) {
  const logs = [];
  const errors = [];
  const hdrOps = [];
  const tests = [];
  const localVars = opts.localVars || {};

  const consoleShim = {
    log: (...a) => logs.push(a.map((x) => (typeof x === 'string' ? x : fmtVal(x))).join(' ')),
    info: (...a) => logs.push(a.map((x) => (typeof x === 'string' ? x : fmtVal(x))).join(' ')),
    warn: (...a) => logs.push('[warn] ' + a.map((x) => (typeof x === 'string' ? x : fmtVal(x))).join(' ')),
    error: (...a) => logs.push('[error] ' + a.map((x) => (typeof x === 'string' ? x : fmtVal(x))).join(' ')),
  };

  const envScope = scoped(() => {
    const e = (db.environments || []).find((x) => x.id === db.activeEnvId);
    return e ? e.vars : null;
  });
  const colScope = scoped(() => {
    const c = (db.collections || []).find((x) => x.id === opts.collectionId);
    if (!c) return null;
    if (!Array.isArray(c.variables)) c.variables = [];
    return c.variables;
  });
  const globScope = scoped(() => {
    if (!Array.isArray(db.globals)) db.globals = [];
    return db.globals;
  });

  const localScope = {
    get: (n) => (n in localVars ? localVars[n] : undefined),
    set: (n, v) => { localVars[n] = v == null ? '' : String(v); },
    unset: (n) => { delete localVars[n]; },
    has: (n) => n in localVars,
    toObject: () => ({ ...localVars }),
  };

  const allVars = () => ({
    ...globScope.toObject(),
    ...colScope.toObject(),
    ...envScope.toObject(),
    ...localScope.toObject(),
  });

  const variables = {
    get: (name) => {
      const v = allVars();
      return Object.prototype.hasOwnProperty.call(v, name) ? v[name] : undefined;
    },
    set: (name, value) => localScope.set(name, value),
    replaceIn: (str) => interpolate(str, allVars()),
    toObject: () => allVars(),
  };

  const headerList = () => (opts.built ? opts.built.headers : []);
  const headersApi = {
    add(h) {
      if (!h || !h.key) return;
      headerList().push([h.key, h.value == null ? '' : String(h.value)]);
      hdrOps.push({ op: 'add', key: h.key, value: h.value == null ? '' : String(h.value) });
    },
    upsert(h) {
      if (!h || !h.key) return;
      const list = headerList();
      const i = list.findIndex(([k]) => String(k).toLowerCase() === String(h.key).toLowerCase());
      const v = h.value == null ? '' : String(h.value);
      if (i >= 0) list[i] = [h.key, v];
      else list.push([h.key, v]);
      hdrOps.push({ op: 'upsert', key: h.key, value: v });
    },
    remove(key) {
      const list = headerList();
      const i = list.findIndex(([k]) => String(k).toLowerCase() === String(key).toLowerCase());
      if (i >= 0) list.splice(i, 1);
      hdrOps.push({ op: 'remove', key: String(key) });
    },
    get(key) {
      const hit = headerList().find(([k]) => String(k).toLowerCase() === String(key).toLowerCase());
      return hit ? hit[1] : undefined;
    },
    has(key) {
      return !!headerList().find(([k]) => String(k).toLowerCase() === String(key).toLowerCase());
    },
    toObject: () => Object.fromEntries(headerList()),
  };

  const requestApi = {
    get method() { return opts.built ? opts.built.method : (opts.draft && opts.draft.method) || 'GET'; },
    get url() { return opts.built ? opts.built.url : (opts.draft && opts.draft.url) || ''; },
    headers: headersApi,
  };

  const runTest = (name, fn) => {
    const t0 = Date.now();
    const rec = { name: String(name), pass: false, error: '', durationMs: 0 };
    try {
      const ret = fn();
      if (ret && typeof ret.then === 'function') {
        return ret.then(
          () => { rec.pass = true; rec.durationMs = Date.now() - t0; return rec; },
          (e) => { rec.pass = false; rec.error = errStr(e); rec.durationMs = Date.now() - t0; return rec; },
        );
      }
      rec.pass = true;
      rec.durationMs = Date.now() - t0;
      return Promise.resolve(rec);
    } catch (e) {
      rec.pass = false;
      rec.error = errStr(e);
      rec.durationMs = Date.now() - t0;
      return Promise.resolve(rec);
    }
  };

  const sendRequestApi = (req, cb) => {
    let built;
    if (typeof req === 'string') {
      built = { method: 'GET', url: interpolate(req, allVars()), headers: [], body: null };
    } else {
      const url = typeof req.url === 'string' ? req.url : (req.url && req.url.raw) || '';
      const headers = [];
      if (Array.isArray(req.header)) {
        for (const h of req.header) if (h && h.key) headers.push([h.key, h.value == null ? '' : String(h.value)]);
      } else if (req.headers) {
        for (const [k, v] of Object.entries(req.headers)) headers.push([k, String(v)]);
      }
      let body = null;
      if (typeof req.body === 'string') body = req.body;
      else if (req.body && typeof req.body === 'object') body = JSON.stringify(req.body);
      built = { method: String(req.method || 'GET').toUpperCase(), url: interpolate(url, allVars()), headers, body };
    }
    const p = api
      .sendRequest({
        method: built.method,
        url: built.url,
        headers: built.headers,
        body: built.body,
        timeoutMs: Number(db.settings.timeoutMs) || 60000,
        followRedirects: db.settings.followRedirects !== false,
        verifyTls: db.settings.verifyTls !== false,
      })
      .then((resp) => {
        const r = makeResponseApi(resp);
        if (cb) cb(null, r);
        return r;
      })
      .catch((e) => {
        if (cb) cb(e);
        throw e;
      });
    return p;
  };

  const pm = {
    info: {
      eventName: opts.phase === 'pre' ? 'prerequest' : 'test',
      iteration: opts.iteration || 1,
      requestName: opts.requestName || '',
    },
    environment: envScope,
    collectionVariables: colScope,
    globals: globScope,
    variables,
    expect,
    response: makeResponseApi(opts.response),
    request: requestApi,
    test: (name, fn) => { tests.push(runTest(name, fn)); },
    sendRequest: sendRequestApi,
  };

  return {
    pm,
    console: consoleShim,
    logs,
    errors,
    hdrOps,
    async run(codes) {
      for (const code of codes || []) {
        if (!code || !String(code).trim()) continue;
        try {
          const requireShim = (name) => {
            if (/^crypto-js$/.test(String(name))) return CryptoJS;
            throw new Error('require 只支持 crypto-js：' + name);
          };
          const fn = new Function('pm', 'console', 'CryptoJS', 'require', String(code));
          const ret = fn(pm, consoleShim, CryptoJS, requireShim);
          if (ret && typeof ret.then === 'function') await ret;
        } catch (e) {
          errors.push(errStr(e));
          logs.push('[脚本错误] ' + errStr(e));
        }
      }
      return await Promise.all(tests);
    },
  };
}
