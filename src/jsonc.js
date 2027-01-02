// JSONC 工具：raw JSON 里常见的 // 与 /* */ 注释、尾逗号，发送/美化前规范化成合法 JSON。
// 注释替换成等长空格（保留换行与偏移，方便报错定位）；字符串字面量里的 // 与 /* 不动。

export function stripJsonComments(text) {
  const s = String(text ?? '');
  let out = '';
  let i = 0;
  let inStr = false;
  while (i < s.length) {
    const ch = s[i];
    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < s.length) {
        out += s[i + 1];
        i += 2;
        continue;
      }
      if (ch === '"') inStr = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && s[i + 1] === '/') {
      let j = i + 2;
      while (j < s.length && s[j] !== '\n' && s[j] !== '\r') j += 1;
      out += ' '.repeat(j - i);
      i = j;
      continue;
    }
    if (ch === '/' && s[i + 1] === '*') {
      let j = i + 2;
      while (j < s.length && !(s[j] === '*' && s[j + 1] === '/')) j += 1;
      j = Math.min(s.length, j + 2);
      out += s.slice(i, j).replace(/[^\r\n]/g, ' ');
      i = j;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

export function stripJsonTrailingCommas(text) {
  const s = String(text ?? '');
  let out = '';
  let i = 0;
  let inStr = false;
  while (i < s.length) {
    const ch = s[i];
    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < s.length) {
        out += s[i + 1];
        i += 2;
        continue;
      }
      if (ch === '"') inStr = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < s.length && /\s/.test(s[j])) j += 1;
      if (s[j] === '}' || s[j] === ']') {
        i += 1;
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

export function normalizeJsonc(text) {
  return stripJsonTrailingCommas(stripJsonComments(text));
}

export function parseJsonc(text) {
  return JSON.parse(normalizeJsonc(text));
}
