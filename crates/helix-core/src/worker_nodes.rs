use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::{query, query_as};
use uuid::Uuid;

use crate::acp::protocol::SessionConfigOption;
use crate::db::Db;
use crate::models::AgentConnection;
use crate::secrets::SecretStore;

pub const WORKER_KIND_REMOTE_HELIX: &str = "remote_helix";
pub const WORKER_KIND_CONTAINER_PROFILE: &str = "container_profile";
pub const WORKER_KIND_SSH_REMOTE: &str = "ssh_remote";

pub const SYNC_STRATEGY_GIT_REMOTE: &str = "git_remote";
pub const SYNC_STRATEGY_GIT_BUNDLE: &str = "git_bundle";
pub const SYNC_STRATEGY_NONE: &str = "none";

pub const COORDINATOR_ADVERTISE_URL_KEY: &str = "coordinator_advertise_url";
pub const SERVER_ENVIRONMENT_ID_KEY: &str = "server_environment_id";
pub const WORKER_MAX_PERMISSION_MODE_KEY: &str = "worker_max_permission_mode";

pub const PERMISSION_MODE_DENY_ALL: &str = "deny_all";
pub const PERMISSION_MODE_READ_ONLY: &str = "read_only";
pub const PERMISSION_MODE_ASK: &str = "ask";
pub const PERMISSION_MODE_ALLOW_ALL: &str = "allow_all";

#[derive(Debug, Clone, sqlx::FromRow)]
struct WorkerNodeRow {
    id: String,
    name: String,
    kind: String,
    url: String,
    auth_token_ciphertext: Option<Vec<u8>>,
    auth_token_nonce: Option<Vec<u8>>,
    device_id: Option<String>,
    environment_id: Option<String>,
    max_permission_mode: String,
    os: Option<String>,
    arch: Option<String>,
    version: Option<String>,
    labels_json: String,
    default_agent_connection_id: Option<String>,
    config_json: String,
    propagate_skills: bool,
    enabled: bool,
    last_seen_at: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkerNode {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub url: String,
    pub has_token: bool,
    pub device_id: Option<String>,
    pub environment_id: Option<String>,
    pub max_permission_mode: String,
    pub os: Option<String>,
    pub arch: Option<String>,
    pub version: Option<String>,
    pub labels: Vec<String>,
    pub default_agent_connection_id: Option<String>,
    pub config_json: String,
    #[serde(default)]
    pub propagate_skills: bool,
    pub enabled: bool,
    pub last_seen_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

impl From<WorkerNodeRow> for WorkerNode {
    fn from(row: WorkerNodeRow) -> Self {
        let has_token = row
            .auth_token_ciphertext
            .as_ref()
            .map(|c| !c.is_empty())
            .unwrap_or(false)
            && row
                .auth_token_nonce
                .as_ref()
                .map(|n| !n.is_empty())
                .unwrap_or(false);
        let labels: Vec<String> = serde_json::from_str(&row.labels_json).unwrap_or_default();
        Self {
            id: row.id,
            name: row.name,
            kind: row.kind,
            url: row.url,
            has_token,
            device_id: row.device_id,
            environment_id: row.environment_id,
            max_permission_mode: row.max_permission_mode,
            os: row.os,
            arch: row.arch,
            version: row.version,
            labels,
            default_agent_connection_id: row.default_agent_connection_id,
            config_json: row.config_json,
            propagate_skills: row.propagate_skills,
            enabled: row.enabled,
            last_seen_at: row.last_seen_at,
            created_at: row.created_at,
            updated_at: row.updated_at,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertWorkerNodeInput {
    pub name: String,
    #[serde(default = "default_worker_kind")]
    pub kind: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub auth_token: Option<String>,
    #[serde(default)]
    pub device_id: Option<String>,
    #[serde(default)]
    pub pairing_code: Option<String>,
    #[serde(default)]
    pub environment_id: Option<String>,
    #[serde(default)]
    pub max_permission_mode: Option<String>,
    #[serde(default)]
    pub labels: Vec<String>,
    #[serde(default)]
    pub default_agent_connection_id: Option<String>,
    #[serde(default = "default_empty_json_object")]
    pub config_json: String,
    #[serde(default)]
    pub propagate_skills: bool,
    #[serde(default = "default_enabled")]
    pub enabled: bool,
}

fn default_worker_kind() -> String {
    WORKER_KIND_REMOTE_HELIX.to_string()
}

fn default_empty_json_object() -> String {
    "{}".to_string()
}

fn default_enabled() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ProjectNodeMapping {
    pub id: String,
    pub project_id: String,
    pub node_id: String,
    pub remote_working_dir: String,
    pub sync_strategy: String,
    pub remote_agent_connection_id: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertProjectNodeMappingInput {
    pub project_id: String,
    pub node_id: String,
    pub remote_working_dir: String,
    #[serde(default = "default_sync_strategy")]
    pub sync_strategy: String,
    #[serde(default)]
    pub remote_agent_connection_id: Option<String>,
}

fn default_sync_strategy() -> String {
    SYNC_STRATEGY_GIT_REMOTE.to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteAgentSummary {
    pub id: String,
    pub name: String,
    pub transport: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkerCapabilities {
    #[serde(default)]
    pub environment_id: Option<String>,
    pub os: String,
    pub arch: String,
    pub version: String,
    pub git_available: bool,
    pub agents: Vec<RemoteAgentSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkerNodeProbeResult {
    pub node: WorkerNode,
    pub online: bool,
    pub capabilities: Option<WorkerCapabilities>,
    pub error: Option<String>,
}

pub fn normalize_node_url(raw: &str) -> String {
    raw.trim().trim_end_matches('/').to_string()
}

fn validate_kind(kind: &str) -> Result<String, String> {
    let clean = kind.trim();
    match clean {
        WORKER_KIND_REMOTE_HELIX | WORKER_KIND_CONTAINER_PROFILE | WORKER_KIND_SSH_REMOTE => {
            Ok(clean.to_string())
        }
        "" => Ok(WORKER_KIND_REMOTE_HELIX.to_string()),
        other => Err(format!(
            "Unsupported worker node kind '{}'. Expected '{}', '{}', or '{}'.",
            other, WORKER_KIND_REMOTE_HELIX, WORKER_KIND_CONTAINER_PROFILE, WORKER_KIND_SSH_REMOTE
        )),
    }
}

fn validate_sync_strategy(strategy: &str) -> Result<String, String> {
    let clean = strategy.trim();
    match clean {
        SYNC_STRATEGY_GIT_REMOTE | SYNC_STRATEGY_GIT_BUNDLE | SYNC_STRATEGY_NONE => {
            Ok(clean.to_string())
        }
        "" => Ok(SYNC_STRATEGY_GIT_REMOTE.to_string()),
        other => Err(format!(
            "Unsupported sync strategy '{}'. Expected '{}', '{}', or '{}'.",
            other, SYNC_STRATEGY_GIT_REMOTE, SYNC_STRATEGY_GIT_BUNDLE, SYNC_STRATEGY_NONE
        )),
    }
}

pub fn validate_permission_mode(mode: &str) -> Result<String, String> {
    let clean = mode.trim().to_ascii_lowercase();
    match clean.as_str() {
        "" | PERMISSION_MODE_ALLOW_ALL => Ok(PERMISSION_MODE_ALLOW_ALL.to_string()),
        PERMISSION_MODE_ASK => Ok(PERMISSION_MODE_ASK.to_string()),
        PERMISSION_MODE_READ_ONLY => Ok(PERMISSION_MODE_READ_ONLY.to_string()),
        PERMISSION_MODE_DENY_ALL => Ok(PERMISSION_MODE_DENY_ALL.to_string()),
        other => Err(format!(
            "Unsupported permission mode '{}'. Expected '{}', '{}', '{}', or '{}'.",
            other,
            PERMISSION_MODE_ALLOW_ALL,
            PERMISSION_MODE_ASK,
            PERMISSION_MODE_READ_ONLY,
            PERMISSION_MODE_DENY_ALL
        )),
    }
}

fn permission_mode_rank(mode: &str) -> u8 {
    match mode.trim().to_ascii_lowercase().as_str() {
        PERMISSION_MODE_DENY_ALL => 0,
        PERMISSION_MODE_READ_ONLY => 1,
        PERMISSION_MODE_ASK => 2,
        PERMISSION_MODE_ALLOW_ALL => 3,
        // Never fail open on unknown modes.
        _ => 2,
    }
}

fn permission_mode_from_rank(rank: u8) -> &'static str {
    match rank {
        0 => PERMISSION_MODE_DENY_ALL,
        1 => PERMISSION_MODE_READ_ONLY,
        2 => PERMISSION_MODE_ASK,
        _ => PERMISSION_MODE_ALLOW_ALL,
    }
}

/// Clamp `requested` permission mode so it never exceeds `ceiling`.
/// Ordering (most restrictive to least restrictive): `deny_all < read_only < ask < allow_all`.
pub fn clamp_permission_mode(requested: &str, ceiling: &str) -> String {
    let r = permission_mode_rank(requested);
    let c = permission_mode_rank(ceiling);
    permission_mode_from_rank(r.min(c)).to_string()
}

/// Verify a peer's reported `environment_id` against the pinned `environment_id` on a `WorkerNode`.
///
/// - If `pinned` is `Some`: fails fast when `reported` is missing or differs.
/// - If `pinned` is `None` and `reported` is `Some(id)`: returns `Ok(Some(id))` so the caller can pin it (TOFU).
/// - If both are `None`: returns `Ok(None)` for backwards compatibility with legacy peers.
pub fn verify_environment_id(
    node_name: &str,
    pinned: Option<&str>,
    reported: Option<&str>,
) -> Result<Option<String>, String> {
    let clean_pinned = pinned.map(str::trim).filter(|s| !s.is_empty());
    let clean_reported = reported.map(str::trim).filter(|s| !s.is_empty());

    match (clean_pinned, clean_reported) {
        (Some(expected), Some(actual)) => {
            if actual == expected {
                Ok(None)
            } else {
                Err(format!(
                    "Worker node '{}' environment_id mismatch: expected '{}', got '{}'. Refusing to connect (host identity changed).",
                    node_name, expected, actual
                ))
            }
        }
        (Some(expected), None) => Err(format!(
            "Worker node '{}' is pinned to environment_id '{}' but peer did not report an environment_id.",
            node_name, expected
        )),
        (None, Some(actual)) => Ok(Some(actual.to_string())),
        (None, None) => Ok(None),
    }
}

/// Return the stable, persistent `environment_id` UUID for this `helix-server` instance,
/// generating and persisting it in `app_settings` on first call.
pub async fn get_or_create_environment_id(db: &Db) -> Result<String, String> {
    if let Some(existing) = crate::service::get_app_setting(db, SERVER_ENVIRONMENT_ID_KEY)
        .await
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        return Ok(existing);
    }
    let new_id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    query("INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)")
        .bind(SERVER_ENVIRONMENT_ID_KEY)
        .bind(&new_id)
        .bind(&now)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;

    crate::service::get_app_setting(db, SERVER_ENVIRONMENT_ID_KEY)
        .await
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Failed to persist server_environment_id".to_string())
}

/// Persist a newly pinned `environment_id` on a `worker_nodes` row (only if not already set).
pub async fn pin_worker_node_environment_id(
    db: &Db,
    node_id: &str,
    environment_id: &str,
) -> Result<(), String> {
    let clean = environment_id.trim();
    if clean.is_empty() {
        return Ok(());
    }
    let now = Utc::now();
    query(
        "UPDATE worker_nodes SET environment_id = COALESCE(environment_id, ?), updated_at = ? WHERE id = ?",
    )
    .bind(clean)
    .bind(&now)
    .bind(node_id)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Resolve an optional peer-local `max_permission_mode` ceiling from `HELIX_WORKER_MAX_PERMISSION_MODE`
/// or `app_settings` (`worker_max_permission_mode`).
pub async fn resolve_local_worker_max_permission_mode(db: &Db) -> Option<String> {
    if let Ok(env_val) = std::env::var("HELIX_WORKER_MAX_PERMISSION_MODE") {
        let trimmed = env_val.trim();
        if !trimmed.is_empty() {
            if let Ok(valid) = validate_permission_mode(trimmed) {
                return Some(valid);
            }
        }
    }
    if let Some(val) = crate::service::get_app_setting(db, WORKER_MAX_PERMISSION_MODE_KEY).await {
        let trimmed = val.trim();
        if !trimmed.is_empty() {
            if let Ok(valid) = validate_permission_mode(trimmed) {
                return Some(valid);
            }
        }
    }
    None
}

fn normalize_labels(labels: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    for raw in labels {
        let clean = raw.trim().to_lowercase();
        if !clean.is_empty() && !out.contains(&clean) {
            out.push(clean);
        }
    }
    out
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PairApiResponse {
    token: String,
    #[serde(default)]
    device_id: Option<String>,
    #[serde(default)]
    environment_id: Option<String>,
    #[serde(default)]
    os: Option<String>,
    #[serde(default)]
    arch: Option<String>,
    #[serde(default)]
    version: Option<String>,
}

async fn exchange_pairing_code(
    base_url: &str,
    code: &str,
    node_name: &str,
) -> Result<PairApiResponse, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {}", e))?;

    let device_id = format!("helix-coord-{}", Uuid::new_v4());
    let device_name = format!("Helix Coordinator ({})", node_name);
    let endpoint = format!("{}/api/auth/pair", base_url);

    let resp = client
        .post(&endpoint)
        .json(&json!({
            "code": code.trim(),
            "deviceId": device_id,
            "deviceName": device_name,
        }))
        .send()
        .await
        .map_err(|e| format!("Failed to reach peer at {}: {}", endpoint, e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("Peer pairing failed ({}): {}", status, body));
    }

    resp.json::<PairApiResponse>()
        .await
        .map_err(|e| format!("Invalid pairing response from peer: {}", e))
}

pub async fn list_worker_nodes(db: &Db) -> Result<Vec<WorkerNode>, String> {
    let rows = query_as::<_, WorkerNodeRow>(
        "SELECT * FROM worker_nodes ORDER BY name COLLATE NOCASE ASC, created_at ASC",
    )
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())?;
    Ok(rows.into_iter().map(WorkerNode::from).collect())
}

pub async fn get_worker_node(db: &Db, id: &str) -> Result<WorkerNode, String> {
    let row = query_as::<_, WorkerNodeRow>("SELECT * FROM worker_nodes WHERE id = ?")
        .bind(id)
        .fetch_one(db)
        .await
        .map_err(|e| format!("Worker node not found: {}", e))?;
    Ok(WorkerNode::from(row))
}

pub async fn get_worker_node_token(
    db: &Db,
    secret_store: &SecretStore,
    id: &str,
) -> Result<Option<String>, String> {
    let row = query_as::<_, WorkerNodeRow>("SELECT * FROM worker_nodes WHERE id = ?")
        .bind(id)
        .fetch_one(db)
        .await
        .map_err(|e| format!("Worker node not found: {}", e))?;

    match (row.auth_token_ciphertext, row.auth_token_nonce) {
        (Some(ct), Some(nonce)) if !ct.is_empty() && !nonce.is_empty() => {
            let plain = secret_store.decrypt(&ct, &nonce)?;
            Ok(Some((*plain).clone()))
        }
        _ => Ok(None),
    }
}

pub async fn create_worker_node(
    db: &Db,
    secret_store: &SecretStore,
    input: UpsertWorkerNodeInput,
) -> Result<WorkerNode, String> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err("Worker node name cannot be empty".to_string());
    }
    let kind = validate_kind(&input.kind)?;
    let url = normalize_node_url(&input.url);
    if kind == WORKER_KIND_REMOTE_HELIX && url.is_empty() {
        return Err("Worker node URL is required for remote_helix nodes".to_string());
    }

    let mut resolved_token = input
        .auth_token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let mut device_id = input
        .device_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let mut environment_id = input
        .environment_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let max_permission_mode = match input.max_permission_mode.as_deref() {
        Some(m) => validate_permission_mode(m)?,
        None => PERMISSION_MODE_ALLOW_ALL.to_string(),
    };
    let mut os: Option<String> = None;
    let mut arch: Option<String> = None;
    let mut version: Option<String> = None;
    let mut last_seen_at: Option<DateTime<Utc>> = None;

    if resolved_token.is_none() {
        if let Some(code) = input
            .pairing_code
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let paired = exchange_pairing_code(&url, code, &name).await?;
            if let Some(new_env) = verify_environment_id(
                &name,
                environment_id.as_deref(),
                paired.environment_id.as_deref(),
            )? {
                environment_id = Some(new_env);
            }
            resolved_token = Some(paired.token);
            if paired.device_id.is_some() {
                device_id = paired.device_id;
            }
            os = paired.os;
            arch = paired.arch;
            version = paired.version;
            last_seen_at = Some(Utc::now());
        }
    }

    let (ciphertext, nonce) = match resolved_token {
        Some(tok) => {
            let (ct, n) = secret_store.encrypt(&tok)?;
            (Some(ct), Some(n))
        }
        None => (None, None),
    };

    let labels = normalize_labels(&input.labels);
    let labels_json = serde_json::to_string(&labels).map_err(|e| e.to_string())?;
    let config_json = if input.config_json.trim().is_empty() {
        "{}".to_string()
    } else {
        serde_json::from_str::<serde_json::Value>(&input.config_json)
            .map_err(|e| format!("Invalid config JSON: {}", e))?;
        input.config_json.trim().to_string()
    };
    if kind == WORKER_KIND_SSH_REMOTE {
        crate::worker::SshWorkerConfig::from_json(&config_json)?;
    }

    let id = Uuid::new_v4().to_string();
    let now = Utc::now();

    query(
        r#"INSERT INTO worker_nodes (
            id, name, kind, url, auth_token_ciphertext, auth_token_nonce, device_id,
            environment_id, max_permission_mode,
            os, arch, version, labels_json, default_agent_connection_id,
            config_json, propagate_skills, enabled, last_seen_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"#,
    )
    .bind(&id)
    .bind(&name)
    .bind(&kind)
    .bind(&url)
    .bind(&ciphertext)
    .bind(&nonce)
    .bind(&device_id)
    .bind(&environment_id)
    .bind(&max_permission_mode)
    .bind(&os)
    .bind(&arch)
    .bind(&version)
    .bind(&labels_json)
    .bind(&input.default_agent_connection_id)
    .bind(&config_json)
    .bind(input.propagate_skills)
    .bind(input.enabled)
    .bind(&last_seen_at)
    .bind(&now)
    .bind(&now)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    get_worker_node(db, &id).await
}

pub async fn update_worker_node(
    db: &Db,
    secret_store: &SecretStore,
    id: &str,
    input: UpsertWorkerNodeInput,
) -> Result<WorkerNode, String> {
    let existing = query_as::<_, WorkerNodeRow>("SELECT * FROM worker_nodes WHERE id = ?")
        .bind(id)
        .fetch_one(db)
        .await
        .map_err(|e| format!("Worker node not found: {}", e))?;

    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err("Worker node name cannot be empty".to_string());
    }
    let kind = validate_kind(&input.kind)?;
    let url = normalize_node_url(&input.url);
    if kind == WORKER_KIND_REMOTE_HELIX && url.is_empty() {
        return Err("Worker node URL is required for remote_helix nodes".to_string());
    }

    let mut ciphertext = existing.auth_token_ciphertext;
    let mut nonce = existing.auth_token_nonce;
    let mut device_id = input
        .device_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .or(existing.device_id);
    let mut environment_id = input
        .environment_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .or(existing.environment_id);
    let max_permission_mode = match input.max_permission_mode.as_deref() {
        Some(m) => validate_permission_mode(m)?,
        None => existing.max_permission_mode,
    };
    let mut os = existing.os;
    let mut arch = existing.arch;
    let mut version = existing.version;
    let mut last_seen_at = existing.last_seen_at;

    if let Some(tok) = input
        .auth_token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let (ct, n) = secret_store.encrypt(tok)?;
        ciphertext = Some(ct);
        nonce = Some(n);
    } else if let Some(code) = input
        .pairing_code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let paired = exchange_pairing_code(&url, code, &name).await?;
        let (ct, n) = secret_store.encrypt(&paired.token)?;
        ciphertext = Some(ct);
        nonce = Some(n);
        if paired.device_id.is_some() {
            device_id = paired.device_id;
        }
        if paired.environment_id.is_some() {
            environment_id = paired.environment_id;
        }
        if paired.os.is_some() {
            os = paired.os;
        }
        if paired.arch.is_some() {
            arch = paired.arch;
        }
        if paired.version.is_some() {
            version = paired.version;
        }
        last_seen_at = Some(Utc::now());
    }

    let labels = normalize_labels(&input.labels);
    let labels_json = serde_json::to_string(&labels).map_err(|e| e.to_string())?;
    let config_json = if input.config_json.trim().is_empty() {
        "{}".to_string()
    } else {
        serde_json::from_str::<serde_json::Value>(&input.config_json)
            .map_err(|e| format!("Invalid config JSON: {}", e))?;
        input.config_json.trim().to_string()
    };
    if kind == WORKER_KIND_SSH_REMOTE {
        crate::worker::SshWorkerConfig::from_json(&config_json)?;
    }

    let now = Utc::now();
    query(
        r#"UPDATE worker_nodes SET
            name = ?, kind = ?, url = ?, auth_token_ciphertext = ?, auth_token_nonce = ?, device_id = ?,
            environment_id = ?, max_permission_mode = ?,
            os = ?, arch = ?, version = ?, labels_json = ?, default_agent_connection_id = ?,
            config_json = ?, propagate_skills = ?, enabled = ?, last_seen_at = ?, updated_at = ?
        WHERE id = ?"#,
    )
    .bind(&name)
    .bind(&kind)
    .bind(&url)
    .bind(&ciphertext)
    .bind(&nonce)
    .bind(&device_id)
    .bind(&environment_id)
    .bind(&max_permission_mode)
    .bind(&os)
    .bind(&arch)
    .bind(&version)
    .bind(&labels_json)
    .bind(&input.default_agent_connection_id)
    .bind(&config_json)
    .bind(input.propagate_skills)
    .bind(input.enabled)
    .bind(&last_seen_at)
    .bind(&now)
    .bind(id)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    get_worker_node(db, id).await
}

pub async fn delete_worker_node(db: &Db, id: &str) -> Result<(), String> {
    query("DELETE FROM worker_nodes WHERE id = ?")
        .bind(id)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn set_worker_node_propagate_skills(
    db: &Db,
    id: &str,
    propagate_skills: bool,
) -> Result<WorkerNode, String> {
    let now = Utc::now();
    let res = query("UPDATE worker_nodes SET propagate_skills = ?, updated_at = ? WHERE id = ?")
        .bind(propagate_skills)
        .bind(&now)
        .bind(id)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    if res.rows_affected() == 0 {
        return Err(format!("Worker node '{}' not found", id));
    }
    get_worker_node(db, id).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HealthFallbackResponse {
    #[serde(default)]
    environment_id: Option<String>,
    #[serde(default)]
    os: Option<String>,
    #[serde(default)]
    arch: Option<String>,
    #[serde(default)]
    version: Option<String>,
}

pub async fn probe_worker_node(
    db: &Db,
    secret_store: &SecretStore,
    id: &str,
) -> Result<WorkerNodeProbeResult, String> {
    let ssh_manager = crate::worker::SshTunnelManager::default();
    probe_worker_node_with_ssh_manager(db, secret_store, id, &ssh_manager).await
}

pub async fn probe_worker_node_with_ssh_manager(
    db: &Db,
    secret_store: &SecretStore,
    id: &str,
    ssh_manager: &crate::worker::SshTunnelManager,
) -> Result<WorkerNodeProbeResult, String> {
    let node = get_worker_node(db, id).await?;
    if node.kind == WORKER_KIND_SSH_REMOTE {
        let cfg = match crate::worker::SshWorkerConfig::from_json(&node.config_json) {
            Ok(c) => c,
            Err(err) => {
                return Ok(WorkerNodeProbeResult {
                    node,
                    online: false,
                    capabilities: None,
                    error: Some(err),
                });
            }
        };
        let stored_token = get_worker_node_token(db, secret_store, id).await?;
        let tunnel_key = format!("probe-{}", node.id);
        let handle = match ssh_manager
            .ensure_tunnel(&tunnel_key, &cfg, stored_token, node.device_id.clone())
            .await
        {
            Ok(h) => h,
            Err(err) => {
                return Ok(WorkerNodeProbeResult {
                    node,
                    online: false,
                    capabilities: None,
                    error: Some(err),
                });
            }
        };

        let result = probe_http_worker_endpoint(
            db,
            &node,
            &handle.base_url,
            Some(handle.token.as_str()),
            Some(handle.device_id.as_str()),
        )
        .await;
        let _ = ssh_manager.close_tunnel(&tunnel_key).await;
        return result;
    }

    if node.kind != WORKER_KIND_REMOTE_HELIX {
        return Ok(WorkerNodeProbeResult {
            node,
            online: false,
            capabilities: None,
            error: Some(
                "Health probing is only supported for remote_helix and ssh_remote nodes"
                    .to_string(),
            ),
        });
    }

    let token = get_worker_node_token(db, secret_store, id).await?;
    probe_http_worker_endpoint(db, &node, &node.url, token.as_deref(), node.device_id.as_deref())
        .await
}

async fn probe_http_worker_endpoint(
    db: &Db,
    node: &WorkerNode,
    base_url: &str,
    token: Option<&str>,
    device_id: Option<&str>,
) -> Result<WorkerNodeProbeResult, String> {
    let id = node.id.as_str();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {}", e))?;

    let clean_base = base_url.trim().trim_end_matches('/');
    let caps_url = format!("{}/api/worker/capabilities", clean_base);
    let mut req = client.get(&caps_url);
    if let Some(tok) = token {
        req = req.header("Authorization", format!("Bearer {}", tok));
    }
    if let Some(dev_id) = device_id {
        req = req.header("X-Helix-Device-Id", dev_id);
    }

    match req.send().await {
        Ok(resp) if resp.status().is_success() => {
            let caps = resp
                .json::<WorkerCapabilities>()
                .await
                .map_err(|e| format!("Invalid capabilities payload: {}", e))?;
            let new_env_pin = match verify_environment_id(
                &node.name,
                node.environment_id.as_deref(),
                caps.environment_id.as_deref(),
            ) {
                Ok(pin) => pin,
                Err(mismatch_err) => {
                    return Ok(WorkerNodeProbeResult {
                        node: node.clone(),
                        online: false,
                        capabilities: Some(caps),
                        error: Some(mismatch_err),
                    });
                }
            };
            let now = Utc::now();
            let _ = query(
                "UPDATE worker_nodes SET environment_id = COALESCE(environment_id, ?), os = ?, arch = ?, version = ?, last_seen_at = ?, updated_at = ? WHERE id = ?",
            )
            .bind(&new_env_pin)
            .bind(&caps.os)
            .bind(&caps.arch)
            .bind(&caps.version)
            .bind(&now)
            .bind(&now)
            .bind(id)
            .execute(db)
            .await;
            let updated = get_worker_node(db, id).await?;
            Ok(WorkerNodeProbeResult {
                node: updated,
                online: true,
                capabilities: Some(caps),
                error: None,
            })
        }
        Ok(resp) if resp.status() == reqwest::StatusCode::NOT_FOUND => {
            // Peer may be an older helix-server without /api/worker/capabilities; fall back to /api/health.
            let health_url = format!("{}/api/health", clean_base);
            match client.get(&health_url).send().await {
                Ok(hresp) if hresp.status().is_success() => {
                    let h = hresp
                        .json::<HealthFallbackResponse>()
                        .await
                        .unwrap_or(HealthFallbackResponse {
                            environment_id: None,
                            os: None,
                            arch: None,
                            version: None,
                        });
                    let new_env_pin = match verify_environment_id(
                        &node.name,
                        node.environment_id.as_deref(),
                        h.environment_id.as_deref(),
                    ) {
                        Ok(pin) => pin,
                        Err(mismatch_err) => {
                            return Ok(WorkerNodeProbeResult {
                                node: node.clone(),
                                online: false,
                                capabilities: None,
                                error: Some(mismatch_err),
                            });
                        }
                    };
                    let now = Utc::now();
                    let _ = query(
                        "UPDATE worker_nodes SET environment_id = COALESCE(environment_id, ?), os = COALESCE(?, os), arch = COALESCE(?, arch), version = COALESCE(?, version), last_seen_at = ?, updated_at = ? WHERE id = ?",
                    )
                    .bind(&new_env_pin)
                    .bind(&h.os)
                    .bind(&h.arch)
                    .bind(&h.version)
                    .bind(&now)
                    .bind(&now)
                    .bind(id)
                    .execute(db)
                    .await;
                    let updated = get_worker_node(db, id).await?;
                    Ok(WorkerNodeProbeResult {
                        node: updated,
                        online: true,
                        capabilities: None,
                        error: Some(
                            "Peer is reachable but does not expose /api/worker/capabilities (update helix-server on peer).".to_string(),
                        ),
                    })
                }
                Ok(hresp) => Ok(WorkerNodeProbeResult {
                    node: node.clone(),
                    online: false,
                    capabilities: None,
                    error: Some(format!("Health check failed with HTTP {}", hresp.status())),
                }),
                Err(e) => Ok(WorkerNodeProbeResult {
                    node: node.clone(),
                    online: false,
                    capabilities: None,
                    error: Some(format!("Failed to reach peer: {}", e)),
                }),
            }
        }
        Ok(resp) => {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            Ok(WorkerNodeProbeResult {
                node: node.clone(),
                online: false,
                capabilities: None,
                error: Some(format!("Peer returned HTTP {}: {}", status, body)),
            })
        }
        Err(e) => Ok(WorkerNodeProbeResult {
            node: node.clone(),
            online: false,
            capabilities: None,
            error: Some(format!("Failed to connect to peer: {}", e)),
        }),
    }
}

pub async fn probe_worker_agent_config_options(
    db: &Db,
    secret_store: &SecretStore,
    node_id: &str,
    agent_connection_id: &str,
    working_dir: Option<&str>,
) -> Result<Vec<SessionConfigOption>, String> {
    let ssh_manager = crate::worker::SshTunnelManager::default();
    probe_worker_agent_config_options_with_ssh_manager(
        db,
        secret_store,
        node_id,
        agent_connection_id,
        working_dir,
        &ssh_manager,
    )
    .await
}

pub async fn probe_worker_agent_config_options_with_ssh_manager(
    db: &Db,
    secret_store: &SecretStore,
    node_id: &str,
    agent_connection_id: &str,
    working_dir: Option<&str>,
    ssh_manager: &crate::worker::SshTunnelManager,
) -> Result<Vec<SessionConfigOption>, String> {
    let clean_agent_id = agent_connection_id.trim();
    if clean_agent_id.is_empty() {
        return Err("Agent connection ID cannot be empty".to_string());
    }

    let node = get_worker_node(db, node_id).await?;
    if node.kind == WORKER_KIND_SSH_REMOTE {
        let cfg = crate::worker::SshWorkerConfig::from_json(&node.config_json)?;
        let stored_token = get_worker_node_token(db, secret_store, node_id).await?;
        let tunnel_key = format!("probe-agent-{}-{}", node.id, Uuid::new_v4());
        let handle = ssh_manager
            .ensure_tunnel(&tunnel_key, &cfg, stored_token, node.device_id.clone())
            .await?;

        let result = probe_http_worker_agent_config_options(
            &node,
            &handle.base_url,
            Some(handle.token.as_str()),
            Some(handle.device_id.as_str()),
            clean_agent_id,
            working_dir,
        )
        .await;
        let _ = ssh_manager.close_tunnel(&tunnel_key).await;
        return result;
    }

    if node.kind != WORKER_KIND_REMOTE_HELIX {
        return Err(format!(
            "Probing remote agent config options is only supported for {} and {} nodes (node '{}' has kind '{}')",
            WORKER_KIND_REMOTE_HELIX, WORKER_KIND_SSH_REMOTE, node.name, node.kind
        ));
    }

    let token = get_worker_node_token(db, secret_store, node_id).await?;
    probe_http_worker_agent_config_options(
        &node,
        &node.url,
        token.as_deref(),
        node.device_id.as_deref(),
        clean_agent_id,
        working_dir,
    )
    .await
}

async fn probe_http_worker_agent_config_options(
    node: &WorkerNode,
    base_url: &str,
    token: Option<&str>,
    device_id: Option<&str>,
    agent_connection_id: &str,
    working_dir: Option<&str>,
) -> Result<Vec<SessionConfigOption>, String> {
    let clean_base = base_url.trim().trim_end_matches('/');
    if clean_base.is_empty() {
        return Err(format!("Worker node '{}' has an empty URL", node.name));
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(35))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {}", e))?;

    let endpoint = format!("{}/api/rpc/probe_agent_config_options", clean_base);
    let mut payload = serde_json::Map::new();
    payload.insert(
        "agentConnectionId".to_string(),
        serde_json::Value::String(agent_connection_id.to_string()),
    );
    if let Some(wd) = working_dir.map(str::trim).filter(|s| !s.is_empty()) {
        payload.insert(
            "workingDir".to_string(),
            serde_json::Value::String(wd.to_string()),
        );
    }

    let mut req = client
        .post(&endpoint)
        .json(&serde_json::Value::Object(payload));
    if let Some(tok) = token.map(str::trim).filter(|s| !s.is_empty()) {
        req = req.header("Authorization", format!("Bearer {}", tok));
    }
    if let Some(dev_id) = device_id.map(str::trim).filter(|s| !s.is_empty()) {
        req = req.header("X-Helix-Device-Id", dev_id);
    }

    let resp = req.send().await.map_err(|e| {
        format!(
            "Failed to connect to worker node '{}' at {}: {}",
            node.name, endpoint, e
        )
    })?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        let detail = serde_json::from_str::<serde_json::Value>(&body)
            .ok()
            .and_then(|v| {
                v.get("error")
                    .and_then(|e| e.as_str())
                    .map(|s| s.to_string())
            })
            .filter(|s| !s.is_empty())
            .unwrap_or(body);
        return Err(format!(
            "Worker node '{}' failed to probe agent config options (HTTP {}): {}",
            node.name, status, detail
        ));
    }

    resp.json::<Vec<SessionConfigOption>>().await.map_err(|e| {
        format!(
            "Invalid agent config options payload from worker '{}': {}",
            node.name, e
        )
    })
}

pub async fn list_project_node_mappings(
    db: &Db,
    project_id: Option<&str>,
    node_id: Option<&str>,
) -> Result<Vec<ProjectNodeMapping>, String> {
    match (project_id, node_id) {
        (Some(pid), Some(nid)) => query_as::<_, ProjectNodeMapping>(
            "SELECT * FROM project_node_mappings WHERE project_id = ? AND node_id = ? ORDER BY created_at ASC",
        )
        .bind(pid)
        .bind(nid)
        .fetch_all(db)
        .await
        .map_err(|e| e.to_string()),
        (Some(pid), None) => query_as::<_, ProjectNodeMapping>(
            "SELECT * FROM project_node_mappings WHERE project_id = ? ORDER BY created_at ASC",
        )
        .bind(pid)
        .fetch_all(db)
        .await
        .map_err(|e| e.to_string()),
        (None, Some(nid)) => query_as::<_, ProjectNodeMapping>(
            "SELECT * FROM project_node_mappings WHERE node_id = ? ORDER BY created_at ASC",
        )
        .bind(nid)
        .fetch_all(db)
        .await
        .map_err(|e| e.to_string()),
        (None, None) => query_as::<_, ProjectNodeMapping>(
            "SELECT * FROM project_node_mappings ORDER BY created_at ASC",
        )
        .fetch_all(db)
        .await
        .map_err(|e| e.to_string()),
    }
}

pub async fn upsert_project_node_mapping(
    db: &Db,
    input: UpsertProjectNodeMappingInput,
) -> Result<ProjectNodeMapping, String> {
    let working_dir = input.remote_working_dir.trim().to_string();
    if working_dir.is_empty() {
        return Err("Remote working directory cannot be empty".to_string());
    }
    let sync_strategy = validate_sync_strategy(&input.sync_strategy)?;
    let now = Utc::now();

    let existing = query_as::<_, ProjectNodeMapping>(
        "SELECT * FROM project_node_mappings WHERE project_id = ? AND node_id = ?",
    )
    .bind(&input.project_id)
    .bind(&input.node_id)
    .fetch_optional(db)
    .await
    .map_err(|e| e.to_string())?;

    let id = match existing {
        Some(m) => {
            query(
                r#"UPDATE project_node_mappings
                SET remote_working_dir = ?, sync_strategy = ?, remote_agent_connection_id = ?, updated_at = ?
                WHERE id = ?"#,
            )
            .bind(&working_dir)
            .bind(&sync_strategy)
            .bind(&input.remote_agent_connection_id)
            .bind(&now)
            .bind(&m.id)
            .execute(db)
            .await
            .map_err(|e| e.to_string())?;
            m.id
        }
        None => {
            let new_id = Uuid::new_v4().to_string();
            query(
                r#"INSERT INTO project_node_mappings (
                    id, project_id, node_id, remote_working_dir, sync_strategy,
                    remote_agent_connection_id, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"#,
            )
            .bind(&new_id)
            .bind(&input.project_id)
            .bind(&input.node_id)
            .bind(&working_dir)
            .bind(&sync_strategy)
            .bind(&input.remote_agent_connection_id)
            .bind(&now)
            .bind(&now)
            .execute(db)
            .await
            .map_err(|e| e.to_string())?;
            new_id
        }
    };

    query_as::<_, ProjectNodeMapping>("SELECT * FROM project_node_mappings WHERE id = ?")
        .bind(&id)
        .fetch_one(db)
        .await
        .map_err(|e| e.to_string())
}

pub async fn delete_project_node_mapping(db: &Db, id: &str) -> Result<(), String> {
    query("DELETE FROM project_node_mappings WHERE id = ?")
        .bind(id)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn get_local_worker_capabilities(db: &Db) -> Result<WorkerCapabilities, String> {
    let connections = query_as::<_, AgentConnection>(
        "SELECT * FROM agent_connections ORDER BY is_default DESC, name COLLATE NOCASE ASC",
    )
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())?;

    let agents = connections
        .into_iter()
        .map(|c| RemoteAgentSummary {
            id: c.id,
            name: c.name,
            transport: c.transport,
            is_default: c.is_default,
        })
        .collect();

    let git_available = std::process::Command::new("git")
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false);

    let environment_id = get_or_create_environment_id(db).await?;

    Ok(WorkerCapabilities {
        environment_id: Some(environment_id),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        git_available,
        agents,
    })
}

pub async fn get_coordinator_advertise_url(db: &Db) -> Option<String> {
    let raw = crate::service::get_app_setting(db, COORDINATOR_ADVERTISE_URL_KEY).await?;
    let clean = normalize_node_url(&raw);
    if clean.is_empty() {
        None
    } else {
        Some(clean)
    }
}

pub async fn set_coordinator_advertise_url(
    db: &Db,
    url: Option<String>,
) -> Result<Option<String>, String> {
    let trimmed = url.as_deref().map(normalize_node_url).unwrap_or_default();
    if trimmed.is_empty() {
        query("DELETE FROM app_settings WHERE key = ?")
            .bind(COORDINATOR_ADVERTISE_URL_KEY)
            .execute(db)
            .await
            .map_err(|e| e.to_string())?;
        return Ok(None);
    }
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return Err(
            "Coordinator Advertise URL must start with http:// or https://".to_string(),
        );
    }
    crate::service::set_app_setting(db, COORDINATOR_ADVERTISE_URL_KEY, &trimmed).await?;
    Ok(Some(trimmed))
}

pub async fn resolve_coordinator_advertise_url(db: &Db) -> Option<String> {
    if let Some(url) = get_coordinator_advertise_url(db).await {
        return Some(url);
    }
    std::env::var("HELIX_COORDINATOR_ADVERTISE_URL")
        .ok()
        .map(|s| normalize_node_url(&s))
        .filter(|s| !s.is_empty())
}
