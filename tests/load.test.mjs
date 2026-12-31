import { percentile, summarizeLoad, buildLoadHtmlReport } from 'file:///Volumes/EiHei/work/idea/rust/Pulse/src/loadtest.js';
let fails = 0;
const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fails++; };

ok('percentile 空数组 0', percentile([], 50) === 0);
const arr = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
ok('p50 = 50', percentile(arr, 50) === 50);
ok('p90 = 90', percentile(arr, 90) === 90);
ok('p99 = 100', percentile(arr, 99) === 100);
ok('p100 = 100', percentile(arr, 100) === 100);

const samples = [
  ...Array.from({ length: 8 }, (_, i) => ({ ok: true, status: 200, ms: 10 + i * 10, error: '' })),
  { ok: true, status: 500, ms: 200, error: '' },
  { ok: false, status: 0, ms: 0, error: '请求超时（60000 ms）' },
];
const s = summarizeLoad(samples, 2000);
ok('总/成功/失败', s.total === 10 && s.ok === 9 && s.failed === 1);
ok('2xx/3xx 成功率 (8/10)', s.success === 8 && s.successRate === 80 && s.nonSuccessStatus === 1);
ok('RPS = 10 / 2s = 5', s.rps === 5);
ok('延迟 min/avg/max', s.min === 0 && s.avg === 56 && s.max === 200);
ok('P50/P95/P99 合理', s.p50 === 40 && s.p95 === 200 && s.p99 === 200);
ok('状态码分布', s.statuses['200'] === 8 && s.statuses['500'] === 1);
ok('错误分布', s.errors['请求超时（60000 ms）'] === 1);

const html = buildLoadHtmlReport({ name: '下单', method: 'POST', url: 'https://x/orders', concurrency: 10, finishedAt: 'now' }, s);
ok('HTML 报告', html.includes('Pulse 压测报告') && html.includes('下单') && html.includes('200') && html.includes('请求超时') && html.includes('8') && html.includes('80%'));
console.log(fails ? `FAILED ${fails}` : 'ALL PASS');
process.exit(fails ? 1 : 0);
