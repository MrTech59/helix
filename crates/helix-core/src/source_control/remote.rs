use std::process::Command;

use url::Url;

use super::{DetectedRepository, ProjectGitBranches, SourceControlProviderKind};

/// Normalize a hostname (lowercase, trim trailing slashes/dots).
pub fn normalize_host(raw: &str) -> String {
    let trimmed = raw.trim();
    let without_scheme = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .unwrap_or(trimmed);
    let host_part = without_scheme
        .split('/')
        .next()
        .unwrap_or(without_scheme)
        .trim_end_matches('/');
    host_part.to_ascii_lowercase()
}

pub fn is_azure_hostname(host: &str) -> bool {
    let h = host.to_ascii_lowercase();
    h == "dev.azure.com"
        || h.ends_with(".dev.azure.com")
        || h.ends_with(".visualstudio.com")
}

pub fn is_github_hostname(host: &str) -> bool {
    let h = host.to_ascii_lowercase();
    h == "github.com" || h.ends_with(".ghe.com")
}

pub fn is_gitlab_hostname(host: &str) -> bool {
    let h = host.to_ascii_lowercase();
    let host_only = h.split(':').next().unwrap_or(&h);
    host_only == "gitlab.com"
        || host_only.ends_with(".gitlab.com")
        || host_only.starts_with("gitlab.")
}

/// Parsed Azure DevOps repository coordinates.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AzureRepoCoords {
    pub host: String,
    pub organization: String,
    pub project: String,
    pub repository: String,
    /// Optional collection / prefix for self-hosted Azure DevOps Server (e.g. `tfs/DefaultCollection`).
    pub collection_prefix: Option<String>,
}

impl AzureRepoCoords {
    /// Organization base URL for REST calls, e.g. `https://dev.azure.com/myorg` or
    /// `https://ado.corp.local/tfs/DefaultCollection`.
    pub fn org_base_url(&self) -> String {
        if let Some(prefix) = &self.collection_prefix {
            format!("https://{}/{}", self.host, prefix.trim_matches('/'))
        } else if self.host.ends_with(".visualstudio.com") {
            format!("https://{}", self.host)
        } else {
            format!("https://{}/{}", self.host, url_encode_segment(&self.organization))
        }
    }

    /// Canonical `repo_path` stored in DB: `org/project/repo`.
    pub fn repo_path(&self) -> String {
        format!("{}/{}/{}", self.organization, self.project, self.repository)
    }

    /// Canonical `issue_scope` stored in DB: `org/project`.
    pub fn issue_scope(&self) -> String {
        format!("{}/{}", self.organization, self.project)
    }
}

pub fn url_encode_segment(segment: &str) -> String {
    let mut out = String::with_capacity(segment.len());
    for b in segment.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

pub fn url_decode_segment(segment: &str) -> String {
    let bytes = segment.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex_str, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| segment.to_string())
}

/// Parse an ADO `repo_path` (`org/project/repo`) or `issue_scope` (`org/project`) with its host.
pub fn parse_azure_repo_path(host: &str, repo_path: &str) -> Option<AzureRepoCoords> {
    let h = normalize_host(host);
    let is_legacy_vs = h.ends_with(".visualstudio.com");
    let parts: Vec<String> = repo_path
        .split('/')
        .map(|s| s.trim())
        .filter(|s| {
            !s.is_empty()
                && *s != "_git"
                && !(is_legacy_vs && s.eq_ignore_ascii_case("DefaultCollection"))
        })
        .map(url_decode_segment)
        .collect();
    if parts.len() == 3 {
        Some(AzureRepoCoords {
            host: h,
            organization: parts[0].clone(),
            project: parts[1].clone(),
            repository: parts[2].clone(),
            collection_prefix: None,
        })
    } else if parts.len() == 2 && is_legacy_vs {
        let org = h.split('.').next()?.to_string();
        Some(AzureRepoCoords {
            host: h,
            organization: org,
            project: parts[0].clone(),
            repository: parts[1].clone(),
            collection_prefix: None,
        })
    } else if parts.len() == 1 && is_legacy_vs {
        let org = h.split('.').next()?.to_string();
        Some(AzureRepoCoords {
            host: h,
            organization: org,
            project: parts[0].clone(),
            repository: parts[0].clone(),
            collection_prefix: None,
        })
    } else {
        None
    }
}

pub fn parse_azure_issue_scope(host: &str, issue_scope: &str) -> Option<(String, String, String)> {
    let h = normalize_host(host);
    let parts: Vec<String> = issue_scope
        .split('/')
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(url_decode_segment)
        .collect();
    if parts.len() == 2 {
        let org_base = if h.ends_with(".visualstudio.com") {
            format!("https://{}", h)
        } else {
            format!("https://{}/{}", h, url_encode_segment(&parts[0]))
        };
        Some((org_base, parts[0].clone(), parts[1].clone()))
    } else if parts.len() == 1 && h.ends_with(".visualstudio.com") {
        let org = h.split('.').next()?.to_string();
        Some((format!("https://{}", h), org, parts[0].clone()))
    } else {
        None
    }
}

/// Parse a GitHub `owner/repo` string.
pub fn parse_github_repo_path(repo_path: &str) -> Option<(String, String)> {
    let parts: Vec<&str> = repo_path
        .trim()
        .trim_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    if parts.len() != 2 {
        return None;
    }
    let owner = parts[0].to_string();
    let repo = parts[1].strip_suffix(".git").unwrap_or(parts[1]).to_string();
    if owner.is_empty() || repo.is_empty() {
        return None;
    }
    Some((owner, repo))
}

/// Parse a GitLab `group/project` or nested `group/subgroup/project` path.
pub fn parse_gitlab_repo_path(repo_path: &str) -> Option<String> {
    let mut parts: Vec<String> = repo_path
        .trim()
        .trim_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    if parts.len() < 2 {
        return None;
    }
    if let Some(last) = parts.last_mut() {
        if let Some(stripped) = last.strip_suffix(".git") {
            *last = stripped.to_string();
        }
    }
    if parts.iter().any(|p| p.is_empty()) {
        return None;
    }
    Some(parts.join("/"))
}

/// Parse a git remote URL (HTTPS, SSH `git@host:path`, or `ssh://...`) into a `DetectedRepository`.
/// Supports GitHub (`github.com`, `*.ghe.com`, or custom GHE hosts when `hint_provider` is `Some(Github)`),
/// and Azure DevOps (`dev.azure.com`, `ssh.dev.azure.com`, `*.visualstudio.com`, `vs-ssh.visualstudio.com`,
/// and self-hosted Azure DevOps Server containing `/_git/`).
pub fn parse_remote_url(
    remote_url: &str,
    hint_provider: Option<SourceControlProviderKind>,
) -> Option<DetectedRepository> {
    let trimmed = remote_url.trim();
    if trimmed.is_empty() {
        return None;
    }

    let (raw_host, raw_path) = extract_host_and_path(trimmed)?;
    let host = raw_host.to_ascii_lowercase();
    let path = raw_path.trim_start_matches('/').trim_end_matches('/');
    if path.is_empty() {
        return None;
    }

    // 1. Azure DevOps SSH: git@ssh.dev.azure.com:v3/{org}/{project}/{repo}
    //    or vs-ssh.visualstudio.com:v3/{org}/{project}/{repo}
    if host == "ssh.dev.azure.com" || host == "vs-ssh.visualstudio.com" {
        let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
        if segs.len() >= 4 && segs[0].eq_ignore_ascii_case("v3") {
            let org = url_decode_segment(segs[1]);
            let project = url_decode_segment(segs[2]);
            let repo = url_decode_segment(segs[3]);
            let canonical_host = "dev.azure.com".to_string();
            return Some(DetectedRepository {
                provider: SourceControlProviderKind::AzureDevops,
                host: canonical_host,
                repo_path: format!("{}/{}/{}", org, project, repo),
                issue_scope: format!("{}/{}", org, project),
                remote_url: trimmed.to_string(),
                default_branch: None,
            });
        }
        return None;
    }

    // 2. Azure DevOps HTTPS on dev.azure.com or *.visualstudio.com, or any host with `/_git/`
    let has_ado_git_marker = path.split('/').any(|s| s == "_git");
    if is_azure_hostname(&host) || has_ado_git_marker {
        if let Some(detected) = parse_azure_http_path(&host, path, trimmed) {
            return Some(detected);
        }
    }

    // 3. GitHub (github.com, *.ghe.com, or hinted GitHub Enterprise host)
    if is_github_hostname(&host) || hint_provider == Some(SourceControlProviderKind::Github) {
        let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
        if segs.len() == 2 {
            let owner = segs[0];
            let repo = segs[1].strip_suffix(".git").unwrap_or(segs[1]);
            if !owner.is_empty() && !repo.is_empty() {
                let repo_path = format!("{}/{}", owner, repo);
                return Some(DetectedRepository {
                    provider: SourceControlProviderKind::Github,
                    host,
                    repo_path: repo_path.clone(),
                    issue_scope: repo_path,
                    remote_url: trimmed.to_string(),
                    default_branch: None,
                });
            }
        }
    }

    // 4. GitLab (gitlab.com, *.gitlab.com, gitlab.*, or hinted self-hosted GitLab host)
    if is_gitlab_hostname(&host) || hint_provider == Some(SourceControlProviderKind::Gitlab) {
        if let Some(repo_path) = parse_gitlab_repo_path(path) {
            return Some(DetectedRepository {
                provider: SourceControlProviderKind::Gitlab,
                host,
                repo_path: repo_path.clone(),
                issue_scope: repo_path,
                remote_url: trimmed.to_string(),
                default_branch: None,
            });
        }
    }

    None
}

fn parse_azure_http_path(host: &str, path: &str, remote_url: &str) -> Option<DetectedRepository> {
    let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    let git_idx = segs.iter().position(|s| *s == "_git")?;
    let repo = url_decode_segment(*segs.get(git_idx + 1)?);
    if repo.is_empty() {
        return None;
    }

    // Legacy *.visualstudio.com
    if host.ends_with(".visualstudio.com") {
        let org = host.split('.').next()?.to_string();
        let before: Vec<&str> = segs[..git_idx]
            .iter()
            .copied()
            .filter(|s| !s.eq_ignore_ascii_case("DefaultCollection"))
            .collect();
        let project = before
            .last()
            .map(|s| url_decode_segment(s))
            .unwrap_or_else(|| repo.clone());
        return Some(DetectedRepository {
            provider: SourceControlProviderKind::AzureDevops,
            host: "dev.azure.com".to_string(),
            repo_path: format!("{}/{}/{}", org, project, repo),
            issue_scope: format!("{}/{}", org, project),
            remote_url: remote_url.to_string(),
            default_branch: None,
        });
    }

    // Standard dev.azure.com/{org}/{project}/_git/{repo}
    // or shorthand dev.azure.com/{org}/_git/{repo} (where project == repo)
    if host == "dev.azure.com" || host.ends_with(".dev.azure.com") {
        let before: Vec<&str> = segs[..git_idx]
            .iter()
            .copied()
            .filter(|s| !s.eq_ignore_ascii_case("DefaultCollection"))
            .collect();
        if before.is_empty() {
            return None;
        }
        let org = url_decode_segment(before[0]);
        let project = if before.len() >= 2 {
            url_decode_segment(before[1])
        } else {
            repo.clone()
        };
        return Some(DetectedRepository {
            provider: SourceControlProviderKind::AzureDevops,
            host: "dev.azure.com".to_string(),
            repo_path: format!("{}/{}/{}", org, project, repo),
            issue_scope: format!("{}/{}", org, project),
            remote_url: remote_url.to_string(),
            default_branch: None,
        });
    }

    // Self-hosted Azure DevOps Server: https://ado.corp.local/{collection}/{project}/_git/{repo}
    let before = &segs[..git_idx];
    if before.len() >= 2 {
        let org = url_decode_segment(before[before.len() - 2]);
        let project = url_decode_segment(before[before.len() - 1]);
        return Some(DetectedRepository {
            provider: SourceControlProviderKind::AzureDevops,
            host: host.to_string(),
            repo_path: format!("{}/{}/{}", org, project, repo),
            issue_scope: format!("{}/{}", org, project),
            remote_url: remote_url.to_string(),
            default_branch: None,
        });
    } else if before.len() == 1 {
        let org = url_decode_segment(before[0]);
        return Some(DetectedRepository {
            provider: SourceControlProviderKind::AzureDevops,
            host: host.to_string(),
            repo_path: format!("{}/{}/{}", org, repo, repo),
            issue_scope: format!("{}/{}", org, repo),
            remote_url: remote_url.to_string(),
            default_branch: None,
        });
    }

    None
}

fn extract_host_and_path(remote_url: &str) -> Option<(String, String)> {
    // Standard URL with scheme: https://..., http://..., ssh://..., git://...
    if remote_url.contains("://") {
        let parsed = Url::parse(remote_url).ok()?;
        let host = parsed.host_str()?.to_string();
        let host_with_port = match parsed.port() {
            Some(port) => format!("{}:{}", host, port),
            None => host,
        };
        return Some((host_with_port, parsed.path().to_string()));
    }

    // SCP-like SSH syntax: git@github.com:owner/repo.git or git@ssh.dev.azure.com:v3/org/proj/repo
    let after_at = remote_url.split_once('@').map(|(_, rest)| rest).unwrap_or(remote_url);
    let (host, path) = after_at.split_once(':')?;
    if host.is_empty() || path.is_empty() {
        return None;
    }
    Some((host.to_string(), path.to_string()))
}

fn git_cmd(working_dir: &str) -> Command {
    let mut cmd = Command::new("git");
    cmd.arg("-C").arg(working_dir);
    if let Some(enriched_path) = crate::acp::transports::enriched_process_path(None) {
        cmd.env("PATH", enriched_path);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

/// Inspect `working_dir` for a git remote (`origin`, falling back to the first remote) and
/// detect its GitHub / GitLab / Azure DevOps repository coordinates and default branch.
pub fn detect_repository_from_dir(
    working_dir: &str,
    hint_provider: Option<SourceControlProviderKind>,
) -> Option<DetectedRepository> {
    let remote_url = read_git_remote_url(working_dir, "origin")
        .or_else(|| read_first_git_remote_url(working_dir))?;
    let mut detected = parse_remote_url(&remote_url, hint_provider)?;
    detected.default_branch = read_default_branch(working_dir);
    Some(detected)
}

/// Inspect `working_dir` for a git remote and also match custom configured hostnames
/// (such as self-hosted GitLab or GitHub Enterprise hosts) when standard hostname detection does not match.
pub fn detect_repository_from_dir_with_hosts(
    working_dir: &str,
    configured_hosts: &[(String, SourceControlProviderKind)],
) -> Option<DetectedRepository> {
    if let Some(detected) = detect_repository_from_dir(working_dir, None) {
        return Some(detected);
    }
    let remote_url = read_git_remote_url(working_dir, "origin")
        .or_else(|| read_first_git_remote_url(working_dir))?;
    let (raw_host, _) = extract_host_and_path(&remote_url)?;
    let norm_host = normalize_host(&raw_host);
    let hint = configured_hosts
        .iter()
        .find(|(h, _)| normalize_host(h) == norm_host)
        .map(|(_, p)| *p)?;
    let mut detected = parse_remote_url(&remote_url, Some(hint))?;
    detected.default_branch = read_default_branch(working_dir);
    Some(detected)
}

fn read_git_remote_url(working_dir: &str, remote: &str) -> Option<String> {
    let out = git_cmd(working_dir)
        .args(["remote", "get-url", remote])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if s.is_empty() { None } else { Some(s) }
}

fn read_first_git_remote_url(working_dir: &str) -> Option<String> {
    let out = git_cmd(working_dir).args(["remote"]).output().ok()?;
    if !out.status.success() {
        return None;
    }
    let first = String::from_utf8_lossy(&out.stdout)
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())?
        .to_string();
    read_git_remote_url(working_dir, &first)
}

pub fn read_default_branch(working_dir: &str) -> Option<String> {
    let out = git_cmd(working_dir)
        .args(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"])
        .output()
        .ok()?;
    if out.status.success() {
        let raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if let Some(branch) = raw.strip_prefix("origin/") {
            if !branch.is_empty() {
                return Some(branch.to_string());
            }
        }
    }
    None
}

pub fn current_git_branch(working_dir: &str) -> Option<String> {
    let out = git_cmd(working_dir)
        .args(["rev-parse", "--abbrev-ref", "HEAD"])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let branch = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if branch.is_empty() || branch == "HEAD" {
        None
    } else {
        Some(branch)
    }
}

/// List local and remote-tracking branches for `working_dir`, placing the current branch first,
/// followed by other local branches, then remote-only branches (stripped of `origin/`).
pub fn list_git_branches(working_dir: &str) -> ProjectGitBranches {
    let current_branch = current_git_branch(working_dir);
    let default_branch = read_default_branch(working_dir);
    let mut branches = Vec::new();
    let mut seen = std::collections::HashSet::new();

    if let Some(cur) = &current_branch {
        seen.insert(cur.clone());
        branches.push(cur.clone());
    }

    if let Ok(out) = git_cmd(working_dir)
        .args(["branch", "--format=%(refname:short)"])
        .output()
    {
        if out.status.success() {
            for line in String::from_utf8_lossy(&out.stdout).lines() {
                let name = line.trim();
                if !name.is_empty() && seen.insert(name.to_string()) {
                    branches.push(name.to_string());
                }
            }
        }
    }

    if let Ok(out) = git_cmd(working_dir)
        .args(["branch", "-r", "--format=%(refname:short)"])
        .output()
    {
        if out.status.success() {
            for line in String::from_utf8_lossy(&out.stdout).lines() {
                let raw = line.trim();
                if raw.is_empty() || raw.ends_with("/HEAD") || raw == "origin" {
                    continue;
                }
                let name = raw.strip_prefix("origin/").unwrap_or(raw);
                if !name.is_empty() && seen.insert(name.to_string()) {
                    branches.push(name.to_string());
                }
            }
        }
    }

    ProjectGitBranches {
        current_branch,
        default_branch,
        branches,
    }
}

pub fn push_git_branch(working_dir: &str, branch: &str) -> Result<String, String> {
    let out = git_cmd(working_dir)
        .args(["push", "-u", "origin", branch])
        .output()
        .map_err(|e| format!("Failed to run git push: {}", e))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "git push failed".to_string()
        } else {
            stderr
        });
    }
    Ok(branch.to_string())
}

/// Fetch a branch (or pull request ref for fork PRs) from origin and create a git worktree for it
/// under `.helix-worktrees/`.
pub fn checkout_branch_worktree(
    repo_dir: &str,
    head_branch: &str,
    pr_number: u64,
) -> Result<(String, String), String> {
    // Try fetching the named branch from origin first; if it doesn't exist (e.g. external fork PR),
    // fall back to GitHub's `refs/pull/<n>/head` and Azure DevOps's `refs/pull/<n>/merge`.
    let fetch_out = git_cmd(repo_dir)
        .args(["fetch", "origin", head_branch])
        .output()
        .map_err(|e| format!("Failed to run git fetch: {}", e))?;
    if !fetch_out.status.success() {
        let gh_pr_ref = format!("refs/pull/{}/head", pr_number);
        let gh_fetch = git_cmd(repo_dir)
            .args(["fetch", "origin", &gh_pr_ref])
            .output()
            .map_err(|e| format!("Failed to run git fetch: {}", e))?;
        if !gh_fetch.status.success() {
            let ado_pr_ref = format!("refs/pull/{}/merge", pr_number);
            let ado_fetch = git_cmd(repo_dir)
                .args(["fetch", "origin", &ado_pr_ref])
                .output()
                .map_err(|e| format!("Failed to run git fetch: {}", e))?;
            if !ado_fetch.status.success() {
                let gl_mr_ref = format!("refs/merge-requests/{}/head", pr_number);
                let gl_fetch = git_cmd(repo_dir)
                    .args(["fetch", "origin", &gl_mr_ref])
                    .output()
                    .map_err(|e| format!("Failed to run git fetch: {}", e))?;
                if !gl_fetch.status.success() {
                    let stderr = String::from_utf8_lossy(&fetch_out.stderr).trim().to_string();
                    let pr_stderr = String::from_utf8_lossy(&gh_fetch.stderr).trim().to_string();
                    return Err(format!(
                        "Failed to fetch branch '{}' or PR/MR #{} ref from origin: {} ({})",
                        head_branch, pr_number, stderr, pr_stderr
                    ));
                }
            }
        }
    }

    let fetch_sha = git_cmd(repo_dir)
        .args(["rev-parse", "FETCH_HEAD"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty());

    let root_out = git_cmd(repo_dir)
        .args(["rev-parse", "--show-toplevel"])
        .output()
        .map_err(|e| format!("Failed to locate git root: {}", e))?;
    if !root_out.status.success() {
        return Err("Working directory is not a git repository".to_string());
    }
    let repo_root = String::from_utf8_lossy(&root_out.stdout).trim().to_string();
    let worktrees_parent = std::path::Path::new(&repo_root).join(".helix-worktrees");
    std::fs::create_dir_all(&worktrees_parent)
        .map_err(|e| format!("Failed to create .helix-worktrees dir: {}", e))?;

    let sanitized: String = head_branch
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let dir_name = format!("pr-{}-{}", pr_number, sanitized.trim_matches('-'));
    let wt_path = worktrees_parent.join(&dir_name);
    let wt_path_str = wt_path.to_string_lossy().to_string();
    let local_branch = format!("pr-{}-{}", pr_number, head_branch.replace('/', "-"));

    if wt_path.exists() {
        // Fast-forward an existing clean worktree to the freshly fetched commit if possible.
        let is_clean = git_cmd(&wt_path_str)
            .args(["status", "--porcelain"])
            .output()
            .map(|o| o.status.success() && o.stdout.is_empty())
            .unwrap_or(false);
        if is_clean {
            if let Some(sha) = fetch_sha.as_deref() {
                let _ = git_cmd(&wt_path_str)
                    .args(["merge", "--ff-only", sha])
                    .output();
            }
        }
        let actual_branch = current_git_branch(&wt_path_str).unwrap_or(local_branch);
        return Ok((wt_path_str, actual_branch));
    }

    // Create or reset the local tracking branch from the fetched commit
    let start_point = fetch_sha.as_deref().unwrap_or("FETCH_HEAD");
    let add_out = git_cmd(&repo_root)
        .args(["worktree", "add", "-B", &local_branch, &wt_path_str, start_point])
        .output()
        .map_err(|e| format!("Failed to run git worktree add: {}", e))?;
    if !add_out.status.success() {
        let stderr = String::from_utf8_lossy(&add_out.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "git worktree add failed".to_string()
        } else {
            stderr
        });
    }

    Ok((wt_path_str, local_branch))
}
