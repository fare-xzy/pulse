//! HTTP 请求执行 — 所有网络 IO 都在这里。
//! 用 ureq 3（blocking, rustls+ring）。command 标 `#[tauri::command(async)]`
//! 让 sync fn 跑到线程池，绝不阻塞主线程。

use base64::Engine;
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use ureq::Agent;

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MultipartPart {
    pub key: String,
    #[serde(default)]
    pub value: Option<String>,
    #[serde(default, rename = "type")]
    pub part_type: Option<String>,
    #[serde(default)]
    pub file_path: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestArgs {
    pub method: String,
    pub url: String,
    #[serde(default)]
    pub headers: Vec<(String, String)>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub multipart: Option<Vec<MultipartPart>>,
    #[serde(default)]
    pub body_file: Option<String>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
    #[serde(default)]
    pub follow_redirects: Option<bool>,
    #[serde(default)]
    pub verify_tls: Option<bool>,
    #[serde(default)]
    pub proxy: Option<String>,
}

fn guess_content_type(path: &str) -> &'static str {
    let ext = std::path::Path::new(path)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    match ext.as_str() {
        "json" => "application/json",
        "xml" => "application/xml",
        "txt" => "text/plain",
        "html" | "htm" => "text/html",
        "csv" => "text/csv",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "zip" => "application/zip",
        "form" => "application/octet-stream",
        _ => "application/octet-stream",
    }
}

fn escape_quotes(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

fn build_multipart(parts: &[MultipartPart], started: &Instant) -> Result<(Vec<u8>, String), String> {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let boundary = format!("----PulseBoundary{:x}{:x}", std::process::id(), nanos);
    let mut buf: Vec<u8> = Vec::new();
    for p in parts {
        if p.key.trim().is_empty() {
            continue;
        }
        let is_file = p.part_type.as_deref() == Some("file") || p.file_path.is_some();
        buf.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
        if is_file {
            let path = p.file_path.clone().unwrap_or_default();
            if path.is_empty() {
                return Err(format!("multipart 文件字段「{}」没有选择文件", p.key));
            }
            let bytes = std::fs::read(&path)
                .map_err(|e| format!("读取文件失败 {path}: {e}"))?;
            let fname = std::path::Path::new(&path)
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "file".to_string());
            let ct = guess_content_type(&path);
            buf.extend_from_slice(
                format!(
                    "Content-Disposition: form-data; name=\"{}\"; filename=\"{}\"\r\nContent-Type: {}\r\n\r\n",
                    escape_quotes(&p.key),
                    escape_quotes(&fname),
                    ct
                )
                .as_bytes(),
            );
            buf.extend_from_slice(&bytes);
            buf.extend_from_slice(b"\r\n");
        } else {
            buf.extend_from_slice(
                format!(
                    "Content-Disposition: form-data; name=\"{}\"\r\n\r\n",
                    escape_quotes(&p.key)
                )
                .as_bytes(),
            );
            buf.extend_from_slice(p.value.clone().unwrap_or_default().as_bytes());
            buf.extend_from_slice(b"\r\n");
        }
    }
    buf.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
    let _ = started;
    Ok((buf, boundary))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResponseResult {
    pub ok: bool,
    pub status: u16,
    pub status_text: String,
    pub duration_ms: u64,
    pub size_bytes: usize,
    pub headers: Vec<(String, String)>,
    pub body_text: String,
    pub body_base64: String,
    pub is_text: bool,
    pub content_type: String,
    pub final_url: String,
    pub error: Option<String>,
}

impl ResponseResult {
    fn fail(error: String, duration_ms: u64) -> Self {
        ResponseResult {
            ok: false,
            status: 0,
            status_text: String::new(),
            duration_ms,
            size_bytes: 0,
            headers: Vec::new(),
            body_text: String::new(),
            body_base64: String::new(),
            is_text: true,
            content_type: String::new(),
            final_url: String::new(),
            error: Some(error),
        }
    }
}

fn is_text_bytes(bytes: &[u8]) -> bool {
    if bytes.is_empty() {
        return true;
    }
    if bytes.contains(&0) {
        return false;
    }
    std::str::from_utf8(bytes).is_ok()
}

fn status_text(code: u16) -> String {
    match code {
        100 => "Continue",
        200 => "OK",
        201 => "Created",
        202 => "Accepted",
        204 => "No Content",
        301 => "Moved Permanently",
        302 => "Found",
        303 => "See Other",
        304 => "Not Modified",
        307 => "Temporary Redirect",
        308 => "Permanent Redirect",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        408 => "Request Timeout",
        409 => "Conflict",
        415 => "Unsupported Media Type",
        418 => "I'm a teapot",
        422 => "Unprocessable Entity",
        429 => "Too Many Requests",
        500 => "Internal Server Error",
        501 => "Not Implemented",
        502 => "Bad Gateway",
        503 => "Service Unavailable",
        504 => "Gateway Timeout",
        _ => "",
    }
    .to_string()
}

fn send_inner(req: RequestArgs) -> ResponseResult {
    let started = Instant::now();

    let raw_url = req.url.trim().to_string();
    if raw_url.is_empty() {
        return ResponseResult::fail("URL 为空".to_string(), 0);
    }
    let url = if !raw_url.contains("://") {
        format!("http://{raw_url}")
    } else {
        raw_url
    };

    let method_str = req.method.trim().to_uppercase();
    if ureq::http::Method::from_bytes(method_str.as_bytes()).is_err() {
        return ResponseResult::fail(format!("无效的请求方法: {}", method_str), 0);
    }

    let timeout_ms = req.timeout_ms.unwrap_or(60_000).max(1);
    let follow = req.follow_redirects.unwrap_or(true);
    let verify_tls = req.verify_tls.unwrap_or(true);

    let tls = ureq::tls::TlsConfig::builder()
        .disable_verification(!verify_tls)
        .build();

    let proxy = match &req.proxy {
        Some(p) if !p.trim().is_empty() => match ureq::Proxy::new(p.trim()) {
            Ok(pr) => Some(pr),
            Err(e) => {
                return ResponseResult::fail(
                    format!("代理地址无效: {e}"),
                    started.elapsed().as_millis() as u64,
                )
            }
        },
        _ => None,
    };

    let config = Agent::config_builder()
        .timeout_global(Some(Duration::from_millis(timeout_ms)))
        .http_status_as_error(false)
        .max_redirects(if follow { 10 } else { 0 })
        .user_agent(format!("Pulse/{}", env!("CARGO_PKG_VERSION")))
        .tls_config(tls)
        .proxy(proxy)
        .build();
    let agent: Agent = config.into();

    let mut rb = ureq::http::Request::builder()
        .method(method_str.as_str())
        .uri(&url);

    // ---- 组装 body：multipart / 二进制文件 / 文本（优先级依次）----
    let mut body_bytes: Vec<u8> = Vec::new();
    let mut multipart_ct: Option<String> = None;
    let mut file_ct: Option<String> = None;
    if let Some(parts) = &req.multipart {
        if !parts.is_empty() {
            match build_multipart(parts, &started) {
                Ok((buf, boundary)) => {
                    body_bytes = buf;
                    multipart_ct = Some(format!("multipart/form-data; boundary={boundary}"));
                }
                Err(msg) => {
                    return ResponseResult::fail(msg, started.elapsed().as_millis() as u64);
                }
            }
        }
    } else if let Some(path) = &req.body_file {
        if !path.trim().is_empty() {
            match std::fs::read(path) {
                Ok(b) => {
                    body_bytes = b;
                    file_ct = Some(guess_content_type(path).to_string());
                }
                Err(e) => {
                    return ResponseResult::fail(
                        format!("读取文件失败 {path}: {e}"),
                        started.elapsed().as_millis() as u64,
                    );
                }
            }
        }
    } else if let Some(b) = &req.body {
        body_bytes = b.clone().into_bytes();
    }

    let mut has_content_type = false;
    for (k, v) in &req.headers {
        let key = k.trim();
        if key.is_empty() {
            continue;
        }
        // Host / Content-Length 交给客户端自己算
        if key.eq_ignore_ascii_case("host") || key.eq_ignore_ascii_case("content-length") {
            continue;
        }
        if key.eq_ignore_ascii_case("content-type") {
            if multipart_ct.is_some() {
                continue; // multipart 边界必须由我们生成
            }
            has_content_type = true;
        }
        rb = rb.header(key, v.as_str());
    }
    if let Some(ct) = &multipart_ct {
        rb = rb.header("Content-Type", ct.as_str());
    } else if let Some(ct) = &file_ct {
        if !has_content_type {
            rb = rb.header("Content-Type", ct.as_str());
        }
    }

    let run_err = |e: ureq::Error| match &e {
        ureq::Error::Timeout(_) => format!("请求超时（{} ms）", timeout_ms),
        ureq::Error::HostNotFound => "无法解析主机名".to_string(),
        ureq::Error::Io(io) => format!("连接失败: {io}"),
        other => format!("请求失败: {other}"),
    };

    let result = if body_bytes.is_empty() {
        rb.body(())
            .map_err(|e| format!("构造请求失败: {e}"))
            .and_then(|req| agent.run(req).map_err(run_err))
    } else {
        rb.body(body_bytes)
            .map_err(|e| format!("构造请求失败: {e}"))
            .and_then(|req| agent.run(req).map_err(run_err))
    };

    let mut resp = match result {
        Ok(r) => r,
        Err(msg) => return ResponseResult::fail(msg, started.elapsed().as_millis() as u64),
    };

    let status = resp.status().as_u16();
    let headers: Vec<(String, String)> = resp
        .headers()
        .iter()
        .map(|(k, v)| {
            (
                k.as_str().to_string(),
                v.to_str().unwrap_or("<binary>").to_string(),
            )
        })
        .collect();
    let content_type = resp
        .headers()
        .get(ureq::http::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();

    let bytes = match resp
        .body_mut()
        .with_config()
        .limit(128 * 1024 * 1024)
        .read_to_vec()
    {
        Ok(b) => b,
        Err(e) => {
            return ResponseResult::fail(
                format!("读取响应体失败: {e}"),
                started.elapsed().as_millis() as u64,
            )
        }
    };

    let duration_ms = started.elapsed().as_millis() as u64;
    let size_bytes = bytes.len();
    let is_text = is_text_bytes(&bytes);
    let body_text = if is_text {
        String::from_utf8_lossy(&bytes).to_string()
    } else {
        String::new()
    };

    ResponseResult {
        ok: true,
        status,
        status_text: status_text(status),
        duration_ms,
        size_bytes,
        headers,
        body_text,
        body_base64: base64::engine::general_purpose::STANDARD.encode(&bytes),
        is_text,
        content_type,
        final_url: String::new(),
        error: None,
    }
}

/// `async` → 执行在 tauri 的线程池，不占主线程（窗口不冻）。
#[tauri::command(async)]
pub fn send_request(req: RequestArgs) -> ResponseResult {
    send_inner(req)
}

// ---------------------------------------------------------------- OAuth2 客户端凭证

fn urlencode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuth2Args {
    pub token_url: String,
    pub client_id: String,
    pub client_secret: String,
    #[serde(default)]
    pub scope: String,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
    #[serde(default)]
    pub verify_tls: Option<bool>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuth2Token {
    pub ok: bool,
    pub access_token: String,
    pub token_type: String,
    pub expires_in: Option<u64>,
    pub error: Option<String>,
}

impl OAuth2Token {
    fn fail(msg: String) -> Self {
        OAuth2Token {
            ok: false,
            access_token: String::new(),
            token_type: String::new(),
            expires_in: None,
            error: Some(msg),
        }
    }
}

#[tauri::command(async)]
pub fn oauth2_token(args: OAuth2Args) -> OAuth2Token {
    let raw = args.token_url.trim();
    if raw.is_empty() {
        return OAuth2Token::fail("Token URL 为空".to_string());
    }
    let url = if raw.contains("://") {
        raw.to_string()
    } else {
        format!("http://{raw}")
    };
    let timeout_ms = args.timeout_ms.unwrap_or(30_000).max(1);
    let verify_tls = args.verify_tls.unwrap_or(true);
    let tls = ureq::tls::TlsConfig::builder()
        .disable_verification(!verify_tls)
        .build();
    let config = Agent::config_builder()
        .timeout_global(Some(Duration::from_millis(timeout_ms)))
        .http_status_as_error(false)
        .user_agent(format!("Pulse/{}", env!("CARGO_PKG_VERSION")))
        .tls_config(tls)
        .build();
    let agent: Agent = config.into();

    let mut form = format!(
        "grant_type=client_credentials&client_id={}&client_secret={}",
        urlencode(&args.client_id),
        urlencode(&args.client_secret)
    );
    if !args.scope.trim().is_empty() {
        form.push_str(&format!("&scope={}", urlencode(args.scope.trim())));
    }

    let resp = match agent
        .post(&url)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("Accept", "application/json")
        .send(form)
    {
        Ok(r) => r,
        Err(e) => return OAuth2Token::fail(format!("请求 Token 失败: {e}")),
    };
    let status = resp.status().as_u16();
    let mut resp = resp;
    let text = resp
        .body_mut()
        .with_config()
        .limit(1024 * 1024)
        .read_to_string()
        .unwrap_or_default();
    let parsed: serde_json::Value = match serde_json::from_str(&text) {
        Ok(v) => v,
        Err(_) => {
            let preview: String = text.chars().take(200).collect();
            return OAuth2Token::fail(format!("Token 端点返回非 JSON (HTTP {status}): {preview}"));
        }
    };
    if status >= 400 || parsed.get("access_token").is_none() {
        let err = parsed
            .get("error_description")
            .and_then(|v| v.as_str())
            .or_else(|| parsed.get("error").and_then(|v| v.as_str()))
            .unwrap_or("unknown error");
        return OAuth2Token::fail(format!("HTTP {status}: {err}"));
    }
    OAuth2Token {
        ok: true,
        access_token: parsed
            .get("access_token")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        token_type: parsed
            .get("token_type")
            .and_then(|v| v.as_str())
            .unwrap_or("Bearer")
            .to_string(),
        expires_in: parsed.get("expires_in").and_then(|v| v.as_u64()),
        error: None,
    }
}


#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    fn find_subslice(hay: &[u8], needle: &[u8]) -> Option<usize> {
        hay.windows(needle.len()).position(|w| w == needle)
    }

    /// 起一个一次性本地 HTTP 服务：收完整请求后回 200 + JSON + Set-Cookie，返回收到的原始请求字节
    fn spawn_echo_server() -> (String, std::thread::JoinHandle<Vec<u8>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = std::thread::spawn(move || {
            let (mut sock, _) = listener.accept().unwrap();
            let mut buf: Vec<u8> = Vec::new();
            let mut tmp = [0u8; 8192];
            loop {
                let n = sock.read(&mut tmp).unwrap();
                if n == 0 {
                    break;
                }
                buf.extend_from_slice(&tmp[..n]);
                if let Some(pos) = find_subslice(&buf, b"\r\n\r\n") {
                    let head = String::from_utf8_lossy(&buf[..pos]).to_lowercase();
                    let cl = head
                        .lines()
                        .find_map(|l| {
                            l.strip_prefix("content-length:")
                                .and_then(|v| v.trim().parse::<usize>().ok())
                        })
                        .unwrap_or(0);
                    if buf.len() >= pos + 4 + cl {
                        break;
                    }
                }
            }
            let body = "{\"ok\":true,\"from\":\"echo\"}";
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nSet-Cookie: sid=xyz; Path=/\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            let _ = sock.write_all(resp.as_bytes());
            let _ = sock.flush();
            buf
        });
        (format!("http://{}", addr), handle)
    }

    #[test]
    fn multipart_builds_body_with_text_and_file() {
        let (base, handle) = spawn_echo_server();
        let tmp = std::env::temp_dir().join("pulse_test_upload.txt");
        std::fs::write(&tmp, b"file-content-123").unwrap();

        let res = send_inner(RequestArgs {
            method: "POST".into(),
            url: format!("{base}/upload"),
            headers: vec![("X-Test".into(), "1".into())],
            body: None,
            multipart: Some(vec![
                MultipartPart {
                    key: "name".into(),
                    value: Some("aheng".into()),
                    part_type: None,
                    file_path: None,
                },
                MultipartPart {
                    key: "file".into(),
                    value: None,
                    part_type: Some("file".into()),
                    file_path: Some(tmp.to_string_lossy().to_string()),
                },
            ]),
            body_file: None,
            timeout_ms: Some(5000),
            follow_redirects: None,
            verify_tls: None,
            proxy: None,
        });
        let raw = handle.join().unwrap();
        let req_text = String::from_utf8_lossy(&raw).to_string();

        assert!(res.ok, "请求失败: {:?}", res.error);
        assert_eq!(res.status, 200);
        assert_eq!(res.status_text, "OK");
        assert!(res.body_text.contains("\"from\":\"echo\""));
        assert!(res.is_text);
        assert!(res.headers.iter().any(|(k, v)| k.eq_ignore_ascii_case("set-cookie") && v.contains("sid=xyz")));
        assert!(req_text.contains("multipart/form-data; boundary="), "缺 multipart content-type: {}", req_text);
        assert!(req_text.contains("name=\"name\""), "缺文本字段");
        assert!(req_text.contains("aheng"), "缺文本字段值");
        assert!(req_text.contains("filename=\"pulse_test_upload.txt\""), "缺文件名");
        assert!(req_text.contains("file-content-123"), "缺文件内容");
        assert!(req_text.to_lowercase().contains("x-test: 1"), "缺请求头: {}", req_text);
        let _ = std::fs::remove_file(&tmp);
    }

    #[test]
    fn binary_body_sends_raw_file_bytes() {
        let (base, handle) = spawn_echo_server();
        let tmp = std::env::temp_dir().join("pulse_test_bin.bin");
        std::fs::write(&tmp, [0u8, 1, 2, 250, 251, 252]).unwrap();
        let res = send_inner(RequestArgs {
            method: "PUT".into(),
            url: format!("{base}/raw"),
            headers: vec![],
            body: None,
            multipart: None,
            body_file: Some(tmp.to_string_lossy().to_string()),
            timeout_ms: Some(5000),
            follow_redirects: None,
            verify_tls: None,
            proxy: None,
        });
        let raw = handle.join().unwrap();
        assert!(res.ok, "请求失败: {:?}", res.error);
        assert_eq!(res.status, 200);
        assert!(raw.windows(4).any(|w| w == [0u8, 1, 2, 250]), "原始字节没发出去");
        assert!(String::from_utf8_lossy(&raw).contains("PUT /raw"));
        let _ = std::fs::remove_file(&tmp);
    }

    #[test]
    fn json_body_and_query_go_out_as_expected() {
        let (base, handle) = spawn_echo_server();
        let res = send_inner(RequestArgs {
            method: "POST".into(),
            url: format!("{base}/q?x=1"),
            headers: vec![("Content-Type".into(), "application/json".into())],
            body: Some("{\"a\":1}".into()),
            multipart: None,
            body_file: None,
            timeout_ms: Some(5000),
            follow_redirects: None,
            verify_tls: None,
            proxy: None,
        });
        let raw = handle.join().unwrap();
        let txt = String::from_utf8_lossy(&raw).to_string();
        assert!(res.ok);
        assert!(txt.starts_with("POST /q?x=1 HTTP/1.1"));
        assert!(txt.to_lowercase().contains("content-type: application/json"));
        assert!(txt.contains("{\"a\":1}"));
    }

    #[test]
    fn empty_url_and_bad_file_report_errors() {
        let r = send_inner(RequestArgs {
            method: "GET".into(),
            url: "  ".into(),
            headers: vec![],
            body: None,
            multipart: None,
            body_file: None,
            timeout_ms: None,
            follow_redirects: None,
            verify_tls: None,
            proxy: None,
        });
        assert!(!r.ok && r.error.as_deref().unwrap_or("").contains("URL"));

        let r2 = send_inner(RequestArgs {
            method: "POST".into(),
            url: "http://127.0.0.1:1/x".into(),
            headers: vec![],
            body: None,
            multipart: None,
            body_file: Some("/nonexistent/pulse/nope.bin".into()),
            timeout_ms: Some(2000),
            follow_redirects: None,
            verify_tls: None,
            proxy: None,
        });
        assert!(!r2.ok && r2.error.as_deref().unwrap_or("").contains("读取文件失败"));
    }
}
