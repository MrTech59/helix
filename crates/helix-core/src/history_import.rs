use std::collections::HashSet;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::query;
use uuid::Uuid;

use crate::db::{self, Db};
use crate::service;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum ImportSource {
    ClaudeCode,
    Codex,
    GeminiCli,
}

impl ImportSource {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::ClaudeCode => "claude_code",
            Self::Codex => "codex",
            Self::GeminiCli => "gemini_cli",
        }
    }

    pub fn label(&self) -> &'static str {
        match self {
            Self::ClaudeCode => "Claude Code",
            Self::Codex => "Codex",
            Self::GeminiCli => "Gemini CLI",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, String> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "claude_code" | "claude-code" | "claude" => Ok(Self::ClaudeCode),
            "codex" | "openai_codex" => Ok(Self::Codex),
            "gemini_cli" | "gemini-cli" | "gemini" => Ok(Self::GeminiCli),
            other => Err(format!("Unsupported history import source '{}'", other)),
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct HistoryStoreRoots {
    pub claude_dir: Option<PathBuf>,
    pub codex_dir: Option<PathBuf>,
    pub gemini_dir: Option<PathBuf>,
}

fn resolve_home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}

impl HistoryStoreRoots {
    pub fn default_from_home() -> Self {
        let home = resolve_home_dir();
        Self {
            claude_dir: home.as_ref().map(|h| h.join(".claude")),
            codex_dir: home.as_ref().map(|h| h.join(".codex")),
            gemini_dir: home.as_ref().map(|h| h.join(".gemini")),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredExternalSession {
    pub id: String,
    pub source: ImportSource,
    pub source_session_id: String,
    pub source_path: String,
    pub title: String,
    pub project_path: Option<String>,
    pub message_count: usize,
    pub started_at: Option<String>,
    pub updated_at: Option<String>,
    pub preview_snippet: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExternalSessionMessage {
    pub role: String,
    pub content: String,
    pub timestamp: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExternalSessionPreview {
    pub session: DiscoveredExternalSession,
    pub messages: Vec<ExternalSessionMessage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportExternalSessionItem {
    pub source: ImportSource,
    pub source_path: String,
    #[serde(default)]
    pub title_override: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportedSessionSummary {
    pub session_id: String,
    pub title: String,
    pub source: ImportSource,
    pub source_path: String,
    pub project_id: Option<String>,
    pub message_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportExternalSessionsResult {
    pub imported: Vec<ImportedSessionSummary>,
    pub skipped: usize,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Default)]
pub struct DiscoverExternalSessionsFilter {
    pub source: Option<ImportSource>,
    pub project_filter: Option<String>,
    pub search: Option<String>,
    pub limit: Option<usize>,
}

/// Discover read-only local sessions across Claude Code, Codex, and Gemini CLI stores.
pub fn discover_external_sessions(
    roots: &HistoryStoreRoots,
    filter: &DiscoverExternalSessionsFilter,
) -> Vec<DiscoveredExternalSession> {
    let mut sessions = Vec::new();

    if filter.source.is_none() || filter.source == Some(ImportSource::ClaudeCode) {
        if let Some(dir) = roots.claude_dir.as_deref() {
            discover_claude_sessions(dir, &mut sessions);
        }
    }

    if filter.source.is_none() || filter.source == Some(ImportSource::Codex) {
        if let Some(dir) = roots.codex_dir.as_deref() {
            discover_codex_sessions(dir, &mut sessions);
        }
    }

    if filter.source.is_none() || filter.source == Some(ImportSource::GeminiCli) {
        if let Some(dir) = roots.gemini_dir.as_deref() {
            discover_gemini_sessions(dir, &mut sessions);
        }
    }

    if let Some(project_q) = filter
        .project_filter
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let needle = project_q.to_ascii_lowercase().replace('\\', "/");
        sessions.retain(|s| {
            s.project_path
                .as_deref()
                .map(|p| p.to_ascii_lowercase().replace('\\', "/").contains(&needle))
                .unwrap_or(false)
        });
    }

    if let Some(q) = filter
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let needle = q.to_ascii_lowercase();
        sessions.retain(|s| {
            s.title.to_ascii_lowercase().contains(&needle)
                || s.preview_snippet.to_ascii_lowercase().contains(&needle)
                || s.source_session_id.to_ascii_lowercase().contains(&needle)
                || s.project_path
                    .as_deref()
                    .map(|p| p.to_ascii_lowercase().contains(&needle))
                    .unwrap_or(false)
        });
    }

    sessions.sort_by(|a, b| {
        let b_ts = b.updated_at.as_deref().or(b.started_at.as_deref()).unwrap_or("");
        let a_ts = a.updated_at.as_deref().or(a.started_at.as_deref()).unwrap_or("");
        b_ts.cmp(a_ts).then_with(|| a.title.cmp(&b.title))
    });

    if let Some(limit) = filter.limit {
        if limit > 0 && sessions.len() > limit {
            sessions.truncate(limit);
        }
    }

    sessions
}

/// Parse and return the full preview (metadata + messages) for a single external session file.
pub fn preview_external_session(
    source: ImportSource,
    source_path: &Path,
) -> Result<ExternalSessionPreview, String> {
    if !source_path.is_file() {
        return Err(format!(
            "Session file not found: {}",
            source_path.display()
        ));
    }
    match source {
        ImportSource::ClaudeCode => parse_claude_session_file(source_path),
        ImportSource::Codex => parse_codex_session_file(source_path),
        ImportSource::GeminiCli => parse_gemini_session_file(source_path),
    }
    .ok_or_else(|| {
        format!(
            "No importable conversation messages found in {}",
            source_path.display()
        )
    })
}

/// Import one or more external sessions into Helix SQLite storage (read-only on source files).
pub async fn import_external_sessions(
    db: &Db,
    items: Vec<ImportExternalSessionItem>,
    project_id: Option<String>,
    agent_connection_id: Option<String>,
    match_project_by_path: bool,
) -> Result<ImportExternalSessionsResult, String> {
    if items.is_empty() {
        return Ok(ImportExternalSessionsResult {
            imported: Vec::new(),
            skipped: 0,
            errors: Vec::new(),
        });
    }

    let explicit_project_id = project_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let explicit_agent_id = agent_connection_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let existing_projects = if explicit_project_id.is_none() && match_project_by_path {
        service::list_projects(db).await.unwrap_or_default()
    } else {
        Vec::new()
    };

    let mut imported = Vec::new();
    let mut skipped = 0usize;
    let mut errors = Vec::new();
    let mut seen_paths = HashSet::new();

    for item in items {
        let trimmed_path = item.source_path.trim();
        if trimmed_path.is_empty() || !seen_paths.insert(trimmed_path.to_string()) {
            skipped += 1;
            continue;
        }

        let path = PathBuf::from(trimmed_path);
        let preview = match preview_external_session(item.source, &path) {
            Ok(p) => p,
            Err(err) => {
                errors.push(err);
                continue;
            }
        };

        if preview.messages.is_empty() {
            skipped += 1;
            continue;
        }

        let target_project_id = if let Some(pid) = &explicit_project_id {
            Some(pid.clone())
        } else if match_project_by_path {
            preview
                .session
                .project_path
                .as_deref()
                .and_then(|ext_path| find_matching_project_id(&existing_projects, ext_path))
        } else {
            None
        };

        let title = item
            .title_override
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| preview.session.title.clone());

        let session = match service::create_session(
            db,
            target_project_id.clone(),
            title,
            explicit_agent_id.clone(),
        )
        .await
        {
            Ok(s) => s,
            Err(err) => {
                errors.push(format!("Failed to create session for {}: {}", trimmed_path, err));
                continue;
            }
        };

        let mut inserted_count = 0usize;
        let now = Utc::now().to_rfc3339();
        for msg in &preview.messages {
            let msg_id = Uuid::new_v4().to_string();
            let ts = msg
                .timestamp
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(&now);
            let res = query(
                "INSERT INTO messages (id, session_id, role, content, attachments, created_at) \
                 VALUES (?, ?, ?, ?, '[]', ?)",
            )
            .bind(&msg_id)
            .bind(&session.id)
            .bind(&msg.role)
            .bind(&msg.content)
            .bind(ts)
            .execute(db)
            .await;

            if let Err(err) = res {
                errors.push(format!(
                    "Failed to insert message for {}: {}",
                    trimmed_path, err
                ));
                break;
            }
            inserted_count += 1;
        }

        let _ = db::set_session_pending_context(db, &session.id, Some("full"), None).await;
        if let Some(updated_at) = preview
            .session
            .updated_at
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let _ = query("UPDATE sessions SET updated_at = ? WHERE id = ?")
                .bind(updated_at)
                .bind(&session.id)
                .execute(db)
                .await;
        }

        imported.push(ImportedSessionSummary {
            session_id: session.id,
            title: session.title,
            source: item.source,
            source_path: trimmed_path.to_string(),
            project_id: target_project_id,
            message_count: inserted_count,
        });
    }

    Ok(ImportExternalSessionsResult {
        imported,
        skipped,
        errors,
    })
}

fn normalize_path_for_match(raw: &str) -> String {
    raw.trim()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_ascii_lowercase()
}

fn find_matching_project_id(
    projects: &[crate::models::Project],
    external_path: &str,
) -> Option<String> {
    let norm_ext = normalize_path_for_match(external_path);
    if norm_ext.is_empty() {
        return None;
    }
    projects
        .iter()
        .find(|p| {
            let norm_proj = normalize_path_for_match(&p.working_dir);
            !norm_proj.is_empty() && norm_proj == norm_ext
        })
        .map(|p| p.id.clone())
}

// ---------------------------------------------------------------------------
// Claude Code Parser (~/.claude/projects/<encoded-dir>/<session>.jsonl)
// ---------------------------------------------------------------------------

fn discover_claude_sessions(claude_dir: &Path, out: &mut Vec<DiscoveredExternalSession>) {
    let projects_dir = claude_dir.join("projects");
    if !projects_dir.is_dir() {
        return;
    }
    let mut files = Vec::new();
    collect_files_with_ext(&projects_dir, "jsonl", 3, &mut files);
    for file in files {
        if let Some(preview) = parse_claude_session_file(&file) {
            out.push(preview.session);
        }
    }
}

pub fn parse_claude_session_file(path: &Path) -> Option<ExternalSessionPreview> {
    let file = fs::File::open(path).ok()?;
    let reader = BufReader::new(file);

    let mut messages = Vec::new();
    let mut summary_title: Option<String> = None;
    let mut session_id: Option<String> = None;
    let mut cwd: Option<String> = None;
    let mut started_at: Option<String> = None;
    let mut updated_at: Option<String> = None;

    for line in reader.lines().map_while(Result::ok) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };

        if let Some(ts) = val.get("timestamp").and_then(Value::as_str) {
            if !ts.is_empty() {
                if started_at.is_none() {
                    started_at = Some(ts.to_string());
                }
                updated_at = Some(ts.to_string());
            }
        }
        if session_id.is_none() {
            session_id = val
                .get("sessionId")
                .or_else(|| val.get("session_id"))
                .and_then(Value::as_str)
                .map(str::to_string);
        }
        if cwd.is_none() {
            cwd = val
                .get("cwd")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
        }

        let rec_type = val.get("type").and_then(Value::as_str).unwrap_or("");
        if rec_type == "summary" {
            if let Some(sum) = val
                .get("summary")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                summary_title = Some(sum.to_string());
            }
            continue;
        }

        if val.get("isMeta").and_then(Value::as_bool) == Some(true) {
            continue;
        }

        if rec_type != "user" && rec_type != "assistant" {
            continue;
        }

        let role = if rec_type == "user" {
            "user"
        } else {
            "assistant"
        };

        let content_val = val
            .get("message")
            .and_then(|m| m.get("content"))
            .or_else(|| val.get("content"));

        let Some(text) = content_val.and_then(extract_text_content) else {
            continue;
        };
        let cleaned = text.trim().to_string();
        if cleaned.is_empty() {
            continue;
        }

        let ts = val
            .get("timestamp")
            .and_then(Value::as_str)
            .map(str::to_string);
        push_dedup_message(&mut messages, role, cleaned, ts);
    }

    if messages.is_empty() {
        return None;
    }

    let fallback_ts = file_mtime_rfc3339(path);
    if started_at.is_none() {
        started_at = fallback_ts.clone();
    }
    if updated_at.is_none() {
        updated_at = fallback_ts;
    }

    let source_session_id = session_id.unwrap_or_else(|| file_stem_or_name(path));
    let project_path = cwd.or_else(|| {
        path.parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            .map(str::to_string)
    });

    let title = summary_title
        .map(|s| truncate_title(&s, 80))
        .unwrap_or_else(|| derive_title_from_messages(&messages, "Claude Code Session"));
    let preview_snippet = derive_preview_snippet(&messages);
    let source_path = path.to_string_lossy().to_string();

    Some(ExternalSessionPreview {
        session: DiscoveredExternalSession {
            id: format!("claude_code:{}", source_session_id),
            source: ImportSource::ClaudeCode,
            source_session_id,
            source_path,
            title,
            project_path,
            message_count: messages.len(),
            started_at,
            updated_at,
            preview_snippet,
        },
        messages,
    })
}

// ---------------------------------------------------------------------------
// Codex Parser (~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl)
// ---------------------------------------------------------------------------

fn discover_codex_sessions(codex_dir: &Path, out: &mut Vec<DiscoveredExternalSession>) {
    let sessions_dir = codex_dir.join("sessions");
    if !sessions_dir.is_dir() {
        return;
    }
    let mut files = Vec::new();
    collect_files_with_ext(&sessions_dir, "jsonl", 6, &mut files);
    for file in files {
        if let Some(preview) = parse_codex_session_file(&file) {
            out.push(preview.session);
        }
    }
}

pub fn parse_codex_session_file(path: &Path) -> Option<ExternalSessionPreview> {
    let file = fs::File::open(path).ok()?;
    let reader = BufReader::new(file);

    let mut messages = Vec::new();
    let mut session_id: Option<String> = None;
    let mut cwd: Option<String> = None;
    let mut started_at: Option<String> = None;
    let mut updated_at: Option<String> = None;

    for line in reader.lines().map_while(Result::ok) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };

        let line_ts = val
            .get("timestamp")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        if let Some(ts) = &line_ts {
            if started_at.is_none() {
                started_at = Some(ts.clone());
            }
            updated_at = Some(ts.clone());
        }

        let rec_type = val.get("type").and_then(Value::as_str).unwrap_or("");
        match rec_type {
            "session_meta" => {
                let payload = val.get("payload").unwrap_or(&val);
                if session_id.is_none() {
                    session_id = payload
                        .get("id")
                        .and_then(Value::as_str)
                        .map(str::to_string);
                }
                if cwd.is_none() {
                    cwd = payload
                        .get("cwd")
                        .and_then(Value::as_str)
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string);
                }
                if started_at.is_none() {
                    started_at = payload
                        .get("timestamp")
                        .and_then(Value::as_str)
                        .map(str::to_string);
                }
            }
            "event_msg" => {
                let Some(payload) = val.get("payload") else {
                    continue;
                };
                let ev_type = payload.get("type").and_then(Value::as_str).unwrap_or("");
                let role = match ev_type {
                    "user_message" => "user",
                    "agent_message" => "assistant",
                    _ => continue,
                };
                let text = payload
                    .get("message")
                    .and_then(extract_text_content)
                    .or_else(|| payload.get("text").and_then(Value::as_str).map(str::to_string));
                if let Some(t) = text.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
                    push_dedup_message(&mut messages, role, t, line_ts);
                }
            }
            "response_item" => {
                let Some(payload) = val.get("payload") else {
                    continue;
                };
                if payload.get("type").and_then(Value::as_str) != Some("message") {
                    continue;
                }
                let role = match payload.get("role").and_then(Value::as_str) {
                    Some("user") => "user",
                    Some("assistant") => "assistant",
                    _ => continue,
                };
                if let Some(text) = payload.get("content").and_then(extract_text_content) {
                    let cleaned = text.trim().to_string();
                    if !cleaned.is_empty() {
                        push_dedup_message(&mut messages, role, cleaned, line_ts);
                    }
                }
            }
            _ => {
                // Fallback for simpler JSONL formats with top-level role + content
                if let Some(raw_role) = val.get("role").and_then(Value::as_str) {
                    let role = match raw_role {
                        "user" => "user",
                        "assistant" => "assistant",
                        _ => continue,
                    };
                    if let Some(text) = val.get("content").and_then(extract_text_content) {
                        let cleaned = text.trim().to_string();
                        if !cleaned.is_empty() {
                            push_dedup_message(&mut messages, role, cleaned, line_ts);
                        }
                    }
                }
            }
        }
    }

    if messages.is_empty() {
        return None;
    }

    let fallback_ts = file_mtime_rfc3339(path);
    if started_at.is_none() {
        started_at = fallback_ts.clone();
    }
    if updated_at.is_none() {
        updated_at = fallback_ts;
    }

    let source_session_id = session_id.unwrap_or_else(|| file_stem_or_name(path));
    let title = derive_title_from_messages(&messages, "Codex Session");
    let preview_snippet = derive_preview_snippet(&messages);
    let source_path = path.to_string_lossy().to_string();

    Some(ExternalSessionPreview {
        session: DiscoveredExternalSession {
            id: format!("codex:{}", source_session_id),
            source: ImportSource::Codex,
            source_session_id,
            source_path,
            title,
            project_path: cwd,
            message_count: messages.len(),
            started_at,
            updated_at,
            preview_snippet,
        },
        messages,
    })
}

// ---------------------------------------------------------------------------
// Gemini CLI Parser (~/.gemini/tmp/<hash>/chats/session-*.json)
// ---------------------------------------------------------------------------

fn discover_gemini_sessions(gemini_dir: &Path, out: &mut Vec<DiscoveredExternalSession>) {
    let mut files = Vec::new();
    let tmp_dir = gemini_dir.join("tmp");
    if tmp_dir.is_dir() {
        collect_files_with_ext(&tmp_dir, "json", 4, &mut files);
    }
    let sessions_dir = gemini_dir.join("sessions");
    if sessions_dir.is_dir() {
        collect_files_with_ext(&sessions_dir, "json", 4, &mut files);
    }

    for file in files {
        let fname = file
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let in_chats_dir = file
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            .map(|s| s.eq_ignore_ascii_case("chats"))
            .unwrap_or(false);
        if !in_chats_dir && !fname.starts_with("session") {
            continue;
        }
        if let Some(preview) = parse_gemini_session_file(&file) {
            out.push(preview.session);
        }
    }
}

pub fn parse_gemini_session_file(path: &Path) -> Option<ExternalSessionPreview> {
    let raw = fs::read_to_string(path).ok()?;
    let val: Value = serde_json::from_str(&raw).ok()?;
    let raw_messages = val.get("messages").and_then(Value::as_array)?;

    let mut messages = Vec::new();
    let mut started_at = val
        .get("startTime")
        .or_else(|| val.get("createdAt"))
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let mut updated_at = val
        .get("lastUpdated")
        .or_else(|| val.get("updatedAt"))
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    for item in raw_messages {
        let raw_role = item
            .get("type")
            .or_else(|| item.get("role"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_ascii_lowercase();
        let role = match raw_role.as_str() {
            "user" => "user",
            "gemini" | "assistant" | "model" => "assistant",
            _ => continue,
        };

        let text = item
            .get("content")
            .and_then(extract_text_content)
            .or_else(|| item.get("parts").and_then(extract_text_content));
        let Some(cleaned) = text.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) else {
            continue;
        };

        let ts = item
            .get("timestamp")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        if let Some(t) = &ts {
            if started_at.is_none() {
                started_at = Some(t.clone());
            }
            if updated_at.is_none() {
                updated_at = Some(t.clone());
            }
        }
        push_dedup_message(&mut messages, role, cleaned, ts);
    }

    if messages.is_empty() {
        return None;
    }

    let fallback_ts = file_mtime_rfc3339(path);
    if started_at.is_none() {
        started_at = fallback_ts.clone();
    }
    if updated_at.is_none() {
        updated_at = fallback_ts;
    }

    let source_session_id = val
        .get("sessionId")
        .or_else(|| val.get("id"))
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| file_stem_or_name(path));

    let project_path = val
        .get("cwd")
        .or_else(|| val.get("projectPath"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| read_gemini_project_root(path))
        .or_else(|| {
            val.get("projectHash")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .map(|h| format!("project:{}", &h[..h.len().min(12)]))
        });

    let title = val
        .get("summary")
        .or_else(|| val.get("title"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| truncate_title(s, 80))
        .unwrap_or_else(|| derive_title_from_messages(&messages, "Gemini CLI Session"));
    let preview_snippet = derive_preview_snippet(&messages);
    let source_path = path.to_string_lossy().to_string();

    Some(ExternalSessionPreview {
        session: DiscoveredExternalSession {
            id: format!("gemini_cli:{}", source_session_id),
            source: ImportSource::GeminiCli,
            source_session_id,
            source_path,
            title,
            project_path,
            message_count: messages.len(),
            started_at,
            updated_at,
            preview_snippet,
        },
        messages,
    })
}

fn read_gemini_project_root(session_file: &Path) -> Option<String> {
    // Expected layout: ~/.gemini/tmp/<project-hash>/chats/session-*.json
    // Optional marker file: ~/.gemini/tmp/<project-hash>/.project_root
    let chats_dir = session_file.parent()?;
    let project_dir = chats_dir.parent()?;
    let root_file = project_dir.join(".project_root");
    let raw = fs::read_to_string(root_file).ok()?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

// ---------------------------------------------------------------------------
// Shared Extraction Helpers
// ---------------------------------------------------------------------------

fn extract_text_content(val: &Value) -> Option<String> {
    match val {
        Value::String(s) => Some(s.clone()),
        Value::Array(arr) => {
            let mut parts = Vec::new();
            for item in arr {
                if let Some(s) = item.as_str() {
                    if !s.trim().is_empty() {
                        parts.push(s.to_string());
                    }
                    continue;
                }
                let Some(obj) = item.as_object() else {
                    continue;
                };
                let block_type = obj.get("type").and_then(Value::as_str).unwrap_or("");
                if matches!(
                    block_type,
                    "tool_use" | "tool_result" | "thinking" | "image" | "file"
                ) {
                    continue;
                }
                if let Some(text) = obj.get("text").and_then(Value::as_str) {
                    if !text.trim().is_empty() {
                        parts.push(text.to_string());
                    }
                } else if let Some(nested) = obj.get("content").and_then(extract_text_content) {
                    if !nested.trim().is_empty() {
                        parts.push(nested);
                    }
                }
            }
            if parts.is_empty() {
                None
            } else {
                Some(parts.join("\n\n"))
            }
        }
        Value::Object(obj) => obj
            .get("text")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| obj.get("parts").and_then(extract_text_content)),
        _ => None,
    }
}

fn push_dedup_message(
    messages: &mut Vec<ExternalSessionMessage>,
    role: &str,
    content: String,
    timestamp: Option<String>,
) {
    if let Some(last) = messages.last() {
        if last.role == role && last.content == content {
            return;
        }
    }
    messages.push(ExternalSessionMessage {
        role: role.to_string(),
        content,
        timestamp,
    });
}

fn derive_title_from_messages(messages: &[ExternalSessionMessage], fallback: &str) -> String {
    let source_text = messages
        .iter()
        .find(|m| m.role == "user")
        .or_else(|| messages.first())
        .map(|m| m.content.as_str())
        .unwrap_or(fallback);
    let first_line = source_text
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or(fallback);
    truncate_title(first_line, 72)
}

fn derive_preview_snippet(messages: &[ExternalSessionMessage]) -> String {
    let text = messages
        .iter()
        .find(|m| m.role == "user")
        .or_else(|| messages.first())
        .map(|m| m.content.as_str())
        .unwrap_or("");
    let collapsed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    truncate_title(&collapsed, 160)
}

fn truncate_title(raw: &str, max_chars: usize) -> String {
    let single_line = raw.replace(['\r', '\n'], " ");
    let trimmed = single_line.trim();
    if trimmed.chars().count() <= max_chars {
        trimmed.to_string()
    } else {
        let prefix: String = trimmed.chars().take(max_chars.saturating_sub(1)).collect();
        format!("{}…", prefix.trim_end())
    }
}

fn file_stem_or_name(path: &Path) -> String {
    path.file_stem()
        .or_else(|| path.file_name())
        .and_then(|s| s.to_str())
        .unwrap_or("session")
        .to_string()
}

fn file_mtime_rfc3339(path: &Path) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?;
    let dt: chrono::DateTime<Utc> = modified.into();
    Some(dt.to_rfc3339())
}

fn collect_files_with_ext(dir: &Path, ext: &str, max_depth: usize, out: &mut Vec<PathBuf>) {
    if max_depth == 0 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_dir() {
            collect_files_with_ext(&path, ext, max_depth - 1, out);
        } else if file_type.is_file() {
            let matches = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case(ext))
                .unwrap_or(false);
            if matches {
                out.push(path);
            }
        }
    }
}
