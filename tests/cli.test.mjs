// CLI 端到端测试：起本地 HTTP 服务 → 写 pulse-data.json → 跑 cli/pulse-run.mjs
// 注意：不能用 spawnSync —— 会把父进程事件循环卡住，内嵌 HTTP 服务就没法回子进程的请求。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const cli = path.join(root, 'cli/pulse-run.mjs');

function runCli(args) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, args);
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => resolve({ status: code, stdout: out, stderr: err }));
  });
}

let fails = 0;
const ok = (name, cond) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) fails += 1; };

const server = http.createServer((req, res) => {
  if (req.url.startsWith('/ping')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, pong: 1 }));
  } else if (req.url === '/echo') {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ method: req.method, body: b, auth: req.headers.authorization || null }));
    });
  } else {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end('{"err":"nf"}');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const data = {
  activeEnvId: 'e1',
  environments: [{ id: 'e1', name: '本地测试', vars: [{ key: 'base', value: base, enabled: true }] }],
  globals: [{ key: 'gword', value: 'hi', enabled: true }],
  collections: [
    {
      id: 'c1',
      name: 'CLI-全过',
      auth: { type: 'bearer', token: 'COLLTOKEN' },
      items: [
        {
          kind: 'request', id: 'r1', name: 'ping', method: 'GET', url: '{{base}}/ping', headers: [],
          testScript: "pm.test('状态码 200', () => pm.response.to.have.status(200));\npm.test('body ok', () => pm.expect(pm.response.json().ok).to.equal(true));\npm.test('变量可用', () => pm.expect(pm.variables.replaceIn('{{gword}}-x')).to.equal('hi-x'));",
        },
        {
          kind: 'request', id: 'r2', name: 'echo', method: 'POST', url: '{{base}}/echo', headers: [{ key: 'Content-Type', value: 'application/json', enabled: true }],
          bodyMode: 'json', bodyText: '{"a":1}', auth: { type: 'inherit' },
          testScript: "pm.test('状态码 201', () => pm.response.to.have.status(201));\npm.test('继承集合 bearer', () => pm.expect(pm.response.json().auth).to.equal('Bearer COLLTOKEN'));\npm.test('body 透传', () => pm.expect(pm.response.json().body).to.equal('{\"a\":1}'));\npm.test('post 脚本里存变量', () => pm.environment.set('saved', 'S'));",
        },
        {
          kind: 'request', id: 'r3', name: '存变量→下一个用', method: 'GET', url: '{{base}}/ping?s={{saved}}', headers: [],
          testScript: "pm.test('上个脚本存的变量可用', () => pm.expect(pm.variables.get('saved')).to.equal('S'));",
        },
      ],
    },
    {
      id: 'c2',
      name: 'CLI-有失败',
      items: [
        { kind: 'request', id: 'r9', name: '会失败', method: 'GET', url: '{{base}}/ping', testScript: "pm.test('故意失败', () => pm.response.to.have.status(404));" },
      ],
    },
  ],
};
const dataPath = '/tmp/pulse-cli-test-data.json';
fs.writeFileSync(dataPath, JSON.stringify(data));

// 1) 全部通过
const r1 = await runCli([cli, dataPath, '--collection', 'CLI-全过', '--junit', '/tmp/pulse-cli-1.xml', '--json', '/tmp/pulse-cli-1.json', '--verbose']);
ok('全过集合退出码 0', r1.status === 0);
ok('输出有 ✓ 行', (r1.stdout || '').includes('✓ #1 GET ping'));
ok('继承集合 auth 生效', (r1.stdout || '').includes('继承集合 bearer'));
ok('断言全部通过', !/✗ #/.test(r1.stdout || ''));
const xml1 = fs.readFileSync('/tmp/pulse-cli-1.xml', 'utf8');
ok('JUnit XML 生成且 0 失败', xml1.includes('<testsuites') && xml1.includes('failures="0"'));
const json1 = JSON.parse(fs.readFileSync('/tmp/pulse-cli-1.json', 'utf8'));
ok('JSON 汇总正确', json1.summary.totalRequests === 3 && json1.summary.passedRequests === 3 && json1.summary.totalTests === 8);

// 2) 有失败
const r2 = await runCli([cli, dataPath, '--collection', 'CLI-有失败', '--junit', '/tmp/pulse-cli-2.xml']);
ok('失败集合退出码 1', r2.status === 1);
ok('输出有 ✗ 行', (r2.stdout || '').includes('✗ #1 GET 会失败'));
const xml2 = fs.readFileSync('/tmp/pulse-cli-2.xml', 'utf8');
ok('JUnit 标记 1 失败', xml2.includes('failures="1"'));

// 3) 迭代 + 参数错误
const r3 = await runCli([cli, dataPath, '--collection', 'CLI-有失败', '--iteration', '2', '--json', '/tmp/pulse-cli-3.json']);
const j3 = JSON.parse(fs.readFileSync('/tmp/pulse-cli-3.json', 'utf8'));
ok('迭代 2 次产生 2 条结果', j3.summary.totalRequests === 2 && j3.summary.iterations === 2);
const r4 = await runCli([cli, dataPath, '--collection', '不存在的集合']);
ok('不存在的集合退出码 2', r4.status === 2 && (r4.stderr || '').includes('找不到集合'));
const r5 = await runCli([cli, dataPath, '--collection', 'CLI-全过', '--env', '不存在的环境']);
ok('不存在的环境退出码 2', r5.status === 2 && (r5.stderr || '').includes('找不到环境'));

server.close();
console.log(fails ? `FAILED ${fails}` : 'ALL PASS');
process.exit(fails ? 1 : 0);
