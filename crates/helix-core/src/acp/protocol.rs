use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const PROTOCOL_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InitializeParams {
    pub protocol_version: u32,
    pub client_info: ClientInfo,
    pub client_capabilities: ClientCapabilities,
}

impl InitializeParams {
    pub fn default_for(client_name: impl Into<String>) -> Self {
        Self {
            protocol_version: PROTOCOL_VERSION,
            client_info: ClientInfo {
                name: client_name.into(),
                version: env!("CARGO_PKG_VERSION").to_string(),
            },
            client_capabilities: ClientCapabilities {
                terminal: Some(true),
                ..Default::default()
            },
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientInfo {
    pub name: String,
    pub version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ClientCapabilities {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub terminal: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub experimental: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_capabilities: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InitializeResult {
    pub protocol_version: Value,
    #[serde(default)]
    pub agent_info: Option<AgentInfo>,
    #[serde(default)]
    pub agent_capabilities: Option<Value>,
}

impl InitializeResult {
    fn cap_enabled(val: Option<&Value>) -> bool {
        match val {
            Some(Value::Bool(b)) => *b,
            Some(Value::Object(_)) => true,
            _ => false,
        }
    }

    pub fn supports_session_resume(&self) -> bool {
        Self::cap_enabled(
            self.agent_capabilities
                .as_ref()
                .and_then(|c| c.get("sessionCapabilities"))
                .and_then(|sc| sc.get("resume")),
        )
    }

    pub fn supports_session_load(&self) -> bool {
        let caps = self.agent_capabilities.as_ref();
        Self::cap_enabled(caps.and_then(|c| c.get("loadSession")))
            || Self::cap_enabled(
                caps.and_then(|c| c.get("sessionCapabilities"))
                    .and_then(|sc| sc.get("load")),
            )
    }

    pub fn supports_session_list(&self) -> bool {
        Self::cap_enabled(
            self.agent_capabilities
                .as_ref()
                .and_then(|c| c.get("sessionCapabilities"))
                .and_then(|sc| sc.get("list")),
        )
    }

    pub fn supports_image_prompts(&self) -> bool {
        Self::cap_enabled(
            self.agent_capabilities
                .as_ref()
                .and_then(|c| c.get("promptCapabilities"))
                .and_then(|pc| pc.get("image")),
        )
    }

    pub fn supports_audio_prompts(&self) -> bool {
        Self::cap_enabled(
            self.agent_capabilities
                .as_ref()
                .and_then(|c| c.get("promptCapabilities"))
                .and_then(|pc| pc.get("audio")),
        )
    }

    pub fn supports_embedded_context(&self) -> bool {
        Self::cap_enabled(
            self.agent_capabilities
                .as_ref()
                .and_then(|c| c.get("promptCapabilities"))
                .and_then(|pc| pc.get("embeddedContext")),
        )
    }

    pub fn supports_mcp_http(&self) -> bool {
        Self::cap_enabled(
            self.agent_capabilities
                .as_ref()
                .and_then(|c| c.get("mcpCapabilities"))
                .and_then(|mc| mc.get("http")),
        )
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentInfo {
    pub name: String,
    pub version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionNewParams {
    pub cwd: String,
    pub mcp_servers: Vec<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionResumeParams {
    pub session_id: String,
    pub cwd: String,
    pub mcp_servers: Vec<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionLoadParams {
    pub session_id: String,
    pub cwd: String,
    pub mcp_servers: Vec<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionListParams {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AcpListedSession {
    pub session_id: String,
    #[serde(default)]
    pub cwd: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SessionListResult {
    #[serde(default)]
    pub sessions: Vec<AcpListedSession>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_cursor: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConfigOptionChoice {
    pub value: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
}

fn default_select_type() -> String {
    "select".to_string()
}

#[derive(Deserialize)]
#[serde(untagged)]
enum ConfigOptionEntry {
    Choice(ConfigOptionChoice),
    Group {
        #[allow(dead_code)]
        group: String,
        #[allow(dead_code)]
        name: Option<String>,
        options: Vec<ConfigOptionChoice>,
    },
}

fn deserialize_config_option_choices<'de, D>(
    deserializer: D,
) -> Result<Vec<ConfigOptionChoice>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let entries = Vec::<ConfigOptionEntry>::deserialize(deserializer)?;
    let mut out = Vec::new();
    for entry in entries {
        match entry {
            ConfigOptionEntry::Choice(choice) => out.push(choice),
            ConfigOptionEntry::Group {
                group,
                name,
                options,
            } => {
                let label = name.filter(|n| !n.trim().is_empty()).unwrap_or(group);
                for mut choice in options {
                    choice.group = Some(label.clone());
                    out.push(choice);
                }
            }
        }
    }
    Ok(out)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SessionConfigOption {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    #[serde(rename = "type", default = "default_select_type")]
    pub kind: String,
    pub current_value: String,
    #[serde(default, deserialize_with = "deserialize_config_option_choices")]
    pub options: Vec<ConfigOptionChoice>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionNewResult {
    pub session_id: String,
    #[serde(default)]
    pub config_options: Vec<SessionConfigOption>,
    #[serde(default)]
    pub models: Option<Value>,
    #[serde(default)]
    pub modes: Option<Value>,
}

impl SessionNewResult {
    /// Returns `configOptions` when provided by the agent, or synthesizes
    /// `model` and `mode` options from legacy `models`/`modes` fields.
    pub fn resolved_config_options(&self) -> Vec<SessionConfigOption> {
        if !self.config_options.is_empty() {
            return self.config_options.clone();
        }

        let mut synthesized = Vec::new();

        if let Some(models) = &self.models {
            if let Some(available) = models.get("availableModels").and_then(|v| v.as_array()) {
                let current = models
                    .get("currentModelId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                let choices: Vec<ConfigOptionChoice> = available
                    .iter()
                    .filter_map(|m| {
                        let id = m.get("modelId")?.as_str()?.to_string();
                        let name = m
                            .get("name")
                            .and_then(|n| n.as_str())
                            .unwrap_or(&id)
                            .to_string();
                        Some(ConfigOptionChoice {
                            value: id,
                            name,
                            description: None,
                            group: None,
                        })
                    })
                    .collect();
                if !choices.is_empty() {
                    synthesized.push(SessionConfigOption {
                        id: "model".to_string(),
                        name: "Model".to_string(),
                        category: Some("model".to_string()),
                        kind: "select".to_string(),
                        current_value: current,
                        options: choices,
                    });
                }
            }
        }

        if let Some(modes) = &self.modes {
            if let Some(available) = modes.get("availableModes").and_then(|v| v.as_array()) {
                let current = modes
                    .get("currentModeId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                let choices: Vec<ConfigOptionChoice> = available
                    .iter()
                    .filter_map(|m| {
                        let id = m.get("id")?.as_str()?.to_string();
                        let name = m
                            .get("name")
                            .and_then(|n| n.as_str())
                            .unwrap_or(&id)
                            .to_string();
                        let description = m
                            .get("description")
                            .and_then(|d| d.as_str())
                            .map(String::from);
                        Some(ConfigOptionChoice {
                            value: id,
                            name,
                            description,
                            group: None,
                        })
                    })
                    .collect();
                if !choices.is_empty() {
                    synthesized.push(SessionConfigOption {
                        id: "mode".to_string(),
                        name: "Mode".to_string(),
                        category: Some("mode".to_string()),
                        kind: "select".to_string(),
                        current_value: current,
                        options: choices,
                    });
                }
            }
        }

        synthesized
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetConfigOptionParams {
    pub session_id: String,
    pub config_id: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetConfigOptionResult {
    #[serde(default)]
    pub config_options: Vec<SessionConfigOption>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddedResourcePayload {
    pub uri: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mime_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blob: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PromptContentBlock {
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mime_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resource: Option<EmbeddedResourcePayload>,
}

impl PromptContentBlock {
    pub fn text(text: impl Into<String>) -> Self {
        Self {
            kind: "text".to_string(),
            text: Some(text.into()),
            data: None,
            mime_type: None,
            resource: None,
        }
    }

    pub fn image(data: impl Into<String>, mime_type: impl Into<String>) -> Self {
        Self {
            kind: "image".to_string(),
            text: None,
            data: Some(data.into()),
            mime_type: Some(mime_type.into()),
            resource: None,
        }
    }

    pub fn audio(data: impl Into<String>, mime_type: impl Into<String>) -> Self {
        Self {
            kind: "audio".to_string(),
            text: None,
            data: Some(data.into()),
            mime_type: Some(mime_type.into()),
            resource: None,
        }
    }

    pub fn embedded_text_resource(
        uri: impl Into<String>,
        mime_type: Option<String>,
        text: impl Into<String>,
    ) -> Self {
        Self {
            kind: "resource".to_string(),
            text: None,
            data: None,
            mime_type: None,
            resource: Some(EmbeddedResourcePayload {
                uri: uri.into(),
                mime_type,
                text: Some(text.into()),
                blob: None,
            }),
        }
    }

    pub fn embedded_blob_resource(
        uri: impl Into<String>,
        mime_type: Option<String>,
        blob: impl Into<String>,
    ) -> Self {
        Self {
            kind: "resource".to_string(),
            text: None,
            data: None,
            mime_type: None,
            resource: Some(EmbeddedResourcePayload {
                uri: uri.into(),
                mime_type,
                text: None,
                blob: Some(blob.into()),
            }),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionPromptParams {
    pub session_id: String,
    pub prompt: Vec<PromptContentBlock>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionPromptResult {
    #[serde(default)]
    pub content: Option<String>,
    #[serde(default)]
    pub stop_reason: Option<String>,
    #[serde(default)]
    pub usage: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionUpdateNotification {
    pub session_id: String,
    pub update: SessionUpdate,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PermissionOption {
    pub option_id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PermissionRequestParams {
    #[serde(default)]
    pub session_id: String,
    #[serde(default)]
    pub tool_call: Option<Value>,
    #[serde(default)]
    pub options: Vec<PermissionOption>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AvailableCommand {
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input_hint: Option<String>,
}

fn default_plan_status() -> String {
    "pending".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlanEntry {
    pub content: String,
    #[serde(default = "default_plan_status")]
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum SessionUpdate {
    TextDelta {
        delta: String,
    },
    UserTextDelta {
        delta: String,
    },
    ThoughtDelta {
        delta: String,
    },
    SessionInfo {
        title: Option<String>,
    },
    AvailableCommands {
        commands: Vec<AvailableCommand>,
    },
    ConfigOptions {
        config_options: Vec<SessionConfigOption>,
    },
    Plan {
        entries: Vec<PlanEntry>,
    },
    #[serde(rename_all = "camelCase")]
    ToolCall {
        tool_call_id: String,
        title: String,
        name: Option<String>,
        status: String,
        kind: Option<String>,
        command: Option<String>,
        output: Option<String>,
    },
    Usage {
        usage: Value,
    },
    Stop {
        stop_reason: String,
    },
    Error {
        message: String,
    },
}

fn extract_tool_command(update: &Value) -> Option<String> {
    let input = update.get("rawInput").or_else(|| update.get("args"))?;
    if let Some(s) = input.as_str() {
        let trimmed = s.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    for key in ["CommandLine", "command", "cmd", "script", "path"] {
        if let Some(s) = input.get(key).and_then(|v| v.as_str()) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    if let Some(obj) = input.as_object() {
        if !obj.is_empty() {
            if let Ok(pretty) = serde_json::to_string_pretty(input) {
                return Some(pretty);
            }
        }
    }
    None
}

fn extract_tool_output(update: &Value) -> Option<String> {
    if let Some(raw_out) = update.get("rawOutput") {
        if let Some(s) = raw_out.as_str() {
            if !s.trim().is_empty() {
                return Some(s.to_string());
            }
        } else if let Some(obj) = raw_out.as_object() {
            let stdout = obj
                .get("stdout")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let stderr = obj
                .get("stderr")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty());
            match (stdout, stderr) {
                (Some(out), Some(err)) => return Some(format!("{}\n[stderr] {}", out, err)),
                (Some(out), None) => return Some(out.to_string()),
                (None, Some(err)) => return Some(format!("[stderr] {}", err)),
                (None, None) => {}
            }
            for key in ["output", "text", "content"] {
                if let Some(s) = obj.get(key).and_then(|v| v.as_str()) {
                    if !s.trim().is_empty() {
                        return Some(s.to_string());
                    }
                }
            }
            if !obj.is_empty() {
                if let Ok(pretty) = serde_json::to_string_pretty(raw_out) {
                    return Some(pretty);
                }
            }
        }
    }

    if let Some(content) = update.get("content") {
        if let Some(s) = content.as_str() {
            if !s.trim().is_empty() {
                return Some(s.to_string());
            }
        } else if let Some(arr) = content.as_array() {
            let parts: Vec<String> = arr
                .iter()
                .filter_map(|item| {
                    item.get("content")
                        .and_then(|c| c.get("text"))
                        .and_then(|t| t.as_str())
                        .or_else(|| item.get("text").and_then(|t| t.as_str()))
                        .map(String::from)
                })
                .filter(|s| !s.trim().is_empty())
                .collect();
            if !parts.is_empty() {
                return Some(parts.join("\n"));
            }
        }
    }

    None
}

/// Parses a JSON-RPC `session/update` notification line into a `SessionUpdate`.
pub fn parse_session_update_notification(line: &str) -> Option<SessionUpdate> {
    let v: Value = serde_json::from_str(line).ok()?;
    if v.get("method").and_then(|m| m.as_str()) != Some("session/update") {
        return None;
    }

    let update = v.get("params")?.get("update")?;

    // Standard ACP format: {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "..."}}
    if let Some(kind) = update.get("sessionUpdate").and_then(|s| s.as_str()) {
        return match kind {
            "agent_message_chunk" => {
                let text = update
                    .get("content")
                    .and_then(|c| c.get("text"))
                    .and_then(|t| t.as_str())?;
                Some(SessionUpdate::TextDelta {
                    delta: text.to_string(),
                })
            }
            "user_message_chunk" => {
                let text = update
                    .get("content")
                    .and_then(|c| c.get("text"))
                    .and_then(|t| t.as_str())?;
                Some(SessionUpdate::UserTextDelta {
                    delta: text.to_string(),
                })
            }
            "agent_thought_chunk" => {
                let text = update
                    .get("content")
                    .and_then(|c| c.get("text"))
                    .and_then(|t| t.as_str())?;
                Some(SessionUpdate::ThoughtDelta {
                    delta: text.to_string(),
                })
            }
            "session_info_update" => {
                let title = update
                    .get("title")
                    .and_then(|t| t.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from)?;
                Some(SessionUpdate::SessionInfo { title: Some(title) })
            }
            "available_commands_update" => {
                let arr = update.get("availableCommands")?.as_array()?;
                let commands = arr
                    .iter()
                    .filter_map(|item| {
                        let name = item.get("name")?.as_str()?.trim().to_string();
                        if name.is_empty() {
                            return None;
                        }
                        let description = item
                            .get("description")
                            .and_then(|d| d.as_str())
                            .unwrap_or("")
                            .to_string();
                        let input_hint = item
                            .get("inputHint")
                            .and_then(|v| v.as_str())
                            .or_else(|| {
                                item.get("input")
                                    .and_then(|i| i.get("hint"))
                                    .and_then(|v| v.as_str())
                            })
                            .map(String::from);
                        Some(AvailableCommand {
                            name,
                            description,
                            input_hint,
                        })
                    })
                    .collect();
                Some(SessionUpdate::AvailableCommands { commands })
            }
            "config_option_update" => {
                let raw_opts = update.get("configOptions")?.clone();
                let config_options: Vec<SessionConfigOption> =
                    serde_json::from_value(raw_opts).ok()?;
                if config_options.is_empty() {
                    return None;
                }
                Some(SessionUpdate::ConfigOptions { config_options })
            }
            "usage_update" => Some(SessionUpdate::Usage {
                usage: update.clone(),
            }),
            "plan" => {
                let raw_entries = update.get("entries")?.as_array()?;
                let entries: Vec<PlanEntry> = raw_entries
                    .iter()
                    .filter_map(|item| {
                        let content = item
                            .get("content")
                            .or_else(|| item.get("title"))
                            .or_else(|| item.get("text"))
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                            .filter(|s| !s.is_empty())?
                            .to_string();
                        let status = item
                            .get("status")
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .unwrap_or("pending")
                            .to_string();
                        let priority = item
                            .get("priority")
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(String::from);
                        Some(PlanEntry {
                            content,
                            status,
                            priority,
                        })
                    })
                    .collect();
                Some(SessionUpdate::Plan { entries })
            }
            "tool_call" | "tool_call_update" => {
                let tool_call_id = update
                    .get("toolCallId")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let name = update
                    .get("name")
                    .and_then(|v| v.as_str())
                    .map(String::from);
                let title = update
                    .get("title")
                    .and_then(|v| v.as_str())
                    .map(String::from)
                    .or_else(|| name.clone())
                    .unwrap_or_else(|| "Tool call".to_string());
                let status = update
                    .get("status")
                    .and_then(|v| v.as_str())
                    .unwrap_or("pending")
                    .to_string();
                let kind = update
                    .get("kind")
                    .and_then(|v| v.as_str())
                    .map(String::from);
                let command = extract_tool_command(update);
                let output = extract_tool_output(update);
                Some(SessionUpdate::ToolCall {
                    tool_call_id,
                    title,
                    name,
                    status,
                    kind,
                    command,
                    output,
                })
            }
            _ => None,
        };
    }

    // Legacy fallback: {"type": "textDelta", "delta": "..."} or {"type": "error", "message": "..."}
    if let Some(kind) = update.get("type").and_then(|s| s.as_str()) {
        return match kind {
            "textDelta" => {
                let delta = update.get("delta").and_then(|d| d.as_str())?;
                Some(SessionUpdate::TextDelta {
                    delta: delta.to_string(),
                })
            }
            "error" => {
                let message = update
                    .get("message")
                    .and_then(|m| m.as_str())
                    .unwrap_or("Unknown agent error");
                Some(SessionUpdate::Error {
                    message: message.to_string(),
                })
            }
            _ => None,
        };
    }

    None
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JsonRpcRequest<T> {
    pub jsonrpc: String,
    pub id: u64,
    pub method: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub params: Option<T>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JsonRpcResponse<T> {
    pub jsonrpc: String,
    pub id: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<T>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<JsonRpcError>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JsonRpcError {
    pub code: i32,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JsonRpcNotification<T> {
    pub jsonrpc: String,
    pub method: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub params: Option<T>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionCancelParams {
    pub session_id: String,
}
