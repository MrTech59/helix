use std::sync::Arc;

use chrono::{Duration as ChronoDuration, Utc};
use helix_core::auth::seed_preauthorized_device_with_scopes;
use helix_core::db::init_memory_db;
use helix_core::service::{self, AcpSessionManager, PendingPermission};
use helix_server::{build_router, ServerState};
use serde_json::{json, Value};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

async fn rpc_call(
    client: &reqwest::Client,
    base: &str,
    token: &str,
    command: &str,
    args: Value,
) -> Value {
    let resp = client
        .post(format!("{base}/api/rpc/{command}"))
        .bearer_auth(token)
        .header("X-Helix-Device-Id", "test-dev")
        .json(&args)
        .send()
        .await
        .unwrap();
    let status = resp.status();
    let text = resp.text().await.unwrap();
    assert!(
        status.is_success(),
        "RPC {command} failed ({status}): {text}"
    );
    serde_json::from_str(&text).unwrap_or(Value::Null)
}

#[tokio::test]
async fn rpc_notifications_inbox_snooze_and_inline_resolution_end_to_end() {
    let db = init_memory_db().await.unwrap();
    let token = "test-phase2-rpc-token";
    seed_preauthorized_device_with_scopes(
        &db,
        "test-dev",
        "Test Device",
        token,
        helix_core::auth::SCOPE_RPC_FULL,
    )
    .await
    .unwrap();

    let proj = service::create_project(
        &db,
        "Inbox RPC Project".to_string(),
        String::new(),
        String::new(),
        String::new(),
        None,
        None,
        None,
    )
    .await
    .unwrap();
    let sess = service::create_session(
        &db,
        Some(proj.id.clone()),
        "RPC Session".to_string(),
        None,
    )
    .await
    .unwrap();

    let acp = Arc::new(AcpSessionManager::default());
    let (perm_tx, perm_rx) = oneshot::channel();
    acp.pending_permissions.lock().await.insert(
        "rpc-perm-1".to_string(),
        PendingPermission {
            session_id: sess.id.clone(),
            project_id: Some(proj.id.clone()),
            tool_name: "write_file".to_string(),
            event_payload: json!({
                "requestId": "rpc-perm-1",
                "sessionId": sess.id,
                "title": "Write config.toml",
                "toolName": "write_file",
                "options": [
                    { "optionId": "allow_once_opt", "name": "Allow once", "kind": "allow_once" },
                    { "optionId": "deny_opt", "name": "Deny", "kind": "reject_once" }
                ]
            }),
            tx: perm_tx,
        },
    );

    let state = ServerState::with_shared(db, Arc::clone(&acp));
    let router = build_router(state, None);
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });

    let client = reqwest::Client::new();
    let base = format!("http://{addr}");

    // 1. Create action_needed notification
    let created = rpc_call(
        &client,
        &base,
        token,
        "create_notification",
        json!({
            "input": {
                "projectId": proj.id,
                "sessionId": sess.id,
                "urgency": "action_needed",
                "title": "Review PR draft",
                "body": "Please check the changelog section"
            }
        }),
    )
    .await;
    let notif_id = created["id"].as_str().unwrap().to_string();
    assert_eq!(created["urgency"], "action_needed");

    // 2. List notifications & get inbox summary
    let listed = rpc_call(
        &client,
        &base,
        token,
        "list_notifications",
        json!({ "filter": { "unreadOnly": true } }),
    )
    .await;
    assert_eq!(listed.as_array().unwrap().len(), 1);

    let inbox = rpc_call(&client, &base, token, "get_inbox_summary", json!({})).await;
    assert_eq!(inbox["actionNeededCount"], 2); // pending permission + action_needed notification
    assert_eq!(inbox["unreadNotificationsCount"], 1);

    // 3. Resolve permission inline via resolve_permission_action
    rpc_call(
        &client,
        &base,
        token,
        "resolve_permission_action",
        json!({ "requestId": "rpc-perm-1", "decision": "allow_once" }),
    )
    .await;
    assert_eq!(perm_rx.await.unwrap().as_deref(), Some("allow_once_opt"));

    // 4. Snooze session -> action_needed notification hidden
    let snoozed_until = (Utc::now() + ChronoDuration::hours(1)).to_rfc3339();
    let snoozed = rpc_call(
        &client,
        &base,
        token,
        "snooze_session",
        json!({ "sessionId": sess.id, "snoozedUntil": snoozed_until }),
    )
    .await;
    assert!(snoozed["snoozed_until"].is_string());

    let inbox_snoozed = rpc_call(&client, &base, token, "get_inbox_summary", json!({})).await;
    assert_eq!(inbox_snoozed["actionNeededCount"], 0);
    assert_eq!(inbox_snoozed["snoozedSessionsCount"], 1);

    // 5. Unsnooze session -> notification resurfaces
    let unsnoozed = rpc_call(
        &client,
        &base,
        token,
        "unsnooze_session",
        json!({ "sessionId": sess.id }),
    )
    .await;
    assert!(unsnoozed["snoozed_until"].is_null());

    let action_items = rpc_call(
        &client,
        &base,
        token,
        "list_action_needed_items",
        json!({ "projectId": proj.id }),
    )
    .await;
    assert_eq!(action_items.as_array().unwrap().len(), 1);

    // 6. Mark read + dismiss notification
    let read_notif = rpc_call(
        &client,
        &base,
        token,
        "mark_notification_read",
        json!({ "id": notif_id }),
    )
    .await;
    assert!(read_notif["readAt"].is_string());

    let dismissed_notif = rpc_call(
        &client,
        &base,
        token,
        "dismiss_notification",
        json!({ "id": notif_id }),
    )
    .await;
    assert!(dismissed_notif["dismissedAt"].is_string());

    let inbox_final = rpc_call(&client, &base, token, "get_inbox_summary", json!({})).await;
    assert_eq!(inbox_final["actionNeededCount"], 0);
    assert_eq!(inbox_final["unreadNotificationsCount"], 0);

    server.abort();
}
