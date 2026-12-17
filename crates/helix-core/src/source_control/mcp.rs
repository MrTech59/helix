use std::sync::Arc;

use serde_json::{json, Map, Value};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};

use crate::db::Db;
use crate::secrets::SecretStore;

use super::{
    upsert_session_source_control_link, CreateIssueInput, CreatePullRequestInput, IssueListFilter,
    MergeMethod, PullRequestListFilter, ReviewVerdict, SourceControlManager,
    SourceControlProviderKind,
};

pub struct SourceControlMcpServer {
    pub port: u16,
}

impl SourceControlMcpServer {
    pub async fn start(
        db: Db,
        secret_store: Arc<SecretStore>,
        manager: Arc<SourceControlManager>,
    ) -> Result<Arc<Self>, String> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Failed to bind Source Control MCP server: {}", e))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed to read Source Control MCP addr: {}", e))?
            .port();

        tokio::spawn(async move {
            loop {
                let Ok((stream, _)) = listener.accept().await else {
                    break;
                };
                let db_clone = db.clone();
                let secrets_clone = Arc::clone(&secret_store);
                let mgr_clone = Arc::clone(&manager);
                tokio::spawn(async move {
                    let _ = handle_connection(stream, db_clone, secrets_clone, mgr_clone).await;
                });
            }
        });

        Ok(Arc::new(Self { port }))
    }

    pub fn url(&self) -> String {
        format!("http://127.0.0.1:{}/mcp", self.port)
    }

    pub fn url_for_context(&self, project_id: Option<&str>, session_id: Option<&str>) -> String {
        let mut params = Vec::new();
        if let Some(pid) = project_id.map(str::trim).filter(|s| !s.is_empty()) {
            params.push(format!("project_id={}", pid));
        }
        if let Some(sid) = session_id.map(str::trim).filter(|s| !s.is_empty()) {
            params.push(format!("session_id={}", sid));
        }
        if params.is_empty() {
            self.url()
        } else {
            format!("http://127.0.0.1:{}/mcp?{}", self.port, params.join("&"))
        }
    }
}

fn extract_query_param(target: &str, key: &str) -> Option<String> {
    let (_, query) = target.split_once('?')?;
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k.trim() == key {
                let decoded = v.trim();
                if !decoded.is_empty() {
                    return Some(decoded.to_string());
                }
            }
        }
    }
    None
}

async fn handle_connection(
    mut stream: TcpStream,
    db: Db,
    secret_store: Arc<SecretStore>,
    manager: Arc<SourceControlManager>,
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
    let method = parts[0];
    let target = parts[1];
    let default_project_id = extract_query_param(target, "project_id");
    let default_session_id = extract_query_param(target, "session_id");

    let mut content_length: usize = 0;
    loop {
        let mut line = String::new();
        let n = reader.read_line(&mut line).await.map_err(|e| e.to_string())?;
        if n == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("content-length") {
                content_length = v.trim().parse().unwrap_or(0);
            }
        }
    }

    if method == "OPTIONS" {
        write_http_response(
            reader.into_inner(),
            204,
            "No Content",
            "application/json",
            "",
        )
        .await?;
        return Ok(());
    }

    if method != "POST" {
        write_http_response(
            reader.into_inner(),
            405,
            "Method Not Allowed",
            "application/json",
            r#"{"error":"Method not allowed"}"#,
        )
        .await?;
        return Ok(());
    }

    let mut body = vec![0u8; content_length];
    reader
        .read_exact(&mut body)
        .await
        .map_err(|e| e.to_string())?;
    let stream = reader.into_inner();

    let req: Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            let err_json = json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": { "code": -32700, "message": format!("Parse error: {}", e) }
            })
            .to_string();
            write_http_response(stream, 200, "OK", "application/json", &err_json).await?;
            return Ok(());
        }
    };

    let response = dispatch_jsonrpc(
        &db,
        &secret_store,
        &manager,
        req,
        default_project_id.as_deref(),
        default_session_id.as_deref(),
    )
    .await;

    if let Some(resp) = response {
        let resp_str = resp.to_string();
        write_http_response(stream, 200, "OK", "application/json", &resp_str).await?;
    } else {
        write_http_response(stream, 202, "Accepted", "application/json", "").await?;
    }
    Ok(())
}

async fn write_http_response(
    stream: &mut TcpStream,
    status: u16,
    reason: &str,
    content_type: &str,
    body: &str,
) -> Result<(), String> {
    let header = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: content-type\r\nConnection: close\r\n\r\n",
        status,
        reason,
        content_type,
        body.len()
    );
    stream
        .write_all(header.as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    if !body.is_empty() {
        stream
            .write_all(body.as_bytes())
            .await
            .map_err(|e| e.to_string())?;
    }
    stream.flush().await.map_err(|e| e.to_string())?;
    Ok(())
}

pub fn source_control_tool_definitions() -> Value {
    json!([
        {
            "name": "pr_list",
            "description": "List pull requests for the current project (GitHub or Azure DevOps).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_id": { "type": "string", "description": "Optional project ID (defaults to current project)." },
                    "state": { "type": "string", "enum": ["open", "merged", "closed", "all"] },
                    "involvement": { "type": "string", "enum": ["all", "authored", "review_requested"] },
                    "search": { "type": "string" },
                    "head_branch": { "type": "string" },
                    "limit": { "type": "integer" }
                }
            }
        },
        {
            "name": "pr_get",
            "description": "Get full pull request details including description, reviewers, checks, and comments.",
            "inputSchema": {
                "type": "object",
                "required": ["number"],
                "properties": {
                    "project_id": { "type": "string" },
                    "number": { "type": "integer" }
                }
            }
        },
        {
            "name": "pr_diff",
            "description": "Get the list of changed files and diffs for a pull request.",
            "inputSchema": {
                "type": "object",
                "required": ["number"],
                "properties": {
                    "project_id": { "type": "string" },
                    "number": { "type": "integer" }
                }
            }
        },
        {
            "name": "pr_create",
            "description": "Create a new pull request in the project's repository and optionally link it to the current session.",
            "inputSchema": {
                "type": "object",
                "required": ["title", "head_branch", "base_branch"],
                "properties": {
                    "project_id": { "type": "string" },
                    "title": { "type": "string" },
                    "body": { "type": "string" },
                    "head_branch": { "type": "string" },
                    "base_branch": { "type": "string" },
                    "is_draft": { "type": "boolean" }
                }
            }
        },
        {
            "name": "pr_comment",
            "description": "Post a comment on a pull request (or reply to an existing thread_id).",
            "inputSchema": {
                "type": "object",
                "required": ["number", "body"],
                "properties": {
                    "project_id": { "type": "string" },
                    "number": { "type": "integer" },
                    "body": { "type": "string" },
                    "thread_id": { "type": "string" }
                }
            }
        },
        {
            "name": "pr_review",
            "description": "Submit a review verdict (approve, request_changes, comment) on a pull request.",
            "inputSchema": {
                "type": "object",
                "required": ["number", "verdict"],
                "properties": {
                    "project_id": { "type": "string" },
                    "number": { "type": "integer" },
                    "verdict": { "type": "string", "enum": ["approve", "request_changes", "comment"] },
                    "body": { "type": "string" }
                }
            }
        },
        {
            "name": "pr_merge",
            "description": "Merge / complete a pull request.",
            "inputSchema": {
                "type": "object",
                "required": ["number"],
                "properties": {
                    "project_id": { "type": "string" },
                    "number": { "type": "integer" },
                    "method": { "type": "string", "enum": ["merge", "squash", "rebase"] },
                    "commit_title": { "type": "string" }
                }
            }
        },
        {
            "name": "issue_list",
            "description": "List GitHub issues or Azure DevOps work items for the current project.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_id": { "type": "string" },
                    "state": { "type": "string", "enum": ["open", "closed", "all"] },
                    "involvement": { "type": "string", "enum": ["all", "assigned", "authored"] },
                    "search": { "type": "string" },
                    "labels": { "type": "array", "items": { "type": "string" } },
                    "limit": { "type": "integer" }
                }
            }
        },
        {
            "name": "issue_get",
            "description": "Get full details, comments, workflow states, and linked PRs for an issue or ADO work item.",
            "inputSchema": {
                "type": "object",
                "required": ["key"],
                "properties": {
                    "project_id": { "type": "string" },
                    "key": { "type": "string", "description": "Issue number or work item ID (e.g. '42' or 'AB#1234')." }
                }
            }
        },
        {
            "name": "issue_create",
            "description": "Create a new GitHub issue or Azure DevOps work item.",
            "inputSchema": {
                "type": "object",
                "required": ["title"],
                "properties": {
                    "project_id": { "type": "string" },
                    "title": { "type": "string" },
                    "body": { "type": "string" },
                    "labels": { "type": "array", "items": { "type": "string" } },
                    "work_item_type": { "type": "string", "description": "ADO work item type (e.g. Issue, Bug, Task, User Story)." }
                }
            }
        },
        {
            "name": "issue_comment",
            "description": "Add a comment to a GitHub issue or Azure DevOps work item.",
            "inputSchema": {
                "type": "object",
                "required": ["key", "body"],
                "properties": {
                    "project_id": { "type": "string" },
                    "key": { "type": "string" },
                    "body": { "type": "string" }
                }
            }
        },
        {
            "name": "issue_set_state",
            "description": "Transition an issue or Azure DevOps work item to a new state (e.g. 'open', 'closed', 'Active', 'Resolved').",
            "inputSchema": {
                "type": "object",
                "required": ["key", "state"],
                "properties": {
                    "project_id": { "type": "string" },
                    "key": { "type": "string" },
                    "state": { "type": "string" }
                }
            }
        }
    ])
}

async fn dispatch_jsonrpc(
    db: &Db,
    secret_store: &Arc<SecretStore>,
    manager: &Arc<SourceControlManager>,
    req: Value,
    default_project_id: Option<&str>,
    default_session_id: Option<&str>,
) -> Option<Value> {
    let id = req.get("id").cloned();
    let method = req.get("method").and_then(Value::as_str).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or(Value::Null);

    match method {
        "initialize" => Some(json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": { "tools": {} },
                "serverInfo": {
                    "name": "helix-source-control",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }
        })),
        "notifications/initialized" => None,
        "tools/list" => Some(json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": { "tools": source_control_tool_definitions() }
        })),
        "tools/call" => {
            let tool_name = params.get("name").and_then(Value::as_str).unwrap_or("");
            let args = params
                .get("arguments")
                .and_then(Value::as_object)
                .cloned()
                .unwrap_or_default();

            let result = execute_tool(
                db,
                secret_store,
                manager,
                tool_name,
                &args,
                default_project_id,
                default_session_id,
            )
            .await;

            match result {
                Ok(val) => Some(json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "content": [{
                            "type": "text",
                            "text": serde_json::to_string_pretty(&val).unwrap_or_else(|_| val.to_string())
                        }]
                    }
                })),
                Err(msg) => Some(json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "isError": true,
                        "content": [{ "type": "text", "text": msg }]
                    }
                })),
            }
        }
        _ => id.map(|req_id| {
            json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "error": { "code": -32601, "message": format!("Method not found: {}", method) }
            })
        }),
    }
}

fn resolve_project_id<'a>(
    args: &'a Map<String, Value>,
    default_project_id: Option<&'a str>,
) -> Result<&'a str, String> {
    args.get("project_id")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or(default_project_id)
        .ok_or_else(|| "Missing project_id (pass project_id or run inside a project session)".to_string())
}

async fn execute_tool(
    db: &Db,
    secret_store: &Arc<SecretStore>,
    manager: &Arc<SourceControlManager>,
    tool_name: &str,
    args: &Map<String, Value>,
    default_project_id: Option<&str>,
    default_session_id: Option<&str>,
) -> Result<Value, String> {
    let project_id = resolve_project_id(args, default_project_id)?;

    match tool_name {
        "pr_list" => {
            let filter = PullRequestListFilter {
                state: args.get("state").and_then(Value::as_str).map(str::to_string),
                involvement: args
                    .get("involvement")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                search: args
                    .get("search")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                head_branch: args
                    .get("head_branch")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                limit: args
                    .get("limit")
                    .and_then(Value::as_u64)
                    .map(|n| n as usize),
                page: None,
            };
            let page = manager
                .list_pull_requests(db, secret_store, project_id, &filter)
                .await
                .map_err(|e| e.message)?;
            serde_json::to_value(page).map_err(|e| e.to_string())
        }
        "pr_get" => {
            let number = args
                .get("number")
                .and_then(Value::as_u64)
                .ok_or_else(|| "Missing required integer 'number'".to_string())?;
            let detail = manager
                .get_pull_request(db, secret_store, project_id, number)
                .await
                .map_err(|e| e.message)?;
            serde_json::to_value(detail).map_err(|e| e.to_string())
        }
        "pr_diff" => {
            let number = args
                .get("number")
                .and_then(Value::as_u64)
                .ok_or_else(|| "Missing required integer 'number'".to_string())?;
            let diff = manager
                .get_pull_request_diff(db, secret_store, project_id, number)
                .await
                .map_err(|e| e.message)?;
            serde_json::to_value(diff).map_err(|e| e.to_string())
        }
        "pr_create" => {
            let title = args
                .get("title")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing 'title'".to_string())?;
            let head_branch = args
                .get("head_branch")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing 'head_branch'".to_string())?;
            let base_branch = args
                .get("base_branch")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing 'base_branch'".to_string())?;
            let body = args.get("body").and_then(Value::as_str).unwrap_or("");
            let is_draft = args.get("is_draft").and_then(Value::as_bool);
            let input = CreatePullRequestInput {
                title: title.to_string(),
                body: body.to_string(),
                head_branch: head_branch.to_string(),
                base_branch: base_branch.to_string(),
                is_draft,
            };
            let pr = manager
                .create_pull_request(db, secret_store, project_id, &input)
                .await
                .map_err(|e| e.message)?;

            if let Some(sid) = default_session_id {
                if let Ok(binding) = manager.resolve_project_binding(db, project_id).await {
                    if let Ok(provider) = SourceControlProviderKind::parse(&binding.provider) {
                        let _ = upsert_session_source_control_link(
                            db,
                            sid,
                            "pull_request",
                            provider,
                            &binding.host,
                            &binding.repo_path,
                            &pr.number.to_string(),
                            &pr.title,
                            &pr.url,
                            &pr.state,
                            "agent",
                        )
                        .await;
                    }
                }
            }
            serde_json::to_value(pr).map_err(|e| e.to_string())
        }
        "pr_comment" => {
            let number = args
                .get("number")
                .and_then(Value::as_u64)
                .ok_or_else(|| "Missing 'number'".to_string())?;
            let body = args
                .get("body")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing 'body'".to_string())?;
            let thread_id = args.get("thread_id").and_then(Value::as_str);
            let comment = manager
                .comment_on_pull_request(db, secret_store, project_id, number, body, thread_id)
                .await
                .map_err(|e| e.message)?;
            serde_json::to_value(comment).map_err(|e| e.to_string())
        }
        "pr_review" => {
            let number = args
                .get("number")
                .and_then(Value::as_u64)
                .ok_or_else(|| "Missing 'number'".to_string())?;
            let verdict_raw = args
                .get("verdict")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing 'verdict'".to_string())?;
            let verdict = ReviewVerdict::parse(verdict_raw)?;
            let body = args.get("body").and_then(Value::as_str);
            manager
                .submit_review(db, secret_store, project_id, number, verdict, body)
                .await
                .map_err(|e| e.message)?;
            Ok(json!({ "ok": true }))
        }
        "pr_merge" => {
            let number = args
                .get("number")
                .and_then(Value::as_u64)
                .ok_or_else(|| "Missing 'number'".to_string())?;
            let method = MergeMethod::parse(args.get("method").and_then(Value::as_str));
            let commit_title = args.get("commit_title").and_then(Value::as_str);
            manager
                .merge_pull_request(db, secret_store, project_id, number, method, commit_title)
                .await
                .map_err(|e| e.message)?;
            Ok(json!({ "ok": true }))
        }
        "issue_list" => {
            let labels = args.get("labels").and_then(Value::as_array).map(|arr| {
                arr.iter()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect()
            });
            let filter = IssueListFilter {
                state: args.get("state").and_then(Value::as_str).map(str::to_string),
                involvement: args
                    .get("involvement")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                search: args
                    .get("search")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                labels,
                limit: args
                    .get("limit")
                    .and_then(Value::as_u64)
                    .map(|n| n as usize),
                page: None,
            };
            let page = manager
                .list_issues(db, secret_store, project_id, &filter)
                .await
                .map_err(|e| e.message)?;
            serde_json::to_value(page).map_err(|e| e.to_string())
        }
        "issue_get" => {
            let key = args
                .get("key")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing 'key'".to_string())?;
            let detail = manager
                .get_issue(db, secret_store, project_id, key)
                .await
                .map_err(|e| e.message)?;
            serde_json::to_value(detail).map_err(|e| e.to_string())
        }
        "issue_create" => {
            let title = args
                .get("title")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing 'title'".to_string())?;
            let body = args.get("body").and_then(Value::as_str).unwrap_or("");
            let labels = args.get("labels").and_then(Value::as_array).map(|arr| {
                arr.iter()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect()
            });
            let work_item_type = args
                .get("work_item_type")
                .and_then(Value::as_str)
                .map(str::to_string);
            let input = CreateIssueInput {
                title: title.to_string(),
                body: body.to_string(),
                labels,
                work_item_type,
            };
            let issue = manager
                .create_issue(db, secret_store, project_id, &input)
                .await
                .map_err(|e| e.message)?;
            serde_json::to_value(issue).map_err(|e| e.to_string())
        }
        "issue_comment" => {
            let key = args
                .get("key")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing 'key'".to_string())?;
            let body = args
                .get("body")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing 'body'".to_string())?;
            let comment = manager
                .comment_on_issue(db, secret_store, project_id, key, body)
                .await
                .map_err(|e| e.message)?;
            serde_json::to_value(comment).map_err(|e| e.to_string())
        }
        "issue_set_state" => {
            let key = args
                .get("key")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing 'key'".to_string())?;
            let state = args
                .get("state")
                .and_then(Value::as_str)
                .ok_or_else(|| "Missing 'state'".to_string())?;
            manager
                .update_issue_state(db, secret_store, project_id, key, state)
                .await
                .map_err(|e| e.message)?;
            Ok(json!({ "ok": true }))
        }
        other => Err(format!("Unknown source control tool '{}'", other)),
    }
}
