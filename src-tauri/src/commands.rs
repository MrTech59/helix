use std::collections::HashMap;
use std::sync::{Arc, Mutex as StdMutex};

use chrono::Utc;
use serde_json::Value;
use sqlx::{query, query_as};
use tauri::{AppHandle, Emitter, State};
use tokio::sync::{oneshot, Mutex as TokioMutex};
use uuid::Uuid;

use crate::acp::client::AcpClient;
use crate::acp::protocol::{
    PermissionOption, PermissionRequestParams, SessionConfigOption, SessionUpdate,
};
use crate::acp::transports::{ServerRequestHandler, TrafficLogger};
use crate::db::Db;
use crate::models::{AgentConnection, Message, Project, Session, Skill};

#[derive(Clone)]
pub struct CachedAcpSession {
    pub agent_id: String,
    pub client: Arc<AcpClient>,
    pub acp_session_id: String,
    pub config_options: Vec<SessionConfigOption>,
    pub context_sent: bool,
}

#[derive(Default)]
pub struct AcpSessionManager {
    pub sessions: TokioMutex<HashMap<String, CachedAcpSession>>,
    pub pending_permissions: Arc<TokioMutex<HashMap<String, oneshot::Sender<Option<String>>>>>,
    pub probed_options: TokioMutex<HashMap<String, Vec<SessionConfigOption>>>,
}

// Keep the original greet command for a quick health check.
#[tauri::command]
pub fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

// Projects
#[tauri::command]
pub async fn create_project(
    db: State<'_, Db>,
    name: String,
    description: String,
    instructions: String,
    working_dir: String,
    default_agent_connection_id: Option<String>,
    default_config_options: Option<String>,
) -> Result<Project, String> {
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();
    let config_opts_json = default_config_options.unwrap_or_else(|| "{}".to_string());
    query(
        "INSERT INTO projects (id, name, description, instructions, working_dir, default_agent_connection_id, default_config_options, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&name)
    .bind(&description)
    .bind(&instructions)
    .bind(&working_dir)
    .bind(&default_agent_connection_id)
    .bind(&config_opts_json)
    .bind(&now)
    .bind(&now)
    .execute(&*db)
    .await
    .map_err(|e| e.to_string())?;

    query_as::<_, Project>("SELECT * FROM projects WHERE id = ?")
        .bind(&id)
        .fetch_one(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_projects(db: State<'_, Db>) -> Result<Vec<Project>, String> {
    query_as::<_, Project>("SELECT * FROM projects ORDER BY updated_at DESC")
        .fetch_all(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_project(db: State<'_, Db>, id: String) -> Result<Project, String> {
    query_as::<_, Project>("SELECT * FROM projects WHERE id = ?")
        .bind(&id)
        .fetch_one(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn update_project(
    db: State<'_, Db>,
    acp_manager: State<'_, AcpSessionManager>,
    id: String,
    name: String,
    description: String,
    instructions: String,
    working_dir: String,
    default_agent_connection_id: Option<String>,
    default_config_options: Option<String>,
) -> Result<Project, String> {
    let existing = fetch_project(&db, &id).await?;
    let working_dir_changed = existing.working_dir != working_dir;
    let config_opts_json = default_config_options.unwrap_or(existing.default_config_options);

    let now = Utc::now();
    query(
        "UPDATE projects SET name = ?, description = ?, instructions = ?, working_dir = ?, default_agent_connection_id = ?, default_config_options = ?, updated_at = ? WHERE id = ?",
    )
    .bind(&name)
    .bind(&description)
    .bind(&instructions)
    .bind(&working_dir)
    .bind(&default_agent_connection_id)
    .bind(&config_opts_json)
    .bind(&now)
    .bind(&id)
    .execute(&*db)
    .await
    .map_err(|e| e.to_string())?;

    if working_dir_changed {
        let session_ids: Vec<(String,)> =
            query_as("SELECT id FROM sessions WHERE project_id = ?")
                .bind(&id)
                .fetch_all(&*db)
                .await
                .map_err(|e| e.to_string())?;

        let stale_clients: Vec<Arc<AcpClient>> = {
            let mut map = acp_manager.sessions.lock().await;
            session_ids
                .iter()
                .filter_map(|(sid,)| map.remove(sid).map(|cached| cached.client))
                .collect()
        };

        for client in stale_clients {
            let _ = client.close().await;
        }

        query("UPDATE sessions SET acp_session_id = NULL WHERE project_id = ?")
            .bind(&id)
            .execute(&*db)
            .await
            .map_err(|e| e.to_string())?;
    }

    query_as::<_, Project>("SELECT * FROM projects WHERE id = ?")
        .bind(&id)
        .fetch_one(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_project(db: State<'_, Db>, id: String) -> Result<(), String> {
    query("DELETE FROM projects WHERE id = ?")
        .bind(&id)
        .execute(&*db)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

// Skills
#[tauri::command]
pub async fn create_skill(
    db: State<'_, Db>,
    project_id: String,
    name: String,
    content: String,
) -> Result<Skill, String> {
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();
    query("INSERT INTO skills (id, project_id, name, content, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(&id)
        .bind(&project_id)
        .bind(&name)
        .bind(&content)
        .bind(&now)
        .execute(&*db)
        .await
        .map_err(|e| e.to_string())?;

    query_as::<_, Skill>("SELECT * FROM skills WHERE id = ?")
        .bind(&id)
        .fetch_one(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_skills_for_project(
    db: State<'_, Db>,
    project_id: String,
) -> Result<Vec<Skill>, String> {
    query_as::<_, Skill>("SELECT * FROM skills WHERE project_id = ? ORDER BY created_at ASC")
        .bind(&project_id)
        .fetch_all(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn update_skill(
    db: State<'_, Db>,
    id: String,
    name: String,
    content: String,
) -> Result<Skill, String> {
    query("UPDATE skills SET name = ?, content = ? WHERE id = ?")
        .bind(&name)
        .bind(&content)
        .bind(&id)
        .execute(&*db)
        .await
        .map_err(|e| e.to_string())?;

    query_as::<_, Skill>("SELECT * FROM skills WHERE id = ?")
        .bind(&id)
        .fetch_one(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_skill(db: State<'_, Db>, id: String) -> Result<(), String> {
    query("DELETE FROM skills WHERE id = ?")
        .bind(&id)
        .execute(&*db)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

// Sessions
#[tauri::command]
pub async fn create_session(
    db: State<'_, Db>,
    project_id: String,
    title: String,
    agent_connection_id: Option<String>,
) -> Result<Session, String> {
    let resolved_agent_id = match agent_connection_id {
        Some(id) => Some(id),
        None => fetch_project(&db, &project_id)
            .await
            .ok()
            .and_then(|p| p.default_agent_connection_id),
    };
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();
    query(
        "INSERT INTO sessions (id, project_id, title, agent_connection_id, acp_session_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&project_id)
    .bind(&title)
    .bind(&resolved_agent_id)
    .bind(None::<&str>)
    .bind(&now)
    .bind(&now)
    .execute(&*db)
    .await
    .map_err(|e| e.to_string())?;

    query_as::<_, Session>("SELECT * FROM sessions WHERE id = ?")
        .bind(&id)
        .fetch_one(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_sessions_for_project(
    db: State<'_, Db>,
    project_id: String,
) -> Result<Vec<Session>, String> {
    query_as::<_, Session>("SELECT * FROM sessions WHERE project_id = ? ORDER BY updated_at DESC")
        .bind(&project_id)
        .fetch_all(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_session(db: State<'_, Db>, id: String) -> Result<Session, String> {
    query_as::<_, Session>("SELECT * FROM sessions WHERE id = ?")
        .bind(&id)
        .fetch_one(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn update_session_title(
    db: State<'_, Db>,
    id: String,
    title: String,
) -> Result<Session, String> {
    let now = Utc::now();
    query("UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?")
        .bind(&title)
        .bind(&now)
        .bind(&id)
        .execute(&*db)
        .await
        .map_err(|e| e.to_string())?;

    query_as::<_, Session>("SELECT * FROM sessions WHERE id = ?")
        .bind(&id)
        .fetch_one(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn update_session_agent(
    db: State<'_, Db>,
    acp_manager: State<'_, AcpSessionManager>,
    id: String,
    agent_connection_id: Option<String>,
) -> Result<Session, String> {
    if let Some(cached) = acp_manager.sessions.lock().await.remove(&id) {
        let _ = cached.client.close().await;
    }

    let now = Utc::now();
    // Changing agents invalidates any ACP session id.
    query(
        "UPDATE sessions SET agent_connection_id = ?, acp_session_id = NULL, updated_at = ? WHERE id = ?",
    )
    .bind(&agent_connection_id)
    .bind(&now)
    .bind(&id)
    .execute(&*db)
    .await
    .map_err(|e| e.to_string())?;

    query_as::<_, Session>("SELECT * FROM sessions WHERE id = ?")
        .bind(&id)
        .fetch_one(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_session(
    db: State<'_, Db>,
    acp_manager: State<'_, AcpSessionManager>,
    id: String,
) -> Result<(), String> {
    if let Some(cached) = acp_manager.sessions.lock().await.remove(&id) {
        let _ = cached.client.close().await;
    }

    query("DELETE FROM sessions WHERE id = ?")
        .bind(&id)
        .execute(&*db)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

// Messages
#[tauri::command]
pub async fn create_message(
    db: State<'_, Db>,
    session_id: String,
    role: String,
    content: String,
) -> Result<Message, String> {
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();

    // Keep session updated_at in sync.
    query("UPDATE sessions SET updated_at = ? WHERE id = ?")
        .bind(&now)
        .bind(&session_id)
        .execute(&*db)
        .await
        .map_err(|e| e.to_string())?;

    query("INSERT INTO messages (id, session_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(&id)
        .bind(&session_id)
        .bind(&role)
        .bind(&content)
        .bind(&now)
        .execute(&*db)
        .await
        .map_err(|e| e.to_string())?;

    query_as::<_, Message>("SELECT * FROM messages WHERE id = ?")
        .bind(&id)
        .fetch_one(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_messages_for_session(
    db: State<'_, Db>,
    session_id: String,
) -> Result<Vec<Message>, String> {
    query_as::<_, Message>("SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC")
        .bind(&session_id)
        .fetch_all(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_message(db: State<'_, Db>, id: String) -> Result<(), String> {
    query("DELETE FROM messages WHERE id = ?")
        .bind(&id)
        .execute(&*db)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

// Agent connections
#[tauri::command]
pub async fn create_agent_connection(
    db: State<'_, Db>,
    name: String,
    transport: String,
    config: String,
) -> Result<AgentConnection, String> {
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();
    query(
        "INSERT INTO agent_connections (id, name, transport, config, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&name)
    .bind(&transport)
    .bind(&config)
    .bind(&now)
    .execute(&*db)
    .await
    .map_err(|e| e.to_string())?;

    query_as::<_, AgentConnection>("SELECT * FROM agent_connections WHERE id = ?")
        .bind(&id)
        .fetch_one(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_agent_connections(db: State<'_, Db>) -> Result<Vec<AgentConnection>, String> {
    query_as::<_, AgentConnection>("SELECT * FROM agent_connections ORDER BY created_at DESC")
        .fetch_all(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_agent_connection(
    db: State<'_, Db>,
    id: String,
) -> Result<AgentConnection, String> {
    query_as::<_, AgentConnection>("SELECT * FROM agent_connections WHERE id = ?")
        .bind(&id)
        .fetch_one(&*db)
        .await
        .map_err(|e| e.to_string())
}

async fn evict_agent_clients(acp_manager: &AcpSessionManager, agent_id: &str) {
    acp_manager.probed_options.lock().await.remove(agent_id);
    let stale_clients: Vec<Arc<AcpClient>> = {
        let mut map = acp_manager.sessions.lock().await;
        let keys: Vec<String> = map
            .iter()
            .filter_map(|(session_id, cached)| {
                if cached.agent_id == agent_id {
                    Some(session_id.clone())
                } else {
                    None
                }
            })
            .collect();
        keys.into_iter()
            .filter_map(|k| map.remove(&k).map(|cached| cached.client))
            .collect()
    };

    for client in stale_clients {
        let _ = client.close().await;
    }
}

#[tauri::command]
pub async fn update_agent_connection(
    db: State<'_, Db>,
    acp_manager: State<'_, AcpSessionManager>,
    id: String,
    name: String,
    transport: String,
    config: String,
) -> Result<AgentConnection, String> {
    evict_agent_clients(&acp_manager, &id).await;

    query("UPDATE agent_connections SET name = ?, transport = ?, config = ? WHERE id = ?")
        .bind(&name)
        .bind(&transport)
        .bind(&config)
        .bind(&id)
        .execute(&*db)
        .await
        .map_err(|e| e.to_string())?;

    query_as::<_, AgentConnection>("SELECT * FROM agent_connections WHERE id = ?")
        .bind(&id)
        .fetch_one(&*db)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_agent_connection(
    db: State<'_, Db>,
    acp_manager: State<'_, AcpSessionManager>,
    id: String,
) -> Result<(), String> {
    evict_agent_clients(&acp_manager, &id).await;

    query("DELETE FROM agent_connections WHERE id = ?")
        .bind(&id)
        .execute(&*db)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

// ---------------------------------------------------------------------------
// ACP prompt
// ---------------------------------------------------------------------------

#[derive(Clone, serde::Serialize)]
struct PromptUpdateEvent {
    session_id: String,
    #[serde(flatten)]
    update: PromptUpdate,
}

#[derive(Clone, serde::Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum PromptUpdate {
    Delta {
        delta: String,
    },
    #[serde(rename_all = "camelCase")]
    ToolCall {
        tool_call_id: String,
        title: String,
        name: Option<String>,
        status: String,
        kind: Option<String>,
    },
    Stop {
        stop_reason: String,
    },
    Error {
        message: String,
    },
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PermissionRequestEvent {
    request_id: String,
    session_id: String,
    title: String,
    tool_name: Option<String>,
    kind: Option<String>,
    raw_input: Option<Value>,
    options: Vec<PermissionOption>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AcpLogEvent {
    session_id: String,
    timestamp: String,
    direction: String,
    summary: String,
    raw: String,
}

fn summarize_acp_message(raw: &str) -> String {
    let Ok(v) = serde_json::from_str::<Value>(raw) else {
        return raw.chars().take(120).collect();
    };
    if let Some(method) = v.get("method").and_then(|m| m.as_str()) {
        if method == "session/update" {
            if let Some(kind) = v
                .get("params")
                .and_then(|p| p.get("update"))
                .and_then(|u| u.get("sessionUpdate"))
                .and_then(|s| s.as_str())
            {
                return format!("session/update ({})", kind);
            }
        }
        return method.to_string();
    }
    if v.get("result").is_some() {
        let id = v.get("id").map(|i| i.to_string()).unwrap_or_default();
        return format!("response #{}", id);
    }
    if let Some(err) = v.get("error") {
        let msg = err
            .get("message")
            .and_then(|m| m.as_str())
            .unwrap_or("error");
        return format!("error: {}", msg);
    }
    raw.chars().take(120).collect()
}

pub fn parse_default_config_options(raw: &str) -> Vec<(String, String)> {
    let Ok(Value::Object(map)) = serde_json::from_str::<Value>(raw) else {
        return Vec::new();
    };
    let mut pairs: Vec<(String, String)> = map
        .into_iter()
        .filter_map(|(k, v)| {
            let s = v.as_str()?.trim().to_string();
            if s.is_empty() {
                None
            } else {
                Some((k, s))
            }
        })
        .collect();
    // Apply "model" first so model-dependent options (e.g. thought_level) apply cleanly.
    pairs.sort_by(|(a, _), (b, _)| {
        let a_is_model = a == "model";
        let b_is_model = b == "model";
        b_is_model.cmp(&a_is_model).then_with(|| a.cmp(b))
    });
    pairs
}

#[tauri::command]
pub async fn probe_agent_config_options(
    db: State<'_, Db>,
    acp_manager: State<'_, AcpSessionManager>,
    agent_connection_id: String,
    working_dir: Option<String>,
) -> Result<Vec<SessionConfigOption>, String> {
    if let Some(cached) = acp_manager
        .probed_options
        .lock()
        .await
        .get(&agent_connection_id)
        .cloned()
    {
        return Ok(cached);
    }

    let agent = fetch_agent_connection(&db, &agent_connection_id).await?;
    let cwd = working_dir
        .filter(|d| !d.trim().is_empty())
        .unwrap_or_else(|| {
            std::env::current_dir()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|_| ".".to_string())
        });

    let client = build_acp_client(&agent, Some(cwd.clone())).await?;
    client.initialize().await.map_err(|e| e.to_string())?;
    let new_res = client.session_new(cwd).await.map_err(|e| e.to_string())?;
    let options = new_res.resolved_config_options();
    let _ = client.close().await;

    acp_manager
        .probed_options
        .lock()
        .await
        .insert(agent_connection_id, options.clone());

    Ok(options)
}

async fn ensure_acp_session(
    db: &State<'_, Db>,
    acp_manager: &State<'_, AcpSessionManager>,
    session_id: &str,
) -> Result<CachedAcpSession, String> {
    let session = fetch_session(db, session_id).await?;
    let agent_id = session
        .agent_connection_id
        .ok_or("No agent connection selected for this session")?;

    {
        let mut map = acp_manager.sessions.lock().await;
        if let Some(cached) = map.get(session_id) {
            if cached.agent_id == agent_id {
                return Ok(cached.clone());
            }
            if let Some(stale) = map.remove(session_id) {
                let _ = stale.client.close().await;
            }
        }
    }

    let agent = fetch_agent_connection(db, &agent_id).await?;
    let project = fetch_project(db, &session.project_id).await?;
    let cwd = extract_working_dir(&project, &agent.config);

    let client = Arc::new(build_acp_client(&agent, Some(cwd.clone())).await?);
    client.initialize().await.map_err(|e| e.to_string())?;
    let new_res = client.session_new(cwd).await.map_err(|e| e.to_string())?;
    let acp_session_id = new_res.session_id.clone();
    let mut config_options = new_res.resolved_config_options();

    acp_manager
        .probed_options
        .lock()
        .await
        .insert(agent_id.clone(), config_options.clone());

    for (config_id, value) in parse_default_config_options(&project.default_config_options) {
        match client
            .set_config_option(acp_session_id.clone(), config_id.clone(), value.clone())
            .await
        {
            Ok(updated) if !updated.is_empty() => {
                config_options = updated;
            }
            Ok(_) => {
                for opt in &mut config_options {
                    if opt.id == config_id {
                        opt.current_value = value.clone();
                    }
                }
            }
            Err(err) => {
                eprintln!(
                    "[acp] failed to apply project default config option {}={}: {}",
                    config_id, value, err
                );
            }
        }
    }

    query("UPDATE sessions SET acp_session_id = ? WHERE id = ?")
        .bind(&acp_session_id)
        .bind(session_id)
        .execute(&**db)
        .await
        .map_err(|e| e.to_string())?;

    let cached = CachedAcpSession {
        agent_id,
        client,
        acp_session_id,
        config_options,
        context_sent: false,
    };

    acp_manager
        .sessions
        .lock()
        .await
        .insert(session_id.to_string(), cached.clone());

    Ok(cached)
}

#[tauri::command]
pub async fn connect_acp_session(
    db: State<'_, Db>,
    acp_manager: State<'_, AcpSessionManager>,
    session_id: String,
) -> Result<Vec<SessionConfigOption>, String> {
    let cached = ensure_acp_session(&db, &acp_manager, &session_id).await?;
    Ok(cached.config_options)
}

#[tauri::command]
pub async fn set_session_config_option(
    db: State<'_, Db>,
    acp_manager: State<'_, AcpSessionManager>,
    session_id: String,
    config_id: String,
    value: String,
) -> Result<Vec<SessionConfigOption>, String> {
    let cached = ensure_acp_session(&db, &acp_manager, &session_id).await?;
    let updated = cached
        .client
        .set_config_option(cached.acp_session_id.clone(), config_id.clone(), value.clone())
        .await
        .map_err(|e| e.to_string())?;

    let mut map = acp_manager.sessions.lock().await;
    if let Some(entry) = map.get_mut(&session_id) {
        if !updated.is_empty() {
            entry.config_options = updated;
        } else {
            for opt in &mut entry.config_options {
                if opt.id == config_id {
                    opt.current_value = value.clone();
                }
            }
        }
        return Ok(entry.config_options.clone());
    }

    Ok(updated)
}

#[tauri::command]
pub async fn respond_permission(
    acp_manager: State<'_, AcpSessionManager>,
    request_id: String,
    option_id: Option<String>,
) -> Result<(), String> {
    if let Some(tx) = acp_manager
        .pending_permissions
        .lock()
        .await
        .remove(&request_id)
    {
        let _ = tx.send(option_id);
    }
    Ok(())
}

#[tauri::command]
pub async fn send_prompt(
    app: AppHandle,
    db: State<'_, Db>,
    acp_manager: State<'_, AcpSessionManager>,
    session_id: String,
    content: String,
) -> Result<(), String> {
    let session = fetch_session(&db, &session_id).await?;
    let cached = ensure_acp_session(&db, &acp_manager, &session_id).await?;

    let full_content = if !cached.context_sent {
        let project = fetch_project(&db, &session.project_id).await?;
        let skills = fetch_skills(&db, &session.project_id).await?;
        let context = build_context(&project, &skills);
        format!("{}{}", context, content)
    } else {
        content
    };

    let assistant_content = Arc::new(StdMutex::new(String::new()));
    let assistant_content_cb = assistant_content.clone();
    let app_cb = app.clone();
    let session_id_cb = session_id.clone();

    let app_log = app.clone();
    let session_id_log = session_id.clone();
    let traffic_logger: TrafficLogger = Arc::new(move |direction: &str, raw: &str| {
        let summary = summarize_acp_message(raw);
        eprintln!("[acp {}] {}", direction, summary);
        app_log
            .emit(
                "acp-log",
                AcpLogEvent {
                    session_id: session_id_log.clone(),
                    timestamp: Utc::now().to_rfc3339(),
                    direction: direction.to_string(),
                    summary,
                    raw: raw.to_string(),
                },
            )
            .ok();
    });

    let pending_perms = acp_manager.pending_permissions.clone();
    let app_perm = app.clone();
    let session_id_perm = session_id.clone();
    let server_req_handler: ServerRequestHandler = Arc::new(move |method: String, params: Value| {
        let pending_perms = pending_perms.clone();
        let app_perm = app_perm.clone();
        let session_id_perm = session_id_perm.clone();
        Box::pin(async move {
            if method == "session/request_permission" {
                let parsed: PermissionRequestParams =
                    serde_json::from_value(params).unwrap_or(PermissionRequestParams {
                        session_id: String::new(),
                        tool_call: None,
                        options: Vec::new(),
                    });
                let request_id = Uuid::new_v4().to_string();
                let (tx, rx) = oneshot::channel();
                pending_perms.lock().await.insert(request_id.clone(), tx);

                let tool_name = parsed
                    .tool_call
                    .as_ref()
                    .and_then(|tc| tc.get("name"))
                    .and_then(|v| v.as_str())
                    .map(String::from);
                let title = parsed
                    .tool_call
                    .as_ref()
                    .and_then(|tc| tc.get("title"))
                    .and_then(|v| v.as_str())
                    .map(String::from)
                    .or_else(|| tool_name.clone())
                    .unwrap_or_else(|| "Permission requested".to_string());
                let kind = parsed
                    .tool_call
                    .as_ref()
                    .and_then(|tc| tc.get("kind"))
                    .and_then(|v| v.as_str())
                    .map(String::from);
                let raw_input = parsed
                    .tool_call
                    .as_ref()
                    .and_then(|tc| tc.get("rawInput").or_else(|| tc.get("args")))
                    .cloned();

                app_perm
                    .emit(
                        "acp-permission-request",
                        PermissionRequestEvent {
                            request_id: request_id.clone(),
                            session_id: session_id_perm.clone(),
                            title,
                            tool_name,
                            kind,
                            raw_input,
                            options: parsed.options,
                        },
                    )
                    .ok();

                let outcome = match rx.await {
                    Ok(Some(option_id)) => serde_json::json!({
                        "outcome": {
                            "outcome": "selected",
                            "optionId": option_id
                        }
                    }),
                    _ => serde_json::json!({
                        "outcome": {
                            "outcome": "cancelled"
                        }
                    }),
                };

                pending_perms.lock().await.remove(&request_id);
                Ok(outcome)
            } else {
                app_perm
                    .emit(
                        "acp-log",
                        AcpLogEvent {
                            session_id: session_id_perm,
                            timestamp: Utc::now().to_rfc3339(),
                            direction: "error".to_string(),
                            summary: format!("Unsupported client method: {}", method),
                            raw: params.to_string(),
                        },
                    )
                    .ok();
                Err((-32601, format!("Client method '{}' not supported", method)))
            }
        })
    });

    let prompt_result = match cached
        .client
        .prompt_streaming_with_handlers(
            cached.acp_session_id,
            full_content,
            move |update| match update {
                SessionUpdate::TextDelta { delta } => {
                    if !delta.is_empty() {
                        if let Ok(mut buf) = assistant_content_cb.lock() {
                            buf.push_str(&delta);
                        }
                        app_cb
                            .emit(
                                "prompt-update",
                                PromptUpdateEvent {
                                    session_id: session_id_cb.clone(),
                                    update: PromptUpdate::Delta { delta },
                                },
                            )
                            .ok();
                    }
                }
                SessionUpdate::ToolCall {
                    tool_call_id,
                    title,
                    name,
                    status,
                    kind,
                } => {
                    app_cb
                        .emit(
                            "prompt-update",
                            PromptUpdateEvent {
                                session_id: session_id_cb.clone(),
                                update: PromptUpdate::ToolCall {
                                    tool_call_id,
                                    title,
                                    name,
                                    status,
                                    kind,
                                },
                            },
                        )
                        .ok();
                }
                SessionUpdate::Error { message } => {
                    app_cb
                        .emit(
                            "prompt-update",
                            PromptUpdateEvent {
                                session_id: session_id_cb.clone(),
                                update: PromptUpdate::Error { message },
                            },
                        )
                        .ok();
                }
                _ => {}
            },
            Some(server_req_handler),
            Some(traffic_logger),
        )
        .await
    {
        Ok(res) => res,
        Err(e) => {
            if let Some(stale) = acp_manager.sessions.lock().await.remove(&session_id) {
                let _ = stale.client.close().await;
            }
            let _ = query("UPDATE sessions SET acp_session_id = NULL WHERE id = ?")
                .bind(&session_id)
                .execute(&*db)
                .await;
            return Err(e.to_string());
        }
    };

    if let Some(entry) = acp_manager.sessions.lock().await.get_mut(&session_id) {
        entry.context_sent = true;
    }

    let mut final_content = assistant_content
        .lock()
        .map(|s| s.clone())
        .unwrap_or_default();

    if final_content.is_empty() {
        if let Some(c) = prompt_result.content.filter(|s| !s.is_empty()) {
            final_content = c.clone();
            app.emit(
                "prompt-update",
                PromptUpdateEvent {
                    session_id: session_id.clone(),
                    update: PromptUpdate::Delta { delta: c },
                },
            )
            .ok();
        }
    }

    let stop_reason = prompt_result
        .stop_reason
        .unwrap_or_else(|| "end_turn".to_string());

    if final_content.is_empty() {
        app.emit(
            "prompt-update",
            PromptUpdateEvent {
                session_id: session_id.clone(),
                update: PromptUpdate::Error {
                    message: format!(
                        "Agent returned no text response (stopReason: {}). Check the ACP Log for details.",
                        stop_reason
                    ),
                },
            },
        )
        .ok();
    }

    app.emit(
        "prompt-update",
        PromptUpdateEvent {
            session_id: session_id.clone(),
            update: PromptUpdate::Stop { stop_reason },
        },
    )
    .ok();

    if !final_content.is_empty() {
        create_message_internal(&db, &session_id, "assistant", &final_content).await?;
    }

    Ok(())
}

pub fn build_context(project: &Project, skills: &[Skill]) -> String {
    let mut context = String::new();
    if !project.instructions.is_empty() {
        context.push_str(&format!("[Instructions]\n{}\n\n", project.instructions));
    }
    if !skills.is_empty() {
        context.push_str("[Skills]\n");
        for skill in skills {
            context.push_str(&format!("{}: {}\n\n", skill.name, skill.content));
        }
    }
    context
}

pub fn extract_working_dir(project: &Project, config_str: &str) -> String {
    if !project.working_dir.trim().is_empty() {
        return project.working_dir.trim().to_string();
    }
    if let Ok(config) = serde_json::from_str::<Value>(config_str) {
        if let Some(dir) = config
            .get("working_dir")
            .or_else(|| config.get("cwd"))
            .and_then(|v| v.as_str())
        {
            if !dir.trim().is_empty() {
                return dir.trim().to_string();
            }
        }
    }
    std::env::current_dir()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| ".".to_string())
}

async fn build_acp_client(
    agent: &AgentConnection,
    working_dir: Option<String>,
) -> Result<AcpClient, String> {
    let config: Value = serde_json::from_str(&agent.config).map_err(|e| e.to_string())?;
    match agent.transport.as_str() {
        "stdio" => {
            let command = config
                .get("command")
                .and_then(|v| v.as_str())
                .ok_or("Missing command in stdio config")?
                .to_string();
            let args = config
                .get("args")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(String::from))
                        .collect()
                })
                .unwrap_or_default();
            let resolved_dir = working_dir.or_else(|| {
                config
                    .get("working_dir")
                    .or_else(|| config.get("cwd"))
                    .and_then(|v| v.as_str())
                    .map(String::from)
            });
            AcpClient::stdio(command, args, resolved_dir)
                .await
                .map_err(|e| e.to_string())
        }
        "http" => {
            let url = config
                .get("url")
                .and_then(|v| v.as_str())
                .ok_or("Missing url in http config")?
                .to_string();
            AcpClient::http_sse(url).await.map_err(|e| e.to_string())
        }
        "websocket" => {
            let url = config
                .get("url")
                .and_then(|v| v.as_str())
                .ok_or("Missing url in websocket config")?
                .to_string();
            AcpClient::websocket(url).await.map_err(|e| e.to_string())
        }
        _ => Err(format!("Unknown transport: {}", agent.transport)),
    }
}

async fn fetch_session(db: &State<'_, Db>, id: &str) -> Result<Session, String> {
    query_as::<_, Session>("SELECT * FROM sessions WHERE id = ?")
        .bind(id)
        .fetch_one(&**db)
        .await
        .map_err(|e| e.to_string())
}

async fn fetch_project(db: &State<'_, Db>, id: &str) -> Result<Project, String> {
    query_as::<_, Project>("SELECT * FROM projects WHERE id = ?")
        .bind(id)
        .fetch_one(&**db)
        .await
        .map_err(|e| e.to_string())
}

async fn fetch_skills(db: &State<'_, Db>, project_id: &str) -> Result<Vec<Skill>, String> {
    query_as::<_, Skill>("SELECT * FROM skills WHERE project_id = ? ORDER BY created_at ASC")
        .bind(project_id)
        .fetch_all(&**db)
        .await
        .map_err(|e| e.to_string())
}

async fn fetch_agent_connection(
    db: &State<'_, Db>,
    id: &str,
) -> Result<AgentConnection, String> {
    query_as::<_, AgentConnection>("SELECT * FROM agent_connections WHERE id = ?")
        .bind(id)
        .fetch_one(&**db)
        .await
        .map_err(|e| e.to_string())
}

async fn create_message_internal(
    db: &State<'_, Db>,
    session_id: &str,
    role: &str,
    content: &str,
) -> Result<Message, String> {
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();
    query("UPDATE sessions SET updated_at = ? WHERE id = ?")
        .bind(&now)
        .bind(session_id)
        .execute(&**db)
        .await
        .map_err(|e| e.to_string())?;
    query("INSERT INTO messages (id, session_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(&id)
        .bind(session_id)
        .bind(role)
        .bind(content)
        .bind(&now)
        .execute(&**db)
        .await
        .map_err(|e| e.to_string())?;
    query_as::<_, Message>("SELECT * FROM messages WHERE id = ?")
        .bind(&id)
        .fetch_one(&**db)
        .await
        .map_err(|e| e.to_string())
}
