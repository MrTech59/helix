use std::collections::{HashMap, VecDeque};
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex as StdMutex};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{query, query_as};
use tokio::io::{AsyncBufReadExt, BufReader};

use crate::db::Db;
use crate::events::EventSink;
use crate::service::{emit_console, AcpConsoleEvent};

use super::config::{load_worktree_config, WorktreeConfig};
use super::copy::WorktreeBlockedPath;

pub const WORKTREE_HOOK_EVENT: &str = "worktree-hook-event";

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeRepoTrustRecord {
    pub repo_root: String,
    pub trusted: bool,
    pub config_hash: String,
    pub approved_at: Option<DateTime<Utc>>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeConfigStatus {
    pub repo_root: String,
    pub worktree_path: Option<String>,
    pub has_worktreeinclude: bool,
    pub yaml_source: Option<String>,
    pub include_patterns: Vec<String>,
    pub setup_commands: Vec<String>,
    pub teardown_commands: Vec<String>,
    pub hooks_hash: String,
    /// `"not_applicable" | "trusted" | "untrusted" | "changed"`
    pub trust_status: String,
    pub trusted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeHookLogLine {
    pub phase: String,
    pub command_index: usize,
    pub command: String,
    pub stream: String,
    pub line: String,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeHookEvent {
    pub session_id: String,
    pub repo_root: String,
    pub worktree_path: String,
    /// `"include" | "setup" | "teardown"`
    pub phase: String,
    /// `"running" | "output" | "completed" | "failed" | "awaiting_trust"`
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub command_index: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stream: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exit_code: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub copied_files: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blocked_paths: Option<Vec<WorktreeBlockedPath>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hooks_hash: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub setup_commands: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub teardown_commands: Option<Vec<String>>,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeHookRunResult {
    pub phase: String,
    /// `"completed" | "failed" | "awaiting_trust" | "skipped"`
    pub status: String,
    pub exit_code: Option<i32>,
    pub logs: Vec<WorktreeHookLogLine>,
    pub error: Option<String>,
}

/// Normalize a repository root path for consistent SQLite keying across Windows/Unix.
pub fn normalize_repo_root(path: &str) -> String {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let resolved = std::fs::canonicalize(trimmed)
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| trimmed.to_string());
    // Strip Windows verbatim prefix `\\?\` if present
    let cleaned = resolved
        .strip_prefix(r"\\?\")
        .unwrap_or(&resolved)
        .replace('\\', "/");
    cleaned.trim_end_matches('/').to_string()
}

pub async fn get_repo_trust_record(
    db: &Db,
    repo_root: &str,
) -> Result<Option<WorktreeRepoTrustRecord>, String> {
    let norm = normalize_repo_root(repo_root);
    query_as::<_, WorktreeRepoTrustRecord>(
        "SELECT repo_root, trusted, config_hash, approved_at, updated_at
         FROM worktree_repo_trust
         WHERE repo_root = ?",
    )
    .bind(&norm)
    .fetch_optional(db)
    .await
    .map_err(|e| e.to_string())
}

pub async fn get_repo_trust_status(
    db: &Db,
    repo_root: &str,
    config: &WorktreeConfig,
) -> Result<(String, bool), String> {
    if !config.has_hooks() {
        return Ok(("not_applicable".to_string(), true));
    }
    let rec = get_repo_trust_record(db, repo_root).await?;
    match rec {
        None => Ok(("untrusted".to_string(), false)),
        Some(r) if !r.trusted => Ok(("untrusted".to_string(), false)),
        Some(r) if r.config_hash != config.hooks_hash => Ok(("changed".to_string(), false)),
        Some(_) => Ok(("trusted".to_string(), true)),
    }
}

pub async fn set_repo_trust(
    db: &Db,
    repo_root: &str,
    trusted: bool,
    config_hash: Option<String>,
) -> Result<WorktreeRepoTrustRecord, String> {
    let norm = normalize_repo_root(repo_root);
    if norm.is_empty() {
        return Err("Repository root cannot be empty".to_string());
    }
    let effective_hash = match config_hash.filter(|h| !h.trim().is_empty()) {
        Some(h) => h,
        None => load_worktree_config(Path::new(repo_root))
            .map(|c| c.hooks_hash)
            .unwrap_or_default(),
    };
    let now = Utc::now();
    let approved_at = if trusted { Some(now) } else { None };
    query(
        "INSERT INTO worktree_repo_trust (repo_root, trusted, config_hash, approved_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(repo_root) DO UPDATE SET
           trusted = excluded.trusted,
           config_hash = excluded.config_hash,
           approved_at = excluded.approved_at,
           updated_at = excluded.updated_at",
    )
    .bind(&norm)
    .bind(if trusted { 1i64 } else { 0i64 })
    .bind(&effective_hash)
    .bind(approved_at)
    .bind(now)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    Ok(WorktreeRepoTrustRecord {
        repo_root: norm,
        trusted,
        config_hash: effective_hash,
        approved_at,
        updated_at: now,
    })
}

pub async fn get_worktree_config_status(
    db: &Db,
    repo_root: &str,
    worktree_path: Option<String>,
) -> Result<WorktreeConfigStatus, String> {
    let norm_repo = normalize_repo_root(repo_root);
    let config = load_worktree_config(Path::new(repo_root))?;
    let (trust_status, trusted) = get_repo_trust_status(db, repo_root, &config).await?;
    Ok(WorktreeConfigStatus {
        repo_root: norm_repo,
        worktree_path,
        has_worktreeinclude: config.has_worktreeinclude,
        yaml_source: config.yaml_source,
        include_patterns: config.include_patterns,
        setup_commands: config.setup,
        teardown_commands: config.teardown,
        hooks_hash: config.hooks_hash,
        trust_status,
        trusted,
    })
}

pub fn emit_worktree_hook_event(sink: Option<&Arc<dyn EventSink>>, event: WorktreeHookEvent) {
    if let Some(s) = sink {
        if let Ok(val) = serde_json::to_value(event) {
            s.emit(WORKTREE_HOOK_EVENT, val);
        }
    }
}

/// Execute `worktree.setup` or `worktree.teardown` commands sequentially in `worktree_path`,
/// verifying repo trust first and streaming stdout/stderr lines as events + console logs.
#[allow(clippy::too_many_arguments)]
pub async fn run_worktree_hooks(
    sink: Option<&Arc<dyn EventSink>>,
    console_logs: Option<&StdMutex<HashMap<String, VecDeque<AcpConsoleEvent>>>>,
    db: &Db,
    session_id: &str,
    repo_root: &str,
    worktree_path: &str,
    worktree_branch: Option<&str>,
    phase: &str,
    config: &WorktreeConfig,
) -> Result<WorktreeHookRunResult, String> {
    let commands = match phase {
        "setup" => &config.setup,
        "teardown" => &config.teardown,
        _ => return Err(format!("Unsupported worktree hook phase '{}'", phase)),
    };

    if commands.is_empty() {
        return Ok(WorktreeHookRunResult {
            phase: phase.to_string(),
            status: "skipped".to_string(),
            exit_code: None,
            logs: Vec::new(),
            error: None,
        });
    }

    let (trust_status, trusted) = get_repo_trust_status(db, repo_root, config).await?;
    if !trusted {
        let msg = if trust_status == "changed" {
            format!(
                "Worktree {} hooks modified since last approval; awaiting trust confirmation",
                phase
            )
        } else {
            format!(
                "Worktree {} hooks require repository trust approval before execution",
                phase
            )
        };
        emit_console(
            sink,
            console_logs,
            session_id,
            "info",
            Some(format!("worktree:{}", phase)),
            msg.clone(),
        );
        emit_worktree_hook_event(
            sink,
            WorktreeHookEvent {
                session_id: session_id.to_string(),
                repo_root: normalize_repo_root(repo_root),
                worktree_path: worktree_path.to_string(),
                phase: phase.to_string(),
                status: "awaiting_trust".to_string(),
                command_index: None,
                command: None,
                stream: Some("system".to_string()),
                line: Some(msg),
                exit_code: None,
                copied_files: None,
                blocked_paths: None,
                hooks_hash: Some(config.hooks_hash.clone()),
                setup_commands: Some(config.setup.clone()),
                teardown_commands: Some(config.teardown.clone()),
                timestamp: Utc::now().to_rfc3339(),
            },
        );
        return Ok(WorktreeHookRunResult {
            phase: phase.to_string(),
            status: "awaiting_trust".to_string(),
            exit_code: None,
            logs: Vec::new(),
            error: None,
        });
    }

    let mut all_logs: Vec<WorktreeHookLogLine> = Vec::new();
    let norm_repo = normalize_repo_root(repo_root);

    for (idx, cmd_str) in commands.iter().enumerate() {
        let ts = Utc::now().to_rfc3339();
        emit_console(
            sink,
            console_logs,
            session_id,
            "command",
            Some(format!("worktree:{}", phase)),
            format!("$ {}", cmd_str),
        );
        emit_worktree_hook_event(
            sink,
            WorktreeHookEvent {
                session_id: session_id.to_string(),
                repo_root: norm_repo.clone(),
                worktree_path: worktree_path.to_string(),
                phase: phase.to_string(),
                status: "running".to_string(),
                command_index: Some(idx),
                command: Some(cmd_str.clone()),
                stream: Some("system".to_string()),
                line: Some(format!("$ {}", cmd_str)),
                exit_code: None,
                copied_files: None,
                blocked_paths: None,
                hooks_hash: None,
                setup_commands: None,
                teardown_commands: None,
                timestamp: ts,
            },
        );

        let mut child_cmd = build_shell_command(cmd_str);
        child_cmd
            .current_dir(worktree_path)
            .env("HELIX_WORKTREE_PATH", worktree_path)
            .env("HELIX_REPO_ROOT", repo_root)
            .env("HELIX_SESSION_ID", session_id)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(br) = worktree_branch {
            child_cmd.env("HELIX_WORKTREE_BRANCH", br);
        }
        if let Some(enriched_path) = crate::acp::transports::enriched_process_path(None) {
            child_cmd.env("PATH", enriched_path);
        }

        let mut child = match child_cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                let err_msg = format!("Failed to spawn hook command '{}': {}", cmd_str, e);
                emit_console(
                    sink,
                    console_logs,
                    session_id,
                    "stderr",
                    Some(format!("worktree:{}", phase)),
                    err_msg.clone(),
                );
                emit_worktree_hook_event(
                    sink,
                    WorktreeHookEvent {
                        session_id: session_id.to_string(),
                        repo_root: norm_repo.clone(),
                        worktree_path: worktree_path.to_string(),
                        phase: phase.to_string(),
                        status: "failed".to_string(),
                        command_index: Some(idx),
                        command: Some(cmd_str.clone()),
                        stream: Some("stderr".to_string()),
                        line: Some(err_msg.clone()),
                        exit_code: None,
                        copied_files: None,
                        blocked_paths: None,
                        hooks_hash: None,
                        setup_commands: None,
                        teardown_commands: None,
                        timestamp: Utc::now().to_rfc3339(),
                    },
                );
                return Ok(WorktreeHookRunResult {
                    phase: phase.to_string(),
                    status: "failed".to_string(),
                    exit_code: None,
                    logs: all_logs,
                    error: Some(err_msg),
                });
            }
        };

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<(String, String)>();
        if let Some(out) = stdout {
            let tx_out = tx.clone();
            tokio::spawn(async move {
                let mut reader = BufReader::new(out).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    let _ = tx_out.send(("stdout".to_string(), line));
                }
            });
        }
        if let Some(err) = stderr {
            let tx_err = tx.clone();
            tokio::spawn(async move {
                let mut reader = BufReader::new(err).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    let _ = tx_err.send(("stderr".to_string(), line));
                }
            });
        }
        drop(tx);

        while let Some((stream, line)) = rx.recv().await {
            let line_ts = Utc::now().to_rfc3339();
            emit_console(
                sink,
                console_logs,
                session_id,
                &stream,
                Some(format!("worktree:{}", phase)),
                line.clone(),
            );
            emit_worktree_hook_event(
                sink,
                WorktreeHookEvent {
                    session_id: session_id.to_string(),
                    repo_root: norm_repo.clone(),
                    worktree_path: worktree_path.to_string(),
                    phase: phase.to_string(),
                    status: "output".to_string(),
                    command_index: Some(idx),
                    command: Some(cmd_str.clone()),
                    stream: Some(stream.clone()),
                    line: Some(line.clone()),
                    exit_code: None,
                    copied_files: None,
                    blocked_paths: None,
                    hooks_hash: None,
                    setup_commands: None,
                    teardown_commands: None,
                    timestamp: line_ts.clone(),
                },
            );
            all_logs.push(WorktreeHookLogLine {
                phase: phase.to_string(),
                command_index: idx,
                command: cmd_str.clone(),
                stream,
                line,
                timestamp: line_ts,
            });
        }

        let status = child
            .wait()
            .await
            .map_err(|e| format!("Failed waiting for hook command '{}': {}", cmd_str, e))?;
        let code = status.code();
        if !status.success() {
            let err_msg = format!(
                "Worktree {} hook failed (exit code {:?}): {}",
                phase, code, cmd_str
            );
            emit_console(
                sink,
                console_logs,
                session_id,
                "stderr",
                Some(format!("worktree:{}", phase)),
                err_msg.clone(),
            );
            emit_worktree_hook_event(
                sink,
                WorktreeHookEvent {
                    session_id: session_id.to_string(),
                    repo_root: norm_repo.clone(),
                    worktree_path: worktree_path.to_string(),
                    phase: phase.to_string(),
                    status: "failed".to_string(),
                    command_index: Some(idx),
                    command: Some(cmd_str.clone()),
                    stream: Some("stderr".to_string()),
                    line: Some(err_msg.clone()),
                    exit_code: code,
                    copied_files: None,
                    blocked_paths: None,
                    hooks_hash: None,
                    setup_commands: None,
                    teardown_commands: None,
                    timestamp: Utc::now().to_rfc3339(),
                },
            );
            return Ok(WorktreeHookRunResult {
                phase: phase.to_string(),
                status: "failed".to_string(),
                exit_code: code,
                logs: all_logs,
                error: Some(err_msg),
            });
        }
    }

    emit_console(
        sink,
        console_logs,
        session_id,
        "info",
        Some(format!("worktree:{}", phase)),
        format!("Worktree {} hooks completed", phase),
    );
    emit_worktree_hook_event(
        sink,
        WorktreeHookEvent {
            session_id: session_id.to_string(),
            repo_root: norm_repo,
            worktree_path: worktree_path.to_string(),
            phase: phase.to_string(),
            status: "completed".to_string(),
            command_index: None,
            command: None,
            stream: Some("system".to_string()),
            line: Some(format!("Worktree {} hooks completed", phase)),
            exit_code: Some(0),
            copied_files: None,
            blocked_paths: None,
            hooks_hash: None,
            setup_commands: None,
            teardown_commands: None,
            timestamp: Utc::now().to_rfc3339(),
        },
    );

    Ok(WorktreeHookRunResult {
        phase: phase.to_string(),
        status: "completed".to_string(),
        exit_code: Some(0),
        logs: all_logs,
        error: None,
    })
}

fn build_shell_command(command: &str) -> tokio::process::Command {
    #[cfg(windows)]
    {
        let mut cmd = tokio::process::Command::new("cmd");
        cmd.arg("/C").raw_arg(command);
        cmd.creation_flags(0x0800_0000);
        cmd
    }
    #[cfg(not(windows))]
    {
        let mut cmd = tokio::process::Command::new("sh");
        cmd.args(["-c", command]);
        cmd
    }
}
