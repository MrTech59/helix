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
            client_capabilities: ClientCapabilities::default(),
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConfigOptionChoice {
    pub value: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

fn default_select_type() -> String {
    "select".to_string()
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
    #[serde(default)]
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PromptContentBlock {
    #[serde(rename = "type")]
    pub kind: String,
    pub text: String,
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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionUpdateNotification {
    pub session_id: String,
    pub update: SessionUpdate,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum SessionUpdate {
    TextDelta { delta: String },
    ToolCall { tool_call: Value },
    Usage { usage: Value },
    Stop { stop_reason: String },
    Error { message: String },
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_initialize_params_with_numeric_protocol_version() {
        let params = InitializeParams::default_for("helix");
        let json = serde_json::to_value(&params).unwrap();
        assert_eq!(json["protocolVersion"], 1);
        assert_eq!(json["clientInfo"]["name"], "helix");
    }

    #[test]
    fn serializes_session_new_params() {
        let params = SessionNewParams {
            cwd: "C:\\dev\\helix-acp".to_string(),
            mcp_servers: vec![],
        };
        let json = serde_json::to_value(&params).unwrap();
        assert_eq!(json["cwd"], "C:\\dev\\helix-acp");
        assert_eq!(json["mcpServers"], serde_json::json!([]));
    }

    #[test]
    fn serializes_session_prompt_params() {
        let params = SessionPromptParams {
            session_id: "sess-1".to_string(),
            prompt: vec![PromptContentBlock {
                kind: "text".to_string(),
                text: "hello".to_string(),
            }],
        };
        let json = serde_json::to_value(&params).unwrap();
        assert_eq!(json["sessionId"], "sess-1");
        assert_eq!(json["prompt"][0]["type"], "text");
        assert_eq!(json["prompt"][0]["text"], "hello");
    }

    #[test]
    fn parses_agy_agent_message_chunk_and_ignores_other_updates() {
        let chunk = r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"abc","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Hello there, friend!"}}}}"#;
        assert_eq!(
            parse_session_update_notification(chunk),
            Some(SessionUpdate::TextDelta {
                delta: "Hello there, friend!".to_string()
            })
        );

        let user_chunk = r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"abc","update":{"sessionUpdate":"user_message_chunk","content":{"type":"text","text":"hi"}}}}"#;
        assert_eq!(parse_session_update_notification(user_chunk), None);

        let info_update = r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"abc","update":{"sessionUpdate":"session_info_update","title":"Test"}}}"#;
        assert_eq!(parse_session_update_notification(info_update), None);
    }

    #[test]
    fn parses_session_new_config_options_and_legacy_fallback() {
        let with_options = serde_json::json!({
            "sessionId": "s1",
            "configOptions": [
                {
                    "id": "model",
                    "name": "Model",
                    "category": "model",
                    "type": "select",
                    "currentValue": "gemini-4-neon",
                    "options": [{"value": "gemini-4-neon", "name": "Gemini 4 Neon"}]
                }
            ]
        });
        let parsed: SessionNewResult = serde_json::from_value(with_options).unwrap();
        let resolved = parsed.resolved_config_options();
        assert_eq!(resolved.len(), 1);
        assert_eq!(resolved[0].id, "model");
        assert_eq!(resolved[0].current_value, "gemini-4-neon");

        let legacy = serde_json::json!({
            "sessionId": "s2",
            "models": {
                "currentModelId": "m1",
                "availableModels": [{"modelId": "m1", "name": "Model One"}]
            },
            "modes": {
                "currentModeId": "default",
                "availableModes": [{"id": "default", "name": "Default", "description": "Standard"}]
            }
        });
        let parsed_legacy: SessionNewResult = serde_json::from_value(legacy).unwrap();
        let resolved_legacy = parsed_legacy.resolved_config_options();
        assert_eq!(resolved_legacy.len(), 2);
        assert_eq!(resolved_legacy[0].id, "model");
        assert_eq!(resolved_legacy[0].current_value, "m1");
        assert_eq!(resolved_legacy[1].id, "mode");
        assert_eq!(resolved_legacy[1].current_value, "default");
    }

    #[test]
    fn serializes_set_config_option_params() {
        let params = SetConfigOptionParams {
            session_id: "s1".to_string(),
            config_id: "thought_level".to_string(),
            value: "medium".to_string(),
        };
        let json = serde_json::to_value(&params).unwrap();
        assert_eq!(json["sessionId"], "s1");
        assert_eq!(json["configId"], "thought_level");
        assert_eq!(json["value"], "medium");
    }
}
