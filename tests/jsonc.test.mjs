// JSONC 规范化：raw JSON 里的 // 注释、/* */ 注释、尾逗号在发送/美化前去掉（字符串里的不动）
import { stripJsonComments, stripJsonTrailingCommas, normalizeJsonc, parseJsonc } from '../src/jsonc.js';
import { buildRequest } from '../src/run.js';

let fails = 0;
const ok = (name, cond, extra) => {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' -> ' + (extra === undefined ? '' : JSON.stringify(extra))));
  if (!cond) fails++;
};

// 1. 行注释
const src1 = '{\n  "a": 1, // 注释\n  "b": "http://x.test/y" // 尾\n}';
const c1 = stripJsonComments(src1);
ok('行注释去掉、长度不变', c1.length === src1.length && !c1.includes('注释') && !c1.includes('尾'));
ok('字符串里的 // 保留', c1.includes('"http://x.test/y"'));
ok('行注释后 JSON 合法', JSON.parse(c1).a === 1 && JSON.parse(c1).b === 'http://x.test/y');
ok('换行保留（行号不错位）', c1.split('\n').length === src1.split('\n').length);

// 2. 块注释
const src2 = '{\n  /* 多行\n     注释 */\n  "a": 2\n}';
const c2 = stripJsonComments(src2);
ok('块注释去掉、换行保留', !c2.includes('多行') && c2.split('\n').length === src2.split('\n').length && JSON.parse(c2).a === 2);

// 3. 字符串里的 /* 不动
const src3 = '{"url":"https://a.test/*not-comment*/b","x":1}';
ok('字符串里的 /* */ 保留', JSON.parse(stripJsonComments(src3)).url === 'https://a.test/*not-comment*/b');

// 4. 转义引号里的 // 不动
const src4 = '{"s":"he said \\"http://x\\"","n":1}';
ok('转义引号内的 // 保留', JSON.parse(stripJsonComments(src4)).s === 'he said "http://x"');

// 5. 尾逗号
ok('尾逗号（对象）', JSON.parse(stripJsonTrailingCommas('{"a":1,}')).a === 1);
ok('尾逗号（数组）', JSON.parse(stripJsonTrailingCommas('[1,2,3,]')).length === 3);
ok('字符串里的逗号不动', JSON.parse(stripJsonTrailingCommas('{"a":"x,}"}')).a === 'x,}');
ok('注释+尾逗号一起 normalize 后可 parse', parseJsonc('{\n // c\n "a": [1,2,],\n "b": {"c": 3},\n}').a.length === 2);

// 6. 用户实际场景：带注释的 raw JSON body → buildRequest 发送出去是合法 JSON 且变量已替换
const userBody = `{
  "appId": "{{appId}}",
  "timestamps": "{{timestamp_ms}}",
  "signature": "{{signature}}",//appid+时间戳+secret 的md5 secret:abc123
  "signType": "freeSign",  //batchSign-批量签 freeSign-自由签
  "callbackUrl": "",
  "isGlobalSeal": "0", // 0-与文档关联（按文档拆分） 1-全局印章
  "isPreSign": "0", // 0-无预签署印章 1-有预签署印章
  "fileInfos": [
    {
      "fileId": "11111", // http://a.test/x 这种字符串里的 // 不能动
    },
  ],
}`;
const built = await buildRequest({
  method: 'POST', url: 'http://127.0.0.1:9/essPdf/h5sign/api/taskInit', headers: [], bodyMode: 'json', rawLang: 'json', bodyText: userBody,
}, { appId: 'APP-1', timestamp_ms: '1700000000000', signature: 'deadbeef' });
let parsed = null;
let err = null;
try { parsed = JSON.parse(built.body); } catch (e) { err = e.message; }
ok('带注释的 JSON body 发出时是合法 JSON', !err && parsed !== null, err);
ok('变量插值生效', parsed && parsed.appId === 'APP-1' && parsed.signature === 'deadbeef');
ok('注释内容被去掉', built.body && !built.body.includes('batchSign') && !built.body.includes('abc123'));
ok('fileInfos 尾逗号处理', parsed && parsed.fileInfos.length === 1 && parsed.fileInfos[0].fileId === '11111');
ok('Content-Type 仍是 application/json', built.headers.some(([k, v]) => /content-type/i.test(k) && /json/i.test(v)));

// 7. 纯 JSON 不受影响（字节不变）
const pure = '{\n  "a": 1,\n  "b": "x"\n}';
const built2 = await buildRequest({ method: 'POST', url: 'http://x.test', headers: [], bodyMode: 'json', rawLang: 'json', bodyText: pure }, {});
ok('纯 JSON 原样发送（不重排、不变字节）', built2.body === pure);

// 8. 非法 JSON 不会被吞掉：还是原样发出去（由服务端报错，不静默改成空）
const bad = '{ "a": 1, "b": oops }';
const built3 = await buildRequest({ method: 'POST', url: 'http://x.test', headers: [], bodyMode: 'json', rawLang: 'json', bodyText: bad }, {});
ok('非法 JSON 仍原样发送', built3.body.includes('oops'));

if (fails) {
  console.log(`FAILED ${fails}`);
  process.exit(1);
}
console.log('ALL PASS');
