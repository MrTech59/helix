use std::sync::Arc;

use chrono::Utc;
use serde_json::{json, Value};
use sqlx::query;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Mutex as TokioMutex;

use crate::db::Db;
use crate::events::EventSink;

use super::{
    add_teamwork_note, emit_task_updated, get_teamwork_run, get_teamwork_task,
    list_teamwork_notes, list_teamwork_tasks, upsert_teamwork_tasks, UpsertTeamworkTaskInput,
};

#[derive(Debug, Clone)]
enum McpCaller {
    Planner { run_id: String },
    Worker { run_id: String, task_id: String },
}

pub struct TeamworkMcpServer {
    pub port: u16,
    event_sink: Arc<TokioMutex<Option<Arc<dyn EventSink>>>>,
}

impl TeamworkMcpServer {
    pub async fn start(db: Db) -> Result<Arc<Self>, String> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Failed to bind Teamwork MCP server: {}", e))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed to read Teamwork MCP addr: {}", e))?
            .port();
        let event_sink: Arc<TokioMutex<Option<Arc<dyn EventSink>>>> =
            Arc::new(TokioMutex::new(None));
        let sink_clone = Arc::clone(&event_sink);

        tokio::spawn(async move {
            loop {
                let Ok((stream, _)) = listener.accept().await else {
                    break;
                };
                let db_clone = db.clone();
                let sink_ref = Arc::clone(&sink_clone);
                tokio::spawn(async move {
                    let _ = handle_connection(stream, db_clone, sink_ref).await;
                });
            }
        });

        Ok(Arc::new(Self { port, event_sink }))
    }

    pub async fn set_event_sink(&self, sink: Option<Arc<dyn EventSink>>) {
        *self.event_sink.lock().await = sink;
    }

    pub fn url_for_planner(&self, run_id: &str) -> String {
        format!("http://127.0.0.1:{}/mcp/run/{}/planner", self.port, run_id)
    }

    pub fn url_for_worker(&self, run_id: &str, task_id: &str) -> String {
        format!(
            "http://127.0.0.1:{}/mcp/run/{}/task/{}",
            self.port, run_id, task_id
        )
    }
}

fn parse_caller_from_path(path: &str) -> Option<McpCaller> {
    let clean = path.split('?').next().unwrap_or(path);
    let rest = clean.strip_prefix("/mcp/run/")?;
    let mut parts = rest.split('/');
    let run_id = parts.next()?.trim();
    if run_id.is_empty() {
        return None;
    }
    match parts.next() {
        Some("planner") => Some(McpCaller::Planner {
            run_id: run_id.to_string(),
        }),
        Some("task") => {
            let task_id = parts.next()?.trim();
            if task_id.is_empty() {
                None
            } else {
                Some(McpCaller::Worker {
                    run_id: run_id.to_string(),
                    task_id: task_id.to_string(),
                })
            }
        }
        _ => None,
    }
}

async fn handle_connection(
    mut stream: TcpStream,
    db: Db,
    sink_ref: Arc<TokioMutex<Option<Arc<dyn EventSink>>>>,
) -> Result<(), String> {
    let mut reader = BufReader::new(&mut stream);
    let mut request_line = String::new();
    reader
        .read_line(&mut request_line)
        .await
        .map_err(|e| e.to_string())?;
    let parts: Vec<&str> = request_line.split_whitespace().collect();
    if parts.len() < 2 {
        return Ok(());
    }
    let path = parts[1].to_string();

    let mut content_length: usize = 0;
    loop {
        let mut header_line = String::new();
        let n = reader
            .read_line(&mut header_line)
            .await
            .map_err(|e| e.to_string())?;
        if n == 0 || header_line.trim().is_empty() {
            break;
        }
        if let Some((name, val)) = header_line.split_once(':') {
            if name.trim().eq_ignore_ascii_case("content-length") {
                content_length = val.trim().parse::<usize>().unwrap_or(0);
            }
        }
    }

    let mut body = vec![0u8; content_length];
    if content_length > 0 {
        reader
            .read_exact(&mut body)
            .await
            .map_err(|e| e.to_string())?;
    }

    let sink_opt = sink_ref.lock().await.clone();
    let caller = parse_caller_from_path(&path);
    let response_json = handle_jsonrpc(&db, sink_opt.as_ref(), caller, &body).await;
    let resp_bytes = response_json.as_bytes();
    let http_resp = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        resp_bytes.len()
    );
    stream
        .write_all(http_resp.as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    stream
        .write_all(resp_bytes)
        .await
        .map_err(|e| e.to_string())?;
    stream.flush().await.map_err(|e| e.to_string())?;
    Ok(())
}

async fn handle_jsonrpc(
    db: &Db,
    sink: Option<&Arc<dyn EventSink>>,
    caller: Option<McpCaller>,
    body: &[u8],
) -> String {
    let Ok(req) = serde_json::from_slice::<Value>(body) else {
        return json!({
            "jsonrpc": "2.0",
            "id": Value::Null,
            "error": { "code": -32700, "message": "Parse error" }
        })
        .to_string();
    };

    let id = req.get("id").cloned().unwrap_or(Value::Null);
    let method = req.get("method").and_then(|m| m.as_str()).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or(Value::Null);

    match method {
        "initialize" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "helix-teamwork", "version": "0.1.0" }
            }
        })
        .to_string(),
        "notifications/initialized" => json!({ "jsonrpc": "2.0", "id": id, "result": {} }).to_string(),
        "tools/list" => {
            let is_planner = matches!(caller, Some(McpCaller::Planner { .. }) | None);
            let mut tools = vec![
                json!({
                    "name": "teamwork_get_board",
                    "description": "Read the shared teamwork task board: goal, task statuses, dependencies, worktree branches, summaries, and recent handoff notes.",
                    "inputSchema": {
                        "type": "object",
                        "properties": {}
                    }
                }),
                json!({
                    "name": "teamwork_post_note",
                    "description": "Post a shared handoff, finding, rework_request, or question note to the teamwork board for other agents and the user.",
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "kind": { "type": "string", "enum": ["handoff", "finding", "rework_request", "question", "status"] },
                            "content": { "type": "string" }
                        },
                        "required": ["content"]
                    }
                }),
            ];

            if is_planner {
                tools.push(json!({
                    "name": "teamwork_upsert_tasks",
                    "description": "Create or update tasks on the shared teamwork board. Validates that dependencies form a valid DAG.",
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "tasks": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "taskKey": { "type": "string", "description": "Short key like T1, T2" },
                                        "title": { "type": "string" },
                                        "description": { "type": "string" },
                                        "acceptanceCriteria": { "type": "string" },
                                        "assignedRole": { "type": "string", "description": "implementer, tester, reviewer, or custom role" },
                                        "dependsOn": { "type": "array", "items": { "type": "string" } },
                                        "useWorktree": { "type": "boolean", "description": "True if this task should run in an isolated git worktree" }
                                    },
                                    "required": ["taskKey", "title", "assignedRole"]
                                }
                            }
                        },
                        "required": ["tasks"]
                    }
                }));
            }

            if !is_planner {
                tools.push(json!({
                    "name": "teamwork_update_task_progress",
                    "description": "Post a concise progress update for your currently assigned task.",
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "message": { "type": "string" }
                        },
                        "required": ["message"]
                    }
                }));
                tools.push(json!({
                    "name": "teamwork_report_task_result",
                    "description": "Report the final outcome of your assigned task: completed, needs_rework (with targetTaskKey and feedback), or failed.",
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "outcome": { "type": "string", "enum": ["completed", "needs_rework", "failed"] },
                            "summary": { "type": "string" },
                            "targetTaskKey": { "type": "string", "description": "Upstream task key (e.g. T1) to send back for rework when outcome is needs_rework" },
                            "feedback": { "type": "string", "description": "Actionable rework instructions or failure reason" }
                        },
                        "required": ["outcome", "summary"]
                    }
                }));
            }

            json!({
                "jsonrpc": "2.0",
                "id": id,
                "result": { "tools": tools }
            })
            .to_string()
        }
        "tools/call" => {
            let Some(caller) = caller else {
                return json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "error": { "code": -32602, "message": "Invalid teamwork MCP scope URL" }
                })
                .to_string();
            };

            let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or(json!({}));
            let res = handle_tool_call(db, sink, &caller, name, &args).await;
            match res {
                Ok(text) => json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "content": [{ "type": "text", "text": text }]
                    }
                })
                .to_string(),
                Err(err) => json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "isError": true,
                        "content": [{ "type": "text", "text": err }]
                    }
                })
                .to_string(),
            }
        }
        _ => json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": { "code": -32601, "message": format!("Method not found: {}", method) }
        })
        .to_string(),
    }
}

async fn handle_tool_call(
    db: &Db,
    sink: Option<&Arc<dyn EventSink>>,
    caller: &McpCaller,
    name: &str,
    args: &Value,
) -> Result<String, String> {
    let run_id = match caller {
        McpCaller::Planner { run_id } => run_id.as_str(),
        McpCaller::Worker { run_id, .. } => run_id.as_str(),
    };

    match name {
        "teamwork_get_board" => {
            let run = get_teamwork_run(db, run_id).await?;
            let tasks = list_teamwork_tasks(db, run_id).await?;
            let notes = list_teamwork_notes(db, run_id).await?;
            let recent_notes: Vec<_> = notes.into_iter().rev().take(20).collect();
            Ok(serde_json::to_string_pretty(&json!({
                "runId": run.id,
                "goal": run.goal_prompt,
                "status": run.status,
                "tasks": tasks,
                "recentNotes": recent_notes,
            }))
            .map_err(|e| e.to_string())?)
        }
        "teamwork_upsert_tasks" => {
            if !matches!(caller, McpCaller::Planner { .. }) {
                return Err("Only the Planner may upsert tasks".to_string());
            }
            let tasks_val = args
                .get("tasks")
                .cloned()
                .ok_or_else(|| "Missing 'tasks' array".to_string())?;
            let inputs: Vec<UpsertTeamworkTaskInput> =
                serde_json::from_value(tasks_val).map_err(|e| format!("Invalid tasks: {}", e))?;
            let saved = upsert_teamwork_tasks(db, sink, run_id.to_string(), inputs).await?;
            Ok(serde_json::to_string_pretty(&json!({
                "ok": true,
                "taskCount": saved.len(),
                "tasks": saved.iter().map(|t| json!({
                    "id": t.id,
                    "taskKey": t.task_key,
                    "title": t.title,
                    "assignedRole": t.assigned_role,
                    "useWorktree": t.use_worktree,
                    "status": t.status,
                })).collect::<Vec<_>>(),
            }))
            .map_err(|e| e.to_string())?)
        }
        "teamwork_post_note" => {
            let kind = args
                .get("kind")
                .and_then(|v| v.as_str())
                .unwrap_or("handoff")
                .to_string();
            let content = args
                .get("content")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let (task_id, author_role, author_label) = match caller {
                McpCaller::Planner { .. } => {
                    (None, "planner".to_string(), "Planner".to_string())
                }
                McpCaller::Worker { task_id, .. } => {
                    let task = get_teamwork_task(db, task_id).await?;
                    (
                        Some(task.id.clone()),
                        task.assigned_role.clone(),
                        format!("{} ({})", task.assigned_role, task.task_key),
                    )
                }
            };
            let note = add_teamwork_note(
                db,
                sink,
                run_id.to_string(),
                task_id,
                author_role,
                author_label,
                kind,
                content,
            )
            .await?;
            Ok(json!({ "ok": true, "noteId": note.id }).to_string())
        }
        "teamwork_update_task_progress" => {
            let McpCaller::Worker { task_id, .. } = caller else {
                return Err("Only workers can update task progress".to_string());
            };
            let msg = args
                .get("message")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if msg.is_empty() {
                return Err("Progress message cannot be empty".to_string());
            }
            let task = get_teamwork_task(db, task_id).await?;
            add_teamwork_note(
                db,
                sink,
                run_id.to_string(),
                Some(task.id.clone()),
                task.assigned_role.clone(),
                format!("{} ({})", task.assigned_role, task.task_key),
                "status".to_string(),
                msg,
            )
            .await?;
            Ok(json!({ "ok": true }).to_string())
        }
        "teamwork_report_task_result" => {
            let McpCaller::Worker { task_id, .. } = caller else {
                return Err("Only workers can report task results".to_string());
            };
            let outcome = args
                .get("outcome")
                .and_then(|v| v.as_str())
                .unwrap_or("completed")
                .trim()
                .to_lowercase();
            let summary = args
                .get("summary")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let target_key = args
                .get("targetTaskKey")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let feedback = args
                .get("feedback")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());

            let status = match outcome.as_str() {
                "completed" => "completed",
                "needs_rework" => "needs_rework",
                "failed" => "failed",
                other => {
                    return Err(format!(
                        "Invalid outcome '{}'; expected completed, needs_rework, or failed",
                        other
                    ))
                }
            };

            let encoded_feedback = if status == "needs_rework" {
                Some(
                    json!({
                        "targetTaskKey": target_key,
                        "feedback": feedback.clone().unwrap_or_else(|| summary.clone()),
                    })
                    .to_string(),
                )
            } else {
                feedback.clone()
            };

            let now = Utc::now();
            query(
                "UPDATE teamwork_tasks SET status = ?, result_summary = ?, rework_feedback = ?, updated_at = ? WHERE id = ?",
            )
            .bind(status)
            .bind(&summary)
            .bind(&encoded_feedback)
            .bind(&now)
            .bind(task_id)
            .execute(db)
            .await
            .map_err(|e| e.to_string())?;

            let updated = get_teamwork_task(db, task_id).await?;
            emit_task_updated(sink, &updated);
            Ok(json!({ "ok": true, "status": status }).to_string())
        }
        other => Err(format!("Unknown tool '{}'", other)),
    }
}
