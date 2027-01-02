// Tauri 命令封装

const invoke = (...args) => window.__TAURI__.core.invoke(...args);

export function sendRequest(req) {
  return invoke('send_request', { req });
}

export function storeLoad() {
  return invoke('store_load');
}

export function storeSave(data) {
  return invoke('store_save', { data });
}

export function dataFilePath() {
  return invoke('data_file_path');
}

export async function copyText(text) {
  try {
    await window.__TAURI__.clipboardManager.writeText(String(text ?? ''));
    return true;
  } catch (e) {
    try {
      await navigator.clipboard.writeText(String(text ?? ''));
      return true;
    } catch (e2) {
      console.error('复制失败', e, e2);
      return false;
    }
  }
}

export const readTextFile = (path) => invoke('read_text_file', { path });

export const writeTextFile = (path, content) => invoke('write_text_file', { path, content });

// Rust 侧算 raw JSON 的语法高亮 HTML（大文本不占 WebView 主线程）
export const jsonHighlight = (text) => invoke('json_highlight', { text });
export const jsonHighlightLines = (text) => invoke('json_highlight_lines', { text });

function pathOf(res) {
  if (!res) return null;
  if (typeof res === 'string') return res;
  if (typeof res === 'object' && res.path) return res.path;
  return null;
}

/** 系统「打开文件」对话框 → 返回绝对路径或 null（取消） */
export async function openJsonFile() {
  try {
    const res = await window.__TAURI__.dialog.open({
      multiple: false,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    return pathOf(res);
  } catch (e) {
    console.error('打开文件对话框失败', e);
    return null;
  }
}

/** 系统「保存文件」对话框 → 返回绝对路径或 null（取消） */
export async function saveJsonFileDialog(defaultPath) {
  try {
    const res = await window.__TAURI__.dialog.save({
      defaultPath,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    return pathOf(res);
  } catch (e) {
    console.error('保存文件对话框失败', e);
    return null;
  }
}

/** 通用「打开文件」对话框（不限制后缀）→ 绝对路径或 null */
export async function openAnyFile() {
  try {
    const res = await window.__TAURI__.dialog.open({ multiple: false });
    return pathOf(res);
  } catch (e) {
    console.error('打开文件对话框失败', e);
    return null;
  }
}

export function checkUpdate() {
  return invoke('check_update');
}

export function openExternal(url) {
  return invoke('open_external', { url });
}

export function oauth2Token(args) {
  return invoke('oauth2_token', { args });
}

export function oauth2AuthCode(args) {
  return invoke('oauth2_auth_code', { args });
}

export function wsConnect(args) {
  return invoke('ws_connect', { args });
}
export function wsSend(id, text) {
  return invoke('ws_send', { id, text });
}
export function wsPoll(id) {
  return invoke('ws_poll', { id });
}
export function wsClose(id) {
  return invoke('ws_close', { id });
}

export function mockStart(port, routes) {
  return invoke('mock_start', { port, routes });
}
export function mockStop() {
  return invoke('mock_stop');
}
export function mockStatus() {
  return invoke('mock_status');
}

/** 通用「保存文件」对话框（不限制后缀，用于导出 HTML/XML 报告） */
export async function saveTextFileDialog(defaultPath) {
  try {
    const res = await window.__TAURI__.dialog.save({ defaultPath });
    return pathOf(res);
  } catch (e) {
    console.error('保存文件对话框失败', e);
    return null;
  }
}
