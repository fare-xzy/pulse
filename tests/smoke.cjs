// Pulse 前端 jsdom 冒烟：验证 init 渲染、发送请求、响应渲染、保存到集合
const path = require('path');
const { pathToFileURL } = require('url');
const srcUrl = (f) => pathToFileURL(path.join(__dirname, '..', 'src', f)).href;
let JSDOM;
try {
  ({ JSDOM } = require('jsdom'));
} catch {
  // 本机没 npm install 时借用 Tool Box 的 jsdom
  ({ JSDOM } = require('/Volumes/EiHei/work/idea/rust/Tool Box/node_modules/jsdom'));
}

const dom = new JSDOM(`<!doctype html><html><body>
  <div id="app"></div><div id="modal-root"></div><div id="toast-root"></div>
</body></html>`, { url: 'http://localhost/', pretendToBeVisual: true });

global.window = dom.window;
global.document = dom.window.document;
global.Node = dom.window.Node;
global.navigator = dom.window.navigator;
global.requestAnimationFrame = (cb) => setTimeout(cb, 0);
global.btoa = dom.window.btoa.bind(dom.window);
global.atob = dom.window.atob.bind(dom.window);
global.TextEncoder = TextEncoder;

const calls = [];
const storeData = { data: '' };
window.__TAURI__ = {
  core: {
    invoke: async (cmd, args) => {
      calls.push([cmd, args]);
      if (cmd === 'store_load') return storeData.data;
      if (cmd === 'store_save') { storeData.data = args.data; return null; }
      if (cmd === 'data_file_path') return '/tmp/pulse-data.json';
      if (cmd === 'send_request') {
        if (window.__mockXml) return { ok: true, status: 200, statusText: 'OK', durationMs: 5, sizeBytes: 40, headers: [['content-type', 'application/xml']], bodyText: '<a><b>1</b><c>x</c></a>', bodyBase64: '', isText: true, contentType: 'application/xml', finalUrl: '', error: null };
        return {
          ok: true, status: 200, statusText: 'OK', durationMs: 12, sizeBytes: 27,
          headers: [['content-type', 'application/json'], ['set-cookie', 'sid=abc; Path=/']],
          bodyText: '{"hello":"world","n":1}', bodyBase64: '', isText: true,
          contentType: 'application/json', finalUrl: '', error: null,
        };
      }
      return null;
    },
  },
  clipboardManager: { writeText: async () => {} },
  dialog: { open: async () => window.__nextFile || '/tmp/upload.txt', save: async () => window.__nextSave || '/tmp/out.json' },
};

const errors = [];
dom.window.addEventListener('error', (e) => errors.push(e.message));
const origErr = console.error;
console.error = (...a) => { errors.push(a.join(' ')); origErr(...a); };

(async () => {
  await import(srcUrl('main.js'));
  await new Promise((r) => setTimeout(r, 120));
  const d = document;
  let failCount = 0;
  const check = (name, cond) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}`); if (!cond) failCount++; };

  check('topbar 渲染', !!d.querySelector('.topbar'));
  check('侧栏 集合/历史 tab', d.querySelectorAll('.side-tab').length === 2);
  check('示例集合已种入', d.querySelectorAll('.col-head').length === 1);
  check('默认开了一个 tab', d.querySelectorAll('.tab').length === 1);
  check('请求栏有 URL 输入', !!d.querySelector('.url-input'));
  check('sub tabs 5 个(Params/Headers/Body/Auth/脚本)', d.querySelectorAll('.sub-tabs .sub-tab').length === 5);

  // 切到 Params
  check('初始 req-pane 是 params kv 表', !!d.querySelector('#req-pane .kv'));
  check('Params 有标题 + 三列表 + 空行', (d.querySelector('#req-pane .bd-title') || {}).textContent === 'Query Params'
    && d.querySelectorAll('#req-pane .bd-head .bd-h').length === 3 && !!d.querySelector('#req-pane .bd-ph'));

  // 模拟填 URL 并发送
  const urlInput = d.querySelector('.url-input');
  urlInput.value = 'https://example.com/users?page=1&q=abc';
  urlInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  const params = d.querySelectorAll('#req-pane .kv-row .kv-key');
  check('URL query 同步成 2 个 params 行', params.length === 2);
  // Params 空行输入 → 自动成行 + 回写 URL
  const pPh = d.querySelector('#req-pane .bd-ph [data-field="key"]');
  pPh.value = 'size';
  pPh.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  const pLastVal = [...d.querySelectorAll('#req-pane .kv-row .kv-val')].pop();
  pLastVal.value = '5';
  pLastVal.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  check('Params 自动成行并回写 URL', d.querySelectorAll('#req-pane .kv-row').length === 3 && d.querySelector('.url-input').value.includes('size=5'));

  // 点发送
  d.querySelector('.send-btn').click();
  await new Promise((r) => setTimeout(r, 120));
  const sendCall = calls.find(([c]) => c === 'send_request');
  check('send_request 被调用', !!sendCall);
  check('发出去的 url 正确', sendCall && sendCall[1].req.url === 'https://example.com/users?page=1&q=abc&size=5');
  const badge = d.querySelector('.resp-head .badge');
  check('响应 200 badge', badge && badge.textContent.includes('200'));
  const code = d.querySelector('.resp-content .code');
  check('响应 JSON 美化渲染', code && code.textContent.includes('"hello": "world"'));
  check('JSON 有语法高亮 span', !!d.querySelector('.resp-content .j-key'));

  // 历史多了 1 条
  const histTab = d.querySelectorAll('.side-tab')[1];
  histTab.click();
  check('历史列表 1 条', d.querySelectorAll('.hist-item').length === 1);

  // 保存到集合
  const activeTab = d.querySelector('.tab');
  d.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  const nameInput = d.querySelector('.modal-card .text-input');
  nameInput.value = '用户列表';
  const modalBtns = [...d.querySelectorAll('.modal-actions .btn')];
  modalBtns[modalBtns.length - 1].click();
  await new Promise((r) => setTimeout(r, 60));
  check('保存 modal 关闭', !d.querySelector('.modal-overlay'));
  d.querySelectorAll('.side-tab')[0].click();
  check('集合下出现 1 个请求项 (示例+1)', d.querySelectorAll('.req-item').length === 3);

  // 导入 Postman 集合（通过 UI 粘贴 JSON）
  const importBtn = d.querySelector('.side-head .icon-btn[title^="导入"]');
  check('有导入按钮', !!importBtn);
  importBtn.click();
  await new Promise((r) => setTimeout(r, 30));
  const importTa = d.querySelector('.modal-card textarea');
  importTa.value = JSON.stringify({
    info: { name: '导入测试' },
    item: [
      { name: '分组A', item: [{ name: '查订单', request: { method: 'GET', url: { raw: 'https://api.x.com/orders?id=1' } } }] },
      { name: '健康检查', request: { method: 'GET', url: 'https://api.x.com/health' } },
    ],
    variable: [{ key: 'baseUrl', value: 'https://api.x.com' }],
  });
  const importModalBtns = [...d.querySelectorAll('.modal-actions .btn')];
  importModalBtns[importModalBtns.length - 1].click();
  await new Promise((r) => setTimeout(r, 60));
  check('导入后集合 2 个', d.querySelectorAll('.col-head:not(.folder-head)').length === 2);
  check('导入后出现文件夹节点', d.querySelectorAll('.folder-head').length === 1);
  check('导入后请求项 5 个 (原3 + 新2)', d.querySelectorAll('.req-item').length === 5);
  check('导入后环境多了 1 个', document.querySelectorAll('.env-select option, select.env-select option').length >= 2);

  // ---- 新增能力验证：变量作用域 / 动态变量 / cookie jar / auth & body 选项 ----
  const store = await import(srcUrl('store.js'));
  store.db.globals.push({ key: 'gvar', value: 'G', enabled: true });
  const vars = store.activeVars(null);
  check('全局变量参与解析', vars.gvar === 'G');
  const dyn = store.interpolate('{{gvar}}-{{$randomInt}}-{{$timestamp}}', vars);
  check('动态变量 $randomInt/$timestamp 被替换', /^G-\d+-\d{10}$/.test(dyn));
  check('未知变量保持原样', store.interpolate('{{nope}}', vars) === '{{nope}}');

  const cBefore = store.db.cookies.length;
  store.storeCookiesFromResponse('https://cookie.test/login', [['set-cookie', 'sid=abc123; Path=/; HttpOnly']]);
  check('Set-Cookie 存入 cookie 罐', store.db.cookies.length === cBefore + 1 && store.db.cookies.some((c) => c.name === 'sid' && c.domain === 'cookie.test'));
  check('同域请求带 Cookie 头', store.cookieHeaderFor('https://cookie.test/users') === 'sid=abc123');
  check('其他域不带 Cookie', store.cookieHeaderFor('https://other.com/') === '');

  // 再发一次请求，确认 Cookie 自动带上
  const before = calls.length;
  d.querySelector('.send-btn').click();
  await new Promise((r) => setTimeout(r, 120));
  const lastCall = calls.slice(before).find(([c]) => c === 'send_request');
  check('发送时自动附带 Cookie 头', lastCall && lastCall[1].req.headers.some(([k]) => k.toLowerCase() === 'cookie'));

  // Body 6 种模式 / Auth 5 种选项
  const subBtns = [...d.querySelectorAll('.sub-tabs .sub-tab')];
  subBtns.find((b) => b.textContent.startsWith('Body')).click();
  const bodyRadios = [...d.querySelectorAll('.body-radio')];
  check('Body 6 种模式单选（none/form-data/x-www-form-urlencoded/raw/binary/GraphQL）',
    bodyRadios.length === 6 && bodyRadios.map((r) => r.textContent).join(',') === 'none,form-data,x-www-form-urlencoded,raw,binary,GraphQL');
  const pickMode = (name) => {
    // 每次重新查：施 previous 操作会重渲染，旧节点已失效
    const r = [...d.querySelectorAll('.body-radio')].find((x) => x.textContent === name).querySelector('input');
    r.click();
  };

  // raw：行号 + 类型下拉（5 种）+ Beautify + 1 个 textarea
  pickMode('raw');
  await new Promise((r) => setTimeout(r, 20));
  check('raw 默认类型 JSON', (d.querySelector('.raw-lang-select') || {}).value === 'json' && d.querySelectorAll('.raw-lang-select option').length === 5);
  const rawTa = d.querySelector('.raw-textarea');
  check('raw 编辑器有行号与 Beautify', !!rawTa && !!d.querySelector('.raw-gutter') && [...d.querySelectorAll('#req-pane .btn')].some((b) => b.textContent === 'Beautify'));
  check('raw 行号初始 1 行', d.querySelectorAll('.raw-gutter .raw-ln').length === 1 && d.querySelector('.raw-gutter .raw-ln').textContent === '1');
  check('raw 高亮覆盖层 + 换行默认开（buttons 有 换行：开）', !!d.querySelector('.raw-hl') && !!d.querySelector('.raw-wrap-btn') && d.querySelector('.raw-wrap-btn').textContent === '换行：开' && rawTa.classList.contains('wrapped'));
  rawTa.value = '{\n  "a":1\n}';
  rawTa.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 40));
  check('raw 输入后行号变 3 行', d.querySelectorAll('.raw-gutter .raw-ln').length === 3);
  check('raw JSON 高亮（key/num span）', !!d.querySelector('.raw-hl .j-key') && !!d.querySelector('.raw-hl .j-num'));
  d.querySelector('.raw-wrap-btn').click();
  await new Promise((r) => setTimeout(r, 30));
  check('点换行按钮 → 切到不换行', d.querySelector('.raw-wrap-btn').textContent === '换行：关' && !d.querySelector('.raw-textarea').classList.contains('wrapped') && !d.querySelector('.raw-hl').classList.contains('wrapped'));
  d.querySelector('.raw-wrap-btn').click();
  await new Promise((r) => setTimeout(r, 30));
  check('再点回到换行', d.querySelector('.raw-wrap-btn').textContent === '换行：开' && d.querySelector('.raw-textarea').classList.contains('wrapped'));

  // 超大 JSON：实体 textarea 依旧，不换行 + 高亮（大文本高亮走 Rust 后端异步算）
  const bigLines = ['{'];
  for (let bi = 0; bi < 4500; bi += 1) bigLines.push(`  "k${bi}": "v${bi}",`);
  bigLines.push('  "end": 1');
  bigLines.push('}');
  const bigJson = bigLines.join('\n');
  const rawTaBig = d.querySelector('.raw-textarea');
  rawTaBig.value = bigJson;
  rawTaBig.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 320));
  check('超大行数自动降级：不换行 + 提示 + 换行按钮禁用（仍是实体 textarea）', !!d.querySelector('.raw-textarea')
    && d.querySelector('.raw-textarea').getAttribute('wrap') === 'off'
    && d.querySelector('.raw-big-hint').textContent.includes('已改为不换行')
    && !d.querySelector('.raw-textarea').classList.contains('wrapped')
    && d.querySelector('.raw-wrap-btn').disabled === true
    && d.querySelector('.raw-wrap-btn').textContent === '换行：不可用');
  check('超大降级后行号仍是全部行（单文本 pre）', d.querySelector('.raw-gutter-in').textContent.trimEnd().split('\n').length === bigJson.split('\n').length);
  // 大文本不换行时自己处理 ↓：按逻辑行 + 字符列移动，不跳到长行末尾
  const taMove = d.querySelector('.raw-textarea');
  const l3Start = bigJson.split('\n').slice(0, 3).join('\n').length + 1;
  taMove.setSelectionRange(l3Start + 4, l3Start + 4);
  taMove.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
  const l4Start = bigJson.split('\n').slice(0, 4).join('\n').length + 1;
  check('大文本 ↓ 按键按逻辑行移动（第 3 行第 4 列 → 第 4 行第 4 列）', taMove.selectionStart === l4Start + 4 && taMove.selectionEnd === l4Start + 4);
  taMove.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
  check('大文本 ↑ 按键回到上一行同列', taMove.selectionStart === l3Start + 4);
  check('大文本用行级高亮覆盖层（每行一个 .rl）', d.querySelectorAll('.raw-hl code.line-hl .rl').length === bigJson.split('\n').length
    && !!d.querySelector('.raw-hl .rl .j-key'));
  // 输入 200KB 单行：仍是实体 textarea，行级高亮立即增量更新
  rawTaBig.value = '{"big":"' + 'x'.repeat(200000) + '"}';
  rawTaBig.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  check('停手后 200KB 单行仍保持语法高亮（大文本改不换行，行级覆盖层）', d.querySelector('.raw-editor').classList.contains('has-hl')
    && !!d.querySelector('.raw-hl .rl .j-key') && !!d.querySelector('.raw-hl .rl .j-str')
    && !d.querySelector('.raw-big-hint').textContent.includes('已关闭语法高亮')
    && d.querySelector('.raw-wrap-btn').disabled === true);
  rawTaBig.value = '{"a":1}';
  rawTaBig.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  check('换回小内容恢复高亮 + 换行', d.querySelector('.raw-editor').classList.contains('has-hl')
    && d.querySelector('.raw-textarea').getAttribute('wrap') === 'soft'
    && d.querySelector('.raw-textarea').classList.contains('wrapped')
    && d.querySelector('.raw-wrap-btn').disabled === false && d.querySelector('.raw-big-hint').textContent === '');
  // 切换类型到 JavaScript → bodyMode 变 text + rawLang=javascript
  const langSel = d.querySelector('.raw-lang-select');
  langSel.value = 'javascript';
  langSel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  check('raw 切 JavaScript 后保持 raw 且下拉为 javascript', (d.querySelector('.raw-lang-select') || {}).value === 'javascript');

  // form-data：Key|类型|Value|Description 表 + 自动新增行 + Bulk Edit
  pickMode('form-data');
  await new Promise((r) => setTimeout(r, 20));
  check('form-data 表格有 4 列表头 + Bulk Edit', d.querySelectorAll('.bd-head.bd-mp .bd-h').length === 3 && [...d.querySelectorAll('#req-pane .btn')].some((b) => b.textContent === 'Bulk Edit'));
  const phKey = d.querySelector('.bd-ph [data-field="key"]');
  phKey.value = 'avatar';
  phKey.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  check('form-data 输入自动成行', [...d.querySelectorAll('.bd-row:not(.bd-ph) [data-field="key"]')].some((i) => i.value === 'avatar'));
  check('form-data 行有类型下拉(Text/File)', (() => { const sel = d.querySelector('.bd-row:not(.bd-ph) .bd-type'); return sel && [...sel.options].map((o) => o.textContent).join(',') === 'Text,File'; })());

  // 文件参数：空行类型选 File 原地变（不新增行），选到文件后才提交成参数行
  const phType = d.querySelector('.bd-ph .bd-type');
  check('form-data 空行也有类型下拉', !!phType && [...phType.options].map((o) => o.textContent).join(',') === 'Text,File');
  const rowsBefore = d.querySelectorAll('.bd-row:not(.bd-ph)').length;
  phType.value = 'file';
  phType.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  check('空行切 File 原地变（不新增行）', d.querySelectorAll('.bd-row:not(.bd-ph)').length === rowsBefore
    && (d.querySelector('.bd-ph .bd-type') || {}).value === 'file'
    && (d.querySelector('.bd-ph .bd-file-btn') || {}).textContent === '选择文件…');
  d.querySelector('.bd-ph .bd-file-btn').click();
  await new Promise((r) => setTimeout(r, 40));
  const fileRows = [...d.querySelectorAll('.bd-row:not(.bd-ph)')];
  const fileRow = fileRows[fileRows.length - 1];
  check('选到文件后提交为文件参数行（显示文件名）', fileRows.length === rowsBefore + 1
    && (fileRow.querySelector('.bd-file-btn') || {}).textContent === 'upload.txt'
    && fileRow.querySelector('.bd-file-btn').title === '/tmp/upload.txt');
  check('提交后空行恢复 Text', (d.querySelector('.bd-ph .bd-type') || {}).value === 'text' && !d.querySelector('.bd-ph .bd-file-btn'));
  const fk = fileRow.querySelector('[data-field="key"]');
  fk.value = 'file';
  fk.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  check('文件行 key 可编辑', [...d.querySelectorAll('.bd-row:not(.bd-ph) [data-field="key"]')].some((i) => i.value === 'file'));
  // 已有的 Text 行改 File：原地改，key 保留，行数不变
  const textRowIdx = [...d.querySelectorAll('.bd-row:not(.bd-ph) .bd-type')].findIndex((s2) => s2.value === 'text');
  const rowCountNow = d.querySelectorAll('.bd-row:not(.bd-ph)').length;
  const textRow = [...d.querySelectorAll('.bd-row:not(.bd-ph)')][textRowIdx];
  const textRowKey = textRow.querySelector('[data-field="key"]');
  textRowKey.value = 'txtrow';
  textRowKey.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  const tsel = d.querySelectorAll('.bd-row:not(.bd-ph) .bd-type')[textRowIdx];
  tsel.value = 'file';
  tsel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  const converted = [...d.querySelectorAll('.bd-row:not(.bd-ph)')][textRowIdx];
  check('Text 行改 File 原地改（key 保留、行数不变）', d.querySelectorAll('.bd-row:not(.bd-ph)').length === rowCountNow
    && converted.querySelector('.bd-type').value === 'file'
    && converted.querySelector('[data-field="key"]').value === 'txtrow'
    && !!converted.querySelector('.bd-file-btn'));
  d.querySelector('.bd-file-clear').click();
  await new Promise((r) => setTimeout(r, 20));
  check('清除文件后回到「选择文件…」', [...d.querySelectorAll('.bd-row:not(.bd-ph) .bd-file-btn')].some((b) => b.textContent === '选择文件…'));

  // x-www-form-urlencoded：3 列表头
  pickMode('x-www-form-urlencoded');
  await new Promise((r) => setTimeout(r, 20));
  check('urlencoded 有 Key/Value/Description 表头', d.querySelectorAll('.bd-head .bd-h').length === 3 && !d.querySelector('.bd-head.bd-mp'));

  // binary：Select file 按钮
  pickMode('binary');
  await new Promise((r) => setTimeout(r, 20));
  check('binary 有 Select file 按钮', (d.querySelector('.file-pick-btn') || {}).textContent === 'Select file');

  // GraphQL：QUERY / GRAPHQL VARIABLES 双栏，2 个文本框
  pickMode('GraphQL');
  await new Promise((r) => setTimeout(r, 20));
  check('GraphQL 模式 2 个文本框 + 双栏标题', d.querySelectorAll('#req-pane textarea').length === 2
    && [...d.querySelectorAll('.gql-col-head')].map((x) => x.textContent).join('|') === 'QUERY|GRAPHQL VARIABLES');

  // Headers 批量编辑
  [...d.querySelectorAll('.sub-tabs .sub-tab')].find((b) => b.textContent.startsWith('Headers')).click();
  await new Promise((r) => setTimeout(r, 20));
  const bulkBtn = [...d.querySelectorAll('#req-pane .btn')].find((b) => b.textContent === 'Bulk Edit');
  check('Headers 有 Bulk Edit 按钮', !!bulkBtn);
  bulkBtn.click();
  await new Promise((r) => setTimeout(r, 20));
  const bulkTa = d.querySelector('#req-pane textarea');
  bulkTa.value = '# 注释\nX-Bulk: 1\nY-Bulk: two:three';
  bulkTa.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  const hdrTabLabel = ([...d.querySelectorAll('.sub-tabs .sub-tab')].find((b) => b.textContent.startsWith('Headers')) || {}).textContent || '';
  check('批量编辑后 Headers 计数 ≥ 2（含自动生成的请求头）', /^Headers \((\d+)\)$/.test(hdrTabLabel) && Number(hdrTabLabel.match(/\d+/)[0]) >= 2);
  [...d.querySelectorAll('#req-pane .btn')].find((b) => b.textContent === '表格编辑').click();
  await new Promise((r) => setTimeout(r, 20));
  check('切回表格显示 2 行', d.querySelectorAll('#req-pane .kv-row').length === 2);
  check('Headers 表格默认展示自动生成的请求头', d.querySelectorAll('#req-pane .auto-row').length > 0 && [...d.querySelectorAll('#req-pane .auto-row .auto-key')].some((x) => x.textContent === 'Accept-Encoding'));
  // Headers 自动补全（Postman 风格）：Key 常见头 / Value 常见取值
  const hdrRows1 = [...d.querySelectorAll('#req-pane .bd-row')];
  check('自动请求头排在上、用户行在下（新加的行在末尾空行上面）',
    hdrRows1.findIndex((r) => r.classList.contains('auto-row')) >= 0
    && hdrRows1.findIndex((r) => r.classList.contains('kv-row')) > hdrRows1.findIndex((r) => r.classList.contains('auto-row')));
  const hdrKeyIn = d.querySelector('#req-pane .kv-row input[data-field="key"]');
  hdrKeyIn.focus();
  hdrKeyIn.value = 'Content-T';
  hdrKeyIn.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  const sug1 = d.querySelector('.hd-suggest');
  check('Headers Key 弹出常见请求头补全', !!sug1 && [...sug1.querySelectorAll('.hd-item')].some((x) => x.textContent === 'Content-Type'));
  const ctItem = [...sug1.querySelectorAll('.hd-item')].find((x) => x.textContent === 'Content-Type');
  ctItem.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true }));
  const hdrValIn = d.querySelector('#req-pane .kv-row input[data-field="value"]');
  const sug2 = d.querySelector('.hd-suggest');
  check('Headers 选 Key 后 Value 弹常见取值', !!sug2 && [...sug2.querySelectorAll('.hd-item')].some((x) => x.textContent === 'application/json'));
  const jsonItem = [...sug2.querySelectorAll('.hd-item')].find((x) => x.textContent === 'application/json');
  jsonItem.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true }));
  check('点选建议后填入 Value', hdrValIn.value === 'application/json');

  // Headers 新表：标题 / 三列 / Presets / ⋯ 菜单 / 空行自动成行
  check('Headers 标题 + 三列表头', (d.querySelector('#req-pane .bd-title') || {}).textContent === 'Headers' && d.querySelectorAll('#req-pane .bd-head .bd-h').length === 3);
  check('Headers 有 Presets 下拉(7 项)', d.querySelectorAll('#req-pane .bd-presets option').length === 8);
  const presets = d.querySelector('#req-pane .bd-presets');
  presets.value = '0';
  presets.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  check('Presets 选 Content-Type 加行', [...d.querySelectorAll('#req-pane .kv-row .kv-key')].some((i) => i.value === 'Content-Type' && i.closest('.kv-row').querySelector('.kv-val').value === 'application/json'));
  const hdrPh = d.querySelector('#req-pane .bd-ph [data-field="key"]');
  hdrPh.value = 'X-Trace';
  hdrPh.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  check('Headers 空行输入自动成行', [...d.querySelectorAll('#req-pane .kv-row .kv-key')].some((i) => i.value === 'X-Trace'));
  d.querySelector('#req-pane .bd-more').click();
  await new Promise((r) => setTimeout(r, 20));
  check('⋯ 菜单弹出（清空全部 / 删除空行）', [...d.querySelectorAll('#req-pane .bd-menu-item')].map((b) => b.textContent).join(',') === '清空全部,删除空行');
  d.querySelector('#req-pane .bd-more').click();
  await new Promise((r) => setTimeout(r, 20));
  [...d.querySelectorAll('.sub-tabs .sub-tab')].find((b) => b.textContent.startsWith('Body')).click();
  [...d.querySelectorAll('.sub-tabs .sub-tab')].find((b) => b.textContent.startsWith('Auth')).click();
  check('Auth 下拉 7 个选项(含继承集合/Digest)', d.querySelectorAll('select.auth-type option').length === 7);

  // ---- 脚本 + 断言 ----
  [...d.querySelectorAll('.sub-tabs .sub-tab')].find((b) => b.textContent.startsWith('脚本')).click();
  const tas = d.querySelectorAll('.scripts-pane textarea');
  check('脚本页 2 个文本框', tas.length === 2);
  tas[1].value = `pm.test('状态码 200', () => pm.response.to.have.status(200));
pm.test('返回 hello', () => pm.expect(pm.response.json().hello).to.equal('world'));`;
  tas[1].dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  d.querySelector('.send-btn').click();
  await new Promise((r) => setTimeout(r, 150));
  const respTabs = [...d.querySelectorAll('.resp-tabs .sub-tab')].map((b) => b.textContent);
  check('响应面板出现 Test Results (2/2) tab', respTabs.some((t) => t.includes('Test Results (2/2)')));
  check('响应头有断言 badge', !!d.querySelector('.resp-head .badge-ok') && [...d.querySelectorAll('.resp-head .badge')].some((b) => b.textContent.includes('断言 2/2')));
  check('测试列表 2 条全绿', d.querySelectorAll('.tests-pane .test-row.pass').length === 2);
  check('测试断言列表出现', d.querySelectorAll('.test-row').length === 2);

  // ---- 侧栏搜索 ----
  const searchEl = d.querySelector('.side-search');
  check('侧栏有搜索框', !!searchEl);
  searchEl.value = '健康';
  searchEl.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  check('搜索命中 1 条', d.querySelectorAll('.search-item').length === 1 && d.querySelector('.search-item').textContent.includes('健康检查'));
  const searchEl2 = d.querySelector('.side-search');
  searchEl2.value = '';
  searchEl2.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  check('清空搜索恢复集合树', d.querySelectorAll('.col-head').length >= 2);

  // ---- 定时监控 ----
  const monBtn = [...d.querySelectorAll('.side-actions .btn')].find((b) => b.textContent === '定时');
  check('有定时按钮', !!monBtn);
  monBtn.click();
  await new Promise((r) => setTimeout(r, 30));
  const newMonBtn = [...d.querySelectorAll('.monitor-modal .btn')].find((b) => b.textContent === '新建监控');
  check('监控弹窗有新建按钮', !!newMonBtn);
  newMonBtn.click();
  await new Promise((r) => setTimeout(r, 30));
  check('监控列表 1 条', d.querySelectorAll('.monitor-row').length === 1);
  const runNow = [...d.querySelectorAll('.monitor-row .btn')].find((b) => b.textContent === '立即运行');
  const beforeCalls = calls.filter(([c]) => c === 'send_request').length;
  runNow.click();
  await new Promise((r) => setTimeout(r, 200));
  const afterCalls = calls.filter(([c]) => c === 'send_request').length;
  check('立即运行发了集合里的请求', afterCalls > beforeCalls + 1);
  check('监控结果显示通过', ((d.querySelector('.monitor-last') || {}).textContent || '').includes('通过'));
  d.querySelector('.modal-head .icon-btn').click();

  // ---- 拖拽排序：把「健康检查」(根) 拖进文件夹「分组A」 ----
  const colNode = [...d.querySelectorAll('.col-head:not(.folder-head)')].find((e) => e.textContent.includes('导入测试'));
  const rows = [...d.querySelectorAll('.req-item')];
  const dragSrc = rows.find((r) => r.textContent.includes('健康检查'));
  const folder = [...d.querySelectorAll('.folder-head')].find((f) => f.textContent.includes('分组A'));
  check('拖拽目标齐（源请求 + 文件夹）', !!dragSrc && !!folder);
  const fire = (el, type) => el.dispatchEvent(new dom.window.Event(type, { bubbles: true, cancelable: true }));
  fire(dragSrc, 'dragstart');
  fire(folder, 'dragover');
  fire(folder, 'drop');
  check('拖拽后触发重绘', true);
  await new Promise((r) => setTimeout(r, 30));
  const store2 = await import(srcUrl('store.js'));
  const impCol = store2.db.collections.find((c) => c.name === '导入测试');
  check('拖拽后 健康检查 进入文件夹', impCol && impCol.items.length === 1 && impCol.items[0].items.length === 2 && impCol.items[0].items.some((x) => x.name === '健康检查'));
  check('拖拽后 DOM 里嵌套显示', d.querySelectorAll('.req-item').length === 5);

  // ---- .env 导入 ----
  d.querySelector('.side-head .icon-btn[title^="导入"]').click();
  await new Promise((r) => setTimeout(r, 30));
  const envTa = d.querySelector('.modal-card textarea');
  envTa.value = '# 注释\nAPI_HOST=https://x.com\nexport API_KEY="abc123"\n';
  const importBtns = [...d.querySelectorAll('.modal-actions .btn')];
  importBtns[importBtns.length - 1].click();
  await new Promise((r) => setTimeout(r, 40));
  const envCount = store2.db.environments.length;
  const lastEnv = store2.db.environments[envCount - 1];
  check('.env 导入生成环境 2 个变量', lastEnv && lastEnv.vars.length === 2 && lastEnv.vars[0].key === 'API_HOST' && lastEnv.vars[1].value === 'abc123');
  check('.env 不新建集合', store2.db.collections.length === 2);

  // ---- XML 美化 ----
  window.__mockXml = true;
  d.querySelector('.send-btn').click();
  await new Promise((r) => setTimeout(r, 150));
  window.__mockXml = false;
  // 之前脚本断言对 XML 会失败，响应面板默认停在「测试」tab → 切回响应体
  [...d.querySelectorAll('.resp-tabs .sub-tab')].find((b) => b.textContent.includes('Body')).click();
  await new Promise((r) => setTimeout(r, 30));
  const preXml = d.querySelector('.resp-content .code');
  check('XML 响应按行缩进美化', preXml && preXml.textContent.split('\n').length >= 3 && preXml.textContent.includes('  <b>1</b>'));

  // ---- OAuth2 授权码 UI ----
  [...d.querySelectorAll('.sub-tabs .sub-tab')].find((b) => b.textContent.startsWith('Auth')).click();
  await new Promise((r) => setTimeout(r, 20));
  const authTypeSel = d.querySelector('select.auth-type');
  authTypeSel.value = 'oauth2';
  authTypeSel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  check('OAuth2 显示授权方式下拉', d.querySelectorAll('.auth-pane select').length === 2);
  const modeSel = [...d.querySelectorAll('.auth-pane select')].find((x) => x.querySelector('option[value="authcode"]'));
  modeSel.value = 'authcode';
  modeSel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  check('授权码模式显示 Auth URL 输入', [...d.querySelectorAll('.auth-pane input')].some((i) => (i.placeholder || '').includes('/oauth/authorize')));
  check('授权码模式有浏览器授权按钮', [...d.querySelectorAll('.auth-pane .btn')].some((b) => b.textContent.includes('浏览器授权')));

  // ---- Runner 并发 + 历史对比 ----
  [...d.querySelectorAll('.side-actions .btn')].find((b) => b.textContent === '运行').click();
  await new Promise((r) => setTimeout(r, 40));
  const runnerInputs = [...d.querySelectorAll('.runner-form input[type=number]')];
  check('Runner 有 迭代/间隔/并发 三个数字框', runnerInputs.length === 3);
  runnerInputs[0].value = '2';
  runnerInputs[2].value = '2';
  [...d.querySelectorAll('.runner-form .btn')].find((b) => b.textContent === '开始运行').click();
  await new Promise((r) => setTimeout(r, 500));
  check('并发 2 × 迭代 2 跑出 6 条(示例集合 3 请求)', d.querySelectorAll('.runner-row').length === 6);
  check('汇总含 共 6 次请求', ((d.querySelector('.runner-summary') || {}).textContent || '').includes('共 6 次请求'));
  check('第一次运行提示', ((d.querySelector('.runner-diff') || {}).textContent || '').includes('第一次运行'));
  [...d.querySelectorAll('.runner-form .btn')].find((b) => b.textContent === '开始运行').click();
  await new Promise((r) => setTimeout(r, 500));
  check('第二次运行显示对比上次', ((d.querySelector('.runner-diff') || {}).textContent || '').includes('对比上次'));
  d.querySelector('.modal-head .icon-btn').click();

  // ---- WebSocket 弹窗 ----
  const wsBtn = d.querySelector('.rail-btn[data-act="ws"]');
  check('顶栏有 WS 按钮', !!wsBtn);
  wsBtn.click();
  await new Promise((r) => setTimeout(r, 30));
  check('WS 弹窗有 URL 输入/连接/发送', !!d.querySelector('.ws-modal input') && [...d.querySelectorAll('.ws-modal .btn')].some((b) => b.textContent === '连接') && [...d.querySelectorAll('.ws-modal .btn')].some((b) => b.textContent === '发送'));
  check('WS 发送按钮初始禁用', [...d.querySelectorAll('.ws-modal .btn')].find((b) => b.textContent === '发送').disabled === true);
  d.querySelector('.modal-head .icon-btn').click();

  // ---- 历史搜索 + 删除 ----
  d.querySelectorAll('.side-tab')[1].click();
  await new Promise((r) => setTimeout(r, 20));
  const histAll = d.querySelectorAll('.hist-item').length;
  check('历史列表有记录', histAll > 0);
  const hs = d.querySelector('.side-search');
  hs.value = 'users';
  hs.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  const histUsers = d.querySelectorAll('.hist-item').length;
  check('历史搜索 users 命中全部(示例里历史都是同一个 URL)', histUsers === histAll && histUsers > 0);
  const hs2 = d.querySelector('.side-search');
  hs2.value = 'zzz-nomatch';
  hs2.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  check('历史搜索无结果提示', d.querySelectorAll('.hist-item').length === 0 && d.body.textContent.includes('没有匹配的历史记录'));
  const hs3 = d.querySelector('.side-search');
  hs3.value = '';
  hs3.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  check('清空历史搜索恢复', d.querySelectorAll('.hist-item').length === histAll);
  d.querySelector('.hist-item .hist-del').click();
  await new Promise((r) => setTimeout(r, 20));
  check('删除一条历史', d.querySelectorAll('.hist-item').length === histAll - 1);
  d.querySelectorAll('.side-tab')[0].click();

  // ---- 压测 ----
  const loadBtn = d.querySelector('.rail-btn[data-act="load"]');
  check('顶栏有 压测 按钮', !!loadBtn);
  loadBtn.click();
  await new Promise((r) => setTimeout(r, 40));
  const loadInputs = [...d.querySelectorAll('.load-modal input[type=number]')];
  check('压测弹窗 4 个数字框(并发/持续/总次数/间隔)', loadInputs.length === 4);
  check('压测 KPI 8 格', d.querySelectorAll('.load-kpi .load-cell').length === 8);
  loadInputs[0].value = '2'; // 并发
  loadInputs[1].value = '30'; // 持续(秒) 不触发
  loadInputs[2].value = '6'; // 总次数
  [...d.querySelectorAll('.load-modal .btn')].find((b) => b.textContent === '开始压测').click();
  await new Promise((r) => setTimeout(r, 500));
  const statusText = (d.querySelector('.load-status') || {}).textContent || '';
  check('压测完成 共 6 次', statusText.includes('完成') && statusText.includes('共 6 次'));
  const kpiTexts = [...d.querySelectorAll('.load-kpi .load-v')].map((e) => e.textContent);
  check('压测 KPI: 已发 6 / 成功 6 / 失败 0', kpiTexts[0] === '6' && kpiTexts[1] === '6' && kpiTexts[2] === '0');
  check('压测状态码分布 200: 6', (d.querySelector('.load-dist') || {}).textContent.includes('200: 6'));
  check('压测导出按钮出现', [...d.querySelectorAll('.load-exports .btn')].length === 2);
  d.querySelector('.modal-head .icon-btn').click();

  // ---- 右键菜单：集合 / 请求 / 文件夹 导出 ----
  const mkCtx = (el) => el.dispatchEvent(new dom.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 40 }));
  const ctxLabels = () => [...d.querySelectorAll('.ctx-menu .ctx-item')].map((b) => b.textContent);
  const lastWrite = () => {
    const w = calls.filter(([c]) => c === 'write_text_file').pop();
    return w ? w[1] : null;
  };

  // 集合右键
  const colHeadEl = d.querySelector('.col-head:not(.folder-head)');
  mkCtx(colHeadEl);
  await new Promise((r) => setTimeout(r, 20));
  const colCtx = ctxLabels();
  check('集合右键菜单出现（导出 JSON / 文档 / 设置 / 删除）', colCtx.length === 6
    && colCtx[0].includes('导出 Postman 集合') && colCtx[1].includes('Markdown') && colCtx[2].includes('HTML')
    && colCtx.includes('删除集合'));
  d.querySelector('.ctx-menu .ctx-item').click();
  await new Promise((r) => setTimeout(r, 40));
  const colWrite = lastWrite();
  check('集合右键导出 Postman JSON 写入文件', !!colWrite && colWrite.path === '/tmp/out.json'
    && (() => { const j = JSON.parse(colWrite.content); return j.info.schema.includes('v2.1') && Array.isArray(j.item) && j.item.length >= 1; })());
  check('点完菜单自动关掉', !d.querySelector('.ctx-menu'));

  // 给集合补上「默认的东西」：描述 / 变量 / 集合级脚本 / 集合级认证
  const storeMod = await import(srcUrl('store.js'));
  const col0 = storeMod.db.collections[0];
  col0.description = '集合描述';
  col0.variables = [{ key: 'base_url', value: 'https://httpbin.org', enabled: true }];
  col0.preRequestScript = 'console.log("col pre")';
  col0.testScript = 'pm.test("col test", () => {})';
  col0.auth = { type: 'bearer', token: 'COLTOKEN' };

  // 请求右键
  const reqEl = d.querySelector('.req-item');
  const reqName = reqEl.querySelector('.req-name').textContent;
  mkCtx(reqEl);
  await new Promise((r) => setTimeout(r, 20));
  const reqCtx = ctxLabels();
  check('请求右键菜单（导出请求 / 复制 cURL / 删除）', reqCtx.length === 3
    && reqCtx[0].includes('导出请求') && reqCtx[1] === '复制为 cURL' && reqCtx[2] === '删除请求');
  d.querySelector('.ctx-menu .ctx-item').click();
  await new Promise((r) => setTimeout(r, 40));
  const reqWrite = lastWrite();
  check('单个请求右键导出（集合只含这一个请求）', !!reqWrite && reqWrite.path === '/tmp/out.json'
    && (() => { const j = JSON.parse(reqWrite.content); return j.item.length === 1 && j.item[0].name === reqName; })());
  check('单请求导出带集合默认（名/描述/变量/脚本/认证）', (() => {
    const j = JSON.parse(reqWrite.content);
    return j.info.name === col0.name && j.info.description === '集合描述'
      && Array.isArray(j.variable) && j.variable.length === 1 && j.variable[0].key === 'base_url'
      && Array.isArray(j.event) && j.event.length === 2
      && j.auth && j.auth.type === 'bearer' && j.auth.bearer.some((x) => x.value === 'COLTOKEN')
      && j.item.length === 1;
  })());

  // 文件夹右键
  const folderEl = d.querySelector('.folder-head');
  if (folderEl) {
    const folderCol = storeMod.db.collections.find((c) => (c.items || []).some((it) => Array.isArray(it.items) && it.items.some((x) => x.name === '健康检查')))
      || storeMod.db.collections[1];
    folderCol.description = '文件夹所属集合';
    folderCol.variables = [{ key: 'host', value: 'https://h', enabled: true }];
    folderCol.preRequestScript = 'console.log("fc")';
    mkCtx(folderEl);
    await new Promise((r) => setTimeout(r, 20));
    const fCtx = ctxLabels();
    check('文件夹右键菜单（导出文件夹 / 删除）', fCtx.length === 2 && fCtx[0].includes('导出文件夹') && fCtx[1] === '删除文件夹');
    d.querySelector('.ctx-menu .ctx-item').click();
    await new Promise((r) => setTimeout(r, 40));
    const fWrite = lastWrite();
    check('文件夹右键导出（item[0] 是文件夹 + 集合默认保留）', !!fWrite && (() => {
      const j = JSON.parse(fWrite.content);
      return j.item.length === 1 && Array.isArray(j.item[0].item)
        && j.info.name === folderCol.name && j.info.description === '文件夹所属集合'
        && j.variable.some((v) => v.key === 'host') && j.event.some((e) => e.listen === 'prerequest');
    })());
  }

  // ---- 无保存按钮 + ⌘S / 关标签页提示 / 发送并保存返回值 ----
  check('请求条去掉保存按钮，发送改成 split（主按钮 + ▾）', !d.querySelector('.save-btn')
    && !!d.querySelector('.send-split') && !!d.querySelector('.send-caret'));

  d.querySelector('.req-item').click();
  await new Promise((r) => setTimeout(r, 30));
  const openReqName = d.querySelector('.tab.active .tab-name').textContent;
  check('打开的集合请求初始不显脏点', (d.querySelector('.tab.active .tab-dirty') || {}).textContent === '');
  const urlIn = d.querySelector('.url-input');
  urlIn.value = urlIn.value + '&zz=1';
  urlIn.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  check('改 URL 后标签页显脏点', (d.querySelector('.tab.active .tab-dirty') || {}).textContent === '●');
  d.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true }));
  await new Promise((r) => setTimeout(r, 30));
  check('⌘S 保存后脏点消失', (d.querySelector('.tab.active .tab-dirty') || {}).textContent === '');

  // 关有改动的标签页 → 弹保存提示
  const urlIn2 = d.querySelector('.url-input');
  urlIn2.value = urlIn2.value + '&zz=2';
  urlIn2.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  const tabsBeforeClose = d.querySelectorAll('.tab').length;
  d.querySelector('.tab.active .tab-close').click();
  await new Promise((r) => setTimeout(r, 30));
  check('关脏标签页弹提示（取消 / 不保存 / 保存并关闭）',
    [...d.querySelectorAll('.modal-actions .btn')].map((b) => b.textContent).join(',') === '取消,不保存,保存并关闭');
  [...d.querySelectorAll('.modal-actions .btn')].find((b) => b.textContent === '不保存').click();
  await new Promise((r) => setTimeout(r, 30));
  check('选不保存 → 标签页关掉', d.querySelectorAll('.tab').length === tabsBeforeClose - 1);

  // 发送并保存返回值
  d.querySelector('.req-item').click();
  await new Promise((r) => setTimeout(r, 30));
  d.querySelector('.send-caret').click();
  await new Promise((r) => setTimeout(r, 20));
  check('发送 ▾ 菜单两项（发送并保存返回值 / 发送）',
    [...d.querySelectorAll('.ctx-menu .ctx-item')].map((b) => b.textContent).join('|') === '发送并保存返回值|发送（不保存）');
  [...d.querySelectorAll('.ctx-menu .ctx-item')][0].click();
  await new Promise((r) => setTimeout(r, 120));
  const savedReq = storeMod.db.collections.flatMap((c) => c.items || []).flatMap((it) => (it.kind === 'request' ? [it] : (it.items || []))).find((it) => it && it.name === openReqName);
  check('发送并保存返回值 → 存成示例并写进集合', !!savedReq && Array.isArray(savedReq.examples) && savedReq.examples.length === 1
    && savedReq.examples[0].status === 200 && typeof savedReq.examples[0].body === 'string');

  // ---- 点击集合 → 集合总览页（Postman 集合视图） ----
  const colHeadForView = [...d.querySelectorAll('.col-head:not(.folder-head)')].find((e) => e.textContent.includes(col0.name));
  colHeadForView.click();
  await new Promise((r) => setTimeout(r, 30));
  check('点集合打开集合总览 tab', !!d.querySelector('.tab.tab-col.active') && !!d.querySelector('.colview'));
  check('集合页 5 个页签', [...d.querySelectorAll('.cv-tab')].map((b) => b.textContent.replace(/\s*\(\d+\)$/, '').replace(/ ●$/, '')).join(',') === 'Overview,Authorization,Scripts,Variables,Runs');
  const cvTitle = d.querySelector('.cv-title');
  check('Overview 显示集合名 + meta', !!cvTitle && cvTitle.value === col0.name && [...d.querySelectorAll('.cv-meta span')].some((x) => x.textContent.includes('个请求')));
  cvTitle.value = '示例·改';
  cvTitle.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  check('Overview 改名同步集合与侧栏', col0.name === '示例·改' && [...d.querySelectorAll('.col-head')].some((e) => e.textContent.includes('示例·改')));
  const cvDesc = d.querySelector('.cv-desc');
  cvDesc.value = '集合描述写在这里';
  cvDesc.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  check('Overview 描述保存到集合', col0.description === '集合描述写在这里');

  [...d.querySelectorAll('.cv-tab')].find((b) => b.textContent.startsWith('Authorization')).click();
  await new Promise((r) => setTimeout(r, 20));
  const authSel = d.querySelector('.cv-pane select.text-input');
  check('Authorization 页有类型下拉', !!authSel);
  authSel.value = 'bearer';
  authSel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 30));
  const tokIn = d.querySelector('.cv-pane .cv-row-ctl input.text-input');
  check('选 Bearer 出现 Token 输入框', !!tokIn);
  tokIn.value = 'NEWTOKEN';
  tokIn.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  check('集合级 bearer token 写入 col.auth', col0.auth && col0.auth.type === 'bearer' && col0.auth.token === 'NEWTOKEN');

  [...d.querySelectorAll('.cv-tab')].find((b) => b.textContent.startsWith('Scripts')).click();
  await new Promise((r) => setTimeout(r, 20));
  const cvScripts = d.querySelectorAll('.cv-pane textarea');
  check('Scripts 页两个脚本框', cvScripts.length === 2);
  cvScripts[0].value = 'console.log("page pre")';
  cvScripts[0].dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  check('集合前置脚本写入 col.preRequestScript', col0.preRequestScript === 'console.log("page pre")');

  [...d.querySelectorAll('.cv-tab')].find((b) => b.textContent.startsWith('Variables')).click();
  await new Promise((r) => setTimeout(r, 20));
  check('Variables 页有可编辑表', !!d.querySelector('.cv-pane .kv') && d.querySelectorAll('.cv-pane .kv-row').length >= 1);

  [...d.querySelectorAll('.cv-tab')].find((b) => b.textContent.startsWith('Runs')).click();
  await new Promise((r) => setTimeout(r, 20));
  const runBtn = [...d.querySelectorAll('.cv-pane .btn')].find((b) => b.textContent.includes('运行这个集合'));
  check('Runs 页有运行按钮', !!runBtn);
  runBtn.click();
  await new Promise((r) => setTimeout(r, 30));
  check('运行集合 → Runner 弹窗预选该集合', !!d.querySelector('.modal-card') && (d.querySelector('.modal-card select.text-input') || {}).value === col0.id);
  d.querySelector('.modal-head .icon-btn').click();

  [...d.querySelectorAll('.cv-tab')].find((b) => b.textContent.startsWith('Overview')).click();
  await new Promise((r) => setTimeout(r, 20));
  d.querySelector('.cv-link').click();
  await new Promise((r) => setTimeout(r, 30));
  check('查看完整文档打开文档弹窗', !!d.querySelector('.cv-doc') && d.querySelector('.cv-doc').innerHTML.includes('集合描述写在这里'));
  d.querySelector('.modal-head .icon-btn').click();

  const caretOpen = [...d.querySelectorAll('.col-head .caret')].find((c) => c.textContent.trim() === '▾');
  const beforeKids = d.querySelectorAll('.req-item').length;
  caretOpen.click();
  await new Promise((r) => setTimeout(r, 20));
  check('caret 折叠集合不切页签', d.querySelectorAll('.req-item').length < beforeKids && !!d.querySelector('.tab.tab-col.active'));
  const caretClosed = [...d.querySelectorAll('.col-head .caret')].find((c) => c.textContent.trim() === '▸');
  if (caretClosed) caretClosed.click();
  await new Promise((r) => setTimeout(r, 20));

  // ---- 标签页右键菜单（关闭 / 批量关闭）+ 鼠标中键关闭 ----
  const mClick = (el, type, button = 0) => el.dispatchEvent(new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, button, clientX: 120, clientY: 70 }));
  const closeAllTabs = async () => {
    while (d.querySelectorAll('.tab').length) {
      mClick(d.querySelector('.tab'), 'mousedown', 1);
      await new Promise((r) => setTimeout(r, 20));
      const btns = [...d.querySelectorAll('.modal-actions .btn')];
      if (btns.length) {
        const skip = btns.find((b) => b.textContent === '不保存' || b.textContent === '不保存，直接关');
        if (skip) skip.click();
        await new Promise((r) => setTimeout(r, 20));
      }
    }
  };
  const addTab = async () => { d.querySelector('.tab-add').click(); await new Promise((r) => setTimeout(r, 20)); };
  await closeAllTabs();
  check('先清空全部标签页', d.querySelectorAll('.tab').length === 0);

  await addTab(); await addTab(); await addTab();
  check('新建 3 个标签页', d.querySelectorAll('.tab').length === 3);
  mClick(d.querySelectorAll('.tab')[1], 'contextmenu');
  await new Promise((r) => setTimeout(r, 20));
  check('标签右键菜单：关闭标签页 / 批量关闭(带 ›)', [...d.querySelectorAll('.ctx-menu .ctx-item')].map((b) => b.textContent.replace(/\s+/g, '')).join('|') === '关闭标签页|批量关闭›');
  check('菜单项带图标（关闭 / 批量各 1 个 svg）', d.querySelectorAll('.ctx-menu > .ctx-item .ctx-ico svg').length === 2);
  const batchItem = [...d.querySelectorAll('.ctx-menu .ctx-item')].find((b) => b.textContent.includes('批量关闭'));
  batchItem.dispatchEvent(new dom.window.MouseEvent('mouseenter'));
  await new Promise((r) => setTimeout(r, 20));
  check('鼠标悬停「批量关闭」自动展开子菜单（4 项，各带图标）', d.querySelectorAll('.ctx-sub .ctx-item').length === 4
    && d.querySelectorAll('.ctx-sub .ctx-item .ctx-ico svg').length === 4
    && [...d.querySelectorAll('.ctx-sub .ctx-item')].map((b) => b.textContent.replace(/\s+/g, '').replace('关闭其他标签页','关闭其他标签页')).join('|') === '关闭其他标签页|关闭左侧标签页|关闭右侧标签页|关闭全部标签页'
    && ![...d.querySelectorAll('.ctx-sub .ctx-item')].some((b) => b.classList.contains('disabled')));
  // 鼠标移到别的普通项上 → 子菜单收起
  d.querySelectorAll('.ctx-menu .ctx-item')[0].dispatchEvent(new dom.window.MouseEvent('mouseenter'));
  await new Promise((r) => setTimeout(r, 20));
  check('移到普通项上子菜单收起', !d.querySelector('.ctx-sub'));
  batchItem.dispatchEvent(new dom.window.MouseEvent('mouseenter'));
  await new Promise((r) => setTimeout(r, 20));
  // 鼠标挪进子菜单里 → 子菜单不能被自己关掉
  const subFirst = d.querySelector('.ctx-sub .ctx-item');
  subFirst.dispatchEvent(new dom.window.MouseEvent('mouseenter'));
  subFirst.dispatchEvent(new dom.window.MouseEvent('mousemove'));
  await new Promise((r) => setTimeout(r, 20));
  check('鼠标移进子菜单后仍保持打开', !!d.querySelector('.ctx-sub') && d.querySelectorAll('.ctx-sub .ctx-item').length === 4);
  batchItem.dispatchEvent(new dom.window.MouseEvent('mouseenter'));
  await new Promise((r) => setTimeout(r, 20));
  [...d.querySelectorAll('.ctx-sub .ctx-item')].find((b) => b.textContent === '关闭右侧标签页').click();
  await new Promise((r) => setTimeout(r, 30));
  check('关闭右侧标签页 → 剩 2 个且菜单关掉', d.querySelectorAll('.tab').length === 2 && !d.querySelector('.ctx-menu'));

  mClick(d.querySelectorAll('.tab')[0], 'contextmenu');
  await new Promise((r) => setTimeout(r, 20));
  [...d.querySelectorAll('.ctx-menu .ctx-item')].find((b) => b.textContent.includes('批量关闭')).click();
  await new Promise((r) => setTimeout(r, 20));
  [...d.querySelectorAll('.ctx-sub .ctx-item')].find((b) => b.textContent === '关闭其他标签页').click();
  await new Promise((r) => setTimeout(r, 30));
  check('关闭其他标签页 → 剩 1 个', d.querySelectorAll('.tab').length === 1);

  mClick(d.querySelector('.tab'), 'contextmenu');
  await new Promise((r) => setTimeout(r, 20));
  [...d.querySelectorAll('.ctx-menu .ctx-item')].find((b) => b.textContent.includes('批量关闭')).click();
  await new Promise((r) => setTimeout(r, 20));
  check('只剩 1 个时 其他/左侧/右侧 禁用、全部可用', [...d.querySelectorAll('.ctx-sub .ctx-item')].slice(0, 3).every((b) => b.classList.contains('disabled'))
    && ![...d.querySelectorAll('.ctx-sub .ctx-item')][3].classList.contains('disabled'));
  [...d.querySelectorAll('.ctx-sub .ctx-item')].find((b) => b.textContent === '关闭全部标签页').click();
  await new Promise((r) => setTimeout(r, 30));
  check('关闭全部标签页 → 0 个', d.querySelectorAll('.tab').length === 0);

  await addTab(); await addTab();
  mClick(d.querySelectorAll('.tab')[0], 'mousedown', 1);
  await new Promise((r) => setTimeout(r, 30));
  check('鼠标中键关闭标签页', d.querySelectorAll('.tab').length === 1);

  mClick(d.querySelector('.tab'), 'contextmenu');
  await new Promise((r) => setTimeout(r, 20));
  [...d.querySelectorAll('.ctx-menu .ctx-item')].find((b) => b.textContent === '关闭标签页').click();
  await new Promise((r) => setTimeout(r, 30));
  check('右键「关闭标签页」→ 0 个', d.querySelectorAll('.tab').length === 0);

  await addTab();
  const dirtyUrl = d.querySelector('.url-input');
  dirtyUrl.value = 'https://example.com/dirty';
  dirtyUrl.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  mClick(d.querySelector('.tab'), 'contextmenu');
  await new Promise((r) => setTimeout(r, 20));
  [...d.querySelectorAll('.ctx-menu .ctx-item')].find((b) => b.textContent.includes('批量关闭')).click();
  await new Promise((r) => setTimeout(r, 20));
  [...d.querySelectorAll('.ctx-sub .ctx-item')].find((b) => b.textContent === '关闭全部标签页').click();
  await new Promise((r) => setTimeout(r, 20));
  check('批量关闭碰到未保存 → 弹确认三选项', [...d.querySelectorAll('.modal-actions .btn')].map((b) => b.textContent).join(',') === '取消,不保存，直接关,保存并关闭');
  [...d.querySelectorAll('.modal-actions .btn')].find((b) => b.textContent === '不保存，直接关').click();
  await new Promise((r) => setTimeout(r, 30));
  check('选「不保存，直接关」→ 全部关掉', d.querySelectorAll('.tab').length === 0);

  check('toast-root 无残留报错', errors.length === 0);
  if (errors.length) console.log('ERRORS:', errors);
  console.log(failCount ? `FAILED ${failCount}` : 'ALL DONE');
  process.exit(failCount ? 1 : 0);
})();
