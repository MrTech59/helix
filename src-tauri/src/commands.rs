use chrono::Utc;
use serde_json::Value;
use sqlx::{query, query_as};
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;

use crate::acp::client::AcpClient;
use crate::db::Db;
use crate::models::{AgentConnection, Message, Project, Session, Skill};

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
) -> Result<Project, String> {
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();
    query(
        "INSERT INTO projects (id, name, description, instructions, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&name)
    .bind(&description)
    .bind(&instructions)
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
    id: String,
    name: String,
    description: String,
    instructions: String,
) -> Result<Project, String> {
    let now = Utc::now();
    query(
        "UPDATE projects SET name = ?, description = ?, instructions = ?, updated_at = ? WHERE id = ?",
    )
    .bind(&name)
    .bind(&description)
    .bind(&instructions)
    .bind(&now)
    .bind(&id)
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
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();
    query(
        "INSERT INTO sessions (id, project_id, title, agent_connection_id, acp_session_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&project_id)
    .bind(&title)
    .bind(&agent_connection_id)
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
    id: String,
    agent_connection_id: Option<String>,
) -> Result<Session, String> {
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
pub async fn delete_session(db: State<'_, Db>, id: String) -> Result<(), String> {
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

#[tauri::command]
pub async fn update_agent_connection(
    db: State<'_, Db>,
    id: String,
    name: String,
    transport: String,
    config: String,
) -> Result<AgentConnection, String> {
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
pub async fn delete_agent_connection(db: State<'_, Db>, id: String) -> Result<(), String> {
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
    Delta { delta: String },
    Stop { stop_reason: String },
    Error { message: String },
}

#[tauri::command]
pub async fn send_prompt(
    app: AppHandle,
    db: State<'_, Db>,
    session_id: String,
    content: String,
) -> Result<(), String> {
    let session = fetch_session(&db, &session_id).await?;
    let agent_id = session
        .agent_connection_id
        .ok_or("No agent connection selected for this session")?;
    let agent = fetch_agent_connection(&db, &agent_id).await?;
    let project = fetch_project(&db, &session.project_id).await?;
    let skills = fetch_skills(&db, &session.project_id).await?;

    let context = build_context(&project, &skills);
    let full_content = format!("{}{}", context, content);

    let client = build_acp_client(&agent).await?;
    client.initialize().await.map_err(|e| e.to_string())?;

    let acp_session_id = match session.acp_session_id {
        Some(id) if !id.is_empty() => id,
        _ => {
            let id = client
                .session_new()
                .await
                .map_err(|e| e.to_string())?;
            query("UPDATE sessions SET acp_session_id = ? WHERE id = ?")
                .bind(&id)
                .bind(&session_id)
                .execute(&*db)
                .await
                .map_err(|e| e.to_string())?;
            id
        }
    };

    create_message_internal(&db, &session_id, "user", &content).await?;

    let prompt_result = client
        .prompt(acp_session_id.clone(), full_content)
        .await
        .map_err(|e| e.to_string())?;

    let mut assistant_content = prompt_result.content.unwrap_or_default();

    if !assistant_content.is_empty() {
        app.emit(
            "prompt-update",
            PromptUpdateEvent {
                session_id: session_id.clone(),
                update: PromptUpdate::Delta {
                    delta: assistant_content.clone(),
                },
            },
        )
        .ok();
    }

    loop {
        match client.recv_update().await.map_err(|e| e.to_string())? {
            Some(crate::acp::protocol::SessionUpdate::TextDelta { delta }) => {
                assistant_content.push_str(&delta);
                app.emit(
                    "prompt-update",
                    PromptUpdateEvent {
                        session_id: session_id.clone(),
                        update: PromptUpdate::Delta { delta },
                    },
                )
                .ok();
            }
            Some(crate::acp::protocol::SessionUpdate::Stop { stop_reason }) => {
                app.emit(
                    "prompt-update",
                    PromptUpdateEvent {
                        session_id: session_id.clone(),
                        update: PromptUpdate::Stop { stop_reason },
                    },
                )
                .ok();
                break;
            }
            Some(crate::acp::protocol::SessionUpdate::Error { message }) => {
                app.emit(
                    "prompt-update",
                    PromptUpdateEvent {
                        session_id: session_id.clone(),
                        update: PromptUpdate::Error { message },
                    },
                )
                .ok();
                break;
            }
            Some(_) => {}
            None => break,
        }
    }

    if !assistant_content.is_empty() {
        create_message_internal(&db, &session_id, "assistant", &assistant_content).await?;
    }

    Ok(())
}

fn build_context(project: &Project, skills: &[Skill]) -> String {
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

async fn build_acp_client(agent: &AgentConnection) -> Result<AcpClient, String> {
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
            AcpClient::stdio(command, args)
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
