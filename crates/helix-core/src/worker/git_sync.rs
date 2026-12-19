use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitSnapshot {
    pub commit_sha: String,
    pub is_ephemeral_snapshot: bool,
    pub snapshot_ref: Option<String>,
}

fn git_cmd(dir: &Path) -> Command {
    let mut cmd = Command::new("git");
    cmd.current_dir(dir);
    cmd.env("GIT_TERMINAL_PROMPT", "0");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn format_git_error(action: &str, out: &std::process::Output) -> String {
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let detail = if !stderr.is_empty() { stderr } else { stdout };
    if detail.is_empty() {
        format!("git {} failed with status {}", action, out.status)
    } else {
        format!("git {} failed: {}", action, detail)
    }
}

/// Resolve the top-level git repository root for `dir`.
pub fn resolve_repo_root(dir: &str) -> Result<PathBuf, String> {
    let trimmed = dir.trim();
    if trimmed.is_empty() {
        return Err("Repository directory cannot be empty".to_string());
    }
    let path = Path::new(trimmed);
    if !path.exists() {
        return Err(format!("Repository directory does not exist: {}", trimmed));
    }
    let out = git_cmd(path)
        .args(["rev-parse", "--show-toplevel"])
        .output()
        .map_err(|e| format!("Failed to invoke git: {}", e))?;
    if !out.status.success() {
        return Err(format_git_error("rev-parse --show-toplevel", &out));
    }
    let root = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if root.is_empty() {
        return Err("git rev-parse --show-toplevel returned empty output".to_string());
    }
    Ok(PathBuf::from(root))
}

/// Resolve any git revision (branch, tag, ref, SHA, `HEAD`) to a full 40-char commit SHA.
pub fn resolve_commit_sha(repo_dir: &str, git_ref: &str) -> Result<String, String> {
    let root = resolve_repo_root(repo_dir)?;
    let trimmed_ref = git_ref.trim();
    if trimmed_ref.is_empty() {
        return Err("Git ref cannot be empty".to_string());
    }
    let spec = format!("{}^{{commit}}", trimmed_ref);
    let out = git_cmd(&root)
        .args(["rev-parse", "--verify", &spec])
        .output()
        .map_err(|e| format!("Failed to invoke git rev-parse: {}", e))?;
    if !out.status.success() {
        return Err(format_git_error("rev-parse --verify", &out));
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// Snapshot the working tree of `repo_dir`:
/// - If the working tree is clean, returns `HEAD`'s commit SHA with `is_ephemeral_snapshot = false`.
/// - If there are staged, unstaged, or untracked edits, builds a temporary commit using an
///   isolated `GIT_INDEX_FILE` (leaving the user's real index, working tree, and `HEAD` untouched)
///   and records it under `<ref_prefix>/<uuid>` (default `refs/helix-snapshots/<uuid>`).
pub fn snapshot_working_tree(
    repo_dir: &str,
    ref_prefix: Option<&str>,
) -> Result<GitSnapshot, String> {
    let root = resolve_repo_root(repo_dir)?;
    let head_sha = resolve_commit_sha(repo_dir, "HEAD")?;

    let status_out = git_cmd(&root)
        .args(["status", "--porcelain", "--", ".", ":(exclude).helix-worktrees"])
        .output()
        .map_err(|e| format!("Failed to run git status: {}", e))?;
    if !status_out.status.success() {
        return Err(format_git_error("status --porcelain", &status_out));
    }
    let status_str = String::from_utf8_lossy(&status_out.stdout);
    if status_str.trim().is_empty() {
        return Ok(GitSnapshot {
            commit_sha: head_sha,
            is_ephemeral_snapshot: false,
            snapshot_ref: None,
        });
    }

    let temp_index = std::env::temp_dir().join(format!(
        "helix-git-index-{}.idx",
        Uuid::new_v4().simple()
    ));

    let snapshot_res = (|| -> Result<GitSnapshot, String> {
        let read_out = git_cmd(&root)
            .env("GIT_INDEX_FILE", &temp_index)
            .args(["read-tree", &head_sha])
            .output()
            .map_err(|e| format!("Failed to run git read-tree: {}", e))?;
        if !read_out.status.success() {
            return Err(format_git_error("read-tree", &read_out));
        }

        let add_out = git_cmd(&root)
            .env("GIT_INDEX_FILE", &temp_index)
            .args(["add", "-A", "--", ".", ":(exclude).helix-worktrees"])
            .output()
            .map_err(|e| format!("Failed to run git add -A: {}", e))?;
        if !add_out.status.success() {
            return Err(format_git_error("add -A", &add_out));
        }

        let tree_out = git_cmd(&root)
            .env("GIT_INDEX_FILE", &temp_index)
            .args(["write-tree"])
            .output()
            .map_err(|e| format!("Failed to run git write-tree: {}", e))?;
        if !tree_out.status.success() {
            return Err(format_git_error("write-tree", &tree_out));
        }
        let tree_sha = String::from_utf8_lossy(&tree_out.stdout).trim().to_string();

        let commit_out = git_cmd(&root)
            .env("GIT_AUTHOR_NAME", "Helix Teamwork")
            .env("GIT_AUTHOR_EMAIL", "teamwork@helix.local")
            .env("GIT_COMMITTER_NAME", "Helix Teamwork")
            .env("GIT_COMMITTER_EMAIL", "teamwork@helix.local")
            .args([
                "commit-tree",
                &tree_sha,
                "-p",
                &head_sha,
                "-m",
                "helix-teamwork: ephemeral working-tree snapshot",
            ])
            .output()
            .map_err(|e| format!("Failed to run git commit-tree: {}", e))?;
        if !commit_out.status.success() {
            return Err(format_git_error("commit-tree", &commit_out));
        }
        let commit_sha = String::from_utf8_lossy(&commit_out.stdout)
            .trim()
            .to_string();

        let prefix = ref_prefix
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("refs/helix-snapshots")
            .trim_end_matches('/');
        let ref_name = format!("{}/{}", prefix, Uuid::new_v4().simple());

        let update_out = git_cmd(&root)
            .args(["update-ref", &ref_name, &commit_sha])
            .output()
            .map_err(|e| format!("Failed to run git update-ref: {}", e))?;
        if !update_out.status.success() {
            return Err(format_git_error("update-ref", &update_out));
        }

        Ok(GitSnapshot {
            commit_sha,
            is_ephemeral_snapshot: true,
            snapshot_ref: Some(ref_name),
        })
    })();

    let _ = std::fs::remove_file(&temp_index);
    snapshot_res
}

/// Delete a local git ref (such as an ephemeral snapshot ref).
pub fn delete_local_ref(repo_dir: &str, ref_name: &str) -> Result<(), String> {
    let root = resolve_repo_root(repo_dir)?;
    let out = git_cmd(&root)
        .args(["update-ref", "-d", ref_name])
        .output()
        .map_err(|e| format!("Failed to run git update-ref -d: {}", e))?;
    if !out.status.success() {
        return Err(format_git_error("update-ref -d", &out));
    }
    Ok(())
}

/// Push `source_ref` (which may be a commit SHA, branch, or snapshot ref) to
/// `<remote>` as `refs/heads/<remote_branch>` (force-updating the ephemeral branch).
/// Returns the pushed commit SHA.
pub fn push_ephemeral_branch(
    repo_dir: &str,
    remote: &str,
    source_ref: &str,
    remote_branch: &str,
) -> Result<String, String> {
    let root = resolve_repo_root(repo_dir)?;
    let commit_sha = resolve_commit_sha(repo_dir, source_ref)?;
    let remote_name = remote.trim();
    let branch = remote_branch.trim().trim_start_matches("refs/heads/");
    if remote_name.is_empty() || branch.is_empty() {
        return Err("Remote name and branch cannot be empty".to_string());
    }
    let refspec = format!("{}:refs/heads/{}", commit_sha, branch);
    let out = git_cmd(&root)
        .args(["push", "--force", remote_name, &refspec])
        .output()
        .map_err(|e| format!("Failed to run git push: {}", e))?;
    if !out.status.success() {
        return Err(format_git_error("push", &out));
    }
    Ok(commit_sha)
}

/// Delete an ephemeral branch from `<remote>`.
pub fn delete_remote_branch(
    repo_dir: &str,
    remote: &str,
    remote_branch: &str,
) -> Result<(), String> {
    let root = resolve_repo_root(repo_dir)?;
    let remote_name = remote.trim();
    let branch = remote_branch.trim().trim_start_matches("refs/heads/");
    if remote_name.is_empty() || branch.is_empty() {
        return Err("Remote name and branch cannot be empty".to_string());
    }
    let out = git_cmd(&root)
        .args(["push", remote_name, "--delete", branch])
        .output()
        .map_err(|e| format!("Failed to run git push --delete: {}", e))?;
    if !out.status.success() {
        return Err(format_git_error("push --delete", &out));
    }
    Ok(())
}

/// Fetch `refs/heads/<branch>` from `<remote>` and return the fetched commit SHA.
pub fn fetch_remote_branch(
    repo_dir: &str,
    remote: &str,
    branch: &str,
) -> Result<String, String> {
    let root = resolve_repo_root(repo_dir)?;
    let remote_name = remote.trim();
    let clean_branch = branch.trim().trim_start_matches("refs/heads/");
    if remote_name.is_empty() || clean_branch.is_empty() {
        return Err("Remote name and branch cannot be empty".to_string());
    }
    let refspec = format!("refs/heads/{}", clean_branch);
    let out = git_cmd(&root)
        .args(["fetch", remote_name, &refspec])
        .output()
        .map_err(|e| format!("Failed to run git fetch: {}", e))?;
    if !out.status.success() {
        return Err(format_git_error("fetch", &out));
    }
    resolve_commit_sha(repo_dir, "FETCH_HEAD")
}

/// Create a git bundle containing `git_ref` (which can be `HEAD`, a branch, a snapshot ref,
/// or a bare commit SHA) at `out_path`. Returns the resolved commit SHA.
pub fn create_git_bundle(
    repo_dir: &str,
    git_ref: &str,
    out_path: &Path,
) -> Result<String, String> {
    let root = resolve_repo_root(repo_dir)?;
    let commit_sha = resolve_commit_sha(repo_dir, git_ref)?;

    // `git bundle create` requires a ref name rather than a bare commit SHA.
    // Creating a short-lived temporary ref works uniformly for all rev forms.
    let temp_ref = format!("refs/helix-bundle/{}", Uuid::new_v4().simple());
    let update_out = git_cmd(&root)
        .args(["update-ref", &temp_ref, &commit_sha])
        .output()
        .map_err(|e| format!("Failed to create temporary bundle ref: {}", e))?;
    if !update_out.status.success() {
        return Err(format_git_error("update-ref", &update_out));
    }

    let bundle_res = (|| -> Result<String, String> {
        let out_str = out_path.to_string_lossy().to_string();
        let bundle_out = git_cmd(&root)
            .args(["bundle", "create", &out_str, &temp_ref])
            .output()
            .map_err(|e| format!("Failed to run git bundle create: {}", e))?;
        if !bundle_out.status.success() {
            return Err(format_git_error("bundle create", &bundle_out));
        }
        Ok(commit_sha)
    })();

    let _ = git_cmd(&root)
        .args(["update-ref", "-d", &temp_ref])
        .output();

    bundle_res
}

/// Create a git bundle for `git_ref` and return `(commit_sha, bundle_bytes)`.
pub fn create_git_bundle_bytes(
    repo_dir: &str,
    git_ref: &str,
) -> Result<(String, Vec<u8>), String> {
    let temp_bundle = std::env::temp_dir().join(format!(
        "helix-git-bundle-{}.bundle",
        Uuid::new_v4().simple()
    ));
    let res = (|| -> Result<(String, Vec<u8>), String> {
        let sha = create_git_bundle(repo_dir, git_ref, &temp_bundle)?;
        let bytes = std::fs::read(&temp_bundle)
            .map_err(|e| format!("Failed to read generated git bundle: {}", e))?;
        Ok((sha, bytes))
    })();
    let _ = std::fs::remove_file(&temp_bundle);
    res
}

/// Fetch commits from a git bundle file into `repo_dir` and return the fetched commit SHA.
/// If `repo_dir` does not exist yet or is not a git repository (e.g. an empty `/workspace`
/// directory inside an ephemeral container), initializes it with `git init` first.
/// If `expected_commit_sha` is provided, verifies the fetched commit matches.
pub fn fetch_git_bundle(
    repo_dir: &str,
    bundle_path: &Path,
    expected_commit_sha: Option<&str>,
) -> Result<String, String> {
    let trimmed = repo_dir.trim();
    if trimmed.is_empty() {
        return Err("Repository directory cannot be empty".to_string());
    }
    let root = match resolve_repo_root(trimmed) {
        Ok(r) => r,
        Err(_) => {
            let target_path = Path::new(trimmed);
            std::fs::create_dir_all(target_path).map_err(|e| {
                format!("Failed to create repository directory '{}': {}", trimmed, e)
            })?;
            let init_out = git_cmd(target_path)
                .args(["init"])
                .output()
                .map_err(|e| format!("Failed to run git init: {}", e))?;
            if !init_out.status.success() {
                return Err(format_git_error("init", &init_out));
            }
            resolve_repo_root(trimmed)?
        }
    };
    let bundle_str = bundle_path.to_string_lossy().to_string();

    let heads_out = git_cmd(&root)
        .args(["bundle", "list-heads", &bundle_str])
        .output()
        .map_err(|e| format!("Failed to run git bundle list-heads: {}", e))?;
    if !heads_out.status.success() {
        return Err(format_git_error("bundle list-heads", &heads_out));
    }
    let heads_text = String::from_utf8_lossy(&heads_out.stdout);
    let first_ref = heads_text
        .lines()
        .find_map(|line| {
            let mut parts = line.split_whitespace();
            let _sha = parts.next()?;
            let ref_name = parts.next()?;
            Some(ref_name.to_string())
        })
        .ok_or_else(|| "Git bundle contains no refs".to_string())?;

    let fetch_out = git_cmd(&root)
        .args(["fetch", &bundle_str, &first_ref])
        .output()
        .map_err(|e| format!("Failed to run git fetch from bundle: {}", e))?;
    if !fetch_out.status.success() {
        return Err(format_git_error("fetch bundle", &fetch_out));
    }

    let fetched_sha = resolve_commit_sha(repo_dir, "FETCH_HEAD")?;
    if let Some(expected) = expected_commit_sha.map(str::trim).filter(|s| !s.is_empty()) {
        if fetched_sha != expected {
            return Err(format!(
                "Fetched bundle commit {} does not match expected {}",
                fetched_sha, expected
            ));
        }
    }
    Ok(fetched_sha)
}

fn sanitize_worktree_name(name: &str) -> String {
    let s: String = name
        .trim()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    if s.is_empty() {
        format!("worker-{}", &Uuid::new_v4().simple().to_string()[..8])
    } else {
        s
    }
}

/// Create an isolated detached git worktree at `<repo_root>/.helix-worktrees/<name>`
/// checked out to `commit_sha`.
pub fn create_detached_worktree(
    repo_dir: &str,
    worktree_name: &str,
    commit_sha: &str,
) -> Result<PathBuf, String> {
    let root = resolve_repo_root(repo_dir)?;
    let worktrees_parent = root.join(".helix-worktrees");
    std::fs::create_dir_all(&worktrees_parent)
        .map_err(|e| format!("Failed to create .helix-worktrees dir: {}", e))?;

    let sanitized = sanitize_worktree_name(worktree_name);
    let wt_path = worktrees_parent.join(&sanitized);
    if wt_path.exists() {
        let _ = remove_worktree(repo_dir, &wt_path);
    }

    let wt_str = wt_path.to_string_lossy().to_string();
    let out = git_cmd(&root)
        .args(["worktree", "add", "--detach", &wt_str, commit_sha])
        .output()
        .map_err(|e| format!("Failed to run git worktree add: {}", e))?;
    if !out.status.success() {
        return Err(format_git_error("worktree add --detach", &out));
    }
    Ok(wt_path)
}

/// Force-remove a git worktree and prune stale worktree metadata.
pub fn remove_worktree(repo_dir: &str, worktree_path: &Path) -> Result<(), String> {
    let root = resolve_repo_root(repo_dir).unwrap_or_else(|_| PathBuf::from(repo_dir));
    let wt_str = worktree_path.to_string_lossy().to_string();

    let out = git_cmd(&root)
        .args(["worktree", "remove", "--force", &wt_str])
        .output()
        .map_err(|e| format!("Failed to run git worktree remove: {}", e))?;

    if !out.status.success() && worktree_path.exists() {
        // Retry briefly on Windows in case a child process just exited and is releasing handles.
        for attempt in 0..3 {
            match std::fs::remove_dir_all(worktree_path) {
                Ok(()) => break,
                Err(_) if attempt < 2 => {
                    std::thread::sleep(std::time::Duration::from_millis(150));
                }
                Err(e) => {
                    return Err(format!(
                        "Failed to remove worktree directory {}: {}",
                        wt_str, e
                    ));
                }
            }
        }
    }

    let _ = git_cmd(&root).args(["worktree", "prune"]).output();
    Ok(())
}
