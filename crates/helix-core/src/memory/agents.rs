use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::models::AgentConnection;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum AgentMemoryOwner {
    #[default]
    Auto,
    Helix,
    Agent,
    Off,
}

impl AgentMemoryOwner {
    pub fn as_str(self) -> &'static str {
        match self {
            AgentMemoryOwner::Auto => "auto",
            AgentMemoryOwner::Helix => "helix",
            AgentMemoryOwner::Agent => "agent",
            AgentMemoryOwner::Off => "off",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "auto" => Some(AgentMemoryOwner::Auto),
            "helix" => Some(AgentMemoryOwner::Helix),
            "agent" => Some(AgentMemoryOwner::Agent),
            "off" | "none" | "disabled" => Some(AgentMemoryOwner::Off),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum KnownAgentKind {
    Omp,
    Dsh,
    Agy,
    Generic,
}

impl KnownAgentKind {
    pub fn as_str(self) -> &'static str {
        match self {
            KnownAgentKind::Omp => "omp",
            KnownAgentKind::Dsh => "dsh",
            KnownAgentKind::Agy => "agy",
            KnownAgentKind::Generic => "generic",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentMemoryStatus {
    pub agent_id: String,
    pub agent_kind: String,
    pub configured_owner: AgentMemoryOwner,
    pub effective_owner: String,
    pub native_memory_detected: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub native_memory_reason: Option<String>,
    pub helix_memory_active: bool,
}

/// Extract the configured `memory.owner` from an agent's JSON config string.
/// Defaults to `AgentMemoryOwner::Auto` when absent or unrecognized.
pub fn parse_agent_memory_owner(config_json: &str) -> AgentMemoryOwner {
    let Ok(val) = serde_json::from_str::<Value>(config_json) else {
        return AgentMemoryOwner::Auto;
    };
    val.get("memory")
        .and_then(|m| m.get("owner"))
        .and_then(|v| v.as_str())
        .and_then(AgentMemoryOwner::parse)
        .unwrap_or(AgentMemoryOwner::Auto)
}

fn command_stem(cmd: &str) -> String {
    let trimmed = cmd.trim();
    let base = Path::new(trimmed)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(trimmed);
    let lower = base.to_ascii_lowercase();
    for ext in [".exe", ".cmd", ".bat", ".ps1", ".sh"] {
        if let Some(stripped) = lower.strip_suffix(ext) {
            return stripped.to_string();
        }
    }
    lower
}

fn parse_config_parts(config_json: &str) -> (String, Vec<String>, HashMap<String, String>) {
    let Ok(val) = serde_json::from_str::<Value>(config_json) else {
        return (String::new(), Vec::new(), HashMap::new());
    };
    let command = val
        .get("command")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let args = val
        .get("args")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| item.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();
    let env = val
        .get("env")
        .and_then(|v| v.as_object())
        .map(|obj| {
            obj.iter()
                .filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string())))
                .collect()
        })
        .unwrap_or_default();
    (command, args, env)
}

/// Identify whether an `AgentConnection` corresponds to Oh My Pi (`omp`),
/// DeepSeek Harness (`dsh`), Antigravity (`agy`), or a generic agent.
pub fn detect_agent_kind(agent: &AgentConnection) -> KnownAgentKind {
    let (command, args, _env) = parse_config_parts(&agent.config);
    let stem = command_stem(&command);
    let args_lower: Vec<String> = args.iter().map(|a| a.to_ascii_lowercase()).collect();
    let name_lower = agent.name.to_ascii_lowercase();

    let is_omp = stem == "omp"
        || stem == "oh-my-pi"
        || args_lower.iter().any(|a| {
            a == "omp"
                || a.contains("oh-my-pi")
                || a.contains("pi-coding-agent")
                || a.ends_with("/omp")
                || a.ends_with("\\omp")
        })
        || name_lower.contains("oh my pi")
        || name_lower.contains("oh-my-pi")
        || name_lower.split_whitespace().any(|w| w == "omp");
    if is_omp {
        return KnownAgentKind::Omp;
    }

    let is_dsh = stem == "dsh"
        || stem == "deepseek-harness"
        || args_lower.iter().any(|a| {
            a == "dsh"
                || a.contains("deepseek-harness")
                || a.ends_with("/dsh")
                || a.ends_with("\\dsh")
        })
        || name_lower.contains("deepseek harness")
        || name_lower.contains("deepseek-harness")
        || name_lower.split_whitespace().any(|w| w == "dsh");
    if is_dsh {
        return KnownAgentKind::Dsh;
    }

    let is_agy = stem == "agy"
        || stem == "antigravity"
        || args_lower.iter().any(|a| {
            a == "agy"
                || a.contains("antigravity")
                || a.ends_with("/agy")
                || a.ends_with("\\agy")
        })
        || name_lower.contains("antigravity")
        || name_lower.split_whitespace().any(|w| w == "agy");
    if is_agy {
        return KnownAgentKind::Agy;
    }

    KnownAgentKind::Generic
}

pub fn is_omp_agent(agent: &AgentConnection) -> bool {
    detect_agent_kind(agent) == KnownAgentKind::Omp
}

fn env_is_falsy(val: &str) -> bool {
    matches!(
        val.trim().to_ascii_lowercase().as_str(),
        "0" | "false" | "no" | "off"
    )
}

fn env_is_truthy(val: &str) -> bool {
    matches!(
        val.trim().to_ascii_lowercase().as_str(),
        "1" | "true" | "yes" | "on"
    )
}

fn detect_hindsight_in_env(env: &HashMap<String, String>) -> Option<String> {
    if let Some(enabled) = env.get("HINDSIGHT_ENABLED").or_else(|| env.get("DSH_HINDSIGHT_ENABLED")) {
        if env_is_falsy(enabled) {
            return None;
        }
        if env_is_truthy(enabled) {
            return Some("Hindsight enabled via agent environment variable".to_string());
        }
    }

    let recall_off = env
        .get("HINDSIGHT_AUTO_RECALL")
        .map(|v| env_is_falsy(v))
        .unwrap_or(false);
    let retain_off = env
        .get("HINDSIGHT_AUTO_RETAIN")
        .map(|v| env_is_falsy(v))
        .unwrap_or(false);
    if recall_off && retain_off {
        return None;
    }

    for key in [
        "HINDSIGHT_API_URL",
        "HINDSIGHT_BASE_URL",
        "HINDSIGHT_URL",
        "HINDSIGHT_BANK_ID",
        "HINDSIGHT_BANK",
        "HINDSIGHT_API_KEY",
        "DSH_HINDSIGHT_URL",
        "DSH_HINDSIGHT_BANK_ID",
    ] {
        if env.get(key).map(|v| !v.trim().is_empty()).unwrap_or(false) {
            return Some(format!("Hindsight configured via agent env {}", key));
        }
    }
    None
}

fn dir_has_hindsight_entry(dir: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return false;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if name.contains("hindsight") {
            return true;
        }
    }
    false
}

fn file_mentions_enabled_hindsight(path: &Path) -> bool {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return false;
    };
    if let Ok(val) = serde_json::from_str::<Value>(&raw) {
        return json_has_enabled_hindsight(&val);
    }
    let lower = raw.to_ascii_lowercase();
    lower.contains("hindsight") && !lower.contains("hindsight\": false")
}

fn json_has_enabled_hindsight(val: &Value) -> bool {
    match val {
        Value::Object(map) => {
            for (k, v) in map {
                let kl = k.to_ascii_lowercase();
                if kl.contains("hindsight") {
                    match v {
                        Value::Bool(false) => continue,
                        Value::Object(sub) => {
                            if sub.get("enabled").and_then(|e| e.as_bool()) == Some(false)
                                || sub.get("disabled").and_then(|d| d.as_bool()) == Some(true)
                            {
                                continue;
                            }
                            return true;
                        }
                        Value::Null => continue,
                        _ => return true,
                    }
                }
                if json_has_enabled_hindsight(v) {
                    return true;
                }
            }
            false
        }
        Value::Array(arr) => arr.iter().any(|item| match item {
            Value::String(s) => s.to_ascii_lowercase().contains("hindsight"),
            other => json_has_enabled_hindsight(other),
        }),
        _ => false,
    }
}

fn detect_omp_native_hindsight(env: &HashMap<String, String>, home_dir: Option<&Path>) -> Option<String> {
    if let Some(reason) = detect_hindsight_in_env(env) {
        return Some(reason);
    }

    let mut candidate_roots: Vec<PathBuf> = Vec::new();
    for env_key in ["OMP_CONFIG_DIR", "PI_CODING_AGENT_DIR"] {
        if let Some(dir) = env.get(env_key).map(|s| s.trim()).filter(|s| !s.is_empty()) {
            candidate_roots.push(PathBuf::from(dir));
        }
    }
    if let Some(home) = home_dir {
        candidate_roots.push(home.join(".omp"));
        candidate_roots.push(home.join(".pi"));
    }

    for root in candidate_roots {
        for ext_dir in [
            root.join("agent").join("extensions"),
            root.join("extensions"),
            root.join("agent").join("plugins"),
        ] {
            if dir_has_hindsight_entry(&ext_dir) {
                return Some(format!(
                    "Detected Oh My Pi Hindsight extension in {}",
                    ext_dir.display()
                ));
            }
        }
        for cfg_file in [
            root.join("agent").join("settings.json"),
            root.join("agent").join("config.json"),
            root.join("agent").join("mcp.json"),
            root.join("settings.json"),
            root.join("config.json"),
        ] {
            if file_mentions_enabled_hindsight(&cfg_file) {
                return Some(format!(
                    "Detected Oh My Pi Hindsight config in {}",
                    cfg_file.display()
                ));
            }
        }
    }

    None
}

fn detect_dsh_native_hindsight(env: &HashMap<String, String>, home_dir: Option<&Path>) -> Option<String> {
    if let Some(reason) = detect_hindsight_in_env(env) {
        return Some(reason);
    }

    let mut candidate_roots: Vec<PathBuf> = Vec::new();
    if let Some(dir) = env.get("DSH_HOME").map(|s| s.trim()).filter(|s| !s.is_empty()) {
        candidate_roots.push(PathBuf::from(dir));
    }
    if let Some(home) = home_dir {
        candidate_roots.push(home.join(".dsh"));
    }

    for root in candidate_roots {
        for ext_dir in [root.join("plugins"), root.join("extensions")] {
            if dir_has_hindsight_entry(&ext_dir) {
                return Some(format!(
                    "Detected DeepSeek Harness Hindsight plugin in {}",
                    ext_dir.display()
                ));
            }
        }
        for cfg_file in [
            root.join("config.json"),
            root.join("settings.json"),
            root.join("mcp.json"),
        ] {
            if file_mentions_enabled_hindsight(&cfg_file) {
                return Some(format!(
                    "Detected DeepSeek Harness Hindsight config in {}",
                    cfg_file.display()
                ));
            }
        }
    }

    None
}

fn detect_agy_native_hindsight(env: &HashMap<String, String>, home_dir: Option<&Path>) -> Option<String> {
    if let Some(reason) = detect_hindsight_in_env(env) {
        return Some(reason);
    }

    let Some(home) = home_dir else {
        return None;
    };

    for cfg_file in [
        home.join(".gemini").join("antigravity").join("mcp_config.json"),
        home.join(".gemini").join("antigravity-cli").join("mcp_config.json"),
        home.join(".gemini").join("settings.json"),
    ] {
        if file_mentions_enabled_hindsight(&cfg_file) {
            return Some(format!(
                "Detected Antigravity Hindsight config in {}",
                cfg_file.display()
            ));
        }
    }

    None
}

pub fn default_home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .filter(|p| !p.as_os_str().is_empty())
}

/// Resolve the agent's effective memory ownership status, using an explicit
/// `home_dir` override (useful for deterministic unit tests).
pub fn resolve_agent_memory_status_with_home(
    agent: &AgentConnection,
    home_dir: Option<&Path>,
) -> AgentMemoryStatus {
    let configured_owner = parse_agent_memory_owner(&agent.config);
    let kind = detect_agent_kind(agent);
    let (_cmd, _args, env) = parse_config_parts(&agent.config);

    let native_reason = match kind {
        KnownAgentKind::Omp => detect_omp_native_hindsight(&env, home_dir),
        KnownAgentKind::Dsh => detect_dsh_native_hindsight(&env, home_dir),
        KnownAgentKind::Agy => detect_agy_native_hindsight(&env, home_dir),
        KnownAgentKind::Generic => None,
    };
    let native_memory_detected = native_reason.is_some();

    let effective_owner = match configured_owner {
        AgentMemoryOwner::Helix => "helix",
        AgentMemoryOwner::Agent => "agent",
        AgentMemoryOwner::Off => "off",
        AgentMemoryOwner::Auto => {
            if native_memory_detected {
                "agent"
            } else {
                "helix"
            }
        }
    };

    AgentMemoryStatus {
        agent_id: agent.id.clone(),
        agent_kind: kind.as_str().to_string(),
        configured_owner,
        effective_owner: effective_owner.to_string(),
        native_memory_detected,
        native_memory_reason: native_reason,
        helix_memory_active: effective_owner == "helix",
    }
}

/// Resolve the agent's effective memory ownership status using the current user's home directory.
pub fn resolve_agent_memory_status(agent: &AgentConnection) -> AgentMemoryStatus {
    let home = default_home_dir();
    resolve_agent_memory_status_with_home(agent, home.as_deref())
}
