use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{query, query_as};
use uuid::Uuid;

use crate::db::Db;
use crate::events::EventSink;

use super::git_cmd;
use super::hooks::normalize_repo_root;

pub const WORKTREE_CHECKPOINT_CREATED_EVENT: &str = "worktree-checkpoint-created";
pub const WORKTREE_CHECKPOINT_RESTORED_EVENT: &str = "worktree-checkpoint-restored";

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeCheckpoint {
    pub id: String,
    pub session_id: String,
    pub turn_id: String,
    pub message_id: Option<String>,
    pub worktree_path: String,
    pub repo_root: String,
    pub git_ref: String,
    pub commit_sha: String,
    pub head_sha: String,
    pub tree_sha: String,
    pub prompt_preview: String,
    pub changed_files_count: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointAffectedFile {
    pub path: String,
    /// `"revert"` (modified since checkpoint), `"delete"` (added since checkpoint), `"restore"` (deleted since checkpoint)
    pub action: String,
    pub status_code: String,
    pub insertions: i64,
    pub deletions: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointRestorePreview {
    pub checkpoint: WorktreeCheckpoint,
    pub affected_files: Vec<CheckpointAffectedFile>,
    pub head_will_reset: bool,
    pub current_head_sha: String,
    pub target_head_sha: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointRestoreResult {
    pub checkpoint: WorktreeCheckpoint,
    pub restored_files_count: usize,
    pub head_reset: bool,
}

#[derive(Debug, Clone)]
pub struct GitCheckpointSnapshot {
    pub repo_root: String,
    pub git_ref: String,
    pub commit_sha: String,
    pub head_sha: String,
    pub tree_sha: String,
    pub changed_files_count: i64,
}

struct TempIndexGuard {
    path: PathBuf,
}

impl TempIndexGuard {
    fn new() -> Self {
        let name = format!("helix-cp-idx-{}", Uuid::new_v4().simple());
        let path = std::env::temp_dir().join(name);
        let _ = std::fs::remove_file(&path);
        Self { path }
    }
}

impl Drop for TempIndexGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

fn sanitize_ref_segment(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "default".to_string()
    } else {
        cleaned
    }
}

/// Build a git tree object representing the entire current working tree
/// (tracked edits, deletions, and untracked non-ignored files) without touching
/// the real `.git/index` or working tree.
fn snapshot_worktree_to_tree(worktree_path: &str, head_sha: &str) -> Result<String, String> {
    let tmp_idx = TempIndexGuard::new();
    let idx_str = tmp_idx.path.to_string_lossy().to_string();

    // Seed temp index with HEAD
    let read_out = git_cmd(worktree_path)
        .env("GIT_INDEX_FILE", &idx_str)
        .args(["read-tree", head_sha])
        .output()
        .map_err(|e| format!("Failed to run git read-tree: {}", e))?;
    if !read_out.status.success() {
        return Err(format!(
            "git read-tree failed: {}",
            String::from_utf8_lossy(&read_out.stderr).trim()
        ));
    }

    // Stage all working tree changes including untracked (non-ignored) files into temp index
    let add_out = git_cmd(worktree_path)
        .env("GIT_INDEX_FILE", &idx_str)
        .args(["add", "-A"])
        .output()
        .map_err(|e| format!("Failed to run git add -A for checkpoint: {}", e))?;
    if !add_out.status.success() {
        return Err(format!(
            "git add -A failed: {}",
            String::from_utf8_lossy(&add_out.stderr).trim()
        ));
    }

    let write_out = git_cmd(worktree_path)
        .env("GIT_INDEX_FILE", &idx_str)
        .args(["write-tree"])
        .output()
        .map_err(|e| format!("Failed to run git write-tree: {}", e))?;
    if !write_out.status.success() {
        return Err(format!(
            "git write-tree failed: {}",
            String::from_utf8_lossy(&write_out.stderr).trim()
        ));
    }

    Ok(String::from_utf8_lossy(&write_out.stdout)
        .trim()
        .to_string())
}

fn resolve_head_sha(dir: &str) -> Result<String, String> {
    let out = git_cmd(dir)
        .args(["rev-parse", "--verify", "HEAD"])
        .output()
        .map_err(|e| format!("Failed to run git rev-parse HEAD: {}", e))?;
    if !out.status.success() {
        return Err(format!(
            "Repository has no valid HEAD commit: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

fn resolve_common_repo_root(worktree_path: &str) -> Result<String, String> {
    let out = git_cmd(worktree_path)
        .args(["rev-parse", "--git-common-dir"])
        .output()
        .map_err(|e| format!("Failed to run git rev-parse --git-common-dir: {}", e))?;
    if !out.status.success() {
        return Err("Not a valid git worktree".to_string());
    }
    let common_raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let common_path = if std::path::Path::new(&common_raw).is_absolute() {
        PathBuf::from(&common_raw)
    } else {
        std::path::Path::new(worktree_path).join(&common_raw)
    };
    let root = if common_path
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.eq_ignore_ascii_case(".git"))
    {
        common_path
            .parent()
            .unwrap_or(&common_path)
            .to_string_lossy()
            .to_string()
    } else {
        common_path.to_string_lossy().to_string()
    };
    Ok(normalize_repo_root(&root))
}

/// Capture a lightweight git checkpoint at `refs/helix/checkpoints/<session_id>/<turn_id>`
/// including tracked edits, deletions, and untracked non-ignored files.
pub fn create_git_checkpoint(
    worktree_path: &str,
    session_id: &str,
    turn_id: &str,
) -> Result<GitCheckpointSnapshot, String> {
    let head_sha = resolve_head_sha(worktree_path)?;
    let repo_root = resolve_common_repo_root(worktree_path)?;
    let tree_sha = snapshot_worktree_to_tree(worktree_path, &head_sha)?;

    // Count files differing from HEAD
    let diff_out = git_cmd(worktree_path)
        .args(["diff-tree", "-r", "--name-only", &head_sha, &tree_sha])
        .output()
        .map_err(|e| format!("Failed to diff checkpoint tree: {}", e))?;
    let changed_files_count = if diff_out.status.success() {
        String::from_utf8_lossy(&diff_out.stdout)
            .lines()
            .filter(|l| !l.trim().is_empty())
            .count() as i64
    } else {
        0
    };

    let commit_msg = format!("Helix checkpoint {} {}", session_id, turn_id);
    let commit_out = git_cmd(worktree_path)
        .env("GIT_AUTHOR_NAME", "Helix")
        .env("GIT_AUTHOR_EMAIL", "helix@local")
        .env("GIT_COMMITTER_NAME", "Helix")
        .env("GIT_COMMITTER_EMAIL", "helix@local")
        .args(["commit-tree", &tree_sha, "-p", &head_sha, "-m", &commit_msg])
        .output()
        .map_err(|e| format!("Failed to run git commit-tree: {}", e))?;
    if !commit_out.status.success() {
        return Err(format!(
            "git commit-tree failed: {}",
            String::from_utf8_lossy(&commit_out.stderr).trim()
        ));
    }
    let commit_sha = String::from_utf8_lossy(&commit_out.stdout)
        .trim()
        .to_string();

    let git_ref = format!(
        "refs/helix/checkpoints/{}/{}",
        sanitize_ref_segment(session_id),
        sanitize_ref_segment(turn_id)
    );

    let ref_out = git_cmd(worktree_path)
        .args(["update-ref", &git_ref, &commit_sha])
        .output()
        .map_err(|e| format!("Failed to run git update-ref: {}", e))?;
    if !ref_out.status.success() {
        return Err(format!(
            "git update-ref failed: {}",
            String::from_utf8_lossy(&ref_out.stderr).trim()
        ));
    }

    Ok(GitCheckpointSnapshot {
        repo_root,
        git_ref,
        commit_sha,
        head_sha,
        tree_sha,
        changed_files_count,
    })
}

/// Compute the preview of files that will be modified, deleted, or restored
/// if `checkpoint` is restored onto its worktree right now.
pub fn preview_git_checkpoint_restore(
    checkpoint: &WorktreeCheckpoint,
) -> Result<CheckpointRestorePreview, String> {
    let wt = &checkpoint.worktree_path;
    if !std::path::Path::new(wt).is_dir() {
        return Err(format!("Worktree directory no longer exists: {}", wt));
    }

    // Verify checkpoint ref/tree still exists
    let verify = git_cmd(wt)
        .args(["rev-parse", "--verify", &checkpoint.git_ref])
        .output()
        .map_err(|e| format!("Failed to verify checkpoint ref: {}", e))?;
    if !verify.status.success() {
        return Err(format!(
            "Checkpoint git ref '{}' no longer exists",
            checkpoint.git_ref
        ));
    }

    let current_head_sha = resolve_head_sha(wt)?;
    let current_tree_sha = snapshot_worktree_to_tree(wt, &current_head_sha)?;

    let status_out = git_cmd(wt)
        .args([
            "diff-tree",
            "-r",
            "--name-status",
            "-z",
            &current_tree_sha,
            &checkpoint.tree_sha,
        ])
        .output()
        .map_err(|e| format!("Failed to diff current state against checkpoint: {}", e))?;
    if !status_out.status.success() {
        return Err(format!(
            "git diff-tree failed: {}",
            String::from_utf8_lossy(&status_out.stderr).trim()
        ));
    }

    let numstat_out = git_cmd(wt)
        .args([
            "diff-tree",
            "-r",
            "--numstat",
            "-z",
            &current_tree_sha,
            &checkpoint.tree_sha,
        ])
        .output()
        .ok();
    let mut stats_map: HashMap<String, (i64, i64)> = HashMap::new();
    if let Some(ns) = numstat_out.filter(|o| o.status.success()) {
        for chunk in ns.stdout.split(|&b| b == 0) {
            if chunk.is_empty() {
                continue;
            }
            let s = String::from_utf8_lossy(chunk);
            let mut parts = s.splitn(3, '\t');
            if let (Some(ins), Some(del), Some(path)) = (parts.next(), parts.next(), parts.next()) {
                let i = ins.parse::<i64>().unwrap_or(0);
                let d = del.parse::<i64>().unwrap_or(0);
                stats_map.insert(path.to_string(), (i, d));
            }
        }
    }

    let mut affected_files = Vec::new();
    let tokens: Vec<String> = status_out
        .stdout
        .split(|&b| b == 0)
        .filter(|c| !c.is_empty())
        .map(|c| String::from_utf8_lossy(c).to_string())
        .collect();

    let mut i = 0;
    while i + 1 < tokens.len() {
        let code = &tokens[i];
        let path = &tokens[i + 1];
        i += 2;

        let short_code = code.chars().next().unwrap_or('M').to_string();
        let action = match short_code.as_str() {
            "D" => "delete",
            "A" => "restore",
            _ => "revert",
        }
        .to_string();
        let (insertions, deletions) = stats_map.get(path).copied().unwrap_or((0, 0));
        affected_files.push(CheckpointAffectedFile {
            path: path.clone(),
            action,
            status_code: short_code,
            insertions,
            deletions,
        });
    }

    Ok(CheckpointRestorePreview {
        head_will_reset: current_head_sha != checkpoint.head_sha,
        current_head_sha,
        target_head_sha: checkpoint.head_sha.clone(),
        checkpoint: checkpoint.clone(),
        affected_files,
    })
}

/// Cleanly restore the worktree to the exact state captured in `checkpoint`,
/// rolling back commits, tracked edits, deletions, and untracked files while
/// preserving gitignored files (e.g., `.env`, caches).
pub fn restore_git_checkpoint(
    checkpoint: &WorktreeCheckpoint,
) -> Result<CheckpointRestoreResult, String> {
    let preview = preview_git_checkpoint_restore(checkpoint)?;
    let wt = &checkpoint.worktree_path;

    // 1. Reset HEAD and tracked files to checkpoint.head_sha
    let reset_hard = git_cmd(wt)
        .args(["reset", "--hard", &checkpoint.head_sha])
        .output()
        .map_err(|e| format!("Failed to run git reset --hard: {}", e))?;
    if !reset_hard.status.success() {
        return Err(format!(
            "git reset --hard failed: {}",
            String::from_utf8_lossy(&reset_hard.stderr).trim()
        ));
    }

    // 2. Remove untracked non-ignored files added after the checkpoint (preserves gitignored files)
    let clean_out = git_cmd(wt)
        .args(["clean", "-fd"])
        .output()
        .map_err(|e| format!("Failed to run git clean -fd: {}", e))?;
    if !clean_out.status.success() {
        return Err(format!(
            "git clean -fd failed: {}",
            String::from_utf8_lossy(&clean_out.stderr).trim()
        ));
    }

    // 3. Materialize the exact checkpoint tree (tracked edits + untracked files at checkpoint time)
    let read_tree = git_cmd(wt)
        .args(["read-tree", "--reset", "-u", &checkpoint.tree_sha])
        .output()
        .map_err(|e| format!("Failed to run git read-tree --reset -u: {}", e))?;
    if !read_tree.status.success() {
        return Err(format!(
            "git read-tree --reset -u failed: {}",
            String::from_utf8_lossy(&read_tree.stderr).trim()
        ));
    }

    // 4. Reset index back to HEAD so untracked files remain untracked and edits remain unstaged
    let reset_mixed = git_cmd(wt)
        .args(["reset", "--mixed", &checkpoint.head_sha])
        .output()
        .map_err(|e| format!("Failed to run git reset --mixed: {}", e))?;
    if !reset_mixed.status.success() {
        return Err(format!(
            "git reset --mixed failed: {}",
            String::from_utf8_lossy(&reset_mixed.stderr).trim()
        ));
    }

    Ok(CheckpointRestoreResult {
        checkpoint: checkpoint.clone(),
        restored_files_count: preview.affected_files.len(),
        head_reset: preview.head_will_reset,
    })
}

/// Delete all git checkpoint refs for a session (`refs/helix/checkpoints/<session_id>/*`)
/// plus any explicitly provided `known_refs`.
pub fn prune_git_checkpoints_for_session(
    repo_or_worktree_dir: &str,
    session_id: &str,
    known_refs: &[String],
) -> usize {
    if repo_or_worktree_dir.trim().is_empty()
        || !std::path::Path::new(repo_or_worktree_dir).exists()
    {
        return 0;
    }

    let mut refs_to_delete: Vec<String> = known_refs.to_vec();
    let prefix = format!(
        "refs/helix/checkpoints/{}/",
        sanitize_ref_segment(session_id)
    );
    if let Ok(out) = git_cmd(repo_or_worktree_dir)
        .args(["for-each-ref", "--format=%(refname)", &prefix])
        .output()
    {
        if out.status.success() {
            for line in String::from_utf8_lossy(&out.stdout).lines() {
                let r = line.trim();
                if !r.is_empty() && !refs_to_delete.iter().any(|x| x == r) {
                    refs_to_delete.push(r.to_string());
                }
            }
        }
    }

    let mut pruned = 0usize;
    for git_ref in refs_to_delete {
        if let Ok(out) = git_cmd(repo_or_worktree_dir)
            .args(["update-ref", "-d", &git_ref])
            .output()
        {
            if out.status.success() {
                pruned += 1;
            }
        }
    }
    pruned
}

/// Create a git checkpoint and persist it to SQLite, emitting `worktree-checkpoint-created`.
#[allow(clippy::too_many_arguments)]
pub async fn create_and_store_checkpoint(
    db: &Db,
    sink: Option<&Arc<dyn EventSink>>,
    session_id: &str,
    turn_id: Option<String>,
    message_id: Option<String>,
    worktree_path: &str,
    prompt_preview: &str,
) -> Result<WorktreeCheckpoint, String> {
    let tid = turn_id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().simple().to_string()[..12].to_string());
    let wt = worktree_path.to_string();
    let sid = session_id.to_string();
    let tid_clone = tid.clone();

    let snapshot = tokio::task::spawn_blocking(move || create_git_checkpoint(&wt, &sid, &tid_clone))
        .await
        .map_err(|e| format!("Checkpoint task failed: {}", e))??;

    let id = Uuid::new_v4().to_string();
    let now = Utc::now();
    let preview: String = prompt_preview.trim().chars().take(120).collect();

    query(
        "INSERT INTO worktree_checkpoints (
            id, session_id, turn_id, message_id, worktree_path, repo_root,
            git_ref, commit_sha, head_sha, tree_sha, prompt_preview,
            changed_files_count, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(session_id)
    .bind(&tid)
    .bind(&message_id)
    .bind(worktree_path)
    .bind(&snapshot.repo_root)
    .bind(&snapshot.git_ref)
    .bind(&snapshot.commit_sha)
    .bind(&snapshot.head_sha)
    .bind(&snapshot.tree_sha)
    .bind(&preview)
    .bind(snapshot.changed_files_count)
    .bind(now)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    let checkpoint = WorktreeCheckpoint {
        id,
        session_id: session_id.to_string(),
        turn_id: tid,
        message_id,
        worktree_path: worktree_path.to_string(),
        repo_root: snapshot.repo_root,
        git_ref: snapshot.git_ref,
        commit_sha: snapshot.commit_sha,
        head_sha: snapshot.head_sha,
        tree_sha: snapshot.tree_sha,
        prompt_preview: preview,
        changed_files_count: snapshot.changed_files_count,
        created_at: now,
    };

    if let Some(s) = sink {
        if let Ok(val) = serde_json::to_value(&checkpoint) {
            s.emit(WORKTREE_CHECKPOINT_CREATED_EVENT, val);
        }
    }

    Ok(checkpoint)
}

pub async fn list_checkpoints_for_session(
    db: &Db,
    session_id: &str,
) -> Result<Vec<WorktreeCheckpoint>, String> {
    query_as::<_, WorktreeCheckpoint>(
        "SELECT id, session_id, turn_id, message_id, worktree_path, repo_root,
                git_ref, commit_sha, head_sha, tree_sha, prompt_preview,
                changed_files_count, created_at
         FROM worktree_checkpoints
         WHERE session_id = ?
         ORDER BY created_at DESC",
    )
    .bind(session_id)
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())
}

pub async fn get_checkpoint(db: &Db, checkpoint_id: &str) -> Result<WorktreeCheckpoint, String> {
    query_as::<_, WorktreeCheckpoint>(
        "SELECT id, session_id, turn_id, message_id, worktree_path, repo_root,
                git_ref, commit_sha, head_sha, tree_sha, prompt_preview,
                changed_files_count, created_at
         FROM worktree_checkpoints
         WHERE id = ?",
    )
    .bind(checkpoint_id)
    .fetch_optional(db)
    .await
    .map_err(|e| e.to_string())?
    .ok_or_else(|| format!("Checkpoint '{}' not found", checkpoint_id))
}

pub async fn preview_checkpoint_restore(
    db: &Db,
    checkpoint_id: &str,
) -> Result<CheckpointRestorePreview, String> {
    let checkpoint = get_checkpoint(db, checkpoint_id).await?;
    tokio::task::spawn_blocking(move || preview_git_checkpoint_restore(&checkpoint))
        .await
        .map_err(|e| format!("Checkpoint preview task failed: {}", e))?
}

pub async fn restore_checkpoint(
    db: &Db,
    sink: Option<&Arc<dyn EventSink>>,
    checkpoint_id: &str,
) -> Result<CheckpointRestoreResult, String> {
    let checkpoint = get_checkpoint(db, checkpoint_id).await?;
    let result = tokio::task::spawn_blocking(move || restore_git_checkpoint(&checkpoint))
        .await
        .map_err(|e| format!("Checkpoint restore task failed: {}", e))??;

    if let Some(s) = sink {
        if let Ok(val) = serde_json::to_value(&result) {
            s.emit(WORKTREE_CHECKPOINT_RESTORED_EVENT, val);
        }
    }

    Ok(result)
}

/// Prune all git checkpoint refs and SQLite rows for the given `session_ids`.
pub async fn prune_checkpoints_for_sessions(
    db: &Db,
    session_ids: &[String],
) -> Result<usize, String> {
    let mut total_pruned = 0usize;
    for sid in session_ids {
        let rows = list_checkpoints_for_session(db, sid).await.unwrap_or_default();
        if !rows.is_empty() {
            // Group refs by repo_root (fallback to worktree_path)
            let mut by_repo: HashMap<String, Vec<String>> = HashMap::new();
            for row in &rows {
                let target_dir = if std::path::Path::new(&row.repo_root).exists() {
                    row.repo_root.clone()
                } else {
                    row.worktree_path.clone()
                };
                by_repo
                    .entry(target_dir)
                    .or_default()
                    .push(row.git_ref.clone());
            }
            for (dir, refs) in by_repo {
                let sid_clone = sid.clone();
                let count = tokio::task::spawn_blocking(move || {
                    prune_git_checkpoints_for_session(&dir, &sid_clone, &refs)
                })
                .await
                .unwrap_or(0);
                total_pruned += count;
            }
        }
        let _ = query("DELETE FROM worktree_checkpoints WHERE session_id = ?")
            .bind(sid)
            .execute(db)
            .await;
    }
    Ok(total_pruned)
}
