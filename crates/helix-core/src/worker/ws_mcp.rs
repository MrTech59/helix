use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{oneshot, Mutex as TokioMutex};
use uuid::Uuid;

use crate::events::EventSink;

const WS_MCP_REQUEST_TIMEOUT_SECS: u64 = 60;

struct RegisteredWsMcpTask {
    event_sink: Arc<dyn EventSink>,
    expected_token: String,
}

struct PendingWsMcpRequest {
    remote_task_id: String,
    tx: oneshot::Sender<Result<String, String>>,
}

/// Local loopback HTTP server on a peer `helix-server` that proxies Teamwork MCP
/// JSON-RPC calls over the existing Coordinator↔Peer `/api/events` WebSocket.
///
/// ACP agents on the peer call `http://127.0.0.1:{port}/mcp/remote-task/{remote_task_id}`
/// using standard HTTP MCP (or `--mcp-stdio-proxy`). Each request is emitted as a
/// `worker:mcp_request` event over the WebSocket and resolved when the coordinator
/// sends back a matching `worker:mcp_response` frame.
pub struct WsMcpBridge {
    pub port: u16,
    tasks: Arc<TokioMutex<HashMap<String, RegisteredWsMcpTask>>>,
    pending: Arc<TokioMutex<HashMap<String, PendingWsMcpRequest>>>,
}

impl WsMcpBridge {
    pub async fn start() -> Result<Arc<Self>, String> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Failed to bind WS MCP bridge server: {}", e))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed to read WS MCP bridge addr: {}", e))?
            .port();

        let tasks: Arc<TokioMutex<HashMap<String, RegisteredWsMcpTask>>> =
            Arc::new(TokioMutex::new(HashMap::new()));
        let pending: Arc<TokioMutex<HashMap<String, PendingWsMcpRequest>>> =
            Arc::new(TokioMutex::new(HashMap::new()));

        let tasks_bg = Arc::clone(&tasks);
        let pending_bg = Arc::clone(&pending);

        tokio::spawn(async move {
            loop {
                let Ok((stream, _)) = listener.accept().await else {
                    break;
                };
                let tasks_ref = Arc::clone(&tasks_bg);
                let pending_ref = Arc::clone(&pending_bg);
                tokio::spawn(async move {
                    let _ = handle_connection(stream, tasks_ref, pending_ref).await;
                });
            }
        });

        Ok(Arc::new(Self {
            port,
            tasks,
            pending,
        }))
    }

    pub fn url_for_task(&self, remote_task_id: &str) -> String {
        format!(
            "http://127.0.0.1:{}/mcp/remote-task/{}",
            self.port, remote_task_id
        )
    }

    pub async fn register_task(
        &self,
        remote_task_id: String,
        event_sink: Arc<dyn EventSink>,
        expected_token: String,
    ) {
        self.tasks.lock().await.insert(
            remote_task_id,
            RegisteredWsMcpTask {
                event_sink,
                expected_token,
            },
        );
    }

    pub async fn unregister_task(&self, remote_task_id: &str) {
        self.tasks.lock().await.remove(remote_task_id);
        let mut pending = self.pending.lock().await;
        let to_cancel: Vec<String> = pending
            .iter()
            .filter(|(_, entry)| entry.remote_task_id == remote_task_id)
            .map(|(req_id, _)| req_id.clone())
            .collect();
        for req_id in to_cancel {
            if let Some(entry) = pending.remove(&req_id) {
                let _ = entry
                    .tx
                    .send(Err("Remote task ended before MCP response arrived".to_string()));
            }
        }
    }

    /// Resolve an in-flight proxied MCP request when a `worker:mcp_response` frame
    /// arrives from the coordinator on the `/api/events` WebSocket.
    pub async fn complete_response(
        &self,
        request_id: &str,
        remote_task_id: Option<&str>,
        result: Result<String, String>,
    ) -> bool {
        let mut pending = self.pending.lock().await;
        if let Some(expected_task) = remote_task_id.map(str::trim).filter(|s| !s.is_empty()) {
            if let Some(entry) = pending.get(request_id) {
                if entry.remote_task_id != expected_task {
                    return false;
                }
            }
        }
        if let Some(entry) = pending.remove(request_id) {
            let _ = entry.tx.send(result);
            true
        } else {
            false
        }
    }
}

fn parse_remote_task_id_from_path(path: &str) -> Option<String> {
    let clean = path.split('?').next().unwrap_or(path);
    let rest = clean.strip_prefix("/mcp/remote-task/")?;
    let task_id = rest.trim().trim_end_matches('/');
    if task_id.is_empty() || task_id.contains('/') {
        None
    } else {
        Some(task_id.to_string())
    }
}

fn extract_jsonrpc_id(body: &[u8]) -> Value {
    serde_json::from_slice::<Value>(body)
        .ok()
        .and_then(|v| v.get("id").cloned())
        .unwrap_or(Value::Null)
}

async fn write_http_response(
    stream: &mut TcpStream,
    status_line: &str,
    body: &str,
) -> Result<(), String> {
    let bytes = body.as_bytes();
    let header = format!(
        "HTTP/1.1 {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        status_line,
        bytes.len()
    );
    stream
        .write_all(header.as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    stream.write_all(bytes).await.map_err(|e| e.to_string())?;
    stream.flush().await.map_err(|e| e.to_string())?;
    Ok(())
}

async fn handle_connection(
    mut stream: TcpStream,
    tasks: Arc<TokioMutex<HashMap<String, RegisteredWsMcpTask>>>,
    pending: Arc<TokioMutex<HashMap<String, PendingWsMcpRequest>>>,
) -> Result<(), String> {
    let mut reader = BufReader::new(&mut stream);
    let mut request_line = String::new();
    reader
        .read_line(&mut request_line)
        .await
        .map_err(|e| e.to_string())?;
    let parts: Vec<&str> = request_line.split_whitespace().collect();
    if parts.len() < 2 {
        return Ok(());
    }
    let path = parts[1].to_string();

    let mut content_length: usize = 0;
    let mut auth_header: Option<String> = None;
    loop {
        let mut header_line = String::new();
        let n = reader
            .read_line(&mut header_line)
            .await
            .map_err(|e| e.to_string())?;
        if n == 0 || header_line.trim().is_empty() {
            break;
        }
        if let Some((name, val)) = header_line.split_once(':') {
            let key = name.trim();
            if key.eq_ignore_ascii_case("content-length") {
                content_length = val.trim().parse::<usize>().unwrap_or(0);
            } else if key.eq_ignore_ascii_case("authorization") {
                auth_header = Some(val.trim().to_string());
            }
        }
    }

    let mut body = vec![0u8; content_length];
    if content_length > 0 {
        reader
            .read_exact(&mut body)
            .await
            .map_err(|e| e.to_string())?;
    }

    let Some(remote_task_id) = parse_remote_task_id_from_path(&path) else {
        let err = json!({ "error": "Invalid WS MCP bridge path" }).to_string();
        return write_http_response(&mut stream, "404 Not Found", &err).await;
    };

    let task_entry = {
        let guard = tasks.lock().await;
        guard
            .get(&remote_task_id)
            .map(|t| (Arc::clone(&t.event_sink), t.expected_token.clone()))
    };

    let Some((event_sink, expected_token)) = task_entry else {
        let err = json!({ "error": "Unknown or expired remote task" }).to_string();
        return write_http_response(&mut stream, "404 Not Found", &err).await;
    };

    let expected_trimmed = expected_token.trim();
    if !expected_trimmed.is_empty() {
        let provided = auth_header
            .as_deref()
            .and_then(|s| {
                s.strip_prefix("Bearer ")
                    .or_else(|| s.strip_prefix("bearer "))
            })
            .map(str::trim)
            .unwrap_or("");
        if provided != expected_trimmed {
            let err = json!({ "error": "Unauthorized: invalid task token" }).to_string();
            return write_http_response(&mut stream, "401 Unauthorized", &err).await;
        }
    }

    let request_id = Uuid::new_v4().to_string();
    let (tx, rx) = oneshot::channel::<Result<String, String>>();
    pending.lock().await.insert(
        request_id.clone(),
        PendingWsMcpRequest {
            remote_task_id: remote_task_id.clone(),
            tx,
        },
    );

    let body_str = String::from_utf8_lossy(&body).to_string();
    event_sink.emit(
        "worker:mcp_request",
        json!({
            "remoteTaskId": remote_task_id,
            "requestId": request_id,
            "body": body_str,
        }),
    );

    let req_id = extract_jsonrpc_id(&body);
    let response_json = match tokio::time::timeout(
        Duration::from_secs(WS_MCP_REQUEST_TIMEOUT_SECS),
        rx,
    )
    .await
    {
        Ok(Ok(Ok(resp))) => resp,
        Ok(Ok(Err(err_msg))) => json!({
            "jsonrpc": "2.0",
            "id": req_id,
            "error": { "code": -32603, "message": err_msg }
        })
        .to_string(),
        Ok(Err(_)) => json!({
            "jsonrpc": "2.0",
            "id": req_id,
            "error": { "code": -32603, "message": "WS MCP bridge channel closed" }
        })
        .to_string(),
        Err(_) => {
            pending.lock().await.remove(&request_id);
            json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "error": { "code": -32603, "message": "Timed out waiting for coordinator MCP response over WebSocket" }
            })
            .to_string()
        }
    };

    write_http_response(&mut stream, "200 OK", &response_json).await
}
