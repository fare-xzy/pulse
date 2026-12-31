//! HTTP 请求执行 — 所有网络 IO 都在这里。
//! 用 ureq 3（blocking, rustls+ring）。command 标 `#[tauri::command(async)]`
//! 让 sync fn 跑到线程池，绝不阻塞主线程。

use base64::Engine;
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::net::TcpListener;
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

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DigestArgs {
    pub username: String,
    pub password: String,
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
    #[serde(default)]
    pub digest: Option<DigestArgs>,
    /// 客户端证书 PEM 路径（mTLS）
    #[serde(default)]
    pub client_cert: Option<String>,
    /// 客户端私钥 PEM 路径（mTLS）
    #[serde(default)]
    pub client_key: Option<String>,
    /// 自定义根证书 / CA PEM 路径（自签内网站点）
    #[serde(default)]
    pub ca_cert: Option<String>,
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

fn build_multipart(
    parts: &[MultipartPart],
    started: &Instant,
) -> Result<(Vec<u8>, String), String> {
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
            let bytes = std::fs::read(&path).map_err(|e| format!("读取文件失败 {path}: {e}"))?;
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

fn md5_hex(input: &str) -> String {
    format!("{:x}", md5::compute(input.as_bytes()))
}

fn unquote(s: &str) -> String {
    let t = s.trim();
    if t.len() >= 2 && t.starts_with('"') && t.ends_with('"') {
        t[1..t.len() - 1].replace("\\\"", "\"")
    } else {
        t.to_string()
    }
}

/// 解析 `WWW-Authenticate: Digest realm="x", nonce="y", qop="auth"` → 键值对
fn parse_digest_challenge(header: &str) -> Option<Vec<(String, String)>> {
    let h = header.trim();
    let lower = h.to_lowercase();
    if !lower.starts_with("digest ") {
        return None;
    }
    let rest = &h[7..];
    let mut parts: Vec<String> = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    let mut escape = false;
    for ch in rest.chars() {
        if escape {
            cur.push(ch);
            escape = false;
            continue;
        }
        match ch {
            '\\' if in_quotes => {
                cur.push(ch);
                escape = true;
            }
            '"' => {
                in_quotes = !in_quotes;
                cur.push(ch);
            }
            ',' if !in_quotes => parts.push(std::mem::take(&mut cur)),
            _ => cur.push(ch),
        }
    }
    if !cur.trim().is_empty() {
        parts.push(cur);
    }
    let mut out = Vec::new();
    for p in parts {
        if let Some(i) = p.find('=') {
            let k = p[..i].trim().to_lowercase();
            let v = unquote(&p[i + 1..]);
            if !k.is_empty() {
                out.push((k, v));
            }
        }
    }
    Some(out)
}

fn uri_path(url: &str) -> String {
    match url.find("://") {
        Some(i) => {
            let rest = &url[i + 3..];
            match rest.find('/') {
                Some(j) => rest[j..].split('#').next().unwrap_or("/").to_string(),
                None => "/".to_string(),
            }
        }
        None => url.split('#').next().unwrap_or("/").to_string(),
    }
}

/// 按 RFC 2617 计算 Digest Authorization 头（支持 qop=auth / 无 qop，仅 MD5）
fn build_digest_auth(
    challenge: &[(String, String)],
    method: &str,
    uri: &str,
    args: &DigestArgs,
) -> Option<String> {
    let get = |k: &str| {
        challenge
            .iter()
            .find(|(kk, _)| kk == k)
            .map(|(_, v)| v.clone())
    };
    let realm = get("realm")?;
    let nonce = get("nonce")?;
    let algorithm = get("algorithm").unwrap_or_default();
    if !algorithm.is_empty() && !algorithm.to_lowercase().starts_with("md5") {
        return None;
    }
    let qop_raw = get("qop").unwrap_or_default();
    let opaque = get("opaque");

    let ha1 = md5_hex(&format!("{}:{}:{}", args.username, realm, args.password));
    let ha2 = md5_hex(&format!("{}:{}", method, uri));
    let has_auth_qop = qop_raw
        .split(',')
        .any(|q| q.trim().eq_ignore_ascii_case("auth"));

    let seed = format!(
        "{:?}{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0),
        std::process::id()
    );
    let cnonce = md5_hex(&seed);
    let nc = "00000001";

    let (response, qop_part) = if has_auth_qop {
        (
            md5_hex(&format!(
                "{}:{}:{}:{}:{}:{}",
                ha1, nonce, nc, cnonce, "auth", ha2
            )),
            format!(", qop=auth, nc={}, cnonce=\"{}\"", nc, cnonce),
        )
    } else {
        (
            md5_hex(&format!("{}:{}:{}", ha1, nonce, ha2)),
            String::new(),
        )
    };

    let mut header = format!(
        "Digest username=\"{}\", realm=\"{}\", nonce=\"{}\", uri=\"{}\", response=\"{}\"",
        args.username, realm, nonce, uri, response
    );
    header.push_str(&qop_part);
    if let Some(o) = opaque {
        header.push_str(&format!(", opaque=\"{}\"", o));
    }
    Some(header)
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

    let mut tls_builder = ureq::tls::TlsConfig::builder().disable_verification(!verify_tls);
    if let (Some(cert_path), Some(key_path)) = (
        req.client_cert
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty()),
        req.client_key
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty()),
    ) {
        let cert_bytes = match std::fs::read(cert_path) {
            Ok(b) => b,
            Err(e) => {
                return ResponseResult::fail(
                    format!("读取客户端证书失败 {cert_path}: {e}"),
                    started.elapsed().as_millis() as u64,
                )
            }
        };
        let key_bytes = match std::fs::read(key_path) {
            Ok(b) => b,
            Err(e) => {
                return ResponseResult::fail(
                    format!("读取客户端私钥失败 {key_path}: {e}"),
                    started.elapsed().as_millis() as u64,
                )
            }
        };
        let cert = match ureq::tls::Certificate::from_pem(&cert_bytes) {
            Ok(c) => c,
            Err(e) => {
                return ResponseResult::fail(
                    format!("客户端证书解析失败: {e}"),
                    started.elapsed().as_millis() as u64,
                )
            }
        };
        let key = match ureq::tls::PrivateKey::from_pem(&key_bytes) {
            Ok(k) => k,
            Err(e) => {
                return ResponseResult::fail(
                    format!("客户端私钥解析失败: {e}"),
                    started.elapsed().as_millis() as u64,
                )
            }
        };
        tls_builder =
            tls_builder.client_cert(Some(ureq::tls::ClientCert::new_with_certs(&[cert], key)));
    }
    if let Some(ca_path) = req
        .ca_cert
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let ca_bytes = match std::fs::read(ca_path) {
            Ok(b) => b,
            Err(e) => {
                return ResponseResult::fail(
                    format!("读取 CA 证书失败 {ca_path}: {e}"),
                    started.elapsed().as_millis() as u64,
                )
            }
        };
        let ca = match ureq::tls::Certificate::from_pem(&ca_bytes) {
            Ok(c) => c,
            Err(e) => {
                return ResponseResult::fail(
                    format!("CA 证书解析失败: {e}"),
                    started.elapsed().as_millis() as u64,
                )
            }
        };
        tls_builder = tls_builder.root_certs(ureq::tls::RootCerts::new_with_certs(&[ca]));
    }
    let tls = tls_builder.build();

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

    // ---- 最终请求头（用户头 + multipart/文件自动 Content-Type）----
    let mut final_headers: Vec<(String, String)> = Vec::new();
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
        final_headers.push((key.to_string(), v.clone()));
    }
    if let Some(ct) = &multipart_ct {
        final_headers.push(("Content-Type".to_string(), ct.clone()));
    } else if let Some(ct) = &file_ct {
        if !has_content_type {
            final_headers.push(("Content-Type".to_string(), ct.clone()));
        }
    }

    let run_err = |e: ureq::Error| match &e {
        ureq::Error::Timeout(_) => format!("请求超时（{} ms）", timeout_ms),
        ureq::Error::HostNotFound => "无法解析主机名".to_string(),
        ureq::Error::Io(io) => format!("连接失败: {io}"),
        other => format!("请求失败: {other}"),
    };

    let send_with_headers =
        |hdrs: &[(String, String)]| -> Result<ureq::http::Response<ureq::Body>, String> {
            let mut rb = ureq::http::Request::builder()
                .method(method_str.as_str())
                .uri(&url);
            for (k, v) in hdrs {
                rb = rb.header(k.as_str(), v.as_str());
            }
            if body_bytes.is_empty() {
                rb.body(())
                    .map_err(|e| format!("构造请求失败: {e}"))
                    .and_then(|req| agent.run(req).map_err(run_err))
            } else {
                rb.body(body_bytes.clone())
                    .map_err(|e| format!("构造请求失败: {e}"))
                    .and_then(|req| agent.run(req).map_err(run_err))
            }
        };

    let mut resp = match send_with_headers(&final_headers) {
        Ok(r) => r,
        Err(msg) => return ResponseResult::fail(msg, started.elapsed().as_millis() as u64),
    };

    // ---- Digest 认证：401 + WWW-Authenticate: Digest → 算 response 重发一次 ----
    if resp.status().as_u16() == 401 {
        if let Some(dg) = &req.digest {
            let challenge = resp
                .headers()
                .get("www-authenticate")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_string();
            if let Some(parsed) = parse_digest_challenge(&challenge) {
                if let Some(auth) = build_digest_auth(&parsed, &method_str, &uri_path(&url), dg) {
                    let mut h2: Vec<(String, String)> = final_headers
                        .iter()
                        .filter(|(k, _)| !k.eq_ignore_ascii_case("authorization"))
                        .cloned()
                        .collect();
                    h2.push(("Authorization".to_string(), auth));
                    resp = match send_with_headers(&h2) {
                        Ok(r) => r,
                        Err(msg) => {
                            return ResponseResult::fail(msg, started.elapsed().as_millis() as u64)
                        }
                    };
                }
            }
        }
    }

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
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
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
    /// 默认 client_credentials；"authorization_code" 时用 code + redirect_uri 换 token
    #[serde(default)]
    pub grant_type: Option<String>,
    #[serde(default)]
    pub code: Option<String>,
    #[serde(default)]
    pub redirect_uri: Option<String>,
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

    let mut form = if args.grant_type.as_deref() == Some("authorization_code") {
        format!(
            "grant_type=authorization_code&code={}&redirect_uri={}&client_id={}&client_secret={}",
            urlencode(args.code.as_deref().unwrap_or("")),
            urlencode(args.redirect_uri.as_deref().unwrap_or("")),
            urlencode(&args.client_id),
            urlencode(&args.client_secret)
        )
    } else {
        format!(
            "grant_type=client_credentials&client_id={}&client_secret={}",
            urlencode(&args.client_id),
            urlencode(&args.client_secret)
        )
    };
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
            client_cert: None,
            client_key: None,
            ca_cert: None,
            digest: None,
        });
        let raw = handle.join().unwrap();
        let req_text = String::from_utf8_lossy(&raw).to_string();

        assert!(res.ok, "请求失败: {:?}", res.error);
        assert_eq!(res.status, 200);
        assert_eq!(res.status_text, "OK");
        assert!(res.body_text.contains("\"from\":\"echo\""));
        assert!(res.is_text);
        assert!(res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("set-cookie") && v.contains("sid=xyz")));
        assert!(
            req_text.contains("multipart/form-data; boundary="),
            "缺 multipart content-type: {}",
            req_text
        );
        assert!(req_text.contains("name=\"name\""), "缺文本字段");
        assert!(req_text.contains("aheng"), "缺文本字段值");
        assert!(
            req_text.contains("filename=\"pulse_test_upload.txt\""),
            "缺文件名"
        );
        assert!(req_text.contains("file-content-123"), "缺文件内容");
        assert!(
            req_text.to_lowercase().contains("x-test: 1"),
            "缺请求头: {}",
            req_text
        );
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
            client_cert: None,
            client_key: None,
            ca_cert: None,
            digest: None,
        });
        let raw = handle.join().unwrap();
        assert!(res.ok, "请求失败: {:?}", res.error);
        assert_eq!(res.status, 200);
        assert!(
            raw.windows(4).any(|w| w == [0u8, 1, 2, 250]),
            "原始字节没发出去"
        );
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
            client_cert: None,
            client_key: None,
            ca_cert: None,
            digest: None,
        });
        let raw = handle.join().unwrap();
        let txt = String::from_utf8_lossy(&raw).to_string();
        assert!(res.ok);
        assert!(txt.starts_with("POST /q?x=1 HTTP/1.1"));
        assert!(txt
            .to_lowercase()
            .contains("content-type: application/json"));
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
            client_cert: None,
            client_key: None,
            ca_cert: None,
            digest: None,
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
            client_cert: None,
            client_key: None,
            ca_cert: None,
            digest: None,
        });
        assert!(!r2.ok && r2.error.as_deref().unwrap_or("").contains("读取文件失败"));
    }
}

// ---------------------------------------------------------------- 检查更新（走 GitHub Releases API）

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub ok: bool,
    pub current: String,
    pub latest: String,
    pub has_update: bool,
    pub url: String,
    pub notes: String,
    pub error: Option<String>,
}

fn parse_ver(v: &str) -> (u64, u64, u64) {
    let core = v
        .trim()
        .trim_start_matches('v')
        .split('-')
        .next()
        .unwrap_or("");
    let mut it = core.split('.').map(|x| x.parse::<u64>().unwrap_or(0));
    (
        it.next().unwrap_or(0),
        it.next().unwrap_or(0),
        it.next().unwrap_or(0),
    )
}

#[tauri::command(async)]
pub fn check_update() -> UpdateInfo {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let mut out = UpdateInfo {
        ok: false,
        current: current.clone(),
        latest: String::new(),
        has_update: false,
        url: "https://github.com/fare-xzy/pulse/releases/latest".to_string(),
        notes: String::new(),
        error: None,
    };
    let agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10)))
        .build()
        .new_agent();
    let mut resp = match agent
        .get("https://api.github.com/repos/fare-xzy/pulse/releases/latest")
        .header("Accept", "application/vnd.github+json")
        .header("User-Agent", "Pulse-Update-Check")
        .call()
    {
        Ok(r) => r,
        Err(e) => {
            out.error = Some(format!("检查更新失败: {e}"));
            return out;
        }
    };
    let body = resp.body_mut().read_to_string().unwrap_or_default();
    let v: serde_json::Value = match serde_json::from_str(&body) {
        Ok(v) => v,
        Err(e) => {
            out.error = Some(format!("更新信息解析失败: {e}"));
            return out;
        }
    };
    out.latest = v
        .get("tag_name")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .trim_start_matches('v')
        .to_string();
    out.url = v
        .get("html_url")
        .and_then(|x| x.as_str())
        .unwrap_or(&out.url)
        .to_string();
    out.notes = v
        .get("name")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    out.has_update = parse_ver(&out.latest) > parse_ver(&current);
    out.ok = true;
    out
}

/// 只允许打开 http/https 链接（给「检查更新」之类用）
#[tauri::command(async)]
pub fn open_external(url: String) -> Result<(), String> {
    let u = url.trim();
    if !(u.starts_with("http://") || u.starts_with("https://")) {
        return Err("只允许打开 http/https 链接".to_string());
    }
    open_browser(u)
}

// ---------------------------------------------------------------- OAuth2 授权码流程（本地回调）

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthCodeArgs {
    pub authorize_url: String,
    pub redirect_uri: String,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthCodeResult {
    pub ok: bool,
    pub code: String,
    pub error: Option<String>,
}

fn urldecode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out: Vec<u8> = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'%' if i + 2 < bytes.len() => {
                let hex = &s[i + 1..i + 3];
                match u8::from_str_radix(hex, 16) {
                    Ok(b) => {
                        out.push(b);
                        i += 3;
                    }
                    Err(_) => {
                        out.push(bytes[i]);
                        i += 1;
                    }
                }
            }
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).to_string()
}

fn html_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn write_http(stream: &mut std::net::TcpStream, status: u16, content_type: &str, body: &str) {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        404 => "Not Found",
        _ => "OK",
    };
    let head = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        status,
        reason,
        content_type,
        body.len()
    );
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body.as_bytes());
    let _ = stream.flush();
}

fn open_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let r = std::process::Command::new("open").arg(url).spawn();
    #[cfg(target_os = "windows")]
    let r = std::process::Command::new("cmd")
        .args(["/C", "start", "", url])
        .spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let r = std::process::Command::new("xdg-open").arg(url).spawn();
    r.map(|_| ()).map_err(|e| format!("打开浏览器失败: {e}"))
}

/// 等浏览器回调：解析 GET <path>?code=…&state=… ；state 不匹配会拒
fn wait_for_code(
    listener: TcpListener,
    path: &str,
    state: &str,
    timeout: Duration,
) -> Result<String, String> {
    let deadline = Instant::now() + timeout;
    loop {
        if Instant::now() > deadline {
            return Err("等待浏览器授权超时".to_string());
        }
        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
                let mut buf = [0u8; 8192];
                let n = stream.read(&mut buf).unwrap_or(0);
                let text = String::from_utf8_lossy(&buf[..n]).to_string();
                let first = text.lines().next().unwrap_or("").to_string();
                let target = first.split_whitespace().nth(1).unwrap_or("/").to_string();
                let (req_path, query) = match target.find('?') {
                    Some(i) => (target[..i].to_string(), target[i + 1..].to_string()),
                    None => (target.clone(), String::new()),
                };
                if req_path != path {
                    write_http(&mut stream, 404, "text/plain; charset=utf-8", "not found");
                    continue;
                }
                let mut code = String::new();
                let mut got_state = String::new();
                let mut err = String::new();
                for kv in query.split('&') {
                    let mut it = kv.splitn(2, '=');
                    let k = it.next().unwrap_or("");
                    let v = it.next().unwrap_or("");
                    let dv = urldecode(v);
                    match k {
                        "code" => code = dv,
                        "state" => got_state = dv,
                        "error" => err = dv,
                        _ => {}
                    }
                }
                if !err.is_empty() {
                    let body = format!(
                        "<html><body><h3>Pulse 授权失败</h3><p>{}</p></body></html>",
                        html_escape(&err)
                    );
                    write_http(&mut stream, 200, "text/html; charset=utf-8", &body);
                    return Err(format!("授权被拒绝: {err}"));
                }
                if code.is_empty() {
                    write_http(
                        &mut stream,
                        400,
                        "text/html; charset=utf-8",
                        "<html><body><h3>缺少 code 参数</h3></body></html>",
                    );
                    continue;
                }
                if !got_state.is_empty() && got_state != state {
                    write_http(
                        &mut stream,
                        400,
                        "text/html; charset=utf-8",
                        "<html><body><h3>state 不匹配</h3></body></html>",
                    );
                    return Err("state 不匹配（可能不是本次授权发起）".to_string());
                }
                let body = "<html><body><h3>Pulse 授权完成</h3><p>可以关闭此页面，回到 Pulse 继续。</p></body></html>";
                write_http(&mut stream, 200, "text/html; charset=utf-8", body);
                return Ok(code);
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(e) => return Err(format!("回调监听出错: {e}")),
        }
    }
}

fn auth_code_flow(args: &AuthCodeArgs) -> Result<String, String> {
    let redir = args.redirect_uri.trim();
    if redir.is_empty() {
        return Err("Redirect URI 为空".to_string());
    }
    let rest = redir
        .split("://")
        .nth(1)
        .ok_or_else(|| "Redirect URI 格式不对（要 http://127.0.0.1:端口/回调路径）".to_string())?;
    let (hostport, path) = match rest.find('/') {
        Some(i) => (&rest[..i], &rest[i..]),
        None => (rest, "/"),
    };
    let path = path.split('?').next().unwrap_or("/").to_string();
    let host = hostport.split(':').next().unwrap_or("127.0.0.1");
    if host != "127.0.0.1" && host != "localhost" {
        return Err("Redirect URI 只支持 127.0.0.1 / localhost（本地回调）".to_string());
    }
    let port: u16 = hostport
        .split(':')
        .nth(1)
        .and_then(|p| p.parse().ok())
        .ok_or_else(|| "Redirect URI 必须写成 http://127.0.0.1:端口/回调路径".to_string())?;
    let listener = TcpListener::bind(("127.0.0.1", port))
        .map_err(|e| format!("回调端口 {port} 绑定失败（可能被占用）: {e}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("设置非阻塞失败: {e}"))?;

    let state = md5_hex(&format!(
        "{}{:?}",
        port,
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));

    let mut url = args.authorize_url.trim().to_string();
    if url.is_empty() {
        return Err("授权地址 (Auth URL) 为空".to_string());
    }
    if !url.contains("://") {
        url = format!("https://{url}");
    }
    url.push(if url.contains('?') { '&' } else { '?' });
    url.push_str(&format!("state={}", urlencode(&state)));

    open_browser(&url)?;
    let timeout = Duration::from_millis(args.timeout_ms.unwrap_or(180_000));
    wait_for_code(listener, &path, &state, timeout)
}

#[tauri::command(async)]
pub fn oauth2_auth_code(args: AuthCodeArgs) -> AuthCodeResult {
    match auth_code_flow(&args) {
        Ok(code) => AuthCodeResult {
            ok: true,
            code,
            error: None,
        },
        Err(e) => AuthCodeResult {
            ok: false,
            code: String::new(),
            error: Some(e),
        },
    }
}

#[cfg(test)]
mod digest_tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    fn verify_digest_header(line: &str, method: &str, uri: &str) -> bool {
        let val = line
            .split_once(':')
            .map(|x| x.1)
            .unwrap_or("")
            .trim()
            .to_string();
        let kv = match parse_digest_challenge(&val) {
            Some(v) => v,
            None => return false,
        };
        let get = |k: &str| {
            kv.iter()
                .find(|(kk, _)| kk == k)
                .map(|(_, v)| v.clone())
                .unwrap_or_default()
        };
        let ha1 = md5_hex(&format!("{}:{}:{}", get("username"), "test", "p@ss"));
        let ha2 = md5_hex(&format!("{}:{}", method, uri));
        let expected = md5_hex(&format!(
            "{}:{}:{}:{}:{}:{}",
            ha1,
            "abc123",
            get("nc"),
            get("cnonce"),
            "auth",
            ha2
        ));
        get("response") == expected && get("uri") == uri && get("opaque") == "op1"
    }

    fn spawn_digest_server() -> (String, std::thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = std::thread::spawn(move || {
            for attempt in 0..2 {
                let (mut sock, _) = listener.accept().unwrap();
                let mut buf = [0u8; 8192];
                let n = sock.read(&mut buf).unwrap_or(0);
                let text = String::from_utf8_lossy(&buf[..n]).to_string();
                if attempt == 0 {
                    let resp = "HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Digest realm=\"test\", nonce=\"abc123\", qop=\"auth\", opaque=\"op1\"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                    let _ = sock.write_all(resp.as_bytes());
                } else {
                    let auth_line = text
                        .lines()
                        .find(|l| l.to_lowercase().starts_with("authorization:"))
                        .unwrap_or("")
                        .to_string();
                    let ok = verify_digest_header(&auth_line, "GET", "/digest");
                    let (status, body) = if ok {
                        ("200 OK", "{\"authed\":true}")
                    } else {
                        ("403 Forbidden", "{\"authed\":false}")
                    };
                    let resp = format!(
                        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    );
                    let _ = sock.write_all(resp.as_bytes());
                }
                let _ = sock.flush();
            }
        });
        (format!("http://{}", addr), handle)
    }

    #[test]
    fn digest_auth_retries_and_succeeds() {
        let (base, handle) = spawn_digest_server();
        let res = send_inner(RequestArgs {
            method: "GET".into(),
            url: format!("{base}/digest"),
            headers: vec![("Accept".into(), "application/json".into())],
            body: None,
            multipart: None,
            body_file: None,
            timeout_ms: Some(5000),
            follow_redirects: None,
            verify_tls: None,
            proxy: None,
            client_cert: None,
            client_key: None,
            ca_cert: None,
            digest: Some(DigestArgs {
                username: "alice".into(),
                password: "p@ss".into(),
            }),
        });
        handle.join().unwrap();
        assert!(res.ok, "{:?}", res.error);
        assert_eq!(
            res.status, 200,
            "err={:?} body={}",
            res.error, res.body_text
        );
        assert!(res.body_text.contains("\"authed\":true"));
    }

    #[test]
    fn digest_challenge_parser() {
        let v = parse_digest_challenge(
            "Digest realm=\"a,b\", nonce=\"123\", qop=\"auth,auth-int\", stale=false",
        )
        .unwrap();
        let get = |k: &str| {
            v.iter()
                .find(|(kk, _)| kk == k)
                .map(|(_, x)| x.clone())
                .unwrap_or_default()
        };
        assert_eq!(get("realm"), "a,b");
        assert_eq!(get("nonce"), "123");
        assert_eq!(get("qop"), "auth,auth-int");
        assert_eq!(get("stale"), "false");
        assert!(parse_digest_challenge("Bearer x").is_none());
        assert_eq!(uri_path("http://h:8080/a/b?x=1#f"), "/a/b?x=1");
        assert_eq!(uri_path("http://h"), "/");
    }

    #[test]
    fn without_digest_401_stays_401() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = std::thread::spawn(move || {
            let (mut sock, _) = listener.accept().unwrap();
            let mut buf = [0u8; 4096];
            let _ = sock.read(&mut buf);
            let resp = "HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Digest realm=\"r\", nonce=\"n\"\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}";
            let _ = sock.write_all(resp.as_bytes());
        });
        let res = send_inner(RequestArgs {
            method: "GET".into(),
            url: format!("http://{addr}/x"),
            headers: vec![],
            body: None,
            multipart: None,
            body_file: None,
            timeout_ms: Some(3000),
            follow_redirects: None,
            verify_tls: None,
            proxy: None,
            client_cert: None,
            client_key: None,
            ca_cert: None,
            digest: None,
        });
        handle.join().unwrap();
        assert!(res.ok && res.status == 401);
    }
}

#[cfg(test)]
mod oauth2_tests {
    use super::*;

    fn nonblock_listener() -> (TcpListener, u16) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        l.set_nonblocking(true).unwrap();
        (l, port)
    }

    #[test]
    fn wait_for_code_ignores_favicon_and_returns_code() {
        let (listener, port) = nonblock_listener();
        let t = std::thread::spawn(move || {
            let mut s = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
            let _ = s.write_all(b"GET /favicon.ico HTTP/1.1\r\nHost: x\r\n\r\n");
            let mut b = [0u8; 512];
            let _ = s.read(&mut b);
            let mut s2 = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
            let _ =
                s2.write_all(b"GET /callback?code=CODE-123&state=st1 HTTP/1.1\r\nHost: x\r\n\r\n");
            let mut b2 = [0u8; 2048];
            let _ = s2.read(&mut b2);
            String::from_utf8_lossy(&b2).to_string()
        });
        let code = wait_for_code(listener, "/callback", "st1", Duration::from_secs(5)).unwrap();
        let resp = t.join().unwrap();
        assert_eq!(code, "CODE-123");
        assert!(resp.contains("200 OK"), "{resp}");
        assert!(resp.contains("Pulse 授权完成"), "{resp}");
    }

    #[test]
    fn wait_for_code_rejects_bad_state() {
        let (listener, port) = nonblock_listener();
        std::thread::spawn(move || {
            let mut s = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
            let _ = s.write_all(b"GET /callback?code=C&state=WRONG HTTP/1.1\r\nHost: x\r\n\r\n");
            let mut b = [0u8; 512];
            let _ = s.read(&mut b);
        });
        let err = wait_for_code(listener, "/callback", "st1", Duration::from_secs(5)).unwrap_err();
        assert!(err.contains("state 不匹配"), "{err}");
    }

    #[test]
    fn wait_for_code_times_out() {
        let (listener, _port) = nonblock_listener();
        let err =
            wait_for_code(listener, "/callback", "s", Duration::from_millis(120)).unwrap_err();
        assert!(err.contains("超时"), "{err}");
    }

    #[test]
    fn authorization_code_grant_sends_code_and_parses_token() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = std::thread::spawn(move || {
            let (mut sock, _) = listener.accept().unwrap();
            let _ = sock.set_read_timeout(Some(Duration::from_millis(300)));
            let mut req = String::new();
            let mut buf = [0u8; 4096];
            loop {
                match sock.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        req.push_str(&String::from_utf8_lossy(&buf[..n]));
                        if let Some(pos) = req.find("\r\n\r\n") {
                            let head = req[..pos].to_lowercase();
                            let cl = head
                                .lines()
                                .find_map(|l| {
                                    l.strip_prefix("content-length:")
                                        .and_then(|v| v.trim().parse::<usize>().ok())
                                })
                                .unwrap_or(0);
                            if req.len() >= pos + 4 + cl {
                                break;
                            }
                        }
                    }
                    Err(_) => break,
                }
            }
            let body = "{\"access_token\":\"AT-1\",\"token_type\":\"Bearer\",\"expires_in\":3600}";
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = sock.write_all(resp.as_bytes());
            req
        });
        let tok = oauth2_token(OAuth2Args {
            token_url: format!("http://{addr}/oauth/token"),
            client_id: "cid".into(),
            client_secret: "csec".into(),
            scope: String::new(),
            timeout_ms: Some(3000),
            verify_tls: None,
            grant_type: Some("authorization_code".into()),
            code: Some("ABC+123".into()),
            redirect_uri: Some("http://127.0.0.1:18365/callback".into()),
        });
        let req = handle.join().unwrap();
        assert!(tok.ok, "{:?}", tok.error);
        assert_eq!(tok.access_token, "AT-1");
        assert_eq!(tok.expires_in, Some(3600));
        assert!(req.contains("grant_type=authorization_code&code=ABC%2B123&redirect_uri=http%3A%2F%2F127.0.0.1%3A18365%2Fcallback&client_id=cid&client_secret=csec"), "{req}");
    }
}

#[cfg(test)]
mod tls_files_tests {
    use super::*;

    fn base(method: &str, url: &str) -> RequestArgs {
        RequestArgs {
            method: method.into(),
            url: url.into(),
            headers: vec![],
            body: None,
            multipart: None,
            body_file: None,
            timeout_ms: Some(1000),
            follow_redirects: None,
            verify_tls: None,
            proxy: None,
            digest: None,
            client_cert: None,
            client_key: None,
            ca_cert: None,
        }
    }

    #[test]
    fn missing_client_cert_file_reports_error() {
        let mut a = base("GET", "https://127.0.0.1:1/x");
        a.client_cert = Some("/nonexistent/pulse-cert.pem".into());
        a.client_key = Some("/nonexistent/pulse-key.pem".into());
        let res = send_inner(a);
        assert!(!res.ok);
        assert!(res.error.unwrap_or_default().contains("读取客户端证书失败"));
    }

    #[test]
    fn invalid_pem_reports_parse_error() {
        let cert = std::env::temp_dir().join("pulse_bad_cert.pem");
        let key = std::env::temp_dir().join("pulse_bad_key.pem");
        std::fs::write(&cert, b"not a cert").unwrap();
        std::fs::write(&key, b"not a key").unwrap();

        let mut a = base("GET", "https://127.0.0.1:1/x");
        a.client_cert = Some(cert.to_string_lossy().to_string());
        a.client_key = Some(key.to_string_lossy().to_string());
        let res = send_inner(a);
        assert!(!res.ok);
        assert!(res.error.unwrap_or_default().contains("客户端证书解析失败"));

        let mut b = base("GET", "https://127.0.0.1:1/x");
        b.ca_cert = Some(cert.to_string_lossy().to_string());
        let res2 = send_inner(b);
        assert!(!res2.ok);
        assert!(res2.error.unwrap_or_default().contains("CA 证书解析失败"));

        let _ = std::fs::remove_file(&cert);
        let _ = std::fs::remove_file(&key);
    }
}
