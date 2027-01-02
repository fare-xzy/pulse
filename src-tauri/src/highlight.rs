// JSONC 语法高亮（给 raw JSON 编辑器用）：在 Rust 侧把整篇文本扫一遍，吐出带 span 的 HTML。
// 前端大文本（18 万字符）高亮不再占用 WebView 的 JS 主线程，算完直接挂到覆盖层。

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

#[tauri::command]
pub fn json_highlight(text: String) -> String {
    let bytes = text.as_bytes();
    let n = bytes.len();
    let mut out = String::with_capacity(n + n / 3 + 64);
    let mut i = 0usize;
    while i < n {
        let b = bytes[i];
        // 空白：原样保留
        if b == b' ' || b == b'\n' || b == b'\t' || b == b'\r' {
            out.push(b as char);
            i += 1;
            continue;
        }
        // 行注释 //
        if b == b'/' && i + 1 < n && bytes[i + 1] == b'/' {
            let start = i;
            while i < n && bytes[i] != b'\n' && bytes[i] != b'\r' {
                i += 1;
            }
            push_span(&mut out, "j-com", &text[start..i]);
            continue;
        }
        // 块注释 /* */
        if b == b'/' && i + 1 < n && bytes[i + 1] == b'*' {
            let start = i;
            i += 2;
            while i + 1 < n && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(n);
            push_span(&mut out, "j-com", &text[start..i]);
            continue;
        }
        // 字符串（可能后面跟 [ \t]*: 成为 key）
        if b == b'"' {
            let start = i;
            i += 1;
            while i < n {
                if bytes[i] == b'\\' {
                    i += 1;
                    if i < n {
                        let ch = text[i..].chars().next().unwrap();
                        i += ch.len_utf8();
                    }
                    continue;
                }
                if bytes[i] == b'"' {
                    i += 1;
                    break;
                }
                let ch = text[i..].chars().next().unwrap();
                i += ch.len_utf8();
            }
            // 看后面是否跟 空白+冒号
            let mut k = i;
            while k < n && (bytes[k] == b' ' || bytes[k] == b'\t') {
                k += 1;
            }
            let is_key = k < n && bytes[k] == b':';
            if is_key {
                i = k + 1;
            }
            push_span(&mut out, if is_key { "j-key" } else { "j-str" }, &text[start..i]);
            continue;
        }
        // 布尔 / null（要求词边界）
        let word = |w: &str| -> bool {
            let wb = w.as_bytes();
            i + wb.len() <= n && &bytes[i..i + wb.len()] == wb
        };
        let boundary = |after: usize| -> bool {
            after >= n || !(bytes[after].is_ascii_alphanumeric() || bytes[after] == b'_')
        };
        if word("true") && boundary(i + 4) {
            push_span(&mut out, "j-bool", &text[i..i + 4]);
            i += 4;
            continue;
        }
        if word("false") && boundary(i + 5) {
            push_span(&mut out, "j-bool", &text[i..i + 5]);
            i += 5;
            continue;
        }
        if word("null") && boundary(i + 4) {
            push_span(&mut out, "j-null", &text[i..i + 4]);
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
            push_span(&mut out, "j-num", &text[start..i]);
            continue;
        }
        // 其它字符原样输出（处理多字节字符）
        let ch = text[i..].chars().next().unwrap();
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

#[cfg(test)]
mod tests {
    use super::json_highlight;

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
        // 不能把字符串里的 // 当注释
        assert!(!html.contains("<span class=\"j-com\">//x/y"));
    }

    #[test]
    fn escapes_html_and_keeps_chars() {
        let src = "{\"k\": \"<a>&b</a>\"}";
        let html = json_highlight(src.to_string());
        assert!(html.contains("&lt;a&gt;&amp;b&lt;/a&gt;"));
    }
}
