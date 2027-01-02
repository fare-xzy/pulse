// CryptoJS 兼容子集测试 + 脚本运行时里 CryptoJS / require('crypto-js') 可用性
import { createHash, createHmac } from 'node:crypto';
import { createScriptRuntime } from '../src/scripts.js';
import CryptoJS from '../src/cryptojs.js';

let fails = 0;
const ok = (name, cond, extra) => {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' -> ' + (extra === undefined ? '' : JSON.stringify(extra))));
  if (!cond) fails++;
};

const nodeHash = (algo, s) => createHash(algo).update(s, 'utf8').digest('hex');
const nodeHmac = (algo, key, s) => createHmac(algo, Buffer.from(key, 'utf8')).update(s, 'utf8').digest('hex');

ok('CryptoJS 是对象', CryptoJS && typeof CryptoJS.MD5 === 'function');
const samples = ['', 'abc', '中文测试', 'a'.repeat(64), 'a'.repeat(65), 'b'.repeat(200), '{"appId":"A1","ts":1700000000000}'];
let md5Ok = true;
let sha1Ok = true;
let sha256Ok = true;
for (const s of samples) {
  if (CryptoJS.MD5(s).toString() !== nodeHash('md5', s)) md5Ok = false;
  if (CryptoJS.SHA1(s).toString() !== nodeHash('sha1', s)) sha1Ok = false;
  if (CryptoJS.SHA256(s).toString() !== nodeHash('sha256', s)) sha256Ok = false;
}
ok(`MD5 对照 node（${samples.length} 个样本）`, md5Ok);
ok(`SHA1 对照 node（${samples.length} 个样本）`, sha1Ok);
ok(`SHA256 对照 node（${samples.length} 个样本）`, sha256Ok);
ok('MD5("abc") 常量', CryptoJS.MD5('abc').toString() === '900150983cd24fb0d6963f7d28e17f72');
ok('MD5("") 常量', CryptoJS.MD5('').toString() === 'd41d8cd98f00b204e9800998ecf8427e');
ok('HmacMD5 RFC2202', CryptoJS.HmacMD5('what do ya want for nothing?', 'Jefe').toString() === '750c783e6ab0b503eaa86e310a5db738');
ok('HmacSHA1 RFC2202', CryptoJS.HmacSHA1('what do ya want for nothing?', 'Jefe').toString() === 'effcdf6ae5eb2fa2d27416d5f184df9c259a7c79', CryptoJS.HmacSHA1('what do ya want for nothing?', 'Jefe').toString());
ok('HmacSHA256 RFC4231', CryptoJS.HmacSHA256('what do ya want for nothing?', 'Jefe').toString() === '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843', CryptoJS.HmacSHA256('what do ya want for nothing?', 'Jefe').toString());
ok('HmacMD5 对照 node', CryptoJS.HmacMD5('数据', '长密钥'.repeat(20)).toString() === nodeHmac('md5', '长密钥'.repeat(20), '数据'));
ok('HmacSHA256 对照 node', CryptoJS.HmacSHA256('数据', 'k').toString() === nodeHmac('sha256', 'k', '数据'));
ok('enc.Base64 stringify', CryptoJS.enc.Base64.stringify(CryptoJS.enc.Utf8.parse('hi')) === 'aGk=');
ok('enc.Base64 parse', CryptoJS.enc.Utf8.stringify(CryptoJS.enc.Base64.parse('5Lit5paH')) === '中文');
ok('enc.Hex parse', CryptoJS.enc.Hex.stringify(CryptoJS.enc.Hex.parse('00ff')) === '00ff');
ok('enc.Hex.parse 后 MD5 同 bytes', CryptoJS.MD5(CryptoJS.enc.Hex.parse('616263')).toString() === CryptoJS.MD5('abc').toString());
ok('MD5 .toString(Base64)', CryptoJS.MD5('abc').toString(CryptoJS.enc.Base64) === 'kAFQmDzST7DWlj99KOF/cg==', CryptoJS.MD5('abc').toString(CryptoJS.enc.Base64));
ok('concat', CryptoJS.enc.Utf8.stringify(CryptoJS.enc.Utf8.parse('ab').concat(CryptoJS.enc.Utf8.parse('cd'))) === 'abcd');
ok('lib.WordArray.create', CryptoJS.enc.Hex.stringify(CryptoJS.lib.WordArray.create([0x61, 0x62])) === '6162');

// ---- 在脚本运行时里用 CryptoJS（模拟用户前置脚本：sign = MD5(appId + ts + secret)）----
const expectedSign = CryptoJS.MD5('A1' + '1700000000000' + 's3').toString();
const rt = createScriptRuntime({ phase: 'pre', localVars: { appId: 'A1', secret: 's3' } });
const results = await rt.run([
  `
  const appId = pm.variables.get('appId');
  const ts = '1700000000000';
  const sign = CryptoJS.MD5(appId + ts + pm.variables.get('secret')).toString();
  const sign2 = require('crypto-js').MD5(appId + ts + pm.variables.get('secret')).toString();
  pm.variables.set('signature', sign);
  pm.test('CryptoJS 可用且两种写法一致', () => {
    pm.expect(sign).to.equal(sign2);
    pm.expect(sign).to.equal('${expectedSign}');
  });
  `,
]);
ok('脚本里 CryptoJS 不报错', rt.errors.length === 0, rt.errors);
ok('脚本断言通过', results.length === 1 && results[0].pass === true, results);
ok('pm.variables.signature 已设置', (() => {
  try {
    return rt.pm.variables.get('signature') === expectedSign;
  } catch {
    return false;
  }
})());

if (fails) {
  console.log(`FAILED ${fails}`);
  process.exit(1);
}
console.log('ALL PASS');
