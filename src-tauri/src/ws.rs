//! WebSocket 客户端（RFC 6455，最小可用实现）
//! ws:// 走 TcpStream，wss:// 走 rustls(ring + webpki-roots)。
//! 支持：文本/二进制帧收发、ping→自动 pong、close；不做分片与 permessage-deflate。

use base64::Engine;
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WsEvent {
    pub kind: String,
    pub text: String,
    pub ts: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WsConnectArgs {
    pub id: String,
    pub url: String,
    #[serde(default)]
    pub headers: Vec<(String, String)>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WsConnectResult {
    pub ok: bool,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WsPollResult {
    pub events: Vec<WsEvent>,
    pub closed: bool,
}

enum WsStream {
    Plain(TcpStream),
    Tls(Box<rustls::StreamOwned<rustls::ClientConnection, TcpStream>>),
}

impl Read for WsStream {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        match self {
            WsStream::Plain(s) => s.read(buf),
            WsStream::Tls(s) => s.read(buf),
        }
    }
}

impl Write for WsStream {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        match self {
            WsStream::Plain(s) => s.write(buf),
            WsStream::Tls(s) => s.write(buf),
        }
    }
    fn flush(&mut self) -> std::io::Result<()> {
        match self {
            WsStream::Plain(s) => s.flush(),
            WsStream::Tls(s) => s.flush(),
        }
    }
}

struct WsConn {
    stream: Arc<Mutex<WsStream>>,
    events: Arc<Mutex<Vec<WsEvent>>>,
    closed: Arc<AtomicBool>,
}

static WS: Mutex<Option<HashMap<String, WsConn>>> = Mutex::new(None);
static WS_COUNTER: AtomicU64 = AtomicU64::new(0);

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn push_event(events: &Arc<Mutex<Vec<WsEvent>>>, kind: &str, text: &str) {
    if let Ok(mut ev) = events.lock() {
        ev.push(WsEvent {
            kind: kind.to_string(),
            text: text.to_string(),
            ts: now_ms(),
        });
        if ev.len() > 2000 {
            let drop_n = ev.len() - 2000;
            ev.drain(..drop_n);
        }
    }
}

/// 用 md5 拼伪随机字节（握手 key / 帧 mask 用，安全性要求低）
fn pseudo_random_bytes(seed: &str, n: usize) -> Vec<u8> {
    let mut out: Vec<u8> = Vec::new();
    let mut i: u64 = 0;
    while out.len() < n {
        let c = WS_COUNTER.fetch_add(1, Ordering::Relaxed);
        let s = format!("{}-{}-{}-{}", seed, c, i, now_ms());
        let d = md5::compute(s.as_bytes());
        out.extend_from_slice(&d.0);
        i += 1;
    }
    out.truncate(n);
    out
}

fn find_sub(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

fn send_frame(stream: &Arc<Mutex<WsStream>>, opcode: u8, payload: &[u8]) -> Result<(), String> {
    let mask = pseudo_random_bytes("ws-mask", 4);
    let m = [mask[0], mask[1], mask[2], mask[3]];
    let len = payload.len();
    let mut frame: Vec<u8> = Vec::with_capacity(len + 14);
    frame.push(0x80 | (opcode & 0x0f));
    if len < 126 {
        frame.push(0x80 | (len as u8));
    } else if len <= 65535 {
        frame.push(0x80 | 126);
        frame.extend_from_slice(&(len as u16).to_be_bytes());
    } else {
        frame.push(0x80 | 127);
        frame.extend_from_slice(&(len as u64).to_be_bytes());
    }
    frame.extend_from_slice(&m);
    for (i, b) in payload.iter().enumerate() {
        frame.push(b ^ m[i % 4]);
    }
    let mut g = stream.lock().map_err(|_| "连接状态异常".to_string())?;
    g.write_all(&frame).map_err(|e| format!("发送失败: {e}"))?;
    let _ = g.flush();
    Ok(())
}

/// 尝试从 buffer 头部解析一个完整帧（server→client 通常不带 mask，也兼容带 mask）
fn try_parse_frame(buf: &mut Vec<u8>) -> Option<(u8, Vec<u8>)> {
    if buf.len() < 2 {
        return None;
    }
    let b0 = buf[0];
    let b1 = buf[1];
    let opcode = b0 & 0x0f;
    let masked = (b1 & 0x80) != 0;
    let mut len = (b1 & 0x7f) as usize;
    let mut off = 2usize;
    if len == 126 {
        if buf.len() < off + 2 {
            return None;
        }
        len = u16::from_be_bytes([buf[off], buf[off + 1]]) as usize;
        off += 2;
    } else if len == 127 {
        if buf.len() < off + 8 {
            return None;
        }
        let mut arr = [0u8; 8];
        arr.copy_from_slice(&buf[off..off + 8]);
        len = u64::from_be_bytes(arr) as usize;
        off += 8;
    }
    let mask = if masked {
        if buf.len() < off + 4 {
            return None;
        }
        let mut m = [0u8; 4];
        m.copy_from_slice(&buf[off..off + 4]);
        off += 4;
        Some(m)
    } else {
        None
    };
    if buf.len() < off + len {
        return None;
    }
    let mut payload = buf[off..off + len].to_vec();
    if let Some(m) = mask {
        for (i, b) in payload.iter_mut().enumerate() {
            *b ^= m[i % 4];
        }
    }
    buf.drain(..off + len);
    Some((opcode, payload))
}

fn ws_reader_loop(
    stream: Arc<Mutex<WsStream>>,
    events: Arc<Mutex<Vec<WsEvent>>>,
    closed: Arc<AtomicBool>,
    mut pending: Vec<u8>,
) {
    let mut tmp = [0u8; 4096];
    loop {
        if closed.load(Ordering::Relaxed) {
            break;
        }
        if let Some((opcode, payload)) = try_parse_frame(&mut pending) {
            match opcode {
                0x1 => push_event(&events, "text", &String::from_utf8_lossy(&payload)),
                0x2 => push_event(
                    &events,
                    "binary",
                    &base64::engine::general_purpose::STANDARD.encode(&payload),
                ),
                0x8 => {
                    push_event(&events, "close", "服务端关闭连接");
                    let _ = send_frame(&stream, 0x8, &[]);
                    closed.store(true, Ordering::Relaxed);
                    break;
                }
                0x9 => {
                    let _ = send_frame(&stream, 0xA, &payload);
                }
                0xA => push_event(&events, "pong", "pong"),
                _ => {}
            }
            continue;
        }
        let res = {
            let mut g = match stream.lock() {
                Ok(g) => g,
                Err(_) => break,
            };
            g.read(&mut tmp)
        };
        match res {
            Ok(0) => {
                push_event(&events, "close", "连接已关闭");
                closed.store(true, Ordering::Relaxed);
                break;
            }
            Ok(n) => pending.extend_from_slice(&tmp[..n]),
            Err(e)
                if e.kind() == std::io::ErrorKind::WouldBlock
                    || e.kind() == std::io::ErrorKind::TimedOut =>
            {
                std::thread::sleep(Duration::from_millis(20));
            }
            Err(e) => {
                push_event(&events, "error", &format!("读取失败: {e}"));
                closed.store(true, Ordering::Relaxed);
                break;
            }
        }
    }
}

fn ws_connect_inner(id: &str, url: &str, headers: &[(String, String)]) -> Result<(), String> {
    let trimmed = url.trim();
    let (scheme, rest) = trimmed
        .split_once("://")
        .ok_or_else(|| "URL 必须以 ws:// 或 wss:// 开头".to_string())?;
    let scheme_l = scheme.to_ascii_lowercase();
    if scheme_l != "ws" && scheme_l != "wss" {
        return Err("只支持 ws:// 或 wss://".to_string());
    }
    let (hostport, path) = match rest.find('/') {
        Some(i) => (&rest[..i], &rest[i..]),
        None => (rest, "/"),
    };
    let (host, port) = match hostport.rsplit_once(':') {
        Some((h, p)) => (
            h,
            p.parse::<u16>().map_err(|_| format!("端口不合法: {p}"))?,
        ),
        None => (hostport, if scheme_l == "wss" { 443 } else { 80 }),
    };
    if host.is_empty() {
        return Err("URL 缺少主机名".to_string());
    }
    let tcp = TcpStream::connect((host, port))
        .map_err(|e| format!("连接 {host}:{port} 失败: {e}"))?;
    let _ = tcp.set_nodelay(true);
    let _ = tcp.set_read_timeout(Some(Duration::from_millis(200)));

    let mut stream = if scheme_l == "wss" {
        let mut roots = rustls::RootCertStore::empty();
        roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        let config = rustls::ClientConfig::builder()
            .with_root_certificates(roots)
            .with_no_client_auth();
        let sn = rustls::pki_types::ServerName::try_from(host.to_string())
            .map_err(|e| format!("主机名不合法: {e}"))?;
        let conn = rustls::ClientConnection::new(Arc::new(config), sn)
            .map_err(|e| format!("TLS 初始化失败: {e}"))?;
        WsStream::Tls(Box::new(rustls::StreamOwned::new(conn, tcp)))
    } else {
        WsStream::Plain(tcp)
    };

    let key = base64::engine::general_purpose::STANDARD.encode(pseudo_random_bytes("ws-key", 16));
    let mut req = format!(
        "GET {path} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\nUser-Agent: Pulse/ws\r\n"
    );
    for (k, v) in headers {
        let kk = k.trim();
        if kk.is_empty() {
            continue;
        }
        if kk.eq_ignore_ascii_case("host")
            || kk.eq_ignore_ascii_case("upgrade")
            || kk.eq_ignore_ascii_case("connection")
            || kk.eq_ignore_ascii_case("sec-websocket-key")
            || kk.eq_ignore_ascii_case("sec-websocket-version")
        {
            continue;
        }
        req.push_str(&format!("{kk}: {v}\r\n"));
    }
    req.push_str("\r\n");
    stream
        .write_all(req.as_bytes())
        .map_err(|e| format!("发送握手请求失败: {e}"))?;
    let _ = stream.flush();

    // 读 101 响应头（200ms 轮询，最多 8 秒）
    let deadline = Instant::now() + Duration::from_secs(8);
    let mut buf: Vec<u8> = Vec::new();
    let mut tmp = [0u8; 2048];
    let head_end = loop {
        if let Some(p) = find_sub(&buf, b"\r\n\r\n") {
            break p;
        }
        if Instant::now() > deadline {
            return Err("握手超时（8s 没收到 101 响应）".to_string());
        }
        match stream.read(&mut tmp) {
            Ok(0) => return Err("连接被服务端关闭（握手阶段）".to_string()),
            Ok(n) => buf.extend_from_slice(&tmp[..n]),
            Err(e)
                if e.kind() == std::io::ErrorKind::WouldBlock
                    || e.kind() == std::io::ErrorKind::TimedOut =>
            {
                continue
            }
            Err(e) => return Err(format!("读取握手响应失败: {e}")),
        }
    };
    let head = String::from_utf8_lossy(&buf[..head_end]).to_string();
    let status_line = head.lines().next().unwrap_or("").to_string();
    if !status_line.contains(" 101") {
        return Err(format!("握手被拒绝: {}", status_line.trim()));
    }
    let mut hasher = Sha1::new();
    hasher.update(key.as_bytes());
    hasher.update(b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11");
    let expected = base64::engine::general_purpose::STANDARD.encode(hasher.finalize());
    let accept = head
        .lines()
        .find_map(|l| {
            l.split_once(':').and_then(|(k, v)| {
                if k.trim().eq_ignore_ascii_case("sec-websocket-accept") {
                    Some(v.trim().to_string())
                } else {
                    None
                }
            })
        })
        .unwrap_or_default();
    if !accept.is_empty() && accept != expected {
        return Err("Sec-WebSocket-Accept 校验失败（可能不是 WebSocket 服务）".to_string());
    }

    let leftover: Vec<u8> = buf[head_end + 4..].to_vec();
    let stream_arc = Arc::new(Mutex::new(stream));
    let events: Arc<Mutex<Vec<WsEvent>>> = Arc::new(Mutex::new(Vec::new()));
    let closed = Arc::new(AtomicBool::new(false));
    let st2 = stream_arc.clone();
    let ev2 = events.clone();
    let cl2 = closed.clone();
    std::thread::spawn(move || ws_reader_loop(st2, ev2, cl2, leftover));

    push_event(&events, "open", &format!("已连接 {trimmed}"));
    let mut g = WS.lock().map_err(|_| "状态锁异常".to_string())?;
    let map = g.get_or_insert_with(HashMap::new);
    map.insert(
        id.to_string(),
        WsConn {
            stream: stream_arc,
            events,
            closed,
        },
    );
    Ok(())
}

#[tauri::command(async)]
pub fn ws_connect(args: WsConnectArgs) -> WsConnectResult {
    match ws_connect_inner(&args.id, &args.url, &args.headers) {
        Ok(()) => WsConnectResult {
            ok: true,
            error: None,
        },
        Err(e) => WsConnectResult {
            ok: false,
            error: Some(e),
        },
    }
}

#[tauri::command(async)]
pub fn ws_send(id: String, text: String) -> Result<(), String> {
    let stream = {
        let g = WS.lock().map_err(|_| "状态锁异常".to_string())?;
        let map = g.as_ref().ok_or_else(|| "没有活动的 WebSocket".to_string())?;
        let c = map.get(&id).ok_or_else(|| "连接不存在".to_string())?;
        if c.closed.load(Ordering::Relaxed) {
            return Err("连接已关闭".to_string());
        }
        c.stream.clone()
    };
    send_frame(&stream, 0x1, text.as_bytes())
}

#[tauri::command(async)]
pub fn ws_poll(id: String) -> WsPollResult {
    if let Ok(g) = WS.lock() {
        if let Some(map) = g.as_ref() {
            if let Some(c) = map.get(&id) {
                let events: Vec<WsEvent> = match c.events.lock() {
                    Ok(mut ev) => ev.drain(..).collect(),
                    Err(_) => Vec::new(),
                };
                return WsPollResult {
                    events,
                    closed: c.closed.load(Ordering::Relaxed),
                };
            }
        }
    }
    WsPollResult {
        events: Vec::new(),
        closed: true,
    }
}

#[tauri::command(async)]
pub fn ws_close(id: String) -> Result<(), String> {
    let stream_opt = {
        let g = WS.lock().map_err(|_| "状态锁异常".to_string())?;
        match g.as_ref().and_then(|m| m.get(&id)) {
            Some(c) => {
                if c.closed.load(Ordering::Relaxed) {
                    None
                } else {
                    c.closed.store(true, Ordering::Relaxed);
                    Some(c.stream.clone())
                }
            }
            None => None,
        }
    };
    if let Some(stream) = stream_opt {
        let _ = send_frame(&stream, 0x8, &[]);
    }
    if let Ok(mut g) = WS.lock() {
        if let Some(map) = g.as_mut() {
            map.remove(&id);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    fn accept_key(key: &str) -> String {
        let mut h = Sha1::new();
        h.update(key.as_bytes());
        h.update(b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11");
        base64::engine::general_purpose::STANDARD.encode(h.finalize())
    }

    fn spawn_echo_ws_server() -> (u16, std::thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            let (mut sock, _) = listener.accept().unwrap();
            let mut buf: Vec<u8> = Vec::new();
            let mut tmp = [0u8; 2048];
            loop {
                let n = sock.read(&mut tmp).unwrap_or(0);
                if n == 0 {
                    return;
                }
                buf.extend_from_slice(&tmp[..n]);
                if find_sub(&buf, b"\r\n\r\n").is_some() {
                    break;
                }
            }
            let text = String::from_utf8_lossy(&buf).to_string();
            let key = text
                .lines()
                .find_map(|l| {
                    l.split_once(':').and_then(|(k, v)| {
                        if k.trim().eq_ignore_ascii_case("sec-websocket-key") {
                            Some(v.trim().to_string())
                        } else {
                            None
                        }
                    })
                })
                .unwrap_or_default();
            let resp = format!(
                "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {}\r\n\r\n",
                accept_key(&key)
            );
            sock.write_all(resp.as_bytes()).unwrap();
            let mut pending: Vec<u8> = Vec::new();
            loop {
                while let Some((op, payload)) = try_parse_frame(&mut pending) {
                    if op == 0x1 {
                        let len = payload.len();
                        let mut f = vec![0x81u8];
                        if len < 126 {
                            f.push(len as u8);
                        } else {
                            f.push(126);
                            f.extend_from_slice(&(len as u16).to_be_bytes());
                        }
                        f.extend_from_slice(&payload);
                        sock.write_all(&f).unwrap();
                    } else if op == 0x8 {
                        sock.write_all(&[0x88, 0x00]).unwrap();
                        return;
                    }
                }
                let n = sock.read(&mut tmp).unwrap_or(0);
                if n == 0 {
                    return;
                }
                pending.extend_from_slice(&tmp[..n]);
            }
        });
        (port, handle)
    }

    #[test]
    fn ws_echo_roundtrip() {
        let (port, srv) = spawn_echo_ws_server();
        let url = format!("ws://127.0.0.1:{port}/echo");
        let r = ws_connect_inner("t1", &url, &[]);
        assert!(r.is_ok(), "{:?}", r.err());

        ws_send("t1".into(), "hello ws".into()).unwrap();

        let deadline = Instant::now() + Duration::from_secs(5);
        let mut got = String::new();
        while Instant::now() < deadline {
            let p = ws_poll("t1".into());
            for e in p.events {
                if e.kind == "text" {
                    got = e.text;
                }
            }
            if got == "hello ws" {
                break;
            }
            std::thread::sleep(Duration::from_millis(30));
        }
        assert_eq!(got, "hello ws");
        ws_close("t1".into()).unwrap();
        let _ = srv.join();
    }

    #[test]
    fn ws_connect_rejects_bad_url() {
        assert!(ws_connect_inner("bad1", "http://x/y", &[]).is_err());
        assert!(ws_connect_inner("bad2", "no-scheme", &[]).is_err());
        // 连不上
        let r = ws_connect_inner("bad3", "ws://127.0.0.1:1/x", &[]);
        assert!(r.is_err());
    }

    #[test]
    fn frame_parser_handles_lengths_and_mask() {
        // 短帧（unmasked）
        let mut b = vec![0x81, 3, b'a', b'b', b'c'];
        assert_eq!(try_parse_frame(&mut b), Some((1, b"abc".to_vec())));
        assert!(try_parse_frame(&mut b).is_none());
        // 126 长度 + masked
        let payload = vec![b'z'; 200];
        let mask = [1u8, 2, 3, 4];
        let mut f = vec![0x81, 0x80 | 126, 0, 200];
        f.extend_from_slice(&mask);
        for (i, x) in payload.iter().enumerate() {
            f.push(x ^ mask[i % 4]);
        }
        let (op, out) = try_parse_frame(&mut f).unwrap();
        assert_eq!(op, 1);
        assert_eq!(out.len(), 200);
        assert!(out.iter().all(|&x| x == b'z'));
        // 半包返回 None
        let mut half = vec![0x81, 5, b'h', b'i'];
        assert!(try_parse_frame(&mut half).is_none());
        half.extend_from_slice(b"llo");
        assert_eq!(try_parse_frame(&mut half), Some((1, b"hillo".to_vec())));
    }
}
