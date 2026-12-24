pub mod audio;
pub mod manager;
pub mod router;
pub mod telegram;

use std::sync::Arc;

use async_trait::async_trait;
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{query, query_as, query_scalar};
use uuid::Uuid;

use crate::db::Db;
use crate::events::EventSink;

pub use audio::{ParakeetVoiceTranscriber, VoiceTranscribeError, VoiceTranscriber};
pub use manager::{ConnectorContext, ConnectorFactory, ConnectorManager, ConnectorStatusReporter};
pub use router::{ConnectorRouter, PromptExecutionOutcome, PromptExecutor, ServicePromptExecutor};
pub use telegram::TelegramConnector;

pub const PLATFORM_TELEGRAM: &str = "telegram";

pub const PERMISSION_POLICY_INTERACTIVE: &str = "interactive";
pub const PERMISSION_POLICY_SAFE: &str = "safe";
pub const PERMISSION_POLICY_ALLOW_ALL: &str = "allow-all";
pub const PERMISSION_POLICY_DENY_ALL: &str = "deny-all";

pub const BINDING_KIND_DISPATCHER: &str = "dispatcher";
pub const BINDING_KIND_SESSION: &str = "session";

pub const MESSAGE_DIRECTION_INBOUND: &str = "inbound";
pub const MESSAGE_DIRECTION_OUTBOUND: &str = "outbound";

pub const CONNECTOR_STATUS_CHANGED_EVENT: &str = "connector-status-changed";
pub const CONNECTOR_EVENT_LOGGED_EVENT: &str = "connector-event-logged";

pub const DEFAULT_PAIRING_TTL_SECS: i64 = 600;
const MIN_PAIRING_TTL_SECS: i64 = 30;
const MAX_PAIRING_TTL_SECS: i64 = 86_400;

fn deserialize_nullable_opt<'de, D>(deserializer: D) -> Result<Option<Option<String>>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Some(Option::<String>::deserialize(deserializer)?))
}

fn default_true() -> bool {
    true
}

fn default_permission_policy() -> String {
    PERMISSION_POLICY_INTERACTIVE.to_string()
}

fn default_empty_json() -> String {
    "{}".to_string()
}

fn default_sender_role() -> String {
    "user".to_string()
}

fn normalize_optional_str(opt: Option<String>) -> Option<String> {
    opt.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

pub fn normalize_platform(platform: &str) -> Result<String, String> {
    let normalized = platform.trim().to_ascii_lowercase();
    if normalized.is_empty() {
        return Err("Connector platform cannot be empty".to_string());
    }
    if !normalized
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-')
    {
        return Err(format!(
            "Invalid connector platform '{}'. Only lowercase letters, numbers, '_' and '-' are allowed.",
            platform
        ));
    }
    Ok(normalized)
}

pub fn normalize_permission_policy(policy: &str) -> Result<String, String> {
    match policy.trim().to_ascii_lowercase().as_str() {
        "" | "interactive" => Ok(PERMISSION_POLICY_INTERACTIVE.to_string()),
        "safe" => Ok(PERMISSION_POLICY_SAFE.to_string()),
        "allow-all" | "allow_all" | "auto-approve" | "auto_approve" => {
            Ok(PERMISSION_POLICY_ALLOW_ALL.to_string())
        }
        "deny-all" | "deny_all" | "read-only" | "read_only" => {
            Ok(PERMISSION_POLICY_DENY_ALL.to_string())
        }
        other => Err(format!(
            "Invalid permission_policy '{}'. Expected 'interactive', 'safe', 'allow-all', or 'deny-all'.",
            other
        )),
    }
}

pub fn normalize_binding_kind(kind: &str) -> Result<String, String> {
    match kind.trim().to_ascii_lowercase().as_str() {
        "" | "session" => Ok(BINDING_KIND_SESSION.to_string()),
        "dispatcher" => Ok(BINDING_KIND_DISPATCHER.to_string()),
        other => Err(format!(
            "Invalid binding_kind '{}'. Expected 'session' or 'dispatcher'.",
            other
        )),
    }
}

// ---------------------------------------------------------------------------
// Database Records & Input DTOs
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct MessagingConnectorRecord {
    pub id: String,
    pub platform: String,
    pub name: String,
    pub enabled: bool,
    pub token_secret_id: Option<String>,
    pub default_project_id: Option<String>,
    pub default_agent_connection_id: Option<String>,
    pub permission_policy: String,
    pub forward_all_notifications: bool,
    pub mirror_desktop_updates: bool,
    pub config_json: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateMessagingConnectorInput {
    pub platform: String,
    pub name: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub token_secret_id: Option<String>,
    #[serde(default)]
    pub default_project_id: Option<String>,
    #[serde(default)]
    pub default_agent_connection_id: Option<String>,
    #[serde(default = "default_permission_policy")]
    pub permission_policy: String,
    #[serde(default)]
    pub forward_all_notifications: bool,
    #[serde(default = "default_true")]
    pub mirror_desktop_updates: bool,
    #[serde(default = "default_empty_json")]
    pub config_json: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMessagingConnectorInput {
    pub name: Option<String>,
    pub enabled: Option<bool>,
    #[serde(default, deserialize_with = "deserialize_nullable_opt")]
    pub token_secret_id: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_opt")]
    pub default_project_id: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_opt")]
    pub default_agent_connection_id: Option<Option<String>>,
    pub permission_policy: Option<String>,
    pub forward_all_notifications: Option<bool>,
    pub mirror_desktop_updates: Option<bool>,
    pub config_json: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorAllowedSender {
    pub id: String,
    pub connector_id: String,
    pub platform_user_id: String,
    pub platform_username: Option<String>,
    pub display_name: Option<String>,
    pub role: String,
    pub paired_at: DateTime<Utc>,
    pub last_seen_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddConnectorAllowedSenderInput {
    pub platform_user_id: String,
    #[serde(default)]
    pub platform_username: Option<String>,
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default = "default_sender_role")]
    pub role: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorPairingCode {
    pub id: String,
    pub connector_id: String,
    pub code: String,
    pub expires_at: DateTime<Utc>,
    pub consumed_at: Option<DateTime<Utc>>,
    pub consumed_by_platform_user_id: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorThreadBinding {
    pub id: String,
    pub connector_id: String,
    pub external_chat_id: String,
    pub external_thread_id: String,
    pub session_id: String,
    pub binding_kind: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertThreadBindingInput {
    pub connector_id: String,
    pub external_chat_id: String,
    #[serde(default)]
    pub external_thread_id: Option<String>,
    pub session_id: String,
    #[serde(default)]
    pub binding_kind: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorMessageLink {
    pub id: String,
    pub connector_id: String,
    pub session_id: Option<String>,
    pub message_id: Option<String>,
    pub external_chat_id: String,
    pub external_message_id: String,
    pub direction: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateMessageLinkInput {
    pub connector_id: String,
    pub session_id: Option<String>,
    pub message_id: Option<String>,
    pub external_chat_id: String,
    pub external_message_id: String,
    pub direction: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorEvent {
    pub id: String,
    pub connector_id: String,
    pub event_type: String,
    pub level: String,
    pub summary: String,
    pub payload_json: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConnectorRuntimeState {
    Stopped,
    Starting,
    Connected,
    Reconnecting,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorStatus {
    pub connector_id: String,
    pub platform: String,
    pub name: String,
    pub enabled: bool,
    pub state: ConnectorRuntimeState,
    pub bot_username: Option<String>,
    pub last_error: Option<String>,
    pub connected_at: Option<DateTime<Utc>>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorTestResult {
    pub ok: bool,
    pub platform: String,
    pub bot_id: Option<String>,
    pub bot_username: Option<String>,
    pub display_name: Option<String>,
    pub message: String,
}

// ---------------------------------------------------------------------------
// Platform-Agnostic Messaging Abstractions & Async Trait
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InboundAttachment {
    /// `"voice"`, `"audio"`, `"photo"`, `"document"`, etc.
    pub kind: String,
    pub file_id: String,
    pub file_name: Option<String>,
    pub mime_type: Option<String>,
    pub file_size: Option<u64>,
    pub duration_secs: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InboundMessage {
    pub connector_id: String,
    pub platform: String,
    pub external_chat_id: String,
    pub external_thread_id: Option<String>,
    pub external_message_id: String,
    pub sender_id: String,
    pub sender_username: Option<String>,
    pub sender_display_name: Option<String>,
    pub text: String,
    pub reply_to_message_id: Option<String>,
    #[serde(default)]
    pub attachments: Vec<InboundAttachment>,
    pub received_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InboundCallbackAction {
    pub connector_id: String,
    pub platform: String,
    pub callback_id: String,
    pub external_chat_id: String,
    pub external_message_id: Option<String>,
    pub sender_id: String,
    pub data: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutboundActionButton {
    pub label: String,
    pub callback_data: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutboundMessage {
    pub external_chat_id: String,
    pub external_thread_id: Option<String>,
    pub reply_to_message_id: Option<String>,
    pub text: String,
    pub parse_mode: Option<String>,
    #[serde(default)]
    pub buttons: Vec<Vec<OutboundActionButton>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutboundSendResult {
    pub external_message_id: String,
}

#[async_trait]
pub trait MessagingConnector: Send + Sync {
    fn connector_id(&self) -> &str;
    fn platform(&self) -> &str;

    async fn start(&self) -> Result<(), String>;
    async fn stop(&self) -> Result<(), String>;
    async fn test_connection(&self) -> Result<ConnectorTestResult, String>;

    async fn send_message(&self, msg: OutboundMessage) -> Result<OutboundSendResult, String>;

    async fn edit_message(
        &self,
        chat_id: &str,
        message_id: &str,
        text: &str,
        buttons: Option<Vec<Vec<OutboundActionButton>>>,
    ) -> Result<(), String>;

    async fn send_typing(&self, _chat_id: &str, _thread_id: Option<&str>) -> Result<(), String> {
        Ok(())
    }

    async fn answer_callback(
        &self,
        _callback_id: &str,
        _text: Option<&str>,
    ) -> Result<(), String> {
        Ok(())
    }

    async fn download_file(&self, _file_id: &str) -> Result<(String, Vec<u8>), String> {
        Err("File downloads are not supported by this connector".to_string())
    }
}

/// Handles normalized inbound messages and inline button callbacks delivered by
/// platform adapters (e.g., Telegram long polling).
#[async_trait]
pub trait InboundHandler: Send + Sync {
    async fn handle_message(
        &self,
        connector: Arc<dyn MessagingConnector>,
        msg: InboundMessage,
    ) -> Result<(), String>;

    async fn handle_callback(
        &self,
        connector: Arc<dyn MessagingConnector>,
        callback: InboundCallbackAction,
    ) -> Result<(), String>;
}

/// Registers all built-in messaging connector adapters (currently Telegram) and
/// attaches the default [`ConnectorRouter`] to `acp_manager.connector_manager`.
pub async fn register_builtin_connectors(
    db: Db,
    acp_manager: &Arc<crate::service::AcpSessionManager>,
    event_sink: Option<Arc<dyn EventSink>>,
) {
    let router = Arc::new(ConnectorRouter::new(
        db,
        Arc::downgrade(acp_manager),
        event_sink,
    ));
    acp_manager
        .connector_manager
        .set_inbound_handler(router)
        .await;
    acp_manager
        .connector_manager
        .register_factory(
            PLATFORM_TELEGRAM,
            Arc::new(|ctx: ConnectorContext| {
                let adapter = TelegramConnector::new(ctx)?;
                Ok(Arc::new(adapter) as Arc<dyn MessagingConnector>)
            }),
        )
        .await;
}

// ---------------------------------------------------------------------------
// Connector CRUD
// ---------------------------------------------------------------------------

pub async fn list_connectors(db: &Db) -> Result<Vec<MessagingConnectorRecord>, String> {
    query_as::<_, MessagingConnectorRecord>(
        "SELECT * FROM messaging_connectors ORDER BY created_at DESC",
    )
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())
}

pub async fn get_connector(db: &Db, id: &str) -> Result<MessagingConnectorRecord, String> {
    query_as::<_, MessagingConnectorRecord>("SELECT * FROM messaging_connectors WHERE id = ?")
        .bind(id)
        .fetch_optional(db)
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| format!("Messaging connector '{}' not found", id))
}

fn unwrap_secret_ref(raw: &str) -> &str {
    let trimmed = raw.trim();
    if let Some(inner) = trimmed
        .strip_prefix("{{secret:")
        .and_then(|s| s.strip_suffix("}}"))
    {
        inner.trim()
    } else {
        trimmed
    }
}

async fn resolve_token_secret_id(db: &Db, opt: Option<String>) -> Result<Option<String>, String> {
    let Some(raw) = normalize_optional_str(opt) else {
        return Ok(None);
    };
    let lookup = unwrap_secret_ref(&raw);
    if lookup.is_empty() {
        return Ok(None);
    }

    let found: Option<String> = query_scalar(
        "SELECT id FROM secrets WHERE id = ? OR name = ? COLLATE NOCASE LIMIT 1",
    )
    .bind(lookup)
    .bind(lookup)
    .fetch_optional(db)
    .await
    .map_err(|e| e.to_string())?;

    match found {
        Some(id) => Ok(Some(id)),
        None => Err(format!("Bot token secret '{}' was not found", lookup)),
    }
}

async fn validate_default_project_id(
    db: &Db,
    opt: Option<String>,
) -> Result<Option<String>, String> {
    let Some(id) = normalize_optional_str(opt) else {
        return Ok(None);
    };
    let found: Option<String> = query_scalar("SELECT id FROM projects WHERE id = ? LIMIT 1")
        .bind(&id)
        .fetch_optional(db)
        .await
        .map_err(|e| e.to_string())?;

    match found {
        Some(found_id) => Ok(Some(found_id)),
        None => Err(format!("Default project '{}' was not found", id)),
    }
}

async fn validate_default_agent_connection_id(
    db: &Db,
    opt: Option<String>,
) -> Result<Option<String>, String> {
    let Some(id) = normalize_optional_str(opt) else {
        return Ok(None);
    };
    let found: Option<String> =
        query_scalar("SELECT id FROM agent_connections WHERE id = ? LIMIT 1")
            .bind(&id)
            .fetch_optional(db)
            .await
            .map_err(|e| e.to_string())?;

    match found {
        Some(found_id) => Ok(Some(found_id)),
        None => Err(format!("Default agent connection '{}' was not found", id)),
    }
}

pub async fn create_connector(
    db: &Db,
    input: CreateMessagingConnectorInput,
) -> Result<MessagingConnectorRecord, String> {
    let platform = normalize_platform(&input.platform)?;
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err("Connector name cannot be empty".to_string());
    }
    let permission_policy = normalize_permission_policy(&input.permission_policy)?;
    let config_json = validate_json_object_str(&input.config_json)?;
    let token_secret_id = resolve_token_secret_id(db, input.token_secret_id).await?;
    let default_project_id = validate_default_project_id(db, input.default_project_id).await?;
    let default_agent_connection_id =
        validate_default_agent_connection_id(db, input.default_agent_connection_id).await?;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();

    query(
        "INSERT INTO messaging_connectors (
            id, platform, name, enabled, token_secret_id,
            default_project_id, default_agent_connection_id,
            permission_policy, forward_all_notifications, mirror_desktop_updates,
            config_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&platform)
    .bind(&name)
    .bind(input.enabled)
    .bind(&token_secret_id)
    .bind(&default_project_id)
    .bind(&default_agent_connection_id)
    .bind(&permission_policy)
    .bind(input.forward_all_notifications)
    .bind(input.mirror_desktop_updates)
    .bind(&config_json)
    .bind(&now)
    .bind(&now)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    get_connector(db, &id).await
}

pub async fn update_connector(
    db: &Db,
    id: &str,
    input: UpdateMessagingConnectorInput,
) -> Result<MessagingConnectorRecord, String> {
    let existing = get_connector(db, id).await?;

    let name = match input.name {
        Some(n) => {
            let trimmed = n.trim().to_string();
            if trimmed.is_empty() {
                return Err("Connector name cannot be empty".to_string());
            }
            trimmed
        }
        None => existing.name,
    };
    let enabled = input.enabled.unwrap_or(existing.enabled);
    let token_secret_id = match input.token_secret_id {
        Some(opt) => resolve_token_secret_id(db, opt).await?,
        None => existing.token_secret_id,
    };
    let default_project_id = match input.default_project_id {
        Some(opt) => validate_default_project_id(db, opt).await?,
        None => existing.default_project_id,
    };
    let default_agent_connection_id = match input.default_agent_connection_id {
        Some(opt) => validate_default_agent_connection_id(db, opt).await?,
        None => existing.default_agent_connection_id,
    };
    let permission_policy = match input.permission_policy {
        Some(p) => normalize_permission_policy(&p)?,
        None => existing.permission_policy,
    };
    let forward_all_notifications = input
        .forward_all_notifications
        .unwrap_or(existing.forward_all_notifications);
    let mirror_desktop_updates = input
        .mirror_desktop_updates
        .unwrap_or(existing.mirror_desktop_updates);
    let config_json = match input.config_json {
        Some(raw) => validate_json_object_str(&raw)?,
        None => existing.config_json,
    };
    let now = Utc::now();

    query(
        "UPDATE messaging_connectors SET
            name = ?, enabled = ?, token_secret_id = ?,
            default_project_id = ?, default_agent_connection_id = ?,
            permission_policy = ?, forward_all_notifications = ?,
            mirror_desktop_updates = ?, config_json = ?, updated_at = ?
         WHERE id = ?",
    )
    .bind(&name)
    .bind(enabled)
    .bind(&token_secret_id)
    .bind(&default_project_id)
    .bind(&default_agent_connection_id)
    .bind(&permission_policy)
    .bind(forward_all_notifications)
    .bind(mirror_desktop_updates)
    .bind(&config_json)
    .bind(&now)
    .bind(id)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    get_connector(db, id).await
}

pub async fn delete_connector(db: &Db, id: &str) -> Result<(), String> {
    let res = query("DELETE FROM messaging_connectors WHERE id = ?")
        .bind(id)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    if res.rows_affected() == 0 {
        return Err(format!("Messaging connector '{}' not found", id));
    }
    Ok(())
}

/// Merge key-value pairs into a connector's `config_json` object in SQLite without
/// overwriting unrelated keys (used e.g. to persist Telegram `lastUpdateId`).
pub async fn patch_connector_config_json(
    db: &Db,
    id: &str,
    patch: serde_json::Map<String, Value>,
) -> Result<Value, String> {
    let existing = get_connector(db, id).await?;
    let mut obj = serde_json::from_str::<Value>(&existing.config_json)
        .ok()
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default();
    for (k, v) in patch {
        obj.insert(k, v);
    }
    let merged = Value::Object(obj);
    let serialized = serde_json::to_string(&merged).map_err(|e| e.to_string())?;
    let now = Utc::now();
    query("UPDATE messaging_connectors SET config_json = ?, updated_at = ? WHERE id = ?")
        .bind(&serialized)
        .bind(&now)
        .bind(id)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    Ok(merged)
}

// ---------------------------------------------------------------------------
// Allowed Senders & Pairing Codes
// ---------------------------------------------------------------------------

pub async fn list_allowed_senders(
    db: &Db,
    connector_id: &str,
) -> Result<Vec<ConnectorAllowedSender>, String> {
    let _ = get_connector(db, connector_id).await?;
    query_as::<_, ConnectorAllowedSender>(
        "SELECT * FROM connector_allowed_senders
         WHERE connector_id = ?
         ORDER BY paired_at DESC",
    )
    .bind(connector_id)
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())
}

pub async fn is_sender_allowed(
    db: &Db,
    connector_id: &str,
    platform_user_id: &str,
) -> Result<bool, String> {
    let count: i64 = query_scalar(
        "SELECT COUNT(*) FROM connector_allowed_senders
         WHERE connector_id = ? AND platform_user_id = ?",
    )
    .bind(connector_id)
    .bind(platform_user_id.trim())
    .fetch_one(db)
    .await
    .map_err(|e| e.to_string())?;
    Ok(count > 0)
}

pub async fn add_allowed_sender(
    db: &Db,
    connector_id: &str,
    input: AddConnectorAllowedSenderInput,
) -> Result<ConnectorAllowedSender, String> {
    let _ = get_connector(db, connector_id).await?;
    let platform_user_id = input.platform_user_id.trim().to_string();
    if platform_user_id.is_empty() {
        return Err("platformUserId cannot be empty".to_string());
    }
    let role = match input.role.trim().to_ascii_lowercase().as_str() {
        "" | "user" => "user".to_string(),
        "admin" => "admin".to_string(),
        other => {
            return Err(format!(
                "Invalid sender role '{}'. Expected 'user' or 'admin'.",
                other
            ));
        }
    };
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();

    query(
        "INSERT INTO connector_allowed_senders (
            id, connector_id, platform_user_id, platform_username, display_name, role, paired_at, last_seen_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(connector_id, platform_user_id) DO UPDATE SET
            platform_username = COALESCE(excluded.platform_username, connector_allowed_senders.platform_username),
            display_name = COALESCE(excluded.display_name, connector_allowed_senders.display_name),
            role = excluded.role,
            last_seen_at = excluded.last_seen_at",
    )
    .bind(&id)
    .bind(connector_id)
    .bind(&platform_user_id)
    .bind(normalize_optional_str(input.platform_username))
    .bind(normalize_optional_str(input.display_name))
    .bind(&role)
    .bind(&now)
    .bind(&now)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    query_as::<_, ConnectorAllowedSender>(
        "SELECT * FROM connector_allowed_senders
         WHERE connector_id = ? AND platform_user_id = ?",
    )
    .bind(connector_id)
    .bind(&platform_user_id)
    .fetch_one(db)
    .await
    .map_err(|e| e.to_string())
}

pub async fn touch_allowed_sender(
    db: &Db,
    connector_id: &str,
    platform_user_id: &str,
) -> Result<(), String> {
    let now = Utc::now();
    query(
        "UPDATE connector_allowed_senders SET last_seen_at = ?
         WHERE connector_id = ? AND platform_user_id = ?",
    )
    .bind(&now)
    .bind(connector_id)
    .bind(platform_user_id.trim())
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn remove_allowed_sender(
    db: &Db,
    connector_id: &str,
    sender_id: &str,
) -> Result<(), String> {
    let res = query(
        "DELETE FROM connector_allowed_senders
         WHERE connector_id = ? AND (id = ? OR platform_user_id = ?)",
    )
    .bind(connector_id)
    .bind(sender_id.trim())
    .bind(sender_id.trim())
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;
    if res.rows_affected() == 0 {
        return Err(format!(
            "Allowed sender '{}' not found for connector '{}'",
            sender_id, connector_id
        ));
    }
    Ok(())
}

fn generate_pairing_code() -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let raw = Uuid::new_v4();
    let bytes = raw.as_bytes();
    let mut suffix = String::with_capacity(6);
    for b in bytes.iter().take(6) {
        let idx = (*b as usize) % ALPHABET.len();
        suffix.push(ALPHABET[idx] as char);
    }
    format!("HLX-{}", suffix)
}

pub async fn create_pairing_code(
    db: &Db,
    connector_id: &str,
    ttl_seconds: Option<i64>,
) -> Result<ConnectorPairingCode, String> {
    let _ = get_connector(db, connector_id).await?;
    let ttl = ttl_seconds
        .unwrap_or(DEFAULT_PAIRING_TTL_SECS)
        .clamp(MIN_PAIRING_TTL_SECS, MAX_PAIRING_TTL_SECS);
    let id = Uuid::new_v4().to_string();
    let code = generate_pairing_code();
    let now = Utc::now();
    let expires_at = now + Duration::seconds(ttl);

    query(
        "INSERT INTO connector_pairing_codes (
            id, connector_id, code, expires_at, created_at
         ) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(connector_id)
    .bind(&code)
    .bind(&expires_at)
    .bind(&now)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    query_as::<_, ConnectorPairingCode>("SELECT * FROM connector_pairing_codes WHERE id = ?")
        .bind(&id)
        .fetch_one(db)
        .await
        .map_err(|e| e.to_string())
}

pub async fn consume_pairing_code(
    db: &Db,
    sink: Option<&Arc<dyn EventSink>>,
    connector_id: &str,
    code: &str,
    platform_user_id: &str,
    platform_username: Option<String>,
    display_name: Option<String>,
) -> Result<ConnectorAllowedSender, String> {
    let clean_code = code.trim().to_ascii_uppercase();
    if clean_code.is_empty() {
        return Err("Pairing code cannot be empty".to_string());
    }
    let clean_user = platform_user_id.trim();
    if clean_user.is_empty() {
        return Err("platform_user_id cannot be empty".to_string());
    }

    let existing = query_as::<_, ConnectorPairingCode>(
        "SELECT * FROM connector_pairing_codes
         WHERE connector_id = ? AND UPPER(code) = ?",
    )
    .bind(connector_id)
    .bind(&clean_code)
    .fetch_optional(db)
    .await
    .map_err(|e| e.to_string())?
    .ok_or_else(|| "Invalid pairing code".to_string())?;

    if existing.consumed_at.is_some() {
        return Err("Pairing code has already been used".to_string());
    }

    let now = Utc::now();
    if existing.expires_at < now {
        return Err("Pairing code has expired".to_string());
    }

    let updated = query(
        "UPDATE connector_pairing_codes
         SET consumed_at = ?, consumed_by_platform_user_id = ?
         WHERE id = ? AND consumed_at IS NULL",
    )
    .bind(&now)
    .bind(clean_user)
    .bind(&existing.id)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    if updated.rows_affected() == 0 {
        return Err("Pairing code has already been used".to_string());
    }

    let sender = add_allowed_sender(
        db,
        connector_id,
        AddConnectorAllowedSenderInput {
            platform_user_id: clean_user.to_string(),
            platform_username: platform_username.clone(),
            display_name: display_name.clone(),
            role: "user".to_string(),
        },
    )
    .await?;

    let _ = record_connector_event(
        db,
        sink,
        connector_id,
        "paired",
        "info",
        &format!("Paired sender '{}'", clean_user),
        json!({
            "platformUserId": clean_user,
            "platformUsername": platform_username,
            "displayName": display_name,
        }),
    )
    .await;

    Ok(sender)
}

// ---------------------------------------------------------------------------
// Thread Bindings & Dispatcher Flag Detection
// ---------------------------------------------------------------------------

pub async fn get_thread_binding(
    db: &Db,
    connector_id: &str,
    external_chat_id: &str,
    external_thread_id: Option<&str>,
) -> Result<Option<ConnectorThreadBinding>, String> {
    let thread_key = external_thread_id.map(str::trim).unwrap_or("");
    query_as::<_, ConnectorThreadBinding>(
        "SELECT * FROM connector_thread_bindings
         WHERE connector_id = ? AND external_chat_id = ? AND external_thread_id = ?",
    )
    .bind(connector_id)
    .bind(external_chat_id.trim())
    .bind(thread_key)
    .fetch_optional(db)
    .await
    .map_err(|e| e.to_string())
}

pub async fn get_thread_binding_by_session(
    db: &Db,
    session_id: &str,
) -> Result<Option<ConnectorThreadBinding>, String> {
    query_as::<_, ConnectorThreadBinding>(
        "SELECT * FROM connector_thread_bindings
         WHERE session_id = ?
         ORDER BY updated_at DESC
         LIMIT 1",
    )
    .bind(session_id)
    .fetch_optional(db)
    .await
    .map_err(|e| e.to_string())
}

pub async fn list_thread_bindings_for_session(
    db: &Db,
    session_id: &str,
) -> Result<Vec<ConnectorThreadBinding>, String> {
    query_as::<_, ConnectorThreadBinding>(
        "SELECT * FROM connector_thread_bindings
         WHERE session_id = ?
         ORDER BY updated_at DESC",
    )
    .bind(session_id)
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())
}

/// Resolve the connector `permission_policy` governing `session_id` if the session is
/// bound to (or originated from) an enabled messaging connector.
pub async fn get_connector_policy_for_session(db: &Db, session_id: &str) -> Option<String> {
    let trimmed = session_id.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(Some(policy)) = query_scalar::<_, String>(
        "SELECT mc.permission_policy
         FROM connector_thread_bindings b
         JOIN messaging_connectors mc ON mc.id = b.connector_id
         WHERE b.session_id = ?
         ORDER BY b.updated_at DESC
         LIMIT 1",
    )
    .bind(trimmed)
    .fetch_optional(db)
    .await
    {
        return Some(policy);
    }

    query_scalar::<_, String>(
        "SELECT mc.permission_policy
         FROM sessions s
         JOIN messaging_connectors mc ON mc.id = s.origin_connector_id
         WHERE s.id = ?
         LIMIT 1",
    )
    .bind(trimmed)
    .fetch_optional(db)
    .await
    .ok()
    .flatten()
}

/// Extract per-connector ACP config option overrides (e.g. `model`, `thought_level`) from `config_json`.
pub fn parse_connector_default_config_options(
    config_json: &str,
) -> std::collections::HashMap<String, String> {
    let mut out = std::collections::HashMap::new();
    let Ok(val) = serde_json::from_str::<serde_json::Value>(config_json) else {
        return out;
    };
    let Some(map) = val
        .get("defaultConfigOptions")
        .or_else(|| val.get("default_config_options"))
        .and_then(|v| v.as_object())
    else {
        return out;
    };
    for (k, v) in map {
        let key = k.trim();
        if key.is_empty() {
            continue;
        }
        if let Some(s) = v.as_str().map(str::trim).filter(|s| !s.is_empty()) {
            out.insert(key.to_string(), s.to_string());
        }
    }
    out
}

/// Resolve per-connector default ACP config options (model, thinking, etc.) for a session
/// bound to or originated from a messaging connector.
pub async fn get_connector_default_config_options_for_session(
    db: &Db,
    session_id: &str,
) -> std::collections::HashMap<String, String> {
    let trimmed = session_id.trim();
    if trimmed.is_empty() {
        return std::collections::HashMap::new();
    }
    if let Ok(Some(cfg_json)) = query_scalar::<_, String>(
        "SELECT mc.config_json
         FROM connector_thread_bindings b
         JOIN messaging_connectors mc ON mc.id = b.connector_id
         WHERE b.session_id = ?
         ORDER BY b.updated_at DESC
         LIMIT 1",
    )
    .bind(trimmed)
    .fetch_optional(db)
    .await
    {
        let parsed = parse_connector_default_config_options(&cfg_json);
        if !parsed.is_empty() {
            return parsed;
        }
    }

    if let Ok(Some(cfg_json)) = query_scalar::<_, String>(
        "SELECT mc.config_json
         FROM sessions s
         JOIN messaging_connectors mc ON mc.id = s.origin_connector_id
         WHERE s.id = ?
         LIMIT 1",
    )
    .bind(trimmed)
    .fetch_optional(db)
    .await
    {
        return parse_connector_default_config_options(&cfg_json);
    }

    std::collections::HashMap::new()
}

pub async fn has_message_link_for_message_id(
    db: &Db,
    connector_id: &str,
    message_id: &str,
) -> bool {
    let count: i64 = query_scalar(
        "SELECT COUNT(*) FROM connector_message_links
         WHERE connector_id = ? AND message_id = ?",
    )
    .bind(connector_id)
    .bind(message_id.trim())
    .fetch_one(db)
    .await
    .unwrap_or(0);
    count > 0
}

pub async fn list_thread_bindings_for_connector(
    db: &Db,
    connector_id: &str,
) -> Result<Vec<ConnectorThreadBinding>, String> {
    query_as::<_, ConnectorThreadBinding>(
        "SELECT * FROM connector_thread_bindings
         WHERE connector_id = ?
         ORDER BY updated_at DESC",
    )
    .bind(connector_id)
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())
}

pub async fn upsert_thread_binding(
    db: &Db,
    input: UpsertThreadBindingInput,
) -> Result<ConnectorThreadBinding, String> {
    let chat_id = input.external_chat_id.trim().to_string();
    if chat_id.is_empty() {
        return Err("externalChatId cannot be empty".to_string());
    }
    let thread_id = input
        .external_thread_id
        .as_deref()
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let binding_kind = normalize_binding_kind(
        input
            .binding_kind
            .as_deref()
            .unwrap_or(BINDING_KIND_SESSION),
    )?;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();

    query(
        "INSERT INTO connector_thread_bindings (
            id, connector_id, external_chat_id, external_thread_id,
            session_id, binding_kind, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(connector_id, external_chat_id, external_thread_id) DO UPDATE SET
            session_id = excluded.session_id,
            binding_kind = excluded.binding_kind,
            updated_at = excluded.updated_at",
    )
    .bind(&id)
    .bind(&input.connector_id)
    .bind(&chat_id)
    .bind(&thread_id)
    .bind(&input.session_id)
    .bind(&binding_kind)
    .bind(&now)
    .bind(&now)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    get_thread_binding(db, &input.connector_id, &chat_id, Some(&thread_id))
        .await?
        .ok_or_else(|| "Failed to read upserted thread binding".to_string())
}

pub async fn delete_thread_binding(
    db: &Db,
    connector_id: &str,
    external_chat_id: &str,
    external_thread_id: Option<&str>,
) -> Result<(), String> {
    let thread_key = external_thread_id.map(str::trim).unwrap_or("");
    query(
        "DELETE FROM connector_thread_bindings
         WHERE connector_id = ? AND external_chat_id = ? AND external_thread_id = ?",
    )
    .bind(connector_id)
    .bind(external_chat_id.trim())
    .bind(thread_key)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Returns `true` when the given session is bound as a messaging connector Dispatcher
/// session (which auto-enables workspace + task-queue AppControl MCP tools regardless of
/// the global App Control toggle).
pub async fn is_dispatcher_session(db: &Db, session_id: &str) -> bool {
    let trimmed = session_id.trim();
    if trimmed.is_empty() {
        return false;
    }
    let count: i64 = query_scalar(
        "SELECT COUNT(*) FROM connector_thread_bindings
         WHERE session_id = ? AND binding_kind = ?",
    )
    .bind(trimmed)
    .bind(BINDING_KIND_DISPATCHER)
    .fetch_one(db)
    .await
    .unwrap_or(0);
    count > 0
}

/// Persist `origin_connector_id` and `origin_platform` on an existing session.
pub async fn set_session_origin(
    db: &Db,
    session_id: &str,
    connector_id: &str,
    platform: &str,
) -> Result<(), String> {
    let now = Utc::now();
    query(
        "UPDATE sessions SET origin_connector_id = ?, origin_platform = ?, updated_at = ? WHERE id = ?",
    )
    .bind(connector_id)
    .bind(platform)
    .bind(&now)
    .bind(session_id)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Message Links
// ---------------------------------------------------------------------------

pub async fn create_message_link(
    db: &Db,
    input: CreateMessageLinkInput,
) -> Result<ConnectorMessageLink, String> {
    let direction = match input.direction.trim().to_ascii_lowercase().as_str() {
        "inbound" => MESSAGE_DIRECTION_INBOUND.to_string(),
        "outbound" => MESSAGE_DIRECTION_OUTBOUND.to_string(),
        other => {
            return Err(format!(
                "Invalid message link direction '{}'. Expected 'inbound' or 'outbound'.",
                other
            ));
        }
    };
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();

    query(
        "INSERT INTO connector_message_links (
            id, connector_id, session_id, message_id,
            external_chat_id, external_message_id, direction, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&input.connector_id)
    .bind(normalize_optional_str(input.session_id))
    .bind(normalize_optional_str(input.message_id))
    .bind(input.external_chat_id.trim())
    .bind(input.external_message_id.trim())
    .bind(&direction)
    .bind(&now)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    query_as::<_, ConnectorMessageLink>("SELECT * FROM connector_message_links WHERE id = ?")
        .bind(&id)
        .fetch_one(db)
        .await
        .map_err(|e| e.to_string())
}

pub async fn list_message_links_for_session(
    db: &Db,
    session_id: &str,
    limit: Option<i64>,
) -> Result<Vec<ConnectorMessageLink>, String> {
    let lim = limit.unwrap_or(100).clamp(1, 500);
    query_as::<_, ConnectorMessageLink>(
        "SELECT * FROM connector_message_links
         WHERE session_id = ?
         ORDER BY created_at DESC
         LIMIT ?",
    )
    .bind(session_id)
    .bind(lim)
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())
}

pub async fn find_message_link_by_external_id(
    db: &Db,
    connector_id: &str,
    external_chat_id: &str,
    external_message_id: &str,
) -> Result<Option<ConnectorMessageLink>, String> {
    query_as::<_, ConnectorMessageLink>(
        "SELECT * FROM connector_message_links
         WHERE connector_id = ? AND external_chat_id = ? AND external_message_id = ?
         ORDER BY created_at DESC
         LIMIT 1",
    )
    .bind(connector_id)
    .bind(external_chat_id.trim())
    .bind(external_message_id.trim())
    .fetch_optional(db)
    .await
    .map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Audit Events
// ---------------------------------------------------------------------------

pub async fn record_connector_event(
    db: &Db,
    sink: Option<&Arc<dyn EventSink>>,
    connector_id: &str,
    event_type: &str,
    level: &str,
    summary: &str,
    payload: Value,
) -> Result<ConnectorEvent, String> {
    let level_clean = match level.trim().to_ascii_lowercase().as_str() {
        "warn" | "warning" => "warn",
        "error" => "error",
        _ => "info",
    };
    let payload_json = serde_json::to_string(&payload).unwrap_or_else(|_| "{}".to_string());
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();

    query(
        "INSERT INTO connector_events (
            id, connector_id, event_type, level, summary, payload_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(connector_id)
    .bind(event_type.trim())
    .bind(level_clean)
    .bind(summary.trim())
    .bind(&payload_json)
    .bind(&now)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    let event = query_as::<_, ConnectorEvent>("SELECT * FROM connector_events WHERE id = ?")
        .bind(&id)
        .fetch_one(db)
        .await
        .map_err(|e| e.to_string())?;

    if let Some(s) = sink {
        s.emit(
            CONNECTOR_EVENT_LOGGED_EVENT,
            serde_json::to_value(&event).unwrap_or_else(|_| json!({ "connectorId": connector_id })),
        );
    }

    Ok(event)
}

pub async fn list_connector_events(
    db: &Db,
    connector_id: &str,
    limit: Option<i64>,
) -> Result<Vec<ConnectorEvent>, String> {
    let _ = get_connector(db, connector_id).await?;
    let lim = limit.unwrap_or(100).clamp(1, 500);
    query_as::<_, ConnectorEvent>(
        "SELECT * FROM connector_events
         WHERE connector_id = ?
         ORDER BY created_at DESC
         LIMIT ?",
    )
    .bind(connector_id)
    .bind(lim)
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())
}

fn validate_json_object_str(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok("{}".to_string());
    }
    let val: Value =
        serde_json::from_str(trimmed).map_err(|e| format!("Invalid configJson: {}", e))?;
    if !val.is_object() {
        return Err("configJson must be a JSON object".to_string());
    }
    serde_json::to_string(&val).map_err(|e| e.to_string())
}
