use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::config::{WorktreeConfig, WorktreeIncludeMatcher};
use super::git_cmd;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeBlockedPath {
    pub path: String,
    pub reason: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeCopyReport {
    pub copied_files: Vec<String>,
    pub skipped_files: Vec<String>,
    pub blocked_paths: Vec<WorktreeBlockedPath>,
    pub warnings: Vec<String>,
}

/// Validate a relative path string: reject absolute paths, `..`, Windows drive prefixes,
/// `.git`, and `.helix-worktrees`.
pub fn validate_safe_relative_path(rel: &str) -> Result<PathBuf, String> {
    if rel.is_empty() || rel.contains('\0') {
        return Err("Empty or NUL-containing relative path".to_string());
    }
    let normalized = rel.replace('\\', "/");
    let p = Path::new(&normalized);
    let mut clean = PathBuf::new();
    for comp in p.components() {
        match comp {
            Component::Normal(seg) => {
                let s = seg.to_string_lossy();
                if clean.as_os_str().is_empty() && (s == ".git" || s == ".helix-worktrees") {
                    return Err(format!("Refusing to copy protected directory '{}'", s));
                }
                clean.push(seg);
            }
            Component::CurDir => {}
            Component::ParentDir => {
                return Err("Path traversal ('..') is forbidden".to_string());
            }
            Component::RootDir | Component::Prefix(_) => {
                return Err("Absolute path is forbidden".to_string());
            }
        }
    }
    if clean.as_os_str().is_empty() {
        return Err("Resolved relative path is empty".to_string());
    }
    Ok(clean)
}

/// Copy matching gitignored files/directories from `repo_root` into `worktree_path`
/// according to `config.include_patterns` (`.worktreeinclude` + `.helix.yaml` `worktree.include`),
/// enforcing strict path-traversal and symlink-escape protection.
pub fn apply_worktree_includes(
    repo_root: &Path,
    worktree_path: &Path,
    config: &WorktreeConfig,
) -> Result<WorktreeCopyReport, String> {
    let mut report = WorktreeCopyReport::default();

    if config.include_patterns.is_empty() {
        return Ok(report);
    }

    let matcher = WorktreeIncludeMatcher::new(&config.include_patterns);
    for (pat, reason) in &matcher.rejected_patterns {
        report.blocked_paths.push(WorktreeBlockedPath {
            path: pat.clone(),
            reason: reason.clone(),
        });
    }
    if matcher.is_empty() {
        return Ok(report);
    }

    let canon_repo = std::fs::canonicalize(repo_root)
        .map_err(|e| format!("Failed to canonicalize repo root: {}", e))?;
    let canon_wt = std::fs::canonicalize(worktree_path)
        .map_err(|e| format!("Failed to canonicalize worktree path: {}", e))?;

    let ignored_entries = list_gitignored_entries(&canon_repo)?;

    for entry in ignored_entries {
        let is_dir = entry.ends_with('/');
        let trimmed = entry.trim_end_matches('/');
        if trimmed.is_empty()
            || trimmed == ".git"
            || trimmed.starts_with(".git/")
            || trimmed == ".helix-worktrees"
            || trimmed.starts_with(".helix-worktrees/")
        {
            continue;
        }

        if let Err(reason) = validate_safe_relative_path(trimmed) {
            report.blocked_paths.push(WorktreeBlockedPath {
                path: trimmed.to_string(),
                reason,
            });
            continue;
        }

        if is_dir {
            if matcher.is_included(trimmed, true) || matcher.could_match_inside_dir(trimmed) {
                walk_and_copy_dir(&canon_repo, &canon_wt, trimmed, &matcher, &mut report);
            }
        } else if matcher.is_included(trimmed, false) {
            safe_copy_single_file(&canon_repo, &canon_wt, trimmed, &mut report);
        }
    }

    report.copied_files.sort();
    report.copied_files.dedup();
    Ok(report)
}

fn list_gitignored_entries(repo_root: &Path) -> Result<Vec<String>, String> {
    let repo_str = repo_root.to_string_lossy().to_string();
    let out = git_cmd(&repo_str)
        .args([
            "ls-files",
            "--others",
            "--ignored",
            "--exclude-standard",
            "--directory",
            "-z",
        ])
        .output()
        .map_err(|e| format!("Failed to run git ls-files for ignored entries: {}", e))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(format!("git ls-files failed: {}", stderr));
    }

    let mut entries = Vec::new();
    for chunk in out.stdout.split(|&b| b == 0) {
        if chunk.is_empty() {
            continue;
        }
        let s = String::from_utf8_lossy(chunk).replace('\\', "/");
        if !s.is_empty() {
            entries.push(s);
        }
    }
    Ok(entries)
}

fn walk_and_copy_dir(
    canon_repo: &Path,
    canon_wt: &Path,
    rel_dir: &str,
    matcher: &WorktreeIncludeMatcher,
    report: &mut WorktreeCopyReport,
) {
    let rel_path = match validate_safe_relative_path(rel_dir) {
        Ok(p) => p,
        Err(reason) => {
            report.blocked_paths.push(WorktreeBlockedPath {
                path: rel_dir.to_string(),
                reason,
            });
            return;
        }
    };

    let src_dir = canon_repo.join(&rel_path);

    // Check symlink escape on directory before reading it
    let canon_src_dir = match std::fs::canonicalize(&src_dir) {
        Ok(c) => c,
        Err(e) => {
            report.warnings.push(format!(
                "Skipping unreadable directory '{}': {}",
                rel_dir, e
            ));
            return;
        }
    };
    if !canon_src_dir.starts_with(canon_repo) {
        report.blocked_paths.push(WorktreeBlockedPath {
            path: rel_dir.to_string(),
            reason: "Directory symlink resolves outside repository root".to_string(),
        });
        return;
    }

    let read_dir = match std::fs::read_dir(&src_dir) {
        Ok(rd) => rd,
        Err(e) => {
            report
                .warnings
                .push(format!("Failed to read directory '{}': {}", rel_dir, e));
            return;
        }
    };

    for entry_res in read_dir {
        let entry = match entry_res {
            Ok(e) => e,
            Err(_) => continue,
        };
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str == ".git" || name_str == ".helix-worktrees" {
            continue;
        }
        let child_rel = format!("{}/{}", rel_dir.trim_end_matches('/'), name_str);
        let child_path = entry.path();

        let sym_meta = match std::fs::symlink_metadata(&child_path) {
            Ok(m) => m,
            Err(_) => continue,
        };

        // Always verify symlink target stays inside repo root
        if sym_meta.file_type().is_symlink() {
            match std::fs::canonicalize(&child_path) {
                Ok(target) => {
                    if !target.starts_with(canon_repo) {
                        report.blocked_paths.push(WorktreeBlockedPath {
                            path: child_rel,
                            reason: "Symlink resolves outside repository root".to_string(),
                        });
                        continue;
                    }
                    if target.is_dir() {
                        if matcher.is_included(&child_rel, true)
                            || matcher.could_match_inside_dir(&child_rel)
                        {
                            walk_and_copy_dir(canon_repo, canon_wt, &child_rel, matcher, report);
                        }
                    } else if target.is_file() && matcher.is_included(&child_rel, false) {
                        safe_copy_single_file(canon_repo, canon_wt, &child_rel, report);
                    }
                }
                Err(_) => {
                    report.blocked_paths.push(WorktreeBlockedPath {
                        path: child_rel,
                        reason: "Broken or unresolvable symlink".to_string(),
                    });
                }
            }
            continue;
        }

        if sym_meta.is_dir() {
            if matcher.is_included(&child_rel, true) || matcher.could_match_inside_dir(&child_rel) {
                walk_and_copy_dir(canon_repo, canon_wt, &child_rel, matcher, report);
            }
        } else if sym_meta.is_file() && matcher.is_included(&child_rel, false) {
            safe_copy_single_file(canon_repo, canon_wt, &child_rel, report);
        }
    }
}

fn safe_copy_single_file(
    canon_repo: &Path,
    canon_wt: &Path,
    rel_file: &str,
    report: &mut WorktreeCopyReport,
) {
    let rel_path = match validate_safe_relative_path(rel_file) {
        Ok(p) => p,
        Err(reason) => {
            report.blocked_paths.push(WorktreeBlockedPath {
                path: rel_file.to_string(),
                reason,
            });
            return;
        }
    };

    let src = canon_repo.join(&rel_path);
    let canon_src = match std::fs::canonicalize(&src) {
        Ok(c) => c,
        Err(e) => {
            report.blocked_paths.push(WorktreeBlockedPath {
                path: rel_file.to_string(),
                reason: format!("Cannot resolve source path safely: {}", e),
            });
            return;
        }
    };
    if !canon_src.starts_with(canon_repo) {
        report.blocked_paths.push(WorktreeBlockedPath {
            path: rel_file.to_string(),
            reason: "Source path resolves outside repository root".to_string(),
        });
        return;
    }
    if !canon_src.is_file() {
        return;
    }

    let dst = canon_wt.join(&rel_path);

    // Ensure destination parent exists and does not escape canon_wt via symlink
    if let Some(parent) = dst.parent() {
        if let Err(e) = std::fs::create_dir_all(parent) {
            report.warnings.push(format!(
                "Failed to create parent directory for '{}': {}",
                rel_file, e
            ));
            return;
        }
        match std::fs::canonicalize(parent) {
            Ok(canon_parent) => {
                if !canon_parent.starts_with(canon_wt) {
                    report.blocked_paths.push(WorktreeBlockedPath {
                        path: rel_file.to_string(),
                        reason: "Destination parent resolves outside worktree root".to_string(),
                    });
                    return;
                }
            }
            Err(e) => {
                report.warnings.push(format!(
                    "Failed to canonicalize destination parent for '{}': {}",
                    rel_file, e
                ));
                return;
            }
        }
    }

    // Do not overwrite an existing file in the worktree (e.g. when reusing a worktree)
    if dst.exists() {
        report.skipped_files.push(rel_file.to_string());
        return;
    }

    if let Err(e) = std::fs::copy(&canon_src, &dst) {
        report
            .warnings
            .push(format!("Failed to copy '{}': {}", rel_file, e));
        return;
    }

    report.copied_files.push(rel_file.to_string());
}
