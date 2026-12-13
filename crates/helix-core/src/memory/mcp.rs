use std::sync::Arc;

use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};

use crate::db::Db;

use super::{load_memory_config, resolve_provider, MemoryScope};

pub struct MemoryMcpServer {
    pub port: u16,
}

impl MemoryMcpServer {
    pub async fn start(db: Db) -> Result<Arc<Self>, String> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Failed to bind Memory MCP server: {}", e))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed to read Memory MCP addr: {}", e))?
            .port();

        tokio::spawn(async move {
            loop {
                let Ok((stream, _)) = listener.accept().await else {
                    break;
                };
                let db_clone = db.clone();
                tokio::spawn(async move {
                    let _ = handle_connection(stream, db_clone).await;
                });
            }
        });

        Ok(Arc::new(Self { port }))
    }

    pub fn url_for_scope(&self, project_id: Option<&str>) -> String {
        match project_id.map(str::trim).filter(|s| !s.is_empty()) {
            Some(pid) => format!("http://127.0.0.1:{}/mcp/project/{}", self.port, pid),
            None => format!("http://127.0.0.1:{}/mcp/global", self.port),
        }
    }
}

async fn handle_connection(mut stream: TcpStream, db: Db) -> Result<(), String> {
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

    let scope = if let Some(pid) = path.strip_prefix("/mcp/project/") {
        MemoryScope::project(pid.split('?').next().unwrap_or(pid), None)
    } else {
        MemoryScope::global()
    };

    let response_json = handle_jsonrpc(&db, &scope, &body).await;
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

async fn handle_jsonrpc(db: &Db, scope: &MemoryScope, body: &[u8]) -> String {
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
                "serverInfo": { "name": "helix-memory", "version": "0.1.0" }
            }
        })
        .to_string(),
        "notifications/initialized" => json!({ "jsonrpc": "2.0", "id": id, "result": {} }).to_string(),
        "tools/list" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "tools": [
                    {
                        "name": "memory_recall",
                        "description": "Search live-shared long-term memory across all open chats for facts, preferences, or past decisions. Always re-query when asked about personal details or past context.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "query": { "type": "string", "description": "Search query" },
                                "limit": { "type": "integer", "description": "Max items to return" }
                            },
                            "required": ["query"]
                        }
                    },
                    {
                        "name": "memory_retain",
                        "description": "Store an important fact, decision, or user preference in long-term memory.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "content": { "type": "string", "description": "Memory content to store" },
                                "tags": { "type": "array", "items": { "type": "string" } }
                            },
                            "required": ["content"]
                        }
                    },
                    {
                        "name": "memory_reflect",
                        "description": "Synthesize a reasoned answer from stored long-term memories.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "query": { "type": "string", "description": "Question to reflect on" }
                            },
                            "required": ["query"]
                        }
                    },
                    {
                        "name": "memory_list",
                        "description": "List recent long-term memories.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "query": { "type": "string" },
                                "limit": { "type": "integer" }
                            }
                        }
                    },
                    {
                        "name": "memory_forget",
                        "description": "Delete a specific memory item by id.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "id": { "type": "string" }
                            },
                            "required": ["id"]
                        }
                    }
                ]
            }
        })
        .to_string(),
        "tools/call" => {
            let tool_name = params.get("name").and_then(|n| n.as_str()).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or(Value::Null);
            let cfg = load_memory_config(db).await;
            let Some(provider) = resolve_provider(db.clone(), &cfg, None) else {
                return mcp_tool_text(id, "Memory provider is disabled.");
            };

            let text = match tool_name {
                "memory_recall" => {
                    let q = args.get("query").and_then(|v| v.as_str()).unwrap_or("");
                    let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(5) as usize;
                    match provider.recall(scope, q, limit).await {
                        Ok(items) => serde_json::to_string_pretty(&items).unwrap_or_default(),
                        Err(e) => format!("Error: {}", e),
                    }
                }
                "memory_retain" => {
                    let content = args
                        .get("content")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let tags = args
                        .get("tags")
                        .and_then(|t| t.as_array())
                        .map(|a| {
                            a.iter()
                                .filter_map(|x| x.as_str().map(String::from))
                                .collect()
                        })
                        .unwrap_or_default();
                    match provider
                        .retain(scope, content, tags, "mcp".to_string(), false)
                        .await
                    {
                        Ok(item) => {
                            super::bump_memory_version();
                            serde_json::to_string_pretty(&item).unwrap_or_default()
                        }
                        Err(e) => format!("Error: {}", e),
                    }
                }
                "memory_reflect" => {
                    let q = args.get("query").and_then(|v| v.as_str()).unwrap_or("");
                    match provider.reflect(scope, q).await {
                        Ok(res) => serde_json::to_string_pretty(&res).unwrap_or_default(),
                        Err(e) => format!("Error: {}", e),
                    }
                }
                "memory_list" => {
                    let q = args.get("query").and_then(|v| v.as_str());
                    let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(20) as usize;
                    match provider.list(scope, q, limit).await {
                        Ok(items) => serde_json::to_string_pretty(&items).unwrap_or_default(),
                        Err(e) => format!("Error: {}", e),
                    }
                }
                "memory_forget" => {
                    let mem_id = args.get("id").and_then(|v| v.as_str()).unwrap_or("");
                    match provider.forget(scope, mem_id).await {
                        Ok(_) => {
                            super::bump_memory_version();
                            format!("Forgot memory {}", mem_id)
                        }
                        Err(e) => format!("Error: {}", e),
                    }
                }
                _ => format!("Unknown tool: {}", tool_name),
            };
            mcp_tool_text(id, &text)
        }
        _ => json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": { "code": -32601, "message": format!("Method not found: {}", method) }
        })
        .to_string(),
    }
}

fn mcp_tool_text(id: Value, text: &str) -> String {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": {
            "content": [{ "type": "text", "text": text }]
        }
    })
    .to_string()
}
