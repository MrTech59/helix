use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use chrono::Utc;
use futures::future::join_all;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::query;
use tokio::sync::Semaphore;
use uuid::Uuid;

use crate::acp::updater::{
    is_newer_version, AcpProviderUpdateCheck, AcpProviderUpdateResult, AcpProviderUpdateStrategy,
};
use crate::db::Db;
use crate::events::EventSink;
use crate::secrets::SecretStore;
use crate::worker::ssh::{SshTunnelManager, SshWorkerConfig};
use crate::worker_nodes::{
    get_worker_node_token, list_worker_nodes, verify_environment_id, WorkerCapabilities,
    WorkerNode, WORKER_KIND_CONTAINER_PROFILE, WORKER_KIND_REMOTE_HELIX, WORKER_KIND_SSH_REMOTE,
};

pub const FLEET_UPDATE_PROGRESS_EVENT: &str = "fleet:update-progress";

pub const DEFAULT_FLEET_MAX_CONCURRENCY: usize = 3;
pub const MIN_FLEET_MAX_CONCURRENCY: usize = 1;
pub const MAX_FLEET_MAX_CONCURRENCY: usize = 8;
pub const DEFAULT_FLEET_CHECK_CONCURRENCY: usize = 6;

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum FleetUpdateTargetScope {
    #[default]
    All,
    ServerOnly,
    ProvidersOnly,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum FleetNodeStage {
    Queued,
    Connecting,
    Checking,
    UpdatingServer,
    Restarting,
    VerifyingServer,
    UpdatingProviders,
    Completed,
    UpToDate,
    Skipped,
    Failed,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FleetUpdateRequest {
    #[serde(default)]
    pub node_ids: Option<Vec<String>>,
    #[serde(default)]
    pub scope: FleetUpdateTargetScope,
    #[serde(default)]
    pub preset_ids: Option<Vec<String>>,
    #[serde(default)]
    pub max_concurrency: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkerServerUpdateSummary {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub self_update_supported: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FleetNodeUpdateStatus {
    pub node_id: String,
    pub node_name: String,
    pub kind: String,
    pub online: bool,
    pub eligible: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skip_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub server_update: Option<WorkerServerUpdateSummary>,
    #[serde(default)]
    pub providers: Vec<AcpProviderUpdateCheck>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub checked_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FleetNodeUpdateOutcome {
    pub node_id: String,
    pub node_name: String,
    pub stage: FleetNodeStage,
    pub ok: bool,
    pub server_updated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous_server_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub new_server_version: Option<String>,
    #[serde(default)]
    pub provider_results: Vec<AcpProviderUpdateResult>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skip_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub started_at: String,
    pub finished_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FleetUpdateRunResult {
    pub run_id: String,
    pub scope: FleetUpdateTargetScope,
    pub nodes: Vec<FleetNodeUpdateOutcome>,
    pub total_nodes: usize,
    pub succeeded_nodes: usize,
    pub up_to_date_nodes: usize,
    pub skipped_nodes: usize,
    pub failed_nodes: usize,
    pub started_at: String,
    pub finished_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FleetUpdateProgressEvent {
    pub run_id: String,
    pub node_id: String,
    pub node_name: String,
    pub stage: FleetNodeStage,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub percent: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current_provider: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Configurable stage timeouts and polling intervals for fleet updates.
/// Defaults match the production specification; tests can inject shorter durations.
#[derive(Debug, Clone)]
pub struct FleetUpdateTiming {
    pub connect_timeout: Duration,
    pub check_timeout: Duration,
    pub server_update_timeout: Duration,
    pub restart_initial_grace: Duration,
    pub restart_poll_interval: Duration,
    pub restart_poll_timeout: Duration,
    pub provider_update_timeout: Duration,
    pub health_request_timeout: Duration,
}

impl Default for FleetUpdateTiming {
    fn default() -> Self {
        Self {
            connect_timeout: Duration::from_secs(15),
            check_timeout: Duration::from_secs(15),
            server_update_timeout: Duration::from_secs(180),
            restart_initial_grace: Duration::from_millis(1500),
            restart_poll_interval: Duration::from_millis(1500),
            restart_poll_timeout: Duration::from_secs(90),
            provider_update_timeout: Duration::from_secs(180),
            health_request_timeout: Duration::from_secs(5),
        }
    }
}

static ACTIVE_NODE_UPDATE_LOCKS: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();

fn active_node_locks() -> &'static Mutex<HashSet<String>> {
    ACTIVE_NODE_UPDATE_LOCKS.get_or_init(|| Mutex::new(HashSet::new()))
}

struct NodeUpdateLockGuard {
    node_id: String,
}

impl NodeUpdateLockGuard {
    fn try_acquire(node_id: &str) -> Option<Self> {
        let mut guard = active_node_locks().lock().ok()?;
        if guard.insert(node_id.to_string()) {
            Some(Self {
                node_id: node_id.to_string(),
            })
        } else {
            None
        }
    }
}

impl Drop for NodeUpdateLockGuard {
    fn drop(&mut self) {
        if let Ok(mut guard) = active_node_locks().lock() {
            guard.remove(&self.node_id);
        }
    }
}

/// Clamp `max_concurrency` to `1..=8`, defaulting to `3`.
pub fn clamp_max_concurrency(requested: Option<usize>) -> usize {
    requested
        .unwrap_or(DEFAULT_FLEET_MAX_CONCURRENCY)
        .clamp(MIN_FLEET_MAX_CONCURRENCY, MAX_FLEET_MAX_CONCURRENCY)
}

/// Check pre-flight eligibility of a worker node for remote update checks/execution.
/// Returns `Some(reason)` when the node must be skipped.
pub fn check_node_eligibility(node: &WorkerNode) -> Option<String> {
    if node.kind == WORKER_KIND_CONTAINER_PROFILE {
        return Some(
            "Container profiles are ephemeral; update the container image instead.".to_string(),
        );
    }
    if !node.enabled {
        return Some("Worker node is disabled.".to_string());
    }
    if node.kind == WORKER_KIND_REMOTE_HELIX && !node.has_token {
        return Some("Worker node is not paired (missing auth token).".to_string());
    }
    if node.kind != WORKER_KIND_REMOTE_HELIX && node.kind != WORKER_KIND_SSH_REMOTE {
        return Some(format!(
            "Worker node kind '{}' is not supported for remote updates.",
            node.kind
        ));
    }
    None
}

#[derive(Debug, Clone)]
struct ResolvedPeerEndpoint {
    base_url: String,
    token: Option<String>,
    device_id: Option<String>,
    ssh_tunnel_key: Option<String>,
    ssh_config: Option<SshWorkerConfig>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoteHealthResponse {
    #[serde(default)]
    environment_id: Option<String>,
    #[serde(default)]
    os: Option<String>,
    #[serde(default)]
    arch: Option<String>,
    #[serde(default)]
    version: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoteServerUpdateInfo {
    current_version: String,
    latest_version: String,
    update_available: bool,
    #[serde(default)]
    self_update_supported: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApplyServerUpdateResponse {
    #[serde(default)]
    updated: bool,
    #[serde(default)]
    version: Option<String>,
    #[serde(default)]
    restarting: Option<bool>,
}

#[derive(Debug, Clone)]
struct PeerIdentitySnapshot {
    environment_id: Option<String>,
    os: Option<String>,
    arch: Option<String>,
    version: Option<String>,
}

fn emit_progress(
    sink: Option<&Arc<dyn EventSink>>,
    run_id: &str,
    node_id: &str,
    node_name: &str,
    stage: FleetNodeStage,
    percent: Option<u8>,
    message: Option<String>,
    current_provider: Option<String>,
    error: Option<String>,
) {
    let Some(sink) = sink else {
        return;
    };
    let payload = FleetUpdateProgressEvent {
        run_id: run_id.to_string(),
        node_id: node_id.to_string(),
        node_name: node_name.to_string(),
        stage,
        percent,
        message,
        current_provider,
        error,
    };
    if let Ok(val) = serde_json::to_value(payload) {
        sink.emit(FLEET_UPDATE_PROGRESS_EVENT, val);
    }
}

fn apply_auth_headers(
    mut req: reqwest::RequestBuilder,
    token: Option<&str>,
    device_id: Option<&str>,
) -> reqwest::RequestBuilder {
    if let Some(tok) = token.map(str::trim).filter(|s| !s.is_empty()) {
        req = req.header("Authorization", format!("Bearer {}", tok));
    }
    if let Some(dev_id) = device_id.map(str::trim).filter(|s| !s.is_empty()) {
        req = req.header("X-Helix-Device-Id", dev_id);
    }
    req
}

fn extract_error_detail(body: &str) -> String {
    serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| {
            v.get("error")
                .and_then(|e| e.as_str())
                .map(|s| s.trim().to_string())
        })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| body.trim().to_string())
}

fn is_unknown_rpc_error(status: reqwest::StatusCode, body: &str) -> bool {
    if status == reqwest::StatusCode::NOT_FOUND {
        return true;
    }
    let lower = body.to_ascii_lowercase();
    lower.contains("unknown rpc command")
}

/// Returns true when a `reqwest::Error` from `POST /api/rpc/apply_server_update` likely indicates
/// that the peer exited/restarted mid-response (EOF, connection reset, or closed connection)
/// rather than a hard connect failure or timeout.
fn is_probable_restart_handoff_error(err: &reqwest::Error) -> bool {
    if err.is_timeout() || err.is_connect() {
        return false;
    }
    if err.is_body() || err.is_decode() {
        return true;
    }
    let detail = format!("{:?} {}", err, err).to_ascii_lowercase();
    detail.contains("connection reset")
        || detail.contains("connection closed")
        || detail.contains("connection aborted")
        || detail.contains("broken pipe")
        || detail.contains("unexpected eof")
        || detail.contains("early eof")
        || detail.contains("incomplete message")
        || detail.contains("incompletemessage")
        || detail.contains("closed before message completed")
        || detail.contains("channel closed")
}

async fn resolve_peer_endpoint(
    db: &Db,
    secret_store: &SecretStore,
    ssh_manager: &SshTunnelManager,
    node: &WorkerNode,
    tunnel_key: &str,
    timeout: Duration,
) -> Result<ResolvedPeerEndpoint, String> {
    let stored_token = get_worker_node_token(db, secret_store, &node.id).await?;

    if node.kind == WORKER_KIND_SSH_REMOTE {
        let cfg = SshWorkerConfig::from_json(&node.config_json)?;
        let handle = tokio::time::timeout(
            timeout,
            ssh_manager.ensure_tunnel(tunnel_key, &cfg, stored_token, node.device_id.clone()),
        )
        .await
        .map_err(|_| {
            format!(
                "Timed out opening SSH tunnel for '{}' after {}s.",
                node.name,
                timeout.as_secs()
            )
        })??;

        return Ok(ResolvedPeerEndpoint {
            base_url: handle.base_url.trim().trim_end_matches('/').to_string(),
            token: Some(handle.token),
            device_id: Some(handle.device_id),
            ssh_tunnel_key: Some(tunnel_key.to_string()),
            ssh_config: Some(cfg),
        });
    }

    let base_url = node.url.trim().trim_end_matches('/').to_string();
    if base_url.is_empty() {
        return Err(format!("Worker node '{}' has an empty URL.", node.name));
    }

    Ok(ResolvedPeerEndpoint {
        base_url,
        token: stored_token,
        device_id: node.device_id.clone(),
        ssh_tunnel_key: None,
        ssh_config: None,
    })
}

async fn cleanup_peer_endpoint(
    ssh_manager: &SshTunnelManager,
    endpoint: &Option<ResolvedPeerEndpoint>,
) {
    if let Some(ep) = endpoint {
        if let Some(ref key) = ep.ssh_tunnel_key {
            let _ = ssh_manager.close_tunnel(key).await;
        }
    }
}

async fn probe_peer_identity(
    client: &reqwest::Client,
    endpoint: &ResolvedPeerEndpoint,
    node_name: &str,
    expected_env_id: Option<&str>,
) -> Result<(PeerIdentitySnapshot, Option<String>), String> {
    let caps_url = format!("{}/api/worker/capabilities", endpoint.base_url);
    let req = apply_auth_headers(
        client.get(&caps_url),
        endpoint.token.as_deref(),
        endpoint.device_id.as_deref(),
    );

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Failed to connect to worker '{}': {}", node_name, e))?;

    let snapshot = if resp.status().is_success() {
        let caps = resp
            .json::<WorkerCapabilities>()
            .await
            .map_err(|e| format!("Invalid capabilities response from '{}': {}", node_name, e))?;
        PeerIdentitySnapshot {
            environment_id: caps.environment_id,
            os: Some(caps.os),
            arch: Some(caps.arch),
            version: Some(caps.version),
        }
    } else if resp.status() == reqwest::StatusCode::NOT_FOUND {
        let health_url = format!("{}/api/health", endpoint.base_url);
        let hresp = client
            .get(&health_url)
            .send()
            .await
            .map_err(|e| format!("Failed to reach health endpoint on '{}': {}", node_name, e))?;
        if !hresp.status().is_success() {
            return Err(format!(
                "Worker '{}' health check failed with HTTP {}.",
                node_name,
                hresp.status()
            ));
        }
        let health = hresp
            .json::<RemoteHealthResponse>()
            .await
            .unwrap_or(RemoteHealthResponse {
                environment_id: None,
                os: None,
                arch: None,
                version: None,
            });
        PeerIdentitySnapshot {
            environment_id: health.environment_id,
            os: health.os,
            arch: health.arch,
            version: health.version,
        }
    } else {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Worker '{}' returned HTTP {}: {}",
            node_name,
            status,
            extract_error_detail(&body)
        ));
    };

    let new_pin = verify_environment_id(
        node_name,
        expected_env_id,
        snapshot.environment_id.as_deref(),
    )?;

    Ok((snapshot, new_pin))
}

async fn persist_peer_identity(
    db: &Db,
    node_id: &str,
    snapshot: &PeerIdentitySnapshot,
    new_env_pin: Option<&str>,
) {
    let now = Utc::now();
    let _ = query(
        "UPDATE worker_nodes SET environment_id = COALESCE(environment_id, ?), os = COALESCE(?, os), arch = COALESCE(?, arch), version = COALESCE(?, version), last_seen_at = ?, updated_at = ? WHERE id = ?",
    )
    .bind(new_env_pin)
    .bind(&snapshot.os)
    .bind(&snapshot.arch)
    .bind(&snapshot.version)
    .bind(&now)
    .bind(&now)
    .bind(node_id)
    .execute(db)
    .await;
}

async fn fetch_remote_server_update(
    client: &reqwest::Client,
    endpoint: &ResolvedPeerEndpoint,
    fallback_version: Option<&str>,
) -> WorkerServerUpdateSummary {
    let url = format!("{}/api/rpc/check_server_update", endpoint.base_url);
    let req = apply_auth_headers(
        client.post(&url).json(&json!({})),
        endpoint.token.as_deref(),
        endpoint.device_id.as_deref(),
    );

    match req.send().await {
        Ok(resp) if resp.status().is_success() => match resp.json::<RemoteServerUpdateInfo>().await {
            Ok(info) => WorkerServerUpdateSummary {
                current_version: Some(info.current_version),
                latest_version: Some(info.latest_version),
                update_available: info.update_available,
                self_update_supported: info.self_update_supported,
                error: None,
            },
            Err(e) => WorkerServerUpdateSummary {
                current_version: fallback_version.map(str::to_string),
                latest_version: None,
                update_available: false,
                self_update_supported: false,
                error: Some(format!("Invalid check_server_update payload: {}", e)),
            },
        },
        Ok(resp) => {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            let detail = extract_error_detail(&body);
            let msg = if is_unknown_rpc_error(status, &body) {
                "Peer does not support check_server_update RPC (older helix-server).".to_string()
            } else {
                format!("check_server_update failed (HTTP {}): {}", status, detail)
            };
            WorkerServerUpdateSummary {
                current_version: fallback_version.map(str::to_string),
                latest_version: None,
                update_available: false,
                self_update_supported: false,
                error: Some(msg),
            }
        }
        Err(e) => WorkerServerUpdateSummary {
            current_version: fallback_version.map(str::to_string),
            latest_version: None,
            update_available: false,
            self_update_supported: false,
            error: Some(format!("check_server_update request failed: {}", e)),
        },
    }
}

async fn fetch_remote_acp_providers(
    client: &reqwest::Client,
    endpoint: &ResolvedPeerEndpoint,
    preset_ids: Option<&[String]>,
) -> Result<Vec<AcpProviderUpdateCheck>, String> {
    let url = format!("{}/api/rpc/check_acp_provider_updates", endpoint.base_url);
    let body = match preset_ids {
        Some(ids) if !ids.is_empty() => json!({ "presetIds": ids }),
        _ => json!({}),
    };
    let req = apply_auth_headers(
        client.post(&url).json(&body),
        endpoint.token.as_deref(),
        endpoint.device_id.as_deref(),
    );

    let resp = req
        .send()
        .await
        .map_err(|e| format!("check_acp_provider_updates request failed: {}", e))?;

    if resp.status().is_success() {
        return resp
            .json::<Vec<AcpProviderUpdateCheck>>()
            .await
            .map_err(|e| format!("Invalid check_acp_provider_updates payload: {}", e));
    }

    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if is_unknown_rpc_error(status, &text) {
        // Older peers pre-upgrade do not have check_acp_provider_updates yet; degrade gracefully.
        return Ok(Vec::new());
    }

    Err(format!(
        "check_acp_provider_updates failed (HTTP {}): {}",
        status,
        extract_error_detail(&text)
    ))
}

/// Check helix-server and ACP provider updates across target worker nodes.
pub async fn check_fleet_updates(
    db: &Db,
    secret_store: &SecretStore,
    ssh_manager: &SshTunnelManager,
    node_ids: Option<&[String]>,
) -> Result<Vec<FleetNodeUpdateStatus>, String> {
    check_fleet_updates_with_timing(
        db,
        secret_store,
        ssh_manager,
        node_ids,
        FleetUpdateTiming::default(),
    )
    .await
}

pub async fn check_fleet_updates_with_timing(
    db: &Db,
    secret_store: &SecretStore,
    ssh_manager: &SshTunnelManager,
    node_ids: Option<&[String]>,
    timing: FleetUpdateTiming,
) -> Result<Vec<FleetNodeUpdateStatus>, String> {
    let all_nodes = list_worker_nodes(db).await?;
    let targets: Vec<Result<WorkerNode, String>> = match node_ids {
        Some(ids) if !ids.is_empty() => {
            let by_id: HashMap<String, WorkerNode> =
                all_nodes.into_iter().map(|n| (n.id.clone(), n)).collect();
            let mut seen = HashSet::new();
            let mut list = Vec::new();
            for id in ids {
                let trimmed = id.trim();
                if trimmed.is_empty() || !seen.insert(trimmed.to_string()) {
                    continue;
                }
                match by_id.get(trimmed) {
                    Some(node) => list.push(Ok(node.clone())),
                    None => list.push(Err(trimmed.to_string())),
                }
            }
            list
        }
        _ => all_nodes.into_iter().map(Ok).collect(),
    };

    let sem = Arc::new(Semaphore::new(DEFAULT_FLEET_CHECK_CONCURRENCY));
    let check_batch_id = Uuid::new_v4().simple().to_string();

    let futures = targets.into_iter().map(|target| {
        let sem = sem.clone();
        let timing = timing.clone();
        let batch_id = check_batch_id.clone();
        async move {
            let node = match target {
                Ok(n) => n,
                Err(missing_id) => {
                    return FleetNodeUpdateStatus {
                        node_id: missing_id.clone(),
                        node_name: missing_id.clone(),
                        kind: "unknown".to_string(),
                        online: false,
                        eligible: false,
                        skip_reason: None,
                        server_update: None,
                        providers: Vec::new(),
                        error: Some(format!("Worker node '{}' not found.", missing_id)),
                        checked_at: Utc::now().to_rfc3339(),
                    };
                }
            };

            if let Some(reason) = check_node_eligibility(&node) {
                return FleetNodeUpdateStatus {
                    node_id: node.id,
                    node_name: node.name,
                    kind: node.kind,
                    online: false,
                    eligible: false,
                    skip_reason: Some(reason),
                    server_update: None,
                    providers: Vec::new(),
                    error: None,
                    checked_at: Utc::now().to_rfc3339(),
                };
            }

            let _permit = sem.acquire().await.ok();
            check_single_node(db, secret_store, ssh_manager, &node, &batch_id, &timing).await
        }
    });

    Ok(join_all(futures).await)
}

async fn check_single_node(
    db: &Db,
    secret_store: &SecretStore,
    ssh_manager: &SshTunnelManager,
    node: &WorkerNode,
    batch_id: &str,
    timing: &FleetUpdateTiming,
) -> FleetNodeUpdateStatus {
    let tunnel_key = format!("fleet-check-{}-{}", node.id, batch_id);
    let endpoint = match resolve_peer_endpoint(
        db,
        secret_store,
        ssh_manager,
        node,
        &tunnel_key,
        timing.connect_timeout,
    )
    .await
    {
        Ok(ep) => ep,
        Err(err) => {
            return FleetNodeUpdateStatus {
                node_id: node.id.clone(),
                node_name: node.name.clone(),
                kind: node.kind.clone(),
                online: false,
                eligible: true,
                skip_reason: None,
                server_update: None,
                providers: Vec::new(),
                error: Some(err),
                checked_at: Utc::now().to_rfc3339(),
            };
        }
    };
    let resolved = Some(endpoint.clone());

    let connect_client = match reqwest::Client::builder()
        .timeout(timing.connect_timeout)
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            cleanup_peer_endpoint(ssh_manager, &resolved).await;
            return FleetNodeUpdateStatus {
                node_id: node.id.clone(),
                node_name: node.name.clone(),
                kind: node.kind.clone(),
                online: false,
                eligible: true,
                skip_reason: None,
                server_update: None,
                providers: Vec::new(),
                error: Some(format!("Failed to build HTTP client: {}", e)),
                checked_at: Utc::now().to_rfc3339(),
            };
        }
    };

    let (snapshot, new_pin) = match probe_peer_identity(
        &connect_client,
        &endpoint,
        &node.name,
        node.environment_id.as_deref(),
    )
    .await
    {
        Ok(pair) => pair,
        Err(err) => {
            cleanup_peer_endpoint(ssh_manager, &resolved).await;
            return FleetNodeUpdateStatus {
                node_id: node.id.clone(),
                node_name: node.name.clone(),
                kind: node.kind.clone(),
                online: false,
                eligible: true,
                skip_reason: None,
                server_update: None,
                providers: Vec::new(),
                error: Some(err),
                checked_at: Utc::now().to_rfc3339(),
            };
        }
    };

    persist_peer_identity(db, &node.id, &snapshot, new_pin.as_deref()).await;

    let check_client = match reqwest::Client::builder()
        .timeout(timing.check_timeout)
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            cleanup_peer_endpoint(ssh_manager, &resolved).await;
            return FleetNodeUpdateStatus {
                node_id: node.id.clone(),
                node_name: node.name.clone(),
                kind: node.kind.clone(),
                online: true,
                eligible: true,
                skip_reason: None,
                server_update: None,
                providers: Vec::new(),
                error: Some(format!("Failed to build HTTP client: {}", e)),
                checked_at: Utc::now().to_rfc3339(),
            };
        }
    };

    let fallback_version = snapshot
        .version
        .as_deref()
        .or(node.version.as_deref());

    let (server_summary, providers_res) = tokio::join!(
        fetch_remote_server_update(&check_client, &endpoint, fallback_version),
        fetch_remote_acp_providers(&check_client, &endpoint, None),
    );

    cleanup_peer_endpoint(ssh_manager, &resolved).await;

    let (providers, providers_err) = match providers_res {
        Ok(p) => (p, None),
        Err(e) => (Vec::new(), Some(e)),
    };

    FleetNodeUpdateStatus {
        node_id: node.id.clone(),
        node_name: node.name.clone(),
        kind: node.kind.clone(),
        online: true,
        eligible: true,
        skip_reason: None,
        server_update: Some(server_summary),
        providers,
        error: providers_err,
        checked_at: Utc::now().to_rfc3339(),
    }
}

/// Run a coordinated fleet-wide update across selected worker nodes.
pub async fn run_fleet_update(
    db: &Db,
    secret_store: &SecretStore,
    ssh_manager: &SshTunnelManager,
    request: FleetUpdateRequest,
    event_sink: Option<Arc<dyn EventSink>>,
) -> Result<FleetUpdateRunResult, String> {
    run_fleet_update_with_timing(
        db,
        secret_store,
        ssh_manager,
        request,
        event_sink,
        FleetUpdateTiming::default(),
    )
    .await
}

pub async fn run_fleet_update_with_timing(
    db: &Db,
    secret_store: &SecretStore,
    ssh_manager: &SshTunnelManager,
    request: FleetUpdateRequest,
    event_sink: Option<Arc<dyn EventSink>>,
    timing: FleetUpdateTiming,
) -> Result<FleetUpdateRunResult, String> {
    let run_id = Uuid::new_v4().to_string();
    let started_at = Utc::now().to_rfc3339();
    let max_concurrency = clamp_max_concurrency(request.max_concurrency);
    let scope = request.scope;
    let preset_filter: Option<HashSet<String>> = request.preset_ids.as_ref().and_then(|ids| {
        let set: HashSet<String> = ids
            .iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        if set.is_empty() {
            None
        } else {
            Some(set)
        }
    });

    let all_nodes = list_worker_nodes(db).await?;
    let targets: Vec<Result<WorkerNode, String>> = match request.node_ids.as_ref() {
        Some(ids) if !ids.is_empty() => {
            let by_id: HashMap<String, WorkerNode> =
                all_nodes.into_iter().map(|n| (n.id.clone(), n)).collect();
            let mut seen = HashSet::new();
            let mut list = Vec::new();
            for id in ids {
                let trimmed = id.trim();
                if trimmed.is_empty() || !seen.insert(trimmed.to_string()) {
                    continue;
                }
                match by_id.get(trimmed) {
                    Some(node) => list.push(Ok(node.clone())),
                    None => list.push(Err(trimmed.to_string())),
                }
            }
            list
        }
        _ => all_nodes
            .into_iter()
            .filter(|n| n.enabled)
            .map(Ok)
            .collect(),
    };

    let sem = Arc::new(Semaphore::new(max_concurrency));
    let sink_ref = event_sink.as_ref();

    // Emit initial Queued events for eligible nodes so UI immediately displays the fleet queue.
    for target in &targets {
        if let Ok(node) = target {
            if check_node_eligibility(node).is_none() {
                emit_progress(
                    sink_ref,
                    &run_id,
                    &node.id,
                    &node.name,
                    FleetNodeStage::Queued,
                    Some(0),
                    Some("Queued for update".to_string()),
                    None,
                    None,
                );
            }
        }
    }

    let futures = targets.into_iter().map(|target| {
        let sem = sem.clone();
        let run_id = run_id.clone();
        let timing = timing.clone();
        let preset_filter = preset_filter.clone();
        let preset_ids_vec = request.preset_ids.clone();
        let event_sink = event_sink.clone();
        async move {
            let node_started_at = Utc::now().to_rfc3339();
            let node = match target {
                Ok(n) => n,
                Err(missing_id) => {
                    let err = format!("Worker node '{}' not found.", missing_id);
                    emit_progress(
                        event_sink.as_ref(),
                        &run_id,
                        &missing_id,
                        &missing_id,
                        FleetNodeStage::Failed,
                        Some(100),
                        Some(err.clone()),
                        None,
                        Some(err.clone()),
                    );
                    return FleetNodeUpdateOutcome {
                        node_id: missing_id.clone(),
                        node_name: missing_id,
                        stage: FleetNodeStage::Failed,
                        ok: false,
                        server_updated: false,
                        previous_server_version: None,
                        new_server_version: None,
                        provider_results: Vec::new(),
                        skip_reason: None,
                        error: Some(err),
                        started_at: node_started_at,
                        finished_at: Utc::now().to_rfc3339(),
                    };
                }
            };

            if let Some(reason) = check_node_eligibility(&node) {
                emit_progress(
                    event_sink.as_ref(),
                    &run_id,
                    &node.id,
                    &node.name,
                    FleetNodeStage::Skipped,
                    Some(100),
                    Some(reason.clone()),
                    None,
                    None,
                );
                return FleetNodeUpdateOutcome {
                    node_id: node.id,
                    node_name: node.name,
                    stage: FleetNodeStage::Skipped,
                    ok: true,
                    server_updated: false,
                    previous_server_version: node.version,
                    new_server_version: None,
                    provider_results: Vec::new(),
                    skip_reason: Some(reason),
                    error: None,
                    started_at: node_started_at,
                    finished_at: Utc::now().to_rfc3339(),
                };
            }

            let Some(_node_lock) = NodeUpdateLockGuard::try_acquire(&node.id) else {
                let reason = "An update is already in progress for this worker node.".to_string();
                emit_progress(
                    event_sink.as_ref(),
                    &run_id,
                    &node.id,
                    &node.name,
                    FleetNodeStage::Skipped,
                    Some(100),
                    Some(reason.clone()),
                    None,
                    None,
                );
                return FleetNodeUpdateOutcome {
                    node_id: node.id,
                    node_name: node.name,
                    stage: FleetNodeStage::Skipped,
                    ok: true,
                    server_updated: false,
                    previous_server_version: node.version,
                    new_server_version: None,
                    provider_results: Vec::new(),
                    skip_reason: Some(reason),
                    error: None,
                    started_at: node_started_at,
                    finished_at: Utc::now().to_rfc3339(),
                };
            };

            let _permit = sem.acquire().await.ok();
            update_single_node(
                db,
                secret_store,
                ssh_manager,
                &node,
                &run_id,
                scope,
                preset_ids_vec.as_deref(),
                preset_filter.as_ref(),
                event_sink.as_ref(),
                &timing,
                node_started_at,
            )
            .await
        }
    });

    let nodes = join_all(futures).await;
    let total_nodes = nodes.len();
    let mut succeeded_nodes = 0;
    let mut up_to_date_nodes = 0;
    let mut skipped_nodes = 0;
    let mut failed_nodes = 0;

    for n in &nodes {
        match n.stage {
            FleetNodeStage::Completed => succeeded_nodes += 1,
            FleetNodeStage::UpToDate => up_to_date_nodes += 1,
            FleetNodeStage::Skipped => skipped_nodes += 1,
            _ => failed_nodes += 1,
        }
    }

    Ok(FleetUpdateRunResult {
        run_id,
        scope,
        nodes,
        total_nodes,
        succeeded_nodes,
        up_to_date_nodes,
        skipped_nodes,
        failed_nodes,
        started_at,
        finished_at: Utc::now().to_rfc3339(),
    })
}

fn filter_updatable_providers(
    providers: &[AcpProviderUpdateCheck],
    preset_filter: Option<&HashSet<String>>,
) -> Vec<AcpProviderUpdateCheck> {
    providers
        .iter()
        .filter(|p| {
            p.update_available
                && p.can_auto_update
                && preset_filter
                    .map(|set| set.contains(&p.preset_id))
                    .unwrap_or(true)
        })
        .cloned()
        .collect()
}

#[allow(clippy::too_many_arguments)]
async fn update_single_node(
    db: &Db,
    secret_store: &SecretStore,
    ssh_manager: &SshTunnelManager,
    node: &WorkerNode,
    run_id: &str,
    scope: FleetUpdateTargetScope,
    preset_ids: Option<&[String]>,
    preset_filter: Option<&HashSet<String>>,
    event_sink: Option<&Arc<dyn EventSink>>,
    timing: &FleetUpdateTiming,
    started_at: String,
) -> FleetNodeUpdateOutcome {
    let tunnel_key = format!("fleet-update-{}-{}", node.id, run_id);
    let mut previous_server_version = node.version.clone();
    let mut new_server_version: Option<String> = None;
    let mut server_updated = false;
    let mut provider_results: Vec<AcpProviderUpdateResult> = Vec::new();
    let mut pinned_env_id = node.environment_id.clone();

    let fail = |err: String,
                prev: Option<String>,
                new_ver: Option<String>,
                srv_updated: bool,
                prov_results: Vec<AcpProviderUpdateResult>| {
        emit_progress(
            event_sink,
            run_id,
            &node.id,
            &node.name,
            FleetNodeStage::Failed,
            Some(100),
            Some(err.clone()),
            None,
            Some(err.clone()),
        );
        FleetNodeUpdateOutcome {
            node_id: node.id.clone(),
            node_name: node.name.clone(),
            stage: FleetNodeStage::Failed,
            ok: false,
            server_updated: srv_updated,
            previous_server_version: prev,
            new_server_version: new_ver,
            provider_results: prov_results,
            skip_reason: None,
            error: Some(err),
            started_at: started_at.clone(),
            finished_at: Utc::now().to_rfc3339(),
        }
    };

    // Stage 1: Connecting
    emit_progress(
        event_sink,
        run_id,
        &node.id,
        &node.name,
        FleetNodeStage::Connecting,
        Some(10),
        Some(format!("Connecting to {}", node.name)),
        None,
        None,
    );

    let mut endpoint = match resolve_peer_endpoint(
        db,
        secret_store,
        ssh_manager,
        node,
        &tunnel_key,
        timing.connect_timeout,
    )
    .await
    {
        Ok(ep) => ep,
        Err(err) => {
            return fail(
                err,
                previous_server_version,
                new_server_version,
                server_updated,
                provider_results,
            );
        }
    };
    let mut resolved = Some(endpoint.clone());

    let connect_client = match reqwest::Client::builder()
        .timeout(timing.connect_timeout)
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            cleanup_peer_endpoint(ssh_manager, &resolved).await;
            return fail(
                format!("Failed to build HTTP client: {}", e),
                previous_server_version,
                new_server_version,
                server_updated,
                provider_results,
            );
        }
    };

    let (initial_snapshot, new_pin) = match probe_peer_identity(
        &connect_client,
        &endpoint,
        &node.name,
        pinned_env_id.as_deref(),
    )
    .await
    {
        Ok(pair) => pair,
        Err(err) => {
            cleanup_peer_endpoint(ssh_manager, &resolved).await;
            return fail(
                err,
                previous_server_version,
                new_server_version,
                server_updated,
                provider_results,
            );
        }
    };

    if let Some(ref pin) = new_pin {
        pinned_env_id = Some(pin.clone());
    }
    if initial_snapshot.version.is_some() {
        previous_server_version = initial_snapshot.version.clone();
    }
    persist_peer_identity(db, &node.id, &initial_snapshot, new_pin.as_deref()).await;

    // Stage 2: Checking
    emit_progress(
        event_sink,
        run_id,
        &node.id,
        &node.name,
        FleetNodeStage::Checking,
        Some(20),
        Some("Checking server and ACP provider versions".to_string()),
        None,
        None,
    );

    let check_client = match reqwest::Client::builder()
        .timeout(timing.check_timeout)
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            cleanup_peer_endpoint(ssh_manager, &resolved).await;
            return fail(
                format!("Failed to build HTTP client: {}", e),
                previous_server_version,
                new_server_version,
                server_updated,
                provider_results,
            );
        }
    };

    let server_summary = if scope != FleetUpdateTargetScope::ProvidersOnly {
        Some(
            fetch_remote_server_update(
                &check_client,
                &endpoint,
                previous_server_version.as_deref(),
            )
            .await,
        )
    } else {
        None
    };

    let mut providers_to_update = if scope != FleetUpdateTargetScope::ServerOnly {
        match fetch_remote_acp_providers(&check_client, &endpoint, preset_ids).await {
            Ok(list) => filter_updatable_providers(&list, preset_filter),
            Err(err) => {
                // If we only want providers, fail now; if we're updating the server too,
                // we'll re-check providers after the server restarts.
                if scope == FleetUpdateTargetScope::ProvidersOnly {
                    cleanup_peer_endpoint(ssh_manager, &resolved).await;
                    return fail(
                        err,
                        previous_server_version,
                        new_server_version,
                        server_updated,
                        provider_results,
                    );
                }
                Vec::new()
            }
        }
    } else {
        Vec::new()
    };

    if let Some(ref summary) = server_summary {
        if let Some(ref cur) = summary.current_version {
            previous_server_version = Some(cur.clone());
        }
    }

    let need_server_update = server_summary
        .as_ref()
        .map(|s| s.update_available && s.self_update_supported)
        .unwrap_or(false);

    if scope == FleetUpdateTargetScope::ServerOnly {
        if let Some(ref summary) = server_summary {
            if let Some(ref err) = summary.error {
                cleanup_peer_endpoint(ssh_manager, &resolved).await;
                return fail(
                    err.clone(),
                    previous_server_version,
                    new_server_version,
                    server_updated,
                    provider_results,
                );
            }
            if summary.update_available && !summary.self_update_supported {
                cleanup_peer_endpoint(ssh_manager, &resolved).await;
                return fail(
                    format!(
                        "Server update is available ({} -> {}), but self-update is not supported on this worker.",
                        summary.current_version.as_deref().unwrap_or("unknown"),
                        summary.latest_version.as_deref().unwrap_or("latest")
                    ),
                    previous_server_version,
                    new_server_version,
                    server_updated,
                    provider_results,
                );
            }
        }
    }

    if !need_server_update && providers_to_update.is_empty() {
        cleanup_peer_endpoint(ssh_manager, &resolved).await;
        emit_progress(
            event_sink,
            run_id,
            &node.id,
            &node.name,
            FleetNodeStage::UpToDate,
            Some(100),
            Some("Already up to date".to_string()),
            None,
            None,
        );
        return FleetNodeUpdateOutcome {
            node_id: node.id.clone(),
            node_name: node.name.clone(),
            stage: FleetNodeStage::UpToDate,
            ok: true,
            server_updated: false,
            previous_server_version: previous_server_version.clone(),
            new_server_version: previous_server_version,
            provider_results,
            skip_reason: None,
            error: None,
            started_at,
            finished_at: Utc::now().to_rfc3339(),
        };
    }

    // Stage 3: UpdatingServer -> Restarting -> VerifyingServer
    if need_server_update {
        let mut expected_version = server_summary
            .as_ref()
            .and_then(|s| s.latest_version.clone());

        emit_progress(
            event_sink,
            run_id,
            &node.id,
            &node.name,
            FleetNodeStage::UpdatingServer,
            Some(35),
            Some(match expected_version.as_deref() {
                Some(v) => format!("Updating helix-server to v{}", v),
                None => "Updating helix-server".to_string(),
            }),
            None,
            None,
        );

        let update_client = match reqwest::Client::builder()
            .timeout(timing.server_update_timeout)
            .build()
        {
            Ok(c) => c,
            Err(e) => {
                cleanup_peer_endpoint(ssh_manager, &resolved).await;
                return fail(
                    format!("Failed to build HTTP client: {}", e),
                    previous_server_version,
                    new_server_version,
                    server_updated,
                    provider_results,
                );
            }
        };

        let apply_url = format!("{}/api/rpc/apply_server_update", endpoint.base_url);
        let apply_req = apply_auth_headers(
            update_client.post(&apply_url).json(&json!({})),
            endpoint.token.as_deref(),
            endpoint.device_id.as_deref(),
        );

        let mut should_wait_for_restart = false;
        match apply_req.send().await {
            Ok(resp) if resp.status().is_success() => {
                match resp.json::<ApplyServerUpdateResponse>().await {
                    Ok(parsed) => {
                        if let Some(v) = parsed.version.filter(|s| !s.trim().is_empty()) {
                            expected_version = Some(v);
                        }
                        if parsed.updated || parsed.restarting.unwrap_or(false) {
                            should_wait_for_restart = true;
                        }
                    }
                    Err(e) if is_probable_restart_handoff_error(&e) => {
                        should_wait_for_restart = true;
                    }
                    Err(_) => {
                        // Peer returned 200 OK; proceed to restart verification.
                        should_wait_for_restart = true;
                    }
                }
            }
            Ok(resp) => {
                let status = resp.status();
                let body = resp.text().await.unwrap_or_default();
                cleanup_peer_endpoint(ssh_manager, &resolved).await;
                return fail(
                    format!(
                        "apply_server_update failed (HTTP {}): {}",
                        status,
                        extract_error_detail(&body)
                    ),
                    previous_server_version,
                    new_server_version,
                    server_updated,
                    provider_results,
                );
            }
            Err(e) if is_probable_restart_handoff_error(&e) => {
                // Mirroring t3code's outdatedHostUpdate.ts: transport EOF/reset during
                // apply_server_update is treated as a probable restart handoff.
                should_wait_for_restart = true;
            }
            Err(e) => {
                cleanup_peer_endpoint(ssh_manager, &resolved).await;
                return fail(
                    format!("apply_server_update request failed: {}", e),
                    previous_server_version,
                    new_server_version,
                    server_updated,
                    provider_results,
                );
            }
        }

        if should_wait_for_restart {
            emit_progress(
                event_sink,
                run_id,
                &node.id,
                &node.name,
                FleetNodeStage::Restarting,
                Some(55),
                Some("Waiting for helix-server to restart".to_string()),
                None,
                None,
            );

            if !timing.restart_initial_grace.is_zero() {
                tokio::time::sleep(timing.restart_initial_grace).await;
            }

            let health_client = match reqwest::Client::builder()
                .timeout(timing.health_request_timeout)
                .build()
            {
                Ok(c) => c,
                Err(e) => {
                    cleanup_peer_endpoint(ssh_manager, &resolved).await;
                    return fail(
                        format!("Failed to build HTTP client: {}", e),
                        previous_server_version,
                        new_server_version,
                        server_updated,
                        provider_results,
                    );
                }
            };

            let deadline = tokio::time::Instant::now() + timing.restart_poll_timeout;
            let mut last_health_err = "health check not yet attempted".to_string();
            let mut peer_back_online = false;

            loop {
                let health_url = format!("{}/api/health", endpoint.base_url);
                match health_client.get(&health_url).send().await {
                    Ok(resp) if resp.status().is_success() => {
                        peer_back_online = true;
                        break;
                    }
                    Ok(resp) => {
                        last_health_err = format!("HTTP {}", resp.status());
                    }
                    Err(e) => {
                        last_health_err = e.to_string();
                        // For ssh_remote, attempt to re-open the SSH tunnel if it dropped during restart.
                        if let (Some(key), Some(cfg)) =
                            (endpoint.ssh_tunnel_key.clone(), endpoint.ssh_config.clone())
                        {
                            let _ = ssh_manager.close_tunnel(&key).await;
                            if let Ok(new_handle) = ssh_manager
                                .ensure_tunnel(
                                    &key,
                                    &cfg,
                                    endpoint.token.clone(),
                                    endpoint.device_id.clone(),
                                )
                                .await
                            {
                                endpoint.base_url = new_handle
                                    .base_url
                                    .trim()
                                    .trim_end_matches('/')
                                    .to_string();
                                endpoint.token = Some(new_handle.token);
                                endpoint.device_id = Some(new_handle.device_id);
                                resolved = Some(endpoint.clone());
                                peer_back_online = true;
                                break;
                            }
                        }
                    }
                }

                if tokio::time::Instant::now() >= deadline {
                    break;
                }
                let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
                tokio::time::sleep(timing.restart_poll_interval.min(remaining)).await;
            }

            if !peer_back_online {
                cleanup_peer_endpoint(ssh_manager, &resolved).await;
                return fail(
                    format!(
                        "Timed out waiting for '{}' to come back online after restart (last error: {}).",
                        node.name, last_health_err
                    ),
                    previous_server_version,
                    new_server_version,
                    server_updated,
                    provider_results,
                );
            }

            // Stage 4: VerifyingServer
            emit_progress(
                event_sink,
                run_id,
                &node.id,
                &node.name,
                FleetNodeStage::VerifyingServer,
                Some(70),
                Some("Verifying upgraded helix-server identity and version".to_string()),
                None,
                None,
            );

            let (verified_snapshot, verified_pin) = match probe_peer_identity(
                &connect_client,
                &endpoint,
                &node.name,
                pinned_env_id.as_deref(),
            )
            .await
            {
                Ok(pair) => pair,
                Err(err) => {
                    cleanup_peer_endpoint(ssh_manager, &resolved).await;
                    return fail(
                        err,
                        previous_server_version,
                        new_server_version,
                        server_updated,
                        provider_results,
                    );
                }
            };

            let reported_ver = verified_snapshot.version.clone();
            if let Some(ref actual) = reported_ver {
                let version_ok = match (
                    expected_version.as_deref(),
                    previous_server_version.as_deref(),
                ) {
                    (Some(expected), Some(prev)) => {
                        actual.trim_start_matches('v') == expected.trim_start_matches('v')
                            || is_newer_version(prev, actual)
                    }
                    (Some(expected), None) => {
                        actual.trim_start_matches('v') == expected.trim_start_matches('v')
                    }
                    (None, Some(prev)) => is_newer_version(prev, actual),
                    (None, None) => true,
                };
                if !version_ok {
                    cleanup_peer_endpoint(ssh_manager, &resolved).await;
                    return fail(
                        format!(
                            "Worker '{}' restarted on version '{}', expected '{}'.",
                            node.name,
                            actual,
                            expected_version.as_deref().unwrap_or("newer")
                        ),
                        previous_server_version,
                        Some(actual.clone()),
                        false,
                        provider_results,
                    );
                }
            }

            persist_peer_identity(db, &node.id, &verified_snapshot, verified_pin.as_deref()).await;
            server_updated = true;
            new_server_version = reported_ver.or(expected_version);

            // After a server upgrade in `all` scope, re-check ACP providers so peers that
            // previously lacked check_acp_provider_updates can now update their providers too.
            if scope == FleetUpdateTargetScope::All {
                if let Ok(refreshed) =
                    fetch_remote_acp_providers(&check_client, &endpoint, preset_ids).await
                {
                    providers_to_update = filter_updatable_providers(&refreshed, preset_filter);
                }
            }
        }
    }

    // Stage 5: UpdatingProviders
    if scope != FleetUpdateTargetScope::ServerOnly && !providers_to_update.is_empty() {
        let provider_client = match reqwest::Client::builder()
            .timeout(timing.provider_update_timeout)
            .build()
        {
            Ok(c) => c,
            Err(e) => {
                cleanup_peer_endpoint(ssh_manager, &resolved).await;
                return fail(
                    format!("Failed to build HTTP client: {}", e),
                    previous_server_version,
                    new_server_version,
                    server_updated,
                    provider_results,
                );
            }
        };

        let total_providers = providers_to_update.len();
        for (idx, provider) in providers_to_update.iter().enumerate() {
            let pct = 75u8.saturating_add(((idx * 20) / total_providers.max(1)) as u8);
            emit_progress(
                event_sink,
                run_id,
                &node.id,
                &node.name,
                FleetNodeStage::UpdatingProviders,
                Some(pct.min(95)),
                Some(format!(
                    "Updating {} ({}/{})",
                    provider.label,
                    idx + 1,
                    total_providers
                )),
                Some(provider.preset_id.clone()),
                None,
            );

            let url = format!("{}/api/rpc/update_acp_provider", endpoint.base_url);
            let req = apply_auth_headers(
                provider_client
                    .post(&url)
                    .json(&json!({ "presetId": provider.preset_id })),
                endpoint.token.as_deref(),
                endpoint.device_id.as_deref(),
            );

            let result = match req.send().await {
                Ok(resp) if resp.status().is_success() => {
                    match resp.json::<AcpProviderUpdateResult>().await {
                        Ok(r) => r,
                        Err(e) => AcpProviderUpdateResult {
                            preset_id: provider.preset_id.clone(),
                            label: provider.label.clone(),
                            ok: false,
                            previous_version: provider.installed_version.clone(),
                            new_version: None,
                            strategy: provider.strategy,
                            stdout: String::new(),
                            stderr: String::new(),
                            error: Some(format!("Invalid update_acp_provider response: {}", e)),
                            finished_at: Utc::now().to_rfc3339(),
                        },
                    }
                }
                Ok(resp) => {
                    let status = resp.status();
                    let body = resp.text().await.unwrap_or_default();
                    AcpProviderUpdateResult {
                        preset_id: provider.preset_id.clone(),
                        label: provider.label.clone(),
                        ok: false,
                        previous_version: provider.installed_version.clone(),
                        new_version: None,
                        strategy: provider.strategy,
                        stdout: String::new(),
                        stderr: String::new(),
                        error: Some(format!(
                            "update_acp_provider failed (HTTP {}): {}",
                            status,
                            extract_error_detail(&body)
                        )),
                        finished_at: Utc::now().to_rfc3339(),
                    }
                }
                Err(e) => AcpProviderUpdateResult {
                    preset_id: provider.preset_id.clone(),
                    label: provider.label.clone(),
                    ok: false,
                    previous_version: provider.installed_version.clone(),
                    new_version: None,
                    strategy: AcpProviderUpdateStrategy::ManualOnly,
                    stdout: String::new(),
                    stderr: String::new(),
                    error: Some(format!("update_acp_provider request failed: {}", e)),
                    finished_at: Utc::now().to_rfc3339(),
                },
            };

            provider_results.push(result);
        }
    }

    cleanup_peer_endpoint(ssh_manager, &resolved).await;

    let failed_providers: Vec<&AcpProviderUpdateResult> =
        provider_results.iter().filter(|r| !r.ok).collect();
    if !failed_providers.is_empty() {
        let summary = failed_providers
            .iter()
            .map(|r| {
                format!(
                    "{}: {}",
                    r.label,
                    r.error.as_deref().unwrap_or("update failed")
                )
            })
            .collect::<Vec<_>>()
            .join("; ");
        return fail(
            format!(
                "{} of {} ACP provider update(s) failed: {}",
                failed_providers.len(),
                provider_results.len(),
                summary
            ),
            previous_server_version,
            new_server_version,
            server_updated,
            provider_results,
        );
    }

    if server_updated || !provider_results.is_empty() {
        emit_progress(
            event_sink,
            run_id,
            &node.id,
            &node.name,
            FleetNodeStage::Completed,
            Some(100),
            Some("Update completed".to_string()),
            None,
            None,
        );
        return FleetNodeUpdateOutcome {
            node_id: node.id.clone(),
            node_name: node.name.clone(),
            stage: FleetNodeStage::Completed,
            ok: true,
            server_updated,
            previous_server_version,
            new_server_version,
            provider_results,
            skip_reason: None,
            error: None,
            started_at,
            finished_at: Utc::now().to_rfc3339(),
        };
    }

    emit_progress(
        event_sink,
        run_id,
        &node.id,
        &node.name,
        FleetNodeStage::UpToDate,
        Some(100),
        Some("Already up to date".to_string()),
        None,
        None,
    );
    FleetNodeUpdateOutcome {
        node_id: node.id.clone(),
        node_name: node.name.clone(),
        stage: FleetNodeStage::UpToDate,
        ok: true,
        server_updated: false,
        previous_server_version: previous_server_version.clone(),
        new_server_version: previous_server_version,
        provider_results,
        skip_reason: None,
        error: None,
        started_at,
        finished_at: Utc::now().to_rfc3339(),
    }
}
