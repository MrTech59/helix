use std::collections::HashMap;
use std::sync::{Arc, Mutex as StdMutex};

use serde_json::{json, Value};
use sqlx::query_as;

use crate::db::Db;
use crate::internal_mcp_http::InternalMcpHttpServer;
use crate::secrets::SecretStore;

use super::{bump_memory_version_for, resolve_memory_target, MemoryScope};

pub type SessionMemoryVersionMap = Arc<StdMutex<HashMap<String, HashMap<String, u64>>>>;

pub struct MemoryMcpServer {
    pub port: u16,
    http: InternalMcpHttpServer,
}

#[derive(Debug, Clone)]
struct ParsedMcpRoute {
    session_id: Option<String>,
    project_id_override: Option<String>,
    read_only: bool,
}

fn parse_mcp_route(target: &str) -> ParsedMcpRoute {
    let (path, query_str) = match target.split_once('?') {
        Some((p, q)) => (p, Some(q)),
        None => (target, None),
    };

    let mut session_id: Option<String> = None;
    let mut read_only = false;

    if let Some(q) = query_str {
        for (k, v) in url::form_urlencoded::parse(q.as_bytes()) {
            let key = k.as_ref();
            let val = v.as_ref().trim();
            if key == "session_id" && !val.is_empty() {
                session_id = Some(val.to_string());
            } else if key == "ro" {
                read_only = matches!(
                    val.to_ascii_lowercase().as_str(),
                    "1" | "true" | "yes" | "on"
                );
            }
        }
    }

    let project_id_override = path
        .strip_prefix("/mcp/project/")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);

    ParsedMcpRoute {
        session_id,
        project_id_override,
        read_only,
    }
}

impl MemoryMcpServer {
    pub async fn start(db: Db) -> Result<Arc<Self>, String> {
        Self::start_with_state(db, Arc::new(SecretStore::default()), None).await
    }

    pub async fn start_with_secrets(
        db: Db,
        secret_store: Arc<SecretStore>,
    ) -> Result<Arc<Self>, String> {
        Self::start_with_state(db, secret_store, None).await
    }

    pub async fn start_with_state(
        db: Db,
        secret_store: Arc<SecretStore>,
        session_memory_versions: Option<SessionMemoryVersionMap>,
    ) -> Result<Arc<Self>, String> {
        Self::start_with_state_and_sink(db, secret_store, session_memory_versions, None).await
    }

    pub async fn start_with_state_and_sink(
        db: Db,
        secret_store: Arc<SecretStore>,
        session_memory_versions: Option<SessionMemoryVersionMap>,
        event_sink: Option<Arc<dyn crate::events::EventSink>>,
    ) -> Result<Arc<Self>, String> {
        let http = InternalMcpHttpServer::start("Memory", move |target, body| {
            let db_clone = db.clone();
            let secrets_clone = secret_store.clone();
            let versions_clone = session_memory_versions.clone();
            let sink_clone = event_sink.clone();
            async move {
                let route = parse_mcp_route(&target);
                Some(
                    handle_jsonrpc(
                        &db_clone,
                        &secrets_clone,
                        versions_clone.as_ref(),
                        sink_clone.as_ref(),
                        &route,
                        &body,
                    )
                    .await,
                )
            }
        })
        .await?;
        let port = http.port();

        Ok(Arc::new(Self { port, http }))
    }

    pub fn bearer_token(&self) -> &str {
        self.http.bearer_token()
    }

    pub fn url_for_session(&self, session_id: &str, read_only: bool) -> String {
        let encoded_sid: String =
            url::form_urlencoded::byte_serialize(session_id.trim().as_bytes()).collect();
        if read_only {
            format!(
                "http://127.0.0.1:{}/mcp?session_id={}&ro=1",
                self.port, encoded_sid
            )
        } else {
            format!("http://127.0.0.1:{}/mcp?session_id={}", self.port, encoded_sid)
        }
    }

    pub fn url_for_scope(&self, project_id: Option<&str>) -> String {
        match project_id.map(str::trim).filter(|s| !s.is_empty()) {
            Some(pid) => format!("http://127.0.0.1:{}/mcp/project/{}", self.port, pid),
            None => format!("http://127.0.0.1:{}/mcp/global", self.port),
        }
    }
}

async fn resolve_route_scope(db: &Db, route: &ParsedMcpRoute) -> Result<MemoryScope, String> {
    if let Some(ref sid) = route.session_id {
        let row: Option<(Option<String>,)> =
            query_as("SELECT project_id FROM sessions WHERE id = ?")
                .bind(sid)
                .fetch_optional(db)
                .await
                .map_err(|e| format!("Failed to resolve session '{}': {}", sid, e))?;
        let Some((project_id_opt,)) = row else {
            return Err(format!("Session '{}' not found.", sid));
        };
        if let Some(pid) = project_id_opt
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return Ok(MemoryScope::project(pid, None));
        }
        return Ok(MemoryScope::global());
    }

    if let Some(ref pid) = route.project_id_override {
        return Ok(MemoryScope::project(pid.clone(), None));
    }

    Ok(MemoryScope::global())
}

fn validate_required_string(args: &Value, field: &str) -> Result<String, String> {
    let val = args
        .get(field)
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("Invalid argument '{}': must be a non-empty string.", field))?;
    Ok(val.to_string())
}

fn validate_optional_string(args: &Value, field: &str) -> Result<Option<String>, String> {
    match args.get(field) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                Ok(None)
            } else {
                Ok(Some(trimmed.to_string()))
            }
        }
        Some(_) => Err(format!("Invalid argument '{}': expected a string.", field)),
    }
}

fn validate_limit(args: &Value, default: usize, max: usize) -> Result<usize, String> {
    match args.get("limit") {
        None | Some(Value::Null) => Ok(default),
        Some(Value::Number(n)) => {
            let Some(v) = n.as_u64() else {
                return Err(format!(
                    "Invalid argument 'limit': must be an integer between 1 and {}.",
                    max
                ));
            };
            if v == 0 || v as usize > max {
                return Err(format!(
                    "Invalid argument 'limit': must be between 1 and {}.",
                    max
                ));
            }
            Ok(v as usize)
        }
        Some(_) => Err(format!(
            "Invalid argument 'limit': must be an integer between 1 and {}.",
            max
        )),
    }
}

fn validate_optional_tags(args: &Value) -> Result<Vec<String>, String> {
    match args.get("tags") {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(arr)) => {
            let mut tags = Vec::with_capacity(arr.len());
            for item in arr {
                let Some(s) = item.as_str() else {
                    return Err("Invalid argument 'tags': every tag must be a string.".to_string());
                };
                let trimmed = s.trim();
                if !trimmed.is_empty() {
                    tags.push(trimmed.to_string());
                }
            }
            Ok(tags)
        }
        Some(_) => Err("Invalid argument 'tags': expected an array of strings.".to_string()),
    }
}

fn record_session_version(
    versions: Option<&SessionMemoryVersionMap>,
    session_id: Option<&str>,
    target_key: &str,
    version: u64,
) {
    let (Some(map_arc), Some(sid)) = (versions, session_id) else {
        return;
    };
    if let Ok(mut guard) = map_arc.lock() {
        guard
            .entry(sid.to_string())
            .or_default()
            .insert(target_key.to_string(), version);
    }
}

async fn handle_jsonrpc(
    db: &Db,
    secret_store: &SecretStore,
    session_memory_versions: Option<&SessionMemoryVersionMap>,
    event_sink: Option<&Arc<dyn crate::events::EventSink>>,
    route: &ParsedMcpRoute,
    body: &[u8],
) -> String {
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
        "initialize" => {
            let instructions = if route.read_only {
                "Helix long-term memory MCP server (read-only mode). Use memory_recall, memory_reflect, and memory_list to retrieve shared project and global memories. Write operations are disabled in this session."
            } else {
                "Helix long-term memory MCP server. Use memory_recall or memory_reflect to search shared project and global memories, memory_list to browse stored items, memory_retain to save durable facts/preferences/decisions, and memory_forget to remove outdated items."
            };
            json!({
                "jsonrpc": "2.0",
                "id": id,
                "result": {
                    "protocolVersion": "2024-11-05",
                    "capabilities": { "tools": {} },
                    "serverInfo": { "name": "helix-memory", "version": env!("CARGO_PKG_VERSION") },
                    "instructions": instructions
                }
            })
            .to_string()
        }
        "notifications/initialized" => {
            json!({ "jsonrpc": "2.0", "id": id, "result": {} }).to_string()
        }
        "tools/list" => {
            let mut tools = vec![
                json!({
                    "name": "memory_recall",
                    "description": "Search live-shared long-term memory across all open chats for facts, preferences, or past decisions. Always re-query when asked about personal details or past context.",
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "query": { "type": "string", "description": "Search query" },
                            "limit": { "type": "integer", "minimum": 1, "maximum": 50, "description": "Max items to return" }
                        },
                        "required": ["query"]
                    }
                }),
                json!({
                    "name": "memory_reflect",
                    "description": "Synthesize a reasoned answer from stored long-term memories.",
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "query": { "type": "string", "description": "Question to reflect on" }
                        },
                        "required": ["query"]
                    }
                }),
                json!({
                    "name": "memory_list",
                    "description": "List recent long-term memories.",
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "query": { "type": "string" },
                            "limit": { "type": "integer", "minimum": 1, "maximum": 100 }
                        }
                    }
                }),
            ];
            if !route.read_only {
                tools.insert(
                    1,
                    json!({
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
                    }),
                );
                tools.push(json!({
                    "name": "memory_forget",
                    "description": "Delete a specific memory item by id.",
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "id": { "type": "string" }
                        },
                        "required": ["id"]
                    }
                }));
            }
            json!({
                "jsonrpc": "2.0",
                "id": id,
                "result": { "tools": tools }
            })
            .to_string()
        }
        "tools/call" => {
            let tool_name = params.get("name").and_then(|n| n.as_str()).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or(Value::Null);
            if !args.is_null() && !args.is_object() {
                return mcp_tool_error(id, "Invalid arguments: expected a JSON object.");
            }

            if route.read_only && matches!(tool_name, "memory_retain" | "memory_forget") {
                return mcp_tool_error(
                    id,
                    "Memory MCP is in read-only mode for this session; write tools are disabled.",
                );
            }

            let scope = match resolve_route_scope(db, route).await {
                Ok(s) => s,
                Err(e) => return mcp_tool_error(id, &format!("Error: {}", e)),
            };

            let target = match resolve_memory_target(db, secret_store, &scope).await {
                Ok(t) => t,
                Err(e) => return mcp_tool_error(id, &format!("Error: {}", e)),
            };

            if !target.config.retrieval_mode.has_mcp() {
                return mcp_tool_error(
                    id,
                    "Memory MCP tools are disabled by the current retrieval mode.",
                );
            }

            let Some(provider) = target.provider else {
                return mcp_tool_error(id, "Memory provider is disabled.");
            };
            let eff_scope = &target.effective_scope;
            let target_key = &target.target_key;

            match tool_name {
                "memory_recall" => {
                    let q = match validate_required_string(&args, "query") {
                        Ok(v) => v,
                        Err(e) => return mcp_tool_error(id, &e),
                    };
                    let limit = match validate_limit(&args, target.config.max_recall_items.clamp(1, 50), 50) {
                        Ok(v) => v,
                        Err(e) => return mcp_tool_error(id, &e),
                    };
                    match provider.recall(eff_scope, &q, limit).await {
                        Ok(items) => {
                            let text = serde_json::to_string_pretty(&items).unwrap_or_default();
                            mcp_tool_text(id, &text)
                        }
                        Err(e) => mcp_tool_error(id, &format!("Error: {}", e)),
                    }
                }
                "memory_retain" => {
                    let content = match validate_required_string(&args, "content") {
                        Ok(v) => v,
                        Err(e) => return mcp_tool_error(id, &e),
                    };
                    let tags = match validate_optional_tags(&args) {
                        Ok(v) => v,
                        Err(e) => return mcp_tool_error(id, &e),
                    };
                    match provider
                        .retain(eff_scope, content, tags, "mcp".to_string(), false)
                        .await
                    {
                        Ok(item) => {
                            let new_ver = bump_memory_version_for(target_key);
                            record_session_version(
                                session_memory_versions,
                                route.session_id.as_deref(),
                                target_key,
                                new_ver,
                            );
                            if let Some(sid) = route.session_id.as_deref() {
                                if crate::captain::is_captain_session(db, sid).await {
                                    crate::captain::emit_captain_memory_saved(
                                        event_sink,
                                        crate::captain::CaptainMemorySavedEvent {
                                            session_id: sid.to_string(),
                                            memory_id: item.id.clone(),
                                            content: item.content.clone(),
                                            scope: eff_scope.clone(),
                                            source: "mcp".to_string(),
                                            created_at: item.created_at.clone(),
                                        },
                                    );
                                }
                            }
                            let text = serde_json::to_string_pretty(&item).unwrap_or_default();
                            mcp_tool_text(id, &text)
                        }
                        Err(e) => mcp_tool_error(id, &format!("Error: {}", e)),
                    }
                }
                "memory_reflect" => {
                    let q = match validate_required_string(&args, "query") {
                        Ok(v) => v,
                        Err(e) => return mcp_tool_error(id, &e),
                    };
                    match provider.reflect(eff_scope, &q).await {
                        Ok(res) => {
                            let text = serde_json::to_string_pretty(&res).unwrap_or_default();
                            mcp_tool_text(id, &text)
                        }
                        Err(e) => mcp_tool_error(id, &format!("Error: {}", e)),
                    }
                }
                "memory_list" => {
                    let q = match validate_optional_string(&args, "query") {
                        Ok(v) => v,
                        Err(e) => return mcp_tool_error(id, &e),
                    };
                    let limit = match validate_limit(&args, 20, 100) {
                        Ok(v) => v,
                        Err(e) => return mcp_tool_error(id, &e),
                    };
                    match provider.list(eff_scope, q.as_deref(), limit).await {
                        Ok(items) => {
                            let text = serde_json::to_string_pretty(&items).unwrap_or_default();
                            mcp_tool_text(id, &text)
                        }
                        Err(e) => mcp_tool_error(id, &format!("Error: {}", e)),
                    }
                }
                "memory_forget" => {
                    let mem_id = match validate_required_string(&args, "id") {
                        Ok(v) => v,
                        Err(e) => return mcp_tool_error(id, &e),
                    };
                    match provider.forget(eff_scope, &mem_id).await {
                        Ok(_) => {
                            let new_ver = bump_memory_version_for(target_key);
                            record_session_version(
                                session_memory_versions,
                                route.session_id.as_deref(),
                                target_key,
                                new_ver,
                            );
                            mcp_tool_text(id, &format!("Forgot memory {}", mem_id))
                        }
                        Err(e) => mcp_tool_error(id, &format!("Error: {}", e)),
                    }
                }
                _ => mcp_tool_error(id, &format!("Unknown tool: {}", tool_name)),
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

fn mcp_tool_error(id: Value, text: &str) -> String {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": {
            "content": [{ "type": "text", "text": text }],
            "isError": true
        }
    })
    .to_string()
}
