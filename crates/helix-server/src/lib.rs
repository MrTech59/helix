use std::path::PathBuf;
use std::sync::Arc;

use axum::extract::ws::{Message as WsMessage, WebSocket};
use axum::extract::{Path, Query, State, WebSocketUpgrade};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use futures::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::broadcast;
use tower_http::cors::CorsLayer;
use tower_http::services::{ServeDir, ServeFile};

use helix_core::auth::{
    list_paired_devices, revoke_paired_device, verify_device_token, AuthManager,
};
use helix_core::db::Db;
use helix_core::events::EventSink;
use helix_core::service::{self, list_pending_permission_events, AcpSessionManager};

pub struct WsEventSink {
    tx: broadcast::Sender<String>,
}

impl WsEventSink {
    pub fn new(tx: broadcast::Sender<String>) -> Self {
        Self { tx }
    }
}

impl EventSink for WsEventSink {
    fn emit(&self, event: &str, payload: Value) {
        let msg = json!({
            "event": event,
            "payload": payload,
        })
        .to_string();
        let _ = self.tx.send(msg);
    }
}

pub struct ServerState {
    pub db: Db,
    pub acp_manager: Arc<AcpSessionManager>,
    pub auth: Arc<AuthManager>,
    pub events_tx: broadcast::Sender<String>,
    pub event_sink: Arc<dyn EventSink>,
}

impl ServerState {
    pub fn new(db: Db) -> Arc<Self> {
        let (events_tx, _) = broadcast::channel(512);
        let event_sink: Arc<dyn EventSink> = Arc::new(WsEventSink::new(events_tx.clone()));
        Arc::new(Self {
            db,
            acp_manager: Arc::new(AcpSessionManager::default()),
            auth: Arc::new(AuthManager::default()),
            events_tx,
            event_sink,
        })
    }
}

pub fn build_router(state: Arc<ServerState>, static_dir: Option<PathBuf>) -> Router {
    let api = Router::new()
        .route("/api/health", get(health))
        .route("/api/auth/pair", post(pair))
        .route("/api/auth/pairing-code", post(create_pairing_code))
        .route("/api/devices", get(get_devices))
        .route("/api/devices/{id}", delete(remove_device))
        .route("/api/rpc/{command}", post(rpc_dispatch))
        .route("/api/events", get(ws_events))
        .with_state(state)
        .layer(CorsLayer::permissive());

    if let Some(dir) = static_dir {
        let index = dir.join("index.html");
        api.fallback_service(ServeDir::new(dir).fallback(ServeFile::new(index)))
    } else {
        api
    }
}

async fn health() -> Json<Value> {
    Json(json!({
        "status": "ok",
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "version": env!("CARGO_PKG_VERSION"),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PairRequest {
    code: String,
    device_id: String,
    device_name: String,
}

async fn pair(
    State(state): State<Arc<ServerState>>,
    Json(body): Json<PairRequest>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let res = state
        .auth
        .pair_device(&state.db, &body.code, &body.device_id, &body.device_name)
        .await
        .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))?;

    Ok(Json(json!({
        "token": res.token,
        "deviceId": res.device_id,
        "deviceName": res.device_name,
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "version": env!("CARGO_PKG_VERSION"),
    })))
}

async fn require_auth(headers: &HeaderMap, state: &ServerState) -> Result<(), (StatusCode, Json<Value>)> {
    let token = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer ").or_else(|| s.strip_prefix("bearer ")))
        .map(str::trim)
        .unwrap_or("");
    let device_id = headers
        .get("x-helix-device-id")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .unwrap_or("");

    let ok = verify_device_token(&state.db, token, device_id)
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))))?;

    if ok {
        Ok(())
    } else {
        Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Unauthorized: invalid or mismatched device token" })),
        ))
    }
}

async fn create_pairing_code(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth(&headers, &state).await?;
    let info = state.auth.generate_pairing_code().await;
    Ok(Json(serde_json::to_value(info).unwrap()))
}

async fn get_devices(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth(&headers, &state).await?;
    let devices = list_paired_devices(&state.db)
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))))?;
    Ok(Json(serde_json::to_value(devices).unwrap()))
}

async fn remove_device(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth(&headers, &state).await?;
    revoke_paired_device(&state.db, &id)
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))))?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WsAuthQuery {
    token: String,
    device_id: String,
}

async fn ws_events(
    ws: WebSocketUpgrade,
    Query(query): Query<WsAuthQuery>,
    State(state): State<Arc<ServerState>>,
) -> Response {
    let ok = verify_device_token(&state.db, &query.token, &query.device_id)
        .await
        .unwrap_or(false);
    if !ok {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Unauthorized WebSocket connection" })),
        )
            .into_response();
    }
    ws.on_upgrade(move |socket| handle_ws(socket, state))
}

async fn handle_ws(socket: WebSocket, state: Arc<ServerState>) {
    let (mut sender, mut receiver) = socket.split();

    // Replay any currently pending permission requests so reconnecting devices (e.g. phones) can answer them.
    for pending in list_pending_permission_events(&state.acp_manager).await {
        let msg = json!({
            "event": "acp-permission-request",
            "payload": pending,
        })
        .to_string();
        if sender.send(WsMessage::Text(msg.into())).await.is_err() {
            return;
        }
    }

    let mut rx = state.events_tx.subscribe();
    let send_task = tokio::spawn(async move {
        while let Ok(msg) = rx.recv().await {
            if sender.send(WsMessage::Text(msg.into())).await.is_err() {
                break;
            }
        }
    });

    while let Some(Ok(msg)) = receiver.next().await {
        if matches!(msg, WsMessage::Close(_)) {
            break;
        }
    }
    send_task.abort();
}

fn str_arg(args: &Value, key: &str) -> Result<String, String> {
    args.get(key)
        .and_then(|v| v.as_str())
        .map(String::from)
        .ok_or_else(|| format!("missing required key {}", key))
}

fn opt_str_arg(args: &Value, key: &str) -> Option<String> {
    args.get(key).and_then(|v| v.as_str()).map(String::from)
}

async fn rpc_dispatch(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
    Path(command): Path<String>,
    body: Option<Json<Value>>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth(&headers, &state).await?;
    let args = body.map(|b| b.0).unwrap_or(Value::Object(Default::default()));

    let res = dispatch_command(&state, &command, &args).await;
    match res {
        Ok(val) => Ok(Json(val)),
        Err(err) => Err((StatusCode::BAD_REQUEST, Json(json!({ "error": err })))),
    }
}

async fn dispatch_command(state: &ServerState, command: &str, args: &Value) -> Result<Value, String> {
    let db = &state.db;
    let acp = &state.acp_manager;
    let sink = Some(state.event_sink.clone());

    match command {
        "create_project" => {
            let res = service::create_project(
                db,
                str_arg(args, "name")?,
                str_arg(args, "description")?,
                str_arg(args, "instructions")?,
                str_arg(args, "workingDir")?,
                opt_str_arg(args, "defaultAgentConnectionId"),
                opt_str_arg(args, "defaultConfigOptions"),
                opt_str_arg(args, "permissionPolicy"),
            )
            .await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "list_projects" => {
            let res = service::list_projects(db).await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "get_project" => {
            let res = service::get_project(db, str_arg(args, "id")?).await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "update_project" => {
            let res = service::update_project(
                db,
                acp,
                str_arg(args, "id")?,
                str_arg(args, "name")?,
                str_arg(args, "description")?,
                str_arg(args, "instructions")?,
                str_arg(args, "workingDir")?,
                opt_str_arg(args, "defaultAgentConnectionId"),
                opt_str_arg(args, "defaultConfigOptions"),
                opt_str_arg(args, "permissionPolicy"),
            )
            .await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "delete_project" => {
            service::delete_project(db, str_arg(args, "id")?).await?;
            Ok(Value::Null)
        }
        "create_skill" => {
            let res = service::create_skill(
                db,
                str_arg(args, "projectId")?,
                str_arg(args, "name")?,
                str_arg(args, "content")?,
            )
            .await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "list_skills_for_project" => {
            let res = service::list_skills_for_project(db, str_arg(args, "projectId")?).await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "update_skill" => {
            let res = service::update_skill(
                db,
                str_arg(args, "id")?,
                str_arg(args, "name")?,
                str_arg(args, "content")?,
            )
            .await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "delete_skill" => {
            service::delete_skill(db, str_arg(args, "id")?).await?;
            Ok(Value::Null)
        }
        "create_session" => {
            let res = service::create_session(
                db,
                opt_str_arg(args, "projectId"),
                str_arg(args, "title")?,
                opt_str_arg(args, "agentConnectionId"),
            )
            .await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "list_sessions_for_project" => {
            let res = service::list_sessions_for_project(db, str_arg(args, "projectId")?).await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "list_standalone_sessions" => {
            let res = service::list_standalone_sessions(db).await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "get_session" => {
            let res = service::get_session(db, str_arg(args, "id")?).await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "update_session_title" => {
            let res =
                service::update_session_title(db, str_arg(args, "id")?, str_arg(args, "title")?)
                    .await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "update_session_agent" => {
            let res = service::update_session_agent(
                db,
                acp,
                str_arg(args, "id")?,
                opt_str_arg(args, "agentConnectionId"),
            )
            .await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "delete_session" => {
            service::delete_session(db, acp, str_arg(args, "id")?).await?;
            Ok(Value::Null)
        }
        "create_message" => {
            let attachments: Option<Vec<service::PromptAttachment>> = args
                .get("attachments")
                .filter(|v| !v.is_null())
                .map(|v| serde_json::from_value(v.clone()))
                .transpose()
                .map_err(|e| e.to_string())?;
            let res = service::create_message(
                db,
                str_arg(args, "sessionId")?,
                str_arg(args, "role")?,
                str_arg(args, "content")?,
                attachments,
            )
            .await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "list_messages_for_session" => {
            let res = service::list_messages_for_session(db, str_arg(args, "sessionId")?).await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "delete_message" => {
            service::delete_message(db, str_arg(args, "id")?).await?;
            Ok(Value::Null)
        }
        "create_agent_connection" => {
            let res = service::create_agent_connection(
                db,
                str_arg(args, "name")?,
                str_arg(args, "transport")?,
                str_arg(args, "config")?,
                opt_str_arg(args, "defaultConfigOptions"),
            )
            .await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "list_agent_connections" => {
            let res = service::list_agent_connections(db).await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "get_agent_connection" => {
            let res = service::get_agent_connection(db, str_arg(args, "id")?).await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "update_agent_connection" => {
            let res = service::update_agent_connection(
                db,
                acp,
                str_arg(args, "id")?,
                str_arg(args, "name")?,
                str_arg(args, "transport")?,
                str_arg(args, "config")?,
                opt_str_arg(args, "defaultConfigOptions"),
            )
            .await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "delete_agent_connection" => {
            service::delete_agent_connection(db, acp, str_arg(args, "id")?).await?;
            Ok(Value::Null)
        }
        "set_default_agent_connection" => {
            let res = service::set_default_agent_connection(db, str_arg(args, "id")?).await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "detect_agent_executable" => {
            let res = service::detect_agent_executable(&str_arg(args, "presetId")?);
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "test_agent_connection" => {
            let res = service::test_agent_connection(
                db,
                acp,
                str_arg(args, "agentConnectionId")?,
            )
            .await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "check_session_agent_auth" => {
            let res = service::check_session_agent_auth(db, str_arg(args, "sessionId")?).await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "session_supports_images" => {
            let res =
                service::session_supports_images(acp, str_arg(args, "sessionId")?).await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "probe_agent_config_options" => {
            let res = service::probe_agent_config_options(
                db,
                acp,
                str_arg(args, "agentConnectionId")?,
                opt_str_arg(args, "workingDir"),
            )
            .await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "connect_acp_session" => {
            let res =
                service::connect_acp_session(sink, db, acp, str_arg(args, "sessionId")?).await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "set_session_config_option" => {
            let res = service::set_session_config_option(
                sink,
                db,
                acp,
                str_arg(args, "sessionId")?,
                str_arg(args, "configId")?,
                str_arg(args, "value")?,
            )
            .await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "list_permission_rules" => {
            let res = service::list_permission_rules(db, opt_str_arg(args, "projectId")).await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "delete_permission_rule" => {
            service::delete_permission_rule(db, str_arg(args, "id")?).await?;
            Ok(Value::Null)
        }
        "respond_permission" => {
            service::respond_permission(
                db,
                acp,
                str_arg(args, "requestId")?,
                opt_str_arg(args, "optionId"),
                opt_str_arg(args, "scope"),
            )
            .await?;
            Ok(Value::Null)
        }
        "cancel_prompt" => {
            service::cancel_prompt(sink, acp, str_arg(args, "sessionId")?).await?;
            Ok(Value::Null)
        }
        "list_session_workspace_files" => {
            let res = service::list_session_workspace_files(
                db,
                str_arg(args, "sessionId")?,
                opt_str_arg(args, "query"),
            )
            .await?;
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        "send_prompt" => {
            let attachments: Option<Vec<service::PromptAttachment>> = args
                .get("attachments")
                .filter(|v| !v.is_null())
                .map(|v| serde_json::from_value(v.clone()))
                .transpose()
                .map_err(|e| e.to_string())?;
            service::send_prompt(
                sink,
                db,
                acp,
                str_arg(args, "sessionId")?,
                str_arg(args, "content")?,
                attachments,
            )
            .await?;
            Ok(Value::Null)
        }
        other => Err(format!("Unknown RPC command: {}", other)),
    }
}
