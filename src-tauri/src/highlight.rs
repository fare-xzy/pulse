// JSONC 语法高亮（给 raw JSON 编辑器用）：在 Rust 侧把整篇文本扫一遍，按行吐出带 span 的 HTML。
// 前端大文本（18 万字符）初始渲染时调一次；之后每次编辑只需要前端对变化的那一行重算/替换，
// 不再占 WebView 主线程去扫整篇文本。

fn esc(s: &str, out: &mut String) {
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            _ => out.push(ch),
        }
    }
}

fn push_span(out: &mut String, cls: &str, s: &str) {
    out.push_str("<span class=\"");
    out.push_str(cls);
    out.push_str("\">");
    esc(s, out);
    out.push_str("</span>");
}

fn is_word(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_'
}

fn highlight_line(line: &str, in_block: &mut bool) -> String {
    let bytes = line.as_bytes();
    let n = bytes.len();
    let mut out = String::with_capacity(n + n / 3 + 32);
    let mut i = 0usize;

    // 延续上一行未闭合的块注释
    if *in_block {
        if let Some(pos) = line.find("*/") {
            push_span(&mut out, "j-com", &line[..pos + 2]);
            *in_block = false;
            i = pos + 2;
        } else {
            push_span(&mut out, "j-com", line);
            return out;
        }
    }

    while i < n {
        let b = bytes[i];
        if b == b' ' || b == b'\t' || b == b'\r' {
            out.push(b as char);
            i += 1;
            continue;
        }
        // 行注释 //
        if b == b'/' && i + 1 < n && bytes[i + 1] == b'/' {
            push_span(&mut out, "j-com", &line[i..]);
            break;
        }
        // 块注释 /* （本行没闭合就记状态给下一行）
        if b == b'/' && i + 1 < n && bytes[i + 1] == b'*' {
            let start = i;
            i += 2;
            let mut closed = false;
            while i + 1 < n {
                if bytes[i] == b'*' && bytes[i + 1] == b'/' {
                    i += 2;
                    closed = true;
                    break;
                }
                i += 1;
            }
            if closed {
                push_span(&mut out, "j-com", &line[start..i]);
            } else {
                *in_block = true;
                push_span(&mut out, "j-com", &line[start..]);
                break;
            }
            continue;
        }
        // 字符串（后面跟 [ \t]*: 时算 key）
        if b == b'"' {
            let start = i;
            i += 1;
            while i < n {
                if bytes[i] == b'\\' {
                    i += 1;
                    if i < n {
                        let ch = line[i..].chars().next().unwrap();
                        i += ch.len_utf8();
                    }
                    continue;
                }
                if bytes[i] == b'"' {
                    i += 1;
                    break;
                }
                let ch = line[i..].chars().next().unwrap();
                i += ch.len_utf8();
            }
            let mut k = i;
            while k < n && (bytes[k] == b' ' || bytes[k] == b'\t') {
                k += 1;
            }
            let is_key = k < n && bytes[k] == b':';
            if is_key {
                i = k + 1;
            }
            push_span(&mut out, if is_key { "j-key" } else { "j-str" }, &line[start..i]);
            continue;
        }
        // 布尔 / null（词边界）
        let word = |w: &str| -> bool {
            let wb = w.as_bytes();
            i + wb.len() <= n && &bytes[i..i + wb.len()] == wb
        };
        let before_ok = i == 0 || !is_word(bytes[i - 1]);
        let boundary = |after: usize| -> bool { after >= n || !is_word(bytes[after]) };
        if before_ok && word("true") && boundary(i + 4) {
            push_span(&mut out, "j-bool", &line[i..i + 4]);
            i += 4;
            continue;
        }
        if before_ok && word("false") && boundary(i + 5) {
            push_span(&mut out, "j-bool", &line[i..i + 5]);
            i += 5;
            continue;
        }
        if before_ok && word("null") && boundary(i + 4) {
            push_span(&mut out, "j-null", &line[i..i + 4]);
            i += 4;
            continue;
        }
        // 数字
        if b == b'-' || b.is_ascii_digit() {
            let start = i;
            i += 1;
            while i < n {
                let c = bytes[i];
                if c.is_ascii_digit() || c == b'.' || c == b'e' || c == b'E' || c == b'+' || c == b'-' {
                    i += 1;
                } else {
                    break;
                }
            }
            push_span(&mut out, "j-num", &line[start..i]);
            continue;
        }
        // 其它字符原样输出（多字节字符整字输出）
        let ch = line[i..].chars().next().unwrap();
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            _ => out.push(ch),
        }
        i += ch.len_utf8();
    }
    out
}

/// 整篇文本 → 每一行的高亮 HTML（数组长度 = 按 `\n` 切分的行数）。
pub fn highlight_lines(text: &str) -> Vec<String> {
    let mut in_block = false;
    text.split('\n')
        .map(|line| highlight_line(line, &mut in_block))
        .collect()
}

#[tauri::command]
pub fn json_highlight_lines(text: String) -> Vec<String> {
    highlight_lines(&text)
}

#[tauri::command]
pub fn json_highlight(text: String) -> String {
    highlight_lines(&text).join("\n")
}

#[cfg(test)]
mod tests {
    use super::{highlight_lines, json_highlight};

    #[test]
    fn highlights_jsonc() {
        let src = "{\n  \"a\": 1, // 注释\n  \"b\": \"http://x/y\",\n  \"c\": [true, null]\n}";
        let html = json_highlight(src.to_string());
        assert!(html.contains("<span class=\"j-key\">\"a\":</span>"));
        assert!(html.contains("<span class=\"j-num\">1</span>"));
        assert!(html.contains("<span class=\"j-com\">// 注释</span>"));
        assert!(html.contains("<span class=\"j-str\">\"http://x/y\"</span>"));
        assert!(html.contains("<span class=\"j-bool\">true</span>"));
        assert!(html.contains("<span class=\"j-null\">null</span>"));
        assert!(!html.contains("<span class=\"j-com\">//x/y"));
    }

    #[test]
    fn escapes_html_and_keeps_chars() {
        let src = "{\"k\": \"<a>&b</a>\"}";
        let html = json_highlight(src.to_string());
        assert!(html.contains("&lt;a&gt;&amp;b&lt;/a&gt;"));
    }

    #[test]
    fn splits_lines_and_keeps_block_comment_state() {
        let src = "{\n  /* 多行\n     注释 */\n  \"a\": 1\n}";
        let lines = highlight_lines(src);
        assert_eq!(lines.len(), 5);
        assert!(lines[1].contains("<span class=\"j-com\">/* 多行</span>"));
        assert!(lines[2].contains("<span class=\"j-com\">     注释 */</span>"));
        assert!(lines[3].contains("<span class=\"j-key\">\"a\":</span>"));
        assert!(lines[3].contains("<span class=\"j-num\">1</span>"));
    }
}
