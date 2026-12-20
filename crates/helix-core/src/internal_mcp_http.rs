use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::JoinHandle;
use uuid::Uuid;

pub const MAX_HEADER_BYTES: usize = 32 * 1024;
pub const MAX_BODY_BYTES: usize = 1024 * 1024;
pub const HEADER_READ_TIMEOUT: Duration = Duration::from_secs(10);
pub const BODY_READ_TIMEOUT: Duration = Duration::from_secs(15);
pub const RESPONSE_WRITE_TIMEOUT: Duration = Duration::from_secs(10);

pub type BoxedMcpFuture = Pin<Box<dyn Future<Output = Option<String>> + Send>>;

/// Hardened loopback-only HTTP transport shared by Helix's internal MCP servers.
///
/// Enforces:
/// - Loopback bind (`127.0.0.1:0`)
/// - `POST`-only (`405 Method Not Allowed`)
/// - Rejects any `Origin` header (`403 Forbidden`)
/// - Validates `Host` is `127.0.0.1` or `localhost` (`403 Forbidden`)
/// - Constant-time `Authorization: Bearer <token>` authentication (`401 Unauthorized`)
/// - Rejects `Transfer-Encoding` (`501 Not Implemented`)
/// - Requires `Content-Length` (`411 Length Required`)
/// - 32 KiB header cap (`431 Request Header Fields Too Large`)
/// - 1 MiB body cap (`413 Payload Too Large`)
/// - Header read, body read, and response write timeouts
/// - `202 Accepted` (empty body) for JSON-RPC notifications (`notifications/*` or missing/null `id`)
pub struct InternalMcpHttpServer {
    port: u16,
    bearer_token: Arc<String>,
    accept_task: JoinHandle<()>,
}

impl Drop for InternalMcpHttpServer {
    fn drop(&mut self) {
        self.accept_task.abort();
    }
}

impl InternalMcpHttpServer {
    pub async fn start<F, Fut>(server_label: &'static str, handler: F) -> Result<Self, String>
    where
        F: Fn(String, Vec<u8>) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Option<String>> + Send + 'static,
    {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Failed to bind {} MCP server: {}", server_label, e))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed to read {} MCP addr: {}", server_label, e))?
            .port();

        let bearer_token = Arc::new(generate_bearer_token());
        let expected_token = Arc::clone(&bearer_token);
        let handler = Arc::new(handler);

        let accept_task = tokio::spawn(async move {
            loop {
                let Ok((stream, _)) = listener.accept().await else {
                    break;
                };
                let token = Arc::clone(&expected_token);
                let handler_ref = Arc::clone(&handler);
                tokio::spawn(async move {
                    let _ = handle_connection(stream, token, move |target, body| {
                        Box::pin(handler_ref(target, body))
                    })
                    .await;
                });
            }
        });

        Ok(Self {
            port,
            bearer_token,
            accept_task,
        })
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn bearer_token(&self) -> &str {
        self.bearer_token.as_str()
    }
}

fn generate_bearer_token() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    let max_len = a.len().max(b.len());
    let mut diff = a.len() ^ b.len();
    for i in 0..max_len {
        let x = *a.get(i).unwrap_or(&0);
        let y = *b.get(i).unwrap_or(&0);
        diff |= (x ^ y) as usize;
    }
    diff == 0
}

fn is_valid_loopback_host(raw_host: &str) -> bool {
    let trimmed = raw_host.trim();
    if trimmed.is_empty() {
        return false;
    }
    let host_only = match trimmed.rsplit_once(':') {
        Some((h, port_str)) => {
            if port_str.is_empty() || !port_str.bytes().all(|b| b.is_ascii_digit()) {
                return false;
            }
            h
        }
        None => trimmed,
    };
    host_only == "127.0.0.1" || host_only.eq_ignore_ascii_case("localhost")
}

fn is_jsonrpc_notification(body: &[u8]) -> bool {
    let Ok(val) = serde_json::from_slice::<serde_json::Value>(body) else {
        return false;
    };
    let Some(obj) = val.as_object() else {
        return false;
    };
    let is_notif_method = obj
        .get("method")
        .and_then(|m| m.as_str())
        .map(|m| m.starts_with("notifications/"))
        .unwrap_or(false);
    let missing_or_null_id = match obj.get("id") {
        None => true,
        Some(v) => v.is_null(),
    };
    is_notif_method || missing_or_null_id
}

enum HeaderReadError {
    Eof,
    TooLarge,
    Io(String),
}

async fn read_line_bounded(
    reader: &mut BufReader<&mut TcpStream>,
    remaining: &mut usize,
) -> Result<String, HeaderReadError> {
    let mut buf = Vec::new();
    loop {
        let available = reader
            .fill_buf()
            .await
            .map_err(|e| HeaderReadError::Io(e.to_string()))?;
        if available.is_empty() {
            if buf.is_empty() {
                return Err(HeaderReadError::Eof);
            }
            break;
        }

        if let Some(pos) = available.iter().position(|&b| b == b'\n') {
            let take = pos + 1;
            if take > *remaining {
                return Err(HeaderReadError::TooLarge);
            }
            buf.extend_from_slice(&available[..take]);
            reader.consume(take);
            *remaining -= take;
            break;
        } else {
            let take = available.len();
            if take > *remaining {
                return Err(HeaderReadError::TooLarge);
            }
            buf.extend_from_slice(available);
            reader.consume(take);
            *remaining -= take;
        }
    }

    Ok(String::from_utf8_lossy(&buf).into_owned())
}

struct ParsedHeaders {
    method: String,
    target: String,
    has_origin: bool,
    host: Option<String>,
    duplicate_host: bool,
    authorization: Option<String>,
    duplicate_authorization: bool,
    has_transfer_encoding: bool,
    content_length: Option<String>,
    duplicate_content_length: bool,
}

async fn read_http_headers(
    reader: &mut BufReader<&mut TcpStream>,
) -> Result<Option<ParsedHeaders>, HeaderReadError> {
    let mut remaining = MAX_HEADER_BYTES;
    let request_line = match read_line_bounded(reader, &mut remaining).await {
        Ok(line) => line,
        Err(HeaderReadError::Eof) => return Ok(None),
        Err(e) => return Err(e),
    };

    let parts: Vec<&str> = request_line.split_whitespace().collect();
    if parts.len() < 2 {
        return Ok(Some(ParsedHeaders {
            method: String::new(),
            target: String::new(),
            has_origin: false,
            host: None,
            duplicate_host: false,
            authorization: None,
            duplicate_authorization: false,
            has_transfer_encoding: false,
            content_length: None,
            duplicate_content_length: false,
        }));
    }

    let method = parts[0].to_string();
    let target = parts[1].to_string();

    let mut has_origin = false;
    let mut host: Option<String> = None;
    let mut duplicate_host = false;
    let mut authorization: Option<String> = None;
    let mut duplicate_authorization = false;
    let mut has_transfer_encoding = false;
    let mut content_length: Option<String> = None;
    let mut duplicate_content_length = false;

    loop {
        let line = match read_line_bounded(reader, &mut remaining).await {
            Ok(l) => l,
            Err(HeaderReadError::Eof) => break,
            Err(e) => return Err(e),
        };
        if line == "\r\n" || line == "\n" || line.trim().is_empty() {
            break;
        }
        if let Some((name, val)) = line.split_once(':') {
            let key = name.trim();
            let value = val.trim();
            if key.eq_ignore_ascii_case("origin") {
                has_origin = true;
            } else if key.eq_ignore_ascii_case("host") {
                if host.is_some() {
                    duplicate_host = true;
                } else {
                    host = Some(value.to_string());
                }
            } else if key.eq_ignore_ascii_case("authorization") {
                if authorization.is_some() {
                    duplicate_authorization = true;
                } else {
                    authorization = Some(value.to_string());
                }
            } else if key.eq_ignore_ascii_case("transfer-encoding") {
                has_transfer_encoding = true;
            } else if key.eq_ignore_ascii_case("content-length") {
                if content_length.is_some() {
                    duplicate_content_length = true;
                } else {
                    content_length = Some(value.to_string());
                }
            }
        }
    }

    Ok(Some(ParsedHeaders {
        method,
        target,
        has_origin,
        host,
        duplicate_host,
        authorization,
        duplicate_authorization,
        has_transfer_encoding,
        content_length,
        duplicate_content_length,
    }))
}

async fn write_response(
    stream: &mut TcpStream,
    status: u16,
    reason: &str,
    extra_headers: &[(&str, &str)],
    body: &[u8],
) -> Result<(), String> {
    let write_fut = async {
        let mut head = format!("HTTP/1.1 {} {}\r\n", status, reason);
        for (k, v) in extra_headers {
            head.push_str(&format!("{}: {}\r\n", k, v));
        }
        if !body.is_empty() {
            head.push_str("Content-Type: application/json\r\n");
        }
        head.push_str(&format!(
            "Content-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
            body.len()
        ));
        stream
            .write_all(head.as_bytes())
            .await
            .map_err(|e| e.to_string())?;
        if !body.is_empty() {
            stream.write_all(body).await.map_err(|e| e.to_string())?;
        }
        stream.flush().await.map_err(|e| e.to_string())?;
        Ok::<(), String>(())
    };

    tokio::time::timeout(RESPONSE_WRITE_TIMEOUT, write_fut)
        .await
        .map_err(|_| "Response write timed out".to_string())?
}

async fn handle_connection<F>(
    mut stream: TcpStream,
    expected_token: Arc<String>,
    handler: F,
) -> Result<(), String>
where
    F: FnOnce(String, Vec<u8>) -> BoxedMcpFuture,
{
    let mut reader = BufReader::new(&mut stream);

    let parsed = match tokio::time::timeout(HEADER_READ_TIMEOUT, read_http_headers(&mut reader)).await
    {
        Ok(Ok(Some(p))) => p,
        Ok(Ok(None)) => return Ok(()),
        Ok(Err(HeaderReadError::TooLarge)) => {
            let stream = reader.into_inner();
            let _ = write_response(
                stream,
                431,
                "Request Header Fields Too Large",
                &[],
                br#"{"error":"Request headers too large"}"#,
            )
            .await;
            return Ok(());
        }
        Ok(Err(HeaderReadError::Eof)) => return Ok(()),
        Ok(Err(HeaderReadError::Io(e))) => return Err(e),
        Err(_) => {
            let stream = reader.into_inner();
            let _ = write_response(
                stream,
                408,
                "Request Timeout",
                &[],
                br#"{"error":"Header read timed out"}"#,
            )
            .await;
            return Ok(());
        }
    };

    if parsed.method.is_empty() || parsed.target.is_empty() {
        let stream = reader.into_inner();
        let _ = write_response(
            stream,
            400,
            "Bad Request",
            &[],
            br#"{"error":"Malformed request line"}"#,
        )
        .await;
        return Ok(());
    }

    if parsed.method != "POST" {
        let stream = reader.into_inner();
        let _ = write_response(
            stream,
            405,
            "Method Not Allowed",
            &[("Allow", "POST")],
            br#"{"error":"Method not allowed"}"#,
        )
        .await;
        return Ok(());
    }

    if parsed.has_origin {
        let stream = reader.into_inner();
        let _ = write_response(
            stream,
            403,
            "Forbidden",
            &[],
            br#"{"error":"Origin header is not allowed"}"#,
        )
        .await;
        return Ok(());
    }

    let host_ok = !parsed.duplicate_host
        && parsed
            .host
            .as_deref()
            .map(is_valid_loopback_host)
            .unwrap_or(false);
    if !host_ok {
        let stream = reader.into_inner();
        let _ = write_response(
            stream,
            403,
            "Forbidden",
            &[],
            br#"{"error":"Invalid Host header"}"#,
        )
        .await;
        return Ok(());
    }

    let auth_ok = !parsed.duplicate_authorization
        && parsed
            .authorization
            .as_deref()
            .and_then(|val| val.trim().split_once(' '))
            .map(|(scheme, tok)| {
                scheme.eq_ignore_ascii_case("bearer")
                    && constant_time_eq(tok.trim().as_bytes(), expected_token.as_bytes())
            })
            .unwrap_or(false);
    if !auth_ok {
        let stream = reader.into_inner();
        let _ = write_response(
            stream,
            401,
            "Unauthorized",
            &[("WWW-Authenticate", "Bearer")],
            br#"{"error":"Unauthorized"}"#,
        )
        .await;
        return Ok(());
    }

    if parsed.has_transfer_encoding {
        let stream = reader.into_inner();
        let _ = write_response(
            stream,
            501,
            "Not Implemented",
            &[],
            br#"{"error":"Transfer-Encoding is not supported"}"#,
        )
        .await;
        return Ok(());
    }

    if parsed.duplicate_content_length {
        let stream = reader.into_inner();
        let _ = write_response(
            stream,
            400,
            "Bad Request",
            &[],
            br#"{"error":"Duplicate Content-Length header"}"#,
        )
        .await;
        return Ok(());
    }

    let Some(cl_raw) = parsed.content_length else {
        let stream = reader.into_inner();
        let _ = write_response(
            stream,
            411,
            "Length Required",
            &[],
            br#"{"error":"Content-Length header is required"}"#,
        )
        .await;
        return Ok(());
    };

    let Ok(content_length) = cl_raw.parse::<usize>() else {
        let stream = reader.into_inner();
        let _ = write_response(
            stream,
            400,
            "Bad Request",
            &[],
            br#"{"error":"Invalid Content-Length header"}"#,
        )
        .await;
        return Ok(());
    };

    if content_length > MAX_BODY_BYTES {
        let stream = reader.into_inner();
        let _ = write_response(
            stream,
            413,
            "Payload Too Large",
            &[],
            br#"{"error":"Request body too large"}"#,
        )
        .await;
        return Ok(());
    }

    let mut body = vec![0u8; content_length];
    if content_length > 0 {
        match tokio::time::timeout(BODY_READ_TIMEOUT, reader.read_exact(&mut body)).await {
            Ok(Ok(_)) => {}
            Ok(Err(e)) => return Err(e.to_string()),
            Err(_) => {
                let stream = reader.into_inner();
                let _ = write_response(
                    stream,
                    408,
                    "Request Timeout",
                    &[],
                    br#"{"error":"Body read timed out"}"#,
                )
                .await;
                return Ok(());
            }
        }
    }

    let stream = reader.into_inner();
    let is_notification = is_jsonrpc_notification(&body);
    let response = handler(parsed.target, body).await;

    if is_notification || response.is_none() {
        write_response(stream, 202, "Accepted", &[], b"").await?;
    } else if let Some(resp_json) = response {
        write_response(stream, 200, "OK", &[], resp_json.as_bytes()).await?;
    }

    Ok(())
}
