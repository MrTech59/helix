use serde_json::{json, Value};
use tokio::net::TcpListener;

use helix_core::db::init_memory_db;
use helix_server::{build_router, ServerState};

async fn start_test_server() -> (String, std::sync::Arc<ServerState>) {
    let db = init_memory_db().await.expect("init memory db");
    let state = ServerState::new(db);
    let router = build_router(state.clone(), None);
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    (format!("http://{}", addr), state)
}

#[tokio::test]
async fn teamwork_presets_and_board_rpc_roundtrip() {
    let (base_url, state) = start_test_server().await;
    let client = reqwest::Client::new();

    let code = state.auth.generate_pairing_code().await.code;
    let pair_resp: Value = client
        .post(format!("{}/api/auth/pair", base_url))
        .json(&json!({
            "code": code,
            "deviceId": "dev-1",
            "deviceName": "Desktop"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let token = pair_resp["token"].as_str().unwrap().to_string();

    let rpc = |cmd: &str, body: Value| {
        client
            .post(format!("{}/api/rpc/{}", base_url, cmd))
            .header("Authorization", format!("Bearer {}", token))
            .header("X-Helix-Device-Id", "dev-1")
            .json(&body)
    };

    let preset: Value = rpc(
        "create_team_preset",
        json!({
            "input": {
                "name": "RPC Team",
                "description": "Test preset",
                "roles": [
                    { "role": "planner", "label": "Planner", "instructions": "Plan" },
                    { "role": "implementer", "label": "Implementer", "instructions": "Build" }
                ],
                "maxParallelWorkers": 3,
                "maxRetries": 2,
                "autoRunPlan": false,
                "autoApproveWorkers": false,
                "isDefault": true
            }
        }),
    )
    .send()
    .await
    .unwrap()
    .json()
    .await
    .unwrap();
    assert_eq!(preset["name"], "RPC Team");

    let list: Value = rpc("list_team_presets", json!({}))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(list.as_array().unwrap().len(), 1);

    let del_res = rpc("delete_team_preset", json!({ "id": preset["id"] }))
        .send()
        .await
        .unwrap();
    assert!(del_res.status().is_success());

    // Blank description should return an error
    let blank_gen = rpc(
        "generate_team_preset",
        json!({ "input": { "description": "   " } }),
    )
    .send()
    .await
    .unwrap();
    assert!(!blank_gen.status().is_success());

    // Non-blank description with no configured agent should return an informative error
    let no_agent_gen = rpc(
        "generate_team_preset",
        json!({ "input": { "description": "Build a 2D game" } }),
    )
    .send()
    .await
    .unwrap();
    assert!(!no_agent_gen.status().is_success());

    // refine_teamwork_plan rejects blank feedback or missing run
    let blank_refine = rpc(
        "refine_teamwork_plan",
        json!({ "runId": "missing-run", "feedback": "   " }),
    )
    .send()
    .await
    .unwrap();
    assert!(!blank_refine.status().is_success());

    let missing_refine = rpc(
        "refine_teamwork_plan",
        json!({ "runId": "missing-run", "feedback": "Split T2" }),
    )
    .send()
    .await
    .unwrap();
    assert!(!missing_refine.status().is_success());
}
