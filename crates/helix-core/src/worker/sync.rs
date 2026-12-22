use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::{query, query_as};
use uuid::Uuid;

use crate::db::Db;
use crate::events::EventSink;
use crate::models::AgentConnection;
use crate::secrets::SecretStore;
use crate::service;
use crate::theme_ai::CustomThemeRecord;
use crate::ui_preferences::{
    get_ui_appearance, get_ui_settings, save_ui_appearance, save_ui_settings, UiAppearanceSettings,
    UiSettings,
};
use crate::worker::SshTunnelManager;
use crate::worker_nodes::{
    self, get_worker_node, get_worker_node_token, WORKER_KIND_REMOTE_HELIX, WORKER_KIND_SSH_REMOTE,
};

pub const WORKER_SETTINGS_SYNC_SCHEMA_VERSION: u32 = 1;
pub const SYNCED_DEFAULT_AGENT_PREFS_KEY: &str = "synced_default_agent_preferences_v1";

const MAX_SYNCED_CONFIG_OPTIONS: usize = 32;
const MAX_SYNCED_CONFIG_KEY_LEN: usize = 64;
const MAX_SYNCED_CONFIG_VALUE_LEN: usize = 256;

/// Substrings that indicate a config option key may hold a secret or local-only path
/// and must never be exported or applied during cross-machine settings sync.
const FORBIDDEN_CONFIG_KEY_SUBSTRINGS: [&str; 17] = [
    "secret",
    "token",
    "password",
    "passwd",
    "apikey",
    "api_key",
    "auth",
    "cookie",
    "credential",
    "private",
    "path",
    "dir",
    "cwd",
    "bin",
    "command",
    "executable",
    "env",
];

fn default_true() -> bool {
    true
}

fn default_schema_version() -> u32 {
    WORKER_SETTINGS_SYNC_SCHEMA_VERSION
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct WorkerSettingsSyncOptions {
    #[serde(default = "default_true")]
    pub include_ui_settings: bool,
    #[serde(default = "default_true")]
    pub include_appearance: bool,
    #[serde(default = "default_true")]
    pub include_custom_themes: bool,
    #[serde(default = "default_true")]
    pub include_feature_flags: bool,
    #[serde(default = "default_true")]
    pub include_default_agent_preferences: bool,
}

impl Default for WorkerSettingsSyncOptions {
    fn default() -> Self {
        Self {
            include_ui_settings: true,
            include_appearance: true,
            include_custom_themes: true,
            include_feature_flags: true,
            include_default_agent_preferences: true,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct WorkerSyncedFeatureFlags {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agent_skills_catalog_injection_enabled: Option<bool>,
}

/// Safe, portable default agent / model / provider preferences.
/// Explicitly excludes local binary paths, working directories, env vars, headers, and secrets.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct WorkerDefaultAgentPreferences {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_agent_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_agent_transport: Option<String>,
    #[serde(default)]
    pub default_config_options: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WorkerSettingsSyncPayload {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ui_settings: Option<UiSettings>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ui_appearance: Option<UiAppearanceSettings>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_themes: Option<Vec<CustomThemeRecord>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub feature_flags: Option<WorkerSyncedFeatureFlags>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_agent_preferences: Option<WorkerDefaultAgentPreferences>,
    #[serde(default)]
    pub exported_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkerSettingsSyncResult {
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node_name: Option<String>,
    #[serde(default)]
    pub applied_domains: Vec<String>,
    #[serde(default)]
    pub warnings: Vec<String>,
    pub synced_at: String,
}

fn is_forbidden_config_key(key: &str) -> bool {
    let lower = key.to_ascii_lowercase();
    FORBIDDEN_CONFIG_KEY_SUBSTRINGS
        .iter()
        .any(|needle| lower.contains(needle))
}

fn looks_like_local_path(val: &str) -> bool {
    let trimmed = val.trim();
    trimmed.starts_with('/')
        || trimmed.starts_with("~/")
        || trimmed.starts_with("~\\")
        || trimmed.starts_with("\\\\")
        || (trimmed.len() >= 3
            && trimmed.as_bytes()[0].is_ascii_alphabetic()
            && trimmed.as_bytes()[1] == b':'
            && (trimmed.as_bytes()[2] == b'\\' || trimmed.as_bytes()[2] == b'/'))
}

/// Filter and sanitize ACP default config options so only portable model/provider/mode choices
/// are synchronized across machines (excluding secrets and local filesystem paths).
pub fn sanitize_synced_config_options(raw: &HashMap<String, String>) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let mut keys: Vec<&String> = raw.keys().collect();
    keys.sort();

    for key in keys {
        if out.len() >= MAX_SYNCED_CONFIG_OPTIONS {
            break;
        }
        let clean_key = key.trim();
        if clean_key.is_empty()
            || clean_key.len() > MAX_SYNCED_CONFIG_KEY_LEN
            || is_forbidden_config_key(clean_key)
        {
            continue;
        }
        let Some(val) = raw.get(key) else {
            continue;
        };
        let clean_val = val.trim();
        if clean_val.is_empty()
            || clean_val.len() > MAX_SYNCED_CONFIG_VALUE_LEN
            || looks_like_local_path(clean_val)
        {
            continue;
        }
        out.insert(clean_key.to_string(), clean_val.to_string());
    }

    out
}

/// Build a safe, cross-machine settings sync payload from the coordinator's SQLite state.
/// Never includes secrets, auth tokens, paired devices, or local filesystem paths.
pub async fn build_worker_settings_sync_payload(
    db: &Db,
    options: &WorkerSettingsSyncOptions,
) -> Result<WorkerSettingsSyncPayload, String> {
    let ui_settings = if options.include_ui_settings {
        Some(get_ui_settings(db).await)
    } else {
        None
    };

    let ui_appearance = if options.include_appearance {
        Some(get_ui_appearance(db).await)
    } else {
        None
    };

    let custom_themes = if options.include_custom_themes {
        Some(service::get_custom_themes(db).await)
    } else {
        None
    };

    let feature_flags = if options.include_feature_flags {
        Some(WorkerSyncedFeatureFlags {
            agent_skills_catalog_injection_enabled: Some(
                service::get_agent_skills_catalog_injection_enabled(db).await,
            ),
        })
    } else {
        None
    };

    let default_agent_preferences = if options.include_default_agent_preferences {
        let default_agent = query_as::<_, AgentConnection>(
            "SELECT * FROM agent_connections ORDER BY is_default DESC, created_at ASC LIMIT 1",
        )
        .fetch_optional(db)
        .await
        .map_err(|e| e.to_string())?;

        default_agent.map(|agent| {
            let parsed_opts = serde_json::from_str::<HashMap<String, String>>(
                &agent.default_config_options,
            )
            .unwrap_or_default();
            WorkerDefaultAgentPreferences {
                default_agent_name: Some(agent.name),
                default_agent_transport: Some(agent.transport),
                default_config_options: sanitize_synced_config_options(&parsed_opts),
            }
        })
    } else {
        None
    };

    Ok(WorkerSettingsSyncPayload {
        schema_version: WORKER_SETTINGS_SYNC_SCHEMA_VERSION,
        ui_settings,
        ui_appearance,
        custom_themes,
        feature_flags,
        default_agent_preferences,
        exported_at: Utc::now().to_rfc3339(),
    })
}

pub async fn get_synced_default_agent_preferences(
    db: &Db,
) -> Option<WorkerDefaultAgentPreferences> {
    let raw = service::get_app_setting(db, SYNCED_DEFAULT_AGENT_PREFS_KEY).await?;
    serde_json::from_str::<WorkerDefaultAgentPreferences>(&raw).ok()
}

/// Apply a sanitized cross-machine settings sync payload onto this `helix-server` instance.
pub async fn apply_worker_settings_sync_payload(
    db: &Db,
    payload: WorkerSettingsSyncPayload,
    event_sink: Option<&Arc<dyn EventSink>>,
) -> Result<WorkerSettingsSyncResult, String> {
    if payload.schema_version == 0 || payload.schema_version > WORKER_SETTINGS_SYNC_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported worker settings sync schemaVersion '{}' (supported: 1..={})",
            payload.schema_version, WORKER_SETTINGS_SYNC_SCHEMA_VERSION
        ));
    }

    let mut applied_domains = Vec::new();
    let mut warnings = Vec::new();

    if let Some(settings) = payload.ui_settings {
        save_ui_settings(db, settings, event_sink).await?;
        applied_domains.push("uiSettings".to_string());
    }

    if let Some(appearance) = payload.ui_appearance {
        save_ui_appearance(db, appearance, event_sink).await?;
        applied_domains.push("uiAppearance".to_string());
    }

    if let Some(themes) = payload.custom_themes {
        service::save_custom_themes(db, themes, event_sink).await?;
        applied_domains.push("customThemes".to_string());
    }

    if let Some(flags) = payload.feature_flags {
        let mut applied_flag = false;
        if let Some(enabled) = flags.agent_skills_catalog_injection_enabled {
            service::set_agent_skills_catalog_injection_enabled(db, enabled).await?;
            applied_flag = true;
        }
        if applied_flag {
            applied_domains.push("featureFlags".to_string());
        }
    }

    if let Some(agent_prefs) = payload.default_agent_preferences {
        let sanitized_prefs = WorkerDefaultAgentPreferences {
            default_agent_name: agent_prefs
                .default_agent_name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.chars().take(128).collect()),
            default_agent_transport: agent_prefs
                .default_agent_transport
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.chars().take(32).collect()),
            default_config_options: sanitize_synced_config_options(
                &agent_prefs.default_config_options,
            ),
        };

        let serialized = serde_json::to_string(&sanitized_prefs).map_err(|e| e.to_string())?;
        service::set_app_setting(db, SYNCED_DEFAULT_AGENT_PREFS_KEY, &serialized).await?;

        // If a local agent matches by name (case-insensitive), merge portable default_config_options
        // onto it without touching its local command/workingDir/secrets.
        if let Some(ref target_name) = sanitized_prefs.default_agent_name {
            let local_agents = query_as::<_, AgentConnection>(
                "SELECT * FROM agent_connections ORDER BY is_default DESC, created_at ASC",
            )
            .fetch_all(db)
            .await
            .map_err(|e| e.to_string())?;

            if let Some(matched) = local_agents
                .iter()
                .find(|a| a.name.eq_ignore_ascii_case(target_name))
            {
                if !sanitized_prefs.default_config_options.is_empty() {
                    let mut merged = serde_json::from_str::<HashMap<String, String>>(
                        &matched.default_config_options,
                    )
                    .unwrap_or_default();
                    for (k, v) in &sanitized_prefs.default_config_options {
                        merged.insert(k.clone(), v.clone());
                    }
                    let merged_json =
                        serde_json::to_string(&merged).map_err(|e| e.to_string())?;
                    query("UPDATE agent_connections SET default_config_options = ? WHERE id = ?")
                        .bind(&merged_json)
                        .bind(&matched.id)
                        .execute(db)
                        .await
                        .map_err(|e| e.to_string())?;
                }
            } else {
                warnings.push(format!(
                    "No local agent matching '{}' found on worker; saved portable default agent preferences without modifying local agent connections.",
                    target_name
                ));
            }
        }

        applied_domains.push("defaultAgentPreferences".to_string());
    }

    Ok(WorkerSettingsSyncResult {
        ok: true,
        node_id: None,
        node_name: None,
        applied_domains,
        warnings,
        synced_at: Utc::now().to_rfc3339(),
    })
}

/// Push the coordinator's safe settings payload to a target `worker_node` (`remote_helix` or `ssh_remote`)
/// via `POST /api/worker/sync-settings`.
pub async fn push_settings_to_worker_node(
    db: &Db,
    secret_store: &SecretStore,
    ssh_manager: &SshTunnelManager,
    node_id: &str,
    options: Option<WorkerSettingsSyncOptions>,
) -> Result<WorkerSettingsSyncResult, String> {
    let node = get_worker_node(db, node_id).await?;
    let opts = options.unwrap_or_default();
    let payload = build_worker_settings_sync_payload(db, &opts).await?;

    if node.kind == WORKER_KIND_SSH_REMOTE {
        let cfg = crate::worker::SshWorkerConfig::from_json(&node.config_json)?;
        let stored_token = get_worker_node_token(db, secret_store, node_id).await?;
        let tunnel_key = format!("sync-settings-{}-{}", node.id, Uuid::new_v4());
        let handle = ssh_manager
            .ensure_tunnel(&tunnel_key, &cfg, stored_token, node.device_id.clone())
            .await?;

        let res = push_settings_to_http_endpoint(
            &node,
            &handle.base_url,
            Some(handle.token.as_str()),
            Some(handle.device_id.as_str()),
            &payload,
        )
        .await;
        let _ = ssh_manager.close_tunnel(&tunnel_key).await;
        return res;
    }

    if node.kind != WORKER_KIND_REMOTE_HELIX {
        return Err(format!(
            "Settings sync is only supported for '{}' and '{}' worker nodes (node '{}' has kind '{}')",
            WORKER_KIND_REMOTE_HELIX, WORKER_KIND_SSH_REMOTE, node.name, node.kind
        ));
    }

    let token = get_worker_node_token(db, secret_store, node_id).await?;
    if token.as_deref().map(str::trim).unwrap_or("").is_empty() {
        return Err(format!(
            "Worker node '{}' has no auth token configured — pair it first before syncing settings.",
            node.name
        ));
    }

    push_settings_to_http_endpoint(
        &node,
        &node.url,
        token.as_deref(),
        node.device_id.as_deref(),
        &payload,
    )
    .await
}

async fn push_settings_to_http_endpoint(
    node: &worker_nodes::WorkerNode,
    base_url: &str,
    token: Option<&str>,
    device_id: Option<&str>,
    payload: &WorkerSettingsSyncPayload,
) -> Result<WorkerSettingsSyncResult, String> {
    let clean_base = base_url.trim().trim_end_matches('/');
    if clean_base.is_empty() {
        return Err(format!("Worker node '{}' has an empty URL", node.name));
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {}", e))?;

    let endpoint = format!("{}/api/worker/sync-settings", clean_base);
    let mut req = client.post(&endpoint).json(payload);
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
            "Worker node '{}' rejected settings sync (HTTP {}): {}",
            node.name, status, detail
        ));
    }

    let mut result = resp
        .json::<WorkerSettingsSyncResult>()
        .await
        .map_err(|e| format!("Invalid settings sync response from '{}': {}", node.name, e))?;
    result.node_id = Some(node.id.clone());
    result.node_name = Some(node.name.clone());
    Ok(result)
}
