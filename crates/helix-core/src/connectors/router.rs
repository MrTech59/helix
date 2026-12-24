use std::collections::HashMap;
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use serde_json::{json, Value};
use sqlx::{query_as, query_scalar};
use tokio::sync::{mpsc, watch};

use crate::activity;
use crate::attachments;
use crate::automations::EXECUTION_MODE_PROMPT;
use crate::db::Db;
use crate::events::EventSink;
use crate::models::{Project, Session};
use crate::service::{self, AcpSessionManager, PromptAttachment};
use crate::task_queue::{
    self, CreateQueuedTaskInput, QueuedTask, TASK_STATUS_CANCELLED, TASK_STATUS_DONE,
    TASK_STATUS_FAILED, TASK_STATUS_NEEDS_REVIEW, TASK_STATUS_QUEUED, TASK_STATUS_RUNNING,
};

use super::audio::{
    decode_audio_to_pcm16_16khz, ParakeetVoiceTranscriber, VoiceTranscribeError, VoiceTranscriber,
    TARGET_SAMPLE_RATE_HZ,
};
use super::telegram::{escape_telegram_html, markdown_to_telegram_html, TELEGRAM_MAX_MESSAGE_LEN};
use super::{
    consume_pairing_code, create_message_link, find_message_link_by_external_id, get_connector,
    get_thread_binding, is_dispatcher_session, is_sender_allowed,
    parse_connector_default_config_options, record_connector_event, set_session_origin,
    touch_allowed_sender, upsert_thread_binding, CreateMessageLinkInput, InboundAttachment,
    InboundCallbackAction, InboundHandler, InboundMessage, MessagingConnector,
    MessagingConnectorRecord, OutboundActionButton, OutboundMessage, UpsertThreadBindingInput,
    BINDING_KIND_DISPATCHER, BINDING_KIND_SESSION, MESSAGE_DIRECTION_INBOUND,
    MESSAGE_DIRECTION_OUTBOUND,
};

const DEFAULT_TYPING_INTERVAL_MS: u64 = 4_000;
const DEFAULT_MILESTONE_THROTTLE_MS: u64 = 3_000;

/// Result returned by [`PromptExecutor::execute_prompt`].
#[derive(Debug, Clone)]
pub struct PromptExecutionOutcome {
    pub response_text: String,
    pub message_id: Option<String>,
}

/// Pluggable execution strategy for running a prompt on a Helix session.
/// Production uses [`ServicePromptExecutor`]; tests can inject a deterministic mock.
#[async_trait]
pub trait PromptExecutor: Send + Sync {
    async fn execute_prompt(
        &self,
        db: &Db,
        acp_manager: &Arc<AcpSessionManager>,
        sink: Option<Arc<dyn EventSink>>,
        session_id: &str,
        prompt: &str,
        attachments: Option<Vec<PromptAttachment>>,
        milestone_tx: mpsc::UnboundedSender<String>,
    ) -> Result<PromptExecutionOutcome, String>;
}

/// Default [`PromptExecutor`] backed by [`service::send_prompt`].
pub struct ServicePromptExecutor;

struct MilestoneForwardingSink {
    session_id: String,
    inner: Option<Arc<dyn EventSink>>,
    milestone_tx: mpsc::UnboundedSender<String>,
}

impl EventSink for MilestoneForwardingSink {
    fn emit(&self, event: &str, payload: Value) {
        if let Some(ref inner) = self.inner {
            inner.emit(event, payload.clone());
        }
        let matches_session = payload
            .get("sessionId")
            .or_else(|| payload.get("session_id"))
            .and_then(|v| v.as_str())
            .map(|s| s == self.session_id)
            .unwrap_or(false);
        if !matches_session {
            return;
        }
        if let Some(milestone) = extract_milestone_from_event(event, &payload) {
            let _ = self.milestone_tx.send(milestone);
        }
    }
}

fn extract_milestone_from_event(event: &str, payload: &Value) -> Option<String> {
    match event {
        "prompt-update" | "acp-session-update" | "session-update" => {
            let update = payload.get("update").unwrap_or(payload);
            let kind = update
                .get("sessionUpdate")
                .or_else(|| update.get("type"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            match kind {
                "tool_call" | "toolCall" => {
                    let title = update
                        .get("title")
                        .or_else(|| update.get("toolName"))
                        .or_else(|| update.get("name"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("tool");
                    Some(format!("Running tool: {}", title))
                }
                "tool_call_update" | "toolCallUpdate" => {
                    let status = update.get("status").and_then(|v| v.as_str()).unwrap_or("");
                    let title = update
                        .get("title")
                        .or_else(|| update.get("toolName"))
                        .or_else(|| update.get("name"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("tool");
                    if !status.is_empty() {
                        Some(format!("Tool {} ({})", title, status))
                    } else {
                        None
                    }
                }
                "plan" => Some("Updating execution plan...".to_string()),
                _ => None,
            }
        }
        "acp-permission-request" | "permission-request" => {
            let tool = payload
                .get("toolName")
                .or_else(|| payload.get("tool_name"))
                .or_else(|| payload.get("title"))
                .and_then(|v| v.as_str())
                .unwrap_or("action");
            Some(format!("Waiting for approval: {}", tool))
        }
        _ => None,
    }
}

#[async_trait]
impl PromptExecutor for ServicePromptExecutor {
    async fn execute_prompt(
        &self,
        db: &Db,
        acp_manager: &Arc<AcpSessionManager>,
        sink: Option<Arc<dyn EventSink>>,
        session_id: &str,
        prompt: &str,
        attachments: Option<Vec<PromptAttachment>>,
        milestone_tx: mpsc::UnboundedSender<String>,
    ) -> Result<PromptExecutionOutcome, String> {
        let forwarding_sink: Arc<dyn EventSink> = Arc::new(MilestoneForwardingSink {
            session_id: session_id.to_string(),
            inner: sink,
            milestone_tx,
        });

        service::send_prompt(
            Some(forwarding_sink),
            db,
            acp_manager,
            session_id.to_string(),
            prompt.to_string(),
            attachments,
        )
        .await?;

        let latest: Option<(String, String)> = sqlx::query_as(
            "SELECT id, content FROM messages
             WHERE session_id = ? AND role = 'assistant'
             ORDER BY created_at DESC
             LIMIT 1",
        )
        .bind(session_id)
        .fetch_optional(db)
        .await
        .map_err(|e| e.to_string())?;

        match latest {
            Some((msg_id, content)) => Ok(PromptExecutionOutcome {
                response_text: content,
                message_id: Some(msg_id),
            }),
            None => Ok(PromptExecutionOutcome {
                response_text: String::new(),
                message_id: None,
            }),
        }
    }
}

/// Execution mode resolved from a connector's configuration.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConnectorExecutionMode {
    /// Long-lived visible standalone Orchestrator ACP session with workspace/task-queue MCP tools.
    Dispatcher,
    /// Interactive ACP session bound to a specific Helix project.
    DirectSession { project_id: String },
    /// Task Queue mode bound to a specific Helix project (with git worktree isolation).
    DirectTaskQueue { project_id: String, use_worktree: bool },
}

#[derive(Debug, Clone)]
struct RouterConnectorConfig {
    execution_mode_override: Option<String>,
    direct_task_queue: bool,
    use_worktree: bool,
    topic_project_bindings: HashMap<String, String>,
}

impl RouterConnectorConfig {
    fn from_json(raw: &str) -> Self {
        let val = serde_json::from_str::<Value>(raw).unwrap_or_else(|_| json!({}));
        let execution_mode_override = val
            .get("executionMode")
            .or_else(|| val.get("execution_mode"))
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let direct_task_queue = val
            .get("directTaskQueue")
            .or_else(|| val.get("direct_task_queue"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        let use_worktree = val
            .get("useWorktree")
            .or_else(|| val.get("use_worktree"))
            .and_then(|v| v.as_bool())
            .unwrap_or(true);

        let mut topic_project_bindings = HashMap::new();
        if let Some(map) = val
            .get("topicProjectBindings")
            .or_else(|| val.get("topic_project_bindings"))
            .and_then(|v| v.as_object())
        {
            for (k, v) in map {
                if let Some(pid) = v.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                    topic_project_bindings.insert(k.trim().to_string(), pid.to_string());
                }
            }
        }

        Self {
            execution_mode_override,
            direct_task_queue,
            use_worktree,
            topic_project_bindings,
        }
    }
}

/// Platform-agnostic inbound router enforcing pairing/allowlist security,
/// slash commands, reply-to-message linking, Forum Topic thread routing,
/// Dispatcher & Direct Project Binding modes, and interactive turn updates.
pub struct ConnectorRouter {
    db: Db,
    acp_manager: Weak<AcpSessionManager>,
    event_sink: Option<Arc<dyn EventSink>>,
    executor: Arc<dyn PromptExecutor>,
    voice_transcriber: Option<Arc<dyn VoiceTranscriber>>,
    typing_interval_ms: u64,
    milestone_throttle_ms: u64,
}

impl ConnectorRouter {
    pub fn new(
        db: Db,
        acp_manager: Weak<AcpSessionManager>,
        event_sink: Option<Arc<dyn EventSink>>,
    ) -> Self {
        Self {
            db,
            acp_manager,
            event_sink,
            executor: Arc::new(ServicePromptExecutor),
            voice_transcriber: None,
            typing_interval_ms: DEFAULT_TYPING_INTERVAL_MS,
            milestone_throttle_ms: DEFAULT_MILESTONE_THROTTLE_MS,
        }
    }

    pub fn with_executor(mut self, executor: Arc<dyn PromptExecutor>) -> Self {
        self.executor = executor;
        self
    }

    pub fn with_voice_transcriber(mut self, transcriber: Arc<dyn VoiceTranscriber>) -> Self {
        self.voice_transcriber = Some(transcriber);
        self
    }

    fn resolve_voice_transcriber(
        &self,
        acp_manager: &Arc<AcpSessionManager>,
    ) -> Arc<dyn VoiceTranscriber> {
        if let Some(ref custom) = self.voice_transcriber {
            Arc::clone(custom)
        } else {
            Arc::new(ParakeetVoiceTranscriber::new(Arc::clone(
                &acp_manager.voice_manager,
            )))
        }
    }

    pub fn with_timings(mut self, typing_interval_ms: u64, milestone_throttle_ms: u64) -> Self {
        self.typing_interval_ms = typing_interval_ms.max(10);
        self.milestone_throttle_ms = milestone_throttle_ms.max(10);
        self
    }

    fn acp_manager(&self) -> Result<Arc<AcpSessionManager>, String> {
        self.acp_manager
            .upgrade()
            .ok_or_else(|| "Helix runtime is shutting down".to_string())
    }

    async fn send_reply(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        msg: &InboundMessage,
        html_text: String,
        buttons: Vec<Vec<OutboundActionButton>>,
    ) -> Result<String, String> {
        let res = connector
            .send_message(OutboundMessage {
                external_chat_id: msg.external_chat_id.clone(),
                external_thread_id: msg.external_thread_id.clone(),
                reply_to_message_id: Some(msg.external_message_id.clone()),
                text: html_text,
                parse_mode: Some("HTML".to_string()),
                buttons,
            })
            .await?;
        Ok(res.external_message_id)
    }

    async fn handle_pair_command(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        msg: &InboundMessage,
        args: &str,
    ) -> Result<(), String> {
        let code = args.split_whitespace().next().unwrap_or("").trim();
        if code.is_empty() {
            let _ = self
                .send_reply(
                    connector,
                    msg,
                    "Usage: <code>/pair &lt;code&gt;</code>\nGenerate a pairing code in Helix Settings &rarr; Connectors.".to_string(),
                    vec![],
                )
                .await;
            return Ok(());
        }

        match consume_pairing_code(
            &self.db,
            self.event_sink.as_ref(),
            &msg.connector_id,
            code,
            &msg.sender_id,
            msg.sender_username.clone(),
            msg.sender_display_name.clone(),
        )
        .await
        {
            Ok(sender) => {
                let label = sender
                    .platform_username
                    .as_deref()
                    .map(|u| format!("@{}", escape_telegram_html(u)))
                    .or_else(|| sender.display_name.as_deref().map(escape_telegram_html))
                    .unwrap_or_else(|| escape_telegram_html(&sender.platform_user_id));
                let _ = self
                    .send_reply(
                        connector,
                        msg,
                        format!(
                            "<b>Paired successfully!</b> Welcome, {}.\nSend any message to start, or use <code>/help</code> to see available commands.",
                            label
                        ),
                        vec![],
                    )
                    .await;
            }
            Err(err) => {
                let _ = record_connector_event(
                    &self.db,
                    self.event_sink.as_ref(),
                    &msg.connector_id,
                    "pairing_failed",
                    "warn",
                    &format!("Pairing failed for sender '{}': {}", msg.sender_id, err),
                    json!({
                        "senderId": msg.sender_id,
                        "senderUsername": msg.sender_username,
                        "chatId": msg.external_chat_id,
                        "error": err,
                    }),
                )
                .await;
                let _ = self
                    .send_reply(
                        connector,
                        msg,
                        format!("<b>Pairing failed:</b> {}", escape_telegram_html(&err)),
                        vec![],
                    )
                    .await;
            }
        }
        Ok(())
    }

    async fn handle_help_command(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        record: &MessagingConnectorRecord,
        msg: &InboundMessage,
    ) -> Result<(), String> {
        let mode = resolve_execution_mode(record, msg.external_thread_id.as_deref());
        let mode_label = match mode {
            ConnectorExecutionMode::Dispatcher => "Dispatcher (Orchestrator)",
            ConnectorExecutionMode::DirectSession { .. } => "Direct Project Session",
            ConnectorExecutionMode::DirectTaskQueue { .. } => "Direct Project Task Queue",
        };
        let text = format!(
            "<b>Helix Bot Commands</b>\n\
             Mode: <code>{}</code>\n\n\
             <code>/pair &lt;code&gt;</code> — Pair your account with Helix\n\
             <code>/task [project] &lt;prompt&gt;</code> — Enqueue a background task (with worktree)\n\
             <code>/projects</code> — List Helix projects\n\
             <code>/sessions [project]</code> — List recent sessions\n\
             <code>/switch &lt;id&gt;</code> — Switch this chat/topic to a session\n\
             <code>/new [project]</code> — Start a new session in this chat/topic\n\
             <code>/clear</code> — Clear context and start a fresh session\n\
             <code>/status</code> — Show active sessions, binding, and task queue status\n\
             <code>/cancel [id]</code> — Cancel a running prompt or queued task\n\
             <code>/help</code> — Show this help message",
            escape_telegram_html(mode_label)
        );
        let _ = self.send_reply(connector, msg, text, vec![]).await;
        Ok(())
    }

    async fn handle_projects_command(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        record: &MessagingConnectorRecord,
        msg: &InboundMessage,
    ) -> Result<(), String> {
        let projects = service::list_projects(&self.db).await?;
        if projects.is_empty() {
            let _ = self
                .send_reply(
                    connector,
                    msg,
                    "No projects configured in Helix yet.".to_string(),
                    vec![],
                )
                .await;
            return Ok(());
        }

        let mut lines = vec!["<b>Helix Projects</b>".to_string()];
        for p in &projects {
            let is_default = record.default_project_id.as_deref() == Some(p.id.as_str());
            let default_badge = if is_default { " <i>(default)</i>" } else { "" };
            let dir = if p.working_dir.trim().is_empty() {
                "—"
            } else {
                p.working_dir.as_str()
            };
            lines.push(format!(
                "• <b>{}</b>{} [<code>{}</code>]\n  <code>{}</code>",
                escape_telegram_html(&p.name),
                default_badge,
                short_id(&p.id),
                escape_telegram_html(dir),
            ));
        }
        let _ = self.send_reply(connector, msg, lines.join("\n"), vec![]).await;
        Ok(())
    }

    async fn handle_sessions_command(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        msg: &InboundMessage,
        args: &str,
    ) -> Result<(), String> {
        let projects = service::list_projects(&self.db).await?;
        let project_names: HashMap<String, String> = projects
            .iter()
            .map(|p| (p.id.clone(), p.name.clone()))
            .collect();

        let filter_project = if !args.trim().is_empty() {
            match find_project_by_selector(&projects, args.trim()) {
                Some(p) => Some(p.id.clone()),
                None => {
                    let _ = self
                        .send_reply(
                            connector,
                            msg,
                            format!(
                                "No project matched <code>{}</code>. Run <code>/projects</code> to list projects.",
                                escape_telegram_html(args.trim())
                            ),
                            vec![],
                        )
                        .await;
                    return Ok(());
                }
            }
        } else {
            None
        };

        let sessions: Vec<Session> = match filter_project {
            Some(ref pid) => query_as::<_, Session>(
                "SELECT * FROM sessions WHERE project_id = ? ORDER BY updated_at DESC LIMIT 15",
            )
            .bind(pid)
            .fetch_all(&self.db)
            .await
            .map_err(|e| e.to_string())?,
            None => query_as::<_, Session>(
                "SELECT * FROM sessions ORDER BY updated_at DESC LIMIT 15",
            )
            .fetch_all(&self.db)
            .await
            .map_err(|e| e.to_string())?,
        };

        if sessions.is_empty() {
            let _ = self
                .send_reply(
                    connector,
                    msg,
                    "No sessions found. Use <code>/new [project]</code> to start one.".to_string(),
                    vec![],
                )
                .await;
            return Ok(());
        }

        let current_binding = get_thread_binding(
            &self.db,
            &msg.connector_id,
            &msg.external_chat_id,
            msg.external_thread_id.as_deref(),
        )
        .await?;
        let active_ids: Vec<String> = match self.acp_manager() {
            Ok(m) => service::list_active_sessions(&self.db, &m)
                .await
                .map(|s| s.prompt_session_ids)
                .unwrap_or_default(),
            Err(_) => Vec::new(),
        };

        let mut lines = vec!["<b>Recent Sessions</b>".to_string()];
        for s in &sessions {
            let bound = current_binding
                .as_ref()
                .map(|b| b.session_id == s.id)
                .unwrap_or(false);
            let is_disp = is_dispatcher_session(&self.db, &s.id).await;
            let running = active_ids.iter().any(|id| id == &s.id);
            let proj = s
                .project_id
                .as_deref()
                .and_then(|pid| project_names.get(pid))
                .map(|n| format!(" ({})", escape_telegram_html(n)))
                .unwrap_or_default();
            let mut tags = Vec::new();
            if bound {
                tags.push("bound");
            }
            if is_disp {
                tags.push("dispatcher");
            }
            if running {
                tags.push("running");
            }
            let tag_str = if tags.is_empty() {
                String::new()
            } else {
                format!(" [{}]", tags.join(", "))
            };
            lines.push(format!(
                "• <code>{}</code> — <b>{}</b>{}{}",
                short_id(&s.id),
                escape_telegram_html(&s.title),
                proj,
                tag_str
            ));
        }
        lines.push("\nUse <code>/switch &lt;id&gt;</code> to bind this chat/topic.".to_string());
        let _ = self.send_reply(connector, msg, lines.join("\n"), vec![]).await;
        Ok(())
    }

    async fn handle_switch_command(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        msg: &InboundMessage,
        args: &str,
    ) -> Result<(), String> {
        let selector = args.split_whitespace().next().unwrap_or("").trim();
        if selector.is_empty() {
            let _ = self
                .send_reply(
                    connector,
                    msg,
                    "Usage: <code>/switch &lt;session-id&gt;</code>\nRun <code>/sessions</code> to list available session IDs.".to_string(),
                    vec![],
                )
                .await;
            return Ok(());
        }

        let session = match find_session_by_id_or_prefix(&self.db, selector).await? {
            Ok(s) => s,
            Err(err) => {
                let _ = self
                    .send_reply(connector, msg, escape_telegram_html(&err), vec![])
                    .await;
                return Ok(());
            }
        };

        let binding_kind = if is_dispatcher_session(&self.db, &session.id).await {
            BINDING_KIND_DISPATCHER
        } else {
            BINDING_KIND_SESSION
        };

        upsert_thread_binding(
            &self.db,
            UpsertThreadBindingInput {
                connector_id: msg.connector_id.clone(),
                external_chat_id: msg.external_chat_id.clone(),
                external_thread_id: msg.external_thread_id.clone(),
                session_id: session.id.clone(),
                binding_kind: Some(binding_kind.to_string()),
            },
        )
        .await?;

        let _ = self
            .send_reply(
                connector,
                msg,
                format!(
                    "Switched to session <b>{}</b> (<code>{}</code>).",
                    escape_telegram_html(&session.title),
                    short_id(&session.id)
                ),
                vec![],
            )
            .await;
        Ok(())
    }

    async fn handle_new_command(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        record: &MessagingConnectorRecord,
        msg: &InboundMessage,
        args: &str,
    ) -> Result<(), String> {
        let projects = service::list_projects(&self.db).await?;
        let trimmed = args.trim();
        let (project_id, project_name) = if !trimmed.is_empty() {
            match find_project_by_selector(&projects, trimmed) {
                Some(p) => (Some(p.id.clone()), Some(p.name.clone())),
                None => {
                    let _ = self
                        .send_reply(
                            connector,
                            msg,
                            format!(
                                "No project matched <code>{}</code>. Run <code>/projects</code> to list projects.",
                                escape_telegram_html(trimmed)
                            ),
                            vec![],
                        )
                        .await;
                    return Ok(());
                }
            }
        } else if let Some(ref default_pid) = record.default_project_id {
            let name = projects
                .iter()
                .find(|p| p.id == *default_pid)
                .map(|p| p.name.clone());
            (Some(default_pid.clone()), name)
        } else {
            (None, None)
        };

        let is_dispatcher = project_id.is_none()
            && matches!(
                resolve_execution_mode(record, msg.external_thread_id.as_deref()),
                ConnectorExecutionMode::Dispatcher
            );

        let session = if is_dispatcher {
            self.create_dispatcher_session_with_suffix(record, msg, true)
                .await?
        } else {
            let base_title = match project_name.as_deref() {
                Some(name) => format!("Telegram — {}", name),
                None => format!("Telegram — {}", record.name),
            };
            let title = self.disambiguate_session_title(&base_title).await;

            let session = service::create_session(
                &self.db,
                project_id,
                title,
                record.default_agent_connection_id.clone(),
            )
            .await?;
            set_session_origin(&self.db, &session.id, &record.id, &record.platform).await?;

            upsert_thread_binding(
                &self.db,
                UpsertThreadBindingInput {
                    connector_id: record.id.clone(),
                    external_chat_id: msg.external_chat_id.clone(),
                    external_thread_id: msg.external_thread_id.clone(),
                    session_id: session.id.clone(),
                    binding_kind: Some(BINDING_KIND_SESSION.to_string()),
                },
            )
            .await?;
            self.emit_session_updated(&session.id).await;
            session
        };

        let proj_suffix = project_name
            .as_deref()
            .map(|n| format!(" in project <b>{}</b>", escape_telegram_html(n)))
            .unwrap_or_default();
        let _ = self
            .send_reply(
                connector,
                msg,
                format!(
                    "Started new session <b>{}</b> (<code>{}</code>){}.",
                    escape_telegram_html(&session.title),
                    short_id(&session.id),
                    proj_suffix
                ),
                vec![],
            )
            .await;
        Ok(())
    }

    async fn handle_clear_command(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        record: &MessagingConnectorRecord,
        msg: &InboundMessage,
    ) -> Result<(), String> {
        let current_binding = get_thread_binding(
            &self.db,
            &msg.connector_id,
            &msg.external_chat_id,
            msg.external_thread_id.as_deref(),
        )
        .await?;

        // If this chat/topic is already bound to a session, reset its AI context in-place
        // and insert a visual divider so the open Helix session tab stays live.
        if let Some(binding) = current_binding {
            let acp_manager = self.acp_manager()?;
            let session = service::reset_session_context(
                self.event_sink.clone(),
                &self.db,
                &acp_manager,
                &binding.session_id,
                "Context cleared via Telegram — fresh AI session",
            )
            .await?;
            let _ = self
                .send_reply(
                    connector,
                    msg,
                    format!(
                        "Cleared AI context in <b>{}</b> (<code>{}</code>). Your next message will start with a fresh context window.",
                        escape_telegram_html(&session.title),
                        short_id(&session.id),
                    ),
                    vec![],
                )
                .await;
            return Ok(());
        }

        // No existing binding yet — create an initial session matching the connector's mode.
        let session = match resolve_execution_mode(record, msg.external_thread_id.as_deref()) {
            ConnectorExecutionMode::Dispatcher => self.create_dispatcher_session(record, msg).await?,
            ConnectorExecutionMode::DirectSession { project_id }
            | ConnectorExecutionMode::DirectTaskQueue { project_id, .. } => {
                let projects = service::list_projects(&self.db).await?;
                let proj_name = projects
                    .iter()
                    .find(|p| p.id == project_id)
                    .map(|p| p.name.clone());
                let title = match proj_name.as_deref() {
                    Some(name) => format!("Telegram — {}", name),
                    None => format!("Telegram — {}", record.name),
                };
                let session = service::create_session(
                    &self.db,
                    Some(project_id),
                    title,
                    record.default_agent_connection_id.clone(),
                )
                .await?;
                set_session_origin(&self.db, &session.id, &record.id, &record.platform).await?;
                upsert_thread_binding(
                    &self.db,
                    UpsertThreadBindingInput {
                        connector_id: record.id.clone(),
                        external_chat_id: msg.external_chat_id.clone(),
                        external_thread_id: msg.external_thread_id.clone(),
                        session_id: session.id.clone(),
                        binding_kind: Some(BINDING_KIND_SESSION.to_string()),
                    },
                )
                .await?;
                self.emit_session_updated(&session.id).await;
                session
            }
        };

        let _ = self
            .send_reply(
                connector,
                msg,
                format!(
                    "Started fresh session <b>{}</b> (<code>{}</code>).",
                    escape_telegram_html(&session.title),
                    short_id(&session.id),
                ),
                vec![],
            )
            .await;
        Ok(())
    }

    async fn handle_task_command(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        record: &MessagingConnectorRecord,
        msg: &InboundMessage,
        args: &str,
    ) -> Result<(), String> {
        let trimmed = args.trim();
        if trimmed.is_empty() {
            let _ = self
                .send_reply(
                    connector,
                    msg,
                    "Usage: <code>/task [project] &lt;prompt&gt;</code>".to_string(),
                    vec![],
                )
                .await;
            return Ok(());
        }

        let projects = service::list_projects(&self.db).await?;
        let cfg = RouterConnectorConfig::from_json(&record.config_json);

        // Try matching the first token as a project selector if there is remaining prompt text.
        let (resolved_project, prompt_text) = match split_first_token(trimmed) {
            (first, rest) if !rest.is_empty() => {
                if let Some(p) = find_project_by_selector(&projects, first) {
                    (Some(p.clone()), rest.to_string())
                } else {
                    (
                        resolve_default_project(&projects, record, msg.external_thread_id.as_deref()),
                        trimmed.to_string(),
                    )
                }
            }
            _ => (
                resolve_default_project(&projects, record, msg.external_thread_id.as_deref()),
                trimmed.to_string(),
            ),
        };

        let Some(project) = resolved_project else {
            let _ = self
                .send_reply(
                    connector,
                    msg,
                    "Could not determine a target project. Specify one with <code>/task &lt;project&gt; &lt;prompt&gt;</code> or set a default project in connector settings.".to_string(),
                    vec![],
                )
                .await;
            return Ok(());
        };

        self.enqueue_connector_task(connector, record, msg, &project, &prompt_text, cfg.use_worktree)
            .await
    }

    async fn enqueue_connector_task(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        record: &MessagingConnectorRecord,
        msg: &InboundMessage,
        project: &Project,
        prompt_text: &str,
        use_worktree: bool,
    ) -> Result<(), String> {
        let title = summarize_title(prompt_text, 72);
        let connector_cfg_opts = parse_connector_default_config_options(&record.config_json);
        let config_options_json = if connector_cfg_opts.is_empty() {
            "{}".to_string()
        } else {
            serde_json::to_string(&connector_cfg_opts).unwrap_or_else(|_| "{}".to_string())
        };
        let task = task_queue::create_queued_task(
            &self.db,
            self.event_sink.as_ref(),
            CreateQueuedTaskInput {
                project_id: project.id.clone(),
                title,
                description: format!("Enqueued from {} ({})", record.platform, record.name),
                prompt: prompt_text.to_string(),
                priority: 0,
                execution_mode: EXECUTION_MODE_PROMPT.to_string(),
                agent_connection_id: record.default_agent_connection_id.clone(),
                config_options_json,
                team_preset_id: None,
                target_node_id: None,
                use_worktree: Some(use_worktree),
                max_retries: 1,
                source_provider: Some(record.platform.clone()),
                source_issue_key: None,
                source_issue_url: None,
                source_issue_title: None,
                origin_connector_id: Some(record.id.clone()),
                origin_platform: Some(record.platform.clone()),
            },
        )
        .await?;

        let _ = record_connector_event(
            &self.db,
            self.event_sink.as_ref(),
            &record.id,
            "task_enqueued",
            "info",
            &format!("Enqueued task '{}' ({})", task.title, short_id(&task.id)),
            json!({
                "taskId": task.id,
                "projectId": project.id,
                "useWorktree": task.use_worktree,
                "chatId": msg.external_chat_id,
            }),
        )
        .await;

        let wt_label = if task.use_worktree { "yes" } else { "no" };
        let buttons = vec![vec![OutboundActionButton {
            label: "Cancel Task".to_string(),
            callback_data: format!("cancel:{}", task.id),
        }]];

        let _ = self
            .send_reply(
                connector,
                msg,
                format!(
                    "<b>Task queued</b> [<code>{}</code>]\nProject: <b>{}</b>\nTitle: {}\nWorktree: <code>{}</code>\nStatus: <code>{}</code>",
                    short_id(&task.id),
                    escape_telegram_html(&project.name),
                    escape_telegram_html(&task.title),
                    wt_label,
                    escape_telegram_html(&task.status),
                ),
                buttons,
            )
            .await;

        Ok(())
    }

    async fn handle_status_command(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        record: &MessagingConnectorRecord,
        msg: &InboundMessage,
    ) -> Result<(), String> {
        let binding = get_thread_binding(
            &self.db,
            &record.id,
            &msg.external_chat_id,
            msg.external_thread_id.as_deref(),
        )
        .await?;

        let binding_line = match binding {
            Some(b) => {
                let title = service::get_session(&self.db, b.session_id.clone())
                    .await
                    .map(|s| s.title)
                    .unwrap_or_else(|_| "(deleted)".to_string());
                format!(
                    "Bound session: <b>{}</b> (<code>{}</code>, <i>{}</i>)",
                    escape_telegram_html(&title),
                    short_id(&b.session_id),
                    escape_telegram_html(&b.binding_kind)
                )
            }
            None => "Bound session: <i>none (will auto-bind on next message)</i>".to_string(),
        };

        let active_summary = match self.acp_manager() {
            Ok(m) => service::list_active_sessions(&self.db, &m).await.ok(),
            Err(_) => None,
        };
        let active_prompts = active_summary
            .as_ref()
            .map(|s| s.prompt_session_ids.len())
            .unwrap_or(0);
        let pending_perms = active_summary
            .as_ref()
            .map(|s| s.pending_permission_session_ids.len())
            .unwrap_or(0);

        let queued_count: i64 =
            query_scalar("SELECT COUNT(*) FROM queued_tasks WHERE status = ?")
                .bind(TASK_STATUS_QUEUED)
                .fetch_one(&self.db)
                .await
                .unwrap_or(0);
        let running_count: i64 =
            query_scalar("SELECT COUNT(*) FROM queued_tasks WHERE status = ?")
                .bind(TASK_STATUS_RUNNING)
                .fetch_one(&self.db)
                .await
                .unwrap_or(0);
        let review_count: i64 =
            query_scalar("SELECT COUNT(*) FROM queued_tasks WHERE status = ?")
                .bind(TASK_STATUS_NEEDS_REVIEW)
                .fetch_one(&self.db)
                .await
                .unwrap_or(0);
        let failed_count: i64 =
            query_scalar("SELECT COUNT(*) FROM queued_tasks WHERE status = ?")
                .bind(TASK_STATUS_FAILED)
                .fetch_one(&self.db)
                .await
                .unwrap_or(0);

        let text = format!(
            "<b>Helix Status</b>\n\
             Connector: <b>{}</b> (<code>{}</code>)\n\
             {}\n\
             Active prompts: <code>{}</code> | Pending approvals: <code>{}</code>\n\
             Task Queue: <code>{}</code> queued, <code>{}</code> running, <code>{}</code> needs review, <code>{}</code> failed",
            escape_telegram_html(&record.name),
            escape_telegram_html(&record.platform),
            binding_line,
            active_prompts,
            pending_perms,
            queued_count,
            running_count,
            review_count,
            failed_count,
        );
        let _ = self.send_reply(connector, msg, text, vec![]).await;
        Ok(())
    }

    async fn handle_cancel_command(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        msg: &InboundMessage,
        args: &str,
    ) -> Result<(), String> {
        let selector = args.split_whitespace().next().unwrap_or("").trim();

        // If no ID specified, cancel the currently bound session's prompt.
        if selector.is_empty() {
            let binding = get_thread_binding(
                &self.db,
                &msg.connector_id,
                &msg.external_chat_id,
                msg.external_thread_id.as_deref(),
            )
            .await?;
            let Some(b) = binding else {
                let _ = self
                    .send_reply(
                        connector,
                        msg,
                        "No active session bound to this chat. Provide a task or session ID: <code>/cancel &lt;id&gt;</code>.".to_string(),
                        vec![],
                    )
                    .await;
                return Ok(());
            };
            let result_text = self.cancel_session_by_id(&b.session_id).await?;
            let _ = self.send_reply(connector, msg, result_text, vec![]).await;
            return Ok(());
        }

        let result_text = self.cancel_target_by_selector(selector).await?;
        let _ = self.send_reply(connector, msg, result_text, vec![]).await;
        Ok(())
    }

    async fn cancel_session_by_id(&self, session_id: &str) -> Result<String, String> {
        let acp = self.acp_manager()?;
        service::cancel_prompt_for_session(
            self.event_sink.clone(),
            Some(&self.db),
            &acp,
            session_id.to_string(),
        )
        .await?;
        Ok(format!(
            "Cancelled active prompt for session <code>{}</code>.",
            short_id(session_id)
        ))
    }

    async fn cancel_target_by_selector(&self, selector: &str) -> Result<String, String> {
        // First try matching a queued/running task.
        if let Some(task) = find_task_by_id_or_prefix(&self.db, selector).await? {
            if matches!(task.status.as_str(), TASK_STATUS_DONE | TASK_STATUS_CANCELLED) {
                return Ok(format!(
                    "Task <code>{}</code> is already <code>{}</code>.",
                    short_id(&task.id),
                    escape_telegram_html(&task.status)
                ));
            }
            let cancelled = if let Ok(acp) = self.acp_manager() {
                task_queue::cancel_queued_task_with_acp(
                    &self.db,
                    &acp,
                    self.event_sink.as_ref(),
                    &task.id,
                )
                .await?
            } else {
                task_queue::cancel_queued_task(&self.db, self.event_sink.as_ref(), &task.id)
                    .await?
            };
            return Ok(format!(
                "Cancelled task <b>{}</b> (<code>{}</code>).",
                escape_telegram_html(&cancelled.title),
                short_id(&cancelled.id)
            ));
        }

        // Otherwise try matching a session.
        if let Ok(session) = find_session_by_id_or_prefix(&self.db, selector).await? {
            return self.cancel_session_by_id(&session.id).await;
        }

        Ok(format!(
            "No task or session matched <code>{}</code>.",
            escape_telegram_html(selector)
        ))
    }

    /// Resolve or create the target session (or enqueue a direct task) for a non-command message.
    async fn route_chat_message(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        record: &MessagingConnectorRecord,
        msg: &InboundMessage,
    ) -> Result<(), String> {
        // 1. Reply-to-message lookup via connector_message_links
        if let Some(ref reply_to_id) = msg.reply_to_message_id {
            if let Some(link) = find_message_link_by_external_id(
                &self.db,
                &record.id,
                &msg.external_chat_id,
                reply_to_id,
            )
            .await?
            {
                if let Some(ref sid) = link.session_id {
                    if let Ok(session) = service::get_session(&self.db, sid.clone()).await {
                        return self
                            .execute_interactive_turn(connector, record, msg, &session)
                            .await;
                    }
                }
            }
        }

        // 2. Existing thread / chat binding via connector_thread_bindings
        if let Some(binding) = get_thread_binding(
            &self.db,
            &record.id,
            &msg.external_chat_id,
            msg.external_thread_id.as_deref(),
        )
        .await?
        {
            if let Ok(session) = service::get_session(&self.db, binding.session_id.clone()).await {
                return self
                    .execute_interactive_turn(connector, record, msg, &session)
                    .await;
            }
        }

        // 3. No existing binding — resolve execution mode from connector config
        match resolve_execution_mode(record, msg.external_thread_id.as_deref()) {
            ConnectorExecutionMode::DirectTaskQueue {
                project_id,
                use_worktree,
            } => {
                let projects = service::list_projects(&self.db).await?;
                if let Some(project) = projects.into_iter().find(|p| p.id == project_id) {
                    return self
                        .enqueue_connector_task(
                            connector,
                            record,
                            msg,
                            &project,
                            &msg.text,
                            use_worktree,
                        )
                        .await;
                }
                // Fallback to Dispatcher if project was deleted
                let session = self.create_dispatcher_session(record, msg).await?;
                self.execute_interactive_turn(connector, record, msg, &session)
                    .await
            }
            ConnectorExecutionMode::DirectSession { project_id } => {
                let projects = service::list_projects(&self.db).await?;
                let proj_name = projects
                    .iter()
                    .find(|p| p.id == project_id)
                    .map(|p| p.name.clone());
                let title = match proj_name.as_deref() {
                    Some(name) => format!("Telegram — {}", name),
                    None => format!("Telegram — {}", record.name),
                };
                let session = service::create_session(
                    &self.db,
                    Some(project_id),
                    title,
                    record.default_agent_connection_id.clone(),
                )
                .await?;
                set_session_origin(&self.db, &session.id, &record.id, &record.platform).await?;
                upsert_thread_binding(
                    &self.db,
                    UpsertThreadBindingInput {
                        connector_id: record.id.clone(),
                        external_chat_id: msg.external_chat_id.clone(),
                        external_thread_id: msg.external_thread_id.clone(),
                        session_id: session.id.clone(),
                        binding_kind: Some(BINDING_KIND_SESSION.to_string()),
                    },
                )
                .await?;
                self.execute_interactive_turn(connector, record, msg, &session)
                    .await
            }
            ConnectorExecutionMode::Dispatcher => {
                let session = self.create_dispatcher_session(record, msg).await?;
                self.execute_interactive_turn(connector, record, msg, &session)
                    .await
            }
        }
    }

    async fn disambiguate_session_title(&self, base_title: &str) -> String {
        let existing_count: i64 = query_scalar("SELECT COUNT(*) FROM sessions WHERE title = ?")
            .bind(base_title)
            .fetch_one(&self.db)
            .await
            .unwrap_or(0);
        if existing_count > 0 {
            format!("{} ({})", base_title, chrono::Utc::now().format("%H:%M"))
        } else {
            base_title.to_string()
        }
    }

    async fn emit_session_updated(&self, session_id: &str) {
        if let Some(ref sink) = self.event_sink {
            if let Ok(Some(session)) =
                query_as::<_, Session>("SELECT * FROM sessions WHERE id = ? LIMIT 1")
                    .bind(session_id)
                    .fetch_optional(&self.db)
                    .await
            {
                if let Ok(val) = serde_json::to_value(&session) {
                    sink.emit("session-updated", val);
                }
            }
        }
    }

    async fn create_dispatcher_session(
        &self,
        record: &MessagingConnectorRecord,
        msg: &InboundMessage,
    ) -> Result<Session, String> {
        self.create_dispatcher_session_with_suffix(record, msg, false)
            .await
    }

    async fn create_dispatcher_session_with_suffix(
        &self,
        record: &MessagingConnectorRecord,
        msg: &InboundMessage,
        disambiguate: bool,
    ) -> Result<Session, String> {
        let base_title = match msg.external_thread_id.as_deref().filter(|s| !s.is_empty()) {
            Some(tid) => format!("Telegram Dispatcher (Topic {})", tid),
            None => format!("Telegram Dispatcher — {}", record.name),
        };
        let title = if disambiguate {
            self.disambiguate_session_title(&base_title).await
        } else {
            base_title
        };
        let session = service::create_session(
            &self.db,
            None,
            title,
            record.default_agent_connection_id.clone(),
        )
        .await?;
        set_session_origin(&self.db, &session.id, &record.id, &record.platform).await?;
        upsert_thread_binding(
            &self.db,
            UpsertThreadBindingInput {
                connector_id: record.id.clone(),
                external_chat_id: msg.external_chat_id.clone(),
                external_thread_id: msg.external_thread_id.clone(),
                session_id: session.id.clone(),
                binding_kind: Some(BINDING_KIND_DISPATCHER.to_string()),
            },
        )
        .await?;
        self.emit_session_updated(&session.id).await;
        Ok(session)
    }

    /// Download and transcribe any `voice` / `audio` attachments via local Parakeet STT,
    /// echoing `🎙️ "<transcript>"` in Telegram before dispatching.
    /// Returns `Ok(Some(effective_msg))` to continue routing, or `Ok(None)` if handled/aborted
    /// (e.g., Parakeet model not installed).
    async fn preprocess_voice_attachments(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        record: &MessagingConnectorRecord,
        msg: InboundMessage,
    ) -> Result<Option<InboundMessage>, String> {
        let voice_atts: Vec<InboundAttachment> = msg
            .attachments
            .iter()
            .filter(|a| a.kind == "voice" || a.kind == "audio")
            .cloned()
            .collect();
        if voice_atts.is_empty() {
            return Ok(Some(msg));
        }

        let acp_manager = self.acp_manager()?;
        let transcriber = self.resolve_voice_transcriber(&acp_manager);
        let mut transcripts: Vec<String> = Vec::new();

        for att in &voice_atts {
            let (file_path, raw_bytes) = match connector.download_file(&att.file_id).await {
                Ok(pair) => pair,
                Err(err) => {
                    let _ = self
                        .send_reply(
                            connector,
                            &msg,
                            format!(
                                "<b>Voice download failed:</b> {}",
                                escape_telegram_html(&err)
                            ),
                            vec![],
                        )
                        .await;
                    let _ = record_connector_event(
                        &self.db,
                        self.event_sink.as_ref(),
                        &record.id,
                        "voice_failed",
                        "error",
                        &format!("Failed to download voice attachment: {}", err),
                        json!({ "fileId": att.file_id, "error": err }),
                    )
                    .await;
                    return Ok(None);
                }
            };

            let file_hint = att.file_name.as_deref().or(Some(file_path.as_str()));
            let pcm16 = match decode_audio_to_pcm16_16khz(
                &raw_bytes,
                att.mime_type.as_deref(),
                file_hint,
            )
            .await
            {
                Ok(pcm) => pcm,
                Err(err) => {
                    let _ = self
                        .send_reply(
                            connector,
                            &msg,
                            format!(
                                "<b>Could not decode voice message:</b> {}",
                                escape_telegram_html(&err)
                            ),
                            vec![],
                        )
                        .await;
                    let _ = record_connector_event(
                        &self.db,
                        self.event_sink.as_ref(),
                        &record.id,
                        "voice_failed",
                        "error",
                        &format!("Voice audio decode failed: {}", err),
                        json!({ "fileId": att.file_id, "error": err }),
                    )
                    .await;
                    return Ok(None);
                }
            };

            match transcriber
                .transcribe_pcm16(&pcm16, TARGET_SAMPLE_RATE_HZ)
                .await
            {
                Ok(text) => {
                    let cleaned = text.trim().to_string();
                    if !cleaned.is_empty() {
                        // Echo transcript in Telegram before dispatching!
                        let _ = self
                            .send_reply(
                                connector,
                                &msg,
                                format!("🎙️ \"{}\"", escape_telegram_html(&cleaned)),
                                vec![],
                            )
                            .await;
                        let _ = record_connector_event(
                            &self.db,
                            self.event_sink.as_ref(),
                            &record.id,
                            "voice_transcribed",
                            "info",
                            &format!("Transcribed voice message ({} chars)", cleaned.chars().count()),
                            json!({
                                "fileId": att.file_id,
                                "chatId": msg.external_chat_id,
                                "chars": cleaned.chars().count(),
                            }),
                        )
                        .await;
                        transcripts.push(cleaned);
                    }
                }
                Err(VoiceTranscribeError::NotInstalled) => {
                    let _ = self
                        .send_reply(
                            connector,
                            &msg,
                            "Voice transcription requires the local Parakeet model. Open <b>Helix Settings &rarr; Voice</b> to download it, then resend your voice note.".to_string(),
                            vec![],
                        )
                        .await;
                    let _ = record_connector_event(
                        &self.db,
                        self.event_sink.as_ref(),
                        &record.id,
                        "voice_unavailable",
                        "warn",
                        "Voice message received while Parakeet STT model is not installed",
                        json!({ "reason": "not_installed", "chatId": msg.external_chat_id }),
                    )
                    .await;
                    return Ok(None);
                }
                Err(VoiceTranscribeError::UnsupportedPlatform(reason)) => {
                    let _ = self
                        .send_reply(
                            connector,
                            &msg,
                            format!(
                                "Local voice transcription is not supported on this platform ({}). Check <b>Helix Settings &rarr; Voice</b> for details.",
                                escape_telegram_html(&reason)
                            ),
                            vec![],
                        )
                        .await;
                    let _ = record_connector_event(
                        &self.db,
                        self.event_sink.as_ref(),
                        &record.id,
                        "voice_unavailable",
                        "warn",
                        &format!("Voice transcription unsupported on platform: {}", reason),
                        json!({ "reason": "unsupported_platform", "error": reason }),
                    )
                    .await;
                    return Ok(None);
                }
                Err(VoiceTranscribeError::Failed(err)) => {
                    let _ = self
                        .send_reply(
                            connector,
                            &msg,
                            format!(
                                "<b>Voice transcription failed:</b> {}",
                                escape_telegram_html(&err)
                            ),
                            vec![],
                        )
                        .await;
                    let _ = record_connector_event(
                        &self.db,
                        self.event_sink.as_ref(),
                        &record.id,
                        "voice_failed",
                        "error",
                        &format!("Voice transcription failed: {}", err),
                        json!({ "fileId": att.file_id, "error": err }),
                    )
                    .await;
                    return Ok(None);
                }
            }
        }

        if transcripts.is_empty() && msg.text.trim().is_empty() {
            let _ = self
                .send_reply(
                    connector,
                    &msg,
                    "<i>No speech detected in voice message.</i>".to_string(),
                    vec![],
                )
                .await;
            return Ok(None);
        }

        let mut updated = msg;
        let combined_transcript = transcripts.join("\n");
        if !combined_transcript.is_empty() {
            if updated.text.trim().is_empty() {
                updated.text = combined_transcript;
            } else {
                updated.text = format!("{}\n\n{}", updated.text.trim(), combined_transcript);
            }
        }
        updated
            .attachments
            .retain(|a| a.kind != "voice" && a.kind != "audio");
        Ok(Some(updated))
    }

    /// Download non-voice attachments (`photo`, `document`, etc.) via `getFile` and persist
    /// them through [`attachments::save_attachment`] so they attach to the routed prompt.
    async fn ingest_media_attachments(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        record: &MessagingConnectorRecord,
        acp_manager: &Arc<AcpSessionManager>,
        session_id: &str,
        inbound_atts: &[InboundAttachment],
    ) -> Result<Vec<PromptAttachment>, String> {
        let mut out = Vec::new();
        for att in inbound_atts {
            if att.kind == "voice" || att.kind == "audio" {
                continue;
            }
            let (file_path, bytes) = connector.download_file(&att.file_id).await?;
            let inferred_name = att.file_name.clone().or_else(|| {
                std::path::Path::new(&file_path)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .map(String::from)
            });
            let mime_type = infer_attachment_mime_type(
                att.mime_type.as_deref(),
                inferred_name.as_deref().or(Some(file_path.as_str())),
                &att.kind,
            );
            let kind_override = if att.kind == "photo" {
                Some("image")
            } else {
                None
            };

            let saved = attachments::save_attachment(
                &self.db,
                &acp_manager.attachment_store,
                Some(session_id),
                None,
                &bytes,
                &mime_type,
                inferred_name.as_deref(),
                kind_override,
            )
            .await?;

            let _ = record_connector_event(
                &self.db,
                self.event_sink.as_ref(),
                &record.id,
                "attachment_ingested",
                "info",
                &format!(
                    "Saved {} attachment '{}' ({} bytes)",
                    saved.kind,
                    saved.name.as_deref().unwrap_or(&att.file_id),
                    saved.size
                ),
                json!({
                    "sessionId": session_id,
                    "attachmentId": saved.id,
                    "kind": saved.kind,
                    "mimeType": saved.mime_type,
                    "size": saved.size,
                }),
            )
            .await;

            out.push(PromptAttachment {
                id: Some(saved.id),
                kind: saved.kind,
                data: String::new(),
                mime_type: saved.mime_type,
                name: saved.name,
                size: Some(saved.size as u64),
                has_thumbnail: Some(saved.thumb_rel_path.is_some()),
            });
        }
        Ok(out)
    }

    async fn execute_interactive_turn(
        &self,
        connector: &Arc<dyn MessagingConnector>,
        record: &MessagingConnectorRecord,
        msg: &InboundMessage,
        session: &Session,
    ) -> Result<(), String> {
        // Record inbound message link
        let _ = create_message_link(
            &self.db,
            CreateMessageLinkInput {
                connector_id: record.id.clone(),
                session_id: Some(session.id.clone()),
                message_id: None,
                external_chat_id: msg.external_chat_id.clone(),
                external_message_id: msg.external_message_id.clone(),
                direction: MESSAGE_DIRECTION_INBOUND.to_string(),
            },
        )
        .await;

        // 1. Immediate acknowledgement
        let ack_text = format!(
            "<i>Working on it in {}...</i>",
            escape_telegram_html(&session.title)
        );
        let ack_msg_id = self
            .send_reply(connector, msg, ack_text, vec![])
            .await
            .ok();

        if let Some(ref ext_id) = ack_msg_id {
            let _ = create_message_link(
                &self.db,
                CreateMessageLinkInput {
                    connector_id: record.id.clone(),
                    session_id: Some(session.id.clone()),
                    message_id: None,
                    external_chat_id: msg.external_chat_id.clone(),
                    external_message_id: ext_id.clone(),
                    direction: MESSAGE_DIRECTION_OUTBOUND.to_string(),
                },
            )
            .await;
        }

        // 2. Background typing indicator loop
        let (stop_typing_tx, mut stop_typing_rx) = watch::channel(false);
        let typing_connector = Arc::clone(connector);
        let typing_chat_id = msg.external_chat_id.clone();
        let typing_thread_id = msg.external_thread_id.clone();
        let typing_interval = Duration::from_millis(self.typing_interval_ms);
        let typing_handle = tokio::spawn(async move {
            loop {
                let _ = typing_connector
                    .send_typing(&typing_chat_id, typing_thread_id.as_deref())
                    .await;
                tokio::select! {
                    _ = tokio::time::sleep(typing_interval) => {
                        if *stop_typing_rx.borrow() {
                            break;
                        }
                    }
                    _ = stop_typing_rx.changed() => {
                        if *stop_typing_rx.borrow() {
                            break;
                        }
                    }
                }
            }
        });

        // 3. Throttled milestone updater task
        let (milestone_tx, mut milestone_rx) = mpsc::unbounded_channel::<String>();
        let (stop_milestone_tx, mut stop_milestone_rx) = watch::channel(false);
        let milestone_connector = Arc::clone(connector);
        let milestone_chat_id = msg.external_chat_id.clone();
        let milestone_ack_id = ack_msg_id.clone();
        let milestone_session_title = session.title.clone();
        let throttle = Duration::from_millis(self.milestone_throttle_ms);
        let milestone_handle = tokio::spawn(async move {
            let mut last_edit: Option<Instant> = None;
            loop {
                let status_line = tokio::select! {
                    biased;
                    _ = stop_milestone_rx.changed() => {
                        if *stop_milestone_rx.borrow() {
                            break;
                        }
                        continue;
                    }
                    maybe_line = milestone_rx.recv() => {
                        match maybe_line {
                            Some(line) => line,
                            None => break,
                        }
                    }
                };
                let should_emit = last_edit
                    .map(|t| t.elapsed() >= throttle)
                    .unwrap_or(true);
                if should_emit {
                    if let Some(mid) = &milestone_ack_id {
                        let html = format!(
                            "<i>{}</i>\n{}",
                            escape_telegram_html(&milestone_session_title),
                            escape_telegram_html(&status_line)
                        );
                        let _ = milestone_connector
                            .edit_message(&milestone_chat_id, mid, &html, None)
                            .await;
                        last_edit = Some(Instant::now());
                    }
                }
            }
        });

        // 4. Ingest photo/document attachments via AttachmentStore & execute the prompt
        let acp_manager = self.acp_manager()?;
        let prompt_attachments = if msg
            .attachments
            .iter()
            .any(|a| a.kind != "voice" && a.kind != "audio")
        {
            match self
                .ingest_media_attachments(
                    connector,
                    record,
                    &acp_manager,
                    &session.id,
                    &msg.attachments,
                )
                .await
            {
                Ok(atts) if !atts.is_empty() => Some(atts),
                Ok(_) => None,
                Err(err) => {
                    let _ = stop_typing_tx.send(true);
                    let _ = stop_milestone_tx.send(true);
                    let _ = typing_handle.await;
                    drop(milestone_tx);
                    let _ = milestone_handle.await;
                    let err_html = format!(
                        "<b>Attachment download failed:</b> {}",
                        escape_telegram_html(&err)
                    );
                    if let Some(ref mid) = ack_msg_id {
                        let _ = connector
                            .edit_message(&msg.external_chat_id, mid, &err_html, None)
                            .await;
                    } else {
                        let _ = self.send_reply(connector, msg, err_html, vec![]).await;
                    }
                    return Ok(());
                }
            }
        } else {
            None
        };

        let effective_prompt = if msg.text.trim().is_empty() {
            if let Some(ref atts) = prompt_attachments {
                if atts.iter().all(|a| a.kind == "image") {
                    "Please inspect the attached image(s).".to_string()
                } else {
                    "Please inspect the attached file(s).".to_string()
                }
            } else {
                String::new()
            }
        } else {
            msg.text.clone()
        };

        acp_manager
            .connector_manager
            .mark_connector_turn_active(&session.id)
            .await;

        let exec_result = self
            .executor
            .execute_prompt(
                &self.db,
                &acp_manager,
                self.event_sink.clone(),
                &session.id,
                &effective_prompt,
                prompt_attachments,
                milestone_tx,
            )
            .await;

        // 5. Stop typing & milestone tasks cleanly
        let _ = stop_typing_tx.send(true);
        let _ = stop_milestone_tx.send(true);
        let _ = typing_handle.await;
        let _ = milestone_handle.await;

        // 6. Deliver completion or error summary
        match exec_result {
            Ok(outcome) => {
                let raw = outcome.response_text.trim();
                let html = if raw.is_empty() {
                    "<i>Completed with no text output.</i>".to_string()
                } else {
                    markdown_to_telegram_html(raw)
                };

                let final_ext_id = if html.chars().count() <= TELEGRAM_MAX_MESSAGE_LEN {
                    if let Some(ref mid) = ack_msg_id {
                        if connector
                            .edit_message(&msg.external_chat_id, mid, &html, None)
                            .await
                            .is_ok()
                        {
                            Some(mid.clone())
                        } else {
                            self.send_reply(connector, msg, html, vec![]).await.ok()
                        }
                    } else {
                        self.send_reply(connector, msg, html, vec![]).await.ok()
                    }
                } else {
                    if let Some(ref mid) = ack_msg_id {
                        let _ = connector
                            .edit_message(
                                &msg.external_chat_id,
                                mid,
                                &format!(
                                    "<i>Completed in {} — see response below.</i>",
                                    escape_telegram_html(&session.title)
                                ),
                                None,
                            )
                            .await;
                    }
                    self.send_reply(connector, msg, html, vec![]).await.ok()
                };

                if let Some(ext_id) = final_ext_id {
                    let _ = create_message_link(
                        &self.db,
                        CreateMessageLinkInput {
                            connector_id: record.id.clone(),
                            session_id: Some(session.id.clone()),
                            message_id: outcome.message_id,
                            external_chat_id: msg.external_chat_id.clone(),
                            external_message_id: ext_id,
                            direction: MESSAGE_DIRECTION_OUTBOUND.to_string(),
                        },
                    )
                    .await;
                }

                acp_manager
                    .connector_manager
                    .unmark_connector_turn_active(&session.id)
                    .await;

                let _ = record_connector_event(
                    &self.db,
                    self.event_sink.as_ref(),
                    &record.id,
                    "turn_completed",
                    "info",
                    &format!("Completed turn in session '{}'", session.title),
                    json!({
                        "sessionId": session.id,
                        "chatId": msg.external_chat_id,
                    }),
                )
                .await;
            }
            Err(err) => {
                acp_manager
                    .connector_manager
                    .unmark_connector_turn_active(&session.id)
                    .await;
                let err_html = format!("<b>Error:</b> {}", escape_telegram_html(&err));
                if let Some(ref mid) = ack_msg_id {
                    if connector
                        .edit_message(&msg.external_chat_id, mid, &err_html, None)
                        .await
                        .is_err()
                    {
                        let _ = self.send_reply(connector, msg, err_html, vec![]).await;
                    }
                } else {
                    let _ = self.send_reply(connector, msg, err_html, vec![]).await;
                }

                let _ = record_connector_event(
                    &self.db,
                    self.event_sink.as_ref(),
                    &record.id,
                    "turn_failed",
                    "error",
                    &format!("Turn failed in session '{}': {}", session.title, err),
                    json!({
                        "sessionId": session.id,
                        "chatId": msg.external_chat_id,
                        "error": err,
                    }),
                )
                .await;
            }
        }

        Ok(())
    }
}

#[async_trait]
impl InboundHandler for ConnectorRouter {
    async fn handle_message(
        &self,
        connector: Arc<dyn MessagingConnector>,
        msg: InboundMessage,
    ) -> Result<(), String> {
        let record = get_connector(&self.db, &msg.connector_id).await?;
        let parsed_cmd = parse_slash_command(&msg.text);

        // 1. `/pair <code>` is always allowed (even for unpaired senders).
        if let Some(("pair", args)) = parsed_cmd {
            return self.handle_pair_command(&connector, &msg, args).await;
        }

        // 2. Pairing / allowlist gate for all other messages and commands.
        if !is_sender_allowed(&self.db, &record.id, &msg.sender_id).await? {
            let preview: String = msg.text.chars().take(120).collect();
            let _ = record_connector_event(
                &self.db,
                self.event_sink.as_ref(),
                &record.id,
                "unauthorized_sender",
                "warn",
                &format!("Rejected message from unpaired sender '{}'", msg.sender_id),
                json!({
                    "senderId": msg.sender_id,
                    "senderUsername": msg.sender_username,
                    "chatId": msg.external_chat_id,
                    "threadId": msg.external_thread_id,
                    "preview": preview,
                }),
            )
            .await;

            let _ = self
                .send_reply(
                    &connector,
                    &msg,
                    "Access denied. Your account is not paired with Helix.\nGenerate a pairing code in Helix Settings &rarr; Connectors and send <code>/pair &lt;code&gt;</code>.".to_string(),
                    vec![],
                )
                .await;
            return Ok(());
        }

        let _ = touch_allowed_sender(&self.db, &record.id, &msg.sender_id).await;

        // 3. Slash command dispatch
        if let Some((cmd, args)) = parsed_cmd {
            return match cmd {
                "help" | "start" => self.handle_help_command(&connector, &record, &msg).await,
                "projects" => self.handle_projects_command(&connector, &record, &msg).await,
                "sessions" => self.handle_sessions_command(&connector, &msg, args).await,
                "switch" => self.handle_switch_command(&connector, &msg, args).await,
                "new" => self.handle_new_command(&connector, &record, &msg, args).await,
                "clear" | "reset" => self.handle_clear_command(&connector, &record, &msg).await,
                "task" => self.handle_task_command(&connector, &record, &msg, args).await,
                "status" => self.handle_status_command(&connector, &record, &msg).await,
                "cancel" => self.handle_cancel_command(&connector, &msg, args).await,
                other => {
                    let _ = self
                        .send_reply(
                            &connector,
                            &msg,
                            format!(
                                "Unknown command <code>/{}</code>. Send <code>/help</code> to see available commands.",
                                escape_telegram_html(other)
                            ),
                            vec![],
                        )
                        .await;
                    Ok(())
                }
            };
        }

        // 4. Local voice/audio STT preprocessing (decodes OGG/Opus -> 16kHz PCM16 -> Parakeet STT)
        let Some(effective_msg) = self
            .preprocess_voice_attachments(&connector, &record, msg)
            .await?
        else {
            return Ok(());
        };

        // 5. Normal chat message routing (reply-to, Forum Topic binding, or Execution Mode)
        self.route_chat_message(&connector, &record, &effective_msg)
            .await
    }

    async fn handle_callback(
        &self,
        connector: Arc<dyn MessagingConnector>,
        callback: InboundCallbackAction,
    ) -> Result<(), String> {
        if !is_sender_allowed(&self.db, &callback.connector_id, &callback.sender_id).await? {
            let _ = record_connector_event(
                &self.db,
                self.event_sink.as_ref(),
                &callback.connector_id,
                "unauthorized_callback",
                "warn",
                &format!(
                    "Rejected callback from unpaired sender '{}'",
                    callback.sender_id
                ),
                json!({
                    "senderId": callback.sender_id,
                    "chatId": callback.external_chat_id,
                    "data": callback.data,
                }),
            )
            .await;
            let _ = connector
                .answer_callback(
                    &callback.callback_id,
                    Some("Unauthorized. Pair first with /pair <code>."),
                )
                .await;
            return Ok(());
        }

        let _ = touch_allowed_sender(&self.db, &callback.connector_id, &callback.sender_id).await;

        let data = callback.data.trim();
        if let Some(rest) = data.strip_prefix("perm:") {
            let mut parts = rest.splitn(2, ':');
            let request_id = parts.next().unwrap_or("").trim();
            let action = parts.next().unwrap_or("").trim();
            if request_id.is_empty() || action.is_empty() {
                let _ = connector
                    .answer_callback(&callback.callback_id, Some("Invalid permission action"))
                    .await;
                return Ok(());
            }

            let (decision, toast, badge) = match action {
                "once" => ("allow_once", "Allowed once", "✅ <b>Allowed Once</b> (via Telegram)"),
                "always" => (
                    "allow_session",
                    "Allowed for session",
                    "✅ <b>Allowed Always (Session)</b> (via Telegram)",
                ),
                "deny" => ("deny", "Denied", "❌ <b>Denied</b> (via Telegram)"),
                _ => {
                    let _ = connector
                        .answer_callback(&callback.callback_id, Some("Unknown permission action"))
                        .await;
                    return Ok(());
                }
            };

            let acp_manager = self.acp_manager()?;
            // Remove tracked Telegram message first so `respond_permission`'s async sync hook
            // doesn't overwrite our "(via Telegram)" edit with "(resolved in Helix)".
            let tracked = acp_manager
                .connector_manager
                .take_pending_permission_message(request_id)
                .await;

            match activity::resolve_permission_action(
                &self.db,
                &acp_manager,
                self.event_sink.as_ref(),
                request_id,
                decision,
            )
            .await
            {
                Ok(()) => {
                    let _ = connector
                        .answer_callback(&callback.callback_id, Some(toast))
                        .await;
                    let updated_html = match tracked {
                        Some(ref info) => format!("{}\n\n{}", info.original_html, badge),
                        None => badge.to_string(),
                    };
                    if let Some(ref mid) = callback.external_message_id {
                        let _ = connector
                            .edit_message(
                                &callback.external_chat_id,
                                mid,
                                &updated_html,
                                Some(vec![]),
                            )
                            .await;
                    }
                    let _ = record_connector_event(
                        &self.db,
                        self.event_sink.as_ref(),
                        &callback.connector_id,
                        "permission_resolved",
                        "info",
                        &format!("Permission {} resolved via Telegram ({})", short_id(request_id), decision),
                        json!({
                            "requestId": request_id,
                            "decision": decision,
                            "senderId": callback.sender_id,
                            "chatId": callback.external_chat_id,
                        }),
                    )
                    .await;
                }
                Err(_) => {
                    let _ = connector
                        .answer_callback(&callback.callback_id, Some("Already resolved"))
                        .await;
                    if let Some(ref mid) = callback.external_message_id {
                        let fallback_html = match tracked {
                            Some(ref info) => format!(
                                "{}\n\n<i>Already resolved in Helix.</i>",
                                info.original_html
                            ),
                            None => "<i>Permission request was already resolved.</i>".to_string(),
                        };
                        let _ = connector
                            .edit_message(
                                &callback.external_chat_id,
                                mid,
                                &fallback_html,
                                Some(vec![]),
                            )
                            .await;
                    }
                }
            }
            return Ok(());
        }

        if let Some(target_id) = data.strip_prefix("cancel:") {
            let result = self.cancel_target_by_selector(target_id.trim()).await?;
            let _ = connector
                .answer_callback(&callback.callback_id, Some("Cancelled"))
                .await;
            if let Some(ref mid) = callback.external_message_id {
                let _ = connector
                    .edit_message(&callback.external_chat_id, mid, &result, Some(vec![]))
                    .await;
            }
            return Ok(());
        }

        if let Some(session_id) = data.strip_prefix("switch:") {
            let trimmed = session_id.trim();
            match find_session_by_id_or_prefix(&self.db, trimmed).await? {
                Ok(session) => {
                    let binding_kind = if is_dispatcher_session(&self.db, &session.id).await {
                        BINDING_KIND_DISPATCHER
                    } else {
                        BINDING_KIND_SESSION
                    };
                    upsert_thread_binding(
                        &self.db,
                        UpsertThreadBindingInput {
                            connector_id: callback.connector_id.clone(),
                            external_chat_id: callback.external_chat_id.clone(),
                            external_thread_id: None,
                            session_id: session.id.clone(),
                            binding_kind: Some(binding_kind.to_string()),
                        },
                    )
                    .await?;
                    let _ = connector
                        .answer_callback(&callback.callback_id, Some("Switched session"))
                        .await;
                    if let Some(ref mid) = callback.external_message_id {
                        let _ = connector
                            .edit_message(
                                &callback.external_chat_id,
                                mid,
                                &format!(
                                    "Switched to session <b>{}</b> (<code>{}</code>).",
                                    escape_telegram_html(&session.title),
                                    short_id(&session.id)
                                ),
                                Some(vec![]),
                            )
                            .await;
                    }
                }
                Err(err) => {
                    let _ = connector
                        .answer_callback(&callback.callback_id, Some(&err))
                        .await;
                }
            }
            return Ok(());
        }

        let _ = record_connector_event(
            &self.db,
            self.event_sink.as_ref(),
            &callback.connector_id,
            "callback_received",
            "info",
            &format!("Handled callback '{}'", data),
            json!({
                "senderId": callback.sender_id,
                "chatId": callback.external_chat_id,
                "data": data,
            }),
        )
        .await;
        let _ = connector
            .answer_callback(&callback.callback_id, Some("Acknowledged"))
            .await;
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Parsing & Resolution Helpers
// ---------------------------------------------------------------------------

/// Parse a slash command like `"/task@helix_bot myproj fix bug"` into
/// `Some(("task", "myproj fix bug"))`.
pub fn parse_slash_command(text: &str) -> Option<(&str, &str)> {
    let trimmed = text.trim();
    if !trimmed.starts_with('/') {
        return None;
    }
    let without_slash = &trimmed[1..];
    let (raw_cmd, rest) = match without_slash.find(char::is_whitespace) {
        Some(idx) => (&without_slash[..idx], without_slash[idx..].trim()),
        None => (without_slash, ""),
    };
    let cmd = raw_cmd.split('@').next().unwrap_or(raw_cmd).trim();
    if cmd.is_empty() || !cmd.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return None;
    }
    // Return lowercase via known command matching or raw slice (we only match ASCII lowercase commands).
    Some((normalize_known_cmd(cmd), rest))
}

fn normalize_known_cmd(cmd: &str) -> &str {
    if cmd.eq_ignore_ascii_case("pair") {
        "pair"
    } else if cmd.eq_ignore_ascii_case("task") {
        "task"
    } else if cmd.eq_ignore_ascii_case("projects") {
        "projects"
    } else if cmd.eq_ignore_ascii_case("sessions") {
        "sessions"
    } else if cmd.eq_ignore_ascii_case("switch") {
        "switch"
    } else if cmd.eq_ignore_ascii_case("new") {
        "new"
    } else if cmd.eq_ignore_ascii_case("clear") {
        "clear"
    } else if cmd.eq_ignore_ascii_case("reset") {
        "reset"
    } else if cmd.eq_ignore_ascii_case("status") {
        "status"
    } else if cmd.eq_ignore_ascii_case("cancel") {
        "cancel"
    } else if cmd.eq_ignore_ascii_case("help") {
        "help"
    } else if cmd.eq_ignore_ascii_case("start") {
        "start"
    } else {
        cmd
    }
}

pub fn resolve_execution_mode(
    record: &MessagingConnectorRecord,
    thread_id: Option<&str>,
) -> ConnectorExecutionMode {
    let cfg = RouterConnectorConfig::from_json(&record.config_json);
    let topic_project = thread_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|tid| cfg.topic_project_bindings.get(tid).cloned());
    let effective_project = topic_project.or_else(|| record.default_project_id.clone());

    match cfg.execution_mode_override.as_deref() {
        Some("dispatcher") => ConnectorExecutionMode::Dispatcher,
        Some("direct_task") | Some("task_queue") | Some("task") => match effective_project {
            Some(project_id) => ConnectorExecutionMode::DirectTaskQueue {
                project_id,
                use_worktree: cfg.use_worktree,
            },
            None => ConnectorExecutionMode::Dispatcher,
        },
        Some("direct_session") | Some("direct") | Some("session") => match effective_project {
            Some(project_id) => ConnectorExecutionMode::DirectSession { project_id },
            None => ConnectorExecutionMode::Dispatcher,
        },
        _ => match effective_project {
            Some(project_id) if cfg.direct_task_queue => ConnectorExecutionMode::DirectTaskQueue {
                project_id,
                use_worktree: cfg.use_worktree,
            },
            Some(project_id) => ConnectorExecutionMode::DirectSession { project_id },
            None => ConnectorExecutionMode::Dispatcher,
        },
    }
}

fn resolve_default_project(
    projects: &[Project],
    record: &MessagingConnectorRecord,
    thread_id: Option<&str>,
) -> Option<Project> {
    let cfg = RouterConnectorConfig::from_json(&record.config_json);
    if let Some(tid) = thread_id.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(pid) = cfg.topic_project_bindings.get(tid) {
            if let Some(found) = projects.iter().find(|p| p.id == *pid) {
                return Some(found.clone());
            }
        }
    }
    if let Some(ref default_pid) = record.default_project_id {
        if let Some(found) = projects.iter().find(|p| p.id == *default_pid) {
            return Some(found.clone());
        }
    }
    if projects.len() == 1 {
        return Some(projects[0].clone());
    }
    None
}

fn find_project_by_selector<'a>(projects: &'a [Project], selector: &str) -> Option<&'a Project> {
    let clean = selector.trim();
    if clean.is_empty() {
        return None;
    }
    if let Some(p) = projects.iter().find(|p| p.id == clean) {
        return Some(p);
    }
    let lower = clean.to_ascii_lowercase();
    if let Some(p) = projects
        .iter()
        .find(|p| p.name.to_ascii_lowercase() == lower)
    {
        return Some(p);
    }
    if let Some(p) = projects
        .iter()
        .find(|p| p.id.to_ascii_lowercase().starts_with(&lower))
    {
        return Some(p);
    }
    projects
        .iter()
        .find(|p| p.name.to_ascii_lowercase().starts_with(&lower))
}

async fn find_session_by_id_or_prefix(
    db: &Db,
    selector: &str,
) -> Result<Result<Session, String>, String> {
    let clean = selector.trim();
    if let Ok(exact) = service::get_session(db, clean.to_string()).await {
        return Ok(Ok(exact));
    }
    let pattern = format!("{}%", clean);
    let matches = query_as::<_, Session>(
        "SELECT * FROM sessions WHERE id LIKE ? ORDER BY updated_at DESC LIMIT 5",
    )
    .bind(&pattern)
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())?;

    match matches.len() {
        0 => Ok(Err(format!("Session '{}' not found.", clean))),
        1 => Ok(Ok(matches.into_iter().next().unwrap())),
        _ => Ok(Err(format!(
            "Session prefix '{}' is ambiguous ({} matches). Please provide more characters.",
            clean,
            matches.len()
        ))),
    }
}

async fn find_task_by_id_or_prefix(db: &Db, selector: &str) -> Result<Option<QueuedTask>, String> {
    let clean = selector.trim();
    if let Ok(exact) = task_queue::get_queued_task(db, clean).await {
        return Ok(Some(exact));
    }
    let pattern = format!("{}%", clean);
    let matches = query_as::<_, QueuedTask>(
        "SELECT * FROM queued_tasks WHERE id LIKE ? ORDER BY created_at DESC LIMIT 2",
    )
    .bind(&pattern)
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())?;
    if matches.len() == 1 {
        Ok(matches.into_iter().next())
    } else {
        Ok(None)
    }
}

fn split_first_token(s: &str) -> (&str, &str) {
    match s.find(char::is_whitespace) {
        Some(idx) => (&s[..idx], s[idx..].trim()),
        None => (s, ""),
    }
}

fn short_id(id: &str) -> &str {
    let end = id
        .char_indices()
        .nth(8)
        .map(|(i, _)| i)
        .unwrap_or(id.len());
    &id[..end]
}

fn infer_attachment_mime_type(
    explicit_mime: Option<&str>,
    file_name: Option<&str>,
    kind: &str,
) -> String {
    if let Some(m) = explicit_mime.map(str::trim).filter(|s| !s.is_empty()) {
        return m.to_string();
    }
    if let Some(name) = file_name {
        if let Some(ext) = std::path::Path::new(name)
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
        {
            let guessed = match ext.as_str() {
                "jpg" | "jpeg" => Some("image/jpeg"),
                "png" => Some("image/png"),
                "gif" => Some("image/gif"),
                "webp" => Some("image/webp"),
                "bmp" => Some("image/bmp"),
                "svg" => Some("image/svg+xml"),
                "pdf" => Some("application/pdf"),
                "txt" | "log" => Some("text/plain"),
                "md" => Some("text/markdown"),
                "json" => Some("application/json"),
                "csv" => Some("text/csv"),
                "rs" | "ts" | "tsx" | "js" | "py" | "toml" | "yaml" | "yml" => Some("text/plain"),
                _ => None,
            };
            if let Some(g) = guessed {
                return g.to_string();
            }
        }
    }
    if kind == "photo" {
        "image/jpeg".to_string()
    } else {
        "application/octet-stream".to_string()
    }
}

fn summarize_title(prompt: &str, max_chars: usize) -> String {
    let first_line = prompt.lines().next().unwrap_or(prompt).trim();
    if first_line.chars().count() <= max_chars {
        first_line.to_string()
    } else {
        let prefix: String = first_line.chars().take(max_chars.saturating_sub(3)).collect();
        format!("{}...", prefix)
    }
}
