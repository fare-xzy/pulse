import { fromPostman, toPostman } from 'file:///Volumes/EiHei/work/idea/rust/Pulse/src/postman.js';

const sample = {
  info: { name: '用户服务', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
  item: [
    { name: '用户', item: [
      { name: '获取列表', request: { method: 'GET', header: [{ key: 'Accept', value: 'application/json' }, { key: 'X-Skip', value: '1', disabled: true }],
        url: { raw: 'https://api.example.com/users?page=1&size=10', protocol: 'https', host: ['api','example','com'], path: ['users'], query: [{key:'page',value:'1'},{key:'size',value:'10'}] } } },
      { name: '创建用户', request: { method: 'POST', header: [], auth: { type: 'bearer', bearer: [{ key: 'token', value: 'abc123' }] },
        body: { mode: 'raw', raw: '{"name":"张三"}', options: { raw: { language: 'json' } } },
        url: { raw: 'https://api.example.com/users' } } },
      { name: '上传', request: { method: 'POST', body: { mode: 'formdata', formdata: [{ key: 'a', value: '1', type: 'text' }, { key: 'file', type: 'file', src: '/tmp/x.png' }] }, url: 'https://api.example.com/upload' } },
    ]},
    { name: '健康检查', request: { method: 'GET', url: '{{baseUrl}}/health' } },
  ],
  variable: [{ key: 'baseUrl', value: 'https://api.example.com' }],
  event: [{ listen: 'prerequest', script: { exec: ['console.log(1)'] } }],
};

const r = fromPostman(sample);
const ok = (name, cond) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) process.exitCode = 1; };
ok('集合名', r.name === '用户服务');
ok('顶层 2 项(文件夹+请求)', r.items.length === 2);
ok('文件夹 3 个请求', r.items[0].kind === 'folder' && r.items[0].items.length === 3);
const list = r.items[0].items[0];
ok('GET 参数 2 个', list.params.length === 2 && list.params[0].key === 'page');
ok('disabled header 被跳过', list.headers.length === 1 && list.headers[0].key === 'Accept');
const create = r.items[0].items[1];
ok('POST bearer token', create.auth.type === 'bearer' && create.auth.token === 'abc123');
ok('POST json body', create.bodyMode === 'json' && create.bodyText === '{"name":"张三"}');
ok('formdata 文本字段保留/文件告警', create && r.items[0].items[2].bodyMode === 'form' && r.items[0].items[2].bodyForm.length === 1 && r.warnings.files === 1);
ok('集合变量解析', r.variables.length === 1 && r.variables[0].key === 'baseUrl');
ok('脚本告警计数', r.warnings.scripts === 1);

// 反向: 导出 -> 再导入应一致
const col = { id: 'c1', name: '用户服务', items: r.items };
const ph = toPostman(col);
ok('导出 schema v2.1', ph.info.schema.includes('v2.1.0'));
ok('导出 2 个顶层 item', ph.item.length === 2);
ok('导出 folder 名', ph.item[0].name === '用户' && ph.item[0].item.length === 3);
const back = fromPostman(ph);
ok('roundtrip 请求数一致', JSON.stringify(back.items[0].items.map(x=>x.method)) === JSON.stringify(r.items[0].items.map(x=>x.method)));
ok('roundtrip body 保留', back.items[0].items[1].bodyMode === 'json' && back.items[0].items[1].bodyText === '{"name":"张三"}');
ok('roundtrip auth 保留', back.items[0].items[1].auth.type === 'bearer' && back.items[0].items[1].auth.token === 'abc123');
console.log('DONE');
