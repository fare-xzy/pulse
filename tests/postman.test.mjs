// Postman Collection v2.1 导入 / 导出（脚本、认证、body 各模式、变量、示例、环境文件）
import { fromPostman, toPostman, fromPostmanEnvironment } from '../src/postman.js';

let fails = 0;
const ok = (name, cond) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) { fails += 1; process.exitCode = 1; } };

const sample = {
  info: { name: '用户服务', description: '用户相关接口', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
  auth: { type: 'bearer', bearer: [{ key: 'token', value: 'COL-TOKEN' }] },
  event: [
    { listen: 'prerequest', script: { exec: ['console.log("col pre")'] } },
    { listen: 'test', script: { exec: ['pm.test("col", () => {})', 'console.log("two")'] } },
  ],
  item: [
    { name: '用户', description: '用户文件夹', event: [{ listen: 'prerequest', script: { exec: 'console.log("folder pre")' } }], item: [
      { name: '获取列表',
        event: [{ listen: 'test', script: { type: 'text/javascript', exec: ['pm.test("200", () => {});', 'console.log(1);'] } }],
        request: {
          method: 'GET',
          header: [{ key: 'Accept', value: 'application/json', description: '要 JSON' }, { key: 'X-Skip', value: '1', disabled: true }],
          url: { raw: 'https://api.example.com/users?page=1&size=10', protocol: 'https', host: ['api', 'example', 'com'], path: ['users'],
            query: [{ key: 'page', value: '1', description: '页码' }, { key: 'size', value: '10' }] },
        }, response: [
          { name: '成功示例', code: 200, header: [{ key: 'content-type', value: 'application/json' }], body: '{"code":0}' },
        ] },
      { name: '创建用户', request: { method: 'POST', header: [],
        auth: { type: 'basic', basic: [{ key: 'username', value: 'u1' }, { key: 'password', value: 'p1' }] },
        body: { mode: 'raw', raw: '{"name":"张三"}', options: { raw: { language: 'json' } } },
        url: { raw: 'https://api.example.com/users' } } },
      { name: '上传', request: { method: 'POST',
        body: { mode: 'formdata', formdata: [
          { key: 'a', value: '1', type: 'text', description: '文本字段' },
          { key: 'file', type: 'file', src: '/tmp/x.png', description: '文件字段' },
          { key: 'nofile', type: 'file', description: '没有路径' },
        ] },
        url: 'https://api.example.com/upload' } },
      { name: 'JS 脚本', request: { method: 'POST', body: { mode: 'raw', raw: 'console.log(1)', options: { raw: { language: 'javascript' } } }, url: 'https://api.example.com/js' } },
      { name: 'XML', request: { method: 'POST', body: { mode: 'raw', raw: '<a/>', options: { raw: { language: 'xml' } } }, url: 'https://api.example.com/x' } },
      { name: '表单', request: { method: 'POST', body: { mode: 'urlencoded', urlencoded: [{ key: 'k', value: 'v', description: '说明' }] }, url: 'https://api.example.com/form' } },
      { name: '二进制', request: { method: 'POST', body: { mode: 'file', file: { src: '/tmp/a.bin' } }, url: 'https://api.example.com/bin' } },
      { name: 'GraphQL', request: { method: 'POST', body: { mode: 'graphql', graphql: { query: 'query { me { id } }', variables: '{"a":1}' } }, url: 'https://api.example.com/graphql' } },
      { name: 'Digest', request: { method: 'GET', auth: { type: 'digest', digest: [{ key: 'username', value: 'du' }, { key: 'password', value: 'dp' }] }, url: 'https://api.example.com/d' } },
      { name: 'APIKey', request: { method: 'GET', auth: { type: 'apikey', apikey: [{ key: 'key', value: 'X-API-Key' }, { key: 'value', value: 'kk' }, { key: 'in', value: 'query' }] }, url: 'https://api.example.com/k' } },
      { name: 'OAuth2', request: { method: 'POST', auth: { type: 'oauth2', oauth2: [
          { key: 'grant_type', value: 'authorization_code' }, { key: 'authUrl', value: 'https://a/auth' },
          { key: 'accessTokenUrl', value: 'https://a/token' }, { key: 'clientId', value: 'cid' }, { key: 'clientSecret', value: 'csec' },
          { key: 'scope', value: 'read' }, { key: 'redirect_uri', value: 'http://127.0.0.1:9000/cb' } ] },
        url: 'https://api.example.com/oauth' } },
      { name: '无认证覆盖', request: { method: 'GET', auth: { type: 'noauth' }, url: 'https://api.example.com/open' } },
    ] },
    { name: '健康检查', request: { method: 'GET', url: '{{baseUrl}}/health' } },
  ],
  variable: [{ key: 'baseUrl', value: 'https://api.example.com' }, { key: 'off', value: 'x', disabled: true }],
};

const r = fromPostman(sample);
ok('集合名 + 描述', r.name === '用户服务' && r.description === '用户相关接口');
ok('集合级 auth / 脚本', r.auth && r.auth.type === 'bearer' && r.auth.token === 'COL-TOKEN'
  && r.preRequestScript.includes('col pre') && r.testScript === 'pm.test("col", () => {})\nconsole.log("two")');
ok('集合变量(跳过 disabled)', r.variables.length === 1 && r.variables[0].key === 'baseUrl');
ok('顶层 2 项', r.items.length === 2 && r.items[0].kind === 'folder' && r.items[0].items.length === 12);

const folder = r.items[0];
ok('文件夹描述 + 文件夹脚本', folder.description === '用户文件夹' && folder.preRequestScript.includes('folder pre'));
const byName = Object.fromEntries(folder.items.map((x) => [x.name, x]));

const list = byName['获取列表'];
ok('GET 参数 + 参数描述', list.params.length === 2 && list.params[0].key === 'page' && list.params[0].description === '页码');
ok('header 跳过 disabled + 保留描述', list.headers.length === 1 && list.headers[0].key === 'Accept' && list.headers[0].description === '要 JSON');
ok('请求脚本导入成 testScript', list.testScript === 'pm.test("200", () => {});\nconsole.log(1);');
ok('响应示例导入', list.examples.length === 1 && list.examples[0].name === '成功示例' && list.examples[0].status === 200 && list.examples[0].body === '{"code":0}' && list.examples[0].headers[0][0] === 'content-type');
ok('没自己 auth 的请求 → inherit', list.auth.type === 'inherit');

const create = byName['创建用户'];
ok('basic auth', create.auth.type === 'basic' && create.auth.username === 'u1' && create.auth.password === 'p1');
ok('JSON body', create.bodyMode === 'json' && create.rawLang === 'json' && create.bodyText === '{"name":"张三"}');

const up = byName['上传'];
ok('formdata → multipart（文本 + 文件 + 描述）', up.bodyMode === 'multipart' && up.bodyMultipart.length === 3
  && up.bodyMultipart[0].key === 'a' && up.bodyMultipart[0].value === '1' && up.bodyMultipart[0].description === '文本字段'
  && up.bodyMultipart[1].type === 'file' && up.bodyMultipart[1].filePath === '/tmp/x.png' && up.bodyMultipart[1].description === '文件字段'
  && up.bodyMultipart[2].type === 'file' && up.bodyMultipart[2].filePath === '');
ok('缺文件路径只告警 1 次', r.warnings.files === 1);

ok('raw javascript 保留 rawLang', byName['JS 脚本'].bodyMode === 'text' && byName['JS 脚本'].rawLang === 'javascript');
ok('raw xml 保留 rawLang', byName['XML'].rawLang === 'xml');
ok('urlencoded 表单 + 描述', byName['表单'].bodyMode === 'form' && byName['表单'].bodyForm[0].value === 'v' && byName['表单'].bodyForm[0].description === '说明');
ok('binary 文件导入', byName['二进制'].bodyMode === 'binary' && byName['二进制'].bodyFile === '/tmp/a.bin');
ok('graphql body', byName['GraphQL'].bodyMode === 'graphql' && byName['GraphQL'].graphqlQuery === 'query { me { id } }' && byName['GraphQL'].graphqlVariables === '{"a":1}');
ok('digest auth', byName['Digest'].auth.type === 'digest' && byName['Digest'].auth.username === 'du' && byName['Digest'].auth.password === 'dp');
ok('apikey auth（in=query）', byName['APIKey'].auth.type === 'apikey' && byName['APIKey'].auth.apiKey.key === 'X-API-Key' && byName['APIKey'].auth.apiKey.value === 'kk' && byName['APIKey'].auth.apiKey.placement === 'query');
ok('oauth2 auth（授权码）', byName['OAuth2'].auth.type === 'oauth2' && byName['OAuth2'].auth.oauth2.mode === 'authcode'
  && byName['OAuth2'].auth.oauth2.authUrl === 'https://a/auth' && byName['OAuth2'].auth.oauth2.tokenUrl === 'https://a/token'
  && byName['OAuth2'].auth.oauth2.clientId === 'cid' && byName['OAuth2'].auth.oauth2.redirectUri === 'http://127.0.0.1:9000/cb');
ok('noauth 覆盖 → none', byName['无认证覆盖'].auth.type === 'none');

// 不认识的认证类型 → 计数
const badAuth = fromPostman({ info: { name: 'x' }, item: [{ name: 'r', request: { method: 'GET', url: 'https://x/y', auth: { type: 'hawk', hawk: [] } } }] });
ok('未知认证类型告警', badAuth.warnings.badAuth === 1 && badAuth.items[0].auth.type === 'none');

// ---- 导出 → 再导入 roundtrip ----
const col = {
  id: 'c1', name: '用户服务', description: '用户相关接口',
  variables: [{ key: 'baseUrl', value: 'https://api.example.com', enabled: true }, { key: 'off', value: 'x', enabled: false }],
  auth: r.auth,
  preRequestScript: r.preRequestScript,
  testScript: r.testScript,
  items: r.items,
};
const ph = toPostman(col);
ok('导出 schema v2.1 + 变量 + 集合脚本 + 集合 auth', ph.info.schema.includes('v2.1.0')
  && ph.variable.length === 2 && ph.variable[1].disabled === true
  && ph.event.length === 2 && ph.auth.type === 'bearer');

const outFolder = ph.item[0];
ok('导出文件夹带描述/脚本', outFolder.description === '用户文件夹' && outFolder.event[0].listen === 'prerequest');
const outByName = Object.fromEntries(outFolder.item.map((x) => [x.name, x]));
ok('导出 formdata（file src + 描述）', outByName['上传'].request.body.mode === 'formdata'
  && outByName['上传'].request.body.formdata[1].type === 'file' && outByName['上传'].request.body.formdata[1].src === '/tmp/x.png'
  && outByName['上传'].request.body.formdata[1].description === '文件字段');
ok('导出 raw javascript / xml', outByName['JS 脚本'].request.body.options.raw.language === 'javascript' && outByName['XML'].request.body.options.raw.language === 'xml');
ok('导出 binary file', outByName['二进制'].request.body.mode === 'file' && outByName['二进制'].request.body.file.src === '/tmp/a.bin');
ok('导出 digest / apikey / oauth2 / noauth', outByName['Digest'].request.auth.type === 'digest'
  && outByName['APIKey'].request.auth.apikey.some((x) => x.key === 'in' && x.value === 'query')
  && outByName['OAuth2'].request.auth.oauth2.some((x) => x.key === 'grant_type' && x.value === 'authorization_code')
  && outByName['无认证覆盖'].request.auth.type === 'noauth');
ok('导出 inherit 不写 request.auth', !outByName['获取列表'].request.auth);
ok('导出请求脚本 + 响应示例', outByName['获取列表'].event[0].listen === 'test' && outByName['获取列表'].response.length === 1 && outByName['获取列表'].response[0].code === 200);

const back = fromPostman(ph);
const backByName = Object.fromEntries(back.items[0].items.map((x) => [x.name, x]));
ok('roundtrip 集合 auth/脚本/变量', back.auth.type === 'bearer' && back.preRequestScript === r.preRequestScript && back.variables.length === 1);
ok('roundtrip 请求数一致', back.items[0].items.length === folder.items.length);
ok('roundtrip 列表请求（参数/头/脚本/示例/inherit）', backByName['获取列表'].params.length === 2
  && backByName['获取列表'].headers.length === 1 && backByName['获取列表'].testScript.includes('pm.test("200"')
  && backByName['获取列表'].examples.length === 1 && backByName['获取列表'].auth.type === 'inherit');
ok('roundtrip 上传 formdata 文件与描述', backByName['上传'].bodyMode === 'multipart'
  && backByName['上传'].bodyMultipart[1].filePath === '/tmp/x.png' && backByName['上传'].bodyMultipart[1].description === '文件字段');
ok('roundtrip rawLang / binary / digest / apikey / oauth2 / graphql', backByName['JS 脚本'].rawLang === 'javascript'
  && backByName['二进制'].bodyFile === '/tmp/a.bin'
  && backByName['Digest'].auth.username === 'du'
  && backByName['APIKey'].auth.apiKey.placement === 'query'
  && backByName['OAuth2'].auth.oauth2.mode === 'authcode'
  && backByName['GraphQL'].graphqlQuery === 'query { me { id } }');
ok('roundtrip 无认证覆盖仍为 none', backByName['无认证覆盖'].auth.type === 'none');

// ---- Postman 环境文件 ----
const env = fromPostmanEnvironment({ name: '测试环境', _postman_variable_scope: 'environment', values: [
  { key: 'base_url', value: 'https://t.example.com', enabled: true },
  { key: 'off', value: 'x', enabled: false },
  { key: 'token', value: 'tk', enabled: true },
] });
ok('Postman 环境文件导入', env.name === '测试环境' && env.vars.length === 2 && env.vars[0].key === 'base_url' && env.vars[1].key === 'token');

console.log(fails ? `FAILED ${fails}` : 'ALL PASS');
