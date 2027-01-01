import { createScriptRuntime } from '../src/scripts.js';
import { parseCsv, parseDataFile, flattenRequests, buildJUnit, buildHtmlReport } from '../src/runner.js';
import { db } from '../src/store.js';

let fails = 0;
const ok = (name, cond) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) fails++; };

// ---- 1. 断言 API ----
const resp = {
  ok: true, status: 200, statusText: 'OK', durationMs: 12, sizeBytes: 90,
  headers: [['content-type', 'application/json']],
  bodyText: JSON.stringify({ code: 0, data: { id: 1, name: 'a', tags: ['x', 'y'] }, list: [1, 2, 3], ok: true }),
  bodyBase64: '', isText: true, contentType: 'application/json', finalUrl: '', error: null,
};
const rt = createScriptRuntime({ phase: 'test', response: resp, localVars: {} });
const results = await rt.run([`
  pm.test('状态码 200', () => pm.response.to.have.status(200));
  pm.test('code 是 0', () => pm.expect(pm.response.json().code).to.eql(0));
  pm.test('data.name 是 a', () => pm.expect(pm.response.json().data.name).to.equal('a'));
  pm.test('tags 包含 x', () => pm.expect(pm.response.json().data.tags).to.include('x'));
  pm.test('list 长度 3', () => pm.expect(pm.response.json().list).to.have.lengthOf(3));
  pm.test('id 大于 0', () => pm.expect(pm.response.json().data.id).to.be.above(0));
  pm.test('是对象', () => pm.expect(pm.response.json().data).to.be.an('object'));
  pm.test('响应头齐', () => pm.response.to.have.header('content-type'));
  pm.test('失败用例(应失败)', () => pm.expect(pm.response.json().code).to.equal(1));
  pm.test('状态码不是404', () => pm.response.to.not.have.status(404));
  pm.test('not.equal 生效', () => pm.expect(1).to.not.equal(2));
  pm.test('异步断言', async () => { await new Promise((r) => setTimeout(r, 5)); pm.expect(1 + 1).to.equal(2); });
  console.log('hello', { a: 1 });
`]);
ok('断言条数 = 12', results.length === 12);
const byName = Object.fromEntries(results.map((r) => [r.name, r]));
ok('状态码 200 pass', byName['状态码 200'].pass === true);
ok('失败用例 fail', byName['失败用例(应失败)'].pass === false && /期望 0 等于 1/.test(byName['失败用例(应失败)'].error));
ok('not.have.status pass', byName['状态码不是404'].pass === true);
ok('not.equal pass', byName['not.equal 生效'].pass === true);
ok('异步断言 pass', byName['异步断言'].pass === true);
ok('console.log 进日志', rt.logs.some((l) => l.startsWith('hello')));
ok('其余 10 条全过', results.filter((r) => r.pass).length === 11);

// ---- 2. 变量作用域 + 请求头修改 ----
db.collections.push({ id: 'c1', name: 't', items: [], variables: [] });
db.environments.push({ id: 'e1', name: 'env', vars: [] });
db.activeEnvId = 'e1';
db.globals.length = 0;
const built = { method: 'GET', url: 'http://x', headers: [] };
const rt2 = createScriptRuntime({ phase: 'pre', built, draft: { method: 'GET' }, collectionId: 'c1', localVars: {} });
await rt2.run([
  `pm.environment.set('token','T1'); pm.globals.set('g','G1'); pm.collectionVariables.set('cv','C1'); pm.variables.set('loc','L1'); pm.request.headers.upsert({key:'X-A', value:'1'});`,
]);
ok('env 变量写入', db.environments.find((e) => e.id === 'e1').vars.some((v) => v.key === 'token' && v.value === 'T1'));
ok('globals 写入', db.globals.some((v) => v.key === 'g' && v.value === 'G1'));
ok('collection 变量写入', db.collections.find((c) => c.id === 'c1').variables.some((v) => v.key === 'cv' && v.value === 'C1'));
ok('请求头被修改', built.headers.length === 1 && built.headers[0][0] === 'X-A');
ok('hdrOps 记录', rt2.hdrOps.length === 1 && rt2.hdrOps[0].op === 'upsert');
const rt3 = createScriptRuntime({ phase: 'test', response: resp, collectionId: 'c1', localVars: {} });
const r3 = await rt3.run([`pm.test('能读到 env', () => pm.expect(pm.environment.get('token')).to.equal('T1'));
pm.test('pm.variables 跨作用域', () => pm.expect(pm.variables.get('cv')).to.equal('C1'));
pm.test('replaceIn 生效', () => pm.expect(pm.variables.replaceIn('{{token}}-x')).to.equal('T1-x'));`]);
ok('读 env/集合变量 + replaceIn', r3.every((t) => t.pass));

// ---- 3. 脚本抛错 ----
const rt4 = createScriptRuntime({ phase: 'pre', built, draft: {}, localVars: {} });
await rt4.run([`throw new Error('boom');`]);
ok('脚本异常被捕获', rt4.errors.length === 1 && rt4.errors[0].includes('boom'));

// ---- 4. pm.sendRequest ----
const sent = [];
global.window = {
  __TAURI__: {
    core: {
      invoke: async (cmd, args) => {
        if (cmd === 'send_request') sent.push(args.req);
        return { ok: true, status: 201, statusText: 'Created', durationMs: 3, sizeBytes: 5, headers: [], bodyText: '{"a":1}', isText: true };
      },
    },
    clipboardManager: { writeText: async () => {} },
  },
};
const rt5 = createScriptRuntime({ phase: 'test', response: resp, localVars: {} });
const r5 = await rt5.run([`pm.test('sendRequest', async () => { const r = await pm.sendRequest('http://fake/x'); pm.expect(r.code).to.equal(201); pm.expect(r.json().a).to.equal(1); });`]);
ok('pm.sendRequest 工作', r5[0].pass === true);

// ---- 5. runner 解析 ----
const csv = '\uFEFFname,age,"note"\r\n阿恒,18,"说 ""你好"""\nBob,20,hi\n';
const rows = parseCsv(csv);
ok('CSV 解析 2 行 3 列', rows.length === 2 && rows[0].name === '阿恒' && rows[0].note === '说 "你好"' && rows[1].age === '20');
const j = parseDataFile('d.json', '[{"id":1,"ok":true},{"id":2}]');
ok('JSON 数据文件', j.length === 2 && j[0].ok === 'true' && j[1].id === '2');
const flat = flattenRequests([{ kind: 'request', id: 'r1' }, { kind: 'folder', id: 'f1', items: [{ kind: 'request', id: 'r2' }, { kind: 'folder', id: 'f2', items: [{ kind: 'request', id: 'r3' }] }] }, { kind: 'request', id: 'r4' }]);
ok('flatten 顺序', JSON.stringify(flat.map((x) => x.req.id)) === JSON.stringify(['r1', 'r2', 'r3', 'r4']));
ok('flatten 祖先链', flat.find((x) => x.req.id === 'r3').ancestors.length === 2);

const summary = { totalRequests: 2, passedRequests: 1, failedRequests: 1, totalTests: 2, passedTests: 1, failedTests: 1, totalMs: 123, iterations: 1, requestsPerIter: 2, finishedAt: 'now' };
const results2 = [
  { iteration: 1, name: 'A', method: 'GET', ok: true, status: 200, durationMs: 10, tests: [{ name: 't1', pass: true, error: '', durationMs: 0 }], error: '' },
  { iteration: 1, name: 'B', method: 'POST', ok: true, status: 500, durationMs: 20, tests: [{ name: 't2', pass: false, error: '期望 500 等于 200', durationMs: 0 }], error: '' },
];
const xml = buildJUnit(results2, summary);
ok('JUnit 结构', xml.includes('<testsuites') && xml.includes('failures="1"') && xml.includes('t2') && xml.includes('期望 500 等于 200'));
const html = buildHtmlReport(results2, summary, '报告');
ok('HTML 报告', html.includes('<table>') && html.includes('A') && html.includes('期望 500 等于 200') && html.includes('✗'));

// ---- 6. 集合级 auth 继承 ----
const { runOne } = await import('../src/run.js');
db.collections.push({ id: 'cAuth', name: 'authcol', items: [], auth: { type: 'bearer', token: 'COLL-TOKEN' } });
const mkDraft = (auth) => ({ kind: 'request', id: 'r-inh', name: 'inherit', method: 'GET', url: 'https://x.test/a', headers: [], auth });
const out1 = await runOne({ draft: mkDraft({ type: 'inherit' }), collectionId: 'cAuth', localVars: {} });
ok('inherit auth → 用集合 bearer', out1.built && out1.built.headers.some(([k, v]) => /authorization/i.test(k) && v === 'Bearer COLL-TOKEN'));
const out2 = await runOne({ draft: mkDraft({ type: 'none' }), collectionId: 'cAuth', localVars: {} });
ok('auth none → 不带 Authorization', out2.built && !out2.built.headers.some(([k]) => /authorization/i.test(k)));
const out3 = await runOne({ draft: mkDraft({ type: 'inherit' }), collectionId: null, localVars: {} });
ok('无集合时 inherit = none', out3.built && !out3.built.headers.some(([k]) => /authorization/i.test(k)));
// ---- 6.5 Digest：只传账密给后端，不直接加 Authorization ----
const { buildRequest: br1 } = await import('../src/run.js');
const dg = await br1({ method: 'GET', url: 'https://x.test/pr', headers: [], bodyMode: 'none', auth: { type: 'digest', username: 'u', password: 'p' } }, {});
ok('Digest → built.digest 且不自加 Authorization', dg.digest && dg.digest.username === 'u' && dg.digest.password === 'p' && !dg.headers.some(([k]) => /authorization/i.test(k)));

// ---- 6.6 OAuth2 授权码模式：buildRequest 不自动取 token ----
const { buildRequest: br2 } = await import('../src/run.js');
const ac = await br2({ method: 'GET', url: 'https://x.test/a', headers: [], bodyMode: 'none', auth: { type: 'oauth2', oauth2: { mode: 'authcode', tokenUrl: '', clientId: '', clientSecret: '', accessToken: '', expiresAt: 0 } } }, {});
ok('authcode 无 token 时不带 Authorization', ac && !ac.headers.some(([k]) => /authorization/i.test(k)));
const ac2 = await br2({ method: 'GET', url: 'https://x.test/a', headers: [], bodyMode: 'none', auth: { type: 'oauth2', oauth2: { mode: 'authcode', tokenUrl: '', clientId: '', clientSecret: '', accessToken: 'AT-9', expiresAt: 0 } } }, {});
ok('authcode 有 token 时带 Bearer', ac2 && ac2.headers.some(([k, v]) => /authorization/i.test(k) && v === 'Bearer AT-9'));

// ---- 6.7 raw 模式：按 rawLang 自动带 Content-Type ----
const { buildRequest: bReq } = await import('../src/run.js');
const rawJs = await bReq({ method: 'POST', url: 'https://x.test/j', headers: [], bodyMode: 'text', rawLang: 'javascript', bodyText: 'console.log(1)' }, {});
ok('raw javascript 带 application/javascript', rawJs.headers.some(([k, v]) => /content-type/i.test(k) && v === 'application/javascript') && rawJs.body === 'console.log(1)');
const rawXml = await bReq({ method: 'POST', url: 'https://x.test/x', headers: [], bodyMode: 'text', rawLang: 'xml', bodyText: '<a/>' }, {});
ok('raw xml 带 application/xml', rawXml.headers.some(([k, v]) => /content-type/i.test(k) && v === 'application/xml'));
const rawTxt = await bReq({ method: 'POST', url: 'https://x.test/t', headers: [], bodyMode: 'text', rawLang: 'text', bodyText: 'hi' }, {});
ok('raw text 带 text/plain', rawTxt.headers.some(([k, v]) => /content-type/i.test(k) && v === 'text/plain'));
const rawJson = await bReq({ method: 'POST', url: 'https://x.test/j', headers: [], bodyMode: 'json', rawLang: 'json', bodyText: '{"a":1}' }, {});
ok('raw json 仍带 application/json', rawJson.headers.some(([k, v]) => /content-type/i.test(k) && v === 'application/json'));

// ---- 6.8 form-data 文件参数 → multipart（停用的行不发）----
const mp = await bReq({ method: 'POST', url: 'https://x.test/upload', headers: [], bodyMode: 'multipart', bodyMultipart: [
  { key: 'name', value: '阿恒', type: 'text', enabled: true },
  { key: 'file', type: 'file', filePath: '/tmp/upload.txt', description: '头像', enabled: true },
  { key: 'skip', type: 'file', filePath: '/tmp/x.bin', enabled: false },
] }, {});
ok('multipart 带文本 + 文件参数（停用行不发送）', Array.isArray(mp.multipart) && mp.multipart.length === 2
  && mp.multipart[0].key === 'name' && mp.multipart[0].type === 'text' && mp.multipart[0].value === '阿恒'
  && mp.multipart[1].key === 'file' && mp.multipart[1].type === 'file' && mp.multipart[1].filePath === '/tmp/upload.txt');

// ---- 7. GraphQL 组装 + Postman graphql 往返 ----
const { buildRequest } = await import('../src/run.js');
const gq = await buildRequest({ method: 'POST', url: 'https://x.test/graphql', headers: [], bodyMode: 'graphql', graphqlQuery: 'query { me { id } }', graphqlVariables: '{"a":1}' }, {});
const gqBody = JSON.parse(gq.body);
ok('GraphQL body 含 query + variables', gqBody.query === 'query { me { id } }' && gqBody.variables.a === 1);
ok('GraphQL 自动带 JSON Content-Type', gq.headers.some(([k, v]) => /content-type/i.test(k) && /json/i.test(v)));
let gqErr = null;
try { await buildRequest({ method: 'POST', url: 'https://x.test/graphql', headers: [], bodyMode: 'graphql', graphqlQuery: 'q', graphqlVariables: '{bad' }, {}); } catch (e) { gqErr = e; }
ok('GraphQL Variables 非法 JSON 报错', gqErr && /GraphQL Variables/.test(gqErr.message));
const { fromPostman: fp, toPostman: tp } = await import('../src/postman.js');
const parsedGql = fp({ info: { name: 'g' }, item: [{ name: 'gql', request: { method: 'POST', url: 'https://x/graphql', body: { mode: 'graphql', graphql: { query: 'query { a }', variables: '{"id":1}' } } } }] });
ok('Postman graphql → bodyMode graphql', parsedGql.items[0].bodyMode === 'graphql' && parsedGql.items[0].graphqlQuery === 'query { a }' && parsedGql.items[0].graphqlVariables === '{"id":1}');
const expGql = tp({ id: 'c', name: 'g', items: parsedGql.items });
ok('导出回 Postman graphql', expGql.item[0].request.body.mode === 'graphql' && expGql.item[0].request.body.graphql.query === 'query { a }');

db.collections.push({ id: 'cAuth2', name: 'noauth', items: [], auth: { type: 'none' } });
db.collections.push({ id: 'cAuth2', name: 'noauth', items: [], auth: { type: 'none' } });
const out4 = await runOne({ draft: mkDraft({ type: 'inherit' }), collectionId: 'cAuth2', localVars: {} });
ok('集合 auth=none 时 inherit 不带 Authorization', out4.built && !out4.built.headers.some(([k]) => /authorization/i.test(k)));

// ---- 8. 集合文档导出 ----
const { toMarkdown, toHtmlDoc } = await import('../src/docs.js');
const docCol = {
  name: '订单', description: '订单接口',
  variables: [{ key: 'base', value: 'https://x', enabled: true }],
  items: [
    { kind: 'folder', name: '订单组', items: [
      { kind: 'request', name: '下单', method: 'POST', url: '{{base}}/orders', headers: [{ key: 'Content-Type', value: 'application/json', enabled: true }], bodyMode: 'json', bodyText: '{"sku":"A"}', testScript: "pm.test('200', () => pm.response.to.have.status(200));", auth: { type: 'bearer' } },
    ] },
    { kind: 'request', name: '健康', method: 'GET', url: 'GET /health', params: [{ key: 'a', value: '1', enabled: true }] },
  ],
};
const md = toMarkdown(docCol);
ok('文档含标题/描述/变量', md.includes('# 订单') && md.includes('订单接口') && md.includes('| `base` | https://x |'));
ok('文档含文件夹与请求', md.includes('## 订单组') && md.includes('### POST 下单') && md.includes('### GET 健康'));
ok('文档含请求体/断言/认证', md.includes('```json') && md.includes('"sku":"A"') && md.includes('测试脚本 / 断言') && md.includes('Bearer Token'));
const docHtml = toHtmlDoc(docCol);
ok('HTML 文档结构', docHtml.includes('<h1>订单</h1>') && docHtml.includes('<table>') && docHtml.includes('<pre><code>'));

console.log(fails ? `FAILED ${fails}` : 'ALL PASS');
process.exit(fails ? 1 : 0);
