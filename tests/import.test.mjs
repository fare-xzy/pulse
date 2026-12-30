import { fromOpenApi, fromHar, parseCurl } from 'file:///Volumes/EiHei/work/idea/rust/Pulse/src/importers.js';
let fails = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fails++; };

// OpenAPI
const oa = fromOpenApi({
  openapi: '3.0.0', info: { title: '订单服务' }, servers: [{ url: 'https://api.shop.com/v1' }],
  paths: {
    '/orders': { get: { summary: '查订单', parameters: [{ name: 'page', in: 'query', example: 1 }, { name: 'X-Token', in: 'header' }] },
                 post: { summary: '下单', requestBody: { content: { 'application/json': { schema: { type: 'object', example: { sku: 'A1', qty: 2 } } } } } } },
    '/orders/{id}': { delete: { operationId: 'delOrder' } },
  },
});
ok('OpenAPI 名称', oa.name === '订单服务');
ok('OpenAPI 3 个接口', oa.items.length === 3);
const getOrders = oa.items.find((r) => r.method === 'GET');
ok('OpenAPI query 折进 URL', getOrders.url === 'https://api.shop.com/v1/orders?page=1');
ok('OpenAPI header 参数', getOrders.headers.some((h) => h.key === 'X-Token'));
const postOrder = oa.items.find((r) => r.method === 'POST');
ok('OpenAPI json body 示例', postOrder.bodyMode === 'json' && JSON.parse(postOrder.bodyText).sku === 'A1');
ok('OpenAPI path 模板保留', oa.items.some((r) => r.url === 'https://api.shop.com/v1/orders/{id}' && r.method === 'DELETE'));

// HAR
const har = fromHar({ log: { entries: [
  { request: { method: 'POST', url: 'https://a.com/login', headers: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cookie', value: 'x=1' }], postData: { text: '{"u":"a"}' } },
    response: { status: 200, headers: [{ name: 'Content-Type', value: 'application/json' }], content: { text: '{"ok":true}' } } },
  { request: { method: 'GET', url: 'https://a.com/items?p=2', headers: [] }, response: { status: 404, headers: [], content: { text: '' } } },
] } });
ok('HAR 2 条', har.items.length === 2);
ok('HAR POST body', har.items[0].bodyMode === 'json' && har.items[0].bodyText === '{"u":"a"}');
ok('HAR 去掉 Cookie 头', !har.items[0].headers.some((h) => /cookie/i.test(h.key)));
ok('HAR 响应存示例', har.items[0].examples.length === 1 && har.items[0].examples[0].body === '{"ok":true}');
ok('HAR 没响应体不存示例', (har.items[1].examples || []).length === 0);

// cURL
const c1 = parseCurl(`curl -X POST 'https://api.x.com/login?next=1' \\
  -H 'Content-Type: application/json' \\
  -H "Authorization: Bearer T" \\
  -d '{"name":"ab"}'`);
ok('curl 方法/URL', c1.items[0].method === 'POST' && c1.items[0].url === 'https://api.x.com/login?next=1');
ok('curl headers', c1.items[0].headers.length === 2 && c1.items[0].headers[1].value === 'Bearer T');
ok('curl body json', c1.items[0].bodyMode === 'json' && JSON.parse(c1.items[0].bodyText).name === 'ab');
const c2 = parseCurl("curl https://a.com/x -u user:pw");
ok('curl 默认 GET + basic auth', c2.items[0].method === 'GET' && c2.items[0].auth.type === 'basic' && c2.items[0].auth.password === 'pw');
const c3 = parseCurl("curl -d 'a=1&b=2' https://a.com/form");
ok('curl -d 默认 POST + text body', c3.items[0].method === 'POST' && c3.items[0].bodyMode === 'text' && c3.items[0].bodyText === 'a=1&b=2');
let threw = false; try { parseCurl('wget http://x'); } catch { threw = true; }
ok('非 curl 报错', threw);
console.log(fails ? 'FAILED ' + fails : 'ALL PASS');
process.exit(fails ? 1 : 0);
