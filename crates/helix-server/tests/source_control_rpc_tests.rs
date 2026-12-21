use std::sync::Arc;

use serde_json::{json, Value};
use tokio::net::TcpListener;

use helix_core::db::{init_memory_db, Db};
use helix_core::secrets::{SecretKeySource, SecretStore};
use helix_core::service::{create_project, create_session, AcpSessionManager};
use helix_core::source_control::{
    upsert_session_source_control_link, SourceControlProviderKind,
};
use helix_server::{build_router, ServerState};

async fn start_test_server() -> (String, String, Db) {
    let db = init_memory_db().await.expect("init memory db");
    let store = Arc::new(SecretStore::with_master_key(
        [7u8; 32],
        SecretKeySource::Ephemeral,
    ));
    let acp_manager = Arc::new(AcpSessionManager::with_secret_store(store));
    let state = ServerState::with_shared(db.clone(), acp_manager);
    let code = state.auth.generate_pairing_code().await.code;

    let router = build_router(state, None);
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });

    let base_url = format!("http://{}", addr);
    let client = reqwest::Client::new();
    let pair_resp: Value = client
        .post(format!("{}/api/auth/pair", base_url))
        .json(&json!({
            "code": code,
            "deviceId": "sc-test-device",
            "deviceName": "SourceControlTest"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let token = pair_resp["token"].as_str().unwrap().to_string();
    (base_url, token, db)
}

async fn rpc_raw(
    client: &reqwest::Client,
    base_url: &str,
    token: &str,
    cmd: &str,
    args: Value,
) -> (reqwest::StatusCode, Value) {
    let resp = client
        .post(format!("{}/api/rpc/{}", base_url, cmd))
        .header("Authorization", format!("Bearer {}", token))
        .header("X-Helix-Device-Id", "sc-test-device")
        .json(&args)
        .send()
        .await
        .unwrap();
    let status = resp.status();
    let body: Value = resp.json().await.unwrap_or(Value::Null);
    (status, body)
}

#[tokio::test]
async fn source_control_pr_rpc_endpoints_dispatch_and_validate_args() {
    let (base_url, token, db) = start_test_server().await;
    let client = reqwest::Client::new();

    let project = create_project(
        &db,
        "Helix Test".into(),
        "".into(),
        "".into(),
        "".into(),
        None,
        None,
        None,
    )
    .await
    .unwrap();
    let session = create_session(&db, Some(project.id.clone()), "PR #5 Work".into(), None)
        .await
        .unwrap();
    upsert_session_source_control_link(
        &db,
        &session.id,
        "pull_request",
        SourceControlProviderKind::Github,
        "github.com",
        "toolsmith-dev/helix",
        "5",
        "Feat/voice live controller",
        "https://github.com/toolsmith-dev/helix/pull/5",
        "open",
        "manual",
    )
    .await
    .unwrap();

    // list_sessions_for_pull_request returns linked session
    let (status, body) = rpc_raw(
        &client,
        &base_url,
        &token,
        "list_sessions_for_pull_request",
        json!({ "projectId": project.id, "number": 5 }),
    )
    .await;
    assert!(status.is_success(), "unexpected status {}: {}", status, body);
    let sessions = body.as_array().expect("sessions array");
    assert_eq!(sessions.len(), 1);
    assert_eq!(sessions[0]["id"], session.id);

    // list_all_pull_requests exposes unlinkedProjects for project without repo binding
    let (status, body) = rpc_raw(
        &client,
        &base_url,
        &token,
        "list_all_pull_requests",
        json!({ "filter": { "state": "open" } }),
    )
    .await;
    assert!(status.is_success(), "unexpected status {}: {}", status, body);
    assert_eq!(body["configuredProjectCount"], 0);
    let unlinked = body["unlinkedProjects"].as_array().expect("unlinkedProjects");
    assert_eq!(unlinked.len(), 1);
    assert_eq!(unlinked[0]["projectId"], project.id);

    // resolve_pull_request_thread validates required args (camelCase)
    let (status, body) = rpc_raw(
        &client,
        &base_url,
        &token,
        "resolve_pull_request_thread",
        json!({ "projectId": project.id, "number": 5, "threadId": "PRRT_1" }),
    )
    .await;
    assert!(!status.is_success());
    assert!(body["error"].as_str().unwrap_or("").contains("resolved"));

    // Valid arg shape reaches source_control binding check (fails cleanly with no working dir)
    let (status, body) = rpc_raw(
        &client,
        &base_url,
        &token,
        "resolve_pull_request_thread",
        json!({ "projectId": project.id, "number": 5, "threadId": "PRRT_1", "resolved": true }),
    )
    .await;
    assert!(!status.is_success());
    assert!(
        body["error"]
            .as_str()
            .unwrap_or("")
            .contains("working directory"),
        "expected binding/working-dir error, got: {}",
        body
    );

    // set_pull_request_draft validates isDraft boolean arg
    let (status, body) = rpc_raw(
        &client,
        &base_url,
        &token,
        "set_pull_request_draft",
        json!({ "projectId": project.id, "number": 5 }),
    )
    .await;
    assert!(!status.is_success());
    assert!(body["error"].as_str().unwrap_or("").contains("isDraft"));

    // update_pull_request_state validates state arg
    let (status, body) = rpc_raw(
        &client,
        &base_url,
        &token,
        "update_pull_request_state",
        json!({ "projectId": project.id, "number": 5 }),
    )
    .await;
    assert!(!status.is_success());
    assert!(body["error"].as_str().unwrap_or("").contains("state"));
}
