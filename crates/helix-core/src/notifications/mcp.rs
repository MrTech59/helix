use std::sync::{Arc, Weak};

use serde_json::{json, Map, Value};
use tokio::sync::Mutex as TokioMutex;

use crate::db::Db;
use crate::events::EventSink;
use crate::internal_mcp_http::InternalMcpHttpServer;
use crate::service::AcpSessionManager;

use super::{
    create_notification, normalize_notification_urgency, CreateNotificationInput,
    NOTIFICATION_KIND_NOTIFY_USER,
};

pub struct NotificationsMcpServer {
    pub port: u16,
    http: InternalMcpHttpServer,
    event_sink: Arc<TokioMutex<Option<Arc<dyn EventSink>>>>,
}

impl NotificationsMcpServer {
    pub async fn start(
        db: Db,
        acp_manager: Weak<AcpSessionManager>,
        sink: Option<Arc<dyn EventSink>>,
    ) -> Result<Arc<Self>, String> {
        let event_sink = Arc::new(TokioMutex::new(sink));
        let sink_slot = Arc::clone(&event_sink);

        let http = InternalMcpHttpServer::start("Notifications", move |target, body| {
            let db_clone = db.clone();
            let acp_weak = acp_manager.clone();
            let sink_ref = Arc::clone(&sink_slot);
            async move {
                let default_project_id = extract_query_param(&target, "project_id");
                let default_session_id = extract_query_param(&target, "session_id");
                let req: Value = match serde_json::from_slice(&body) {
                    Ok(v) => v,
                    Err(e) => {
                        return Some(
                            json!({
                                "jsonrpc": "2.0",
                                "id": null,
                                "error": { "code": -32700, "message": format!("Parse error: {}", e) }
                            })
                            .to_string(),
                        );
                    }
                };
                let current_sink = sink_ref.lock().await.clone();
                dispatch_jsonrpc(
                    &db_clone,
                    &acp_weak,
                    current_sink.as_ref(),
                    req,
                    default_project_id.as_deref(),
                    default_session_id.as_deref(),
                )
                .await
                .map(|v| v.to_string())
            }
        })
        .await?;
        let port = http.port();

        Ok(Arc::new(Self {
            port,
            http,
            event_sink,
        }))
    }

    pub async fn set_event_sink(&self, sink: Option<Arc<dyn EventSink>>) {
        let mut guard = self.event_sink.lock().await;
        *guard = sink;
    }

    pub fn bearer_token(&self) -> &str {
        self.http.bearer_token()
    }

    pub fn url(&self) -> String {
        format!("http://127.0.0.1:{}/mcp", self.port)
    }

    pub fn url_for_context(&self, project_id: Option<&str>, session_id: Option<&str>) -> String {
        let mut params = Vec::new();
        if let Some(pid) = project_id.map(str::trim).filter(|s| !s.is_empty()) {
            params.push(format!("project_id={}", pid));
        }
        if let Some(sid) = session_id.map(str::trim).filter(|s| !s.is_empty()) {
            params.push(format!("session_id={}", sid));
        }
        if params.is_empty() {
            self.url()
        } else {
            format!("http://127.0.0.1:{}/mcp?{}", self.port, params.join("&"))
        }
    }
}

fn extract_query_param(target: &str, key: &str) -> Option<String> {
    let (_, query) = target.split_once('?')?;
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k.trim() == key {
                let decoded = v.trim();
                if !decoded.is_empty() {
                    return Some(decoded.to_string());
                }
            }
        }
    }
    None
}

async fn dispatch_jsonrpc(
    db: &Db,
    acp_weak: &Weak<AcpSessionManager>,
    sink: Option<&Arc<dyn EventSink>>,
    req: Value,
    default_project_id: Option<&str>,
    default_session_id: Option<&str>,
) -> Option<Value> {
    let id = req.get("id").cloned();
    let method = req
        .get("method")
        .and_then(Value::as_str)
        .unwrap_or_default();

    if method.starts_with("notifications/") || id.as_ref().map(Value::is_null).unwrap_or(true) {
        return None;
    }

    let req_id = id.unwrap_or(Value::Null);
    let params = req.get("params").cloned().unwrap_or_else(|| json!({}));

    match method {
        "initialize" => Some(json!({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": { "tools": {} },
                "serverInfo": {
                    "name": "helix-notifications",
                    "version": env!("CARGO_PKG_VERSION"),
                }
            }
        })),
        "ping" => Some(json!({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {}
        })),
        "tools/list" => Some(json!({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "tools": tool_definitions()
            }
        })),
        "tools/call" => {
            let tool_name = params
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let args = params
                .get("arguments")
                .and_then(Value::as_object)
                .cloned()
                .unwrap_or_default();

            match tool_name {
                "notify_user" => {
                    match handle_notify_user(
                        db,
                        acp_weak,
                        sink,
                        &args,
                        default_project_id,
                        default_session_id,
                    )
                    .await
                    {
                        Ok(result_val) => Some(json!({
                            "jsonrpc": "2.0",
                            "id": req_id,
                            "result": {
                                "content": [{
                                    "type": "text",
                                    "text": serde_json::to_string_pretty(&result_val).unwrap_or_else(|_| result_val.to_string()),
                                }],
                                "isError": false
                            }
                        })),
                        Err(err) => Some(json!({
                            "jsonrpc": "2.0",
                            "id": req_id,
                            "result": {
                                "content": [{
                                    "type": "text",
                                    "text": err
                                }],
                                "isError": true
                            }
                        })),
                    }
                }
                other => Some(json!({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {
                        "code": -32601,
                        "message": format!("Unknown tool '{}'", other)
                    }
                })),
            }
        }
        other => Some(json!({
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {
                "code": -32601,
                "message": format!("Method '{}' not found", other)
            }
        })),
    }
}

pub fn tool_definitions() -> Value {
    json!([
        {
            "name": "notify_user",
            "description": "Send a persistent notification to the user in Helix's Unified Inbox. Use urgency='info' for non-blocking status updates or completions, and urgency='action_needed' when you need the user to review, decide, or reply.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": {
                        "type": "string",
                        "description": "Short notification headline."
                    },
                    "message": {
                        "type": "string",
                        "description": "Detailed notification message or context for the user."
                    },
                    "urgency": {
                        "type": "string",
                        "enum": ["info", "action_needed"],
                        "description": "'info' for informational feed entries; 'action_needed' to surface in Action Needed / Needs You until resolved.",
                        "default": "info"
                    }
                },
                "required": ["title", "message"]
            }
        }
    ])
}

async fn handle_notify_user(
    db: &Db,
    acp_weak: &Weak<AcpSessionManager>,
    sink: Option<&Arc<dyn EventSink>>,
    args: &Map<String, Value>,
    default_project_id: Option<&str>,
    default_session_id: Option<&str>,
) -> Result<Value, String> {
    let title = args
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Missing required non-empty 'title' argument".to_string())?
        .to_string();

    let message = args
        .get("message")
        .or_else(|| args.get("body"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Missing required non-empty 'message' argument".to_string())?
        .to_string();

    let urgency_raw = args.get("urgency").and_then(Value::as_str);
    let urgency = normalize_notification_urgency(urgency_raw)?;

    let session_id = args
        .get("sessionId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or(default_session_id)
        .map(str::to_string);

    let project_id = args
        .get("projectId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or(default_project_id)
        .map(str::to_string);

    let notif = create_notification(
        db,
        sink,
        CreateNotificationInput {
            project_id,
            session_id,
            kind: Some(NOTIFICATION_KIND_NOTIFY_USER.to_string()),
            urgency: Some(urgency),
            title,
            body: Some(message),
            action_payload_json: None,
        },
    )
    .await?;

    if let (Some(acp), Some(pid)) = (acp_weak.upgrade(), notif.project_id.as_deref()) {
        crate::activity::emit_project_activity_updated(db, &acp, sink, pid).await;
    }

    Ok(json!({
        "delivered": true,
        "notificationId": notif.id,
        "urgency": notif.urgency,
        "projectId": notif.project_id,
        "sessionId": notif.session_id,
        "createdAt": notif.created_at.to_rfc3339(),
    }))
}
