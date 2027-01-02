// 脉搏 · Pulse — 界面与交互（无框架，原生 ES module）

import { h, escapeHtml, toast, formatBytes, base64ToBytes, hexDump } from './dom.js';
import * as api from './api.js';
import {
  db,
  loadDb,
  scheduleSave,
  uid,
  newRequest,
  activeVars,
  interpolate,
  urlParams,
  applyParams,
  clampHistory,
  storeCookiesFromResponse,
  cookieHeaderFor,
  findRequest,
  locateItem,
  removeItemById,
  collectRequestIds,
  countRequests,
} from './store.js';
import { fromPostman, toPostman, fromPostmanEnvironment } from './postman.js';
import { fromOpenApi, fromHar, parseCurl } from './importers.js';
import { runOne, buildRequest } from './run.js';
import { parseJsonc } from './jsonc.js';
import { GENERATORS, toCurl } from './codegen.js';
import { flattenRequests, parseDataFile, buildJUnit, buildHtmlReport } from './runner.js';
import { toMarkdown, toHtmlDoc, markdownToHtml } from './docs.js';
import { summarizeLoad, buildLoadHtmlReport } from './loadtest.js';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const APP_VERSION = '0.0.1';
const els = {};
const state = {
  tabs: [],
  activeTabId: null,
  sidebarTab: 'collections',
  expanded: new Set(),
  sideQuery: '',
  histQuery: '',
  theme: 'auto',
  ctxMenu: null,
  ctxSubMenu: null,
  ctxSubOwner: null,
};

// ---------------------------------------------------------------- 图标 & 主题

const ICONS = {
  pulse: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M2 13h4l2.2-6 3.4 11 2.8-8 1.8 3H22" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  collections: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2.2 2.2h7.3A2.5 2.5 0 0 1 21 9.7v7.8A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z"/><path d="M3 10.5h18"/></svg>',
  collectionSmall: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="14" height="13" rx="2.5"/><path d="M7 4h11a2.5 2.5 0 0 1 2.5 2.5V17"/></svg>',
  folderSmall: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2.2 2.2h7.3A2.5 2.5 0 0 1 21 9.7v7.8A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z"/></svg>',
  history: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  braces: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4c-2 0-2 2-2 4s0 3-2 4c2 1 2 2 2 4s0 4 2 4M15 4c2 0 2 2 2 4s0 3 2 4c-2 1-2 2-2 4s0 4-2 4"/></svg>',
  server: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="6" rx="2"/><rect x="3.5" y="13.5" width="17" height="6" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>',
  gauge: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4-5"/></svg>',
  wave: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h3l2-5 4 10 2-5h3"/></svg>',
  gear: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14.2 3h-4l-.4 2.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-1c.6.5 1.3.9 2 1.2l.4 2.7h4l.4-2.7c.7-.3 1.4-.7 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z"/></svg>',
  sun: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2M12 19.5v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2.5 12h2M19.5 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4"/></svg>',
  moon: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/></svg>',
};

function icon(name) {
  return h('span', { class: 'ico', html: ICONS[name] || '' });
}

function readThemePref() {
  try { return localStorage.getItem('pulse-theme') || 'auto'; } catch { return 'auto'; }
}

function applyTheme() {
  const pref = state.theme && state.theme !== 'auto' ? state.theme : readThemePref();
  const dark = pref === 'dark' || (pref === 'auto' && typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  if (els.themeBtn) {
    els.themeBtn.innerHTML = '';
    els.themeBtn.append(icon(dark ? 'sun' : 'moon'));
  }
}

function toggleTheme() {
  const cur = document.documentElement.dataset.theme === 'dark';
  const next = cur ? 'light' : 'dark';
  state.theme = next;
  try { localStorage.setItem('pulse-theme', next); } catch { /* ignore */ }
  applyTheme();
  toast('已切换到' + (next === 'dark' ? '深色' : '浅色') + '主题');
}

// ---------------------------------------------------------------- 工具

function btoaUtf8(s) {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fmtTime(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function recipeOf(draft) {
  return {
    kind: 'request',
    id: draft.id,
    name: draft.name,
    description: draft.description || '',
    method: draft.method,
    url: draft.url,
    params: draft.params,
    headers: draft.headers,
    bodyMode: draft.bodyMode,
    rawLang: draft.rawLang || '',
    bodyText: draft.bodyText,
    bodyForm: draft.bodyForm,
    bodyMultipart: draft.bodyMultipart || [],
    bodyFile: draft.bodyFile || '',
    graphqlQuery: draft.graphqlQuery || '',
    graphqlVariables: draft.graphqlVariables || '',
    auth: draft.auth,
    preRequestScript: draft.preRequestScript || '',
    testScript: draft.testScript || '',
    examples: draft.examples || [],
  };
}

function historyRecipeOf(d) {
  const rec = cloneDraft(recipeOf(d));
  const cap = 64000;
  if (typeof rec.bodyText === 'string' && rec.bodyText.length > cap) {
    rec.bodyText = rec.bodyText.slice(0, cap) + `\n…（已截断保存，原长 ${rec.bodyText.length} 字符）`;
  }
  return rec;
}

function cloneDraft(d) {
  const src = d || {};
  const copyRows = (rows) => (Array.isArray(rows) ? rows.map((r) => ({ ...r })) : []);
  const out = { ...src };
  out.params = copyRows(src.params);
  out.headers = copyRows(src.headers);
  out.bodyForm = copyRows(src.bodyForm);
  out.bodyMultipart = copyRows(src.bodyMultipart);
  out.examples = Array.isArray(src.examples) ? src.examples.map((ex) => ({ ...ex, headers: Array.isArray(ex.headers) ? ex.headers.map((p) => [p[0], p[1]]) : [] })) : [];
  out.auth = src.auth ? JSON.parse(JSON.stringify(src.auth)) : { type: 'none', token: '', username: '', password: '' };
  return out;
}

// ---------------------------------------------------------------- 外壳

function buildShell() {
  els.envSelect = h('select', { class: 'env-select', title: '当前环境' });
  els.envSelect.addEventListener('change', () => {
    db.activeEnvId = els.envSelect.value || null;
    scheduleSave();
    renderStatusbar();
    toast(db.activeEnvId ? '已切换到环境: ' + (db.environments.find((e) => e.id === db.activeEnvId)?.name || '') : '已关闭环境变量');
  });

  const railBtn = (act, title, ic, onclick) =>
    h('button', { class: 'rail-btn', 'data-act': act, title, onclick }, icon(ic), h('span', { class: 'tip' }, title));

  els.rail = h('aside', { class: 'rail' },
    h('div', { class: 'brand', title: '脉搏 · Pulse' }, icon('pulse')),
    h('button', { class: 'rail-btn side-tab' + (state.sidebarTab === 'collections' ? ' active' : ''), 'data-view': 'collections', title: '集合', onclick: () => setSidebarTab('collections') }, icon('collections'), h('span', { class: 'tip' }, '集合 Collections')),
    h('button', { class: 'rail-btn side-tab' + (state.sidebarTab === 'history' ? ' active' : ''), 'data-view': 'history', title: '历史', onclick: () => setSidebarTab('history') }, icon('history'), h('span', { class: 'tip' }, '历史 History')),
    railBtn('env', '变量 / 环境', 'braces', openEnvModal),
    h('div', { class: 'rail-spacer' }),
    railBtn('mock', 'Mock Server', 'server', openMockModal),
    railBtn('load', '压测 Load Test', 'gauge', openLoadModal),
    railBtn('ws', 'WebSocket', 'wave', openWsModal),
    railBtn('settings', '设置 Settings', 'gear', openSettingsModal),
  );

  els.themeBtn = h('button', { class: 'top-btn theme-btn', title: '切换深色 / 浅色主题', onclick: toggleTheme });

  els.crumbs = h('div', { class: 'crumbs' });
  els.topbar = h('header', { class: 'topbar' },
    els.crumbs,
    h('div', { class: 'topbar-spacer' }),
    h('div', { class: 'env-pill' }, h('span', { class: 'dot' }), els.envSelect),
    els.themeBtn,
  );

  els.sidebar = h('aside', { class: 'sidebar' });
  els.tabsBar = h('div', { class: 'tabs-bar' });
  els.workspace = h('section', { class: 'workspace' });
  els.statusbar = h('footer', { class: 'statusbar' });

  const app = document.getElementById('app');
  app.innerHTML = '';
  app.append(
    els.rail,
    els.sidebar,
    h('div', { class: 'main-col' }, els.topbar, els.tabsBar, els.workspace, els.statusbar),
  );
  applyTheme();
}

function setSidebarTab(tab) {
  state.sidebarTab = tab;
  renderSidebar();
}

function syncRail() {
  if (!els.rail) return;
  for (const btn of els.rail.querySelectorAll('.rail-btn[data-view]')) {
    btn.classList.toggle('active', btn.dataset.view === state.sidebarTab);
  }
}

function renderCrumbs() {
  if (!els.crumbs) return;
  els.crumbs.innerHTML = '';
  const tab = activeTab();
  if (!tab) {
    els.crumbs.append(h('span', {}, '未打开请求'));
    return;
  }
  const col = tab.collectionId ? db.collections.find((c) => c.id === tab.collectionId) : null;
  const parts = [];
  if (col) {
    parts.push(h('span', {}, col.name), h('span', { class: 'sep' }, '/'));
  }
  parts.push(h('b', {}, tab.draft.name && tab.draft.name !== '未命名请求' ? tab.draft.name : (tab.draft.url || '新请求')));
  els.crumbs.append(...parts);
}

function renderStatusbar() {
  if (!els.statusbar) return;
  const env = db.environments.find((e) => e.id === db.activeEnvId);
  const tab = activeTab();
  const totalReq = db.collections.reduce((a, c) => a + countRequests(c.items), 0);
  els.statusbar.innerHTML = '';
  const items = [
    h('span', { class: 'sb-item' }, h('span', { class: 'pulse-dot' }), 'Pulse 在线'),
    h('span', { class: 'sb-item' }, '环境：' + (env ? env.name : '无')),
    h('span', { class: 'sb-item' }, `${db.collections.length} 个集合 · ${totalReq} 个请求`),
    h('span', { class: 'sb-spacer' }),
  ];
  if (tab && tab.response && !tab.sending) {
    items.push(h('span', { class: 'sb-item' }, `上次响应 ${tab.response.ok ? tab.response.status : '失败'} · ${tab.response.durationMs || 0} ms`));
  }
  items.push(h('span', { class: 'sb-item' }, 'v' + APP_VERSION));
  els.statusbar.append(...items);
}

function renderAll() {
  renderEnvSelect();
  renderSidebar();
  renderTabs();
  renderWorkspace();
  renderCrumbs();
  renderStatusbar();
}

function renderEnvSelect() {
  const sel = els.envSelect;
  sel.innerHTML = '';
  sel.append(h('option', { value: '' }, '无环境'));
  for (const env of db.environments) sel.append(h('option', { value: env.id }, env.name));
  sel.value = db.activeEnvId || '';
}

// ---------------------------------------------------------------- 侧栏

function methodBadge(m) {
  return h('span', { class: 'method-badge method-' + String(m || 'GET').toLowerCase() }, m || 'GET');
}

function renderSidebar() {
  const s = els.sidebar;
  s.innerHTML = '';
  const isCol = state.sidebarTab === 'collections';
  s.append(
    h('div', { class: 'side-head' },
      h('span', { class: 'side-title' }, isCol ? '集合' : '历史'),
      isCol ? h('button', { class: 'icon-btn', title: '导入（Postman / OpenAPI / HAR / cURL / .env）', onclick: openImportModal }, '⇩') : null,
      isCol ? h('button', { class: 'icon-btn', title: '新建集合', onclick: createCollection }, '＋') : null,
    ),
  );
  const body = h('div', { class: 'side-body' });
  if (isCol) renderCollections(body);
  else renderHistory(body);
  s.append(body, h('div', { class: 'side-foot' },
    h('div', { class: 'side-actions' },
      h('button', { class: 'btn btn-ghost side-add', title: '批量运行集合 / 导出测试报告 (Runner)', onclick: openRunnerModal }, '运行'),
      h('button', { class: 'btn btn-ghost side-add', title: '本地 Mock Server（用示例响应起服务）', onclick: openMockModal }, 'Mock'),
      h('button', { class: 'btn btn-ghost side-add', title: '定时监控（按间隔跑集合断言）', onclick: openMonitorModal }, '定时'),
      h('button', { class: 'btn btn-ghost side-add', title: '导出为 Postman 集合 / 文档', onclick: openExportModal }, '导出'),
    ),
  ));
  syncRail();
  // 搜索框重绘后保持焦点和光标位置
  const searchEl = s.querySelector('.side-search');
  if (searchEl && state.sidebarFocusSearch) {
    searchEl.focus();
    try { searchEl.setSelectionRange(searchEl.value.length, searchEl.value.length); } catch { /* ignore */ }
  }
  state.sidebarFocusSearch = false;
}

function renderCollections(root) {
  const searchIn = h('input', { class: 'side-search', placeholder: '搜索请求（名称 / URL）…', spellcheck: 'false' });
  searchIn.value = state.sideQuery || '';
  searchIn.addEventListener('input', () => {
    state.sideQuery = searchIn.value;
    state.sidebarFocusSearch = true;
    renderSidebar();
  });
  root.append(searchIn);

  // 有搜索词：跨集合扁平列出匹配的请求
  const q = (state.sideQuery || '').trim().toLowerCase();
  if (q) {
    let count = 0;
    for (const col of db.collections) {
      for (const { req } of flattenRequests(col.items)) {
        const hay = `${req.name || ''} ${req.url || ''} ${req.method || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
        count += 1;
        root.append(
          h('div', { class: 'req-item search-item', title: req.url || '', onclick: () => openFromCollection(col.id, req), oncontextmenu: (e) => openRequestMenu(e, col, req) },
            methodBadge(req.method),
            h('span', { class: 'req-name' }, req.name || req.url || '未命名'),
            h('span', { class: 'search-col' }, col.name),
          ),
        );
      }
    }
    if (!count) root.append(h('div', { class: 'empty-hint' }, '没有匹配的请求'));
    return;
  }

  if (!db.collections.length) {
    root.append(h('div', { class: 'empty-hint' }, '还没有集合。可以「导入」Postman 集合，或用「保存到集合」把自己的请求存起来。'));
  }
  for (const col of db.collections) {
    const open = state.expanded.has(col.id);
    const colHead = h('div', { class: 'col-head', onclick: () => openCollectionView(col) },
      h('span', { class: 'caret', title: '展开 / 折叠', onclick: (e) => { e.stopPropagation(); open ? state.expanded.delete(col.id) : state.expanded.add(col.id); renderSidebar(); } }, open ? '▾' : '▸'),
      h('span', { class: 'tree-ico col-ico', title: '集合' }, icon('collectionSmall')),
      h('span', { class: 'col-name' }, col.name),
      h('span', { class: 'col-count' }, String(countRequests(col.items))),
      h('button', { class: 'icon-btn', title: '集合设置（名称 / 描述 / 集合级脚本）', onclick: (e) => { e.stopPropagation(); openCollectionSettingsModal(col); } }, '⚙'),
      h('button', { class: 'icon-btn', title: '删除集合', onclick: (e) => { e.stopPropagation(); confirmDeleteCollection(col); } }, '✕'),
    );
    colHead.addEventListener('contextmenu', (e) => openCollectionMenu(e, col));
    wireDrop(colHead, (dg) => moveItemTo(dg.colId, dg.item, col.id, col.items, col.items.length));
    root.append(colHead);
    if (open) renderItemList(root, col, col.items, 0);
  }
}

function subtreeHasArray(node, arr) {
  if (!node || !Array.isArray(node.items)) return false;
  if (node.items === arr) return true;
  return node.items.some((c) => subtreeHasArray(c, arr));
}

function moveItemTo(srcColId, item, destColId, destArr, destIndex) {
  if (!item || !destArr) return;
  const srcCol = db.collections.find((c) => c.id === srcColId);
  const destCol = db.collections.find((c) => c.id === destColId);
  if (!srcCol || !destCol) return;
  if (destArr === item.items || subtreeHasArray(item, destArr)) {
    toast('不能把文件夹拖进自己里面', 'err');
    return;
  }
  const loc = locateItem(srcCol, item.id);
  if (!loc) return;
  const sameArr = loc.parentItems === destArr;
  const want = destIndex == null ? destArr.length : destIndex;
  const adj = sameArr && loc.index < want ? want - 1 : want;
  loc.parentItems.splice(loc.index, 1);
  destArr.splice(Math.min(Math.max(0, adj), destArr.length), 0, item);
  state.expanded.add(item.id);
  scheduleSave();
  renderSidebar();
}

function wireDrag(el, colId, item) {
  el.draggable = true;
  el.addEventListener('dragstart', (e) => {
    e.stopPropagation();
    state.drag = { colId, item };
    try {
      e.dataTransfer.setData('text/plain', item.id);
      e.dataTransfer.effectAllowed = 'move';
    } catch { /* ignore */ }
    el.classList.add('dragging');
  });
  el.addEventListener('dragend', () => {
    el.classList.remove('dragging');
    state.drag = null;
  });
}

function wireDrop(el, onDrop) {
  el.addEventListener('dragover', (e) => {
    if (!state.drag) return;
    e.preventDefault();
    el.classList.add('drop-hover');
  });
  el.addEventListener('dragleave', () => el.classList.remove('drop-hover'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove('drop-hover');
    const dg = state.drag;
    state.drag = null;
    if (dg) onDrop(dg);
  });
}

function renderItemList(root, col, items, depth) {
  if (!items || !items.length) {
    if (depth === 0) root.append(h('div', { class: 'col-empty' }, '（空）'));
    return;
  }
  for (const it of items) {
    const pad = 6 + depth * 14;
    if (it.kind === 'folder' || Array.isArray(it.items)) {
      const open = state.expanded.has(it.id);
      const folderRow = h('div', {
        class: 'col-head folder-head',
        style: `padding-left:${pad}px`,
        onclick: () => { open ? state.expanded.delete(it.id) : state.expanded.add(it.id); renderSidebar(); },
      },
        h('span', { class: 'caret' }, open ? '▾' : '▸'),
        h('span', { class: 'tree-ico folder-ico', title: '文件夹' }, icon('folderSmall')),
        h('span', { class: 'col-name' }, it.name || '文件夹'),
        h('span', { class: 'col-count' }, String(countRequests(it.items))),
        h('button', { class: 'icon-btn', title: '删除文件夹', onclick: (e) => { e.stopPropagation(); confirmDeleteItem(col, it); } }, '✕'),
      );
      folderRow.addEventListener('contextmenu', (e) => openFolderMenu(e, col, it));
      wireDrag(folderRow, col.id, it);
      wireDrop(folderRow, (dg) => moveItemTo(dg.colId, dg.item, col.id, it.items, it.items.length));
      root.append(folderRow);
      if (open) renderItemList(root, col, it.items, depth + 1);
    } else {
      const reqRow = h('div', { class: 'req-item', style: `padding-left:${pad + 12}px`, title: it.url || '', onclick: () => openFromCollection(col.id, it) },
        methodBadge(it.method),
        h('span', { class: 'req-name' }, it.name || it.url || '未命名'),
        h('button', { class: 'icon-btn req-del', title: '删除请求', onclick: (e) => { e.stopPropagation(); deleteRequest(col, it); } }, '✕'),
      );
      reqRow.addEventListener('contextmenu', (e) => openRequestMenu(e, col, it));
      wireDrag(reqRow, col.id, it);
      wireDrop(reqRow, (dg) => {
        const loc = locateItem(col, it.id);
        if (!loc) return;
        moveItemTo(dg.colId, dg.item, col.id, loc.parentItems, loc.index);
      });
      root.append(reqRow);
    }
  }
}

function renderHistory(root) {
  const searchIn = h('input', { class: 'side-search', placeholder: '搜索历史（URL / 方法）…', spellcheck: 'false' });
  searchIn.value = state.histQuery || '';
  searchIn.addEventListener('input', () => {
    state.histQuery = searchIn.value;
    state.sidebarFocusSearch = true;
    renderSidebar();
  });
  root.append(searchIn);

  const q = (state.histQuery || '').trim().toLowerCase();
  const list = (db.history || []).filter((it) => !q || `${it.method} ${it.url}`.toLowerCase().includes(q));
  if (!list.length) {
    root.append(h('div', { class: 'empty-hint' }, q ? '没有匹配的历史记录' : '还没有请求记录。'));
  }
  for (const it of list) {
    const cls = !it.ok ? 'err' : it.status < 300 ? 'ok' : it.status < 400 ? 'warn' : 'err';
    root.append(
      h('div', { class: 'hist-item', title: it.url, onclick: () => openFromHistory(it) },
        methodBadge(it.method),
        h('div', { class: 'hist-main' },
          h('div', { class: 'hist-url' }, it.url),
          h('div', { class: 'hist-meta' },
            h('span', { class: 'hist-status ' + cls }, it.ok ? String(it.status || '') : '失败'),
            h('span', {}, ` · ${it.durationMs || 0} ms · ${fmtTime(it.ts)}`),
          ),
        ),
        h('button', { class: 'icon-btn hist-del', title: '删除这条历史', onclick: (e) => {
          e.stopPropagation();
          db.history = db.history.filter((x) => x.id !== it.id);
          scheduleSave();
          renderSidebar();
        } }, '✕'),
      ),
    );
  }
  if (db.history.length) root.append(h('button', { class: 'btn btn-ghost side-add', onclick: clearHistory }, '清空历史'));
}

function createCollection() {
  openModal('新建集合', h('div', { class: 'form-col' }, ...(() => {
    const inp = h('input', { class: 'text-input', placeholder: '集合名称（如：用户服务）' });
    const ok = h('button', { class: 'btn btn-primary', onclick: () => {
      const name = inp.value.trim();
      if (!name) { toast('请输入集合名称', 'err'); return; }
      const col = { id: uid(), name, items: [] };
      db.collections.push(col);
      state.expanded.add(col.id);
      scheduleSave();
      renderSidebar();
      closeModal();
      toast('已创建集合');
    } }, '创建');
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok.click(); });
    setTimeout(() => inp.focus(), 30);
    return [inp, h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onclick: closeModal }, '取消'), ok)];
  })()));
}

function confirmDeleteCollection(col) {
  openModal('删除集合', h('div', { class: 'form-col' },
    h('div', {}, `确定删除集合「${col.name}」？其中 ${countRequests(col.items)} 个请求会一起删除。`),
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn', onclick: closeModal }, '取消'),
      h('button', { class: 'btn btn-danger', onclick: () => {
        db.collections = db.collections.filter((c) => c.id !== col.id);
        state.tabs = state.tabs.filter((t) => !(t.kind === 'col' && t.collectionId === col.id));
        for (const tab of state.tabs) if (tab.collectionId === col.id) { tab.collectionId = null; tab.requestId = null; }
        if (!state.tabs.some((t) => t.id === state.activeTabId)) state.activeTabId = state.tabs.length ? state.tabs[state.tabs.length - 1].id : null;
        scheduleSave();
        renderSidebar();
        renderWorkspace();
        closeModal();
        toast('已删除集合');
      } }, '删除'),
    ),
  ));
}

function deleteRequest(col, item) {
  const ids = new Set(collectRequestIds(item));
  if (!removeItemById(col.items, item.id)) return;
  for (const tab of state.tabs) {
    if (tab.requestId && ids.has(tab.requestId)) { tab.requestId = null; tab.collectionId = null; }
  }
  scheduleSave();
  renderSidebar();
  renderWorkspace();
  toast('已删除');
}

function confirmDeleteItem(col, item) {
  const n = countRequests(item.items);
  openModal('删除文件夹', h('div', { class: 'form-col' },
    h('div', {}, `确定删除文件夹「${item.name}」？其中 ${n} 个请求会一起删除。`),
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn', onclick: closeModal }, '取消'),
      h('button', { class: 'btn btn-danger', onclick: () => { deleteRequest(col, item); closeModal(); } }, '删除'),
    ),
  ));
}

// ---------------------------------------------------------------- 导入 / 导出 Postman

function uniqueName(base, list) {
  let name = base || '未命名';
  let i = 2;
  while (list.some((x) => x.name === name)) { name = `${base} (${i})`; i += 1; }
  return name;
}

/** 导入后把文件夹全部展开，方便一眼看到内容 */
function expandFolders(items) {
  for (const it of items || []) {
    if (it.kind === 'folder' || Array.isArray(it.items)) {
      state.expanded.add(it.id);
      expandFolders(it.items);
    }
  }
}

function openImportModal() {
  const ta = h('textarea', { class: 'body-textarea', spellcheck: 'false', placeholder: '把 Postman 导出的 collection.json 内容粘贴到这里…' });
  const content = h('div', { class: 'form-col' },
    h('button', { class: 'btn', onclick: async () => {
      const path = await api.openJsonFile();
      if (!path) return;
      try {
        const text = await api.readTextFile(path);
        doImportPostman(text);
      } catch (e) {
        toast('读取文件失败: ' + (e && e.message ? e.message : e), 'err');
      }
    } }, '从文件选择 JSON…'),
    h('div', { class: 'hint' }, '支持：Postman Collection v2.0/v2.1（脚本 / 认证 / 各种 body / 变量 / 示例）、Postman 环境 JSON、OpenAPI 3 / Swagger JSON、HAR 抓包 JSON、cURL 命令、.env 变量文件（KEY=VALUE）。自动识别格式。'),
    ta,
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn', onclick: closeModal }, '取消'),
      h('button', { class: 'btn btn-primary', onclick: () => doImportPostman(ta.value) }, '导入'),
    ),
  );
  openModal('导入 Postman 集合', content, { width: 560 });
}

function addImportedCollection(name, items, variables = [], warnings = null, extra = {}) {
  const colName = uniqueName(name, db.collections);
  const col = { id: uid(), name: colName, description: extra.description || '', items };
  if (extra.auth && extra.auth.type && extra.auth.type !== 'none') col.auth = extra.auth;
  if (extra.preRequestScript) col.preRequestScript = extra.preRequestScript;
  if (extra.testScript) col.testScript = extra.testScript;
  db.collections.push(col);
  state.expanded.add(col.id);
  expandFolders(items);
  if (variables && variables.length) {
    const env = { id: uid(), name: uniqueName(colName + ' 变量', db.environments), vars: variables };
    db.environments.push(env);
    if (!db.activeEnvId) db.activeEnvId = env.id;
    renderEnvSelect();
  }
  scheduleSave();
  renderSidebar();
  closeModal();
  const n = countRequests(col.items);
  const notes = [];
  if (warnings) {
    if (warnings.files) notes.push(`${warnings.files} 个文件参数没有本地路径`);
    if (warnings.badAuth) notes.push(`${warnings.badAuth} 个认证类型暂不支持`);
  }
  toast(`已导入「${colName}」：${n} 个请求` + (notes.length ? '（' + notes.join('；') + '）' : ''));
}

function doImportPostman(text) {
  if (!text || !text.trim()) { toast('内容为空', 'err'); return; }
  const raw = text.trim();

  // cURL 命令
  if (/^curl(\s|$)/i.test(raw)) {
    try {
      const r = parseCurl(raw);
      addImportedCollection(r.name, r.items);
    } catch (e) {
      toast(e.message || 'cURL 解析失败', 'err');
    }
    return;
  }

  // .env 变量文件（KEY=VALUE 多行）
  if (!raw.startsWith('{') && !raw.startsWith('[') && /^\s*(export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=/m.test(raw)) {
    const vars = [];
    for (const line of raw.split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(t);
      if (!m) continue;
      let v = m[2].trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      vars.push({ key: m[1], value: v, enabled: true });
    }
    if (!vars.length) { toast('没解析到变量', 'err'); return; }
    const env = { id: uid(), name: uniqueName('.env 导入', db.environments), vars };
    db.environments.push(env);
    if (!db.activeEnvId) db.activeEnvId = env.id;
    scheduleSave();
    renderEnvSelect();
    renderSidebar();
    closeModal();
    toast(`已导入 .env 变量 ${vars.length} 个到环境「${env.name}」`);
    return;
  }

  let json;
  try { json = JSON.parse(raw); } catch (e) { toast('JSON 解析失败: ' + e.message, 'err'); return; }

  // HAR
  if (json && json.log && Array.isArray(json.log.entries)) {
    try {
      const r = fromHar(json);
      if (!r.items.length) throw new Error('HAR 里没有请求');
      addImportedCollection(r.name, r.items);
    } catch (e) {
      toast('HAR 导入失败: ' + (e.message || e), 'err');
    }
    return;
  }

  // OpenAPI / Swagger
  if (json && (json.openapi || json.swagger)) {
    try {
      const r = fromOpenApi(json);
      if (!r.items.length) throw new Error('没解析到任何接口');
      addImportedCollection(r.name, r.items);
    } catch (e) {
      toast('OpenAPI 导入失败: ' + (e.message || e), 'err');
    }
    return;
  }

  // Postman 环境文件（Export Environment）
  if (json && (json._postman_variable_scope === 'environment' || (Array.isArray(json.values) && !json.item && !json.info))) {
    try {
      const env = fromPostmanEnvironment(json);
      const created = { id: uid(), name: uniqueName(env.name, db.environments), vars: env.vars };
      db.environments.push(created);
      if (!db.activeEnvId) db.activeEnvId = created.id;
      scheduleSave();
      renderEnvSelect();
      renderSidebar();
      closeModal();
      toast(`已导入环境「${created.name}」：${env.vars.length} 个变量`);
    } catch (e) {
      toast('环境导入失败: ' + (e.message || e), 'err');
    }
    return;
  }

  // Postman Collection
  let parsed;
  try { parsed = fromPostman(json); } catch (e) { toast(e.message || '导入失败', 'err'); return; }
  addImportedCollection(parsed.name, parsed.items, parsed.variables, parsed.warnings, parsed);
}

function openMockModal() {
  if (!db.collections.length) { toast('还没有集合', 'err'); return; }
  const colSel = h('select', { class: 'text-input' }, db.collections.map((c) => h('option', { value: c.id }, c.name)));
  const portIn = h('input', { class: 'text-input', type: 'number', min: '1024', max: '65535' });
  portIn.value = '8765';
  const statusEl = h('div', { class: 'hint' }, '未启动');
  const routesEl = h('div', { class: 'hint' });

  const refresh = async () => {
    try {
      const st = await api.mockStatus();
      if (st && st.running) {
        statusEl.textContent = `运行中：http://127.0.0.1:${st.port} · 路由 ${st.routes} 条 · 已收到 ${st.hits} 次请求`;
        statusEl.style.color = 'var(--green)';
      } else {
        statusEl.textContent = '未启动';
        statusEl.style.color = '';
      }
    } catch (e) { /* ignore */ }
  };

  const collectRoutes = () => {
    const col = db.collections.find((c) => c.id === colSel.value);
    if (!col) return [];
    const vs = activeVars(col.id);
    const out = [];
    for (const { req } of flattenRequests(col.items)) {
      const ex = (req.examples || [])[0];
      if (!ex) continue;
      let path = '/';
      try {
        const u = new URL(interpolate(req.url || '', vs).replace(/^[a-z][a-z0-9+.-]*:\/\//i, 'http://x'));
        path = u.pathname || '/';
      } catch { /* keep */ }
      out.push({ method: req.method || 'GET', path, status: ex.status || 200, headers: ex.headers || [], body: ex.body || '' });
    }
    return out;
  };

  const preview = () => {
    const routes = collectRoutes();
    routesEl.textContent = routes.length
      ? '将 mock 的路由：' + routes.map((r) => `${r.method} ${r.path}`).join('，')
      : '这个集合里还没有「示例响应」—— 先在响应区点「存为示例」（并保存请求），再回来启动 Mock。';
  };
  colSel.addEventListener('change', preview);

  const content = h('div', { class: 'form-col' },
    h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '集合'), colSel),
    h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '端口'), portIn),
    routesEl,
    h('div', { class: 'field-row' },
      h('button', { class: 'btn btn-primary', onclick: async () => {
        const routes = collectRoutes();
        if (!routes.length) { toast('没有可 mock 的路由（先给请求存示例响应并保存）', 'err'); return; }
        try {
          const st = await api.mockStart(Math.max(1024, Number(portIn.value) || 8765), routes);
          toast(`Mock 已启动: http://127.0.0.1:${st.port}（${st.routes} 条路由）`);
          await refresh();
        } catch (e) {
          toast('启动失败: ' + (e && e.message ? e.message : e), 'err');
        }
      } }, '启动 Mock'),
      h('button', { class: 'btn', onclick: async () => { await api.mockStop(); toast('Mock 已停止'); await refresh(); } }, '停止'),
      h('button', { class: 'btn btn-ghost', onclick: () => refresh() }, '刷新状态'),
    ),
    statusEl,
    h('div', { class: 'hint' }, 'Mock Server 用集合里每个请求的第一个「示例」作为返回；路径支持 {id} / :id 模板，没匹配上返回 404 JSON。只监听 127.0.0.1。'),
  );
  preview();
  refresh();
  openModal('Mock Server', content, { width: 620 });
}

// ---------------------------------------------------------------- 右键菜单 & 导出

function closeCtxSub() {
  if (state.ctxSubMenu && state.ctxSubMenu.parentNode) state.ctxSubMenu.remove();
  state.ctxSubMenu = null;
  state.ctxSubOwner = null;
}

function closeContextMenu() {
  closeCtxSub();
  if (state.ctxMenu && state.ctxMenu.parentNode) state.ctxMenu.remove();
  state.ctxMenu = null;
}

function openSubMenu(anchorEl, items) {
  closeCtxSub();
  const sub = buildCtxMenu(items, true);
  document.body.append(sub);
  const r = anchorEl.getBoundingClientRect();
  const rect = sub.getBoundingClientRect();
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  let x = r.right + 2;
  if (x + rect.width > vw - 8) x = Math.max(4, r.left - rect.width - 2);
  const y = Math.max(4, Math.min(r.top - 4, vh - rect.height - 8));
  sub.style.left = x + 'px';
  sub.style.top = y + 'px';
  state.ctxSubMenu = sub;
  state.ctxSubOwner = anchorEl;
}

/** 右键菜单项的图标（14px 描边 SVG） */
const CTX_ICONS = {
  close: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  batch: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 6h9M4 12h6M4 18h9"/><path d="M15 9l6 6M21 9l-6 6"/></svg>',
  closeOthers: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9.5 9.5l5 5M14.5 9.5l-5 5"/></svg>',
  closeLeft: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 5v14"/><path d="M15 12H5"/><path d="M9 8l-4 4 4 4"/></svg>',
  closeRight: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5v14"/><path d="M9 12h10"/><path d="M15 8l4 4-4 4"/></svg>',
  closeAll: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 5l5 5M10 5l-5 5"/><path d="M14 14l5 5M19 14l-5 5"/></svg>',
};

function buildCtxMenu(items, isSub) {
  const menu = h('div', { class: 'ctx-menu' + (isSub ? ' ctx-sub' : ''), onclick: (e) => e.stopPropagation() });
  for (const it of items) {
    if (!it) continue;
    if (it.sep) { menu.append(h('div', { class: 'ctx-sep' })); continue; }
    let icoSvg = null;
    if (it.icon) {
      const tpl = document.createElement('template');
      tpl.innerHTML = String(it.icon).trim();
      icoSvg = tpl.content ? tpl.content.firstElementChild : null;
    }
    const ico = it.icon ? h('span', { class: 'ctx-ico' }, icoSvg) : null;
    if (it.submenu) {
      const btn = h('button', { class: 'ctx-item has-sub' }, ico, h('span', { class: 'ctx-label' }, it.label), h('span', { class: 'ctx-sub-arrow' }, '›'));
      btn.addEventListener('click', (e) => { e.stopPropagation(); openSubMenu(btn, it.submenu); });
      btn.addEventListener('mouseenter', () => { if (state.ctxSubOwner !== btn) openSubMenu(btn, it.submenu); });
      menu.append(btn);
      continue;
    }
    if (it.disabled) {
      const dbtn = h('button', { class: 'ctx-item disabled' }, ico, h('span', { class: 'ctx-label' }, it.label));
      // 只有主菜单里的项才负责“移开就收起子菜单”；子菜单自己的项不能注册，否则鼠标一进子菜单就被关掉
      if (!isSub) dbtn.addEventListener('mouseenter', () => { if (state.ctxSubMenu) closeCtxSub(); });
      menu.append(dbtn);
      continue;
    }
    const btn2 = h('button', {
      class: 'ctx-item' + (it.danger ? ' danger' : ''),
      onclick: () => { closeContextMenu(); if (it.onclick) it.onclick(); },
    }, ico, h('span', { class: 'ctx-label' }, it.label));
    if (!isSub) btn2.addEventListener('mouseenter', () => { if (state.ctxSubMenu) closeCtxSub(); });
    menu.append(btn2);
  }
  return menu;
}

function openContextMenu(ev, items) {
  if (ev && ev.preventDefault) ev.preventDefault();
  if (ev && ev.stopPropagation) ev.stopPropagation();
  closeContextMenu();
  const menu = buildCtxMenu(items, false);
  document.body.append(menu);
  const rect = menu.getBoundingClientRect();
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const x = Math.max(4, Math.min((ev && ev.clientX) || 0, vw - rect.width - 8));
  const y = Math.max(4, Math.min((ev && ev.clientY) || 0, vh - rect.height - 8));
  menu.style.left = x + 'px';
  menu.style.top = y + 'px';
  state.ctxMenu = menu;
  const onDown = (e2) => {
    const inMain = state.ctxMenu && state.ctxMenu.contains(e2.target);
    const inSub = state.ctxSubMenu && state.ctxSubMenu.contains(e2.target);
    if (!inMain && !inSub) {
      closeContextMenu();
      document.removeEventListener('mousedown', onDown, true);
    }
  };
  const onKey = (e2) => {
    if (e2.key === 'Escape') {
      closeContextMenu();
      document.removeEventListener('keydown', onKey, true);
    }
  };
  setTimeout(() => {
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
  }, 0);
}

function safeName(s2, fallback) {
  return String(s2 || fallback || 'export').replace(/[\\/:*?"<>|]+/g, '_').trim() || (fallback || 'export');
}

/** 导出一个集合（或截取的子集合）为 Postman v2.1 JSON 文件 */
async function exportPostmanJsonFile(col, fileName) {
  try {
    const path = await api.saveJsonFileDialog(fileName || `${safeName(col.name, 'collection')}.postman_collection.json`);
    if (!path) return;
    await api.writeTextFile(path, JSON.stringify(toPostman(col), null, 2));
    toast('已导出到 ' + path);
  } catch (e) {
    toast('导出失败: ' + (e && e.message ? e.message : e), 'err');
  }
}

async function exportDocFile(col, kind) {
  try {
    const ext = kind === 'html' ? 'html' : 'md';
    const path = await api.saveTextFileDialog(`${safeName(col.name, 'collection')}.${ext}`);
    if (!path) return;
    await api.writeTextFile(path, kind === 'html' ? toHtmlDoc(col) : toMarkdown(col));
    toast('已导出文档: ' + path);
  } catch (e) {
    toast('导出失败: ' + (e && e.message ? e.message : e), 'err');
  }
}

/** 把单个请求 / 文件夹包成只含它的集合：集合的名称/描述/变量/脚本/认证原样保留，只把 items 换成子集 */
function wrapAsCollection(col, items) {
  return { ...col, id: uid(), items };
}

async function copyRequestCurl(col, req) {
  try {
    const vars = activeVars(col.id);
    const built = await buildRequest(req, vars);
    if (await api.copyText(toCurl(built))) toast('已复制为 cURL');
  } catch (e) {
    toast('生成失败: ' + (e && e.message ? e.message : e), 'err');
  }
}

function openCollectionMenu(ev, col) {
  openContextMenu(ev, [
    { label: '导出 Postman 集合（JSON）…', onclick: () => exportPostmanJsonFile(col) },
    { label: '导出文档（Markdown）…', onclick: () => exportDocFile(col, 'md') },
    { label: '导出文档（HTML）…', onclick: () => exportDocFile(col, 'html') },
    { label: '导出面板…', onclick: openExportModal },
    { sep: true },
    { label: '集合设置（名称 / 描述 / 脚本）…', onclick: () => openCollectionSettingsModal(col) },
    { sep: true },
    { label: '删除集合', danger: true, onclick: () => confirmDeleteCollection(col) },
  ]);
}

function openRequestMenu(ev, col, req) {
  openContextMenu(ev, [
    { label: '导出请求（Postman JSON）…', onclick: () => exportPostmanJsonFile(wrapAsCollection(col, [req]), `${safeName(req.name || req.url, 'request')}.postman_collection.json`) },
    { label: '复制为 cURL', onclick: () => copyRequestCurl(col, req) },
    { sep: true },
    { label: '删除请求', danger: true, onclick: () => deleteRequest(col, req) },
  ]);
}

function openFolderMenu(ev, col, folder) {
  openContextMenu(ev, [
    { label: '导出文件夹（Postman JSON）…', onclick: () => exportPostmanJsonFile(wrapAsCollection(col, [folder]), `${safeName(folder.name, 'folder')}.postman_collection.json`) },
    { sep: true },
    { label: '删除文件夹', danger: true, onclick: () => confirmDeleteItem(col, folder) },
  ]);
}

function openExportModal() {
  if (!db.collections.length) { toast('还没有可导出的集合', 'err'); return; }
  const sel = h('select', { class: 'text-input' }, db.collections.map((c) => h('option', { value: c.id }, c.name)));
  const content = h('div', { class: 'form-col' },
    h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '集合'), sel),
    h('div', { class: 'hint' }, '导出为 Postman Collection v2.1 JSON，可直接被 Postman 导入。'),
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn', onclick: closeModal }, '取消'),
      h('button', { class: 'btn', onclick: async () => {
        const col = db.collections.find((c) => c.id === sel.value);
        await exportDocFile(col, 'md');
        closeModal();
      } }, '导出文档 (Markdown)'),
      h('button', { class: 'btn', onclick: async () => {
        const col = db.collections.find((c) => c.id === sel.value);
        await exportDocFile(col, 'html');
        closeModal();
      } }, '导出文档 (HTML)'),
      h('button', { class: 'btn', onclick: async () => {
        const col = db.collections.find((c) => c.id === sel.value);
        if (await api.copyText(JSON.stringify(toPostman(col), null, 2))) { toast('导出 JSON 已复制到剪贴板'); closeModal(); }
      } }, '复制 JSON'),
      h('button', { class: 'btn btn-primary', onclick: async () => {
        const col = db.collections.find((c) => c.id === sel.value);
        await exportPostmanJsonFile(col);
        closeModal();
      } }, '保存到文件…'),
    ),
  );
  openModal('导出 Postman 集合', content, { width: 520 });
}

function clearHistory() {
  db.history = [];
  scheduleSave();
  renderSidebar();
  toast('历史已清空');
}

// ---------------------------------------------------------------- 标签页

/** 点开请求默认落在已配置的那个页签：有 body → Body；认证 → Auth；脚本 → 脚本；参数 → Params；请求头 → Headers */
function defaultSubTabOf(d) {
  if (!d) return 'params';
  if (d.bodyMode && d.bodyMode !== 'none') return 'body';
  if (d.auth && d.auth.type && d.auth.type !== 'none') return 'auth';
  if (String(d.preRequestScript || '').trim() || String(d.testScript || '').trim()) return 'scripts';
  if ((d.params || []).some((p) => p && p.enabled !== false && (p.key || p.value))) return 'params';
  if ((d.headers || []).some((p) => p && p.enabled !== false && p.key)) return 'headers';
  return 'params';
}

function makeTab(draft, meta = {}) {
  return {
    id: uid(),
    requestId: meta.requestId || null,
    collectionId: meta.collectionId || null,
    draft: cloneDraft(draft),
    response: null,
    sending: false,
    subTab: defaultSubTabOf(draft),
    respTab: 'body',
    pretty: true,
    localVars: {},
    testResults: null,
    scriptLogs: [],
  };
}

function activeTab() {
  return state.tabs.find((t) => t.id === state.activeTabId) || null;
}

function newTab(draft) {
  const tab = makeTab(draft || newRequest());
  state.tabs.push(tab);
  state.activeTabId = tab.id;
  renderTabs();
  renderWorkspace();
  return tab;
}

function showOpenLoading(label) {
  if (!els.workspace) return;
  let ov = document.getElementById('open-loading');
  if (!ov) {
    ov = h('div', { class: 'open-loading', id: 'open-loading' },
      h('div', { class: 'open-spinner' }),
      h('div', { class: 'open-loading-text' }, label || '正在打开…'),
    );
    els.workspace.append(ov);
  } else {
    const t = ov.querySelector('.open-loading-text');
    if (t) t.textContent = label || '正在打开…';
  }
}
function hideOpenLoading() {
  const ov = document.getElementById('open-loading');
  if (ov) ov.remove();
}
function draftIsHeavy(d) {
  if (!d) return false;
  return String(d.bodyText || '').length + String(d.graphqlQuery || '').length > 20000;
}
function openFromCollection(colId, req) {
  const existing = state.tabs.find((t) => t.requestId === req.id);
  if (existing) {
    if (draftIsHeavy(existing.draft) && typeof requestAnimationFrame === 'function') {
      showOpenLoading(`正在打开 ${req.name || '请求'}…`);
      requestAnimationFrame(() => setTimeout(() => {
        try { activateTab(existing.id); } catch (e) { hideOpenLoading(); toast('打开请求失败: ' + ((e && e.message) || e), 'err'); }
      }, 0));
    } else {
      activateTab(existing.id);
    }
    return;
  }
  showOpenLoading(`正在打开 ${req && req.name ? req.name : '请求'}…`);
  const doOpen = () => {
    try {
      const tab = makeTab(req, { requestId: req.id, collectionId: colId });
      state.tabs.push(tab);
      state.activeTabId = tab.id;
      state.expanded.add(colId);
      renderTabs();
      renderSidebar();
      renderWorkspace(); // 重建 workspace，loading 层随之移除
    } catch (e) {
      hideOpenLoading();
      toast('打开请求失败: ' + ((e && e.message) || e), 'err');
    }
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(doOpen, 0));
  else setTimeout(doOpen, 0);
}

function openFromHistory(it) {
  const draft = it.request || newRequest({ method: it.method, url: it.url });
  const tab = makeTab(draft);
  state.tabs.push(tab);
  state.activeTabId = tab.id;
  renderTabs();
  renderWorkspace();
}

function activateTab(id) {
  state.activeTabId = id;
  renderTabs();
  renderWorkspace();
}

function closeTab(id) {
  const tab = state.tabs.find((t) => t.id === id);
  if (!tab) return;
  if (isTabDirty(tab)) { promptSaveBeforeClose(tab); return; }
  doCloseTab(id);
}

function doCloseTab(id) {
  const idx = state.tabs.findIndex((t) => t.id === id);
  if (idx < 0) return;
  state.tabs.splice(idx, 1);
  if (state.activeTabId === id) {
    const next = state.tabs[idx] || state.tabs[idx - 1] || null;
    state.activeTabId = next ? next.id : null;
  }
  renderTabs();
  renderWorkspace();
}

/** 两份 recipe 是否一样（逐字段比，避免大 body 反复 JSON.stringify 卡顿） */
function recipesEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const scalars = ['name', 'description', 'method', 'url', 'bodyMode', 'rawLang', 'bodyText', 'bodyFile', 'graphqlQuery', 'graphqlVariables', 'preRequestScript', 'testScript'];
  for (const k of scalars) {
    if ((a[k] ?? '') !== (b[k] ?? '')) return false;
  }
  for (const k of ['params', 'headers', 'bodyForm', 'bodyMultipart']) {
    const x = a[k] || [];
    const y = b[k] || [];
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i += 1) {
      const p = x[i] || {};
      const q = y[i] || {};
      if ((p.key || '') !== (q.key || '')) return false;
      if ((p.value ?? '') !== (q.value ?? '')) return false;
      if ((p.enabled === false) !== (q.enabled === false)) return false;
      if ((p.type || 'text') !== (q.type || 'text')) return false;
      if ((p.filePath || '') !== (q.filePath || '')) return false;
      if ((p.description || '') !== (q.description || '')) return false;
    }
  }
  if (JSON.stringify(a.auth || null) !== JSON.stringify(b.auth || null)) return false;
  if (JSON.stringify(a.examples || []) !== JSON.stringify(b.examples || [])) return false;
  return true;
}

/** 标签页有没有未保存的修改：已挂集合的跟存盘版本比，新请求跟空白草稿比 */
function isTabDirty(tab) {
  if (tab.kind === 'col' || !tab.draft) return false;
  const snap = recipeOf(tab.draft);
  if (tab.requestId && tab.collectionId) {
    const col = db.collections.find((c) => c.id === tab.collectionId);
    const req = col && findRequest(col.items, tab.requestId);
    if (!req) return true;
    return !recipesEqual(recipeOf(req), snap);
  }
  return !recipesEqual(recipeOf(newRequest()), snap);
}

function updateTabDots() {
  const nodes = els.tabsBar.querySelectorAll('.tab');
  state.tabs.forEach((tab, idx) => {
    const node = nodes[idx];
    if (!node) return;
    const dot = node.querySelector('.tab-dirty');
    if (dot) dot.textContent = isTabDirty(tab) ? '●' : '';
  });
}

function anyDirtyTabs() {
  return state.tabs.some((t) => isTabDirty(t));
}

/** 保存所有「已挂集合」的脏标签页，返回统计 */
function saveAllDirtyTabs() {
  let saved = 0;
  let unsavedNew = 0;
  for (const tab of state.tabs) {
    if (!isTabDirty(tab)) continue;
    if (tab.requestId && tab.collectionId) {
      const col = db.collections.find((c) => c.id === tab.collectionId);
      const req = col && findRequest(col.items, tab.requestId);
      if (req) {
        Object.assign(req, recipeOf(tab.draft));
        req.id = tab.requestId;
        saved += 1;
        continue;
      }
    }
    unsavedNew += 1;
  }
  if (saved) {
    scheduleSave();
    renderSidebar();
    renderTabs();
  }
  return { saved, unsavedNew };
}

function closeTabsWithConfirm(tabs) {
  const list = tabs.filter(Boolean);
  if (!list.length) return;
  const dirty = list.filter((t) => isTabDirty(t));
  if (!dirty.length) { list.forEach((t) => doCloseTab(t.id)); return; }
  const unsavedNew = dirty.filter((t) => !(t.requestId && t.collectionId)).length;
  const content = h('div', { class: 'form-col' },
    h('div', {}, `要关闭的标签页里有 ${dirty.length} 个未保存的修改，怎么处理？`),
    unsavedNew ? h('div', { class: 'hint' }, `其中 ${unsavedNew} 个新请求还没保存到集合，不保存会丢失。`) : null,
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn', onclick: closeModal }, '取消'),
      h('button', { class: 'btn', onclick: () => { closeModal(); list.forEach((t) => doCloseTab(t.id)); } }, '不保存，直接关'),
      h('button', { class: 'btn btn-primary', onclick: () => {
        closeModal();
        for (const t of list) {
          if (isTabDirty(t) && t.requestId && t.collectionId) {
            const col = db.collections.find((c) => c.id === t.collectionId);
            const req = col && findRequest(col.items, t.requestId);
            if (req) { Object.assign(req, recipeOf(t.draft)); req.id = t.requestId; }
          }
          doCloseTab(t.id);
        }
        scheduleSave();
        renderSidebar();
        renderTabs();
        renderWorkspace();
      } }, '保存并关闭'),
    ),
  );
  openModal('关闭多个标签页', content);
}

function openTabMenu(ev, tab) {
  const idx = state.tabs.findIndex((t) => t.id === tab.id);
  if (idx < 0) return;
  const others = state.tabs.filter((t) => t.id !== tab.id);
  const left = state.tabs.slice(0, idx);
  const right = state.tabs.slice(idx + 1);
  openContextMenu(ev, [
    { label: '关闭标签页', icon: CTX_ICONS.close, onclick: () => closeTab(tab.id) },
    {
      label: '批量关闭',
      icon: CTX_ICONS.batch,
      submenu: [
        { label: '关闭其他标签页', icon: CTX_ICONS.closeOthers, disabled: !others.length, onclick: () => closeTabsWithConfirm(others) },
        { label: '关闭左侧标签页', icon: CTX_ICONS.closeLeft, disabled: !left.length, onclick: () => closeTabsWithConfirm(left) },
        { label: '关闭右侧标签页', icon: CTX_ICONS.closeRight, disabled: !right.length, onclick: () => closeTabsWithConfirm(right) },
        { label: '关闭全部标签页', icon: CTX_ICONS.closeAll, onclick: () => closeTabsWithConfirm(state.tabs.slice()) },
      ],
    },
  ]);
}

function promptSaveBeforeClose(tab) {
  const title = tab.draft.name && tab.draft.name !== '未命名请求' ? tab.draft.name : (tab.draft.url || '新请求');
  const canDirectSave = !!(tab.requestId && tab.collectionId);
  const content = h('div', { class: 'form-col' },
    h('div', {}, '这个请求有未保存的修改，关闭前要保存吗？'),
    h('div', { class: 'hint' }, title),
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn', onclick: closeModal }, '取消'),
      h('button', { class: 'btn', onclick: () => { closeModal(); doCloseTab(tab.id); } }, '不保存'),
      h('button', { class: 'btn btn-primary', onclick: () => {
        closeModal();
        if (canDirectSave) {
          saveCurrent(tab);
          doCloseTab(tab.id);
        } else {
          openSaveModal(tab, () => doCloseTab(tab.id));
        }
      } }, '保存并关闭'),
    ),
  );
  openModal('未保存的修改', content);
}

function destroyMainWindow() {
  try {
    const win = window.__TAURI__ && window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow();
    if (!win) return;
    if (win.destroy) { win.destroy(); return; }
    if (win.close) win.close();
  } catch (e) { /* 关窗失败就不管了 */ }
}

function promptQuit() {
  const dirty = state.tabs.filter((t) => isTabDirty(t));
  const unsavedNew = dirty.filter((t) => !(t.requestId && t.collectionId)).length;
  const content = h('div', { class: 'form-col' },
    h('div', {}, `有 ${dirty.length} 个请求有未保存的修改，退出前要保存吗？`),
    unsavedNew ? h('div', { class: 'hint' }, `其中 ${unsavedNew} 个新请求还没保存到集合，直接退出会丢失。`) : null,
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn', onclick: closeModal }, '取消'),
      h('button', { class: 'btn', onclick: () => { closeModal(); destroyMainWindow(); } }, '不保存退出'),
      h('button', { class: 'btn btn-primary', onclick: () => {
        closeModal();
        const res = saveAllDirtyTabs();
        if (res.unsavedNew) toast(`已保存 ${res.saved} 个；${res.unsavedNew} 个新请求没有集合可保存`, 'err');
        destroyMainWindow();
      } }, '保存并退出'),
    ),
  );
  openModal('退出 Pulse', content);
}

/** 关窗（退出应用）前：有未保存修改就拦下来问 */
function wireCloseRequest() {
  try {
    const win = window.__TAURI__ && window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow && window.__TAURI__.window.getCurrentWindow();
    if (!win || !win.onCloseRequested) return;
    win.onCloseRequested((event) => {
      if (!anyDirtyTabs()) return;
      if (event && event.preventDefault) event.preventDefault();
      promptQuit();
    });
  } catch (e) { /* 老版本 / 测试环境没有该 API 就只靠标签页关闭提示 */ }
}

function renderTabs() {
  els.tabsBar.innerHTML = '';
  for (const tab of state.tabs) {
    const active = tab.id === state.activeTabId;
    if (tab.kind === 'col') {
      const col = db.collections.find((c) => c.id === tab.collectionId);
      if (!col) continue;
      els.tabsBar.append(
        h('div', {
          class: 'tab tab-col' + (active ? ' active' : ''),
          onclick: () => activateTab(tab.id),
          title: '集合 · ' + col.name,
          onmousedown: (e) => { if (e.button === 1) { e.preventDefault(); closeTab(tab.id); } },
          oncontextmenu: (e) => openTabMenu(e, tab),
        },
          h('span', { class: 'tab-ico' }, icon('collectionSmall')),
          h('span', { class: 'tab-name' }, col.name),
          h('span', { class: 'tab-dirty' }, ''),
          h('button', { class: 'icon-btn tab-close', onclick: (e) => { e.stopPropagation(); closeTab(tab.id); } }, '✕'),
        ),
      );
      continue;
    }
    els.tabsBar.append(
      h('div', {
        class: 'tab' + (active ? ' active' : ''),
        onclick: () => activateTab(tab.id),
        title: tab.draft.url || '',
        onmousedown: (e) => { if (e.button === 1) { e.preventDefault(); closeTab(tab.id); } },
        oncontextmenu: (e) => openTabMenu(e, tab),
      },
        methodBadge(tab.draft.method),
        h('span', { class: 'tab-name' }, tab.draft.name && tab.draft.name !== '未命名请求' ? tab.draft.name : (tab.draft.url || '新请求')),
        h('span', { class: 'tab-dirty' }, isTabDirty(tab) ? '●' : ''),
        h('button', { class: 'icon-btn tab-close', onclick: (e) => { e.stopPropagation(); closeTab(tab.id); } }, '✕'),
      ),
    );
  }
  els.tabsBar.append(h('button', { class: 'tab-add', title: '新建请求 (⌘T)', onclick: () => newTab() }, '＋'));
  renderCrumbs();
  renderStatusbar();
}

// ---------------------------------------------------------------- 工作区

function renderWorkspace() {
  if (state.rawCleanup) { state.rawCleanup(); state.rawCleanup = null; }
  state.rawGutterSync = null;
  const w = els.workspace;
  w.innerHTML = '';
  const tab = activeTab();
  if (!tab) {
    w.append(h('div', { class: 'empty-hint big' }, '还没有打开的请求，点上方 ＋ 新建一个请求'));
    return;
  }
  if (tab.kind === 'col') {
    w.append(renderCollectionView(tab));
    return;
  }
  if (!tab.draft || typeof tab.draft !== 'object') tab.draft = newRequest();
  w.append(
    renderRequestBar(tab),
    renderSubTabs(tab),
    h('div', { class: 'req-pane', id: 'req-pane' }, renderReqPaneContent(tab)),
    h('div', { class: 'resp-pane', id: 'resp-pane' }, renderResponse(tab)),
  );
}

/** 发送按钮（带 ▾ 菜单：发送 / 发送并保存返回值） */
function makeSendButton(tab) {
  const sendBtn = h('button', { class: 'btn btn-primary send-btn', title: '发送 (⌘/Ctrl + Enter)', onclick: () => sendActive() },
    tab.sending ? '发送中…' : '发送',
    tab.sending ? null : h('kbd', {}, '⌘↵'),
  );
  if (tab.sending) sendBtn.disabled = true;
  const caretBtn = h('button', { class: 'send-caret', title: '更多发送选项（发送并保存返回值）', disabled: !!tab.sending, onclick: (e) => {
    e.stopPropagation();
    const rect = caretBtn.getBoundingClientRect();
    openContextMenu({ preventDefault() {}, stopPropagation() {}, clientX: rect.left, clientY: rect.bottom + 4 }, [
      { label: '发送并保存返回值', onclick: () => sendActive({ saveExample: true }) },
      { label: '发送（不保存）', onclick: () => sendActive() },
    ]);
  } }, '▾');
  return h('div', { class: 'send-split' }, sendBtn, caretBtn);
}

/** 取 canvas 2d 上下文量文字宽度（jsdom 没实现 getContext，返回 null 走近似值） */
function measureCtx() {
  if (_hlCanvasCtx) return _hlCanvasCtx;
  if (typeof navigator !== 'undefined' && /jsdom|node\.js/i.test(String(navigator.userAgent || ''))) return null;
  try {
    _hlCanvasCtx = document.createElement('canvas').getContext('2d');
  } catch (e) {
    _hlCanvasCtx = null;
  }
  return _hlCanvasCtx || null;
}

/** 发送时由 Pulse 自动加上的请求头（Headers 页签里默认展示，跟实际发送一致） */
function autoHeadersOf(d) {
  const url = String(d.url || '').trim();
  const hasHost = /^(?:[a-zA-Z][\w+.-]*:)?\/\//.test(url);
  const userSet = new Set(
    (d.headers || [])
      .filter((h2) => h2 && h2.enabled !== false && (h2.key || '').trim())
      .map((h2) => String(h2.key).trim().toLowerCase()),
  );
  const out = [];
  const mode = d.bodyMode || 'none';
  let bodyPresent = false;
  let autoCt = null;
  if (mode === 'json') {
    bodyPresent = String(d.bodyText || '').trim() !== '';
    autoCt = 'application/json';
  } else if (mode === 'text') {
    bodyPresent = String(d.bodyText || '') !== '';
    const lang = d.rawLang && d.rawLang !== 'json' ? d.rawLang : 'text';
    autoCt = { javascript: 'application/javascript', html: 'text/html', xml: 'application/xml', text: 'text/plain' }[lang] || 'text/plain';
  } else if (mode === 'form') {
    bodyPresent = (d.bodyForm || []).some((p) => p && p.enabled !== false && (p.key || p.value));
    autoCt = 'application/x-www-form-urlencoded';
  } else if (mode === 'multipart') {
    bodyPresent = (d.bodyMultipart || []).some((p) => p && p.enabled !== false && p.key);
    autoCt = 'multipart/form-data; boundary=<calculated when request is sent>';
  } else if (mode === 'binary') {
    bodyPresent = !!(d.bodyFile && String(d.bodyFile).trim());
    autoCt = '<calculated when request is sent>';
  } else if (mode === 'graphql') {
    bodyPresent = true;
    autoCt = 'application/json';
  }
  if (bodyPresent && autoCt && !userSet.has('content-type')) out.push({ key: 'Content-Type', value: autoCt });
  if (bodyPresent) out.push({ key: 'Content-Length', value: '<calculated when request is sent>' });
  if (hasHost) out.push({ key: 'Host', value: '<calculated when request is sent>' });
  if (!userSet.has('user-agent')) out.push({ key: 'User-Agent', value: `Pulse/${APP_VERSION}` });
  if (!userSet.has('accept')) out.push({ key: 'Accept', value: '*/*' });
  if (!userSet.has('accept-encoding')) out.push({ key: 'Accept-Encoding', value: 'gzip, br' });
  return out;
}

function renderRequestBar(tab) {
  const d = tab.draft;

  const methodSel = h('select', { class: 'method-select method-' + String(d.method).toLowerCase(), title: '请求方法' },
    METHODS.map((m) => h('option', { value: m }, m)));
  methodSel.value = d.method;
  methodSel.addEventListener('change', () => {
    d.method = methodSel.value;
    methodSel.className = 'method-select method-' + d.method.toLowerCase();
    renderTabs();
  });

  // 变量作用域查找（Local > 环境 > 集合 > 全局，跟 activeVars 优先级一致）
  const findVarIn = (list, key) => {
    for (const v of list || []) {
      if (v && v.enabled !== false && v.key === key) return v;
    }
    return null;
  };
  const lookupUrlVar = (key) => {
    const lv = tab.localVars || {};
    if (Object.prototype.hasOwnProperty.call(lv, key)) return { value: String(lv[key] ?? ''), scope: 'Local', badge: 'L' };
    const env = (db.environments || []).find((e) => e.id === db.activeEnvId);
    const ev = env ? findVarIn(env.vars, key) : null;
    if (ev) return { value: String(ev.value ?? ''), scope: 'Environment', badge: 'E' };
    const col = (db.collections || []).find((c) => c.id === tab.collectionId);
    const cv = col ? findVarIn(col.variables, key) : null;
    if (cv) return { value: String(cv.value ?? ''), scope: 'Collection', badge: 'C' };
    const gv = findVarIn(db.globals, key);
    if (gv) return { value: String(gv.value ?? ''), scope: 'Global', badge: 'G' };
    return null;
  };
  const URL_VAR_RE = /\{\{\s*([^{}]*?)\s*\}\}/g;

  const urlHlIn = h('span', { class: 'url-hl-in' });
  const urlHl = h('div', { class: 'url-hl', 'aria-hidden': 'true' }, urlHlIn);
  const varPop = h('div', { class: 'url-var-pop', hidden: true });
  let varPopOpen = false;
  const hideVarPop = () => { varPop.hidden = true; varPopOpen = false; };

  const paintUrlHl = (text) => {
    if (!text) { urlHlIn.innerHTML = ''; return; }
    let html = '';
    let last = 0;
    URL_VAR_RE.lastIndex = 0;
    let m;
    while ((m = URL_VAR_RE.exec(text))) {
      html += escapeHtml(text.slice(last, m.index));
      const info = lookupUrlVar(m[1]);
      html += `<span class="url-var${info ? '' : ' unknown'}">${escapeHtml(m[0])}</span>`;
      last = m.index + m[0].length;
    }
    html += escapeHtml(text.slice(last));
    urlHlIn.innerHTML = html;
  };
  const syncUrlScroll = () => {
    urlHlIn.style.transform = `translateX(${-urlInput.scrollLeft}px)`;
  };

  const urlInput = h('input', {
    class: 'url-input',
    placeholder: '输入 URL，例如 https://api.example.com/users?page=1   （支持 {{变量}}）',
    spellcheck: 'false',
    autocomplete: 'off',
  });
  urlInput.value = d.url || '';
  paintUrlHl(urlInput.value);
  urlInput.addEventListener('input', () => {
    d.url = urlInput.value;
    d.params = urlParams(d.url);
    paintUrlHl(d.url);
    syncUrlScroll();
    hideVarPop();
    refreshSubtabs(tab);
  });
  urlInput.addEventListener('scroll', syncUrlScroll);
  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); sendActive(); }
    if (e.key === 'Escape') hideVarPop();
  });

  const urlWrap = h('div', { class: 'url-wrap' }, urlHl, urlInput, varPop);

  // 点击 URL 里的 {{变量}}：按等宽字体量像素定位到字符下标，弹出 Postman 风格变量卡片
  urlInput.addEventListener('click', (e) => {
    const text = urlInput.value;
    if (!text) return;
    const cs = getComputedStyle(urlInput);
    const mctx = measureCtx();
    if (mctx) mctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const padL = parseFloat(cs.paddingLeft || 0);
    const clickX = e.clientX - urlInput.getBoundingClientRect().left - padL + urlInput.scrollLeft;
    const approxW = 7.5;
    // 点击位置落在哪个变量 token 的像素区间里
    let hit = null;
    URL_VAR_RE.lastIndex = 0;
    let m;
    while ((m = URL_VAR_RE.exec(text))) {
      const sx = mctx ? mctx.measureText(text.slice(0, m.index)).width : m.index * approxW;
      const ex = mctx ? mctx.measureText(text.slice(0, m.index + m[0].length)).width : (m.index + m[0].length) * approxW;
      if (clickX >= sx - 2 && clickX <= ex + 2) { hit = { key: m[1], token: m[0], start: m.index, sx }; break; }
    }
    if (!hit) { hideVarPop(); return; }
    const info = lookupUrlVar(hit.key);
    varPop.innerHTML = '';
    const valBox = h('div', { class: 'url-var-val' + (info ? '' : ' missing') }, info ? info.value : '未定义');
    const listBox = h('div', { class: 'url-var-list', hidden: true });
    // 请求里用到的所有变量（URL 中的）
    const seen = new Set();
    URL_VAR_RE.lastIndex = 0;
    let mv;
    while ((mv = URL_VAR_RE.exec(text))) {
      if (seen.has(mv[1])) continue;
      seen.add(mv[1]);
      const inf = lookupUrlVar(mv[1]);
      listBox.append(h('div', { class: 'url-var-row' },
        h('span', { class: 'url-var-key' }, `{{${mv[1]}}}`),
        h('span', { class: 'url-var-rowval' }, inf ? inf.value : '未定义'),
        h('span', { class: 'url-scope-badge' + (inf ? '' : ' none') }, inf ? inf.badge : '?'),
      ));
    }
    const link = h('button', {
      class: 'url-var-link',
      onclick: (ev) => { ev.stopPropagation(); listBox.hidden = !listBox.hidden; },
    }, 'Variables in request →');
    varPop.append(
      valBox,
      h('div', { class: 'url-var-meta' },
        h('span', { class: 'url-scope-badge' + (info ? '' : ' none') }, info ? info.badge : '?'),
        h('span', { class: 'url-scope-name' }, info ? info.scope : '未找到变量'),
        h('span', { class: 'url-var-spacer' }),
        link,
      ),
      listBox,
    );
    varPop.hidden = false;
    varPopOpen = true;
    const maxLeft = Math.max(0, urlWrap.clientWidth - 340);
    varPop.style.left = Math.max(0, Math.min(hit.sx - urlInput.scrollLeft, maxLeft)) + 'px';
  });
  const onDocDown = (ev) => {
    if (!document.body.contains(urlInput)) { document.removeEventListener('mousedown', onDocDown, true); return; }
    if (varPopOpen && !varPop.contains(ev.target) && ev.target !== urlInput) hideVarPop();
  };
  document.addEventListener('mousedown', onDocDown, true);

  return h('div', { class: 'request-bar' },
    methodSel,
    h('div', { class: 'url-box' }, urlWrap),
    makeSendButton(tab),
    h('button', { class: 'btn btn-ghost code-btn', title: '生成代码 (cURL / JS / Python / Java / Go)', onclick: () => openCodeModal(tab) }, '代码'),
  );
}

function renderSubTabs(tab) {
  const d = tab.draft;
  const activeParams = (d.params || []).filter((p) => p.enabled !== false && (p.key || p.value)).length;
  const activeHeaders = (d.headers || []).filter((p) => p.enabled !== false && p.key).length
    + (tab.hideAutoHeaders ? 0 : autoHeadersOf(d).length);
  const defs = [
    ['params', 'Params' + (activeParams ? ` (${activeParams})` : '')],
    ['headers', 'Headers' + (activeHeaders ? ` (${activeHeaders})` : '')],
    ['body', 'Body' + (d.bodyMode !== 'none' ? ' ●' : '')],
    ['auth', 'Auth' + (d.auth && d.auth.type !== 'none' ? ' ●' : '')],
    ['scripts', '脚本' + ((d.preRequestScript && d.preRequestScript.trim()) || (d.testScript && d.testScript.trim()) ? ' ●' : '')],
  ];
  return h('div', { class: 'sub-tabs' },
    defs.map(([id, label]) =>
      h('button', {
        class: 'sub-tab' + (tab.subTab === id ? ' active' : ''),
        onclick: () => { tab.subTab = id; refreshSubtabs(tab); },
      }, label),
    ),
  );
}

function refreshSubtabs(tab) {
  state.rawGutterSync = null;
  if (state.rawCleanup) { state.rawCleanup(); state.rawCleanup = null; }
  const bar = els.workspace.querySelector('.sub-tabs');
  if (bar) bar.replaceWith(renderSubTabs(tab));
  const pane = document.getElementById('req-pane');
  if (pane) {
    pane.innerHTML = '';
    pane.append(renderReqPaneContent(tab));
  }
  updateTabDots();
}

function renderReqPaneContent(tab) {
  const d = tab.draft;
  if (tab.subTab === 'params') {
    return h('div', { class: 'pane-col' },
      h('div', { class: 'bd-title' }, 'Query Params'),
      renderKvPane(tab, 'params'),
    );
  }
  if (tab.subTab === 'headers') {
    return h('div', { class: 'pane-col' },
      h('div', { class: 'bd-title' }, 'Headers'),
      renderKvPane(tab, 'headers'),
    );
  }
  if (tab.subTab === 'body') return renderBodyPane(tab);
  if (tab.subTab === 'auth') return renderAuthPane(tab);
  if (tab.subTab === 'scripts') return renderScriptsPane(tab);
  return h('div');
}

function kvTable(list, opts = {}) {
  const wrap = h('div', { class: 'kv' });
  const redraw = () => {
    wrap.innerHTML = '';
    (list || []).forEach((row, idx) => wrap.append(kvRow(row, idx, list, redraw, opts)));
    wrap.append(
      h('button', {
        class: 'btn btn-ghost kv-add',
        onclick: () => {
          list.push({ key: '', value: '', enabled: true });
          redraw();
          const keys = wrap.querySelectorAll('.kv-key');
          if (keys.length) keys[keys.length - 1].focus();
        },
      }, '＋ 添加'),
    );
  };
  redraw();
  return wrap;
}

function kvRow(row, idx, list, redraw, opts) {
  const keyIn = h('input', {
    class: 'kv-key',
    placeholder: opts.placeholderKey || 'Key',
    spellcheck: 'false',
    oninput: (e) => { row.key = e.target.value; opts.onChange && opts.onChange(); },
  });
  keyIn.value = row.key || '';
  const valIn = h('input', {
    class: 'kv-val',
    placeholder: opts.placeholderValue || 'Value',
    spellcheck: 'false',
    oninput: (e) => { row.value = e.target.value; opts.onChange && opts.onChange(); },
  });
  valIn.value = row.value ?? '';
  const cb = h('input', { type: 'checkbox', class: 'kv-enable', title: '启用/停用' });
  cb.checked = row.enabled !== false;
  cb.addEventListener('change', () => { row.enabled = cb.checked; redraw(); opts.onChange && opts.onChange(); });
  return h('div', { class: 'kv-row' + (row.enabled === false ? ' kv-off' : '') },
    cb,
    keyIn,
    valIn,
    h('button', {
      class: 'icon-btn kv-del',
      title: '删除',
      onclick: () => { list.splice(idx, 1); redraw(); opts.onChange && opts.onChange(); },
    }, '✕'),
  );
}

function sun_reset_phantom(ph) {
  ph.key = '';
  ph.value = '';
  ph.description = '';
  ph.type = 'text';
  ph.filePath = '';
}

const HEADER_PRESETS = [
  ['Content-Type', 'application/json'],
  ['Content-Type', 'application/x-www-form-urlencoded'],
  ['Content-Type', 'application/xml'],
  ['Accept', 'application/json'],
  ['Accept', '*/*'],
  ['Authorization', 'Bearer '],
  ['X-Request-Id', ''],
];

/** Params / Headers 的表格（Key | Value | Description + Bulk Edit + Presets + ⋯，空行输入自动成行） */
// ---- Headers 自动补全（Postman 风格：Key 下拉常见请求头、Value 下拉常见取值）----
const COMMON_HEADER_NAMES = [
  'Accept', 'Accept-Charset', 'Accept-Encoding', 'Accept-Language', 'Accept-Datetime',
  'Access-Control-Request-Headers', 'Access-Control-Request-Method', 'Authorization',
  'Cache-Control', 'Connection', 'Content-Disposition', 'Content-Length', 'Content-Type',
  'Cookie', 'Date', 'Expect', 'Forwarded', 'From', 'Host', 'If-Match', 'If-Modified-Since',
  'If-None-Match', 'If-Range', 'If-Unmodified-Since', 'Max-Forwards', 'Origin', 'Pragma',
  'Prefer', 'Proxy-Authorization', 'Range', 'Referer', 'TE', 'Trailer', 'Transfer-Encoding',
  'Upgrade', 'User-Agent', 'Via', 'Warning',
];
const EXTRA_HEADER_NAMES = [
  'Accept-Ranges', 'Access-Control-Allow-Credentials', 'Access-Control-Allow-Headers',
  'Access-Control-Allow-Methods', 'Access-Control-Allow-Origin', 'Access-Control-Expose-Headers',
  'Access-Control-Max-Age', 'Content-Encoding', 'Content-Language', 'Content-Location',
  'Content-Range', 'Cookie2', 'DNT', 'Keep-Alive', 'Link', 'Proxy-Authenticate',
  'Retry-After', 'Server', 'Set-Cookie', 'Strict-Transport-Security', 'Vary', 'WWW-Authenticate',
  'X-Api-Key', 'X-Auth-Token', 'X-Correlation-Id', 'X-CSRF-Token', 'X-Forwarded-For',
  'X-Forwarded-Host', 'X-Forwarded-Proto', 'X-HTTP-Method-Override', 'X-Request-Id',
  'X-Requested-With', 'X-XSRF-Token',
];
const ALL_HEADER_NAMES = [...new Set([...COMMON_HEADER_NAMES, ...EXTRA_HEADER_NAMES])].sort((a, b) => a.localeCompare(b));

const HEADER_VALUE_PRESETS = {
  'content-type': [
    'application/atom+xml', 'application/ecmascript', 'application/json', 'application/vnd.api+json',
    'application/javascript', 'application/octet-stream', 'application/ogg', 'application/pdf',
    'application/x-www-form-urlencoded', 'application/xml', 'application/graphql',
    'multipart/form-data', 'text/plain', 'text/html', 'text/css', 'text/csv', 'text/xml',
    'image/png', 'image/jpeg', 'image/gif', 'image/svg+xml',
    'application/json; charset=utf-8', 'text/plain; charset=utf-8', 'text/html; charset=utf-8',
  ],
  'accept': ['*/*', 'application/json', 'application/xml', 'application/octet-stream', 'text/plain', 'text/html', 'text/css', 'text/javascript', 'image/png', 'image/jpeg'],
  'accept-encoding': ['gzip, deflate, br', 'gzip, deflate', 'gzip', 'deflate', 'br', 'zstd', 'identity', '*'],
  'accept-charset': ['utf-8', 'iso-8859-1', 'utf-8, iso-8859-1;q=0.5'],
  'accept-language': ['zh-CN', 'zh-CN,zh;q=0.9', 'en-US', 'en-US,en;q=0.9', 'zh-CN,zh;q=0.9,en;q=0.8', 'zh-TW', 'ja-JP'],
  'connection': ['keep-alive', 'close'],
  'cache-control': ['no-cache', 'no-store', 'no-transform', 'only-if-cached', 'max-age=0', 'max-age=3600', 'must-revalidate', 'public', 'private'],
  'authorization': ['Bearer ', 'Basic ', 'Digest '],
  'access-control-request-method': ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'],
  'x-requested-with': ['XMLHttpRequest'],
  'content-encoding': ['gzip', 'deflate', 'br', 'identity'],
  'pragma': ['no-cache'],
  'prefer': ['return=representation', 'return=minimal', 'respond-async'],
  'te': ['trailers', 'gzip', 'deflate'],
  'upgrade': ['websocket', 'h2c'],
  'dnt': ['1'],
  'x-http-method-override': ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
};

function headerNameSuggestions(q) {
  const needle = String(q || '').trim().toLowerCase();
  const commonSet = new Set(COMMON_HEADER_NAMES);
  return ALL_HEADER_NAMES
    .filter((v) => !needle || v.toLowerCase().includes(needle))
    .map((v) => ({ value: v, common: commonSet.has(v) }))
    .sort((a, b) => Number(b.common) - Number(a.common) || a.value.localeCompare(b.value))
    .slice(0, 60);
}

function headerValueSuggestions(key, q) {
  const list = HEADER_VALUE_PRESETS[String(key || '').trim().toLowerCase()] || [];
  const needle = String(q || '').trim().toLowerCase();
  if (!list.length) return [];
  const hit = list.filter((v) => !needle || v.toLowerCase().startsWith(needle));
  // 当前值不是常见取值的开头时（比如手填的数字），仍然给出全部常见取值供选择
  return (hit.length ? hit : list).map((v) => ({ value: v }));
}

let suggestBox = null;
function closeSuggest() {
  if (suggestBox) {
    suggestBox.remove();
    suggestBox = null;
  }
}
function attachSuggest(inp, getItems, onChosen) {
  let items = [];
  let active = -1;
  const choose = (idx) => {
    const it = items[idx];
    if (!it) return;
    closeSuggest();
    inp.value = it.value;
    const Ev = (inp.ownerDocument && inp.ownerDocument.defaultView && inp.ownerDocument.defaultView.Event) || Event;
    inp.dispatchEvent(new Ev('input', { bubbles: true }));
    if (onChosen) onChosen(it.value);
  };
  const paint = () => {
    if (!suggestBox) return;
    suggestBox.innerHTML = '';
    items.forEach((it, i) => {
      const rowEl = h('div', {
        class: 'hd-item' + (i === active ? ' active' : '') + (it.common ? ' common' : ''),
      }, it.value);
      rowEl.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        choose(i);
      });
      suggestBox.append(rowEl);
    });
    const actEl = suggestBox.children[active];
    if (actEl && actEl.scrollIntoView) actEl.scrollIntoView({ block: 'nearest' });
  };
  const open = () => {
    items = getItems(inp.value) || [];
    if (!items.length) {
      closeSuggest();
      return;
    }
    closeSuggest();
    active = -1;
    suggestBox = h('div', { class: 'hd-suggest' });
    suggestBox._owner = inp;
    document.body.append(suggestBox);
    const r = inp.getBoundingClientRect();
    suggestBox.style.left = `${Math.max(4, r.left)}px`;
    suggestBox.style.top = `${r.bottom + 2}px`;
    suggestBox.style.minWidth = `${Math.max(240, r.width)}px`;
    paint();
  };
  inp.addEventListener('input', open);
  inp.addEventListener('focus', () => { if (!String(inp.value || '').trim()) open(); });
  inp.addEventListener('blur', () => {
    setTimeout(() => { if (suggestBox && suggestBox._owner === inp) closeSuggest(); }, 120);
  });
  inp.addEventListener('keydown', (e) => {
    if (!suggestBox) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      active = Math.min(items.length - 1, active + 1);
      paint();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      active = Math.max(0, active - 1);
      paint();
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      if (active >= 0) {
        e.preventDefault();
        choose(active);
      }
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      closeSuggest();
    }
  });
  return { open, close: () => { if (suggestBox && suggestBox._owner === inp) closeSuggest(); } };
}
document.addEventListener('mousedown', (ev) => {
  if (suggestBox && !suggestBox.contains(ev.target)) closeSuggest();
}, true);
window.addEventListener('scroll', (ev) => {
  if (suggestBox && ev.target !== suggestBox) closeSuggest();
}, true);

function renderKvPane(tab, mode) {
  const d = tab.draft;
  const isParams = mode === 'params';
  const listKey = isParams ? 'params' : 'headers';
  if (!Array.isArray(d[listKey])) d[listKey] = [];
  const list = d[listKey];
  const phantom = { key: '', value: '', description: '' };
  let menuOpen = false;
  const wrap = h('div', { class: 'bd-table bd-kv kv' });

  const syncCounts = () => {
    const bar = els.workspace.querySelector('.sub-tabs');
    if (bar) bar.replaceWith(renderSubTabs(tab));
  };
  const syncUrl = () => {
    if (!isParams) { syncCounts(); return; }
    d.url = applyParams(d.url, d.params);
    const input = els.workspace.querySelector('.url-input');
    if (input) input.value = d.url;
    syncCounts();
  };

  const redraw = () => {
    wrap.innerHTML = '';
    const bulk = isParams ? !!tab.bulkParams : !!tab.bulkHeaders;

    const presets = isParams ? null : (() => {
      const sel = h('select', { class: 'bd-presets', title: '常用请求头' },
        h('option', { value: '' }, 'Presets'),
        HEADER_PRESETS.map(([k, v], idx) => h('option', { value: String(idx) }, v ? `${k}: ${v}` : k)));
      sel.value = '';
      sel.addEventListener('click', (e) => e.stopPropagation());
      sel.addEventListener('change', () => {
        const p = HEADER_PRESETS[Number(sel.value)];
        if (!p) return;
        const [k, v] = p;
        const exist = list.find((r) => (r.key || '').toLowerCase() === k.toLowerCase());
        if (exist) { exist.value = v; exist.enabled = true; } else list.push({ key: k, value: v, description: '', enabled: true });
        sel.value = '';
        redraw();
        syncUrl();
      });
      return sel;
    })();

    const autoToggle = isParams ? null : h('button', {
      class: 'btn btn-ghost bd-auto-toggle',
      title: '自动生成的请求头（Content-Type / Content-Length / Host / User-Agent / Accept / Accept-Encoding）由 Pulse 发送时补上',
      onclick: (e) => {
        e.stopPropagation();
        tab.hideAutoHeaders = !tab.hideAutoHeaders;
        redraw();
        syncCounts();
      },
    }, tab.hideAutoHeaders ? '显示自动生成的请求头' : '隐藏自动生成的请求头');
    const tools = h('div', { class: 'bd-tools' },
      autoToggle,
      h('button', { class: 'btn btn-ghost bd-bulk', title: '批量编辑（文本）', onclick: (e) => {
        e.stopPropagation();
        if (isParams) tab.bulkParams = !bulk; else tab.bulkHeaders = !bulk;
        redraw();
      } }, bulk ? '表格编辑' : 'Bulk Edit'),
      presets,
      h('button', { class: 'btn btn-ghost bd-more', title: '更多', onclick: (e) => {
        e.stopPropagation();
        menuOpen = !menuOpen;
        redraw();
      } }, '⋯'),
    );

    wrap.append(
      h('div', { class: 'bd-head' },
        h('span', { class: 'bd-h' }, 'Key'),
        h('span', { class: 'bd-h' }, 'Value'),
        h('span', { class: 'bd-h' }, 'Description'),
        h('span', {}),
        tools,
        menuOpen ? h('div', { class: 'bd-menu' },
          h('button', { class: 'bd-menu-item', onclick: (e) => {
            e.stopPropagation();
            list.length = 0;
            sun_reset_phantom(phantom);
            menuOpen = false;
            redraw();
            syncUrl();
          } }, '清空全部'),
          h('button', { class: 'bd-menu-item', onclick: (e) => {
            e.stopPropagation();
            for (let idx = list.length - 1; idx >= 0; idx -= 1) {
              if (!(list[idx].key || '').trim() && !(list[idx].value || '').trim()) list.splice(idx, 1);
            }
            menuOpen = false;
            redraw();
            syncUrl();
          } }, '删除空行'),
        ) : null,
      ),
    );

    if (bulk) {
      const ta = h('textarea', { class: 'body-textarea bd-bulk-ta', spellcheck: 'false', placeholder: '每行一个：Key: Value（# 开头是注释）' });
      ta.value = list.filter((x) => x.enabled !== false && (x.key || x.value)).map((x) => `${x.key || ''}: ${x.value ?? ''}`).join('\n');
      ta.addEventListener('input', () => {
        const rows = [];
        for (const line of ta.value.split(/\r?\n/)) {
          const t = line.trim();
          if (!t || t.startsWith('#')) continue;
          const i2 = t.indexOf(':');
          if (i2 <= 0) { rows.push({ key: t, value: '', enabled: true }); continue; }
          rows.push({ key: t.slice(0, i2).trim(), value: t.slice(i2 + 1).trim(), enabled: true });
        }
        list.length = 0;
        list.push(...rows);
        if (isParams) {
          d.url = applyParams(d.url, d.params);
          const input = els.workspace.querySelector('.url-input');
          if (input) input.value = d.url;
        }
        syncCounts();
      });
      wrap.append(ta);
      return;
    }

    const mkRow = (row, idx) => {
      const keyIn = h('input', { class: 'bd-in kv-key', 'data-field': 'key', placeholder: 'Key', spellcheck: 'false' });
      keyIn.value = row.key || '';
      keyIn.addEventListener('input', () => { row.key = keyIn.value; syncUrl(); });
      const valIn = h('input', { class: 'bd-in kv-val', 'data-field': 'value', placeholder: 'Value', spellcheck: 'false' });
      valIn.value = row.value ?? '';
      valIn.addEventListener('input', () => { row.value = valIn.value; syncUrl(); });
      const descIn = h('input', { class: 'bd-in', 'data-field': 'description', placeholder: 'Description', spellcheck: 'false' });
      descIn.value = row.description || '';
      descIn.addEventListener('input', () => { row.description = descIn.value; });
      if (!isParams) {
        let valSug = null;
        attachSuggest(keyIn, headerNameSuggestions, () => {
          // 选完 Key 直接跳到 Value（空值会弹该头的常见取值）
          valIn.focus();
          if (valSug) valSug.open();
        });
        valSug = attachSuggest(valIn, (q) => headerValueSuggestions(keyIn.value || row.key, q));
      }
      return h('div', { class: 'bd-row kv-row' + (row.enabled === false ? ' kv-off' : '') },
        keyIn, valIn, descIn,
        h('button', { class: 'icon-btn bd-del', title: '删除', onclick: () => { list.splice(idx, 1); redraw(); syncUrl(); } }, '✕'),
      );
    };
    // 自动生成的请求头排在上面（跟 Postman 一样），用户自己加的行在下面、紧跟末尾空行
    if (!isParams && !tab.hideAutoHeaders) {
      for (const ah of autoHeadersOf(d)) {
        wrap.append(h('div', { class: 'bd-row auto-row', title: '发送时自动生成' },
          h('div', { class: 'bd-auto-cell auto-key' }, ah.key),
          h('div', { class: 'bd-auto-cell auto-val' }, ah.value),
          h('div', { class: 'bd-auto-cell' }, ''),
          h('div', { class: 'bd-auto-cell auto-info' }, 'ⓘ'),
        ));
      }
    }
    list.forEach((row, idx) => wrap.append(mkRow(row, idx)));

    // 末尾空行：一输入自动成行
    const commitPhantom = (focusField) => {
      const has = (phantom.key || '').trim() || (phantom.value || '').trim() || (phantom.description || '').trim();
      if (!has) return;
      list.push({ key: phantom.key || '', value: phantom.value || '', description: phantom.description || '', enabled: true });
      sun_reset_phantom(phantom);
      redraw();
      syncUrl();
      const rows = wrap.querySelectorAll('.bd-row:not(.bd-ph)');
      const last = rows[rows.length - 1];
      if (last && focusField) {
        const t = last.querySelector(`[data-field="${focusField}"]`);
        if (t) t.focus();
      }
    };
    const phField = (field) => {
      const inp = h('input', {
        class: 'bd-in',
        'data-field': field,
        placeholder: field === 'key' ? 'Key' : field === 'value' ? 'Value' : 'Description',
        spellcheck: 'false',
      });
      inp.value = phantom[field] || '';
      inp.addEventListener('input', () => { phantom[field] = inp.value; commitPhantom(field); });
      if (!isParams) {
        if (field === 'key') attachSuggest(inp, headerNameSuggestions);
        else if (field === 'value') attachSuggest(inp, (q) => headerValueSuggestions(phantom.key || '', q));
      }
      return inp;
    };
    wrap.append(h('div', { class: 'bd-row bd-ph' }, phField('key'), phField('value'), phField('description'), h('span', {})));
  };

  redraw();
  return wrap;
}

const RAW_LANGS = [
  ['text', 'Text'],
  ['javascript', 'JavaScript'],
  ['json', 'JSON'],
  ['html', 'HTML'],
  ['xml', 'XML'],
];

function rawLangOf(d) {
  if (d.bodyMode === 'json') return 'json';
  if (d.bodyMode === 'text') return d.rawLang && d.rawLang !== 'json' ? d.rawLang : 'text';
  return d.rawLang || 'json';
}

function bodyUiMode(d) {
  if (d.bodyMode === 'json' || d.bodyMode === 'text') return 'raw';
  return d.bodyMode || 'none';
}

function renderBodyPane(tab) {
  const d = tab.draft;
  if (!d.rawLang) d.rawLang = rawLangOf(d);
  const opts = [
    ['none', 'none'],
    ['multipart', 'form-data'],
    ['form', 'x-www-form-urlencoded'],
    ['raw', 'raw'],
    ['binary', 'binary'],
    ['graphql', 'GraphQL'],
  ];
  const cur = bodyUiMode(d);
  const modeRow = h('div', { class: 'body-radio-row' },
    opts.map(([id, label]) => {
      const radio = h('input', { type: 'radio', name: 'pulse-body-mode', value: id });
      radio.checked = cur === id;
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        if (id === 'raw') {
          const lang = d.rawLang || 'json';
          d.rawLang = lang;
          d.bodyMode = lang === 'json' ? 'json' : 'text';
        } else {
          d.bodyMode = id;
        }
        refreshSubtabs(tab);
      });
      return h('label', { class: 'body-radio' + (cur === id ? ' active' : '') }, radio, h('span', {}, label));
    }),
  );
  const wrap = h('div', { class: 'body-pane' }, modeRow);
  if (cur === 'raw') {
    // Postman 排列：类型单选 + JSON 下拉放同一行，工具按钮在右，下面直接是编辑框
    const rawParts = renderRawPane(tab);
    modeRow.append(rawParts.toolbar);
    wrap.append(rawParts.editor);
  } else if (cur === 'graphql') wrap.append(renderGraphqlPane(tab));
  else if (cur === 'form' || cur === 'multipart') wrap.append(renderBodyFormPane(tab, cur));
  else if (cur === 'binary') wrap.append(renderBinaryPane(tab));
  else wrap.append(h('div', { class: 'body-none-hint' }, '这个请求没有 body'));
  return wrap;
}

const rafFn = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 16));

function rawMirrorEl() {
  let m = document.getElementById('raw-mirror');
  if (!m) {
    m = h('div', { id: 'raw-mirror', class: 'raw-mirror', 'aria-hidden': 'true' });
    document.body.append(m);
  }
  return m;
}

const RAW_HL_MAX = 5000000; // 高亮上限放宽到 5MB（Postman 一样大 JSON 也保持高亮），超出才静默降级
const RAW_WRAP_MAX_LINES = 2000;
const RAW_WRAP_MAX_CHARS = 60000; // 超过 6 万字符自动改为不换行：WKWebView 给 18 万字符的长行做自动折行排版非常慢，输入会延迟

/** raw 编辑器：行号 gutter + JSON 高亮 overlay + 换行 / 不换行切换 + Beautify（超大内容自动降级保流畅） */
// ---- 虚拟滚动编辑器（大文本 raw JSON 用）----
// 只渲染可视区域的行与字符窗口，全文留在 JS 字符串里；像 Postman 的 Monaco 一样，18 万字符输入不再触发整篇排版。
const VED_MIN_CHARS = 20000;
const VED_LINE_H = 21;
const VED_PAD_TOP = 10;
const VED_PAD_BOTTOM = 16;
const VED_GUTTER_W = 46;
let _vedCharW = 0;
function vedCharWidth() {
  if (_vedCharW) return _vedCharW;
  // jsdom 没有 canvas 实现，直接按 Menlo 12.5px 的近似字符宽
  if (typeof navigator !== 'undefined' && /jsdom|node\.js/i.test(String(navigator.userAgent || ''))) {
    _vedCharW = 7.6;
    return _vedCharW;
  }
  try {
    const ctx = measureCtx();
    if (ctx) {
      ctx.font = '12.5px Menlo, ui-monospace, monospace';
      const w = ctx.measureText('MMMMMMMMMM').width / 10;
      if (w > 2 && w < 20) { _vedCharW = w; return w; }
    }
  } catch (e) { /* ignore */ }
  _vedCharW = 7.6;
  return _vedCharW;
}

function renderRawVirtualPane(tab) {
  const d = tab.draft;
  const lang = rawLangOf(d) || 'json';
  const charW = vedCharWidth();
  const LH = VED_LINE_H;
  const padTop = VED_PAD_TOP;
  const gutterW = VED_GUTTER_W;

  let text = String(d.bodyText || '');
  let lines = [];
  let lineStarts = [];
  let maxLineLen = 0;
  let caret = 0;
  let anchor = 0;
  let composing = false;
  let composeText = '';
  let rafId = 0;
  let undoStack = [];
  let redoStack = [];
  let lastEditKind = '';
  let lastEditAt = 0;

  const el = h('div', { class: 'ved raw-editor' });
  const scrollEl = h('div', { class: 'ved-scroll' });
  const spacer = h('div', { class: 'ved-spacer' });
  scrollEl.append(spacer);
  const rowsEl = h('div', { class: 'ved-rows', 'aria-hidden': 'true' });
  const ime = h('textarea', { class: 'ved-ime', spellcheck: 'false', autocomplete: 'off' });
  ime.setAttribute('wrap', 'off');
  el.append(scrollEl, rowsEl, ime);

  const hintEl = h('span', { class: 'raw-big-hint' });
  const langSel = h('select', { class: 'raw-lang-select', title: 'raw 的内容类型（决定自动带的 Content-Type）' },
    RAW_LANGS.map(([v2, l]) => h('option', { value: v2 }, l)));
  langSel.value = lang;
  langSel.addEventListener('change', () => {
    d.rawLang = langSel.value;
    d.bodyMode = d.rawLang === 'json' ? 'json' : 'text';
    refreshSubtabs(tab);
  });
  const wrapBtn = h('button', { class: 'chip raw-wrap-btn disabled', disabled: true, title: '内容太大，暂不支持折行（保持不换行以保证流畅）' }, '换行：不可用');
  const beautify = () => {
    try {
      d.bodyText = JSON.stringify(parseJsonc(text), null, 2);
      toast('已美化');
      refreshSubtabs(tab);
    } catch (e) { toast('JSON 格式有误: ' + e.message, 'err'); }
  };

  const rebuildLayout = () => {
    lines = text.split('\n');
    lineStarts = new Array(lines.length);
    let off = 0;
    let ml = 0;
    for (let i = 0; i < lines.length; i += 1) {
      lineStarts[i] = off;
      off += lines[i].length + 1;
      if (lines[i].length > ml) ml = lines[i].length;
    }
    maxLineLen = ml;
    const viewW = scrollEl.clientWidth || 800;
    const viewH = scrollEl.clientHeight || 320;
    const contentH = padTop + lines.length * LH + VED_PAD_BOTTOM;
    spacer.style.height = `${Math.max(contentH, viewH)}px`;
    spacer.style.width = `${Math.max(gutterW + maxLineLen * charW + 40, viewW)}px`;
    hintEl.textContent = `内容较大（${lines.length} 行），已改为不换行显示（虚拟滚动，只渲染可见区域）`;
  };

  const offsetToLineCol = (off) => {
    const o = Math.max(0, Math.min(text.length, off));
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= o) lo = mid; else hi = mid - 1;
    }
    const line = lo;
    const col = Math.min(lines[line].length, o - lineStarts[line]);
    return { line, col };
  };
  const lineColToOffset = (line, col) => {
    const li = Math.max(0, Math.min(lines.length - 1, line));
    const c = Math.max(0, Math.min(lines[li].length, col));
    return lineStarts[li] + c;
  };

  const selStart = () => Math.min(anchor, caret);
  const selEnd = () => Math.max(anchor, caret);

  const applyEdit = (newText, newCaret, kind) => {
    const now = Date.now();
    if (!(kind === lastEditKind && now - lastEditAt < 600 && undoStack.length)) {
      undoStack.push({ text, caret, anchor });
      if (undoStack.length > 80) undoStack.shift();
      redoStack = [];
    }
    lastEditKind = kind;
    lastEditAt = now;
    text = newText;
    d.bodyText = text;
    rebuildLayout();
    if (text.length < VED_MIN_CHARS / 2) {
      // 删回到小内容了：切回普通 textarea 编辑器
      refreshSubtabs(tab);
      return;
    }
    caret = Math.max(0, Math.min(text.length, newCaret));
    anchor = caret;
    ensureCaretVisible();
    render();
  };

  const replaceSelection = (ins, kind) => {
    const s = selStart();
    const e = selEnd();
    const next = text.slice(0, s) + ins + text.slice(e);
    applyEdit(next, s + ins.length, kind || 'type');
  };

  const undo = () => {
    if (!undoStack.length) return;
    redoStack.push({ text, caret, anchor });
    const snap = undoStack.pop();
    text = snap.text;
    d.bodyText = text;
    rebuildLayout();
    caret = Math.min(snap.caret, text.length);
    anchor = Math.min(snap.anchor, text.length);
    lastEditKind = '';
    ensureCaretVisible();
    render();
  };
  const redo = () => {
    if (!redoStack.length) return;
    undoStack.push({ text, caret, anchor });
    const snap = redoStack.pop();
    text = snap.text;
    d.bodyText = text;
    rebuildLayout();
    caret = Math.min(snap.caret, text.length);
    anchor = Math.min(snap.anchor, text.length);
    lastEditKind = '';
    ensureCaretVisible();
    render();
  };

  const render = () => {
    rafId = 0;
    const viewW = scrollEl.clientWidth || 800;
    const viewH = scrollEl.clientHeight || 320;
    const st = scrollEl.scrollTop;
    const sl = scrollEl.scrollLeft;
    const first = Math.max(0, Math.floor((st - padTop) / LH));
    const last = Math.min(lines.length - 1, Math.floor((st - padTop + viewH) / LH) + 1);
    const parts = [];
    const focused = document.activeElement === ime;
    for (let li = first; li <= last; li += 1) {
      const line = lines[li];
      const y = padTop + li * LH - st;
      parts.push(`<div class="ved-ln" style="top:${y}px;width:${gutterW}px">${li + 1}</div>`);
      const len = line.length;
      const c0 = Math.max(0, Math.floor(sl / charW) - 2);
      const c1 = Math.min(len, c0 + Math.ceil((viewW - gutterW) / charW) + 8);
      if (len > 0 && c1 > c0) {
        const slice = line.slice(c0, c1);
        const x = gutterW + c0 * charW - sl;
        parts.push(`<div class="ved-line" style="top:${y}px;left:${gutterW}px;width:${Math.max(0, viewW - gutterW)}px"><span class="ved-txt" style="left:${x - gutterW}px">${highlightJson(slice)}</span></div>`);
      }
    }
    // 选区
    if (anchor !== caret) {
      const sa = offsetToLineCol(selStart());
      const sb = offsetToLineCol(selEnd());
      for (let li = sa.line; li <= sb.line && li <= last; li += 1) {
        if (li < first) continue;
        const segA = li === sa.line ? sa.col : 0;
        const segB = li === sb.line ? sb.col : lines[li].length;
        if (segB <= segA) continue;
        const x0 = gutterW + segA * charW - sl;
        const x1 = gutterW + segB * charW - sl;
        const cx0 = Math.max(gutterW, x0);
        const cx1 = Math.min(viewW, x1);
        if (cx1 > cx0) {
          parts.push(`<div class="ved-sel" style="top:${padTop + li * LH - st}px;left:${cx0}px;width:${cx1 - cx0}px;height:${LH}px"></div>`);
        }
      }
    }
    // 光标 / 输入法候选
    const lc = offsetToLineCol(caret);
    const cy = padTop + lc.line * LH - st;
    const cx = gutterW + lc.col * charW - sl;
    if (cy >= -LH && cy <= viewH) {
      if (focused && !composing) {
        parts.push(`<div class="ved-caret" style="top:${cy}px;left:${cx}px;height:${LH}px"></div>`);
      }
      if (composing && composeText) {
        parts.push(`<div class="ved-compose" style="top:${cy}px;left:${cx}px;height:${LH}px">${escapeHtml(composeText)}</div>`);
      }
    }
    rowsEl.innerHTML = parts.join('');
    ime.style.left = `${Math.max(0, Math.min(viewW - 2, cx))}px`;
    ime.style.top = `${Math.max(0, Math.min(viewH - LH, cy))}px`;
  };

  const scheduleRender = () => {
    if (rafId) return;
    rafId = rafFn(() => { if (rafId) { rafId = 0; render(); } });
  };

  const ensureCaretVisible = () => {
    const lc = offsetToLineCol(caret);
    const y = padTop + lc.line * LH;
    const x = gutterW + lc.col * charW;
    const viewW = scrollEl.clientWidth || 800;
    const viewH = scrollEl.clientHeight || 320;
    const st = scrollEl.scrollTop;
    const sl = scrollEl.scrollLeft;
    let nst = st;
    let nsl = sl;
    if (y < st + padTop) nst = Math.max(0, y - padTop);
    else if (y + LH > st + viewH - 2) nst = y + LH - viewH + 6;
    if (x < sl + gutterW + 4) nsl = Math.max(0, x - gutterW - 8);
    else if (x > sl + viewW - 12) nsl = x - viewW + 40;
    if (nst !== st) scrollEl.scrollTop = nst;
    if (nsl !== sl) scrollEl.scrollLeft = nsl;
  };

  const moveCaret = (nextCaret, extend) => {
    caret = Math.max(0, Math.min(text.length, nextCaret));
    if (!extend) anchor = caret;
    ensureCaretVisible();
    render();
  };

  const deleteBack = () => {
    if (anchor !== caret) { replaceSelection('', 'del'); return; }
    if (caret <= 0) return;
    applyEdit(text.slice(0, caret - 1) + text.slice(caret), caret - 1, 'del');
  };
  const deleteForward = () => {
    if (anchor !== caret) { replaceSelection('', 'del'); return; }
    if (caret >= text.length) return;
    applyEdit(text.slice(0, caret) + text.slice(caret + 1), caret, 'del');
  };

  // ---- 输入（隐藏 textarea 承接键盘 / IME / 剪贴板）----
  ime.addEventListener('keydown', (e) => {
    if (e.isComposing || composing) return;
    const meta = e.metaKey || e.ctrlKey;
    const key = e.key;
    if (meta) {
      const k = key.toLowerCase();
      if (k === 'a') {
        e.preventDefault();
        anchor = 0;
        caret = text.length;
        ensureCaretVisible();
        render();
      } else if (k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      } else if (k === 'b' || k === 'i' || k === 'u') {
        // ignore formatting shortcuts
      }
      return;
    }
    const extend = e.shiftKey;
    if (key === 'ArrowLeft') {
      e.preventDefault();
      if (!extend && anchor !== caret) moveCaret(selStart(), false);
      else moveCaret(caret - 1, extend);
      return;
    }
    if (key === 'ArrowRight') {
      e.preventDefault();
      if (!extend && anchor !== caret) moveCaret(selEnd(), false);
      else moveCaret(caret + 1, extend);
      return;
    }
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      e.preventDefault();
      const lc = offsetToLineCol(caret);
      const viewH = scrollEl.clientHeight || 320;
      const step = e.altKey || e.metaKey ? 1 : 1;
      const li = Math.max(0, Math.min(lines.length - 1, lc.line + (key === 'ArrowUp' ? -step : step)));
      moveCaret(lineColToOffset(li, lc.col), extend);
      return;
    }
    if (key === 'PageUp' || key === 'PageDown') {
      e.preventDefault();
      const lc = offsetToLineCol(caret);
      const page = Math.max(1, Math.floor((scrollEl.clientHeight || 320) / LH) - 1);
      const li = Math.max(0, Math.min(lines.length - 1, lc.line + (key === 'PageUp' ? -page : page)));
      moveCaret(lineColToOffset(li, lc.col), extend);
      return;
    }
    if (key === 'Home' || key === 'End') {
      e.preventDefault();
      const lc = offsetToLineCol(caret);
      moveCaret(lineColToOffset(lc.line, key === 'Home' ? 0 : lines[lc.line].length), extend);
      return;
    }
    if (key === 'Backspace') { e.preventDefault(); deleteBack(); return; }
    if (key === 'Delete') { e.preventDefault(); deleteForward(); return; }
    if (key === 'Enter') { e.preventDefault(); replaceSelection('\n', 'newline'); return; }
    if (key === 'Tab') { e.preventDefault(); replaceSelection('  ', 'tab'); return; }
    if (!e.altKey && key.length === 1) {
      e.preventDefault();
      replaceSelection(key, 'type');
    }
  });
  ime.addEventListener('input', () => {
    if (composing) return;
    const v = ime.value;
    if (v) {
      ime.value = '';
      replaceSelection(v, 'type');
    }
  });
  ime.addEventListener('compositionstart', () => { composing = true; composeText = ''; render(); });
  ime.addEventListener('compositionupdate', (ev) => { composeText = ev.data || ''; render(); });
  ime.addEventListener('compositionend', (ev) => {
    composing = false;
    const t = ev.data || '';
    composeText = '';
    ime.value = '';
    if (t) replaceSelection(t, 'type');
    render();
  });
  ime.addEventListener('paste', (ev) => {
    ev.preventDefault();
    const t = ((ev.clipboardData || window.clipboardData) || { getData: () => '' }).getData('text/plain') || '';
    if (t) replaceSelection(t, 'paste');
  });
  ime.addEventListener('copy', (ev) => {
    if (anchor === caret) return;
    if (ev.clipboardData) ev.clipboardData.setData('text/plain', text.slice(selStart(), selEnd()));
    ev.preventDefault();
  });
  ime.addEventListener('cut', (ev) => {
    if (anchor === caret) return;
    if (ev.clipboardData) ev.clipboardData.setData('text/plain', text.slice(selStart(), selEnd()));
    ev.preventDefault();
    replaceSelection('', 'cut');
  });
  ime.addEventListener('focus', () => { el.classList.add('ved-focused'); render(); });
  ime.addEventListener('blur', () => { el.classList.remove('ved-focused'); render(); });

  // ---- 鼠标：定位光标 / 拖选 / 双击选词 ----
  let dragSel = false;
  const posToCaret = (ev, extend) => {
    const rect = el.getBoundingClientRect();
    const x = ev.clientX - rect.left - gutterW + scrollEl.scrollLeft;
    const y = ev.clientY - rect.top - padTop + scrollEl.scrollTop;
    const li = Math.max(0, Math.min(lines.length - 1, Math.floor(y / LH)));
    const col = Math.max(0, Math.min(lines[li].length, Math.round(x / charW)));
    caret = lineColToOffset(li, col);
    if (!extend) anchor = caret;
    render();
  };
  el.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0) return;
    const rect = el.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    if (x >= scrollEl.clientWidth || y >= scrollEl.clientHeight) return; // 点在滚动条上
    ev.preventDefault();
    ime.focus();
    posToCaret(ev, ev.shiftKey);
    dragSel = true;
    const onMove = (mv) => { if (dragSel) posToCaret(mv, true); };
    const onUp = () => {
      dragSel = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  });
  el.addEventListener('dblclick', (ev) => {
    posToCaret(ev, false);
    const lc = offsetToLineCol(caret);
    const line = lines[lc.line];
    let a = lc.col;
    let b = lc.col;
    const isWord = (ch) => /[A-Za-z0-9_$]/.test(ch);
    while (a > 0 && isWord(line[a - 1])) a -= 1;
    while (b < line.length && isWord(line[b])) b += 1;
    anchor = lineColToOffset(lc.line, a);
    caret = lineColToOffset(lc.line, b);
    render();
  });

  scrollEl.addEventListener('scroll', () => scheduleRender());

  text = String(d.bodyText || '');
  rebuildLayout();
  if (typeof ResizeObserver !== 'undefined') {
    let lastW = -1;
    let lastH = -1;
    const ro = new ResizeObserver(() => {
      const w2 = el.clientWidth;
      const h2 = el.clientHeight;
      if (w2 !== lastW || h2 !== lastH) {
        lastW = w2;
        lastH = h2;
        rebuildLayout();
        render();
      }
    });
    ro.observe(el);
    state.rawCleanup = () => { try { ro.disconnect(); } catch (e) { /* ignore */ } };
  }
  render();

  return {
    toolbar: h('div', { class: 'raw-toolbar' },
      langSel,
      hintEl,
      wrapBtn,
      h('button', { class: 'btn btn-ghost raw-beautify', title: '格式化（Beautify）', onclick: beautify }, 'Beautify'),
    ),
    editor: el,
  };
}

function renderRawPane(tab) {
  const d = tab.draft;
  const lang = rawLangOf(d);
  const wrapped = state.rawWrap !== false;
  // 大文本（>2 万字符）用虚拟滚动编辑器，避免每次输入把整篇文本重新排版（Postman 同款思路）
  if (lang === 'json' && String(d.bodyText || '').length > VED_MIN_CHARS) {
    return renderRawVirtualPane(tab);
  }

  const ta = h('textarea', {
    class: 'raw-textarea',
    spellcheck: 'false',
    placeholder: lang === 'json' ? '{\n  "key": "value"\n}' : '请求体…',
  });
  ta.value = d.bodyText || '';

  const hlCode = h('code');
  const hlPre = h('pre', { class: 'raw-hl', 'aria-hidden': 'true' });
  hlPre.append(hlCode);

  const gutterIn = h('div', { class: 'raw-gutter-in' });
  const gutter = h('div', { class: 'raw-gutter' }, gutterIn);
  const hintEl = h('span', { class: 'raw-big-hint' });
  const editor = h('div', { class: 'raw-editor' });

  const syncScroll = () => {
    hlPre.scrollTop = ta.scrollTop;
    hlPre.scrollLeft = ta.scrollLeft;
    gutterIn.style.transform = `translateY(${-ta.scrollTop}px)`;
  };

  // 行号：不换行时用一个 pre 文本（超快）；换行时（行数有限）只把「可能折行的长行」丢给镜像层量高度
  const RAW_LINE_H = 21;
  const RAW_CHAR_W = 7.6;
  const syncNumbers = (useWrap, lines) => {
    if (!useWrap) {
      const out = [];
      for (let i2 = 1; i2 <= lines.length; i2 += 1) out.push(i2);
      gutterIn.textContent = out.join('\n') + '\n';
      gutterIn.style.height = '';
      return;
    }
    const cs = window.getComputedStyle(ta);
    // 还没挂到页面上时 clientWidth 是 0：先按 640 估算，等 ResizeObserver 拿到真实宽度再重算
    const cw = ta.clientWidth >= 60 ? ta.clientWidth : 640;
    const w = Math.max(60, cw - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0));
    const capacity = Math.max(8, Math.floor((w / RAW_CHAR_W) * 0.92));
    // 按字符数解析估算每行折成几行（不再用镜像 DOM 量高度：180KB 的单行镜像测量每次输入都会卡死）
    const out = [];
    for (let i2 = 0; i2 < lines.length; i2 += 1) {
      const line = lines[i2];
      const len = line.length;
      let rows2 = 1;
      if (len > capacity) {
        let cjk = 0;
        for (let k = 0; k < len; k += 1) {
          if (line.charCodeAt(k) > 0x2e7f) cjk += 1;
        }
        rows2 = Math.max(1, Math.ceil((len + cjk) / capacity));
      }
      out.push(`<div class="raw-ln" style="height:${rows2 * RAW_LINE_H}px">${i2 + 1}</div>`);
    }
    gutterIn.innerHTML = out.join('');
  };

  const BIG_HL_DEFER = 60000; // 大文本输入时走轻量路径（只显示纯文本），停手后再做完整高亮/行号
  let hlTimer = 0;
  const paint = (opts) => {
    const typing = !!(opts && opts.typing);
    const text = ta.value;
    const lines = text.split('\n');
    const canHl = lang === 'json' && text.length <= RAW_HL_MAX;
    const wrapOk = lines.length <= RAW_WRAP_MAX_LINES && text.length <= RAW_WRAP_MAX_CHARS;
    const useWrap = wrapped && wrapOk;

    editor.classList.toggle('wrapped', useWrap);
    ta.classList.toggle('wrapped', useWrap);
    hlPre.classList.toggle('wrapped', useWrap);
    if (hlTimer) {
      clearTimeout(hlTimer);
      hlTimer = 0;
    }
    if (typing && text.length > BIG_HL_DEFER) {
      // 大文本输入中：只关掉高亮层让 textarea 直接显字；
      // 不读布局（clientWidth/scrollTop/getComputedStyle 会强制整篇 reflow）、不重写高亮与行号，
      // 停手 240ms 后再做一次完整排版 + 高亮
      editor.classList.remove('has-hl');
      editor.classList.add('hl-pending');
      hlTimer = setTimeout(() => {
        hlTimer = 0;
        paint();
      }, 240);
      return;
    }

    editor.classList.remove('hl-pending');
    editor.classList.toggle('has-hl', canHl);
    if (canHl) hlCode.innerHTML = highlightJson(text) + '\n';
    else if (hlCode.innerHTML) hlCode.innerHTML = '';

    syncNumbers(useWrap, lines);
    syncScroll();

    // 降级提示（只提示换行降级；高亮不再因内容大而关闭/提示）
    const notes = [];
    if (wrapped && !wrapOk) notes.push(`内容较大（${lines.length} 行），已改为不换行显示`);
    hintEl.textContent = notes.join('；');
    wrapBtn.disabled = !wrapOk;
    wrapBtn.classList.toggle('disabled', !wrapOk);
    wrapBtn.textContent = wrapOk ? (wrapped ? '换行：开' : '换行：关') : '换行：不可用';
    wrapBtn.title = wrapOk
      ? (wrapped ? '当前：长行自动折行（点一下改成不换行，横向滚动）' : '当前：不换行（点一下改成自动换行）')
      : '内容太大，暂不支持折行（保持不换行以保证流畅）';
  };

  let rafId = 0;
  let pendingTyping = false;
  const schedule = (typing) => {
    pendingTyping = pendingTyping || !!typing;
    if (rafId) return;
    rafId = rafFn(() => {
      rafId = 0;
      const ty = pendingTyping;
      pendingTyping = false;
      paint({ typing: ty });
    });
  };

  ta.addEventListener('input', () => {
    d.bodyText = ta.value;
    if (lang === 'json' && ta.value.length > VED_MIN_CHARS) {
      if (hlTimer) { clearTimeout(hlTimer); hlTimer = 0; }
      refreshSubtabs(tab);
      return;
    }
    schedule(true);
  });
  ta.addEventListener('scroll', syncScroll);

  const langSel = h('select', { class: 'raw-lang-select', title: 'raw 的内容类型（决定自动带的 Content-Type）' },
    RAW_LANGS.map(([v2, l]) => h('option', { value: v2 }, l)));
  langSel.value = lang;
  langSel.addEventListener('change', () => {
    d.rawLang = langSel.value;
    d.bodyMode = d.rawLang === 'json' ? 'json' : 'text';
    refreshSubtabs(tab);
  });

  const wrapBtn = h('button', {
    class: 'chip raw-wrap-btn' + (wrapped ? ' active' : ''),
    onclick: () => {
      if (wrapBtn.disabled) return;
      state.rawWrap = !wrapped;
      refreshSubtabs(tab);
      const t2 = document.querySelector('.raw-textarea');
      if (t2) t2.focus();
    },
  }, wrapped ? '换行：开' : '换行：关');

  const beautify = () => {
    const l = rawLangOf(d);
    const text = ta.value || '';
    if (!text.trim()) return;
    if (l === 'json') {
      try {
        d.bodyText = JSON.stringify(parseJsonc(text), null, 2);
        ta.value = d.bodyText;
        paint();
        toast('已美化');
      } catch (e) { toast('JSON 格式有误: ' + e.message, 'err'); }
    } else if (l === 'xml' || l === 'html') {
      d.bodyText = formatXml(text);
      ta.value = d.bodyText;
      paint();
      toast('已美化');
    } else {
      toast('当前类型不支持美化（JSON / XML / HTML 可以）', 'err');
    }
  };

  editor.append(gutter, h('div', { class: 'raw-code-wrap' }, hlPre, ta));
  // 同步画一次（宽度还没确定时按 640 估算，代价很小）；挂进 DOM 后由 ResizeObserver 按真实宽度重算行号
  paint();
  state.rawGutterSync = () => { if (state.rawWrap !== false) { const t3 = ta.value; const lines = t3.split('\n'); if (lines.length <= RAW_WRAP_MAX_LINES && t3.length <= RAW_WRAP_MAX_CHARS) syncNumbers(true, lines); } };
  const prevCleanup = state.rawCleanup;
  state.rawCleanup = () => { if (prevCleanup) prevCleanup(); if (hlTimer) { clearTimeout(hlTimer); hlTimer = 0; } };
  let lastW = -1;
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      const wNow = ta.clientWidth;
      if (wNow > 0 && wNow !== lastW) { lastW = wNow; paint(); }
    });
    ro.observe(editor);
    state.rawCleanup = () => { try { ro.disconnect(); } catch (e) { /* ignore */ } };
  }

  return {
    toolbar: h('div', { class: 'raw-toolbar' },
      langSel,
      hintEl,
      wrapBtn,
      h('button', { class: 'btn btn-ghost raw-beautify', title: '格式化（Beautify）', onclick: beautify }, 'Beautify'),
    ),
    editor,
  };
}

function renderGraphqlPane(tab) {
  const d = tab.draft;
  const qTa = h('textarea', {
    class: 'gql-textarea', spellcheck: 'false',
    placeholder: 'query Users($page: Int) {\n  users(page: $page) { id name }\n}',
    oninput: (e) => { d.graphqlQuery = e.target.value; },
  });
  qTa.value = d.graphqlQuery || '';
  const vTa = h('textarea', {
    class: 'gql-textarea', spellcheck: 'false',
    placeholder: '{ "page": 1 }',
    oninput: (e) => { d.graphqlVariables = e.target.value; },
  });
  vTa.value = d.graphqlVariables || '';
  return h('div', { class: 'gql-grid' },
    h('div', { class: 'gql-col' }, h('div', { class: 'gql-col-head' }, 'QUERY'), qTa),
    h('div', { class: 'gql-col' }, h('div', { class: 'gql-col-head' }, 'GRAPHQL VARIABLES'), vTa),
  );
}

/** form-data / x-www-form-urlencoded 的表格式编辑（Key | 类型? | Value | Description + Bulk Edit） */
function renderBodyFormPane(tab, kind) {
  const d = tab.draft;
  const isMp = kind === 'multipart';
  const listKey = isMp ? 'bodyMultipart' : 'bodyForm';
  if (!Array.isArray(d[listKey])) d[listKey] = [];
  const list = d[listKey];
  const wrap = h('div', { class: 'bd-table' });
  // 末尾空行的状态（跨 redraw 保留：切换类型/勾文件时不丢）
  const phantom = { key: '', value: '', description: '', type: 'text', filePath: '' };

  const redraw = () => {
    wrap.innerHTML = '';
    const bulk = !!tab.bulkBody;
    const heads = isMp
      ? [h('span', { class: 'bd-h' }, 'Key'), h('span', {}), h('span', { class: 'bd-h' }, 'Value'), h('span', { class: 'bd-h' }, 'Description')]
      : [h('span', { class: 'bd-h' }, 'Key'), h('span', { class: 'bd-h' }, 'Value'), h('span', { class: 'bd-h' }, 'Description')];
    wrap.append(h('div', { class: 'bd-head' + (isMp ? ' bd-mp' : '') },
      ...heads,
      h('button', {
        class: 'btn btn-ghost bd-bulk',
        title: '批量编辑（文本）',
        onclick: () => { tab.bulkBody = !bulk; redraw(); },
      }, bulk ? '表格编辑' : 'Bulk Edit'),
    ));

    if (bulk) {
      const ta = h('textarea', {
        class: 'body-textarea bd-bulk-ta',
        spellcheck: 'false',
        placeholder: isMp ? '每行一个：字段名: 值（文件写 字段名: @/path/to/file）' : '每行一个：字段名: 值',
      });
      ta.value = list.filter((x) => x.enabled !== false)
        .map((x) => `${x.key || ''}: ${isMp && x.type === 'file' ? '@' + (x.filePath || '') : (x.value || '')}`)
        .join('\n');
      ta.addEventListener('input', () => {
        const rows = [];
        for (const line of ta.value.split(/\r?\n/)) {
          const t = line.trim();
          if (!t) continue;
          const i = t.indexOf(':');
          const k = i > 0 ? t.slice(0, i).trim() : t;
          const v = i > 0 ? t.slice(i + 1).trim() : '';
          if (isMp && v.startsWith('@')) rows.push({ key: k, value: '', type: 'file', filePath: v.slice(1), description: '', enabled: true });
          else rows.push({ key: k, value: v, type: 'text', filePath: '', description: '', enabled: true });
        }
        list.length = 0;
        list.push(...rows);
      });
      wrap.append(ta);
      return;
    }

    const mkRow = (row, idx) => {
      const keyIn = h('input', { class: 'bd-in', 'data-field': 'key', placeholder: 'Key', spellcheck: 'false' });
      keyIn.value = row.key || '';
      keyIn.addEventListener('input', () => { row.key = keyIn.value; });
      const descIn = h('input', { class: 'bd-in', 'data-field': 'description', placeholder: 'Description', spellcheck: 'false' });
      descIn.value = row.description || '';
      descIn.addEventListener('input', () => { row.description = descIn.value; });

      let typeCell = null;
      let valEl;
      if (isMp) {
        typeCell = h('select', { class: 'bd-type', title: '字段类型' },
          h('option', { value: 'text' }, 'Text'), h('option', { value: 'file' }, 'File'));
        typeCell.value = row.type === 'file' ? 'file' : 'text';
        typeCell.addEventListener('change', () => { row.type = typeCell.value; redraw(); });
        if (row.type === 'file') {
          const pick = async () => {
            const p = await api.openAnyFile();
            if (p) { row.filePath = p; redraw(); }
          };
          const fileBtn = h('button', {
            class: 'bd-file-btn' + (row.filePath ? ' has-file' : ''),
            title: row.filePath || '点击选择要上传的文件',
            onclick: pick,
          }, row.filePath ? String(row.filePath).split(/[\\/]/).pop() : '选择文件…');
          valEl = h('div', { class: 'bd-file-cell' },
            fileBtn,
            row.filePath ? h('button', { class: 'bd-file-clear', title: '清除已选文件', onclick: () => { row.filePath = ''; redraw(); } }, '✕') : null,
          );
        } else {
          valEl = h('input', { class: 'bd-in', 'data-field': 'value', placeholder: 'Value', spellcheck: 'false' });
          valEl.value = row.value || '';
          valEl.addEventListener('input', () => { row.value = valEl.value; });
        }
      } else {
        valEl = h('input', { class: 'bd-in', 'data-field': 'value', placeholder: 'Value', spellcheck: 'false' });
        valEl.value = row.value || '';
        valEl.addEventListener('input', () => { row.value = valEl.value; });
      }

      const cells = isMp ? [keyIn, typeCell, valEl, descIn] : [keyIn, valEl, descIn];
      return h('div', { class: 'bd-row' + (isMp ? ' bd-mp' : '') },
        ...cells,
        h('button', { class: 'icon-btn bd-del', title: '删除', onclick: () => { list.splice(idx, 1); redraw(); } }, '✕'),
      );
    };

    list.forEach((row, idx) => wrap.append(mkRow(row, idx)));

    // 末尾空行：类型可以原地切 File，一输入内容 / 选了文件就变成正式的一行
    const commitPhantom = (focusField) => {
      const has = (phantom.key || '').trim() || (phantom.value || '').trim() || (phantom.description || '').trim()
        || (isMp && phantom.type === 'file' && phantom.filePath);
      if (!has) return;
      list.push(isMp
        ? { key: phantom.key || '', value: phantom.value || '', description: phantom.description || '', type: phantom.type, filePath: phantom.filePath || '', enabled: true }
        : { key: phantom.key || '', value: phantom.value || '', description: phantom.description || '', enabled: true });
      sun_reset_phantom(phantom);
      redraw();
      const rows = wrap.querySelectorAll('.bd-row:not(.bd-ph)');
      if (focusField && rows.length) {
        const last = rows[rows.length - 1];
        const t = last.querySelector(`[data-field="${focusField}"]`);
        if (t) t.focus();
      }
    };
    const phField = (field) => {
      const inp = h('input', {
        class: 'bd-in',
        'data-field': field,
        placeholder: field === 'key' ? 'Key' : field === 'value' ? 'Value' : 'Description',
        spellcheck: 'false',
      });
      inp.value = phantom[field] || '';
      inp.addEventListener('input', () => { phantom[field] = inp.value; commitPhantom(field); });
      return inp;
    };
    let phType = null;
    if (isMp) {
      phType = h('select', { class: 'bd-type', title: '字段类型' },
        h('option', { value: 'text' }, 'Text'), h('option', { value: 'file' }, 'File'));
      phType.value = phantom.type;
      phType.addEventListener('change', () => { phantom.type = phType.value; redraw(); });
    }
    let phValEl;
    if (isMp && phantom.type === 'file') {
      phValEl = h('div', { class: 'bd-file-cell' },
        h('button', {
          class: 'bd-file-btn' + (phantom.filePath ? ' has-file' : ''),
          title: phantom.filePath || '点击选择要上传的文件',
          onclick: async () => {
            const p = await api.openAnyFile();
            if (p) { phantom.filePath = p; commitPhantom((phantom.key || '').trim() ? null : 'key'); }
          },
        }, phantom.filePath ? String(phantom.filePath).split(/[\\/]/).pop() : '选择文件…'),
        phantom.filePath ? h('button', { class: 'bd-file-clear', title: '清除已选文件', onclick: () => { phantom.filePath = ''; redraw(); } }, '✕') : null,
      );
    } else {
      phValEl = phField('value');
    }
    const phCells = isMp
      ? [phField('key'), phType, phValEl, phField('description')]
      : [phField('key'), phField('value'), phField('description')];
    wrap.append(h('div', { class: 'bd-row bd-ph' + (isMp ? ' bd-mp' : '') }, ...phCells, h('span', {})));
  };

  redraw();
  return wrap;
}

function renderBinaryPane(tab) {
  const d = tab.draft;
  const label = d.bodyFile ? String(d.bodyFile).split(/[\\/]/).pop() : 'Select file';
  return h('div', { class: 'body-pane' },
    h('div', { class: 'field-row' },
      h('button', {
        class: 'file-pick-btn',
        title: d.bodyFile || '选择要发送的文件',
        onclick: async () => {
          const p = await api.openAnyFile();
          if (p) { d.bodyFile = p; refreshSubtabs(tab); }
        },
      }, label),
      d.bodyFile ? h('button', { class: 'btn btn-ghost', onclick: () => { d.bodyFile = ''; refreshSubtabs(tab); } }, '清除') : null,
    ),
    d.bodyFile ? h('div', { class: 'hint' }, d.bodyFile) : null,
    h('div', { class: 'hint' }, '把文件原始字节作为请求体发送（Content-Type 按后缀自动推断，也可在 Headers 里手动指定）'),
  );
}

function renderAuthPane(tab) {
  const a = tab.draft.auth || { type: 'none' };
  tab.draft.auth = a;
  const wrap = h('div', { class: 'auth-pane' });
  const sel = h('select', { class: 'auth-type' },
    [['inherit', '继承集合'], ['none', '无'], ['bearer', 'Bearer Token'], ['basic', 'Basic 认证'], ['digest', 'Digest 认证'], ['apikey', 'API Key'], ['oauth2', 'OAuth2 客户端凭证']].map(([v, l]) => h('option', { value: v }, l)));
  sel.value = a.type || 'none';
  sel.addEventListener('change', () => { a.type = sel.value; refreshSubtabs(tab); });
  wrap.append(h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '认证方式'), sel));

  if (a.type === 'inherit') {
    const col = tab.collectionId ? db.collections.find((c) => c.id === tab.collectionId) : null;
    const colAuth = col && col.auth;
    const desc = !col
      ? '还没保存到集合 → 等同「无」'
      : !colAuth || !colAuth.type || colAuth.type === 'none'
        ? `集合「${col.name}」没有设置默认认证 → 等同「无」（可在集合 ⚙ 里设置）`
        : `将使用集合「${col.name}」的认证方式：${colAuth.type}`;
    wrap.append(h('div', { class: 'hint' }, desc));
  } else if (a.type === 'bearer') {
    const inp = h('input', { class: 'text-input', placeholder: 'Token（不需要手写 Bearer 前缀）', spellcheck: 'false', oninput: (e) => { a.token = e.target.value; } });
    inp.value = a.token || '';
    wrap.append(h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, 'Token'), inp));
    wrap.append(h('div', { class: 'hint' }, '发送时自动加请求头：Authorization: Bearer <token>'));
  } else if (a.type === 'basic') {
    const u = h('input', { class: 'text-input', placeholder: '用户名', spellcheck: 'false', oninput: (e) => { a.username = e.target.value; } });
    u.value = a.username || '';
    const p = h('input', { class: 'text-input', placeholder: '密码', type: 'password', oninput: (e) => { a.password = e.target.value; } });
    p.value = a.password || '';
    wrap.append(
      h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '用户名'), u),
      h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '密码'), p),
      h('div', { class: 'hint' }, '发送时自动加请求头：Authorization: Basic base64(user:pass)'),
    );
  } else if (a.type === 'digest') {
    const u = h('input', { class: 'text-input', placeholder: '用户名', spellcheck: 'false', oninput: (e) => { a.username = e.target.value; } });
    u.value = a.username || '';
    const p = h('input', { class: 'text-input', placeholder: '密码', type: 'password', oninput: (e) => { a.password = e.target.value; } });
    p.value = a.password || '';
    wrap.append(
      h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '用户名'), u),
      h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '密码'), p),
      h('div', { class: 'hint' }, '先发一次无鉴权请求，收到 401 的 WWW-Authenticate 挑战后自动按 MD5 挑战-响应重发（支持 qop=auth / 无 qop）。'),
    );
  } else if (a.type === 'apikey') {
    k_init(a);
    const k = h('input', { class: 'text-input', placeholder: 'Key 名称（如 X-API-Key）', spellcheck: 'false', oninput: (e) => { a.apiKey.key = e.target.value; } });
    k.value = a.apiKey.key || '';
    const v = h('input', { class: 'text-input', placeholder: 'Key 值', spellcheck: 'false', oninput: (e) => { a.apiKey.value = e.target.value; } });
    v.value = a.apiKey.value || '';
    const where = h('select', { class: 'text-input' }, h('option', { value: 'header' }, 'Header'), h('option', { value: 'query' }, 'Query 参数'));
    where.value = a.apiKey.placement || 'header';
    where.addEventListener('change', () => { a.apiKey.placement = where.value; });
    wrap.append(
      h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, 'Key'), k),
      h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, 'Value'), v),
      h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '位置'), where),
    );
  } else if (a.type === 'oauth2') {
    if (!a.oauth2) a.oauth2 = { mode: 'client_credentials', tokenUrl: '', authUrl: '', clientId: '', clientSecret: '', scope: '', redirectUri: 'http://127.0.0.1:18365/callback', accessToken: '', expiresAt: 0 };
    const o = a.oauth2;
    if (!o.mode) o.mode = 'client_credentials';
    if (!o.redirectUri) o.redirectUri = 'http://127.0.0.1:18365/callback';
    const mk = (label, key, ph, type) => {
      const inp = h('input', { class: 'text-input', placeholder: ph, spellcheck: 'false', type: type || 'text', oninput: (e) => { o[key] = e.target.value; } });
      inp.value = o[key] || '';
      return h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, label), inp);
    };
    const modeSel = h('select', { class: 'text-input' },
      h('option', { value: 'client_credentials' }, '客户端凭证 (client_credentials)'),
      h('option', { value: 'authcode' }, '授权码 (authorization_code)'));
    modeSel.value = o.mode;
    modeSel.addEventListener('change', () => { o.mode = modeSel.value; refreshSubtabs(tab); });

    const vs = () => activeVars(tab.collectionId);
    const tokenArgs = () => ({
      tokenUrl: interpolate(o.tokenUrl || '', vs()),
      clientId: interpolate(o.clientId || '', vs()),
      clientSecret: interpolate(o.clientSecret || '', vs()),
      scope: interpolate(o.scope || '', vs()),
      timeoutMs: Number(db.settings.timeoutMs) || 60000,
      verifyTls: db.settings.verifyTls !== false,
    });
    const applyTok = (tok) => {
      if (tok && tok.ok && tok.accessToken) {
        o.accessToken = tok.accessToken;
        o.expiresAt = tok.expiresIn ? Date.now() + tok.expiresIn * 1000 : 0;
        toast('已取到 Token');
        refreshSubtabs(tab);
        return true;
      }
      toast('取 Token 失败: ' + ((tok && tok.error) || '未知错误'), 'err');
      return false;
    };
    const clearBtn = h('button', { class: 'btn btn-ghost', onclick: () => { o.accessToken = ''; o.expiresAt = 0; refreshSubtabs(tab); toast('已清空 Token'); } }, '清空 Token');

    const stateText = o.accessToken
      ? '已有 Token' + (o.expiresAt ? '，到期时间 ' + new Date(o.expiresAt).toLocaleString() : '') + '（发送请求时直接用它）'
      : o.mode === 'authcode'
        ? '尚无 Token：点「浏览器授权」走一遍授权码流程；发送请求不会自动授权'
        : '尚无 Token；发送请求时会自动先取 Token';

    wrap.append(
      h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '授权方式'), modeSel),
      o.mode === 'authcode' ? mk('Auth URL', 'authUrl', 'https://auth.example.com/oauth/authorize') : null,
      mk('Token URL', 'tokenUrl', 'https://auth.example.com/oauth/token'),
      mk('Client ID', 'clientId', 'client_id'),
      mk('Client Secret', 'clientSecret', 'client_secret', 'password'),
      mk('Scope', 'scope', 'scope（可空）'),
      o.mode === 'authcode' ? mk('Redirect URI', 'redirectUri', 'http://127.0.0.1:18365/callback') : null,
      o.mode === 'authcode'
        ? h('div', { class: 'field-row' },
            h('button', { class: 'btn', onclick: async () => {
              const v = vs();
              const authUrl = interpolate(o.authUrl || '', v);
              if (!authUrl) { toast('请先填 Auth URL', 'err'); return; }
              const q = [
                ['response_type', 'code'],
                ['client_id', interpolate(o.clientId || '', v)],
                ['redirect_uri', interpolate(o.redirectUri || '', v)],
                o.scope ? ['scope', interpolate(o.scope, v)] : null,
              ].filter(Boolean).map(([k, val]) => `${encodeURIComponent(k)}=${encodeURIComponent(val)}`).join('&');
              const fullUrl = authUrl + (authUrl.includes('?') ? '&' : '?') + q;
              const r = await api.oauth2AuthCode({ authorizeUrl: fullUrl, redirectUri: interpolate(o.redirectUri || '', v), timeoutMs: 180000 });
              if (!r || !r.ok) { toast('授权失败: ' + ((r && r.error) || ''), 'err'); return; }
              const tok = await api.oauth2Token({ ...tokenArgs(), grantType: 'authorization_code', code: r.code, redirectUri: interpolate(o.redirectUri || '', v) });
              applyTok(tok);
            } }, '浏览器授权…'),
            clearBtn,
          )
        : h('div', { class: 'field-row' },
            h('button', { class: 'btn', onclick: async () => { applyTok(await api.oauth2Token(tokenArgs())); } }, '立即获取 Token'),
            clearBtn,
          ),
      h('div', { class: 'hint' }, stateText),
      o.mode === 'authcode' ? h('div', { class: 'hint' }, '授权码流程：用系统浏览器打开 Auth URL，Pulse 在 Redirect URI 的本地端口等回调；拿到 code 再用 Token URL 换 Token。Redirect URI 必须是 http://127.0.0.1:端口/路径，且已在 OAuth 应用里登记。') : null,
    );
  } else {
    wrap.append(h('div', { class: 'hint' }, '不添加认证头'));
  }
  return wrap;
}

function k_init(a) {
  if (!a.apiKey) a.apiKey = { key: '', value: '', placement: 'header' };
}

function renderScriptsPane(tab) {
  const d = tab.draft;
  if (d.preRequestScript == null) d.preRequestScript = '';
  if (d.testScript == null) d.testScript = '';
  const pre = h('textarea', {
    class: 'body-textarea script-ta', spellcheck: 'false',
    placeholder: '// 请求发送前执行：改请求头 / 设置变量\n// pm.environment.set("token", "abc");\n// pm.request.headers.upsert({ key: "X-Trace", value: "123" });',
    oninput: (e) => { d.preRequestScript = e.target.value; },
  });
  pre.value = d.preRequestScript || '';
  const post = h('textarea', {
    class: 'body-textarea script-ta', spellcheck: 'false',
    placeholder: '// 响应回来后执行：写断言\n// pm.test("状态码 200", () => pm.response.to.have.status(200));\n// pm.test("返回 success", () => pm.expect(pm.response.json().code).to.eql(0));',
    oninput: (e) => { d.testScript = e.target.value; },
  });
  post.value = d.testScript || '';

  const insert = (ta, snippet) => { ta.value = (ta.value ? ta.value + '\n' : '') + snippet; ta.dispatchEvent(new Event('input', { bubbles: true })); };

  return h('div', { class: 'scripts-pane' },
    h('div', { class: 'script-head' },
      h('span', { class: 'script-label' }, '请求前脚本 (Pre-request)'),
      h('span', { class: 'script-snippets' },
        h('button', { class: 'chip', onclick: () => insert(pre, 'pm.environment.set("ts", String(Date.now()));') }, '设置变量'),
        h('button', { class: 'chip', onclick: () => insert(pre, 'pm.request.headers.upsert({ key: "X-Request-Id", value: pm.variables.replaceIn("{{$guid}}") });') }, '加请求头'),
      ),
    ),
    pre,
    h('div', { class: 'script-head' },
      h('span', { class: 'script-label' }, '测试脚本 / 断言 (Tests)'),
      h('span', { class: 'script-snippets' },
        h('button', { class: 'chip', onclick: () => insert(post, 'pm.test("状态码 200", () => pm.response.to.have.status(200));') }, '状态码 200'),
        h('button', { class: 'chip', onclick: () => insert(post, 'pm.test("响应时间 < 2000ms", () => pm.expect(pm.response.responseTime).to.be.below(2000));') }, '耗时'),
        h('button', { class: 'chip', onclick: () => insert(post, 'const data = pm.response.json();\npm.test("字段存在", () => pm.expect(data).to.have.property("id"));') }, '取 JSON 断言'),
        h('button', { class: 'chip', onclick: () => insert(post, 'pm.test("把 token 存进环境变量", () => { const d = pm.response.json(); pm.environment.set("token", d.token); });') }, '存变量'),
      ),
    ),
    post,
    h('div', { class: 'hint' }, '在请求前脚本 / 测试脚本里都有 pm 对象，可用：pm.response.json() / text() / pm.expect() / pm.test() / pm.environment.set() / pm.collectionVariables.set() / pm.globals.set() / pm.variables.get() / pm.request.headers.upsert() / pm.sendRequest()；支持 async/await。集合和文件夹上的脚本会按 集合 → 文件夹 → 请求 顺序依次执行。'),
  );
}

// ---------------------------------------------------------------- 发送

async function sendActive(opts = {}) {
  const tab = activeTab();
  if (!tab || tab.kind === 'col' || tab.sending) return;
  const d = tab.draft || (tab.draft = newRequest());
  if (!(d.url || '').trim()) { toast('请先填写 URL', 'err'); return; }

  tab.sending = true;
  tab.clearError = null;
  const split0 = els.workspace.querySelector('.send-split');
  if (split0) split0.replaceWith(makeSendButton(tab));
  const pane = document.getElementById('resp-pane');
  if (pane) { pane.innerHTML = ''; pane.append(h('div', { class: 'resp-wait' }, '⏳ 请求发送中…')); }

  const out = await runOne({
    draft: d,
    collectionId: tab.collectionId,
    requestId: tab.requestId,
    localVars: tab.localVars || (tab.localVars = {}),
    requestName: d.name,
  });

  tab.sending = false;
  tab.lastBuilt = out.built || null;
  if (out.aborted) {
    tab.response = { ok: false, status: 0, statusText: '', durationMs: 0, sizeBytes: 0, headers: [], bodyText: '', bodyBase64: '', isText: true, contentType: '', finalUrl: '', error: out.error || '请求未发出' };
    tab.testResults = [];
    tab.scriptLogs = out.logs || [];
  } else {
    tab.response = out.response;
    tab.testResults = out.testResults || [];
    tab.scriptLogs = out.logs || [];
  }
  tab.respTab = (tab.testResults && tab.testResults.length) ? 'tests' : 'body';
  tab.pretty = true;

  const resp = tab.response;
  const recUrl = out.built ? out.built.url : (d.url || '');
  db.history.unshift({
    id: uid(),
    ts: Date.now(),
    method: d.method,
    url: recUrl,
    status: resp.status,
    ok: resp.ok,
    durationMs: resp.durationMs,
    request: historyRecipeOf(d),
  });
  clampHistory();
  scheduleSave();

  // 脚本可能改了环境/集合变量 → 刷新下拉与环境弹窗数据
  renderEnvSelect();
  if (state.activeTabId === tab.id) {
    const split1 = els.workspace.querySelector('.send-split');
    if (split1) split1.replaceWith(makeSendButton(tab));
    refreshResponse(tab);
  }
  renderSidebar();

  // 发送并保存返回值 → 把这次响应存成示例（有集合就顺手保存请求）
  if (opts && opts.saveExample && tab.response) {
    if (!Array.isArray(tab.draft.examples)) tab.draft.examples = [];
    const r0 = tab.response;
    tab.draft.examples.push({
      name: `示例 ${tab.draft.examples.length + 1}`,
      status: r0.status,
      headers: (r0.headers || []).filter(([k]) => /^content-type$/i.test(k)),
      body: r0.bodyText || '',
    });
    let savedToCol = false;
    if (tab.requestId && tab.collectionId) {
      const col = db.collections.find((c) => c.id === tab.collectionId);
      const req = col && findRequest(col.items, tab.requestId);
      if (req) {
        Object.assign(req, recipeOf(tab.draft));
        req.id = tab.requestId;
        savedToCol = true;
        scheduleSave();
        renderSidebar();
      }
    }
    if (state.activeTabId === tab.id) refreshResponse(tab);
    updateTabDots();
    toast(savedToCol
      ? `已保存返回值（示例 ${tab.draft.examples.length}）并保存请求`
      : `已保存返回值（示例 ${tab.draft.examples.length}）；请求还没保存到集合（⌘S 保存）`);
  }
}

function refreshResponse(tab) {
  const pane = document.getElementById('resp-pane');
  if (!pane) return;
  pane.innerHTML = '';
  pane.append(renderResponse(tab));
  renderStatusbar();
}

// ---------------------------------------------------------------- 集合总览（Postman 的集合页）

function openCollectionView(col) {
  state.expanded.add(col.id);
  const exist = state.tabs.find((t) => t.kind === 'col' && t.collectionId === col.id);
  if (exist) {
    state.activeTabId = exist.id;
  } else {
    const tab = { id: uid(), kind: 'col', collectionId: col.id, colSub: 'overview', draft: {} };
    state.tabs.push(tab);
    state.activeTabId = tab.id;
  }
  renderSidebar();
  renderTabs();
  renderWorkspace();
}

function renderCollectionView(tab) {
  const col = db.collections.find((c) => c.id === tab.collectionId);
  if (!col) {
    return h('div', { class: 'colview' }, h('div', { class: 'empty-hint big' }, '这个集合已被删除'));
  }
  const sub = tab.colSub || 'overview';
  if (!Array.isArray(col.variables)) col.variables = [];
  const defs = [
    ['overview', 'Overview'],
    ['auth', 'Authorization' + (col.auth && col.auth.type && col.auth.type !== 'none' ? ' ●' : '')],
    ['scripts', 'Scripts' + (((col.preRequestScript || '').trim() || (col.testScript || '').trim()) ? ' ●' : '')],
    ['variables', 'Variables' + (col.variables.length ? ` (${col.variables.length})` : '')],
    ['runs', 'Runs'],
  ];
  const cvTabs = h('div', { class: 'cv-tabs' }, defs.map(([id, label]) => h('button', {
    class: 'cv-tab' + (sub === id ? ' active' : ''),
    onclick: () => { tab.colSub = id; renderTabs(); renderWorkspace(); },
  }, label)));
  const tools = h('div', { class: 'cv-tools' },
    h('button', { class: 'btn btn-ghost', title: '导出为 Postman Collection JSON', onclick: () => exportPostmanJsonFile(col) }, '导出 Postman'),
    h('button', { class: 'btn btn-primary', onclick: () => openRunnerModal(col.id) }, '▶ 运行集合'),
  );

  // hero：集合头像 + 可改名标题 + meta 胶囊
  const nameIn = h('input', { class: 'cv-title', spellcheck: 'false', placeholder: '集合名称' });
  nameIn.value = col.name || '';
  nameIn.addEventListener('change', () => {
    const v = nameIn.value.trim();
    if (!v) { nameIn.value = col.name || ''; return; }
    if (v === col.name) return;
    col.name = v;
    scheduleSave();
    renderSidebar();
    renderTabs();
    toast('集合已改名');
  });
  const scriptCount = ((col.preRequestScript || '').trim() ? 1 : 0) + ((col.testScript || '').trim() ? 1 : 0);
  const authText = col.auth && col.auth.type && col.auth.type !== 'none' && col.auth.type !== 'inherit'
    ? `集合级认证 ${col.auth.type}` : '无集合级认证';
  const hero = h('div', { class: 'cv-hero' },
    h('div', { class: 'cv-avatar' }, icon('collectionSmall')),
    h('div', { class: 'cv-hero-main' },
      nameIn,
      h('div', { class: 'cv-meta' },
        h('span', {}, `${countRequests(col.items)} 个请求`),
        h('span', {}, `${col.variables.length} 个变量`),
        h('span', {}, scriptCount ? `${scriptCount} 段集合级脚本` : '无集合级脚本'),
        h('span', {}, authText),
      ),
    ),
  );

  let body;
  if (sub === 'auth') body = renderCollectionAuthPane(col);
  else if (sub === 'scripts') body = renderCollectionScriptsPane(col);
  else if (sub === 'variables') body = renderCollectionVarsPane(col);
  else if (sub === 'runs') body = renderCollectionRunsPane(col);
  else body = renderCollectionOverview(col);
  return h('div', { class: 'colview' },
    h('div', { class: 'cv-head' }, cvTabs, tools),
    h('div', { class: 'cv-body' }, hero, h('div', { class: 'cv-content' }, body)),
  );
}

function renderCollectionOverview(col) {
  const descIn = h('textarea', { class: 'cv-desc', spellcheck: 'false', placeholder: '给集合加一个描述，说明它管哪块业务、怎么用（就是 Postman 的 Overview 里的 description）' });
  descIn.value = col.description || '';
  descIn.addEventListener('change', () => {
    col.description = descIn.value;
    scheduleSave();
    toast('描述已保存');
  });
  return h('div', { class: 'cv-pane' },
    cvCard('集合描述', '写在 Overview 上，导出文档（Markdown / HTML）时会带进去', descIn),
    cvCard('文档与导出', '一份文档贯穿整个集合：所有请求的参数、Body、脚本、示例都会列出来',
      h('div', { class: 'cv-doc-actions' },
        h('button', { class: 'cv-link', onclick: () => previewCollectionDoc(col) }, '查看完整文档 →'),
        h('button', { class: 'btn btn-ghost', onclick: () => exportDocFile(col, 'md') }, '导出 Markdown'),
        h('button', { class: 'btn btn-ghost', onclick: () => exportDocFile(col, 'html') }, '导出 HTML'),
      ),
      h('div', { class: 'hint' }, '侧栏右键集合也能直接导出 Postman JSON；「运行集合」走 Runner（并发 / 迭代 / 数据驱动 / 报告）。'),
    ),
  );
}

function previewCollectionDoc(col) {
  const wrap = h('div', { class: 'cv-doc' });
  wrap.innerHTML = markdownToHtml(toMarkdown(col));
  const content = h('div', { class: 'form-col' },
    wrap,
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn btn-ghost', onclick: () => exportDocFile(col, 'md') }, '导出 Markdown…'),
      h('button', { class: 'btn btn-ghost', onclick: () => exportDocFile(col, 'html') }, '导出 HTML…'),
      h('button', { class: 'btn btn-primary', onclick: closeModal }, '关闭'),
    ),
  );
  openModal(col.name + ' · 文档', content, { width: 760 });
}

function cvCard(title, sub, ...children) {
  return h('div', { class: 'cv-card' },
    h('div', { class: 'cv-card-head' },
      h('span', { class: 'cv-card-title' }, title),
      sub ? h('span', { class: 'cv-card-sub' }, sub) : null,
    ),
    ...children,
  );
}

function cvRow(label, control) {
  return h('div', { class: 'cv-row' },
    h('span', { class: 'cv-row-label' }, label),
    h('div', { class: 'cv-row-ctl' }, control),
  );
}

function cvInput(label, value, onInput, placeholder) {
  const inp = h('input', { class: 'text-input', spellcheck: 'false', placeholder: placeholder || '' });
  inp.value = value || '';
  inp.addEventListener('input', () => onInput(inp.value));
  return cvRow(label, inp);
}

function renderCollectionAuthPane(col) {
  if (!col.auth || typeof col.auth !== 'object') col.auth = { type: 'none', token: '', username: '', password: '' };
  const a = col.auth;
  const save = () => scheduleSave();
  const sel = h('select', { class: 'text-input' },
    [
      ['none', '无认证'],
      ['bearer', 'Bearer Token'],
      ['basic', 'Basic Auth'],
      ['digest', 'Digest Auth'],
      ['apikey', 'API Key'],
      ['oauth2', 'OAuth2'],
    ].map(([v, t]) => h('option', { value: v }, t)));
  sel.value = ['none', 'bearer', 'basic', 'digest', 'apikey', 'oauth2'].includes(a.type) ? a.type : 'none';
  sel.addEventListener('change', () => {
    a.type = sel.value;
    if (a.type === 'apikey' && !a.apiKey) a.apiKey = { key: '', value: '', placement: 'header' };
    if (a.type === 'oauth2' && !a.oauth2) {
      a.oauth2 = { mode: 'client_credentials', tokenUrl: '', authUrl: '', clientId: '', clientSecret: '', scope: '', redirectUri: 'http://127.0.0.1:18365/callback', accessToken: '', expiresAt: 0 };
    }
    save();
    renderTabs();
    renderWorkspace();
  });
  const rows = [cvRow('认证类型', sel)];
  if (a.type === 'bearer') {
    rows.push(cvInput('Token', a.token, (v) => { a.token = v; save(); }, '{{token}} 也行'));
  } else if (a.type === 'basic' || a.type === 'digest') {
    rows.push(cvInput('用户名', a.username, (v) => { a.username = v; save(); }));
    rows.push(cvInput('密码', a.password, (v) => { a.password = v; save(); }));
  } else if (a.type === 'apikey') {
    if (!a.apiKey) a.apiKey = { key: '', value: '', placement: 'header' };
    const ap = a.apiKey;
    const plSel = h('select', { class: 'text-input' },
      h('option', { value: 'header' }, '加到 Header'),
      h('option', { value: 'query' }, '加到 URL 查询参数'));
    plSel.value = ap.placement === 'query' ? 'query' : 'header';
    plSel.addEventListener('change', () => { ap.placement = plSel.value; save(); });
    rows.push(cvInput('Key（名称）', ap.key, (v) => { ap.key = v; save(); }));
    rows.push(cvInput('Value', ap.value, (v) => { ap.value = v; save(); }));
    rows.push(cvRow('位置', plSel));
  } else if (a.type === 'oauth2') {
    const o = a.oauth2 || (a.oauth2 = { mode: 'client_credentials', tokenUrl: '', authUrl: '', clientId: '', clientSecret: '', scope: '', redirectUri: 'http://127.0.0.1:18365/callback', accessToken: '', expiresAt: 0 });
    const modeSel = h('select', { class: 'text-input' },
      h('option', { value: 'client_credentials' }, '客户端凭证（client_credentials）'),
      h('option', { value: 'authcode' }, '授权码（authorization_code，浏览器授权）'));
    modeSel.value = o.mode === 'authcode' ? 'authcode' : 'client_credentials';
    modeSel.addEventListener('change', () => { o.mode = modeSel.value; save(); renderWorkspace(); });
    rows.push(cvRow('授权方式', modeSel));
    if (o.mode === 'authcode') rows.push(cvInput('Auth URL', o.authUrl, (v) => { o.authUrl = v; save(); }, '授权页地址'));
    rows.push(cvInput('Token URL', o.tokenUrl, (v) => { o.tokenUrl = v; save(); }, 'https://example.com/oauth/token'));
    rows.push(cvInput('Client ID', o.clientId, (v) => { o.clientId = v; save(); }));
    rows.push(cvInput('Client Secret', o.clientSecret, (v) => { o.clientSecret = v; save(); }));
    rows.push(cvInput('Scope', o.scope, (v) => { o.scope = v; save(); }));
    if (o.mode === 'authcode') rows.push(cvInput('Redirect URI', o.redirectUri, (v) => { o.redirectUri = v; save(); }));
    rows.push(h('div', { class: 'hint' }, 'OAuth2 取 token 在真正发请求时进行（桌面端自动）；请求的 Auth 页也能单独配 OAuth2。'));
  }
  if (a.type === 'none') {
    rows.push(h('div', { class: 'cv-note' }, '当前不附加认证：每个请求自己的 Auth 照旧生效；请求选了「继承集合」时就等于不加认证。'));
  }
  return h('div', { class: 'cv-pane' },
    cvCard('集合级认证', '请求的 Auth 选「继承集合」时用这里的凭据（Postman 导入的集合级 auth 就落在这）', h('div', { class: 'cv-form' }, rows)),
  );
}

function renderCollectionScriptsPane(col) {
  const pre = h('textarea', { class: 'body-textarea cv-script', spellcheck: 'false', placeholder: '集合级前置脚本：这个集合里每个请求发送前都会先跑这段（pm.* 语法）' });
  pre.value = col.preRequestScript || '';
  pre.addEventListener('input', () => { col.preRequestScript = pre.value; scheduleSave(); });
  const post = h('textarea', { class: 'body-textarea cv-script', spellcheck: 'false', placeholder: '集合级测试脚本：每个请求响应回来都会跑这段（pm.test(...)）' });
  post.value = col.testScript || '';
  post.addEventListener('input', () => { col.testScript = post.value; scheduleSave(); });
  return h('div', { class: 'cv-pane' },
    cvCard('集合级脚本', '执行顺序：环境前置 → 集合前置 → 文件夹前置 → 请求前置 → 发请求 → 请求测试 → 文件夹测试 → 集合测试',
      h('div', { class: 'cv-form' },
        h('div', { class: 'cv-script-block' }, h('label', { class: 'form-label' }, '前置脚本 (Pre-request)'), pre),
        h('div', { class: 'cv-script-block' }, h('label', { class: 'form-label' }, '测试脚本 (Tests)'), post),
      ),
    ),
  );
}

function renderCollectionVarsPane(col) {
  if (!Array.isArray(col.variables)) col.variables = [];
  const table = kvTable(col.variables, {
    placeholderKey: '变量名',
    placeholderValue: '值',
    onChange: () => { scheduleSave(); renderTabs(); },
  });
  return h('div', { class: 'cv-pane' },
    cvCard('集合变量', '请求里用 {{变量名}} 引用；优先级 本地 > 环境 > 集合 > 全局；取消勾选 = 停用', table),
  );
}

function renderCollectionRunsPane(col) {
  const rows = ((db.runHistory || {})[col.id]) || [];
  const list = rows.length
    ? h('div', { class: 'cv-runs' }, rows.map((r, idx) => h('div', { class: 'cv-run' + ((r.failed || r.failedTests) ? ' has-fail' : '') },
      h('span', { class: 'cv-run-idx' }, '#' + (rows.length - idx)),
      h('span', { class: 'cv-run-time' }, new Date(r.ts).toLocaleString()),
      h('span', { class: 'cv-run-stat' }, `请求 ${r.total ?? 0} · 失败 ${r.failed ?? 0} · 断言失败 ${r.failedTests ?? 0}`),
    )))
    : h('div', { class: 'cv-empty' },
        h('div', { class: 'cv-empty-title' }, '还没有运行记录'),
        h('div', { class: 'hint' }, '点上面的「▶ 运行这个集合」跑一次，Runner 会把最近 5 次记在这里'),
      );
  return h('div', { class: 'cv-pane' },
    cvCard('运行记录', `最近 ${rows.length} 次（Runner 每次跑完自动记一条）`,
      h('div', { class: 'cv-run-actions' },
        h('button', { class: 'btn btn-primary', onclick: () => openRunnerModal(col.id) }, '▶ 运行这个集合'),
        h('span', { class: 'hint' }, `这个集合共 ${countRequests(col.items)} 个请求`),
      ),
      list,
    ),
  );
}

// ---------------------------------------------------------------- 响应面板

function renderResponse(tab) {
  const wrap = h('div', { class: 'resp-wrap' });
  const r = tab.response;
  if (tab.sending) return h('div', { class: 'resp-wait' }, '⏳ 请求发送中…');
  if (!r) return h('div', { class: 'resp-empty' }, '点击「发送」后在这里查看响应');
  if (!r.ok) {
    wrap.append(
      h('div', { class: 'resp-head resp-top' }, h('span', { class: 'badge badge-err' }, '请求失败')),
      h('pre', { class: 'resp-error' }, r.error || '未知错误'),
    );
    return wrap;
  }

  const cls = r.status < 300 ? 'ok' : r.status < 400 ? 'warn' : 'err';
  const cookies = (r.headers || []).filter(([k]) => k.toLowerCase() === 'set-cookie');
  const tests = Array.isArray(tab.testResults) ? tab.testResults : [];
  const passed = tests.filter((t) => t.pass).length;

  const tabDefs = [['body', 'Body']];
  if (cookies.length) tabDefs.push(['cookies', `Cookies (${cookies.length})`]);
  tabDefs.push(['headers', `Headers ${(r.headers || []).length}`]);
  if (tests.length) tabDefs.push(['tests', `Test Results (${passed}/${tests.length})`]);
  const isHtml = /text\/html/i.test(r.contentType || '');
  if (isHtml) tabDefs.push(['preview', 'Preview']);
  let rt = tab.respTab || 'body';
  if (rt === 'cookies' && !cookies.length) rt = 'body';
  if (rt === 'tests' && !tests.length) rt = 'body';
  if (rt === 'preview' && !isHtml) rt = 'body';

  const testBadge = tests.length
    ? h('span', { class: 'badge ' + (passed === tests.length ? 'badge-ok' : 'badge-err') }, `断言 ${passed}/${tests.length}`)
    : null;

  const tabBar = h('div', { class: 'resp-tabs' },
    tabDefs.map(([id, label]) =>
      h('button', {
        class: 'sub-tab' + (rt === id ? ' active' : ''),
        onclick: () => { tab.respTab = id; refreshResponse(tab); },
      }, label),
    ),
  );
  // 页签在左、状态/耗时/大小在右（跟 Postman 一样同一行）
  const head = h('div', { class: 'resp-head resp-top' },
    tabBar,
    h('span', { class: 'resp-top-spacer' }),
    h('span', { class: 'resp-top-meta' },
      testBadge,
      h('span', {
        class: 'badge badge-' + cls,
        title: r.finalUrl || '',
      }, `${r.status} ${r.statusText || ''}`.trim()),
      h('span', { class: 'resp-meta' }, `${r.durationMs} ms`),
      h('span', { class: 'resp-meta' }, formatBytes(r.sizeBytes)),
    ),
  );

  let content;
  if (rt === 'tests') content = renderTests(tab);
  else if (rt === 'preview') content = renderRespPreview(r);
  else if (rt === 'headers') content = renderRespHeaders(r);
  else if (rt === 'cookies') content = renderRespCookies(cookies);
  else content = renderRespBody(r, tab);

  wrap.append(head, h('div', { class: 'resp-content' }, content));
  return wrap;
}

function renderTests(tab) {
  const wrap = h('div', { class: 'tests-pane' });
  const tests = tab.testResults || [];
  for (const t of tests) {
    wrap.append(
      h('div', { class: 'test-row ' + (t.pass ? 'pass' : 'fail') },
        h('span', { class: 'test-ico' }, t.pass ? '✓' : '✗'),
        h('span', { class: 'test-name' }, t.name),
        h('span', { class: 'test-ms' }, `${t.durationMs || 0} ms`),
        t.error ? h('div', { class: 'test-err' }, t.error) : null,
      ),
    );
  }
  if (!tests.length) wrap.append(h('div', { class: 'hint' }, '没有断言。在「脚本」→「测试脚本」里用 pm.test(...) 写断言。'));
  const logs = tab.scriptLogs || [];
  if (logs.length) {
    wrap.append(h('div', { class: 'script-logs-title' }, '脚本日志'), h('pre', { class: 'code script-logs' }, logs.join('\n')));
  }
  return wrap;
}

function formatXml(xml) {
  const lines = String(xml)
    .replace(/>\s*</g, '>\n<')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
  let pad = 0;
  const out = [];
  for (const line of lines) {
    if (/^<\//.test(line)) pad = Math.max(0, pad - 1);
    out.push('  '.repeat(pad) + line);
    const opens = /^<[^!?/][^>]*>/.test(line);
    const closesOnSameLine = /<\/[^>]+>\s*$/.test(line) || /\/>\s*$/.test(line);
    if (opens && !closesOnSameLine) pad += 1;
  }
  return out.join('\n');
}

let _hlCanvasCtx = null;
// JSONC 正则分词：字符串 / 行注释 / 块注释 / 布尔 / null / 数字 一次性匹配；
// 非匹配段只做转义、原样保留（不改长度，能和透明 textarea 逐字对齐）。
const JSONC_TOKEN_RE = /\/\/[^\n\r]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"(?:[ \t]*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
function highlightJson(text) {
  const esc = (x) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let out = '';
  let last = 0;
  JSONC_TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = JSONC_TOKEN_RE.exec(text))) {
    const tok = m[0];
    if (m.index > last) out += esc(text.slice(last, m.index));
    let cls = 'j-num';
    if (tok.startsWith('//') || tok.startsWith('/*')) cls = 'j-com';
    else if (tok.startsWith('"')) cls = /:[ \t]*$/.test(tok) ? 'j-key' : 'j-str';
    else if (tok === 'true' || tok === 'false') cls = 'j-bool';
    else if (tok === 'null') cls = 'j-null';
    out += `<span class="${cls}">${esc(tok)}</span>`;
    last = m.index + tok.length;
  }
  if (last < text.length) out += esc(text.slice(last));
  return out;
}

function renderRespBody(r, tab) {
  const wrap = h('div', { class: 'resp-body' });
  if (!r.isText) {
    const bytes = base64ToBytes(r.bodyBase64);
    wrap.append(h('div', { class: 'hint' }, `二进制响应体（${r.contentType || '未知类型'}，${formatBytes(r.sizeBytes)}）— 十六进制预览：`));
    wrap.append(h('pre', { class: 'hex' }, hexDump(bytes, 2048)));
    return wrap;
  }
  const text = r.bodyText || '';
  let pretty = null;
  let isJson = false;
  try {
    pretty = JSON.stringify(JSON.parse(text), null, 2);
    isJson = true;
  } catch { /* 非 JSON */ }
  if (pretty == null && /xml/i.test(r.contentType || '') && text.trim().startsWith('<')) pretty = formatXml(text);
  const showPretty = pretty != null && tab.pretty;

  const gutterEl = h('div', { class: 'resp-code-gutter', 'aria-hidden': 'true' });
  const pre = h('pre', { class: 'code resp-code-pre' });
  const paintCode = (html, plain) => {
    if (plain != null) pre.textContent = plain;
    else pre.innerHTML = html;
    const src = showPretty ? pretty : text;
    const n = src.split('\n').length;
    if (n > 0 && n <= 20000) {
      const a = new Array(n);
      for (let i2 = 0; i2 < n; i2 += 1) a[i2] = String(i2 + 1);
      gutterEl.textContent = a.join('\n');
    } else {
      gutterEl.textContent = '';
    }
  };
  const renderPlain = () => {
    if (!showPretty) { paintCode(null, text); return; }
    if (isJson) paintCode(highlightJson(pretty));
    else paintCode(null, pretty);
  };

  const findIn = h('input', { class: 'find-input', placeholder: '查找…', spellcheck: 'false' });
  const findInfo = h('span', { class: 'find-info' });
  findIn.addEventListener('input', () => {
    const q = findIn.value;
    const src = showPretty ? pretty : text;
    if (!q) {
      renderPlain();
      findInfo.textContent = '';
      return;
    }
    const low = src.toLowerCase();
    const needle = q.toLowerCase();
    let out = '';
    let i = 0;
    let count = 0;
    for (;;) {
      const idx = low.indexOf(needle, i);
      if (idx < 0) { out += escapeHtml(src.slice(i)); break; }
      out += escapeHtml(src.slice(i, idx)) + '<mark>' + escapeHtml(src.slice(idx, idx + needle.length)) + '</mark>';
      i = idx + needle.length;
      count += 1;
    }
    pre.innerHTML = out;
    findInfo.textContent = `${count} 处`;
  });

  // 格式下拉（Postman 风格：{ } JSON ▾ / Raw）
  const fmtOpts = [];
  if (pretty != null) {
    fmtOpts.push([isJson ? 'json' : 'text', isJson ? 'JSON' : 'Text']);
    fmtOpts.push(['raw', 'Raw']);
  } else {
    fmtOpts.push(['raw', 'Text']);
  }
  const fmtSel = h('select', { class: 'resp-fmt-select', title: '响应体显示格式' },
    fmtOpts.map(([v2, l2]) => h('option', { value: v2 }, l2)));
  fmtSel.value = showPretty ? (isJson ? 'json' : 'text') : 'raw';
  fmtSel.addEventListener('change', () => {
    tab.pretty = fmtSel.value !== 'raw';
    refreshResponse(tab);
  });

  const tools = h('div', { class: 'resp-body-toolbar' },
    h('span', { class: 'resp-fmt-ico' }, '{}'),
    fmtSel,
    h('span', { class: 'resp-tools-spacer' }),
    h('button', { class: 'btn btn-ghost', onclick: async () => { if (await api.copyText(text)) toast('已复制响应体'); } }, '复制'),
    h('button', { class: 'btn btn-ghost', title: '存为示例响应（Mock Server 用）', onclick: () => {
      if (!Array.isArray(tab.draft.examples)) tab.draft.examples = [];
      tab.draft.examples.push({ name: `示例 ${tab.draft.examples.length + 1}`, status: r.status, headers: (r.headers || []).filter(([k]) => /^content-type$/i.test(k)), body: r.bodyText || '' });
      toast(`已存为示例（共 ${tab.draft.examples.length} 个）；保存请求后 Mock Server 可用`);
      renderTabs();
    } }, '存为示例'),
    h('button', { class: 'btn btn-ghost', onclick: async () => {
      let built = tab.lastBuilt;
      if (!built) built = await buildRequest(tab.draft, { ...activeVars(tab.collectionId), ...(tab.localVars || {}) });
      if (built && (await api.copyText(toCurl(built)))) toast('已复制为 cURL');
    } }, '复制 cURL'),
    h('button', { class: 'btn btn-ghost', onclick: async () => {
      const ext = (r.contentType || '').includes('json') ? 'json' : 'txt';
      const path = await api.saveTextFileDialog(`response.${ext}`);
      if (!path) return;
      try { await api.writeTextFile(path, text); toast('已保存到 ' + path); }
      catch (e) { toast('保存失败: ' + (e && e.message ? e.message : e), 'err'); }
    } }, '保存到文件'),
    findIn,
    findInfo,
  );
  renderPlain();
  const codeWrap = h('div', { class: 'resp-code-wrap' },
    h('div', { class: 'resp-code-inner' }, gutterEl, pre),
  );
  wrap.append(tools, codeWrap);
  return wrap;
}

function openCodeModal(tab) {
  const vars = { ...activeVars(tab.collectionId), ...(tab.localVars || {}) };
  buildRequest(tab.draft, vars).then((built) => {
    const sel = h('select', { class: 'text-input' }, GENERATORS.map(([id, label]) => h('option', { value: id }, label)));
    const pre = h('pre', { class: 'code codegen-pre' });
    const render = () => {
      const g = GENERATORS.find(([id]) => id === sel.value) || GENERATORS[0];
      pre.textContent = g[2](built);
    };
    sel.addEventListener('change', render);
    render();
    openModal('生成代码 · ' + built.method + ' ' + (built.url || ''), h('div', { class: 'form-col' },
      h('div', { class: 'field-row' },
        h('span', { class: 'field-label' }, '语言'), sel,
        h('button', { class: 'btn', onclick: async () => { if (await api.copyText(pre.textContent)) toast('已复制代码'); } }, '复制'),
      ),
      pre,
      h('div', { class: 'hint' }, '生成前会自动替换 {{变量}} 并补上鉴权头 / Cookie / Content-Type。'),
    ), { width: 760 });
  }).catch((e) => toast('生成失败: ' + (e && e.message ? e.message : e), 'err'));
}

function renderRespPreview(r) {
  const frame = h('iframe', { class: 'resp-iframe', sandbox: 'allow-scripts allow-forms' });
  frame.setAttribute('srcdoc', r.bodyText || '');
  return h('div', { class: 'resp-preview' },
    h('div', { class: 'hint' }, '沙箱 iframe 预览（HTML 里的脚本能跑，但拿不到 Tauri 能力）'),
    frame,
  );
}

function renderRespHeaders(r) {
  return h('div', { class: 'kv resp-kv' },
    (r.headers || []).map(([k, v]) =>
      h('div', { class: 'kv-row resp-kvrow' },
        h('span', { class: 'resp-hk' }, k),
        h('span', { class: 'resp-hv' }, v),
        h('button', { class: 'icon-btn', title: '复制值', onclick: async () => { if (await api.copyText(v)) toast('已复制'); } }, '⧉'),
      ),
    ),
  );
}

function renderRespCookies(cookies) {
  return h('div', { class: 'kv' },
    cookies.map(([, v]) =>
      h('div', { class: 'resp-kvrow' },
        h('span', { class: 'resp-hk' }, v.split('=')[0] || 'cookie'),
        h('span', { class: 'resp-hv' }, v),
      ),
    ),
  );
}

// ---------------------------------------------------------------- 保存到集合

function saveCurrent(tabArg) {
  const tab = tabArg || activeTab();
  if (!tab || tab.kind === 'col' || !tab.draft) return;
  if (tab.requestId && tab.collectionId) {
    const col = db.collections.find((c) => c.id === tab.collectionId);
    const req = col && findRequest(col.items, tab.requestId);
    if (req) {
      Object.assign(req, recipeOf(tab.draft));
      req.id = tab.requestId;
      scheduleSave();
      renderSidebar();
      renderTabs();
      updateTabDots();
      toast('已保存');
      return;
    }
  }
  openSaveModal(tab);
}

function openSaveModal(tab, onSaved) {
  const content = h('div', { class: 'form-col' });
  const nameInput = h('input', { class: 'text-input', placeholder: '请求名称（如：获取用户列表）' });
  nameInput.value = tab.draft.name && tab.draft.name !== '未命名请求' ? tab.draft.name : '';
  const colSel = h('select', { class: 'text-input' });
  for (const c of db.collections) colSel.append(h('option', { value: c.id }, c.name));
  colSel.append(h('option', { value: '__new__' }, '＋ 新建集合…'));
  colSel.value = db.collections.length ? db.collections[0].id : '__new__';
  const newColInput = h('input', { class: 'text-input', placeholder: '新集合名称' });
  newColInput.style.display = colSel.value === '__new__' ? '' : 'none';
  colSel.addEventListener('change', () => { newColInput.style.display = colSel.value === '__new__' ? '' : 'none'; });

  const doSave = () => {
    const name = nameInput.value.trim() || (tab.draft.url ? tab.draft.url.slice(0, 60) : '未命名请求');
    let colId = colSel.value;
    if (colId === '__new__') {
      const colName = newColInput.value.trim();
      if (!colName) { toast('请输入新集合名称', 'err'); return; }
      const col = { id: uid(), name: colName, items: [] };
      db.collections.push(col);
      colId = col.id;
    }
    const col = db.collections.find((c) => c.id === colId);
    const reqObj = { ...recipeOf(tab.draft), name, kind: 'request' };
    const exist = tab.requestId ? findRequest(col.items, tab.requestId) : null;
    if (exist) {
      Object.assign(exist, reqObj);
      exist.id = tab.requestId;
    } else {
      if (!reqObj.id) reqObj.id = uid();
      col.items.push(reqObj);
    }
    tab.requestId = reqObj.id;
    tab.collectionId = col.id;
    tab.draft.name = name;
    state.expanded.add(col.id);
    scheduleSave();
    renderSidebar();
    renderTabs();
    renderWorkspace();
    closeModal();
    toast('已保存到集合「' + col.name + '」');
    if (onSaved) onSaved();
  };

  content.append(
    h('label', { class: 'form-label' }, '请求名称'), nameInput,
    h('label', { class: 'form-label' }, '保存到集合'), colSel, newColInput,
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn', onclick: closeModal }, '取消'),
      h('button', { class: 'btn btn-primary', onclick: doSave }, '保存'),
    ),
  );
  openModal('保存到集合', content);
  setTimeout(() => nameInput.focus(), 30);
}

// ---------------------------------------------------------------- 压测（负载测试）

function openLoadModal() {
  const tab = activeTab();
  if (!tab) { toast('先打开一个请求标签页，压测打的是当前请求', 'err'); return; }
  const d = tab.draft;
  let running = false;
  let stopRequested = false;
  let statsTimer = null;
  let samples = [];
  let wallStart = 0;
  let lastSummary = null;

  const concIn = h('input', { class: 'text-input', type: 'number', min: '1', max: '500' });
  concIn.value = '10';
  const durIn = h('input', { class: 'text-input', type: 'number', min: '1', max: '3600' });
  durIn.value = '10';
  const countIn = h('input', { class: 'text-input', type: 'number', min: '0' });
  countIn.value = '0';
  const delayIn = h('input', { class: 'text-input', type: 'number', min: '0' });
  delayIn.value = '0';

  const kpiEl = h('div', { class: 'load-kpi' });
  const distEl = h('div', { class: 'load-dist' });
  const statusEl = h('div', { class: 'hint load-status' }, '未开始');

  const renderKpi = (st) => {
    kpiEl.innerHTML = '';
    const items = [
      ['已发', st ? st.total : 0],
      ['成功', st ? st.ok : 0],
      ['失败', st ? st.failed : 0],
      ['RPS', st ? st.rps : 0],
      ['平均', (st ? st.avg : 0) + 'ms'],
      ['P95', (st ? st.p95 : 0) + 'ms'],
      ['P99', (st ? st.p99 : 0) + 'ms'],
      ['最大', (st ? st.max : 0) + 'ms'],
    ];
    for (const [k, v] of items) {
      kpiEl.append(h('div', { class: 'load-cell' },
        h('div', { class: 'load-v' }, String(v)),
        h('div', { class: 'load-l' }, k),
      ));
    }
  };
  const renderDist = (st) => {
    distEl.innerHTML = '';
    if (!st) return;
    const sts = Object.entries(st.statuses || {}).map(([k, v]) => `${k}: ${v}`).join('  ·  ');
    const ers = Object.entries(st.errors || {}).map(([k, v]) => `${k} ×${v}`).join('  ·  ');
    distEl.append(
      h('div', { class: 'hint' }, '状态码：' + (sts || '—')),
      h('div', { class: 'hint' }, '错误：' + (ers || '—')),
    );
  };

  const exportBtns = h('div', { class: 'load-exports' });
  const exportReport = async (kind) => {
    if (!lastSummary) return;
    const meta = { name: d.name || d.url, method: d.method, url: d.url, concurrency: concIn.value, finishedAt: new Date().toLocaleString() };
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const base = String(d.name || 'loadtest').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
    let content;
    let defName;
    if (kind === 'json') {
      content = JSON.stringify({ meta, summary: lastSummary, samples }, null, 2);
      defName = `${base}_load_${stamp}.json`;
    } else {
      content = buildLoadHtmlReport(meta, lastSummary);
      defName = `${base}_load_${stamp}.html`;
    }
    const path = await api.saveTextFileDialog(defName);
    if (!path) return;
    try {
      await api.writeTextFile(path, content);
      toast('已导出: ' + path);
    } catch (e) {
      toast('导出失败: ' + (e && e.message ? e.message : e), 'err');
    }
  };

  const startBtn = h('button', { class: 'btn btn-primary', onclick: () => startLoad() }, '开始压测');
  const stopBtn = h('button', { class: 'btn', disabled: true, onclick: () => { stopRequested = true; statusEl.textContent = '正在停止（等当前请求结束）…'; } }, '停止');

  async function startLoad() {
    if (running) return;
    const conc = Math.max(1, Math.min(500, Number(concIn.value) || 1));
    const durSec = Math.max(1, Math.min(3600, Number(durIn.value) || 10));
    const totalLimit = Math.max(0, Math.floor(Number(countIn.value) || 0));
    const delayMs = Math.max(0, Number(delayIn.value) || 0);
    running = true;
    stopRequested = false;
    samples = [];
    lastSummary = null;
    exportBtns.innerHTML = '';
    renderDist(null);
    renderKpi(null);
    startBtn.disabled = true;
    stopBtn.disabled = false;
    statusEl.textContent = `运行中：并发 ${conc}，最多 ${durSec}s` + (totalLimit ? ` / ${totalLimit} 次` : '');
    wallStart = Date.now();
    const deadline = wallStart + durSec * 1000;
    let issued = 0;

    const worker = async () => {
      while (!stopRequested) {
        if (Date.now() >= deadline) return;
        if (totalLimit > 0 && issued >= totalLimit) return;
        issued += 1;
        const out = await runOne({
          draft: d,
          collectionId: tab.collectionId,
          requestId: tab.requestId,
          localVars: tab.localVars || {},
          iteration: 1,
          requestName: d.name,
        });
        const resp = out.response || { ok: false, status: 0, durationMs: 0, error: out.error || '未发送' };
        samples.push({ ok: !!resp.ok, status: resp.status || 0, ms: resp.durationMs || 0, error: resp.error || '' });
        if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      }
    };

    statsTimer = setInterval(() => {
      const st = summarizeLoad(samples, Date.now() - wallStart);
      renderKpi(st);
      renderDist(st);
      statusEl.textContent = `运行中：已发 ${samples.length} 次 · ${((Date.now() - wallStart) / 1000).toFixed(1)}s` + (totalLimit ? ` / ${totalLimit}` : ` / ${durSec}s`);
    }, 400);

    await Promise.all(Array.from({ length: conc }, () => worker()));
    if (statsTimer) { clearInterval(statsTimer); statsTimer = null; }
    running = false;
    startBtn.disabled = false;
    stopBtn.disabled = true;
    const summary = summarizeLoad(samples, Date.now() - wallStart);
    lastSummary = summary;
    renderKpi(summary);
    renderDist(summary);
    statusEl.textContent = `完成：共 ${summary.total} 次，失败 ${summary.failed}，耗时 ${(summary.wallMs / 1000).toFixed(1)}s，RPS ${summary.rps}`;
    exportBtns.append(
      h('button', { class: 'btn', onclick: () => exportReport('json') }, '导出 JSON'),
      h('button', { class: 'btn', onclick: () => exportReport('html') }, '导出 HTML 报告'),
    );
  }

  state.loadCleanup = () => {
    stopRequested = true;
    if (statsTimer) { clearInterval(statsTimer); statsTimer = null; }
  };

  renderKpi(null);
  const content = h('div', { class: 'form-col load-modal' },
    h('div', { class: 'hint' }, `压测当前标签页的请求：${d.method} ${d.url || '(未填 URL)'}`),
    h('div', { class: 'field-row' },
      h('span', { class: 'field-label' }, '并发'), concIn,
      h('span', { class: 'field-label' }, '持续(秒)'), durIn,
      h('span', { class: 'field-label' }, '总次数'), countIn,
      h('span', { class: 'field-label' }, '间隔 ms'), delayIn,
    ),
    h('div', { class: 'field-row' }, startBtn, stopBtn, statusEl),
    kpiEl,
    distEl,
    exportBtns,
    h('div', { class: 'hint' }, '总次数填 0 = 只按持续时间跑；填了数字则「到次数或到时间」先到者停。请求走完整链路（变量、鉴权、Cookie、脚本断言）。4xx/5xx 在状态码分布里看，并计入「2xx/3xx 成功率」。'),
  );
  openModal('压测 · 当前请求', content, { width: 780 });
}

// ---------------------------------------------------------------- WebSocket 客户端

function openWsModal() {
  const id = 'ws-' + uid();
  let connected = false;
  let pollTimer = null;

  const urlIn = h('input', { class: 'text-input', placeholder: 'ws://127.0.0.1:8080/ws 或 wss://…', spellcheck: 'false' });
  urlIn.value = 'ws://127.0.0.1:8080/ws';
  const headersTa = h('textarea', { class: 'body-textarea script-ta', spellcheck: 'false', placeholder: '握手请求头（每行 Key: Value，可空）' });
  const statusEl = h('div', { class: 'ws-status hint' }, '未连接');
  const logEl = h('div', { class: 'ws-log' });
  const msgIn = h('input', { class: 'text-input', placeholder: '要发送的消息（文本）', spellcheck: 'false' });
  const sendBtn = h('button', { class: 'btn', disabled: true, onclick: sendNow }, '发送');
  const connectBtn = h('button', { class: 'btn btn-primary', onclick: connectNow }, '连接');

  const appendLog = (dir, text) => {
    logEl.append(h('div', { class: 'ws-line ws-' + dir },
      h('span', { class: 'ws-dir' }, dir === 'out' ? '→' : dir === 'in' ? '←' : '·'),
      h('span', { class: 'ws-text' }, text),
    ));
    logEl.scrollTop = logEl.scrollHeight;
  };

  const stopPolling = () => {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  };

  const setConnected = (v) => {
    connected = v;
    sendBtn.disabled = !v;
    connectBtn.textContent = v ? '断开' : '连接';
  };

  const startPolling = () => {
    stopPolling();
    pollTimer = setInterval(async () => {
      try {
        const r = await api.wsPoll(id);
        for (const ev of r.events || []) {
          if (ev.kind === 'text') appendLog('in', ev.text);
          else if (ev.kind === 'binary') appendLog('in', '[binary base64] ' + ev.text);
          else appendLog('sys', ev.text);
        }
        if (r.closed) {
          stopPolling();
          setConnected(false);
          statusEl.textContent = '已断开';
        }
      } catch { /* ignore */ }
    }, 200);
  };

  async function sendNow() {
    if (!connected) return;
    const text = msgIn.value;
    try {
      await api.wsSend(id, text);
      appendLog('out', text);
      msgIn.value = '';
    } catch (e) {
      toast('发送失败: ' + (e && e.message ? e.message : e), 'err');
    }
  }

  async function connectNow() {
    if (connected) {
      try { await api.wsClose(id); } catch { /* ignore */ }
      stopPolling();
      setConnected(false);
      statusEl.textContent = '已断开';
      appendLog('sys', '已断开连接');
      return;
    }
    const url = urlIn.value.trim();
    if (!url) { toast('请填写 WebSocket URL', 'err'); return; }
    const headers = [];
    for (const line of headersTa.value.split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf(':');
      if (i <= 0) continue;
      headers.push([t.slice(0, i).trim(), t.slice(i + 1).trim()]);
    }
    connectBtn.disabled = true;
    statusEl.textContent = '连接中…';
    try {
      const r = await api.wsConnect({ id, url, headers });
      if (!r || !r.ok) {
        statusEl.textContent = '连接失败';
        appendLog('sys', '连接失败: ' + ((r && r.error) || ''));
        toast('WebSocket 连接失败: ' + ((r && r.error) || ''), 'err');
        return;
      }
      setConnected(true);
      statusEl.textContent = '已连接 ' + url;
      startPolling();
    } catch (e) {
      statusEl.textContent = '连接失败';
      toast('WebSocket 连接失败: ' + (e && e.message ? e.message : e), 'err');
    } finally {
      connectBtn.disabled = false;
    }
  }

  msgIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendNow(); });

  state.wsModalCleanup = () => {
    stopPolling();
    if (connected) api.wsClose(id).catch(() => {});
  };

  const content = h('div', { class: 'form-col ws-modal' },
    h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, 'URL'), urlIn),
    h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, 'Headers'), headersTa),
    h('div', { class: 'field-row' }, connectBtn, statusEl),
    logEl,
    h('div', { class: 'field-row' }, msgIn, sendBtn),
    h('div', { class: 'hint' }, '最小可用 WebSocket 客户端：支持 ws:// 与 wss://、文本消息、ping→自动 pong、接收二进制（显示 base64）；不处理分片与压缩扩展。关闭本窗口会自动断开。'),
  );
  openModal('WebSocket', content, { width: 720 });
}

// ---------------------------------------------------------------- 集合设置（名称/描述/集合级脚本）

function openCollectionSettingsModal(col) {
  if (!Array.isArray(col.variables)) col.variables = [];
  const nameIn = h('input', { class: 'text-input' });
  nameIn.value = col.name || '';
  nameIn.addEventListener('input', () => { col.name = nameIn.value; scheduleSave(); renderSidebar(); });
  const descIn = h('input', { class: 'text-input', placeholder: '集合描述（可空）' });
  descIn.value = col.description || '';
  descIn.addEventListener('input', () => { col.description = descIn.value; scheduleSave(); });
  const pre = h('textarea', { class: 'body-textarea script-ta', spellcheck: 'false', placeholder: '// 集合里所有请求发送前都会执行' });
  pre.value = col.preRequestScript || '';
  pre.addEventListener('input', () => { col.preRequestScript = pre.value; scheduleSave(); });
  const post = h('textarea', { class: 'body-textarea script-ta', spellcheck: 'false', placeholder: '// 集合里所有请求返回后都会执行（可写 pm.test 断言）' });
  post.value = col.testScript || '';
  post.addEventListener('input', () => { col.testScript = post.value; scheduleSave(); });

  const auth = col.auth || (col.auth = { type: 'none', token: '', username: '', password: '', apiKey: { key: '', value: '', placement: 'header' } });
  if (auth.type === 'inherit') auth.type = 'none';
  const authSel = h('select', { class: 'text-input' },
    [['none', '无'], ['bearer', 'Bearer Token'], ['basic', 'Basic 认证'], ['apikey', 'API Key']].map(([v, l]) => h('option', { value: v }, l)));
  authSel.value = auth.type || 'none';
  const authFields = h('div', { class: 'form-col' });
  const renderAuthFields = () => {
    authFields.innerHTML = '';
    if (auth.type === 'bearer') {
      const t = h('input', { class: 'text-input', placeholder: 'Token', spellcheck: 'false' });
      t.value = auth.token || '';
      t.addEventListener('input', () => { auth.token = t.value; scheduleSave(); });
      authFields.append(h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, 'Token'), t));
    } else if (auth.type === 'basic') {
      const u = h('input', { class: 'text-input', placeholder: '用户名', spellcheck: 'false' });
      u.value = auth.username || '';
      u.addEventListener('input', () => { auth.username = u.value; scheduleSave(); });
      const pw = h('input', { class: 'text-input', type: 'password', placeholder: '密码' });
      pw.value = auth.password || '';
      pw.addEventListener('input', () => { auth.password = pw.value; scheduleSave(); });
      authFields.append(
        h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '用户名'), u),
        h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '密码'), pw),
      );
    } else if (auth.type === 'apikey') {
      if (!auth.apiKey) auth.apiKey = { key: '', value: '', placement: 'header' };
      const k = h('input', { class: 'text-input', placeholder: 'Key 名称', spellcheck: 'false' });
      k.value = auth.apiKey.key || '';
      k.addEventListener('input', () => { auth.apiKey.key = k.value; scheduleSave(); });
      const v = h('input', { class: 'text-input', placeholder: 'Key 值', spellcheck: 'false' });
      v.value = auth.apiKey.value || '';
      v.addEventListener('input', () => { auth.apiKey.value = v.value; scheduleSave(); });
      const where = h('select', { class: 'text-input' }, h('option', { value: 'header' }, 'Header'), h('option', { value: 'query' }, 'Query 参数'));
      where.value = auth.apiKey.placement || 'header';
      where.addEventListener('change', () => { auth.apiKey.placement = where.value; scheduleSave(); });
      authFields.append(
        h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, 'Key'), k),
        h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, 'Value'), v),
        h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '位置'), where),
      );
    }
  };
  authSel.addEventListener('change', () => {
    auth.type = authSel.value;
    scheduleSave();
    renderAuthFields();
  });
  renderAuthFields();

  openModal('集合设置 · ' + col.name, h('div', { class: 'form-col' },
    h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '名称'), nameIn),
    h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '描述'), descIn),
    h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '默认认证'), authSel),
    authFields,
    h('div', { class: 'script-label' }, '集合级 请求前脚本'),
    pre,
    h('div', { class: 'script-label' }, '集合级 测试脚本'),
    post,
    h('div', { class: 'hint' }, '集合级脚本对该集合下所有请求生效（顺序：集合 → 文件夹 → 请求）。单个请求也可以在「脚本」页写自己的脚本。'),
  ), { width: 640 });
}

// ---------------------------------------------------------------- Collection Runner

function summarizeRunner(results, totalMs, iterations, requestsPerIter) {
  const totalRequests = results.length;
  const passedRequests = results.filter((r) => r.ok && !(r.tests || []).some((t) => !t.pass)).length;
  let totalTests = 0;
  let passedTests = 0;
  for (const r of results) {
    for (const t of r.tests || []) { totalTests += 1; if (t.pass) passedTests += 1; }
  }
  return {
    totalRequests,
    passedRequests,
    failedRequests: totalRequests - passedRequests,
    totalTests,
    passedTests,
    failedTests: totalTests - passedTests,
    totalMs,
    iterations,
    requestsPerIter,
    finishedAt: new Date().toLocaleString(),
  };
}

function renderRunnerRow(rec) {
  const tests = rec.tests || [];
  const passed = tests.filter((t) => t.pass).length;
  const failed = !rec.ok || passed !== tests.length;
  return h('div', { class: 'runner-row' + (failed ? ' fail' : '') },
    h('span', { class: 'runner-iter' }, '#' + rec.iteration),
    methodBadge(rec.method),
    h('span', { class: 'runner-name', title: rec.url || '' }, rec.name),
    h('span', { class: 'runner-status ' + (rec.ok ? 'ok' : 'err') }, rec.ok ? String(rec.status) : '失败'),
    h('span', { class: 'runner-tests' }, tests.length ? `${passed}/${tests.length}` : '—'),
    h('span', { class: 'runner-ms' }, `${rec.durationMs || 0} ms`),
    rec.error ? h('span', { class: 'runner-err', title: rec.error }, rec.error) : null,
  );
}

function openRunnerModal(presetColId) {
  if (!db.collections.length) { toast('还没有集合，无法运行', 'err'); return; }
  const colSel = h('select', { class: 'text-input' }, db.collections.map((c) => h('option', { value: c.id }, `${c.name}（${countRequests(c.items)} 个请求）`)));
  if (presetColId && db.collections.some((c) => c.id === presetColId)) colSel.value = presetColId;
  const itersIn = h('input', { class: 'text-input', type: 'number', min: '1', max: '10000' });
  itersIn.value = '1';
  const delayIn = h('input', { class: 'text-input', type: 'number', min: '0', max: '60000' });
  delayIn.value = '0';
  const concIn = h('input', { class: 'text-input', type: 'number', min: '1', max: '50' });
  concIn.value = '1';
  const stopCb = h('input', { type: 'checkbox' });
  const dataInfo = h('div', { class: 'hint' }, '可选：CSV（首行表头）或 JSON 数组，每次迭代取一行，字段名可写 {{字段名}}');
  let dataRows = [];
  let running = false;
  let lastResults = null;
  let lastSummary = null;

  const pickBtn = h('button', { class: 'btn', onclick: async () => {
    const path = await api.openAnyFile();
    if (!path) return;
    try {
      const text = await api.readTextFile(path);
      dataRows = parseDataFile(path, text);
      dataInfo.textContent = `已加载 ${dataRows.length} 行数据（${path.split('/').pop()}）`;
      if (dataRows.length > 1) itersIn.value = String(dataRows.length);
    } catch (e) {
      toast('数据文件解析失败: ' + (e && e.message ? e.message : e), 'err');
    }
  } }, '选择数据文件…');

  const listEl = h('div', { class: 'runner-list' });
  const summaryEl = h('div', { class: 'runner-summary' }, '还没运行');
  const diffEl = h('div', { class: 'runner-diff hint' });
  const exportBtns = h('div', { class: 'runner-exports' });

  const exportTo = async (kind) => {
    if (!lastResults) return;
    const colName = colSel.options[colSel.selectedIndex] ? colSel.options[colSel.selectedIndex].textContent.replace(/（.*$/, '') : 'pulse';
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    let content;
    let defName;
    if (kind === 'json') {
      content = JSON.stringify({ summary: lastSummary, results: lastResults }, null, 2);
      defName = `${colName}_run_${stamp}.json`;
    } else if (kind === 'html') {
      content = buildHtmlReport(lastResults, lastSummary, `${colName} 运行报告`);
      defName = `${colName}_run_${stamp}.html`;
    } else {
      content = buildJUnit(lastResults, lastSummary);
      defName = `${colName}_run_${stamp}.xml`;
    }
    const path = await api.saveTextFileDialog(defName);
    if (!path) return;
    try {
      await api.writeTextFile(path, content);
      toast('已导出: ' + path);
    } catch (e) {
      toast('导出失败: ' + (e && e.message ? e.message : e), 'err');
    }
  };

  const runBtn = h('button', { class: 'btn btn-primary', onclick: () => run() }, '开始运行');

  function failingKeysOf(results) {
    const keys = new Set();
    for (const r of results) {
      for (const t of r.tests || []) if (!t.pass) keys.add(`${r.name} :: ${t.name}`);
      if (!r.ok) keys.add(`${r.name} :: (请求失败)`);
    }
    return keys;
  }

  async function run() {
    if (running) return;
    const col = db.collections.find((c) => c.id === colSel.value);
    if (!col) return;
    const flat = flattenRequests(col.items);
    if (!flat.length) { toast('这个集合里没有请求', 'err'); return; }
    const iterations = Math.max(1, Math.min(10000, Number(itersIn.value) || 1));
    const delayMs = Math.max(0, Number(delayIn.value) || 0);
    const concurrency = Math.max(1, Math.min(50, Number(concIn.value) || 1));
    const stopOnFail = stopCb.checked;
    running = true;
    runBtn.disabled = true;
    runBtn.textContent = '运行中…';
    listEl.innerHTML = '';
    exportBtns.innerHTML = '';
    diffEl.textContent = '';
    summaryEl.textContent = '运行中…';
    summaryEl.className = 'runner-summary';
    const t0 = Date.now();
    const results = [];
    let stoppedEarly = false;

    // 任务列表（迭代 × 请求）
    const tasks = [];
    for (let it = 1; it <= iterations; it += 1) {
      const row = dataRows.length ? dataRows[(it - 1) % dataRows.length] : {};
      for (const { req } of flat) tasks.push({ it, req, row });
    }

    let next = 0;
    const one = async (task) => {
      const { it, req, row } = task;
      const out = await runOne({
        draft: req,
        collectionId: col.id,
        requestId: req.id,
        localVars: { ...row },
        iteration: it,
        requestName: req.name,
      });
      const resp = out.response || { ok: false, status: 0, error: out.error || '未发送', durationMs: 0 };
      const tests = out.testResults || [];
      const rec = {
        iteration: it,
        name: req.name || req.url,
        method: req.method,
        url: out.built ? out.built.url : req.url,
        ok: !!resp.ok,
        status: resp.status || 0,
        durationMs: resp.durationMs || 0,
        tests,
        error: resp.error || out.error || '',
        logs: out.logs || [],
      };
      results.push(rec);
      listEl.append(renderRunnerRow(rec));
      listEl.scrollTop = listEl.scrollHeight;
      const failed = !rec.ok || tests.some((t) => !t.pass);
      if (failed && stopOnFail) stoppedEarly = true;
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    };

    const worker = async () => {
      while (!stoppedEarly) {
        const k = next;
        next += 1;
        if (k >= tasks.length) return;
        await one(tasks[k]);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()));

    const summary = summarizeRunner(results, Date.now() - t0, iterations, flat.length);
    lastResults = results;
    lastSummary = summary;
    summaryEl.textContent = `共 ${summary.totalRequests} 次请求：通过 ${summary.passedRequests}，失败 ${summary.failedRequests}；断言 ${summary.passedTests}/${summary.totalTests} 通过；总耗时 ${summary.totalMs} ms`
      + (concurrency > 1 ? `（并发 ${concurrency}）` : '')
      + (stoppedEarly ? '（遇失败提前停止）' : '');
    summaryEl.className = 'runner-summary ' + (summary.failedRequests || summary.failedTests ? 'has-fail' : 'all-ok');

    // 与上次运行对比（新增失败 / 已修复）
    const rhStore = db.runHistory || (db.runHistory = {});
    const prev = (rhStore[col.id] || [])[0] || null;
    const curKeys = failingKeysOf(results);
    if (prev && Array.isArray(prev.failedKeys)) {
      const prevSet = new Set(prev.failedKeys);
      const fixed = [...prevSet].filter((k) => !curKeys.has(k));
      const newly = [...curKeys].filter((k) => !prevSet.has(k));
      const still = [...curKeys].filter((k) => prevSet.has(k));
      const lines = [`对比上次（${new Date(prev.ts).toLocaleTimeString()}）：已修复 ${fixed.length}，新增失败 ${newly.length}，仍失败 ${still.length}`];
      if (newly.length) lines.push('新增失败：' + newly.join('；'));
      if (fixed.length) lines.push('已修复：' + fixed.join('；'));
      diffEl.textContent = lines.join('\n');
      diffEl.style.whiteSpace = 'pre-wrap';
    } else {
      diffEl.textContent = '（第一次运行这个集合，下次会显示与本次的对比）';
    }
    rhStore[col.id] = [
      { ts: Date.now(), total: summary.totalRequests, failed: summary.failedRequests, failedTests: summary.failedTests, failedKeys: [...curKeys] },
      ...(rhStore[col.id] || []),
    ].slice(0, 5);
    scheduleSave();

    exportBtns.append(
      h('button', { class: 'btn', onclick: () => exportTo('json') }, '导出 JSON'),
      h('button', { class: 'btn', onclick: () => exportTo('html') }, '导出 HTML'),
      h('button', { class: 'btn', onclick: () => exportTo('junit') }, '导出 JUnit XML'),
    );
    running = false;
    runBtn.disabled = false;
    runBtn.textContent = '开始运行';
  }

  const content = h('div', { class: 'form-col runner-modal' },
    h('div', { class: 'runner-form' },
      h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '集合'), colSel),
      h('div', { class: 'field-row' },
        h('span', { class: 'field-label' }, '迭代次数'), itersIn,
        h('span', { class: 'field-label' }, '间隔 ms'), delayIn,
        h('span', { class: 'field-label' }, '并发'), concIn,
        h('label', { class: 'check-row' }, stopCb, '遇失败停止'),
      ),
      h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '数据文件'), pickBtn),
      dataInfo,
      h('div', { class: 'field-row' }, runBtn, summaryEl),
      diffEl,
    ),
    listEl,
    exportBtns,
    h('div', { class: 'hint' }, '提示：断言写在「脚本」页的测试脚本里（pm.test），集合/文件夹级脚本会先执行。每次请求都会跑一遍前置脚本 → 发送 → 断言。并发 > 1 用 Promise 池并发打请求，结果按完成顺序追加；跑完会显示跟上次运行的对比。'),
  );
  openModal('集合运行 · Collection Runner', content, { width: 860 });
}

// ---------------------------------------------------------------- 定时监控（Monitor）

let monitorTimer = null;

async function runMonitor(m) {
  if (m._running) return;
  m._running = true;
  try {
    const col = db.collections.find((c) => c.id === m.collectionId);
    if (!col) {
      m.lastStatus = 'fail';
      m.lastMsg = '集合不存在';
      m.lastRunAt = Date.now();
      scheduleSave();
      return;
    }
    const flat = flattenRequests(col.items);
    const t0 = Date.now();
    let passed = 0;
    let testsTotal = 0;
    let testsPassed = 0;
    for (const { req } of flat) {
      const out = await runOne({ draft: req, collectionId: col.id, requestId: req.id, localVars: {}, iteration: 1, requestName: req.name });
      const resp = out.response || { ok: false, status: 0, error: out.error || '未发送', durationMs: 0 };
      const tests = out.testResults || [];
      const ok = !!resp.ok && !tests.some((t) => !t.pass);
      if (ok) passed += 1;
      testsTotal += tests.length;
      testsPassed += tests.filter((t) => t.pass).length;
    }
    const total = flat.length;
    const failed = total - passed;
    m.lastRunAt = Date.now();
    m.lastStatus = failed ? 'fail' : 'ok';
    m.lastMsg = `${passed}/${total} 请求通过` + (testsTotal ? `，断言 ${testsPassed}/${testsTotal}` : '');
    if (!Array.isArray(m.history)) m.history = [];
    m.history.unshift({ ts: m.lastRunAt, total, passed, failed, testsTotal, testsPassed, ms: Date.now() - t0 });
    if (m.history.length > 30) m.history.length = 30;
    scheduleSave();
    if (failed) toast(`监控「${m.name}」失败: ${m.lastMsg}`, 'err');
    if (state.monitorModalRefresh) state.monitorModalRefresh();
  } catch (e) {
    m.lastStatus = 'fail';
    m.lastMsg = '运行出错: ' + (e && e.message ? e.message : e);
    m.lastRunAt = Date.now();
    scheduleSave();
  } finally {
    m._running = false;
  }
}

function monitorTick() {
  const now = Date.now();
  for (const m of db.monitors || []) {
    if (!m.enabled) continue;
    const interval = Math.max(1, Number(m.intervalMin) || 5) * 60000;
    if (now - (m.lastRunAt || 0) >= interval) runMonitor(m);
  }
}

function openMonitorModal() {
  if (!db.collections.length) { toast('还没有集合', 'err'); return; }
  const listWrap = h('div', { class: 'monitor-list' });

  const renderList = () => {
    listWrap.innerHTML = '';
    if (!db.monitors.length) {
      listWrap.append(h('div', { class: 'empty-hint' }, '还没有定时监控。在下面选一个集合 + 间隔，点「新建监控」。'));
      return;
    }
    for (const m of db.monitors) {
      const col = db.collections.find((c) => c.id === m.collectionId);
      const cb = h('input', { type: 'checkbox', title: '启用' });
      cb.checked = !!m.enabled;
      cb.addEventListener('change', () => {
        m.enabled = cb.checked;
        if (cb.checked) m.lastRunAt = Date.now(); // 启用后先等一个间隔
        scheduleSave();
        renderList();
      });
      const intervalIn = h('input', { class: 'text-input monitor-interval', type: 'number', min: '1' });
      intervalIn.value = String(m.intervalMin || 5);
      intervalIn.addEventListener('input', () => { m.intervalMin = Math.max(1, Number(intervalIn.value) || 5); scheduleSave(); });
      const stCls = m.lastStatus === 'ok' ? 'ok' : m.lastStatus === 'fail' ? 'bad' : 'muted';
      const lastText = m.lastRunAt
        ? `${new Date(m.lastRunAt).toLocaleTimeString()} · ${m.lastMsg || ''}`
        : '还没运行过';
      listWrap.append(h('div', { class: 'monitor-row' },
        cb,
        h('span', { class: 'monitor-name', title: col ? col.name : '集合已删除' }, m.name || (col ? col.name : '（集合已删除）')),
        intervalIn,
        h('span', { class: 'hint' }, '分钟'),
        h('span', { class: 'monitor-last ' + stCls }, lastText),
        h('button', { class: 'btn', onclick: async () => { await runMonitor(m); renderList(); } }, '立即运行'),
        h('button', { class: 'icon-btn', title: '删除', onclick: () => { db.monitors = db.monitors.filter((x) => x.id !== m.id); scheduleSave(); renderList(); } }, '✕'),
      ));
    }
  };

  const colSel = h('select', { class: 'text-input' }, db.collections.map((c) => h('option', { value: c.id }, c.name)));
  const newInterval = h('input', { class: 'text-input monitor-interval', type: 'number', min: '1' });
  newInterval.value = '5';

  const content = h('div', { class: 'form-col monitor-modal' },
    listWrap,
    h('div', { class: 'field-row' },
      h('span', { class: 'field-label' }, '新建监控'),
      colSel,
      newInterval,
      h('span', { class: 'hint' }, '分钟'),
      h('button', { class: 'btn btn-primary', onclick: () => {
        const col = db.collections.find((c) => c.id === colSel.value);
        if (!col) return;
        db.monitors.push({
          id: uid(),
          name: col.name,
          collectionId: col.id,
          intervalMin: Math.max(1, Number(newInterval.value) || 5),
          enabled: true,
          lastRunAt: Date.now(),
          lastStatus: 'never',
          lastMsg: '',
          history: [],
        });
        scheduleSave();
        renderList();
        toast('已新建监控：' + col.name);
      } }, '新建监控'),
    ),
    h('div', { class: 'hint' }, '定时监控在 Pulse 打开期间生效（每 20 秒检查一次是否到点）；跑的是整个集合：前置脚本 → 发送 → 断言。失败会弹 toast。'),
  );

  state.monitorModalRefresh = renderList;
  renderList();
  openModal('定时监控 Monitor', content, { width: 760 });
}

// ---------------------------------------------------------------- 环境变量

const GLOBAL_ID = '__global__';

function openEnvModal() {
  let editId = db.activeEnvId || (db.environments[0] && db.environments[0].id) || GLOBAL_ID;
  const root = h('div', { class: 'env-modal' });
  const left = h('div', { class: 'env-list' });
  const right = h('div', { class: 'env-detail' });

  const listItems = () => [
    { id: GLOBAL_ID, name: '全局变量', isGlobal: true },
    ...db.environments.map((e) => ({ id: e.id, name: e.name, isGlobal: false })),
    ...db.collections.map((c) => ({ id: c.id, name: '集合 · ' + c.name, isGlobal: false })),
  ];

  const renderLeft = () => {
    left.innerHTML = '';
    for (const it of listItems()) {
      left.append(
        h('div', { class: 'env-item' + (it.id === editId ? ' active' : ''), onclick: () => { editId = it.id; render(); } },
          h('span', {}, it.name),
          !it.isGlobal && it.id === db.activeEnvId ? h('span', { class: 'env-using' }, '使用中') : null,
        ),
      );
    }
    left.append(h('button', { class: 'btn btn-ghost', onclick: () => {
      const env = { id: uid(), name: '新环境', vars: [{ key: '', value: '', enabled: true }] };
      db.environments.push(env);
      editId = env.id;
      scheduleSave();
      renderEnvSelect();
      render();
    } }, '＋ 新建环境'));
  };

  const render = () => {
    renderLeft();
    right.innerHTML = '';

    if (editId === GLOBAL_ID) {
      right.append(
        h('div', { class: 'hint' }, '全局变量对所有请求生效。同名优先级：环境 > 集合 > 全局。写 {{变量名}} 即会替换（还支持 {{$randomInt}}、{{$timestamp}}、{{$guid}} 等动态变量）。'),
        kvTable(db.globals, { placeholderKey: '变量名', placeholderValue: '值', onChange: () => scheduleSave() }),
      );
      return;
    }

    const col = db.collections.find((c) => c.id === editId);
    if (col) {
      if (!Array.isArray(col.variables)) col.variables = [];
      right.append(
        h('div', { class: 'hint' }, `集合「${col.name}」的变量：只对该集合里的请求生效（优先级：环境 > 集合 > 全局）。`),
        kvTable(col.variables, { placeholderKey: '变量名', placeholderValue: '值', onChange: () => scheduleSave() }),
      );
      return;
    }

    const env = db.environments.find((e) => e.id === editId);
    if (!env) {
      right.append(h('div', { class: 'empty-hint' }, '点左侧「新建环境」来创建一组变量'));
      return;
    }
    const nameIn = h('input', { class: 'text-input', placeholder: '环境名称' });
    nameIn.value = env.name || '';
    nameIn.addEventListener('input', () => { env.name = nameIn.value; scheduleSave(); renderEnvSelect(); renderLeft(); });
    const delBtn = h('button', { class: 'btn btn-danger', onclick: () => {
      db.environments = db.environments.filter((e2) => e2.id !== env.id);
      if (db.activeEnvId === env.id) db.activeEnvId = null;
      editId = db.environments[0] ? db.environments[0].id : GLOBAL_ID;
      scheduleSave();
      renderEnvSelect();
      render();
      toast('已删除环境');
    } }, '删除环境');
    const useBtn = h('button', { class: 'btn' + (db.activeEnvId === env.id ? ' btn-primary' : ''), onclick: () => {
      db.activeEnvId = db.activeEnvId === env.id ? null : env.id;
      scheduleSave();
      renderEnvSelect();
      render();
    } }, db.activeEnvId === env.id ? '取消使用' : '设为当前环境');

    right.append(
      h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '名称'), nameIn),
      h('div', { class: 'env-btns' }, useBtn, delBtn),
      h('div', { class: 'hint' }, '在 URL / Header / Body 里写 {{变量名}}，发送时会替换成当前环境的值。'),
      kvTable(env.vars, { placeholderKey: '变量名', placeholderValue: '值', onChange: () => scheduleSave() }),
    );
  };

  root.append(left, right);
  render();
  openModal('变量（全局 / 环境 / 集合）', root, { width: 720 });
}

// ---------------------------------------------------------------- 设置

function openSettingsModal() {
  const s = db.settings;
  const timeoutIn = h('input', { class: 'text-input', type: 'number', min: '100', step: '1000' });
  timeoutIn.value = String(s.timeoutMs || 60000);
  timeoutIn.addEventListener('input', () => { s.timeoutMs = Math.max(100, Number(timeoutIn.value) || 60000); scheduleSave(); });

  const followCb = h('input', { type: 'checkbox' });
  followCb.checked = s.followRedirects !== false;
  followCb.addEventListener('change', () => { s.followRedirects = followCb.checked; scheduleSave(); });

  const verifyCb = h('input', { type: 'checkbox' });
  verifyCb.checked = s.verifyTls !== false;
  verifyCb.addEventListener('change', () => { s.verifyTls = verifyCb.checked; scheduleSave(); });

  const pathBox = h('input', { class: 'text-input', readonly: true });
  api.dataFilePath().then((p) => { pathBox.value = p; }).catch(() => {});

  const proxyIn = h('input', { class: 'text-input', placeholder: '如 http://127.0.0.1:7890（可空）' });
  proxyIn.value = s.proxy || '';
  proxyIn.addEventListener('input', () => { s.proxy = proxyIn.value; scheduleSave(); });

  // mTLS 客户端证书 / 自定义 CA
  const tlsFileRows = [];
  for (const [key, label] of [['clientCert', '客户端证书'], ['clientKey', '客户端私钥'], ['caCert', '自定义 CA']]) {
    const inp = h('input', { class: 'text-input', placeholder: '未选择（PEM 文件）', readonly: true });
    inp.value = s[key] || '';
    const setPath = (p) => { s[key] = p; inp.value = p; scheduleSave(); };
    inp.addEventListener('click', async () => {
      const p = await api.openAnyFile();
      if (p) setPath(p);
    });
    tlsFileRows.push(h('div', { class: 'field-row' },
      h('span', { class: 'field-label' }, label),
      inp,
      h('button', { class: 'btn btn-ghost', onclick: () => setPath('') }, '清除'),
    ));
  }

  const cookieLabel = h('div', { class: 'hint' });
  const cookieList = h('div', { class: 'cookie-list' });
  const renderCookies = () => {
    const list = db.cookies || [];
    cookieLabel.textContent = list.length
      ? `共 ${list.length} 个 Cookie（响应里的 Set-Cookie 自动保存，同域请求自动带上）`
      : '还没有 Cookie（响应里的 Set-Cookie 会自动保存）';
    cookieList.innerHTML = '';
    for (const c of list) {
      cookieList.append(h('div', { class: 'cookie-row' },
        h('span', { class: 'cookie-name' }, c.name),
        h('span', { class: 'cookie-val', title: c.value }, c.value),
        h('span', { class: 'cookie-domain' }, c.domain + (c.path || '/')),
        h('button', { class: 'icon-btn', title: '删除这条 Cookie', onclick: () => { db.cookies = db.cookies.filter((x) => x !== c); scheduleSave(); renderCookies(); } }, '✕'),
      ));
    }
  };
  renderCookies();

  const content = h('div', { class: 'form-col' },
    h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '超时 (毫秒)'), timeoutIn),
    h('label', { class: 'check-row' }, followCb, '自动跟随重定向'),
    h('label', { class: 'check-row' }, verifyCb, '校验 HTTPS 证书（关闭可访问自签名 / 内网证书站点）'),
    h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, '代理'), proxyIn),
    ...tlsFileRows,
    h('div', { class: 'field-row' },
      h('span', { class: 'field-label' }, 'Cookie'),
      h('button', { class: 'btn', onclick: () => { db.cookies = []; scheduleSave(); renderCookies(); toast('已清空 Cookie'); } }, '清空 Cookie'),
    ),
    cookieLabel,
    cookieList,
    h('div', { class: 'field-row' },
      h('span', { class: 'field-label' }, '版本'),
      h('span', { class: 'hint', style: 'flex:1' }, 'v' + APP_VERSION),
      h('button', { class: 'btn', onclick: async (e) => {
        const btn = e && e.currentTarget;
        if (btn) btn.disabled = true;
        try {
          const r = await api.checkUpdate();
          if (!r || !r.ok) { toast('检查更新失败: ' + ((r && r.error) || '未知错误'), 'err'); return; }
          if (!r.hasUpdate) { toast('已是最新版本 v' + r.current); return; }
          toast(`发现新版本 v${r.latest}（当前 v${r.current}），正在打开下载页…`);
          try { await api.openExternal(r.url); } catch (e) { toast('打开浏览器失败: ' + (e && e.message ? e.message : e), 'err'); }
        } finally {
          if (btn) btn.disabled = false;
        }
      } }, '检查更新'),
    ),
    h('div', { class: 'form-label' }, '数据文件'),
    pathBox,
    h('div', { class: 'hint' }, 'mTLS：同时选「客户端证书」+「客户端私钥」才生效；自定义 CA 用于内网自签根证书（只取 PEM 里第一张证书）。集合、环境、历史、Cookie 全部存在这一个 JSON 文件里，可直接复制备份。'),
  );
  openModal('设置', content, { width: 560 });
}

// ---------------------------------------------------------------- Modal

function openModal(title, contentEl, opts = {}) {
  closeModal();
  const root = document.getElementById('modal-root');
  const card = h('div', { class: 'modal-card' + (opts.width ? '' : '') },
    h('div', { class: 'modal-head' },
      h('span', { class: 'modal-title' }, title),
      h('button', { class: 'icon-btn', onclick: closeModal }, '✕'),
    ),
    h('div', { class: 'modal-body' }, contentEl),
  );
  if (opts.width) card.style.width = opts.width + 'px';
  const overlay = h('div', { class: 'modal-overlay' }, card);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) closeModal(); });
  root.append(overlay);
  document.addEventListener('keydown', escClose);
}

function escClose(e) {
  if (e.key === 'Escape') closeModal();
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
  document.removeEventListener('keydown', escClose);
  state.monitorModalRefresh = null;
  if (state.wsModalCleanup) {
    try { state.wsModalCleanup(); } catch { /* ignore */ }
    state.wsModalCleanup = null;
  }
  if (state.loadCleanup) {
    try { state.loadCleanup(); } catch { /* ignore */ }
    state.loadCleanup = null;
  }
}

// ---------------------------------------------------------------- 快捷键 & 启动

function onGlobalKey(e) {
  const mod = e.metaKey || e.ctrlKey;
  if (!mod) return;
  const k = e.key.toLowerCase();
  if (k === 'enter') { e.preventDefault(); sendActive(); }
  else if (k === 's') { e.preventDefault(); saveCurrent(); }
  else if (k === 't') { e.preventDefault(); newTab(); }
}

function seedIfEmpty() {
  if (db.collections.length || db.environments.length) return;
  db.environments.push({
    id: uid(),
    name: '示例环境',
    vars: [
      { key: 'base_url', value: 'https://httpbin.org', enabled: true },
      { key: 'token', value: '', enabled: true },
    ],
  });
  db.collections.push({
    id: uid(),
    name: '示例',
    items: [
      newRequest({ id: uid(), name: 'GET 查询参数', method: 'GET', url: '{{base_url}}/get?page=1&size=10' }),
      newRequest({
        id: uid(),
        name: 'POST JSON',
        method: 'POST',
        url: '{{base_url}}/post',
        bodyMode: 'json',
        bodyText: '{\n  "name": "阿恒",\n  "tags": ["api", "test"]\n}',
      }),
    ],
  });
  scheduleSave();
}

async function init() {
  await loadDb();
  if (!Array.isArray(db.monitors)) db.monitors = [];
  seedIfEmpty();
  buildShell();
  state.expanded.add(db.collections[0]?.id);
  for (const c of db.collections) state.expanded.add(c.id);
  renderAll();
  if (!state.tabs.length) newTab();
  document.addEventListener('keydown', onGlobalKey);
  window.addEventListener('resize', () => { if (state.rawGutterSync) state.rawGutterSync(); });
  wireCloseRequest();
  window.addEventListener('error', (e) => console.error('[pulse] 运行时错误', e.message));
  if (monitorTimer) clearInterval(monitorTimer);
  monitorTimer = setInterval(monitorTick, 20000);
}

init().catch((e) => {
  console.error(e);
  const app = document.getElementById('app');
  if (app) app.textContent = '启动失败: ' + (e && e.message ? e.message : String(e));
});
