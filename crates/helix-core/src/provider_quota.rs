use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use chrono::{DateTime, TimeZone, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::Mutex as TokioMutex;

use crate::models::AgentConnection;

pub const DEFAULT_CACHE_TTL_SECS: u64 = 120;
pub const INITIAL_BACKOFF_SECS: u64 = 60;
pub const MAX_BACKOFF_SECS: u64 = 1800;
const HTTP_TIMEOUT_SECS: u64 = 6;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum ProviderQuotaKind {
    Claude,
    Codex,
    Gemini,
    Antigravity,
}

impl ProviderQuotaKind {
    pub fn all() -> &'static [ProviderQuotaKind] {
        &[
            ProviderQuotaKind::Claude,
            ProviderQuotaKind::Codex,
            ProviderQuotaKind::Gemini,
            ProviderQuotaKind::Antigravity,
        ]
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
            Self::Gemini => "gemini",
            Self::Antigravity => "antigravity",
        }
    }

    pub fn label(&self) -> &'static str {
        match self {
            Self::Claude => "Claude",
            Self::Codex => "Codex",
            Self::Gemini => "Gemini",
            Self::Antigravity => "Antigravity",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "claude" | "claude_code" | "claude-code" | "anthropic" => Some(Self::Claude),
            "codex" | "openai" | "openai_codex" | "chatgpt" => Some(Self::Codex),
            "gemini" | "gemini_cli" | "gemini-cli" | "google" => Some(Self::Gemini),
            "antigravity" | "agy" => Some(Self::Antigravity),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum QuotaStatus {
    Ok,
    Warning,
    Exhausted,
    RateLimited,
    Unavailable,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct QuotaWindow {
    pub id: String,
    pub label: String,
    pub used_percent: f64,
    pub remaining_percent: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resets_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reset_in_seconds: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub limit: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub remaining: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderQuotaSnapshot {
    pub provider: ProviderQuotaKind,
    pub label: String,
    pub status: QuotaStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plan: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account_label: Option<String>,
    pub source: String,
    #[serde(default)]
    pub windows: Vec<QuotaWindow>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub primary_used_percent: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub primary_remaining_percent: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub primary_resets_at: Option<String>,
    pub fetched_at: String,
    #[serde(default)]
    pub cached: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub backoff_until: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderQuotaReport {
    pub providers: Vec<ProviderQuotaSnapshot>,
    pub updated_at: String,
}

#[derive(Debug, Clone)]
pub struct ProviderQuotaConfig {
    pub home_dir: Option<PathBuf>,
    pub cache_ttl: Duration,
    pub initial_backoff: Duration,
    pub max_backoff: Duration,
    pub claude_endpoint: Option<String>,
    pub codex_endpoint: Option<String>,
    pub gemini_endpoint: Option<String>,
    pub antigravity_endpoint: Option<String>,
    pub snapshot_override_file: Option<PathBuf>,
}

impl Default for ProviderQuotaConfig {
    fn default() -> Self {
        let home_dir = std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .filter(|v| !v.is_empty())
            .map(PathBuf::from);
        Self {
            home_dir,
            cache_ttl: Duration::from_secs(DEFAULT_CACHE_TTL_SECS),
            initial_backoff: Duration::from_secs(INITIAL_BACKOFF_SECS),
            max_backoff: Duration::from_secs(MAX_BACKOFF_SECS),
            claude_endpoint: std::env::var("HELIX_CLAUDE_QUOTA_URL")
                .ok()
                .filter(|s| !s.trim().is_empty()),
            codex_endpoint: std::env::var("HELIX_CODEX_QUOTA_URL")
                .ok()
                .filter(|s| !s.trim().is_empty()),
            gemini_endpoint: std::env::var("HELIX_GEMINI_QUOTA_URL")
                .ok()
                .filter(|s| !s.trim().is_empty()),
            antigravity_endpoint: std::env::var("HELIX_ANTIGRAVITY_QUOTA_URL")
                .ok()
                .filter(|s| !s.trim().is_empty()),
            snapshot_override_file: std::env::var("HELIX_PROVIDER_QUOTA_FILE")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .map(PathBuf::from),
        }
    }
}

#[derive(Debug, Clone)]
struct CacheEntry {
    snapshot: ProviderQuotaSnapshot,
    fetched_at: DateTime<Utc>,
    backoff_until: Option<DateTime<Utc>>,
    consecutive_failures: u32,
}

pub struct ProviderQuotaService {
    config: ProviderQuotaConfig,
    http: reqwest::Client,
    cache: Arc<TokioMutex<HashMap<ProviderQuotaKind, CacheEntry>>>,
}

impl Default for ProviderQuotaService {
    fn default() -> Self {
        Self::new(ProviderQuotaConfig::default())
    }
}

impl ProviderQuotaService {
    pub fn new(config: ProviderQuotaConfig) -> Self {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(HTTP_TIMEOUT_SECS))
            .user_agent("helix-acp/quota-inspector")
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            config,
            http,
            cache: Arc::new(TokioMutex::new(HashMap::new())),
        }
    }

    pub async fn get_report(
        &self,
        force_refresh: bool,
        provider_filter: Option<ProviderQuotaKind>,
    ) -> ProviderQuotaReport {
        let now = Utc::now();

        if let Some(override_snapshots) = self.load_override_file(now) {
            let providers = override_snapshots
                .into_iter()
                .filter(|s| provider_filter.map(|p| p == s.provider).unwrap_or(true))
                .collect();
            return ProviderQuotaReport {
                providers,
                updated_at: now.to_rfc3339(),
            };
        }

        let kinds: Vec<ProviderQuotaKind> = match provider_filter {
            Some(p) => vec![p],
            None => ProviderQuotaKind::all().to_vec(),
        };

        let mut providers = Vec::with_capacity(kinds.len());
        for kind in kinds {
            let snap = self.get_provider_snapshot(kind, force_refresh).await;
            providers.push(snap);
        }

        ProviderQuotaReport {
            providers,
            updated_at: Utc::now().to_rfc3339(),
        }
    }

    pub async fn get_provider_snapshot(
        &self,
        provider: ProviderQuotaKind,
        force_refresh: bool,
    ) -> ProviderQuotaSnapshot {
        let now = Utc::now();

        if let Some(override_snapshots) = self.load_override_file(now) {
            if let Some(snap) = override_snapshots.into_iter().find(|s| s.provider == provider) {
                return snap;
            }
        }

        // Check cache & backoff state.
        let cached_entry = {
            let guard = self.cache.lock().await;
            guard.get(&provider).cloned()
        };

        if let Some(entry) = &cached_entry {
            // Respect active rate-limit/error backoff even when cache TTL elapsed.
            if let Some(backoff_until) = entry.backoff_until {
                if now < backoff_until {
                    let mut snap = entry.snapshot.clone();
                    snap.cached = true;
                    snap.backoff_until = Some(backoff_until.to_rfc3339());
                    refresh_window_countdowns(&mut snap, now);
                    return snap;
                }
            }

            if !force_refresh {
                let age = now
                    .signed_duration_since(entry.fetched_at)
                    .to_std()
                    .unwrap_or_default();
                if age < self.config.cache_ttl {
                    let mut snap = entry.snapshot.clone();
                    snap.cached = true;
                    refresh_window_countdowns(&mut snap, now);
                    return snap;
                }
            }
        }

        let prev_failures = cached_entry
            .as_ref()
            .map(|e| e.consecutive_failures)
            .unwrap_or(0);

        match self.fetch_provider(provider, now).await {
            FetchOutcome::Success(mut snapshot) => {
                snapshot.cached = false;
                snapshot.backoff_until = None;
                finalize_snapshot(&mut snapshot, now);
                let mut guard = self.cache.lock().await;
                guard.insert(
                    provider,
                    CacheEntry {
                        snapshot: snapshot.clone(),
                        fetched_at: now,
                        backoff_until: None,
                        consecutive_failures: 0,
                    },
                );
                snapshot
            }
            FetchOutcome::Unavailable(reason) => {
                let snapshot = unavailable_snapshot(provider, reason, now);
                let mut guard = self.cache.lock().await;
                guard.insert(
                    provider,
                    CacheEntry {
                        snapshot: snapshot.clone(),
                        fetched_at: now,
                        backoff_until: None,
                        consecutive_failures: 0,
                    },
                );
                snapshot
            }
            FetchOutcome::RateLimited {
                retry_after_secs,
                message,
            } => {
                let failures = prev_failures.saturating_add(1);
                let backoff_secs = retry_after_secs
                    .unwrap_or_else(|| compute_backoff_secs(&self.config, failures));
                let backoff_until = now + chrono::Duration::seconds(backoff_secs as i64);

                let mut snapshot = if let Some(prev) = cached_entry
                    .as_ref()
                    .filter(|e| !e.snapshot.windows.is_empty())
                {
                    let mut s = prev.snapshot.clone();
                    s.cached = true;
                    s.status = QuotaStatus::RateLimited;
                    s.error = Some(message);
                    s.backoff_until = Some(backoff_until.to_rfc3339());
                    refresh_window_countdowns(&mut s, now);
                    s
                } else {
                    ProviderQuotaSnapshot {
                        provider,
                        label: provider.label().to_string(),
                        status: QuotaStatus::RateLimited,
                        plan: None,
                        account_label: None,
                        source: "rate_limited".to_string(),
                        windows: Vec::new(),
                        primary_used_percent: None,
                        primary_remaining_percent: None,
                        primary_resets_at: Some(backoff_until.to_rfc3339()),
                        fetched_at: now.to_rfc3339(),
                        cached: false,
                        backoff_until: Some(backoff_until.to_rfc3339()),
                        error: Some(message),
                    }
                };

                let mut guard = self.cache.lock().await;
                guard.insert(
                    provider,
                    CacheEntry {
                        snapshot: snapshot.clone(),
                        fetched_at: now,
                        backoff_until: Some(backoff_until),
                        consecutive_failures: failures,
                    },
                );
                snapshot.backoff_until = Some(backoff_until.to_rfc3339());
                snapshot
            }
            FetchOutcome::TransientError(message) => {
                let failures = prev_failures.saturating_add(1);
                let backoff_secs = compute_backoff_secs(&self.config, failures);
                let backoff_until = now + chrono::Duration::seconds(backoff_secs as i64);

                let snapshot = if let Some(prev) = cached_entry
                    .as_ref()
                    .filter(|e| !e.snapshot.windows.is_empty())
                {
                    let mut s = prev.snapshot.clone();
                    s.cached = true;
                    s.error = Some(message);
                    s.backoff_until = Some(backoff_until.to_rfc3339());
                    refresh_window_countdowns(&mut s, now);
                    s
                } else {
                    ProviderQuotaSnapshot {
                        provider,
                        label: provider.label().to_string(),
                        status: QuotaStatus::Error,
                        plan: None,
                        account_label: None,
                        source: "error".to_string(),
                        windows: Vec::new(),
                        primary_used_percent: None,
                        primary_remaining_percent: None,
                        primary_resets_at: None,
                        fetched_at: now.to_rfc3339(),
                        cached: false,
                        backoff_until: Some(backoff_until.to_rfc3339()),
                        error: Some(message),
                    }
                };

                let mut guard = self.cache.lock().await;
                guard.insert(
                    provider,
                    CacheEntry {
                        snapshot: snapshot.clone(),
                        fetched_at: now,
                        backoff_until: Some(backoff_until),
                        consecutive_failures: failures,
                    },
                );
                snapshot
            }
        }
    }

    fn load_override_file(&self, now: DateTime<Utc>) -> Option<Vec<ProviderQuotaSnapshot>> {
        let path = self.config.snapshot_override_file.as_ref()?;
        let raw = std::fs::read_to_string(path).ok()?;
        let parsed: Value = serde_json::from_str(&raw).ok()?;
        let items = if let Some(arr) = parsed.as_array() {
            arr.clone()
        } else if let Some(arr) = parsed.get("providers").and_then(|v| v.as_array()) {
            arr.clone()
        } else {
            return None;
        };

        let mut snapshots = Vec::new();
        for item in items {
            if let Ok(mut snap) = serde_json::from_value::<ProviderQuotaSnapshot>(item) {
                finalize_snapshot(&mut snap, now);
                snapshots.push(snap);
            }
        }
        Some(snapshots)
    }

    async fn fetch_provider(
        &self,
        provider: ProviderQuotaKind,
        now: DateTime<Utc>,
    ) -> FetchOutcome {
        match provider {
            ProviderQuotaKind::Claude => self.fetch_claude(now).await,
            ProviderQuotaKind::Codex => self.fetch_codex(now).await,
            ProviderQuotaKind::Gemini => self.fetch_gemini(now).await,
            ProviderQuotaKind::Antigravity => self.fetch_antigravity(now).await,
        }
    }

    async fn fetch_claude(&self, now: DateTime<Utc>) -> FetchOutcome {
        let (token, plan) = read_claude_credentials(self.config.home_dir.as_deref());
        let Some(token) = token else {
            return FetchOutcome::Unavailable(
                "No local Claude OAuth credentials (~/.claude/.credentials.json)".to_string(),
            );
        };

        let url = self
            .config
            .claude_endpoint
            .as_deref()
            .unwrap_or("https://api.anthropic.com/api/oauth/usage");

        let resp = match self
            .http
            .get(url)
            .bearer_auth(&token)
            .header("anthropic-beta", "oauth-2025-04-20")
            .header("Accept", "application/json")
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => return FetchOutcome::TransientError(format!("Claude quota request failed: {e}")),
        };

        let status = resp.status();
        let retry_after = parse_retry_after_header(resp.headers());
        let header_windows = parse_rate_limit_headers(resp.headers(), now);

        if status.as_u16() == 429 {
            return FetchOutcome::RateLimited {
                retry_after_secs: retry_after,
                message: "Claude quota API rate limited (HTTP 429)".to_string(),
            };
        }
        if status.as_u16() == 401 || status.as_u16() == 403 {
            return FetchOutcome::Unavailable(format!(
                "Claude OAuth token rejected (HTTP {})",
                status.as_u16()
            ));
        }
        if !status.is_success() {
            return FetchOutcome::TransientError(format!(
                "Claude quota API returned HTTP {}",
                status.as_u16()
            ));
        }

        let body: Value = match resp.json().await {
            Ok(v) => v,
            Err(e) => {
                return FetchOutcome::TransientError(format!(
                    "Failed to parse Claude quota JSON: {e}"
                ))
            }
        };

        let mut snap = parse_claude_usage_response(&body, plan, now);
        if snap.windows.is_empty() && !header_windows.is_empty() {
            snap.windows = header_windows;
        }
        FetchOutcome::Success(snap)
    }

    async fn fetch_codex(&self, now: DateTime<Utc>) -> FetchOutcome {
        // 1. If an explicit endpoint override is configured, query it directly.
        if let Some(url) = self.config.codex_endpoint.as_deref() {
            let (token, account_id) = read_codex_credentials(self.config.home_dir.as_deref());
            return self
                .fetch_codex_http(url, token.as_deref(), account_id.as_deref(), now)
                .await;
        }

        // 2. Prefer zero-network local session log inspection (~/.codex/sessions/**/*.jsonl).
        if let Some(home) = self.config.home_dir.as_deref() {
            if let Some(snap) = read_codex_quota_from_local_sessions(&home.join(".codex"), now) {
                return FetchOutcome::Success(snap);
            }
        }

        // 3. Fall back to ChatGPT/Codex usage endpoint if OAuth credentials exist.
        let (token, account_id) = read_codex_credentials(self.config.home_dir.as_deref());
        let Some(token) = token else {
            return FetchOutcome::Unavailable(
                "No local Codex credentials or session rate-limit logs (~/.codex)".to_string(),
            );
        };

        self.fetch_codex_http(
            "https://chatgpt.com/backend-api/wham/usage",
            Some(&token),
            account_id.as_deref(),
            now,
        )
        .await
    }

    async fn fetch_codex_http(
        &self,
        url: &str,
        token: Option<&str>,
        account_id: Option<&str>,
        now: DateTime<Utc>,
    ) -> FetchOutcome {
        let mut req = self.http.get(url).header("Accept", "application/json");
        if let Some(tok) = token {
            req = req.bearer_auth(tok);
        }
        if let Some(acct) = account_id {
            req = req.header("ChatGPT-Account-Id", acct);
        }

        let resp = match req.send().await {
            Ok(r) => r,
            Err(e) => return FetchOutcome::TransientError(format!("Codex quota request failed: {e}")),
        };

        let status = resp.status();
        let retry_after = parse_retry_after_header(resp.headers());
        if status.as_u16() == 429 {
            return FetchOutcome::RateLimited {
                retry_after_secs: retry_after,
                message: "Codex quota API rate limited (HTTP 429)".to_string(),
            };
        }
        if status.as_u16() == 401 || status.as_u16() == 403 {
            return FetchOutcome::Unavailable(format!(
                "Codex credentials rejected (HTTP {})",
                status.as_u16()
            ));
        }
        if !status.is_success() {
            return FetchOutcome::TransientError(format!(
                "Codex quota API returned HTTP {}",
                status.as_u16()
            ));
        }

        let body: Value = match resp.json().await {
            Ok(v) => v,
            Err(e) => {
                return FetchOutcome::TransientError(format!(
                    "Failed to parse Codex quota JSON: {e}"
                ))
            }
        };

        FetchOutcome::Success(parse_codex_usage_response(&body, now))
    }

    async fn fetch_gemini(&self, now: DateTime<Utc>) -> FetchOutcome {
        if let Some(url) = self.config.gemini_endpoint.as_deref() {
            let token = read_gemini_oauth_token(self.config.home_dir.as_deref());
            return self.fetch_gemini_http(url, token.as_deref(), now).await;
        }

        if let Some(home) = self.config.home_dir.as_deref() {
            let local_cache = home.join(".gemini").join("quota_cache.json");
            if let Ok(raw) = std::fs::read_to_string(&local_cache) {
                if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                    let mut snap = parse_gemini_quota_response(&val, ProviderQuotaKind::Gemini, now);
                    snap.source = "local_cache".to_string();
                    if !snap.windows.is_empty() {
                        return FetchOutcome::Success(snap);
                    }
                }
            }
        }

        let Some(token) = read_gemini_oauth_token(self.config.home_dir.as_deref()) else {
            return FetchOutcome::Unavailable(
                "No local Gemini OAuth credentials (~/.gemini/oauth_creds.json)".to_string(),
            );
        };

        self.fetch_gemini_http(
            "https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota",
            Some(&token),
            now,
        )
        .await
    }

    async fn fetch_gemini_http(
        &self,
        url: &str,
        token: Option<&str>,
        now: DateTime<Utc>,
    ) -> FetchOutcome {
        let mut req = self
            .http
            .post(url)
            .header("Accept", "application/json")
            .json(&serde_json::json!({}));
        if let Some(tok) = token {
            req = req.bearer_auth(tok);
        }

        let resp = match req.send().await {
            Ok(r) => r,
            Err(e) => return FetchOutcome::TransientError(format!("Gemini quota request failed: {e}")),
        };

        let status = resp.status();
        let retry_after = parse_retry_after_header(resp.headers());
        if status.as_u16() == 429 {
            return FetchOutcome::RateLimited {
                retry_after_secs: retry_after,
                message: "Gemini quota API rate limited (HTTP 429)".to_string(),
            };
        }
        if status.as_u16() == 401 || status.as_u16() == 403 {
            return FetchOutcome::Unavailable(format!(
                "Gemini OAuth token rejected (HTTP {})",
                status.as_u16()
            ));
        }
        if !status.is_success() {
            return FetchOutcome::TransientError(format!(
                "Gemini quota API returned HTTP {}",
                status.as_u16()
            ));
        }

        let body: Value = match resp.json().await {
            Ok(v) => v,
            Err(e) => {
                return FetchOutcome::TransientError(format!(
                    "Failed to parse Gemini quota JSON: {e}"
                ))
            }
        };

        FetchOutcome::Success(parse_gemini_quota_response(&body, ProviderQuotaKind::Gemini, now))
    }

    async fn fetch_antigravity(&self, now: DateTime<Utc>) -> FetchOutcome {
        if let Some(url) = self.config.antigravity_endpoint.as_deref() {
            let resp = match self.http.get(url).header("Accept", "application/json").send().await {
                Ok(r) => r,
                Err(e) => {
                    return FetchOutcome::TransientError(format!(
                        "Antigravity quota request failed: {e}"
                    ))
                }
            };
            let status = resp.status();
            let retry_after = parse_retry_after_header(resp.headers());
            if status.as_u16() == 429 {
                return FetchOutcome::RateLimited {
                    retry_after_secs: retry_after,
                    message: "Antigravity quota API rate limited (HTTP 429)".to_string(),
                };
            }
            if !status.is_success() {
                return FetchOutcome::TransientError(format!(
                    "Antigravity quota API returned HTTP {}",
                    status.as_u16()
                ));
            }
            let body: Value = match resp.json().await {
                Ok(v) => v,
                Err(e) => {
                    return FetchOutcome::TransientError(format!(
                        "Failed to parse Antigravity quota JSON: {e}"
                    ))
                }
            };
            return FetchOutcome::Success(parse_gemini_quota_response(
                &body,
                ProviderQuotaKind::Antigravity,
                now,
            ));
        }

        if let Some(home) = self.config.home_dir.as_deref() {
            let candidates = [
                home.join(".gemini").join("antigravity").join("quota.json"),
                home.join(".antigravity").join("quota.json"),
            ];
            for path in candidates {
                if let Ok(raw) = std::fs::read_to_string(&path) {
                    if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                        let mut snap = parse_gemini_quota_response(
                            &val,
                            ProviderQuotaKind::Antigravity,
                            now,
                        );
                        snap.source = "local_cache".to_string();
                        if !snap.windows.is_empty() {
                            return FetchOutcome::Success(snap);
                        }
                    }
                }
            }
        }

        FetchOutcome::Unavailable(
            "No local Antigravity quota cache found (~/.antigravity/quota.json)".to_string(),
        )
    }
}

enum FetchOutcome {
    Success(ProviderQuotaSnapshot),
    Unavailable(String),
    RateLimited {
        retry_after_secs: Option<u64>,
        message: String,
    },
    TransientError(String),
}

pub fn compute_backoff_secs(config: &ProviderQuotaConfig, consecutive_failures: u32) -> u64 {
    let shift = consecutive_failures.saturating_sub(1).min(10);
    let base = config.initial_backoff.as_secs().max(1);
    let max = config.max_backoff.as_secs().max(base);
    base.saturating_mul(1u64 << shift).min(max)
}

pub fn detect_provider_for_agent(agent: &AgentConnection) -> Option<ProviderQuotaKind> {
    let mut haystack = agent.name.to_ascii_lowercase();
    if let Ok(cfg) = serde_json::from_str::<Value>(&agent.config) {
        if let Some(cmd) = cfg.get("command").and_then(|v| v.as_str()) {
            haystack.push(' ');
            haystack.push_str(&cmd.to_ascii_lowercase());
        }
        if let Some(args) = cfg.get("args").and_then(|v| v.as_array()) {
            for a in args {
                if let Some(s) = a.as_str() {
                    haystack.push(' ');
                    haystack.push_str(&s.to_ascii_lowercase());
                }
            }
        }
    }

    if haystack.contains("claude") || haystack.contains("anthropic") {
        Some(ProviderQuotaKind::Claude)
    } else if haystack.contains("codex") || haystack.contains("openai") {
        Some(ProviderQuotaKind::Codex)
    } else if haystack.contains("antigravity") || haystack.contains("agy") {
        Some(ProviderQuotaKind::Antigravity)
    } else if haystack.contains("gemini") {
        Some(ProviderQuotaKind::Gemini)
    } else {
        None
    }
}

pub fn parse_retry_after_header(headers: &reqwest::header::HeaderMap) -> Option<u64> {
    let val = headers.get(reqwest::header::RETRY_AFTER)?.to_str().ok()?.trim();
    if let Ok(secs) = val.parse::<u64>() {
        return Some(secs.clamp(1, MAX_BACKOFF_SECS));
    }
    if let Ok(dt) = DateTime::parse_from_rfc2822(val) {
        let diff = dt.with_timezone(&Utc).signed_duration_since(Utc::now()).num_seconds();
        if diff > 0 {
            return Some((diff as u64).min(MAX_BACKOFF_SECS));
        }
    }
    None
}

pub fn parse_rate_limit_headers(
    headers: &reqwest::header::HeaderMap,
    now: DateTime<Utc>,
) -> Vec<QuotaWindow> {
    let mut windows = Vec::new();
    let specs = [
        (
            "requests",
            "Requests",
            "anthropic-ratelimit-requests-limit",
            "anthropic-ratelimit-requests-remaining",
            "anthropic-ratelimit-requests-reset",
            "requests",
        ),
        (
            "tokens",
            "Tokens",
            "anthropic-ratelimit-tokens-limit",
            "anthropic-ratelimit-tokens-remaining",
            "anthropic-ratelimit-tokens-reset",
            "tokens",
        ),
        (
            "x_requests",
            "Requests",
            "x-ratelimit-limit-requests",
            "x-ratelimit-remaining-requests",
            "x-ratelimit-reset-requests",
            "requests",
        ),
        (
            "x_tokens",
            "Tokens",
            "x-ratelimit-limit-tokens",
            "x-ratelimit-remaining-tokens",
            "x-ratelimit-reset-tokens",
            "tokens",
        ),
    ];

    for (id, label, lim_h, rem_h, rst_h, unit) in specs {
        let limit = headers
            .get(lim_h)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.trim().parse::<u64>().ok());
        let remaining = headers
            .get(rem_h)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.trim().parse::<u64>().ok());
        if let (Some(limit), Some(remaining)) = (limit, remaining) {
            if limit == 0 {
                continue;
            }
            let remaining_pct = ((remaining as f64 / limit as f64) * 100.0).clamp(0.0, 100.0);
            let used_pct = (100.0 - remaining_pct).clamp(0.0, 100.0);
            let resets_at = headers
                .get(rst_h)
                .and_then(|v| v.to_str().ok())
                .and_then(normalize_timestamp);
            let reset_in_seconds = resets_at
                .as_deref()
                .and_then(|ts| compute_reset_in_seconds(ts, now));
            windows.push(QuotaWindow {
                id: id.to_string(),
                label: label.to_string(),
                used_percent: round1(used_pct),
                remaining_percent: round1(remaining_pct),
                resets_at,
                reset_in_seconds,
                limit: Some(limit),
                remaining: Some(remaining),
                unit: Some(unit.to_string()),
            });
        }
    }

    windows
}

pub fn parse_claude_usage_response(
    body: &Value,
    plan: Option<String>,
    now: DateTime<Utc>,
) -> ProviderQuotaSnapshot {
    let mut windows = Vec::new();
    let window_specs = [
        ("five_hour", "5-hour window"),
        ("seven_day", "7-day window"),
        ("seven_day_sonnet", "7-day Sonnet"),
        ("seven_day_opus", "7-day Opus"),
        ("seven_day_oauth_apps", "7-day OAuth"),
    ];

    for (key, label) in window_specs {
        if let Some(obj) = body.get(key).and_then(|v| v.as_object()) {
            if let Some(util) = obj.get("utilization").and_then(|v| v.as_f64()) {
                let used = util.clamp(0.0, 100.0);
                let remaining = (100.0 - used).clamp(0.0, 100.0);
                let resets_at = obj
                    .get("resets_at")
                    .and_then(|v| v.as_str())
                    .and_then(normalize_timestamp);
                let reset_in_seconds = resets_at
                    .as_deref()
                    .and_then(|ts| compute_reset_in_seconds(ts, now));
                windows.push(QuotaWindow {
                    id: key.to_string(),
                    label: label.to_string(),
                    used_percent: round1(used),
                    remaining_percent: round1(remaining),
                    resets_at,
                    reset_in_seconds,
                    limit: None,
                    remaining: None,
                    unit: Some("percent".to_string()),
                });
            }
        }
    }

    let mut snap = ProviderQuotaSnapshot {
        provider: ProviderQuotaKind::Claude,
        label: ProviderQuotaKind::Claude.label().to_string(),
        status: QuotaStatus::Ok,
        plan,
        account_label: None,
        source: "oauth_api".to_string(),
        windows,
        primary_used_percent: None,
        primary_remaining_percent: None,
        primary_resets_at: None,
        fetched_at: now.to_rfc3339(),
        cached: false,
        backoff_until: None,
        error: None,
    };
    finalize_snapshot(&mut snap, now);
    snap
}

pub fn parse_codex_usage_response(body: &Value, now: DateTime<Utc>) -> ProviderQuotaSnapshot {
    let mut windows = Vec::new();
    let plan = body
        .get("plan_type")
        .or_else(|| body.get("plan"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let rate_limit = body.get("rate_limit").unwrap_or(body);
    let specs = [
        ("primary_window", "primary", "Primary window"),
        ("secondary_window", "secondary", "Weekly window"),
    ];

    for (api_key, short_key, default_label) in specs {
        let obj = rate_limit
            .get(api_key)
            .or_else(|| rate_limit.get(short_key))
            .and_then(|v| v.as_object());
        if let Some(obj) = obj {
            if let Some(used_raw) = obj.get("used_percent").and_then(|v| v.as_f64()) {
                let used = used_raw.clamp(0.0, 100.0);
                let remaining = (100.0 - used).clamp(0.0, 100.0);
                let label = obj
                    .get("limit_window_seconds")
                    .and_then(|v| v.as_i64())
                    .or_else(|| {
                        obj.get("window_minutes")
                            .and_then(|v| v.as_i64())
                            .map(|m| m * 60)
                    })
                    .map(format_window_duration_label)
                    .unwrap_or_else(|| default_label.to_string());

                let resets_at = obj
                    .get("reset_at")
                    .or_else(|| obj.get("resets_at"))
                    .and_then(parse_json_timestamp);
                let reset_in_seconds = obj
                    .get("reset_after_seconds")
                    .and_then(|v| v.as_i64())
                    .or_else(|| {
                        resets_at
                            .as_deref()
                            .and_then(|ts| compute_reset_in_seconds(ts, now))
                    });
                let resets_at = resets_at.or_else(|| {
                    reset_in_seconds
                        .filter(|s| *s > 0)
                        .map(|s| (now + chrono::Duration::seconds(s)).to_rfc3339())
                });

                windows.push(QuotaWindow {
                    id: short_key.to_string(),
                    label,
                    used_percent: round1(used),
                    remaining_percent: round1(remaining),
                    resets_at,
                    reset_in_seconds,
                    limit: None,
                    remaining: None,
                    unit: Some("percent".to_string()),
                });
            }
        }
    }

    let mut snap = ProviderQuotaSnapshot {
        provider: ProviderQuotaKind::Codex,
        label: ProviderQuotaKind::Codex.label().to_string(),
        status: QuotaStatus::Ok,
        plan,
        account_label: None,
        source: "oauth_api".to_string(),
        windows,
        primary_used_percent: None,
        primary_remaining_percent: None,
        primary_resets_at: None,
        fetched_at: now.to_rfc3339(),
        cached: false,
        backoff_until: None,
        error: None,
    };
    finalize_snapshot(&mut snap, now);
    snap
}

pub fn parse_gemini_quota_response(
    body: &Value,
    provider: ProviderQuotaKind,
    now: DateTime<Utc>,
) -> ProviderQuotaSnapshot {
    let mut windows = Vec::new();
    let plan = body
        .get("plan")
        .or_else(|| body.get("tier"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    if let Some(buckets) = body.get("buckets").and_then(|v| v.as_array()) {
        for (idx, bucket) in buckets.iter().enumerate() {
            let Some(obj) = bucket.as_object() else {
                continue;
            };
            let remaining_pct = if let Some(frac) =
                obj.get("remainingFraction").and_then(|v| v.as_f64())
            {
                (frac * 100.0).clamp(0.0, 100.0)
            } else if let Some(pct) = obj.get("remainingPercent").and_then(|v| v.as_f64()) {
                pct.clamp(0.0, 100.0)
            } else if let Some(used) = obj.get("usedPercent").and_then(|v| v.as_f64()) {
                (100.0 - used).clamp(0.0, 100.0)
            } else {
                continue;
            };
            let used_pct = (100.0 - remaining_pct).clamp(0.0, 100.0);
            let model_id = obj
                .get("modelId")
                .or_else(|| obj.get("label"))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("Default quota");
            let resets_at = obj
                .get("resetTime")
                .or_else(|| obj.get("resetsAt"))
                .and_then(parse_json_timestamp);
            let reset_in_seconds = resets_at
                .as_deref()
                .and_then(|ts| compute_reset_in_seconds(ts, now));

            windows.push(QuotaWindow {
                id: format!("bucket_{idx}"),
                label: model_id.to_string(),
                used_percent: round1(used_pct),
                remaining_percent: round1(remaining_pct),
                resets_at,
                reset_in_seconds,
                limit: None,
                remaining: None,
                unit: Some("percent".to_string()),
            });
        }
    } else if let Some(arr) = body.get("windows").and_then(|v| v.as_array()) {
        for item in arr {
            if let Ok(mut w) = serde_json::from_value::<QuotaWindow>(item.clone()) {
                if w.reset_in_seconds.is_none() {
                    w.reset_in_seconds = w
                        .resets_at
                        .as_deref()
                        .and_then(|ts| compute_reset_in_seconds(ts, now));
                }
                windows.push(w);
            }
        }
    }

    let mut snap = ProviderQuotaSnapshot {
        provider,
        label: provider.label().to_string(),
        status: QuotaStatus::Ok,
        plan,
        account_label: None,
        source: "oauth_api".to_string(),
        windows,
        primary_used_percent: None,
        primary_remaining_percent: None,
        primary_resets_at: None,
        fetched_at: now.to_rfc3339(),
        cached: false,
        backoff_until: None,
        error: None,
    };
    finalize_snapshot(&mut snap, now);
    snap
}

pub fn read_codex_quota_from_local_sessions(
    codex_dir: &Path,
    now: DateTime<Utc>,
) -> Option<ProviderQuotaSnapshot> {
    let sessions_dir = codex_dir.join("sessions");
    if !sessions_dir.is_dir() {
        return None;
    }

    let mut files: Vec<(std::time::SystemTime, PathBuf)> = Vec::new();
    collect_jsonl_files(&sessions_dir, &mut files);
    files.sort_by(|a, b| b.0.cmp(&a.0));

    for (_, path) in files.into_iter().take(8) {
        let Ok(content) = std::fs::read_to_string(&path) else {
            continue;
        };
        for line in content.lines().rev() {
            let trimmed = line.trim();
            if trimmed.is_empty() || !trimmed.contains("rate_limits") {
                continue;
            }
            let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                continue;
            };
            let rl = val
                .get("payload")
                .and_then(|p| p.get("rate_limits"))
                .or_else(|| val.get("rate_limits"));
            if let Some(rl) = rl {
                let mut snap = parse_codex_usage_response(rl, now);
                snap.source = "session_logs".to_string();
                if !snap.windows.is_empty() {
                    return Some(snap);
                }
            }
        }
    }

    None
}

fn collect_jsonl_files(dir: &Path, out: &mut Vec<(std::time::SystemTime, PathBuf)>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_jsonl_files(&path, out);
        } else if path.extension().and_then(|e| e.to_str()) == Some("jsonl") {
            let modified = entry
                .metadata()
                .and_then(|m| m.modified())
                .unwrap_or(std::time::UNIX_EPOCH);
            out.push((modified, path));
        }
    }
}

fn read_claude_credentials(home_dir: Option<&Path>) -> (Option<String>, Option<String>) {
    if let Ok(env_tok) = std::env::var("CLAUDE_CODE_OAUTH_TOKEN") {
        let trimmed = env_tok.trim();
        if !trimmed.is_empty() {
            return (Some(trimmed.to_string()), None);
        }
    }
    let Some(home) = home_dir else {
        return (None, None);
    };
    let path = home.join(".claude").join(".credentials.json");
    let Ok(raw) = std::fs::read_to_string(path) else {
        return (None, None);
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return (None, None);
    };
    let oauth = val.get("claudeAiOauth").unwrap_or(&val);
    let token = oauth
        .get("accessToken")
        .or_else(|| oauth.get("access_token"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let plan = oauth
        .get("subscriptionType")
        .or_else(|| oauth.get("rateLimitTier"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    (token, plan)
}

fn read_codex_credentials(home_dir: Option<&Path>) -> (Option<String>, Option<String>) {
    let Some(home) = home_dir else {
        return (None, None);
    };
    let path = home.join(".codex").join("auth.json");
    let Ok(raw) = std::fs::read_to_string(path) else {
        return (None, None);
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return (None, None);
    };
    let tokens = val.get("tokens").unwrap_or(&val);
    let access_token = tokens
        .get("access_token")
        .or_else(|| tokens.get("accessToken"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let account_id = tokens
        .get("account_id")
        .or_else(|| tokens.get("accountId"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    (access_token, account_id)
}

fn read_gemini_oauth_token(home_dir: Option<&Path>) -> Option<String> {
    let home = home_dir?;
    let path = home.join(".gemini").join("oauth_creds.json");
    let raw = std::fs::read_to_string(path).ok()?;
    let val: Value = serde_json::from_str(&raw).ok()?;
    val.get("access_token")
        .or_else(|| val.get("accessToken"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn unavailable_snapshot(
    provider: ProviderQuotaKind,
    reason: String,
    now: DateTime<Utc>,
) -> ProviderQuotaSnapshot {
    ProviderQuotaSnapshot {
        provider,
        label: provider.label().to_string(),
        status: QuotaStatus::Unavailable,
        plan: None,
        account_label: None,
        source: "unavailable".to_string(),
        windows: Vec::new(),
        primary_used_percent: None,
        primary_remaining_percent: None,
        primary_resets_at: None,
        fetched_at: now.to_rfc3339(),
        cached: false,
        backoff_until: None,
        error: Some(reason),
    }
}

fn finalize_snapshot(snap: &mut ProviderQuotaSnapshot, now: DateTime<Utc>) {
    refresh_window_countdowns(snap, now);
    if snap.windows.is_empty() {
        if snap.status == QuotaStatus::Ok {
            snap.status = QuotaStatus::Unavailable;
        }
        return;
    }

    // Pick the most constrained window as primary for quick indicator display.
    let most_constrained = snap
        .windows
        .iter()
        .max_by(|a, b| {
            a.used_percent
                .partial_cmp(&b.used_percent)
                .unwrap_or(std::cmp::Ordering::Equal)
        })
        .cloned();

    if let Some(primary) = most_constrained {
        snap.primary_used_percent = Some(round1(primary.used_percent));
        snap.primary_remaining_percent = Some(round1(primary.remaining_percent));
        snap.primary_resets_at = primary.resets_at;

        if matches!(snap.status, QuotaStatus::Ok | QuotaStatus::Warning | QuotaStatus::Exhausted) {
            snap.status = if primary.used_percent >= 99.5 {
                QuotaStatus::Exhausted
            } else if primary.used_percent >= 80.0 {
                QuotaStatus::Warning
            } else {
                QuotaStatus::Ok
            };
        }
    }
}

fn refresh_window_countdowns(snap: &mut ProviderQuotaSnapshot, now: DateTime<Utc>) {
    for w in &mut snap.windows {
        if let Some(ts) = w.resets_at.as_deref() {
            w.reset_in_seconds = compute_reset_in_seconds(ts, now);
        }
    }
}

fn compute_reset_in_seconds(ts: &str, now: DateTime<Utc>) -> Option<i64> {
    let dt = DateTime::parse_from_rfc3339(ts).ok()?.with_timezone(&Utc);
    Some(dt.signed_duration_since(now).num_seconds().max(0))
}

fn normalize_timestamp(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
        return Some(dt.with_timezone(&Utc).to_rfc3339());
    }
    if let Ok(epoch) = trimmed.parse::<i64>() {
        return Utc.timestamp_opt(epoch, 0).single().map(|dt| dt.to_rfc3339());
    }
    None
}

fn parse_json_timestamp(val: &Value) -> Option<String> {
    if let Some(s) = val.as_str() {
        return normalize_timestamp(s);
    }
    if let Some(epoch) = val.as_i64() {
        let secs = if epoch > 10_000_000_000 {
            epoch / 1000
        } else {
            epoch
        };
        return Utc.timestamp_opt(secs, 0).single().map(|dt| dt.to_rfc3339());
    }
    None
}

fn format_window_duration_label(secs: i64) -> String {
    if secs >= 86400 * 6 {
        format!("{}-day window", (secs + 43200) / 86400)
    } else if secs >= 3600 {
        format!("{}-hour window", (secs + 1800) / 3600)
    } else if secs >= 60 {
        format!("{}-min window", (secs + 30) / 60)
    } else {
        "Rate window".to_string()
    }
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}
