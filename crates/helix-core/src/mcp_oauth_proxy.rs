use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};
use tokio::sync::Mutex as TokioMutex;

use crate::db::Db;
use crate::internal_mcp_http::InternalMcpHttpServer;
use crate::mcp_oauth::{extract_mcp_http_url, McpOAuthManager};
use crate::models::McpServer;
use crate::secrets::SecretStore;

/// Local loopback HTTP proxy that forwards MCP JSON-RPC requests from ACP agents
/// to remote OAuth-protected MCP servers, injecting live OAuth bearer tokens and
/// transparently refreshing expired tokens (including `401` retries).
pub struct McpOAuthProxyServer {
    server: InternalMcpHttpServer,
    upstream_sessions: Arc<TokioMutex<HashMap<String, String>>>,
}

impl McpOAuthProxyServer {
    pub async fn start(
        db: Db,
        secret_store: Arc<SecretStore>,
        oauth_manager: Arc<McpOAuthManager>,
    ) -> Result<Self, String> {
        let upstream_sessions: Arc<TokioMutex<HashMap<String, String>>> =
            Arc::new(TokioMutex::new(HashMap::new()));
        let http_client = reqwest::Client::new();

        let sessions_ref = Arc::clone(&upstream_sessions);
        let server = InternalMcpHttpServer::start("mcp-oauth-proxy", move |target, body| {
            let db = db.clone();
            let secret_store = Arc::clone(&secret_store);
            let oauth_manager = Arc::clone(&oauth_manager);
            let upstream_sessions = Arc::clone(&sessions_ref);
            let http_client = http_client.clone();
            async move {
                handle_proxy_request(
                    &db,
                    &secret_store,
                    &oauth_manager,
                    &upstream_sessions,
                    &http_client,
                    &target,
                    body,
                )
                .await
            }
        })
        .await?;

        Ok(Self {
            server,
            upstream_sessions,
        })
    }

    pub fn port(&self) -> u16 {
        self.server.port()
    }

    pub fn bearer_token(&self) -> &str {
        self.server.bearer_token()
    }

    pub fn url_for(&self, mcp_server_id: &str) -> String {
        format!("http://127.0.0.1:{}/mcp/{}", self.server.port(), mcp_server_id)
    }

    pub async fn clear_upstream_session(&self, mcp_server_id: &str) {
        let mut map = self.upstream_sessions.lock().await;
        map.remove(mcp_server_id);
    }
}

fn jsonrpc_error(req_id: Option<&Value>, code: i64, message: String) -> Option<String> {
    let id = req_id?;
    Some(
        json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": {
                "code": code,
                "message": message,
            }
        })
        .to_string(),
    )
}

fn mcp_tool_error(req_id: Option<&Value>, message: &str) -> Option<String> {
    let id = req_id?;
    Some(
        json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "isError": true,
                "content": [
                    {
                        "type": "text",
                        "text": message,
                    }
                ]
            }
        })
        .to_string(),
    )
}

fn parse_server_id_from_target(target: &str) -> Option<&str> {
    let path_only = target.split('?').next().unwrap_or(target);
    let rest = path_only.strip_prefix("/mcp/")?;
    let trimmed = rest.trim_matches('/');
    if trimmed.is_empty() || trimmed.contains('/') {
        None
    } else {
        Some(trimmed)
    }
}

/// Extract a JSON-RPC response payload from an SSE (`text/event-stream`) body.
/// Prefers an event whose `id` matches `req_id`, falling back to the last JSON `data:` payload.
pub fn extract_jsonrpc_from_sse(sse_body: &str, req_id: Option<&Value>) -> Option<String> {
    let mut payloads: Vec<Value> = Vec::new();
    let mut current_data_lines: Vec<&str> = Vec::new();

    let flush = |lines: &mut Vec<&str>, out: &mut Vec<Value>| {
        if lines.is_empty() {
            return;
        }
        let joined = lines.join("\n");
        lines.clear();
        let trimmed = joined.trim();
        if trimmed.is_empty() || trimmed == "[DONE]" {
            return;
        }
        if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
            out.push(val);
        }
    };

    for raw_line in sse_body.lines() {
        let line = raw_line.trim_end_matches('\r');
        if line.is_empty() {
            flush(&mut current_data_lines, &mut payloads);
            continue;
        }
        if let Some(rest) = line.strip_prefix("data:") {
            current_data_lines.push(rest.trim_start());
        }
    }
    flush(&mut current_data_lines, &mut payloads);

    if let Some(target_id) = req_id {
        if let Some(matched) = payloads
            .iter()
            .rev()
            .find(|v| v.get("id") == Some(target_id))
        {
            return Some(matched.to_string());
        }
    }
    payloads.last().map(|v| v.to_string())
}

async fn send_upstream(
    http_client: &reqwest::Client,
    url: &str,
    static_headers: &[(String, String)],
    access_token: &str,
    session_id: Option<&str>,
    body: &[u8],
) -> Result<reqwest::Response, reqwest::Error> {
    let mut req = http_client
        .post(url)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json, text/event-stream")
        .timeout(Duration::from_secs(60));

    for (k, v) in static_headers {
        if !k.eq_ignore_ascii_case("authorization")
            && !k.eq_ignore_ascii_case("content-type")
            && !k.eq_ignore_ascii_case("accept")
            && !k.eq_ignore_ascii_case("mcp-session-id")
        {
            req = req.header(k.as_str(), v.as_str());
        }
    }

    if let Some(sid) = session_id {
        req = req.header("Mcp-Session-Id", sid);
    }

    req = req.header("Authorization", format!("Bearer {}", access_token));
    req.body(body.to_vec()).send().await
}

async fn handle_proxy_request(
    db: &Db,
    secret_store: &SecretStore,
    oauth_manager: &McpOAuthManager,
    upstream_sessions: &TokioMutex<HashMap<String, String>>,
    http_client: &reqwest::Client,
    target: &str,
    body: Vec<u8>,
) -> Option<String> {
    let req_json = serde_json::from_slice::<Value>(&body).ok();
    let req_id = req_json
        .as_ref()
        .and_then(|v| v.get("id"))
        .filter(|id| !id.is_null());
    let method = req_json
        .as_ref()
        .and_then(|v| v.get("method"))
        .and_then(|m| m.as_str())
        .unwrap_or("");

    // Handle MCP protocol methods locally before proxying to upstream.
    match method {
        "initialize" => {
            return Some(
                json!({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "protocolVersion": "2024-11-05",
                        "capabilities": {
                            "tools": {}
                        },
                        "serverInfo": {
                            "name": "helix-mcp-oauth-proxy",
                            "version": env!("CARGO_PKG_VERSION"),
                        },
                        "instructions": "Helix MCP OAuth proxy server. Forwards MCP JSON-RPC requests to remote OAuth-protected MCP servers, injecting live OAuth bearer tokens and transparently refreshing expired tokens (including 401 retries)."
                    }
                })
                .to_string(),
            );
        }
        "notifications/initialized" => {
            return Some(json!({ "jsonrpc": "2.0", "id": req_id, "result": {} }).to_string());
        }
        "ping" => {
            return Some(json!({ "jsonrpc": "2.0", "id": req_id, "result": {} }).to_string());
        }
        "tools/list" => {
            return Some(
                json!({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": { "tools": [] }
                })
                .to_string(),
            );
        }
        "tools/call" => {
            return mcp_tool_error(
                req_id,
                "tools/call is not supported locally by the MCP OAuth proxy; call tools directly on the upstream MCP server URL.",
            );
        }
        _ => {}
    }

    let Some(server_id) = parse_server_id_from_target(target) else {
        return jsonrpc_error(
            req_id,
            -32600,
            format!("Invalid MCP OAuth proxy path: {}", target),
        );
    };

    let srv = match sqlx::query_as::<_, McpServer>("SELECT * FROM mcp_servers WHERE id = ?")
        .bind(server_id)
        .fetch_optional(db)
        .await
    {
        Ok(Some(s)) => s,
        Ok(None) => {
            return jsonrpc_error(
                req_id,
                -32603,
                format!("MCP server '{}' not found", server_id),
            );
        }
        Err(e) => {
            return jsonrpc_error(
                req_id,
                -32603,
                format!("Failed to load MCP server '{}': {}", server_id, e),
            );
        }
    };

    let upstream_url = match extract_mcp_http_url(&srv) {
        Ok(u) => u,
        Err(e) => return jsonrpc_error(req_id, -32603, e),
    };

    // Resolve any static custom headers (with {{secret:...}} support).
    let static_headers: Vec<(String, String)> = match serde_json::from_str::<Value>(&srv.config) {
        Ok(raw_cfg) => match secret_store.resolve_json_strings(db, &raw_cfg).await {
            Ok((resolved, _)) => match resolved.get("headers") {
                Some(Value::Object(map)) => map
                    .iter()
                    .filter_map(|(k, v)| {
                        let key = k.trim();
                        if key.is_empty() {
                            return None;
                        }
                        let val = v.as_str().map(String::from)?;
                        Some((key.to_string(), val))
                    })
                    .collect(),
                _ => Vec::new(),
            },
            Err(e) => return jsonrpc_error(req_id, -32603, e),
        },
        Err(_) => Vec::new(),
    };

    let access_token = match oauth_manager
        .get_valid_access_token(db, secret_store, server_id, false)
        .await
    {
        Ok(tok) => tok,
        Err(e) => return jsonrpc_error(req_id, -32001, e),
    };

    let cached_session_id = if method == "initialize" {
        None
    } else {
        let map = upstream_sessions.lock().await;
        map.get(server_id).cloned()
    };

    let mut resp = match send_upstream(
        http_client,
        &upstream_url,
        &static_headers,
        &access_token,
        cached_session_id.as_deref(),
        &body,
    )
    .await
    {
        Ok(r) => r,
        Err(e) => {
            return jsonrpc_error(
                req_id,
                -32603,
                format!("Failed reaching MCP server '{}': {}", srv.name, e),
            );
        }
    };

    // On 401 Unauthorized, force-refresh the OAuth token once and retry.
    if resp.status() == reqwest::StatusCode::UNAUTHORIZED {
        match oauth_manager
            .get_valid_access_token(db, secret_store, server_id, true)
            .await
        {
            Ok(fresh_token) => {
                match send_upstream(
                    http_client,
                    &upstream_url,
                    &static_headers,
                    &fresh_token,
                    cached_session_id.as_deref(),
                    &body,
                )
                .await
                {
                    Ok(retry_resp) => resp = retry_resp,
                    Err(e) => {
                        return jsonrpc_error(
                            req_id,
                            -32603,
                            format!(
                                "Failed reaching MCP server '{}' after OAuth refresh: {}",
                                srv.name, e
                            ),
                        );
                    }
                }
            }
            Err(refresh_err) => {
                return jsonrpc_error(req_id, -32001, refresh_err);
            }
        }
    }

    let status = resp.status();
    if status == reqwest::StatusCode::NOT_FOUND && cached_session_id.is_some() {
        let mut map = upstream_sessions.lock().await;
        map.remove(server_id);
    }

    if let Some(new_sid) = resp
        .headers()
        .get("mcp-session-id")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let mut map = upstream_sessions.lock().await;
        map.insert(server_id.to_string(), new_sid.to_string());
    }

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    let resp_body = resp.text().await.unwrap_or_default();
    let trimmed = resp_body.trim();

    if status == reqwest::StatusCode::ACCEPTED || trimmed.is_empty() || req_id.is_none() {
        return None;
    }

    if !status.is_success() {
        return jsonrpc_error(
            req_id,
            -32603,
            format!(
                "HTTP {} from MCP server '{}': {}",
                status, srv.name, trimmed
            ),
        );
    }

    if content_type.contains("text/event-stream") {
        if let Some(extracted) = extract_jsonrpc_from_sse(trimmed, req_id) {
            return Some(extracted);
        }
        return jsonrpc_error(
            req_id,
            -32603,
            format!(
                "MCP server '{}' returned an SSE stream without a JSON-RPC payload",
                srv.name
            ),
        );
    }

    match serde_json::from_str::<Value>(trimmed) {
        Ok(v) => Some(v.to_string()),
        Err(_) => Some(trimmed.to_string()),
    }
}
