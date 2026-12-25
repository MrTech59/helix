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

/// Best-effort non-destructive fetch of the primary remote (e.g. `origin`) so
/// remote default branch refs (`origin/main`, `origin/master`, `origin/HEAD`) reflect
/// externally merged PRs even when local `HEAD` has not been pulled yet.
pub fn fetch_remote_default_refs(repo_dir: &str) {
    let repo = repo_dir.trim();
    if repo.is_empty() || !Path::new(repo).exists() {
        return;
    }
    let remotes_out = match git_cmd(repo).args(["remote"]).output() {
        Ok(out) if out.status.success() => out,
        _ => return,
    };
    let remotes_str = String::from_utf8_lossy(&remotes_out.stdout);
    let remotes: Vec<&str> = remotes_str
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    let Some(remote) = remotes
        .iter()
        .copied()
        .find(|r| *r == "origin")
        .or_else(|| remotes.first().copied())
    else {
        return;
    };

    let _ = git_cmd(repo)
        .env("GIT_TERMINAL_PROMPT", "0")
        .args(["fetch", "--prune", "--no-tags", remote])
        .output();
}

fn rev_parse_quiet(repo: &str, rev: &str) -> Option<String> {
    let out = git_cmd(repo)
        .args(["rev-parse", "--verify", "--quiet", rev])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let sha = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if sha.is_empty() {
        None
    } else {
        Some(sha)
    }
}

fn resolve_merge_target_refs(repo: &str) -> Vec<String> {
    let mut candidates: Vec<String> = vec!["HEAD".to_string()];

    // Check origin/HEAD symbolic ref first (most accurate remote default branch).
    if let Ok(out) = git_cmd(repo)
        .args(["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"])
        .output()
    {
        if out.status.success() {
            let sym = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !sym.is_empty() {
                candidates.push(sym);
            }
        }
    }

    // Also check common remote default branch names if present.
    for fallback in ["refs/remotes/origin/main", "refs/remotes/origin/master"] {
        if rev_parse_quiet(repo, fallback).is_some() {
            candidates.push(fallback.to_string());
        }
    }

    let mut seen_shas = std::collections::HashSet::new();
    let mut unique_refs = Vec::new();
    for r in candidates {
        if let Some(sha) = rev_parse_quiet(repo, &r) {
            if seen_shas.insert(sha) {
                unique_refs.push(r);
            }
        }
    }
    unique_refs
}

fn is_branch_merged_into_ref(repo: &str, br: &str, target: &str) -> bool {
    // 1. Regular or fast-forward merge: branch tip is an ancestor of target.
    let is_ancestor = git_cmd(repo)
        .args(["merge-base", "--is-ancestor", br, target])
        .output()
        .map(|out| out.status.success())
        .unwrap_or(false);
    if is_ancestor {
        return true;
    }

    // 2. Rebase merge: every commit on `br` has an equivalent patch already in `target`.
    if let Ok(cherry_out) = git_cmd(repo).args(["cherry", target, br]).output() {
        if cherry_out.status.success() {
            let stdout = String::from_utf8_lossy(&cherry_out.stdout);
            let lines: Vec<&str> = stdout
                .lines()
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .collect();
            if !lines.is_empty() && lines.iter().all(|l| l.starts_with("- ")) {
                return true;
            }
        }
    }

    // 3. Squash merge detection:
    //    (a) Verify branch actually changed the tree relative to merge-base.
    //    (b) Synthesize a dangling squash commit via `git commit-tree` and check `git cherry`.
    //    (c) Fallback: `git merge-tree --write-tree target br` producing identical tree to `target^{tree}`.
    let merge_base_out = match git_cmd(repo).args(["merge-base", target, br]).output() {
        Ok(out) if out.status.success() => out,
        _ => return false,
    };
    let merge_base = String::from_utf8_lossy(&merge_base_out.stdout)
        .trim()
        .to_string();
    if merge_base.is_empty() {
        return false;
    }

    // Guard against branches with zero tree diff relative to merge-base.
    let has_tree_diff = git_cmd(repo)
        .args(["diff", "--quiet", &merge_base, br])
        .output()
        .map(|out| !out.status.success())
        .unwrap_or(false);
    if !has_tree_diff {
        return false;
    }

    if let Some(br_tree) = rev_parse_quiet(repo, &format!("{}^{{tree}}", br)) {
        if let Ok(ct_out) = git_cmd(repo)
            .args(["commit-tree", &br_tree, "-p", &merge_base, "-m", "_"])
            .output()
        {
            if ct_out.status.success() {
                let dangling_sha = String::from_utf8_lossy(&ct_out.stdout).trim().to_string();
                if !dangling_sha.is_empty() {
                    if let Ok(cherry_out) =
                        git_cmd(repo).args(["cherry", target, &dangling_sha]).output()
                    {
                        if cherry_out.status.success() {
                            let stdout = String::from_utf8_lossy(&cherry_out.stdout);
                            if stdout.trim_start().starts_with("- ") {
                                return true;
                            }
                        }
                    }
                }
            }
        }
    }

    if let Some(target_tree) = rev_parse_quiet(repo, &format!("{}^{{tree}}", target)) {
        if let Ok(mt_out) = git_cmd(repo)
            .args(["merge-tree", "--write-tree", target, br])
            .output()
        {
            if mt_out.status.success() {
                let merged_tree = String::from_utf8_lossy(&mt_out.stdout)
                    .lines()
                    .next()
                    .unwrap_or("")
                    .trim()
                    .to_string();
                if !merged_tree.is_empty() && merged_tree == target_tree {
                    return true;
                }
            }
        }
    }

    false
}

/// Returns `true` if `branch` is merged into `HEAD` or the remote default branch
/// (via regular merge, fast-forward, rebase merge, or squash merge).
pub fn is_branch_merged_into_target(repo_dir: &str, branch: &str) -> bool {
    let repo = repo_dir.trim();
    let br = branch.trim();
    if repo.is_empty() || br.is_empty() || !Path::new(repo).exists() {
        return false;
    }
    let targets = resolve_merge_target_refs(repo);
    targets
        .iter()
        .any(|target| is_branch_merged_into_ref(repo, br, target))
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

fn try_safe_delete_branch(
    repo_dir: &str,
    branch: Option<&str>,
    allow_force_if_merged: bool,
) -> bool {
    let Some(br) = branch.map(str::trim).filter(|s| !s.is_empty()) else {
        return false;
    };
    // Never delete the currently checked-out branch in repo_dir.
    if let Ok(head_out) = git_cmd(repo_dir)
        .args(["symbolic-ref", "--short", "--quiet", "HEAD"])
        .output()
    {
        if head_out.status.success() && String::from_utf8_lossy(&head_out.stdout).trim() == br {
            return false;
        }
    }
    // Try `-d` first; if the branch was squash/rebase-merged or merged on remote `origin/main`
    // while local `HEAD` hasn't pulled yet, allow `-D` only when explicitly verified merged.
    if git_cmd(repo_dir)
        .args(["branch", "-d", br])
        .output()
        .map(|out| out.status.success())
        .unwrap_or(false)
    {
        return true;
    }
    if allow_force_if_merged && is_branch_merged_into_target(repo_dir, br) {
        return git_cmd(repo_dir)
            .args(["branch", "-D", br])
            .output()
            .map(|out| out.status.success())
            .unwrap_or(false);
    }
    false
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
        try_safe_delete_branch(repo, branch, false)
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
            try_safe_delete_branch(repo, branch, require_merged)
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
    let mut branch_deleted = remove_worktree_and_prune(repo, wt, branch, true, delete_merged_branch)?;
    if !branch_deleted && delete_merged_branch && require_merged {
        branch_deleted = try_safe_delete_branch(repo, branch, true);
    }
    Ok(SafeWorktreeCleanupOutcome::Removed { branch_deleted })
}
