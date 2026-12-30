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
