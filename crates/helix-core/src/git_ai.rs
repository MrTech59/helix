use std::process::Command;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::db::Db;
use crate::secrets::SecretStore;
use crate::service::{self, FileChangeEntry};

pub const GIT_AI_AGENT_SETTING_KEY: &str = "git_ai_agent_id";
const MAX_DIFF_CHARS: usize = 12_000;
const MAX_COMMIT_MSG_CHARS: usize = 500;
const MAX_PR_TITLE_CHARS: usize = 120;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GenerateCommitMessageInput {
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub project_id: Option<String>,
    #[serde(default)]
    pub changes: Option<Vec<FileChangeEntry>>,
    #[serde(default)]
    pub agent_connection_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedCommitMessage {
    pub message: String,
    pub agent_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratePrDraftInput {
    pub project_id: String,
    pub head_branch: String,
    pub base_branch: String,
    #[serde(default)]
    pub agent_connection_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedPrDraft {
    pub title: String,
    pub body: String,
    pub agent_id: Option<String>,
}

fn truncate_chars(raw: &str, max_chars: usize) -> String {
    if raw.chars().count() <= max_chars {
        raw.to_string()
    } else {
        let mut s: String = raw.chars().take(max_chars).collect();
        s.push_str("\n... [diff truncated]");
        s
    }
}

pub fn build_commit_message_prompt(
    changes: &[FileChangeEntry],
    raw_diff: Option<&str>,
) -> String {
    let mut summary_lines = Vec::new();
    let mut diff_buf = String::new();

    for entry in changes {
        summary_lines.push(format!(
            "- {} ({}, +{} -{})",
            entry.path, entry.status, entry.added, entry.removed
        ));
        if !entry.diff.trim().is_empty() && diff_buf.chars().count() < MAX_DIFF_CHARS {
            diff_buf.push_str(&format!("\n### {}\n{}\n", entry.path, entry.diff));
        }
    }

    if diff_buf.trim().is_empty() {
        if let Some(raw) = raw_diff.map(str::trim).filter(|s| !s.is_empty()) {
            diff_buf = raw.to_string();
        }
    }

    let files_section = if summary_lines.is_empty() {
        "(working tree diff)".to_string()
    } else {
        summary_lines.join("\n")
    };
    let diff_section = truncate_chars(diff_buf.trim(), MAX_DIFF_CHARS);

    format!(
        concat!(
            "You are a senior software engineer writing a concise, accurate git commit message for the following diff.\n\n",
            "Changed files:\n{files}\n\n",
            "Diff:\n```diff\n{diff}\n```\n\n",
            "Return ONLY a single valid JSON object (no prose before or after) with this schema:\n",
            "{{\n",
            "  \"message\": \"type(scope): concise imperative subject line\"\n",
            "}}\n\n",
            "Requirements:\n",
            "1. Use Conventional Commits format when clear (e.g., feat, fix, refactor, test, docs, chore).\n",
            "2. Keep the subject line under 72 characters in imperative mood, without a trailing period.\n",
            "3. Only describe changes actually present in the diff.\n",
            "4. Respond with ONLY the JSON object."
        ),
        files = files_section,
        diff = diff_section,
    )
}

pub fn build_pr_draft_prompt(
    head_branch: &str,
    base_branch: &str,
    commits: &[String],
    diff_stat: &str,
    diff_excerpt: &str,
) -> String {
    let commits_section = if commits.is_empty() {
        "(no commits found between base and head)".to_string()
    } else {
        commits
            .iter()
            .take(40)
            .map(|c| format!("- {}", c))
            .collect::<Vec<_>>()
            .join("\n")
    };
    let stat_section = if diff_stat.trim().is_empty() {
        "(unavailable)".to_string()
    } else {
        diff_stat.trim().to_string()
    };
    let diff_section = truncate_chars(diff_excerpt.trim(), MAX_DIFF_CHARS);

    format!(
        concat!(
            "You are a senior software engineer drafting a Pull Request / Merge Request title and Markdown description.\n\n",
            "Source branch: {head}\n",
            "Target branch: {base}\n\n",
            "Commits:\n{commits}\n\n",
            "Diff stat:\n{stat}\n\n",
            "Diff excerpt:\n```diff\n{diff}\n```\n\n",
            "Return ONLY a single valid JSON object (no prose before or after) with this schema:\n",
            "{{\n",
            "  \"title\": \"Concise PR title (max 72 chars)\",\n",
            "  \"body\": \"## Summary\\n- ...\\n\\n## Testing\\n- ...\"\n",
            "}}\n\n",
            "Requirements:\n",
            "1. Title must be clear, specific, and under 72 characters.\n",
            "2. Body must be concise Markdown summarizing what changed, why, and how it was tested.\n",
            "3. Only reference changes supported by the commits and diff.\n",
            "4. Respond with ONLY the JSON object."
        ),
        head = head_branch.trim(),
        base = base_branch.trim(),
        commits = commits_section,
        stat = stat_section,
        diff = diff_section,
    )
}

fn extract_json_candidates(text: &str) -> Vec<&str> {
    let mut candidates = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find("```") {
        let after = &rest[start + 3..];
        let Some(nl) = after.find('\n') else {
            break;
        };
        let body_start = &after[nl + 1..];
        let Some(end) = body_start.find("```") else {
            break;
        };
        candidates.push(body_start[..end].trim());
        rest = &body_start[end + 3..];
    }
    let mut ordered: Vec<&str> = candidates.into_iter().rev().collect();
    if let (Some(first), Some(last)) = (text.find('{'), text.rfind('}')) {
        if first < last {
            ordered.push(text[first..=last].trim());
        }
    }
    ordered
}

pub fn parse_generated_commit_message(raw_text: &str) -> Result<String, String> {
    for candidate in extract_json_candidates(raw_text) {
        if let Ok(val) = serde_json::from_str::<Value>(candidate) {
            if let Some(msg) = val
                .get("message")
                .or_else(|| val.get("commitMessage"))
                .or_else(|| val.get("commit_message"))
                .and_then(Value::as_str)
            {
                let cleaned = sanitize_commit_message(msg);
                if !cleaned.is_empty() {
                    return Ok(cleaned);
                }
            }
        }
    }

    // Fallback: strip markdown fences and surrounding quotes from plain-text output
    let stripped = strip_fences(raw_text);
    let cleaned = sanitize_commit_message(&stripped);
    if cleaned.is_empty() {
        return Err("AI did not return a valid commit message. Please try again.".to_string());
    }
    Ok(cleaned)
}

fn sanitize_commit_message(raw: &str) -> String {
    let trimmed = raw
        .trim()
        .trim_matches('`')
        .trim_matches('"')
        .trim_matches('\'')
        .trim();
    let clamped: String = trimmed.chars().take(MAX_COMMIT_MSG_CHARS).collect();
    clamped.trim().to_string()
}

pub fn parse_generated_pr_draft(raw_text: &str) -> Result<(String, String), String> {
    for candidate in extract_json_candidates(raw_text) {
        if let Ok(val) = serde_json::from_str::<Value>(candidate) {
            let title = val
                .get("title")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let body = val
                .get("body")
                .or_else(|| val.get("description"))
                .and_then(Value::as_str)
                .map(str::trim)
                .unwrap_or("");
            if let Some(t) = title {
                let clean_title: String = t
                    .replace(['\r', '\n'], " ")
                    .trim()
                    .chars()
                    .take(MAX_PR_TITLE_CHARS)
                    .collect();
                return Ok((clean_title.trim().to_string(), body.to_string()));
            }
        }
    }

    // Fallback: parse "Title: ..." or first markdown heading + remaining body
    let stripped = strip_fences(raw_text);
    let mut lines = stripped.lines();
    let mut title = String::new();
    let mut body_lines = Vec::new();
    for line in &mut lines {
        let t = line.trim();
        if t.is_empty() && title.is_empty() {
            continue;
        }
        if title.is_empty() {
            title = t
                .strip_prefix("Title:")
                .or_else(|| t.strip_prefix("title:"))
                .or_else(|| t.strip_prefix("# "))
                .unwrap_or(t)
                .trim()
                .chars()
                .take(MAX_PR_TITLE_CHARS)
                .collect();
        } else {
            body_lines.push(line);
        }
    }

    if title.is_empty() {
        return Err(
            "AI did not return a valid PR title and description. Please try again.".to_string(),
        );
    }

    let body = body_lines.join("\n").trim().to_string();
    Ok((title, body))
}

fn strip_fences(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("```") {
        if let Some(nl) = rest.find('\n') {
            let inner = &rest[nl + 1..];
            if let Some(end) = inner.rfind("```") {
                return inner[..end].trim().to_string();
            }
        }
    }
    trimmed.to_string()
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

fn read_working_tree_diff(working_dir: &str) -> String {
    let mut parts = Vec::new();
    if let Ok(out) = git_cmd(working_dir).args(["diff", "--cached"]).output() {
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !s.is_empty() {
                parts.push(s);
            }
        }
    }
    if let Ok(out) = git_cmd(working_dir).args(["diff"]).output() {
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !s.is_empty() {
                parts.push(s);
            }
        }
    }
    parts.join("\n")
}

pub fn collect_branch_commits_and_diff(
    working_dir: &str,
    base_branch: &str,
    head_branch: &str,
) -> (Vec<String>, String, String) {
    let base_candidates = [
        base_branch.trim().to_string(),
        format!("origin/{}", base_branch.trim()),
    ];
    let head = head_branch.trim();

    let mut commits = Vec::new();
    let mut diff_stat = String::new();
    let mut diff_excerpt = String::new();

    for base_ref in &base_candidates {
        let log_range = format!("{}..{}", base_ref, head);
        if let Ok(out) = git_cmd(working_dir)
            .args(["log", "--oneline", "-n", "40", &log_range])
            .output()
        {
            if out.status.success() {
                commits = String::from_utf8_lossy(&out.stdout)
                    .lines()
                    .map(str::trim)
                    .filter(|l| !l.is_empty())
                    .map(str::to_string)
                    .collect();
            }
        }

        let diff_range = format!("{}...{}", base_ref, head);
        if let Ok(out) = git_cmd(working_dir)
            .args(["diff", "--stat", &diff_range])
            .output()
        {
            if out.status.success() {
                diff_stat = String::from_utf8_lossy(&out.stdout).trim().to_string();
            }
        }
        if let Ok(out) = git_cmd(working_dir)
            .args(["diff", &diff_range])
            .output()
        {
            if out.status.success() {
                diff_excerpt = String::from_utf8_lossy(&out.stdout).trim().to_string();
            }
        }

        if !commits.is_empty() || !diff_excerpt.is_empty() || !diff_stat.is_empty() {
            break;
        }
    }

    (commits, diff_stat, diff_excerpt)
}

async fn resolve_git_ai_agent_id(db: &Db, explicit: Option<&str>) -> Option<String> {
    if let Some(id) = explicit.map(str::trim).filter(|s| !s.is_empty()) {
        return Some(id.to_string());
    }
    service::get_app_setting(db, GIT_AI_AGENT_SETTING_KEY)
        .await
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub async fn generate_commit_message(
    db: &Db,
    secret_store: &SecretStore,
    input: GenerateCommitMessageInput,
) -> Result<GeneratedCommitMessage, String> {
    let changes = input.changes.unwrap_or_default();

    let mut working_dir: Option<String> = None;
    if let Some(sid) = input
        .session_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if let Ok(sess) = service::get_session(db, sid.to_string()).await {
            if let Some(wt) = sess
                .worktree_path
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                working_dir = Some(wt.to_string());
            } else if let Some(pid) = sess.project_id.as_deref() {
                if let Ok(proj) = service::get_project(db, pid.to_string()).await {
                    if !proj.working_dir.trim().is_empty() {
                        working_dir = Some(proj.working_dir);
                    }
                }
            }
        }
    }
    if working_dir.is_none() {
        if let Some(pid) = input
            .project_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if let Ok(proj) = service::get_project(db, pid.to_string()).await {
                if !proj.working_dir.trim().is_empty() {
                    working_dir = Some(proj.working_dir);
                }
            }
        }
    }

    let raw_diff = if changes.iter().all(|c| c.diff.trim().is_empty()) {
        working_dir.as_deref().map(read_working_tree_diff)
    } else {
        None
    };

    if changes.is_empty()
        && raw_diff
            .as_deref()
            .map(str::trim)
            .unwrap_or("")
            .is_empty()
    {
        return Err("No diff changes available to summarize for a commit message.".to_string());
    }

    let prompt = build_commit_message_prompt(&changes, raw_diff.as_deref());
    let agent_id = resolve_git_ai_agent_id(db, input.agent_connection_id.as_deref()).await;

    let (reply_text, resolved_agent_id) = service::run_ephemeral_acp_prompt(
        db,
        secret_store,
        agent_id,
        working_dir,
        prompt,
        Duration::from_secs(60),
    )
    .await?;

    let message = parse_generated_commit_message(&reply_text)?;
    Ok(GeneratedCommitMessage {
        message,
        agent_id: Some(resolved_agent_id),
    })
}

pub async fn generate_pr_draft(
    db: &Db,
    secret_store: &SecretStore,
    input: GeneratePrDraftInput,
) -> Result<GeneratedPrDraft, String> {
    let head = input.head_branch.trim();
    let base = input.base_branch.trim();
    if head.is_empty() || base.is_empty() {
        return Err("Source and target branches are required to generate a PR draft.".to_string());
    }

    let project = service::get_project(db, input.project_id.clone()).await?;
    let working_dir = project.working_dir.trim();
    let (commits, diff_stat, diff_excerpt) = if !working_dir.is_empty() {
        collect_branch_commits_and_diff(working_dir, base, head)
    } else {
        (Vec::new(), String::new(), String::new())
    };

    if commits.is_empty() && diff_excerpt.trim().is_empty() && diff_stat.trim().is_empty() {
        return Err(format!(
            "No commits or diff found between '{}' and '{}'.",
            base, head
        ));
    }

    let prompt = build_pr_draft_prompt(head, base, &commits, &diff_stat, &diff_excerpt);
    let agent_id = resolve_git_ai_agent_id(db, input.agent_connection_id.as_deref()).await;

    let (reply_text, resolved_agent_id) = service::run_ephemeral_acp_prompt(
        db,
        secret_store,
        agent_id,
        if working_dir.is_empty() {
            None
        } else {
            Some(working_dir.to_string())
        },
        prompt,
        Duration::from_secs(60),
    )
    .await?;

    let (title, body) = parse_generated_pr_draft(&reply_text)?;
    Ok(GeneratedPrDraft {
        title,
        body,
        agent_id: Some(resolved_agent_id),
    })
}
