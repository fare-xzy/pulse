// 一次请求的完整执行：组装（变量/鉴权/Cookie/Body）→ 前置脚本 → 发送 → 后置脚本
// 主界面「发送」和 Collection Runner 共用。

import * as api from './api.js';
import {
  db,
  activeVars,
  interpolate,
  storeCookiesFromResponse,
  cookieHeaderFor,
  findRequestWithAncestors,
} from './store.js';
import { createScriptRuntime } from './scripts.js';
import { normalizeJsonc } from './jsonc.js';

export function btoaUtf8(s) {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** 组装真正要发的请求（变量替换、鉴权头、Cookie、Body）→ { method, url, headers, body, multipart, bodyFile } */
export async function buildRequest(draft, vars) {
  const d = draft || {};
  let url = interpolate((d.url || '').trim(), vars);
  if (!url) url = '';
  else if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = 'http://' + url;

  const headers = [];
  const seenLower = new Set();
  for (const row of d.headers || []) {
    if (row.enabled === false || !row.key) continue;
    const k = interpolate(row.key, vars);
    headers.push([k, interpolate(row.value ?? '', vars)]);
    seenLower.add(k.toLowerCase());
  }

  // ---- Auth ----
  const auth = d.auth || {};
  let digest = null;
  if (auth.type === 'bearer' && auth.token && !seenLower.has('authorization')) {
    headers.push(['Authorization', 'Bearer ' + interpolate(auth.token, vars)]);
    seenLower.add('authorization');
  } else if (auth.type === 'basic' && !seenLower.has('authorization')) {
    headers.push(['Authorization', 'Basic ' + btoaUtf8(`${interpolate(auth.username || '', vars)}:${interpolate(auth.password || '', vars)}`)]);
    seenLower.add('authorization');
  } else if (auth.type === 'digest') {
    // Digest 是挑战-响应：这里只把账密传给后端，由 Rust 在 401 后算 response 重发
    digest = { username: interpolate(auth.username || '', vars), password: interpolate(auth.password || '', vars) };
  } else if (auth.type === 'apikey' && auth.apiKey && auth.apiKey.key) {
    const k = interpolate(auth.apiKey.key, vars);
    const v = interpolate(auth.apiKey.value || '', vars);
    if (auth.apiKey.placement === 'query') {
      url += (url.includes('?') ? '&' : '?') + `${encodeURIComponent(k)}=${encodeURIComponent(v)}`;
    } else if (!seenLower.has(k.toLowerCase())) {
      headers.push([k, v]);
      seenLower.add(k.toLowerCase());
    }
  } else if (auth.type === 'oauth2' && auth.oauth2) {
    const o = auth.oauth2;
    if (o.mode !== 'authcode' && (!o.accessToken || (o.expiresAt && o.expiresAt < Date.now() + 5000)) && o.tokenUrl) {
      try {
        const tok = await api.oauth2Token({
          tokenUrl: interpolate(o.tokenUrl || '', vars),
          clientId: interpolate(o.clientId || '', vars),
          clientSecret: interpolate(o.clientSecret || '', vars),
          scope: interpolate(o.scope || '', vars),
          timeoutMs: Number(db.settings.timeoutMs) || 60000,
          verifyTls: db.settings.verifyTls !== false,
        });
        if (tok && tok.ok && tok.accessToken) {
          o.accessToken = tok.accessToken;
          o.expiresAt = tok.expiresIn ? Date.now() + tok.expiresIn * 1000 : 0;
        }
      } catch (e) {
        console.error('OAuth2 取 Token 失败', e);
      }
    }
    if (o.accessToken && !seenLower.has('authorization')) {
      headers.push(['Authorization', 'Bearer ' + o.accessToken]);
      seenLower.add('authorization');
    }
  }

  // ---- Cookie Jar ----
  const cookieStr = cookieHeaderFor(url);
  if (cookieStr && !seenLower.has('cookie')) {
    headers.push(['Cookie', cookieStr]);
    seenLower.add('cookie');
  }

  // ---- Body ----
  let body = null;
  let multipart = null;
  let bodyFile = null;
  const hasCT = seenLower.has('content-type');
  if (d.bodyMode === 'json') {
    // raw JSON 里的 // 注释、/* */ 注释、尾逗号在发送前规范化掉（字符串里的 // 不动）
    const text = normalizeJsonc(interpolate(d.bodyText || '', vars));
    if (text.trim() !== '') {
      body = text;
      if (!hasCT) { headers.push(['Content-Type', 'application/json']); seenLower.add('content-type'); }
    }
  } else if (d.bodyMode === 'text') {
    const text = interpolate(d.bodyText || '', vars);
    if (text !== '') body = text;
    const lang = d.rawLang && d.rawLang !== 'json' ? d.rawLang : 'text';
    const rawCt = { text: 'text/plain', javascript: 'application/javascript', html: 'text/html', xml: 'application/xml' }[lang];
    if (text !== '' && rawCt && !hasCT) { headers.push(['Content-Type', rawCt]); seenLower.add('content-type'); }
  } else if (d.bodyMode === 'form') {
    const pairs = (d.bodyForm || []).filter((p) => p.enabled !== false && (p.key || p.value));
    if (pairs.length) {
      body = pairs.map((p) => `${encodeURIComponent(interpolate(p.key || '', vars))}=${encodeURIComponent(interpolate(p.value ?? '', vars))}`).join('&');
      if (!hasCT) { headers.push(['Content-Type', 'application/x-www-form-urlencoded']); seenLower.add('content-type'); }
    }
  } else if (d.bodyMode === 'multipart') {
    const parts = (d.bodyMultipart || [])
      .filter((p) => p.enabled !== false && p.key)
      .map((p) => ({
        key: interpolate(p.key, vars),
        type: p.type === 'file' ? 'file' : 'text',
        value: p.type === 'file' ? '' : interpolate(p.value || '', vars),
        filePath: p.type === 'file' ? (p.filePath || '') : '',
      }));
    if (parts.length) multipart = parts;
  } else if (d.bodyMode === 'binary') {
    bodyFile = d.bodyFile || '';
  } else if (d.bodyMode === 'graphql') {
    let varsObj = null;
    const vt = interpolate(d.graphqlVariables || '', vars).trim();
    if (vt) {
      try { varsObj = JSON.parse(vt); } catch (e) { throw new Error('GraphQL Variables 不是合法 JSON: ' + e.message); }
    }
    const payload = { query: interpolate(d.graphqlQuery || '', vars) };
    if (varsObj) payload.variables = varsObj;
    body = JSON.stringify(payload);
    if (!hasCT) { headers.push(['Content-Type', 'application/json']); seenLower.add('content-type'); }
  }

  return { method: (d.method || 'GET').toUpperCase(), url, headers, body, multipart, bodyFile, digest };
}

export function sendBuilt(built) {
  return api.sendRequest({
    method: built.method,
    url: built.url,
    headers: built.headers,
    body: built.body,
    multipart: built.multipart,
    bodyFile: built.bodyFile,
    timeoutMs: Number(db.settings.timeoutMs) || 60000,
    followRedirects: db.settings.followRedirects !== false,
    verifyTls: db.settings.verifyTls !== false,
    proxy: db.settings.proxy || '',
    digest: built.digest || null,
    clientCert: db.settings.clientCert || '',
    clientKey: db.settings.clientKey || '',
    caCert: db.settings.caCert || '',
  });
}

/** 脚本链：集合 → 各级文件夹 →（草稿本身，含未保存的改动） */
export function scriptsFor({ collectionId, requestId, draft }) {
  const chain = [];
  if (collectionId) {
    const col = (db.collections || []).find((c) => c.id === collectionId);
    if (col) {
      chain.push(col);
      if (requestId) {
        const hit = findRequestWithAncestors(col.items, requestId);
        if (hit) chain.push(...hit.ancestors);
      }
    }
  }
  if (draft) chain.push(draft);
  return {
    pre: chain.map((x) => x && x.preRequestScript).filter((s) => s && String(s).trim()),
    test: chain.map((x) => x && x.testScript).filter((s) => s && String(s).trim()),
  };
}

// 请求 auth 选「inherit」时用集合级 auth
function resolveAuth(draft, collectionId) {
  if (!draft || !draft.auth || draft.auth.type !== 'inherit') return draft;
  const col = collectionId ? (db.collections || []).find((c) => c.id === collectionId) : null;
  if (!col || !col.auth || !col.auth.type || col.auth.type === 'inherit') {
    return { ...draft, auth: { type: 'none' } };
  }
  return { ...draft, auth: col.auth };
}

function applyHdrOps(built, ops) {
  for (const op of ops || []) {
    const i = built.headers.findIndex(([k]) => String(k).toLowerCase() === String(op.key).toLowerCase());
    if (op.op === 'remove') {
      if (i >= 0) built.headers.splice(i, 1);
    } else if (op.op === 'upsert') {
      if (i >= 0) built.headers[i] = [op.key, op.value];
      else built.headers.push([op.key, op.value]);
    } else {
      built.headers.push([op.key, op.value]);
    }
  }
}

/**
 * 跑一次请求（含前置脚本 + 后置脚本/断言）。
 * 返回 { built, response, testResults, logs, scriptErrors, aborted, error }
 */
export async function runOne({ draft, collectionId = null, requestId = null, localVars = {}, iteration = 1, requestName = '' }) {
  const { pre, test } = scriptsFor({ collectionId, requestId, draft });
  const varsNow = () => ({ ...activeVars(collectionId), ...(localVars || {}) });

  let built;
  try {
    built = await buildRequest(resolveAuth(draft, collectionId), varsNow());
  } catch (e) {
    return { aborted: true, error: (e && e.message) || String(e), response: null, testResults: [], logs: [], scriptErrors: [] };
  }
  if (!built.url) {
    return { aborted: true, error: 'URL 为空', response: null, testResults: [], logs: [], scriptErrors: [] };
  }

  const logs = [];
  const scriptErrors = [];

  // ---- 前置脚本 ----
  if (pre.length) {
    const rt = createScriptRuntime({
      phase: 'pre', built, draft, localVars, collectionId,
      requestName: requestName || (draft && draft.name) || '', iteration,
    });
    await rt.run(pre);
    logs.push(...rt.logs);
    if (rt.errors.length) {
      scriptErrors.push(...rt.errors);
      return {
        aborted: true,
        error: '前置脚本出错: ' + rt.errors.join('；'),
        response: null,
        testResults: [],
        logs,
        scriptErrors,
      };
    }
    // 变量可能被前置脚本改了 → 重新组装，再把 pm.request.headers 的改动叠上去
    try {
      built = await buildRequest(resolveAuth(draft, collectionId), varsNow());
    } catch (e) {
      return { aborted: true, error: (e && e.message) || String(e), response: null, testResults: [], logs, scriptErrors };
    }
    applyHdrOps(built, rt.hdrOps);
  }

  // ---- 发送 ----
  let response;
  try {
    response = await sendBuilt(built);
  } catch (e) {
    response = {
      ok: false, status: 0, statusText: '', durationMs: 0, sizeBytes: 0, headers: [],
      bodyText: '', bodyBase64: '', isText: true, contentType: '', finalUrl: '', error: String(e && e.message ? e.message : e),
    };
  }

  if (response && response.ok && response.headers && response.headers.length) {
    storeCookiesFromResponse(built.url, response.headers);
  }

  // ---- 后置脚本 / 断言 ----
  let testResults = [];
  if (test.length) {
    const rt2 = createScriptRuntime({
      phase: 'test', built, draft, response, localVars, collectionId,
      requestName: requestName || (draft && draft.name) || '', iteration,
    });
    testResults = await rt2.run(test);
    logs.push(...rt2.logs);
    if (rt2.errors.length) scriptErrors.push(...rt2.errors);
  }

  return { built, response, testResults, logs, scriptErrors, aborted: false, error: null };
}
