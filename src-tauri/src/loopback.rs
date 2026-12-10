//! Minimal loopback-only HTTP/1.1 client and port probe.
//! Never consults system HTTP proxies and requires zero external HTTP crates.

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::time::{Duration, Instant};

const PORT_RELEASE_WAIT: Duration = Duration::from_secs(3);
const PORT_RETRY_STEP: Duration = Duration::from_millis(150);

fn claim_port(host: &str, port: u16) -> Option<u16> {
    let listener = TcpListener::bind((host, port)).ok()?;
    let bound = listener.local_addr().ok()?.port();
    drop(listener);
    Some(bound)
}

/// Picks the port for the local server: reuses `previous` on restart (so browser
/// storage stays on the same origin), else tries `preferred`, else an OS port.
pub fn find_port(host: &str, previous: Option<u16>, preferred: u16) -> Option<u16> {
    if let Some(prev) = previous {
        let deadline = Instant::now() + PORT_RELEASE_WAIT;
        loop {
            if let Some(port) = claim_port(host, prev) {
                return Some(port);
            }
            if Instant::now() >= deadline {
                break;
            }
            std::thread::sleep(PORT_RETRY_STEP);
        }
    }
    if preferred != 0 {
        if let Some(port) = claim_port(host, preferred) {
            return Some(port);
        }
    }
    claim_port(host, 0)
}

/// Performs a single HTTP/1.1 GET against `host:port` with `Connection: close`.
pub fn http_get(host: &str, port: u16, path: &str, timeout: Duration) -> Result<(u16, Vec<u8>), String> {
    let addr: SocketAddr = format!("{host}:{port}")
        .parse()
        .map_err(|e| format!("invalid address: {e}"))?;
    let mut stream = TcpStream::connect_timeout(&addr, timeout).map_err(|e| e.to_string())?;
    let _ = stream.set_read_timeout(Some(timeout));
    let _ = stream.set_write_timeout(Some(timeout));

    let request = format!(
        "GET {path} HTTP/1.1\r\nHost: {host}:{port}\r\nConnection: close\r\nAccept: */*\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).map_err(|e| e.to_string())?;

    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).map_err(|e| e.to_string())?;

    let header_end = find_header_end(&raw).ok_or_else(|| "malformed HTTP response".to_string())?;
    let header_text = String::from_utf8_lossy(&raw[..header_end]);
    let mut lines = header_text.split("\r\n");
    let status_line = lines.next().unwrap_or("");
    let status = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse::<u16>().ok())
        .ok_or_else(|| format!("invalid status line: {status_line}"))?;

    let is_chunked = lines.any(|line| {
        let lower = line.to_ascii_lowercase();
        lower.starts_with("transfer-encoding:") && lower.contains("chunked")
    });

    let body_slice = &raw[header_end + 4..];
    let body = if is_chunked {
        decode_chunked(body_slice)?
    } else {
        body_slice.to_vec()
    };

    Ok((status, body))
}

pub fn http_get_json(
    host: &str,
    port: u16,
    path: &str,
    timeout: Duration,
) -> Result<serde_json::Value, String> {
    let (status, body) = http_get(host, port, path, timeout)?;
    if !(200..300).contains(&status) {
        return Err(format!("HTTP {status}"));
    }
    serde_json::from_slice(&body).map_err(|e| format!("invalid JSON: {e}"))
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n")
}

fn decode_chunked(mut input: &[u8]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    loop {
        let line_end = input
            .windows(2)
            .position(|w| w == b"\r\n")
            .ok_or_else(|| "truncated chunk size".to_string())?;
        let size_str = std::str::from_utf8(&input[..line_end])
            .map_err(|_| "non-utf8 chunk size".to_string())?
            .split(';')
            .next()
            .unwrap_or("")
            .trim();
        let size = usize::from_str_radix(size_str, 16)
            .map_err(|_| format!("invalid chunk size: {size_str}"))?;
        input = &input[line_end + 2..];
        if size == 0 {
            break;
        }
        if input.len() < size + 2 {
            return Err("truncated chunk body".into());
        }
        out.extend_from_slice(&input[..size]);
        input = &input[size + 2..];
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_chunked_body() {
        let raw = b"4\r\nWiki\r\n5\r\npedia\r\n0\r\n\r\n";
        assert_eq!(decode_chunked(raw).unwrap(), b"Wikipedia");
    }

    #[test]
    fn finds_free_ephemeral_port() {
        let port = find_port("127.0.0.1", None, 0).expect("free port");
        assert!(port > 0);
    }
}
