use std::sync::Arc;

use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};

use crate::db::Db;
use crate::events::EventSink;

use super::{BrowserManager, BrowserManagerPool};

pub fn extract_session_id_from_request_target(target: &str) -> Option<String> {
    let (_, query) = target.split_once('?')?;
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k.trim() == "session_id" {
                let decoded = v.trim();
                if !decoded.is_empty() {
                    return Some(decoded.to_string());
                }
            }
        }
    }
    None
}

pub struct BrowserMcpServer {
    pub port: u16,
}

impl BrowserMcpServer {
    pub async fn start(db: Db, manager: Arc<BrowserManager>) -> Result<Arc<Self>, String> {
        Self::start_inner(db, Some(manager), None, None).await
    }

    pub async fn start_with_pool(
        db: Db,
        pool: Arc<BrowserManagerPool>,
        sink: Option<Arc<dyn EventSink>>,
    ) -> Result<Arc<Self>, String> {
        Self::start_inner(db, None, Some(pool), sink).await
    }

    async fn start_inner(
        db: Db,
        fixed_manager: Option<Arc<BrowserManager>>,
        pool: Option<Arc<BrowserManagerPool>>,
        sink: Option<Arc<dyn EventSink>>,
    ) -> Result<Arc<Self>, String> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Failed to bind Browser MCP server: {}", e))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed to read Browser MCP addr: {}", e))?
            .port();

        tokio::spawn(async move {
            loop {
                let Ok((stream, _)) = listener.accept().await else {
                    break;
                };
                let db_clone = db.clone();
                let mgr_clone = fixed_manager.clone();
                let pool_clone = pool.clone();
                let sink_clone = sink.clone();
                tokio::spawn(async move {
                    let _ =
                        handle_connection(stream, db_clone, mgr_clone, pool_clone, sink_clone)
                            .await;
                });
            }
        });

        Ok(Arc::new(Self { port }))
    }

    pub fn url(&self) -> String {
        format!("http://127.0.0.1:{}/mcp", self.port)
    }

    pub fn url_for_session(&self, session_id: &str) -> String {
        let trimmed = session_id.trim();
        if trimmed.is_empty() {
            self.url()
        } else {
            format!("http://127.0.0.1:{}/mcp?session_id={}", self.port, trimmed)
        }
    }
}

async fn handle_connection(
    mut stream: TcpStream,
    db: Db,
    fixed_manager: Option<Arc<BrowserManager>>,
    pool: Option<Arc<BrowserManagerPool>>,
    sink: Option<Arc<dyn EventSink>>,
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
    let session_id = extract_session_id_from_request_target(parts[1]);

    let mut content_length: usize = 0;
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
            if name.trim().eq_ignore_ascii_case("content-length") {
                content_length = val.trim().parse::<usize>().unwrap_or(0);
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

    let manager = if let Some(ref p) = pool {
        let mgr = p.for_session(session_id.as_deref()).await;
        if let Some(ref s) = sink {
            mgr.set_event_sink(Arc::clone(s)).await;
        }
        mgr
    } else if let Some(m) = fixed_manager {
        m
    } else {
        return Ok(());
    };

    let response_json = handle_jsonrpc(&db, &manager, &body).await;
    let resp_bytes = response_json.as_bytes();
    let http_resp = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        resp_bytes.len()
    );
    stream
        .write_all(http_resp.as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    stream
        .write_all(resp_bytes)
        .await
        .map_err(|e| e.to_string())?;
    stream.flush().await.map_err(|e| e.to_string())?;
    Ok(())
}

async fn handle_jsonrpc(db: &Db, manager: &BrowserManager, body: &[u8]) -> String {
    let Ok(req) = serde_json::from_slice::<Value>(body) else {
        return json!({
            "jsonrpc": "2.0",
            "id": Value::Null,
            "error": { "code": -32700, "message": "Parse error" }
        })
        .to_string();
    };

    let id = req.get("id").cloned().unwrap_or(Value::Null);
    let method = req.get("method").and_then(|m| m.as_str()).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or(Value::Null);

    match method {
        "initialize" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "helix-browser", "version": "0.1.0" }
            }
        })
        .to_string(),
        "notifications/initialized" => {
            json!({ "jsonrpc": "2.0", "id": id, "result": {} }).to_string()
        }
        "tools/list" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "tools": [
                    {
                        "name": "browser_open",
                        "description": "Navigate the integrated browser to a URL (http://, https://, or file:// local HTML/file path) and return the page title, URL, and interactive element refs (@e1, @e2, ...).",
                        "inputSchema": {
                            "type": "object",
                            "properties": { "url": { "type": "string" } },
                            "required": ["url"]
                        }
                    },
                    {
                        "name": "browser_snapshot",
                        "description": "Capture a snapshot of visible interactive elements (@e1, @e2, ...) and page text.",
                        "inputSchema": { "type": "object", "properties": {} }
                    },
                    {
                        "name": "browser_click",
                        "description": "Click an element by @ref (e.g. @e1) or CSS selector.",
                        "inputSchema": {
                            "type": "object",
                            "properties": { "target": { "type": "string" } },
                            "required": ["target"]
                        }
                    },
                    {
                        "name": "browser_type",
                        "description": "Type text into an input element by @ref or CSS selector, optionally submitting.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "target": { "type": "string" },
                                "text": { "type": "string" },
                                "submit": { "type": "boolean" }
                            },
                            "required": ["target", "text"]
                        }
                    },
                    {
                        "name": "browser_scroll",
                        "description": "Scroll the current page up, down, left, or right.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "direction": { "type": "string", "enum": ["up", "down", "left", "right"] },
                                "amount": { "type": "integer" }
                            },
                            "required": ["direction"]
                        }
                    },
                    {
                        "name": "browser_screenshot",
                        "description": "Capture a PNG screenshot of the current browser viewport.",
                        "inputSchema": { "type": "object", "properties": {} }
                    },
                    {
                        "name": "browser_back",
                        "description": "Navigate back in browser history.",
                        "inputSchema": { "type": "object", "properties": {} }
                    },
                    {
                        "name": "browser_forward",
                        "description": "Navigate forward in browser history.",
                        "inputSchema": { "type": "object", "properties": {} }
                    },
                    {
                        "name": "browser_wait",
                        "description": "Wait for a number of milliseconds (up to 10000).",
                        "inputSchema": {
                            "type": "object",
                            "properties": { "ms": { "type": "integer" } }
                        }
                    },
                    {
                        "name": "browser_eval",
                        "description": "Evaluate a JavaScript expression in the current page context.",
                        "inputSchema": {
                            "type": "object",
                            "properties": { "script": { "type": "string" } },
                            "required": ["script"]
                        }
                    },
                    {
                        "name": "browser_upload",
                        "description": "Upload one or more local files to a file input (<input type=\"file\">) by @ref or CSS selector.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "target": { "type": "string" },
                                "files": { "type": "array", "items": { "type": "string" } }
                            },
                            "required": ["target", "files"]
                        }
                    },
                    {
                        "name": "browser_manual_login",
                        "description": "Open a real, non-automated Chrome/Edge window using Helix's persistent browser profile so the user can manually sign in to Google/OAuth/2FA sites that block headless browsers. Ask the user to complete login and close that window before resuming browser_open.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "url": { "type": "string", "description": "Optional login URL to open" }
                            }
                        }
                    }
                ]
            }
        })
        .to_string(),
        "tools/call" => {
            let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            let result = call_tool(db, manager, name, &args).await;
            match result {
                Ok(text) => json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "content": [{ "type": "text", "text": text }]
                    }
                })
                .to_string(),
                Err(err) => json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "isError": true,
                        "content": [{ "type": "text", "text": err }]
                    }
                })
                .to_string(),
            }
        }
        _ => json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": { "code": -32601, "message": format!("Method not found: {}", method) }
        })
        .to_string(),
    }
}

async fn call_tool(
    db: &Db,
    manager: &BrowserManager,
    name: &str,
    args: &Value,
) -> Result<String, String> {
    match name {
        "browser_open" => {
            let url = args
                .get("url")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'url'".to_string())?;
            let snap = manager.open_url(db, url).await?;
            Ok(serde_json::to_string_pretty(&snap).unwrap_or_else(|_| snap.to_string()))
        }
        "browser_snapshot" => {
            let snap = manager.snapshot(db).await?;
            Ok(serde_json::to_string_pretty(&snap).unwrap_or_else(|_| snap.to_string()))
        }
        "browser_click" => {
            let target = args
                .get("target")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'target'".to_string())?;
            let res = manager.click(db, target).await?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_else(|_| res.to_string()))
        }
        "browser_type" => {
            let target = args
                .get("target")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'target'".to_string())?;
            let text = args
                .get("text")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'text'".to_string())?;
            let submit = args.get("submit").and_then(|v| v.as_bool()).unwrap_or(false);
            let res = manager.type_text(db, target, text, submit).await?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_else(|_| res.to_string()))
        }
        "browser_scroll" => {
            let direction = args
                .get("direction")
                .and_then(|v| v.as_str())
                .unwrap_or("down");
            let amount = args.get("amount").and_then(|v| v.as_i64()).unwrap_or(400);
            let res = manager.scroll(db, direction, amount).await?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_else(|_| res.to_string()))
        }
        "browser_screenshot" => {
            let b64 = manager.screenshot(db).await?;
            Ok(json!({ "format": "png", "base64Length": b64.len() }).to_string())
        }
        "browser_back" => {
            let st = manager.back(db).await?;
            Ok(json!({ "url": st.url, "title": st.title }).to_string())
        }
        "browser_forward" => {
            let st = manager.forward(db).await?;
            Ok(json!({ "url": st.url, "title": st.title }).to_string())
        }
        "browser_wait" => {
            let ms = args.get("ms").and_then(|v| v.as_u64()).unwrap_or(500);
            manager.wait(db, ms).await?;
            Ok(format!("Waited {}ms", ms))
        }
        "browser_eval" => {
            let script = args
                .get("script")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'script'".to_string())?;
            let val = manager.eval(db, script).await?;
            Ok(serde_json::to_string_pretty(&val).unwrap_or_else(|_| val.to_string()))
        }
        "browser_upload" => {
            let target = args
                .get("target")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'target'".to_string())?;
            let files: Vec<String> = args
                .get("files")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(String::from))
                        .collect()
                })
                .unwrap_or_default();
            let res = manager.upload_files(db, target, files).await?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_else(|_| res.to_string()))
        }
        "browser_manual_login" => {
            let url = args.get("url").and_then(|v| v.as_str());
            manager.open_manual_login(db, url).await
        }
        _ => Err(format!("Unknown browser tool: {}", name)),
    }
}
