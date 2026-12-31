#!/usr/bin/env node
// Pulse CLI — 在终端 / CI 里跑 Pulse 集合（含脚本断言）
//
// 用法：
//   node cli/pulse-run.mjs <pulse-data.json> --collection 集合名 [选项]
// 选项：
//   --collection <名>    要跑的集合（名称或 id；只有一个集合时可省略）
//   --env <名>           使用的环境（默认用数据文件里当前激活的）
//   --iteration <N>      迭代次数（默认 1）
//   --delay <ms>         每次请求间隔（默认 0）
//   --junit <file>       输出 JUnit XML 报告
//   --html <file>        输出 HTML 报告
//   --json <file>        输出 JSON 结果
//   --verbose            打印每条断言
//
// 数据文件：Pulse 里「设置 → 数据文件」那个 pulse-data.json 的路径。
// 退出码：0 全部通过；1 有失败；2 用法/数据错误。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(__dirname, '../src');

// ---------------------------------------------------------------- 参数

const argv = process.argv.slice(2);
const opts = { collection: '', env: '', iterations: 1, delay: 0, junit: '', html: '', json: '', verbose: false };
let dataFile = '';

for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i];
  if (a === '-h' || a === '--help') {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 20).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
    process.exit(0);
  } else if (a === '--collection') opts.collection = argv[++i] || '';
  else if (a === '--env') opts.env = argv[++i] || '';
  else if (a === '--iteration') opts.iterations = Math.max(1, Number(argv[++i]) || 1);
  else if (a === '--delay') opts.delay = Math.max(0, Number(argv[++i]) || 0);
  else if (a === '--junit') opts.junit = argv[++i] || '';
  else if (a === '--html') opts.html = argv[++i] || '';
  else if (a === '--json') opts.json = argv[++i] || '';
  else if (a === '-v' || a === '--verbose') opts.verbose = true;
  else if (!a.startsWith('-') && !dataFile) dataFile = a;
  else {
    console.error('未知参数: ' + a + '（--help 看用法）');
    process.exit(2);
  }
}

if (!dataFile) {
  console.error('缺少数据文件路径。用法: node cli/pulse-run.mjs <pulse-data.json> --collection 集合名');
  process.exit(2);
}

// ---------------------------------------------------------------- Tauri→Node 桥

function responseFail(msg, started) {
  return {
    ok: false, status: 0, statusText: '', durationMs: Date.now() - started, sizeBytes: 0,
    headers: [], bodyText: '', bodyBase64: '', isText: true, contentType: '', finalUrl: '', error: msg,
  };
}

async function fetchSend(req) {
  const started = Date.now();
  if (req.multipart || req.bodyFile) {
    return responseFail('CLI 暂不支持 multipart / 二进制文件请求体（请在桌面端发送）', started);
  }
  if (req.digest) {
    return responseFail('CLI 暂不支持 Digest 认证（桌面端可用）', started);
  }
  if (req.clientCert || req.clientKey || req.caCert) {
    return responseFail('CLI 暂不支持客户端证书 / 自定义 CA（桌面端可用）', started);
  }
  if (req.proxy) {
    return responseFail('CLI 暂不支持代理设置（桌面端可用）', started);
  }
  let url = (req.url || '').trim();
  if (!url) return responseFail('URL 为空', started);
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = 'http://' + url;
  const headers = {};
  for (const [k, v] of req.headers || []) headers[k] = v;
  const timeoutMs = Number(req.timeoutMs) || 60000;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: req.method || 'GET',
      headers,
      body: req.body != null ? req.body : undefined,
      redirect: req.followRedirects === false ? 'manual' : 'follow',
      signal: ac.signal,
    });
    clearTimeout(timer);
    const buf = Buffer.from(await res.arrayBuffer());
    const ct = res.headers.get('content-type') || '';
    let isText = true;
    if (buf.length) {
      if (buf.includes(0)) isText = false;
      else {
        const asText = buf.toString('utf8');
        if (asText.includes('\uFFFD')) isText = false;
      }
    }
    const headersArr = [];
    res.headers.forEach((v, k) => headersArr.push([k, v]));
    return {
      ok: true,
      status: res.status,
      statusText: res.statusText || '',
      durationMs: Date.now() - started,
      sizeBytes: buf.length,
      headers: headersArr,
      bodyText: isText ? buf.toString('utf8') : '',
      bodyBase64: buf.toString('base64'),
      isText,
      contentType: ct,
      finalUrl: res.url || url,
      error: null,
    };
  } catch (e) {
    clearTimeout(timer);
    if (e && e.name === 'AbortError') return responseFail(`请求超时（${timeoutMs} ms）`, started);
    return responseFail('请求失败: ' + (e && e.message ? e.message : e), started);
  }
}

global.window = {
  __TAURI__: {
    core: {
      invoke: async (cmd, args) => {
        if (cmd === 'send_request') return fetchSend(args.req);
        if (cmd === 'oauth2_token') {
          const a = args.args || {};
          const form = new URLSearchParams({ grant_type: 'client_credentials', client_id: a.clientId || '', client_secret: a.clientSecret || '' });
          if (a.scope) form.set('scope', a.scope);
          try {
            const r = await fetch(a.tokenUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
              body: form.toString(),
            });
            const j = await r.json().catch(() => ({}));
            if (!r.ok || !j.access_token) {
              return { ok: false, accessToken: '', tokenType: '', expiresIn: null, error: j.error_description || j.error || 'HTTP ' + r.status };
            }
            return { ok: true, accessToken: j.access_token, tokenType: j.token_type || 'Bearer', expiresIn: j.expires_in || null, error: null };
          } catch (e) {
            return { ok: false, accessToken: '', tokenType: '', expiresIn: null, error: String(e) };
          }
        }
        if (cmd === 'store_save') return null; // CLI 不落盘
        if (cmd === 'store_load') return '';
        return null;
      },
    },
    clipboardManager: { writeText: async () => {} },
  },
};

// ---------------------------------------------------------------- 载入数据 & 执行

const store = await import(pathToFileURL(path.join(srcDir, 'store.js')).href);
const runMod = await import(pathToFileURL(path.join(srcDir, 'run.js')).href);
const runner = await import(pathToFileURL(path.join(srcDir, 'runner.js')).href);

let data;
try {
  data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
} catch (e) {
  console.error(`读取数据文件失败 ${dataFile}: ${e.message}`);
  process.exit(2);
}

store.db.collections = data.collections || [];
store.db.environments = data.environments || [];
store.db.globals = data.globals || [];
store.db.cookies = data.cookies || [];
store.db.monitors = data.monitors || [];
store.db.activeEnvId = data.activeEnvId || null;
store.db.settings = { timeoutMs: 60000, followRedirects: true, verifyTls: true, proxy: '', ...(data.settings || {}) };

if (opts.env) {
  const env = store.db.environments.find((e) => e.name === opts.env || e.id === opts.env);
  if (!env) {
    console.error(`找不到环境「${opts.env}」。可用: ${store.db.environments.map((e) => e.name).join('、') || '（无）'}`);
    process.exit(2);
  }
  store.db.activeEnvId = env.id;
}

let col = null;
if (opts.collection) {
  col = store.db.collections.find((c) => c.name === opts.collection || c.id === opts.collection);
  if (!col) {
    console.error(`找不到集合「${opts.collection}」。可用: ${store.db.collections.map((c) => c.name).join('、') || '（无）'}`);
    process.exit(2);
  }
} else if (store.db.collections.length === 1) {
  col = store.db.collections[0];
} else {
  console.error('有多个集合，请用 --collection 指定。可用: ' + store.db.collections.map((c) => c.name).join('、'));
  process.exit(2);
}

const flat = runner.flattenRequests(col.items);
if (!flat.length) {
  console.error(`集合「${col.name}」里没有请求`);
  process.exit(2);
}

const envName = (store.db.environments.find((e) => e.id === store.db.activeEnvId) || {}).name || '无环境';
console.log(`Pulse CLI · 集合「${col.name}」 · ${flat.length} 个请求 × ${opts.iterations} 次 · 环境: ${envName}`);

const results = [];
const t0 = Date.now();
for (let it = 1; it <= opts.iterations; it += 1) {
  for (const { req } of flat) {
    const out = await runMod.runOne({ draft: req, collectionId: col.id, requestId: req.id, localVars: {}, iteration: it, requestName: req.name });
    const resp = out.response || { ok: false, status: 0, error: out.error || '未发送', durationMs: 0 };
    const tests = out.testResults || [];
    const rec = {
      iteration: it,
      name: req.name || req.url,
      method: req.method || 'GET',
      url: out.built ? out.built.url : req.url,
      ok: !!resp.ok,
      status: resp.status || 0,
      durationMs: resp.durationMs || 0,
      tests,
      error: resp.error || out.error || '',
      logs: out.logs || [],
    };
    results.push(rec);
    const passed = tests.filter((t) => t.pass).length;
    const failed = !rec.ok || passed !== tests.length;
    console.log(`${failed ? '✗' : '✓'} #${it} ${rec.method} ${rec.name} → ${rec.ok ? rec.status : 'ERR'} ${rec.durationMs}ms${tests.length ? ` 断言 ${passed}/${tests.length}` : ''}${rec.error ? ` (${rec.error})` : ''}`);
    if (opts.verbose) {
      for (const t of tests) console.log(`    ${t.pass ? '✓' : '✗'} ${t.name}${t.pass ? '' : ' — ' + t.error}`);
      for (const l of rec.logs) console.log('    · ' + l);
    }
    if (opts.delay) await new Promise((r) => setTimeout(r, opts.delay));
  }
}

const totalTests = results.reduce((n, r) => n + (r.tests || []).length, 0);
const passedTests = results.reduce((n, r) => n + (r.tests || []).filter((t) => t.pass).length, 0);
const passedRequests = results.filter((r) => r.ok && !(r.tests || []).some((t) => !t.pass)).length;
const summary = {
  totalRequests: results.length,
  passedRequests,
  failedRequests: results.length - passedRequests,
  totalTests,
  passedTests,
  failedTests: totalTests - passedTests,
  totalMs: Date.now() - t0,
  iterations: opts.iterations,
  requestsPerIter: flat.length,
  finishedAt: new Date().toLocaleString(),
};

if (opts.junit) {
  fs.writeFileSync(opts.junit, runner.buildJUnit(results, summary));
  console.log('JUnit 报告: ' + opts.junit);
}
if (opts.html) {
  fs.writeFileSync(opts.html, runner.buildHtmlReport(results, summary, `${col.name} · Pulse CLI 报告`));
  console.log('HTML 报告: ' + opts.html);
}
if (opts.json) {
  fs.writeFileSync(opts.json, JSON.stringify({ summary, results }, null, 2));
  console.log('JSON 结果: ' + opts.json);
}

console.log(`共 ${summary.totalRequests} 次请求：通过 ${summary.passedRequests}，失败 ${summary.failedRequests}；断言 ${summary.passedTests}/${summary.totalTests} 通过；耗时 ${summary.totalMs} ms`);
process.exit(summary.failedRequests || summary.failedTests ? 1 : 0);
