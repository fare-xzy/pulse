//! 本地 Mock Server：把集合里请求的「示例响应」挂成本地 HTTP 服务。
//! 纯标准库 TcpListener + 线程，不引入额外依赖。

use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MockRoute {
    pub method: String,
    pub path: String,
    #[serde(default)]
    pub status: u16,
    #[serde(default)]
    pub headers: Vec<(String, String)>,
    #[serde(default)]
    pub body: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MockStatus {
    pub running: bool,
    pub port: u16,
    pub hits: u64,
    pub routes: usize,
}

struct MockState {
    stop: Arc<AtomicBool>,
    hits: Arc<AtomicU64>,
    port: u16,
    routes: usize,
    handle: Option<thread::JoinHandle<()>>,
}

static STATE: Mutex<Option<MockState>> = Mutex::new(None);

fn status_text(code: u16) -> &'static str {
    match code {
        200 => "OK",
        201 => "Created",
        202 => "Accepted",
        204 => "No Content",
        301 => "Moved Permanently",
        302 => "Found",
        304 => "Not Modified",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        409 => "Conflict",
        422 => "Unprocessable Entity",
        429 => "Too Many Requests",
        500 => "Internal Server Error",
        502 => "Bad Gateway",
        503 => "Service Unavailable",
        _ => "OK",
    }
}

/// 把路由里的 path 规整成纯路径（去掉协议/主机/查询）
fn norm_path(p: &str) -> String {
    let p = p.trim();
    let p = match p.find("://") {
        Some(i) => match p[i + 3..].find('/') {
            Some(j) => &p[i + 3 + j..],
            None => "/",
        },
        None => p,
    };
    let p = p.split('?').next().unwrap_or("/");
    let p = p.split('#').next().unwrap_or("/");
    if p.is_empty() { "/".to_string() } else { p.to_string() }
}

/// /users/{id} / /users/:id 这类路径模板按段匹配
fn path_matches(route_path: &str, req_path: &str) -> bool {
    let a: Vec<&str> = route_path.split('/').filter(|s| !s.is_empty()).collect();
    let b: Vec<&str> = req_path.split('/').filter(|s| !s.is_empty()).collect();
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b.iter()).all(|(x, y)| {
        (x.starts_with('{') && x.ends_with('}')) || x.starts_with(':') || x == y
    })
}

fn respond(stream: &mut TcpStream, status: u16, headers: &[(String, String)], body: &str) {
    let mut out = format!("HTTP/1.1 {} {}\r\n", status, status_text(status));
    let mut has_ct = false;
    for (k, v) in headers {
        let kl = k.to_lowercase();
        if kl == "content-length" || kl == "connection" || kl == "transfer-encoding" {
            continue;
        }
        if kl == "content-type" {
            has_ct = true;
        }
        out.push_str(&format!("{k}: {v}\r\n"));
    }
    if !has_ct {
        out.push_str("Content-Type: application/json; charset=utf-8\r\n");
    }
    out.push_str(&format!(
        "Content-Length: {}\r\nConnection: close\r\nAccess-Control-Allow-Origin: *\r\n\r\n",
        body.as_bytes().len()
    ));
    let _ = stream.write_all(out.as_bytes());
    let _ = stream.write_all(body.as_bytes());
    let _ = stream.flush();
}

fn handle_conn(mut stream: TcpStream, routes: Arc<Vec<MockRoute>>, verbose: bool) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut buf: Vec<u8> = Vec::new();
    let mut tmp = [0u8; 4096];
    // 头没收全时遇到 EINTR / 读超时（CI 上会偶发）要接着读，不能拿半截请求去匹配路由
    let deadline = std::time::Instant::now() + Duration::from_secs(4);
    loop {
        match stream.read(&mut tmp) {
            Ok(0) => break,
            Ok(n) => {
                buf.extend_from_slice(&tmp[..n]);
                if buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    break;
                }
            }
            Err(e)
                if matches!(
                    e.kind(),
                    std::io::ErrorKind::Interrupted
                        | std::io::ErrorKind::WouldBlock
                        | std::io::ErrorKind::TimedOut
                ) =>
            {
                if std::time::Instant::now() > deadline {
                    break;
                }
                continue;
            }
            Err(_) => break,
        }
    }
    let text = String::from_utf8_lossy(&buf).to_string();
    let first = text.lines().next().unwrap_or("").to_string();
    let mut it = first.split_whitespace();
    let method = it.next().unwrap_or("GET").to_uppercase();
    let target = it.next().unwrap_or("/");
    let path = norm_path(target);

    if verbose {
        println!("[mock] {method} {target}");
    }

    if method == "OPTIONS" {
        respond(&mut stream, 204, &[], "");
        return;
    }

    let hit = routes.iter().find(|r| {
        r.method.eq_ignore_ascii_case(&method) && path_matches(&norm_path(&r.path), &path)
    });

    match hit {
        Some(route) => {
            let status = if route.status == 0 { 200 } else { route.status };
            respond(&mut stream, status, &route.headers, &route.body);
        }
        None => {
            let body = format!(
                "{{\"mock\":true,\"error\":\"没有匹配的 mock 示例\",\"method\":\"{method}\",\"path\":\"{path}\"}}"
            );
            respond(&mut stream, 404, &[], &body);
        }
    }
}

fn start_inner(port: u16, routes: Vec<MockRoute>) -> Result<MockStatus, String> {
    let _ = mock_stop();
    let listener =
        TcpListener::bind(("127.0.0.1", port)).map_err(|e| format!("端口 {port} 绑定失败: {e}"))?;
    let actual_port = listener
        .local_addr()
        .map(|a| a.port())
        .unwrap_or(port);
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("设置非阻塞失败: {e}"))?;

    let stop = Arc::new(AtomicBool::new(false));
    let hits = Arc::new(AtomicU64::new(0));
    let n_routes = routes.len();
    let routes_arc = Arc::new(routes);
    let verbose = cfg!(debug_assertions);

    let st = stop.clone();
    let hh = hits.clone();
    let rt = routes_arc.clone();
    let handle = thread::spawn(move || {
        while !st.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((stream, _)) => {
                    let h = hh.clone();
                    let r = rt.clone();
                    h.fetch_add(1, Ordering::Relaxed);
                    thread::spawn(move || handle_conn(stream, r, verbose));
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(30))
                }
                Err(_) => thread::sleep(Duration::from_millis(100)),
            }
        }
    });

    let mut guard = STATE.lock().map_err(|e| e.to_string())?;
    *guard = Some(MockState {
        stop,
        hits,
        port: actual_port,
        routes: n_routes,
        handle: Some(handle),
    });

    Ok(MockStatus {
        running: true,
        port: actual_port,
        hits: 0,
        routes: n_routes,
    })
}

#[tauri::command(async)]
pub fn mock_start(port: u16, routes: Vec<MockRoute>) -> Result<MockStatus, String> {
    start_inner(port, routes)
}

#[tauri::command(async)]
pub fn mock_stop() -> Result<(), String> {
    let taken = match STATE.lock() {
        Ok(mut g) => g.take(),
        Err(e) => return Err(e.to_string()),
    };
    if let Some(mut st) = taken {
        st.stop.store(true, Ordering::Relaxed);
        if let Some(h) = st.handle.take() {
            let _ = h.join();
        }
    }
    Ok(())
}

#[tauri::command(async)]
pub fn mock_status() -> MockStatus {
    if let Ok(g) = STATE.lock() {
        if let Some(st) = g.as_ref() {
            return MockStatus {
                running: true,
                port: st.port,
                hits: st.hits.load(Ordering::Relaxed),
                routes: st.routes,
            };
        }
    }
    MockStatus {
        running: false,
        port: 0,
        hits: 0,
        routes: 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fetch(port: u16, req: &str) -> String {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        s.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        s.write_all(req.as_bytes()).unwrap();
        let mut out = String::new();
        let _ = s.read_to_string(&mut out);
        out
    }

    #[test]
    fn mock_serves_example_and_404() {
        let routes = vec![MockRoute {
            method: "GET".into(),
            path: "/users/{id}".into(),
            status: 200,
            headers: vec![("Content-Type".into(), "application/json".into())],
            body: r#"{"id":123,"name":"mock"}"#.into(),
        }];
        let st = start_inner(0, routes).unwrap();
        assert!(st.port > 0 && st.routes == 1);

        let r1 = fetch(st.port, "GET /users/42 HTTP/1.1\r\nHost: x\r\n\r\n");
        assert!(r1.starts_with("HTTP/1.1 200 OK"), "{r1}");
        assert!(r1.contains(r#"{"id":123,"name":"mock"}"#));
        assert!(r1.to_lowercase().contains("content-type: application/json"));

        let r2 = fetch(st.port, "DELETE /users/42 HTTP/1.1\r\nHost: x\r\n\r\n");
        assert!(r2.starts_with("HTTP/1.1 404"), "{r2}");
        assert!(r2.contains("\"mock\":true"));

        let status = mock_status();
        assert!(status.running && status.hits >= 2);

        mock_stop().unwrap();
        assert!(!mock_status().running);
    }

    #[test]
    fn path_matching_rules() {
        assert!(path_matches("/users/{id}", "/users/1"));
        assert!(!path_matches("/users/{id}", "/users"));
        assert!(path_matches("/users/:id/orders", "/users/9/orders"));
        assert!(path_matches("/a/b", "/a/b"));
        assert!(!path_matches("/a/b", "/a/c"));
        assert_eq!(norm_path("https://api.x.com/users?x=1"), "/users");
        assert_eq!(norm_path("https://api.x.com"), "/");
    }
}
