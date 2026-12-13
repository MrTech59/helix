pub mod hindsight;
pub mod local;
pub mod mcp;

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use async_trait::async_trait;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::{query, query_as};

use crate::db::Db;
use hindsight::HindsightMemoryProvider;
use local::LocalSqliteMemoryProvider;

pub const MEMORY_CONFIG_KEY: &str = "memory_config";

static MEMORY_VERSION: AtomicU64 = AtomicU64::new(0);

pub fn current_memory_version() -> u64 {
    MEMORY_VERSION.load(Ordering::SeqCst)
}

pub fn bump_memory_version() -> u64 {
    MEMORY_VERSION.fetch_add(1, Ordering::SeqCst) + 1
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MemoryScope {
    pub scope: String,
    #[serde(default)]
    pub project_id: Option<String>,
    #[serde(default)]
    pub bank_id: Option<String>,
}

impl MemoryScope {
    pub fn global() -> Self {
        Self {
            scope: "global".to_string(),
            project_id: None,
            bank_id: None,
        }
    }

    pub fn project(project_id: impl Into<String>, bank_id: Option<String>) -> Self {
        Self {
            scope: "project".to_string(),
            project_id: Some(project_id.into()),
            bank_id,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HindsightBank {
    pub bank_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MemoryItem {
    pub id: String,
    pub scope: String,
    pub project_id: Option<String>,
    pub content: String,
    pub tags: Vec<String>,
    pub source: String,
    pub pinned: bool,
    pub score: Option<f64>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MemoryCapabilities {
    pub supports_reflect: bool,
    pub supports_graph: bool,
    pub supports_list: bool,
    pub supports_forget: bool,
    pub supports_clear: bool,
    pub supports_pin: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MemoryHealth {
    pub ok: bool,
    pub provider: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MemoryReflectResult {
    pub text: String,
    pub based_on: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MemoryConfig {
    pub provider: String,
    pub retrieval_mode: String,
    pub auto_retain: bool,
    pub max_recall_items: usize,
    pub hindsight_base_url: String,
    pub hindsight_api_key: String,
    pub hindsight_default_bank: String,
}

impl Default for MemoryConfig {
    fn default() -> Self {
        Self {
            provider: "local".to_string(),
            retrieval_mode: "mcp".to_string(),
            auto_retain: false,
            max_recall_items: 5,
            hindsight_base_url: "http://localhost:8888".to_string(),
            hindsight_api_key: String::new(),
            hindsight_default_bank: "helix-global".to_string(),
        }
    }
}

#[async_trait]
pub trait MemoryProvider: Send + Sync {
    fn id(&self) -> &'static str;
    fn name(&self) -> &'static str;
    fn capabilities(&self) -> MemoryCapabilities;
    async fn health_check(&self) -> MemoryHealth;

    async fn retain(
        &self,
        scope: &MemoryScope,
        content: String,
        tags: Vec<String>,
        source: String,
        pinned: bool,
    ) -> Result<MemoryItem, String>;

    async fn recall(
        &self,
        scope: &MemoryScope,
        query: &str,
        limit: usize,
    ) -> Result<Vec<MemoryItem>, String>;

    async fn reflect(
        &self,
        scope: &MemoryScope,
        query: &str,
    ) -> Result<MemoryReflectResult, String>;

    async fn list(
        &self,
        scope: &MemoryScope,
        query: Option<&str>,
        limit: usize,
    ) -> Result<Vec<MemoryItem>, String>;

    async fn set_pinned(&self, id: &str, pinned: bool) -> Result<MemoryItem, String>;

    async fn forget(&self, scope: &MemoryScope, id: &str) -> Result<(), String>;

    async fn clear(&self, scope: &MemoryScope) -> Result<usize, String>;
}

pub async fn load_memory_config(db: &Db) -> MemoryConfig {
    let row: Option<(String,)> =
        query_as("SELECT value FROM app_settings WHERE key = ?")
            .bind(MEMORY_CONFIG_KEY)
            .fetch_optional(db)
            .await
            .ok()
            .flatten();

    match row.and_then(|(raw,)| serde_json::from_str::<MemoryConfig>(&raw).ok()) {
        Some(cfg) => cfg,
        None => MemoryConfig::default(),
    }
}

pub async fn save_memory_config(db: &Db, cfg: &MemoryConfig) -> Result<MemoryConfig, String> {
    let json = serde_json::to_string(cfg).map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();
    query(
        "INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    )
    .bind(MEMORY_CONFIG_KEY)
    .bind(&json)
    .bind(&now)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;
    Ok(cfg.clone())
}

pub fn resolve_provider(
    db: Db,
    cfg: &MemoryConfig,
    project_override: Option<&str>,
) -> Option<Arc<dyn MemoryProvider>> {
    let effective = project_override
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(cfg.provider.as_str());

    match effective {
        "none" | "disabled" => None,
        "hindsight" => Some(Arc::new(HindsightMemoryProvider::new(cfg.clone()))),
        _ => Some(Arc::new(LocalSqliteMemoryProvider::new(db))),
    }
}
