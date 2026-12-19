use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::{watch, Mutex as TokioMutex};
use uuid::Uuid;

use crate::db::Db;
use crate::events::EventSink;
use crate::service::{self, AcpSessionManager};
use crate::teamwork::TeamworkSessionBinding;

use super::git_sync::{
    create_detached_worktree, fetch_git_bundle, fetch_remote_branch, remove_worktree,
    resolve_commit_sha,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "strategy", rename_all = "snake_case")]
pub enum RemoteSyncSpec {
    #[serde(rename_all = "camelCase")]
    GitBundle {
        bundle_url: String,
        bundle_token: String,
        #[serde(default)]
        commit_sha: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    GitRemote {
        #[serde(default)]
        remote: Option<String>,
        branch: String,
        #[serde(default)]
        commit_sha: Option<String>,
    },
    None,
}

impl Default for RemoteSyncSpec {
    fn default() -> Self {
        Self::None
    }
}

fn default_true() -> bool {
    true
}

fn default_max_continuations() -> usize {
    2
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteTaskSpec {
    #[serde(default)]
    pub remote_task_id: String,
    pub run_id: String,
    #[serde(default)]
    pub task_id: String,
    pub task_key: String,
    pub title: String,
    pub prompt: String,
    pub working_dir: String,
    #[serde(default)]
    pub sync: RemoteSyncSpec,
    #[serde(default = "default_true")]
    pub use_worktree: bool,
    #[serde(default)]
    pub agent_connection_id: Option<String>,
    #[serde(default)]
    pub config_options: HashMap<String, String>,
    pub coordinator_mcp_url: String,
    pub coordinator_mcp_token: String,
    #[serde(default = "default_true")]
    pub auto_approve: bool,
    #[serde(default = "default_max_continuations")]
    pub max_continuations: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteTaskAccepted {
    pub remote_task_id: String,
    pub status: String,
}

struct ActiveRemoteTask {
    cancel_tx: watch::Sender<bool>,
    local_session_id: Arc<TokioMutex<Option<String>>>,
}

/// Manages active remote Teamwork tasks executing on a peer `helix-server`.
#[derive(Default)]
pub struct PeerWorkerManager {
    active_tasks: Arc<TokioMutex<HashMap<String, ActiveRemoteTask>>>,
}

struct RemoteWorkerEventSink {
    inner: Arc<dyn EventSink>,
    remote_task_id: String,
    local_session_id: String,
}

impl EventSink for RemoteWorkerEventSink {
    fn emit(&self, event: &str, payload: Value) {
        if event == "prompt-update" {
            let sid = payload
                .get("session_id")
                .or_else(|| payload.get("sessionId"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if sid == self.local_session_id {
                let update = payload.get("update").unwrap_or(&payload);
                let kind = update.get("type").and_then(|v| v.as_str()).unwrap_or("");
                match kind {
                    "delta" => {
                        if let Some(delta) = update.get("delta").and_then(|v| v.as_str()) {
                            self.inner.emit(
                                "worker:chunk",
                                json!({
                                    "remoteTaskId": self.remote_task_id,
                                    "kind": "text",
                                    "delta": delta,
                                }),
                            );
                        }
                    }
                    "thoughtDelta" => {
                        if let Some(delta) = update.get("delta").and_then(|v| v.as_str()) {
                            self.inner.emit(
                                "worker:chunk",
                                json!({
                                    "remoteTaskId": self.remote_task_id,
                                    "kind": "thought",
                                    "delta": delta,
                                }),
                            );
                        }
                    }
                    "toolCall" => {
                        self.inner.emit(
                            "worker:tool_call",
                            json!({
                                "remoteTaskId": self.remote_task_id,
                                "toolCallId": update.get("toolCallId"),
                                "title": update.get("title"),
                                "name": update.get("name"),
                                "status": update.get("status"),
                                "kind": update.get("kind"),
                                "command": update.get("command"),
                                "output": update.get("output"),
                            }),
                        );
                    }
                    "usage" => {
                        self.inner.emit(
                            "worker:stats",
                            json!({
                                "remoteTaskId": self.remote_task_id,
                                "usage": update.get("usage"),
                            }),
                        );
                    }
                    "stop" => {
                        self.inner.emit(
                            "worker:stats",
                            json!({
                                "remoteTaskId": self.remote_task_id,
                                "stopReason": update.get("stopReason"),
                                "steps": update.get("steps"),
                                "llmMs": update.get("llmMs"),
                                "toolMs": update.get("toolMs"),
                                "ttftMs": update.get("ttftMs"),
                            }),
                        );
                    }
                    "error" => {
                        let msg = update
                            .get("message")
                            .and_then(|v| v.as_str())
                            .unwrap_or("Worker prompt error");
                        self.inner.emit(
                            "worker:status",
                            json!({
                                "remoteTaskId": self.remote_task_id,
                                "status": "error",
                                "message": msg,
                            }),
                        );
                    }
                    _ => {}
                }
            }
        }
        self.inner.emit(event, payload);
    }
}

fn expand_tilde(path: &str) -> String {
    let trimmed = path.trim();
    if trimmed == "~" || trimmed.starts_with("~/") || trimmed.starts_with("~\\") {
        let home = std::env::var("HOME")
            .ok()
            .filter(|s| !s.is_empty())
            .or_else(|| std::env::var("USERPROFILE").ok().filter(|s| !s.is_empty()));
        if let Some(h) = home {
            if trimmed == "~" {
                return h;
            }
            let rest = &trimmed[2..];
            return PathBuf::from(h).join(rest).to_string_lossy().to_string();
        }
    }
    trimmed.to_string()
}

fn emit_worker_status(
    sink: &Arc<dyn EventSink>,
    remote_task_id: &str,
    status: &str,
    message: Option<&str>,
) {
    sink.emit(
        "worker:status",
        json!({
            "remoteTaskId": remote_task_id,
            "status": status,
            "message": message,
        }),
    );
}

fn emit_worker_finished(
    sink: &Arc<dyn EventSink>,
    remote_task_id: &str,
    status: &str,
    error: Option<String>,
    duration_ms: u64,
) {
    sink.emit(
        "worker:finished",
        json!({
            "remoteTaskId": remote_task_id,
            "status": status,
            "error": error,
            "durationMs": duration_ms,
        }),
    );
}

impl PeerWorkerManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn start_task(
        &self,
        db: Db,
        acp_manager: Arc<AcpSessionManager>,
        event_sink: Arc<dyn EventSink>,
        mut spec: RemoteTaskSpec,
    ) -> Result<RemoteTaskAccepted, String> {
        if spec.working_dir.trim().is_empty() {
            return Err("workingDir is required".to_string());
        }
        if spec.prompt.trim().is_empty() {
            return Err("prompt is required".to_string());
        }
        if spec.run_id.trim().is_empty() {
            return Err("runId is required".to_string());
        }

        if spec.remote_task_id.trim().is_empty() {
            spec.remote_task_id = Uuid::new_v4().to_string();
        }
        if spec.task_id.trim().is_empty() {
            spec.task_id = spec.remote_task_id.clone();
        }

        let remote_task_id = spec.remote_task_id.clone();
        let (cancel_tx, cancel_rx) = watch::channel(false);
        let local_session_id_slot: Arc<TokioMutex<Option<String>>> = Arc::new(TokioMutex::new(None));

        {
            let mut map = self.active_tasks.lock().await;
            if map.contains_key(&remote_task_id) {
                return Err(format!(
                    "Remote task '{}' is already running",
                    remote_task_id
                ));
            }
            map.insert(
                remote_task_id.clone(),
                ActiveRemoteTask {
                    cancel_tx,
                    local_session_id: Arc::clone(&local_session_id_slot),
                },
            );
        }

        let active_tasks = Arc::clone(&self.active_tasks);
        let task_id_bg = remote_task_id.clone();

        tokio::spawn(async move {
            run_remote_task(
                db,
                acp_manager,
                event_sink,
                spec,
                cancel_rx,
                local_session_id_slot,
            )
            .await;
            active_tasks.lock().await.remove(&task_id_bg);
        });

        Ok(RemoteTaskAccepted {
            remote_task_id,
            status: "accepted".to_string(),
        })
    }

    pub async fn cancel_task(
        &self,
        acp_manager: &AcpSessionManager,
        event_sink: &Arc<dyn EventSink>,
        remote_task_id: &str,
    ) -> Result<(), String> {
        let (cancel_tx, session_slot) = {
            let map = self.active_tasks.lock().await;
            let Some(entry) = map.get(remote_task_id) else {
                return Err(format!("Remote task '{}' not found", remote_task_id));
            };
            (entry.cancel_tx.clone(), Arc::clone(&entry.local_session_id))
        };

        let _ = cancel_tx.send(true);
        emit_worker_status(
            event_sink,
            remote_task_id,
            "cancelling",
            Some("Cancellation requested by coordinator"),
        );

        if let Some(sid) = session_slot.lock().await.clone() {
            let _ = service::cancel_prompt(Some(Arc::clone(event_sink)), acp_manager, sid).await;
        }

        Ok(())
    }

    pub async fn is_active(&self, remote_task_id: &str) -> bool {
        self.active_tasks.lock().await.contains_key(remote_task_id)
    }
}

async fn sync_repository(
    working_dir: &str,
    sync: &RemoteSyncSpec,
) -> Result<Option<String>, String> {
    match sync {
        RemoteSyncSpec::GitBundle {
            bundle_url,
            bundle_token,
            commit_sha,
        } => {
            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(120))
                .build()
                .map_err(|e| format!("Failed to build HTTP client: {}", e))?;
            let resp = client
                .get(bundle_url)
                .header("Authorization", format!("Bearer {}", bundle_token.trim()))
                .send()
                .await
                .map_err(|e| format!("Failed to download git bundle from {}: {}", bundle_url, e))?;
            let status = resp.status();
            if !status.is_success() {
                let text = resp.text().await.unwrap_or_default();
                return Err(format!(
                    "Coordinator bundle endpoint returned {}: {}",
                    status,
                    text.trim()
                ));
            }
            let bytes = resp
                .bytes()
                .await
                .map_err(|e| format!("Failed to read git bundle body: {}", e))?;

            let temp_bundle = std::env::temp_dir().join(format!(
                "helix-peer-bundle-{}.bundle",
                Uuid::new_v4().simple()
            ));
            tokio::fs::write(&temp_bundle, &bytes)
                .await
                .map_err(|e| format!("Failed to write temporary bundle file: {}", e))?;

            let wd = working_dir.to_string();
            let expected = commit_sha.clone();
            let bundle_path = temp_bundle.clone();
            let fetch_res = tokio::task::spawn_blocking(move || {
                fetch_git_bundle(&wd, &bundle_path, expected.as_deref())
            })
            .await
            .map_err(|e| format!("Bundle fetch task failed: {}", e))?;

            let _ = tokio::fs::remove_file(&temp_bundle).await;
            fetch_res.map(Some)
        }
        RemoteSyncSpec::GitRemote {
            remote,
            branch,
            commit_sha,
        } => {
            let wd = working_dir.to_string();
            let remote_name = remote
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("origin")
                .to_string();
            let br = branch.clone();
            let expected = commit_sha.clone();
            let fetched = tokio::task::spawn_blocking(move || {
                let sha = fetch_remote_branch(&wd, &remote_name, &br)?;
                if let Some(exp) = expected.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    if sha != exp {
                        return Err(format!(
                            "Fetched remote branch commit {} does not match expected {}",
                            sha, exp
                        ));
                    }
                }
                Ok(sha)
            })
            .await
            .map_err(|e| format!("Remote fetch task failed: {}", e))??;
            Ok(Some(fetched))
        }
        RemoteSyncSpec::None => {
            let wd = working_dir.to_string();
            let sha = tokio::task::spawn_blocking(move || resolve_commit_sha(&wd, "HEAD").ok())
                .await
                .ok()
                .flatten();
            Ok(sha)
        }
    }
}

async fn run_remote_task(
    db: Db,
    acp_manager: Arc<AcpSessionManager>,
    event_sink: Arc<dyn EventSink>,
    spec: RemoteTaskSpec,
    mut cancel_rx: watch::Receiver<bool>,
    local_session_id_slot: Arc<TokioMutex<Option<String>>>,
) {
    let started = Instant::now();
    let remote_task_id = spec.remote_task_id.clone();
    let working_dir = expand_tilde(&spec.working_dir);

    let mut created_worktree: Option<PathBuf> = None;
    let mut created_project_id: Option<String> = None;
    let mut created_session_id: Option<String> = None;

    let outcome: Result<&'static str, String> = async {
        if *cancel_rx.borrow() {
            return Ok("cancelled");
        }

        emit_worker_status(
            &event_sink,
            &remote_task_id,
            "syncing",
            Some("Syncing repository"),
        );

        let synced_sha = sync_repository(&working_dir, &spec.sync).await?;

        if *cancel_rx.borrow() {
            return Ok("cancelled");
        }

        let effective_working_dir = if spec.use_worktree {
            let target_sha = match synced_sha {
                Some(sha) => sha,
                None => {
                    let wd = working_dir.clone();
                    tokio::task::spawn_blocking(move || resolve_commit_sha(&wd, "HEAD"))
                        .await
                        .map_err(|e| format!("Failed resolving HEAD: {}", e))??
                }
            };
            emit_worker_status(
                &event_sink,
                &remote_task_id,
                "preparing_worktree",
                Some("Creating isolated git worktree"),
            );
            let wd = working_dir.clone();
            let wt_name = format!("remote-{}", remote_task_id);
            let wt_path = tokio::task::spawn_blocking(move || {
                create_detached_worktree(&wd, &wt_name, &target_sha)
            })
            .await
            .map_err(|e| format!("Worktree creation task failed: {}", e))??;
            let wt_str = wt_path.to_string_lossy().to_string();
            created_worktree = Some(wt_path);
            wt_str
        } else {
            working_dir.clone()
        };

        if *cancel_rx.borrow() {
            return Ok("cancelled");
        }

        let agent_id = match spec
            .agent_connection_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(id) => Some(id.to_string()),
            None => service::list_agent_connections(&db)
                .await
                .ok()
                .and_then(|list| list.into_iter().next().map(|a| a.id)),
        };

        let proj_name = format!("__helix_remote_worker_{}", &remote_task_id[..8.min(remote_task_id.len())]);
        let perm_policy = if spec.auto_approve {
            Some("allow_all".to_string())
        } else {
            None
        };
        let project = service::create_project(
            &db,
            proj_name,
            "Ephemeral remote worker project".to_string(),
            String::new(),
            effective_working_dir,
            agent_id.clone(),
            None,
            perm_policy,
        )
        .await?;
        created_project_id = Some(project.id.clone());

        let sess_title = format!("[Remote {}] {}", spec.task_key, spec.title);
        let session = service::create_session(
            &db,
            Some(project.id.clone()),
            sess_title,
            agent_id,
        )
        .await?;
        created_session_id = Some(session.id.clone());
        *local_session_id_slot.lock().await = Some(session.id.clone());

        if spec.auto_approve {
            acp_manager
                .session_allow_all
                .lock()
                .await
                .insert(session.id.clone());
        }
        acp_manager
            .browser_pool
            .mark_headless_only(&session.id)
            .await;

        acp_manager.teamwork_session_bindings.lock().await.insert(
            session.id.clone(),
            TeamworkSessionBinding::RemoteWorker {
                run_id: spec.run_id.clone(),
                task_id: spec.task_id.clone(),
                task_key: spec.task_key.clone(),
                remote_task_id: remote_task_id.clone(),
                coordinator_mcp_url: spec.coordinator_mcp_url.clone(),
                coordinator_mcp_token: spec.coordinator_mcp_token.clone(),
            },
        );

        let worker_sink: Arc<dyn EventSink> = Arc::new(RemoteWorkerEventSink {
            inner: Arc::clone(&event_sink),
            remote_task_id: remote_task_id.clone(),
            local_session_id: session.id.clone(),
        });

        if !spec.config_options.is_empty()
            && service::connect_acp_session(
                Some(Arc::clone(&worker_sink)),
                &db,
                &acp_manager,
                session.id.clone(),
            )
            .await
            .is_ok()
        {
            for (k, v) in &spec.config_options {
                if !v.trim().is_empty() {
                    let _ = service::set_session_config_option(
                        Some(Arc::clone(&worker_sink)),
                        &db,
                        &acp_manager,
                        session.id.clone(),
                        k.clone(),
                        v.clone(),
                    )
                    .await;
                }
            }
        }

        if *cancel_rx.borrow() {
            return Ok("cancelled");
        }

        emit_worker_status(
            &event_sink,
            &remote_task_id,
            "running",
            Some("Executing remote worker prompt"),
        );

        let prompt_fut = service::send_prompt(
            Some(Arc::clone(&worker_sink)),
            &db,
            &acp_manager,
            session.id.clone(),
            spec.prompt.clone(),
            None,
        );

        tokio::select! {
            res = prompt_fut => {
                if *cancel_rx.borrow() {
                    Ok("cancelled")
                } else {
                    res?;
                    Ok("completed")
                }
            }
            _ = async {
                while !*cancel_rx.borrow() {
                    if cancel_rx.changed().await.is_err() {
                        break;
                    }
                }
            } => {
                let _ = service::cancel_prompt(
                    Some(Arc::clone(&worker_sink)),
                    &acp_manager,
                    session.id.clone(),
                )
                .await;
                Ok("cancelled")
            }
        }
    }
    .await;

    // Guaranteed cleanup regardless of success, failure, or cancellation.
    if let Some(sid) = created_session_id {
        acp_manager
            .teamwork_session_bindings
            .lock()
            .await
            .remove(&sid);
        acp_manager.session_allow_all.lock().await.remove(&sid);
        acp_manager.browser_pool.close_session(&sid).await;
        if let Some(cached) = acp_manager.sessions.lock().await.remove(&sid) {
            let _ = cached.client.close().await;
        }
        let _ = service::delete_session(&db, &acp_manager, sid).await;
    }
    if let Some(pid) = created_project_id {
        let _ = service::delete_project(&db, &acp_manager, pid).await;
    }
    if let Some(wt_path) = created_worktree {
        let wd = working_dir.clone();
        let _ = tokio::task::spawn_blocking(move || remove_worktree(&wd, &wt_path)).await;
    }

    let duration_ms = started.elapsed().as_millis() as u64;
    match outcome {
        Ok(final_status) => {
            emit_worker_finished(&event_sink, &remote_task_id, final_status, None, duration_ms);
        }
        Err(err) => {
            emit_worker_finished(&event_sink, &remote_task_id, "failed", Some(err), duration_ms);
        }
    }
}

/// Resolve the git working directory for a Teamwork run on the coordinator.
pub async fn resolve_run_working_dir(db: &Db, run_id: &str) -> Result<PathBuf, String> {
    let run = crate::teamwork::get_teamwork_run(db, run_id).await?;
    let session = service::get_session(db, run.session_id).await?;
    if let Some(wt) = session
        .worktree_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return Ok(PathBuf::from(wt));
    }
    if let Some(pid) = session.project_id.as_deref() {
        if let Ok(proj) = service::get_project(db, pid.to_string()).await {
            let wd = proj.working_dir.trim();
            if !wd.is_empty() {
                return Ok(PathBuf::from(wd));
            }
        }
    }
    let cwd = std::env::current_dir()
        .map_err(|e| format!("Failed to resolve current working directory: {}", e))?;
    Ok(cwd)
}

/// Helper to check whether a directory is a git repo.
pub fn is_git_repo(path: &Path) -> bool {
    path.exists()
        && super::git_sync::resolve_repo_root(&path.to_string_lossy()).is_ok()
}
