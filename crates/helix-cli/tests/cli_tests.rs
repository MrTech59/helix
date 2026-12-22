use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use helix_cli::runner::{compose_prompt, execute_command};
use helix_cli::schema::{extract_json_value, validate_against_schema};
use helix_cli::{
    parse_args, CliCommand, OutputFormat, EXIT_AGENT_NOT_FOUND, EXIT_OK,
    EXIT_SCHEMA_VALIDATION_FAILED, EXIT_USAGE_ERROR,
};
use helix_core::auth::seed_preauthorized_device_with_scopes;
use helix_core::db::init_db_at;
use helix_core::service::{self, AcpSessionManager, HeadlessPermissionPolicy};
use helix_server::{build_router, ServerState};
use serde_json::{json, Value};

fn args(items: &[&str]) -> Vec<String> {
    items.iter().map(|s| s.to_string()).collect()
}

fn unique_temp_dir(prefix: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("{}_{}", prefix, uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

/// Write a tiny cross-platform Node.js mock ACP agent script for headless CLI end-to-end tests.
fn write_mock_acp_script(dir: &std::path::Path, reply_text: &str) -> PathBuf {
    let script_path = dir.join("mock_acp_agent.js");
    let escaped = serde_json::to_string(reply_text).unwrap();
    let script = format!(
        r#"
const readline = require('readline');
const rl = readline.createInterface({{ input: process.stdin, crlfDelay: Infinity }});
const REPLY = {escaped};

function send(obj) {{
  process.stdout.write(JSON.stringify(obj) + '\n');
}}

rl.on('line', (line) => {{
  if (!line.trim()) return;
  let msg;
  try {{ msg = JSON.parse(line); }} catch {{ return; }}
  if (msg.method === 'initialize') {{
    send({{
      jsonrpc: '2.0',
      id: msg.id,
      result: {{
        protocolVersion: 1,
        agentCapabilities: {{ loadSession: false }}
      }}
    }});
  }} else if (msg.method === 'session/new') {{
    send({{
      jsonrpc: '2.0',
      id: msg.id,
      result: {{ sessionId: 'mock-acp-sess-1', configOptions: [] }}
    }});
  }} else if (msg.method === 'session/prompt') {{
    send({{
      jsonrpc: '2.0',
      method: 'session/update',
      params: {{
        sessionId: 'mock-acp-sess-1',
        update: {{
          sessionUpdate: 'agent_message_chunk',
          content: {{ type: 'text', text: REPLY }}
        }}
      }}
    }});
    send({{
      jsonrpc: '2.0',
      id: msg.id,
      result: {{ stopReason: 'end_turn' }}
    }});
  }}
}});
"#
    );
    std::fs::write(&script_path, script).unwrap();
    script_path
}

#[test]
fn parses_cli_flags_subcommands_and_errors() {
    let cmd = parse_args(&args(&[
        "-a",
        "codex",
        "-p",
        "Review this diff",
        "--format",
        "ndjson",
        "--permission-policy",
        "read-only",
        "--config",
        "model=gpt-5",
        "--timeout",
        "45",
    ]))
    .unwrap();

    match cmd {
        CliCommand::Run(opts) => {
            assert_eq!(opts.agent.as_deref(), Some("codex"));
            assert_eq!(opts.prompt.as_deref(), Some("Review this diff"));
            assert_eq!(opts.format, OutputFormat::Ndjson);
            assert_eq!(opts.permission_policy, HeadlessPermissionPolicy::ReadOnly);
            assert_eq!(opts.config_overrides.get("model").map(String::as_str), Some("gpt-5"));
            assert_eq!(opts.timeout_secs, 45);
        }
        other => panic!("unexpected command: {other:?}"),
    }

    let agents_cmd = parse_args(&args(&["agents", "--format", "json"])).unwrap();
    assert!(matches!(agents_cmd, CliCommand::Agents(_)));

    let quota_cmd = parse_args(&args(&["quota", "--provider", "claude", "--refresh"])).unwrap();
    assert!(matches!(quota_cmd, CliCommand::Quota(_)));

    let err = parse_args(&args(&["--unknown-flag"])).unwrap_err();
    assert_eq!(err.exit_code, EXIT_USAGE_ERROR);

    let err2 = parse_args(&args(&["--timeout", "0"])).unwrap_err();
    assert_eq!(err2.exit_code, EXIT_USAGE_ERROR);
}

#[test]
fn composes_prompt_with_stdin_and_schema() {
    let schema = json!({
        "type": "object",
        "required": ["ok"]
    });
    let combined = compose_prompt(
        Some("Review this diff"),
        Some("+fn hello() {}"),
        Some(&schema),
    )
    .unwrap();
    assert!(combined.contains("Review this diff"));
    assert!(combined.contains("<stdin>\n+fn hello() {}\n</stdin>"));
    assert!(combined.contains("Return ONLY valid JSON"));

    let err = compose_prompt(None, None, None).unwrap_err();
    assert_eq!(err.exit_code, EXIT_USAGE_ERROR);
}

#[test]
fn extracts_and_validates_json_schema() {
    let fenced = "Here is the result:\n```json\n{\"status\":\"pass\",\"score\":95,\"tags\":[\"ci\"]}\n```";
    let val = extract_json_value(fenced).unwrap();
    let schema = json!({
        "type": "object",
        "required": ["status", "score"],
        "additionalProperties": false,
        "properties": {
            "status": { "type": "string", "enum": ["pass", "fail"] },
            "score": { "type": "integer", "minimum": 0, "maximum": 100 },
            "tags": { "type": "array", "items": { "type": "string" } }
        }
    });
    assert!(validate_against_schema(&val, &schema).is_ok());

    let bad = json!({ "status": "unknown", "score": 150, "extra": true });
    let errs = validate_against_schema(&bad, &schema).unwrap_err();
    assert!(errs.len() >= 3);
}

#[tokio::test]
async fn direct_local_run_streams_ndjson_and_validates_output_schema() {
    let tmp = unique_temp_dir("helix_cli_direct");
    let db_path = tmp.join("helix.db");
    let db = init_db_at(&db_path).await.unwrap();

    let valid_script = write_mock_acp_script(&tmp, r#"{"verdict":"approved","issues":0}"#);
    service::create_agent_connection(
        &db,
        "Mock Codex".to_string(),
        "stdio".to_string(),
        json!({
            "command": "node",
            "args": [valid_script.to_string_lossy()]
        })
        .to_string(),
        None,
    )
    .await
    .unwrap();

    let schema_file = tmp.join("review.schema.json");
    std::fs::write(
        &schema_file,
        json!({
            "type": "object",
            "required": ["verdict", "issues"],
            "properties": {
                "verdict": { "type": "string", "enum": ["approved", "changes_requested"] },
                "issues": { "type": "integer", "minimum": 0 }
            }
        })
        .to_string(),
    )
    .unwrap();

    // 1. NDJSON + stdin + valid --output-schema => EXIT_OK
    let out_buf: Arc<Mutex<Vec<u8>>> = Arc::new(Mutex::new(Vec::new()));
    let cmd = parse_args(&args(&[
        "--db",
        db_path.to_str().unwrap(),
        "-a",
        "Mock Codex",
        "-p",
        "Review diff",
        "--format",
        "ndjson",
        "--output-schema",
        schema_file.to_str().unwrap(),
    ]))
    .unwrap();

    let code = execute_command(cmd, Some("diff --git a/foo b/foo".to_string()), out_buf.clone())
        .await
        .unwrap();
    assert_eq!(code, EXIT_OK);

    let output = String::from_utf8(out_buf.lock().unwrap().clone()).unwrap();
    let lines: Vec<Value> = output
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    assert!(lines.iter().any(|v| v["type"] == "start"));
    assert!(lines.iter().any(|v| v["type"] == "delta"));
    let done = lines.iter().find(|v| v["type"] == "done").unwrap();
    assert_eq!(done["ok"], true);
    assert_eq!(done["structuredOutput"]["verdict"], "approved");

    // 2. Schema mismatch => EXIT_SCHEMA_VALIDATION_FAILED (3)
    let bad_schema = json!({
        "type": "object",
        "required": ["verdict", "nonexistent_required_field"]
    })
    .to_string();
    let cmd_fail = parse_args(&args(&[
        "--db",
        db_path.to_str().unwrap(),
        "-a",
        "Mock Codex",
        "-p",
        "Review diff",
        "--format",
        "json",
        "--output-schema",
        &bad_schema,
    ]))
    .unwrap();
    let err = execute_command(cmd_fail, None, Arc::new(Mutex::new(Vec::new())))
        .await
        .unwrap_err();
    assert_eq!(err.exit_code, EXIT_SCHEMA_VALIDATION_FAILED);

    // 3. Unknown agent => EXIT_AGENT_NOT_FOUND (5)
    let cmd_missing = parse_args(&args(&[
        "--db",
        db_path.to_str().unwrap(),
        "-a",
        "nonexistent-agent",
        "-p",
        "Hello",
    ]))
    .unwrap();
    let err_missing = execute_command(cmd_missing, None, Arc::new(Mutex::new(Vec::new())))
        .await
        .unwrap_err();
    assert_eq!(err_missing.exit_code, EXIT_AGENT_NOT_FOUND);

    let _ = std::fs::remove_dir_all(&tmp);
}

#[tokio::test]
async fn attaches_to_running_helix_server_for_agents_and_run() {
    let tmp = unique_temp_dir("helix_cli_server");
    let db_path = tmp.join("server.db");
    let db = init_db_at(&db_path).await.unwrap();

    let token = "cli-server-token";
    seed_preauthorized_device_with_scopes(
        &db,
        "helix-cli",
        "CLI Device",
        token,
        helix_core::auth::SCOPE_RPC_FULL,
    )
    .await
    .unwrap();

    let script = write_mock_acp_script(&tmp, "Hello from helix-server!");
    service::create_agent_connection(
        &db,
        "Server Mock Agent".to_string(),
        "stdio".to_string(),
        json!({
            "command": "node",
            "args": [script.to_string_lossy()]
        })
        .to_string(),
        None,
    )
    .await
    .unwrap();

    let state = ServerState::with_shared(db, Arc::new(AcpSessionManager::default()));
    let router = build_router(state, None);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });

    let server_url = format!("http://{addr}");

    // 1. `helix-cli agents --server ... --format json`
    let agents_buf: Arc<Mutex<Vec<u8>>> = Arc::new(Mutex::new(Vec::new()));
    let agents_cmd = parse_args(&args(&[
        "agents",
        "--server",
        &server_url,
        "--token",
        token,
        "--format",
        "json",
    ]))
    .unwrap();
    let code = execute_command(agents_cmd, None, agents_buf.clone())
        .await
        .unwrap();
    assert_eq!(code, EXIT_OK);
    let agents_json: Value =
        serde_json::from_slice(&agents_buf.lock().unwrap()).unwrap();
    assert_eq!(agents_json[0]["name"], "Server Mock Agent");

    // 2. `helix-cli --server ... --token ... -p "Ping" --format json`
    let run_buf: Arc<Mutex<Vec<u8>>> = Arc::new(Mutex::new(Vec::new()));
    let run_cmd = parse_args(&args(&[
        "--server",
        &server_url,
        "--token",
        token,
        "-a",
        "Server Mock Agent",
        "-p",
        "Ping",
        "--format",
        "json",
    ]))
    .unwrap();
    let run_code = execute_command(run_cmd, None, run_buf.clone())
        .await
        .unwrap();
    assert_eq!(run_code, EXIT_OK);
    let run_json: Value = serde_json::from_slice(&run_buf.lock().unwrap()).unwrap();
    assert_eq!(run_json["ok"], true);
    assert_eq!(run_json["output"], "Hello from helix-server!");

    server_handle.abort();
    let _ = std::fs::remove_dir_all(&tmp);
}
