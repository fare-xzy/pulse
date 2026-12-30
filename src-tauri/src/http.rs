//! HTTP 请求执行 — 所有网络 IO 都在这里，绝不在主线程阻塞（async command）。

use base64::Engine;
use reqwest::header::{HeaderName, HeaderValue};
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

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
    // 空 body 当作文本；包含 NUL 或非 UTF-8 视为二进制
    if bytes.is_empty() {
        return true;
    }
    if bytes.contains(&0) {
        return false;
    }
    std::str::from_utf8(bytes).is_ok()
}

async fn send_inner(req: RequestArgs) -> ResponseResult {
    let started = Instant::now();

    let url = req.url.trim().to_string();
    if url.is_empty() {
        return ResponseResult::fail("URL 为空".to_string(), 0);
    }
    let url = if !url.contains("://") {
        format!("http://{url}")
    } else {
        url
    };

    let method_str = req.method.trim().to_uppercase();
    let method = match reqwest::Method::from_bytes(method_str.as_bytes()) {
        Ok(m) => m,
        Err(_) => return ResponseResult::fail(format!("无效的请求方法: {}", method_str), 0),
    };

    let timeout_ms = req.timeout_ms.unwrap_or(60_000).max(1);
    let follow = req.follow_redirects.unwrap_or(true);
    let verify_tls = req.verify_tls.unwrap_or(true);

    let mut builder = reqwest::Client::builder()
        .timeout(Duration::from_millis(timeout_ms))
        .danger_accept_invalid_certs(!verify_tls)
        .user_agent(format!("FeiGe/{}", env!("CARGO_PKG_VERSION")));
    builder = if follow {
        builder.redirect(reqwest::redirect::Policy::limited(10))
    } else {
        builder.redirect(reqwest::redirect::Policy::none())
    };
    let client = match builder.build() {
        Ok(c) => c,
        Err(e) => return ResponseResult::fail(format!("创建 HTTP 客户端失败: {e}"), started.elapsed().as_millis() as u64),
    };

    let mut rb = client.request(method, &url);

    // headers — 无效的 header 名/值跳过（不中断请求），Host/Content-Length 交给 reqwest
    for (k, v) in &req.headers {
        let key = k.trim();
        if key.is_empty() {
            continue;
        }
        if key.eq_ignore_ascii_case("host") || key.eq_ignore_ascii_case("content-length") {
            continue;
        }
        if let (Ok(hn), Ok(hv)) = (HeaderName::from_bytes(key.as_bytes()), HeaderValue::from_str(v)) {
            rb = rb.header(hn, hv);
        }
    }

    if let Some(body) = &req.body {
        rb = rb.body(body.clone().into_bytes());
    }

    let resp = match rb.send().await {
        Ok(r) => r,
        Err(e) => {
            let msg = if e.is_timeout() {
                format!("请求超时（{} ms）", timeout_ms)
            } else if e.is_connect() {
                format!("连接失败: {e}")
            } else {
                format!("请求失败: {e}")
            };
            return ResponseResult::fail(msg, started.elapsed().as_millis() as u64);
        }
    };

    let status = resp.status();
    let final_url = resp.url().to_string();
    let headers: Vec<(String, String)> = resp
        .headers()
        .iter()
        .map(|(k, v)| (k.as_str().to_string(), v.to_str().unwrap_or("<binary>").to_string()))
        .collect();
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();

    let bytes = match resp.bytes().await {
        Ok(b) => b,
        Err(e) => return ResponseResult::fail(format!("读取响应体失败: {e}"), started.elapsed().as_millis() as u64),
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
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or("").to_string(),
        duration_ms,
        size_bytes,
        headers,
        body_text,
        body_base64: base64::engine::general_purpose::STANDARD.encode(&bytes),
        is_text,
        content_type,
        final_url,
        error: None,
    }
}

#[tauri::command]
pub async fn send_request(req: RequestArgs) -> ResponseResult {
    send_inner(req).await
}
