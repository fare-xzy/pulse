//! HTTP 请求执行 — 所有网络 IO 都在这里。
//! 用 ureq 3（blocking, rustls+ring）。command 标 `#[tauri::command(async)]`
//! 让 sync fn 跑到线程池，绝不阻塞主线程。

use base64::Engine;
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use ureq::Agent;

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
    pub timeout_ms: Option<u64>,
    #[serde(default)]
    pub follow_redirects: Option<bool>,
    #[serde(default)]
    pub verify_tls: Option<bool>,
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

    let config = Agent::config_builder()
        .timeout_global(Some(Duration::from_millis(timeout_ms)))
        .http_status_as_error(false)
        .max_redirects(if follow { 10 } else { 0 })
        .user_agent(format!("Pulse/{}", env!("CARGO_PKG_VERSION")))
        .tls_config(tls)
        .build();
    let agent: Agent = config.into();

    let mut rb = ureq::http::Request::builder()
        .method(method_str.as_str())
        .uri(&url);

    for (k, v) in &req.headers {
        let key = k.trim();
        if key.is_empty() {
            continue;
        }
        // Host / Content-Length 交给客户端自己算
        if key.eq_ignore_ascii_case("host") || key.eq_ignore_ascii_case("content-length") {
            continue;
        }
        rb = rb.header(key, v.as_str());
    }

    let body_bytes: Vec<u8> = match &req.body {
        Some(b) => b.clone().into_bytes(),
        None => Vec::new(),
    };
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
