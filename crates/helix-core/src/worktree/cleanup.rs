use std::path::{Path, PathBuf};

use super::git_cmd;

/// Outcome of a guarded automatic worktree cleanup attempt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SafeWorktreeCleanupOutcome {
    /// Worktree directory was removed and git metadata pruned.
    Removed { branch_deleted: bool },
    /// Skipped because the worktree has uncommitted or untracked changes.
    SkippedDirty,
    /// Skipped because the worktree branch has commits not merged into the target repo `HEAD`.
    SkippedUnmerged,
    /// Skipped because the target path resolves to the main repository itself.
    SkippedMainRepo,
    /// Worktree directory did not exist on disk (metadata was still pruned).
    NotFound { branch_deleted: bool },
}

/// Returns `true` if `worktree_path` does not exist or has no uncommitted/untracked changes.
pub fn is_worktree_clean(worktree_path: &str) -> bool {
    let trimmed = worktree_path.trim();
    if trimmed.is_empty() {
        return true;
    }
    let path = Path::new(trimmed);
    if !path.exists() {
        return true;
    }
    git_cmd(trimmed)
        .args(["status", "--porcelain"])
        .output()
        .map(|out| out.status.success() && String::from_utf8_lossy(&out.stdout).trim().is_empty())
        .unwrap_or(false)
}

/// Returns `true` if `branch` is an ancestor of `HEAD` in `repo_dir`.
pub fn is_branch_merged_into_target(repo_dir: &str, branch: &str) -> bool {
    let repo = repo_dir.trim();
    let br = branch.trim();
    if repo.is_empty() || br.is_empty() || !Path::new(repo).exists() {
        return false;
    }
    git_cmd(repo)
        .args(["merge-base", "--is-ancestor", br, "HEAD"])
        .output()
        .map(|out| out.status.success())
        .unwrap_or(false)
}

/// Resolves the main git repository root from a linked worktree path using
/// `git rev-parse --git-common-dir`. Returns `None` if `worktree_path` is not a git directory.
pub fn resolve_main_repo_root_from_worktree(worktree_path: &str) -> Option<String> {
    let trimmed = worktree_path.trim();
    if trimmed.is_empty() || !Path::new(trimmed).exists() {
        return None;
    }
    let out = git_cmd(trimmed)
        .args(["rev-parse", "--git-common-dir"])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if raw.is_empty() {
        return None;
    }
    let common_dir = if Path::new(&raw).is_absolute() {
        PathBuf::from(&raw)
    } else {
        Path::new(trimmed).join(&raw)
    };
    let canonical_common = std::fs::canonicalize(&common_dir).unwrap_or(common_dir);
    // For a standard non-bare repo, `--git-common-dir` points to `<repo>/.git`.
    let root = if canonical_common
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.eq_ignore_ascii_case(".git"))
    {
        canonical_common.parent()?.to_path_buf()
    } else {
        canonical_common
    };
    Some(root.to_string_lossy().to_string())
}

fn paths_refer_to_same_dir(a: &str, b: &str) -> bool {
    let pa = Path::new(a.trim());
    let pb = Path::new(b.trim());
    match (std::fs::canonicalize(pa), std::fs::canonicalize(pb)) {
        (Ok(ca), Ok(cb)) => ca == cb,
        _ => a.trim().eq_ignore_ascii_case(b.trim()),
    }
}

fn try_safe_delete_branch(repo_dir: &str, branch: Option<&str>) -> bool {
    let Some(br) = branch.map(str::trim).filter(|s| !s.is_empty()) else {
        return false;
    };
    // Never delete the currently checked-out branch in repo_dir, and always use `-d` (never `-D`)
    // so git itself refuses to delete unmerged branches.
    git_cmd(repo_dir)
        .args(["branch", "-d", br])
        .output()
        .map(|out| out.status.success())
        .unwrap_or(false)
}

/// Removes a git worktree, prunes stale worktree metadata, and optionally safe-deletes
/// its local branch (`git branch -d`, which only succeeds if merged).
pub fn remove_worktree_and_prune(
    repo_dir: &str,
    worktree_path: &str,
    branch: Option<&str>,
    force: bool,
    delete_merged_branch: bool,
) -> Result<bool, String> {
    let repo = repo_dir.trim();
    let wt = worktree_path.trim();
    if repo.is_empty() || wt.is_empty() {
        return Ok(false);
    }
    if paths_refer_to_same_dir(repo, wt) {
        return Err("Refusing to remove the main repository directory as a worktree".to_string());
    }

    let wt_pb = Path::new(wt);
    if wt_pb.exists() {
        let mut cmd = git_cmd(repo);
        cmd.arg("worktree").arg("remove");
        if force {
            cmd.arg("--force");
        }
        cmd.arg(wt);
        let out = cmd
            .output()
            .map_err(|e| format!("Failed to run git worktree remove: {}", e))?;
        if !out.status.success() {
            if force && wt_pb.exists() {
                std::fs::remove_dir_all(wt_pb)
                    .map_err(|e| format!("Failed to remove worktree directory: {}", e))?;
            } else {
                let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                return Err(if stderr.is_empty() {
                    "git worktree remove failed".to_string()
                } else {
                    stderr
                });
            }
        }
    }

    let _ = git_cmd(repo).args(["worktree", "prune"]).output();
    let branch_deleted = if delete_merged_branch {
        try_safe_delete_branch(repo, branch)
    } else {
        false
    };
    Ok(branch_deleted)
}

/// Safely cleans up a worktree only if it has no uncommitted changes and (when
/// `require_merged` is `true`) its branch is already merged into `repo_dir`'s `HEAD`.
pub fn cleanup_worktree_if_safe(
    repo_dir: &str,
    worktree_path: &str,
    branch: Option<&str>,
    require_merged: bool,
    delete_merged_branch: bool,
) -> Result<SafeWorktreeCleanupOutcome, String> {
    let repo = repo_dir.trim();
    let wt = worktree_path.trim();
    if repo.is_empty() || wt.is_empty() || !Path::new(repo).exists() {
        return Ok(SafeWorktreeCleanupOutcome::NotFound {
            branch_deleted: false,
        });
    }
    if paths_refer_to_same_dir(repo, wt) {
        return Ok(SafeWorktreeCleanupOutcome::SkippedMainRepo);
    }

    let wt_pb = Path::new(wt);
    if !wt_pb.exists() {
        let _ = git_cmd(repo).args(["worktree", "prune"]).output();
        let branch_deleted = if delete_merged_branch
            && branch
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .is_some_and(|b| !require_merged || is_branch_merged_into_target(repo, b))
        {
            try_safe_delete_branch(repo, branch)
        } else {
            false
        };
        return Ok(SafeWorktreeCleanupOutcome::NotFound { branch_deleted });
    }

    if !is_worktree_clean(wt) {
        return Ok(SafeWorktreeCleanupOutcome::SkippedDirty);
    }

    if require_merged {
        if let Some(br) = branch.map(str::trim).filter(|s| !s.is_empty()) {
            if !is_branch_merged_into_target(repo, br) {
                return Ok(SafeWorktreeCleanupOutcome::SkippedUnmerged);
            }
        }
    }

    // Safe to pass `force = true` now that we verified the worktree is clean and merged,
    // which prevents git worktree lockfiles or Windows quirks from blocking removal.
    let branch_deleted = remove_worktree_and_prune(repo, wt, branch, true, delete_merged_branch)?;
    Ok(SafeWorktreeCleanupOutcome::Removed { branch_deleted })
}
