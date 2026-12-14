use std::sync::Arc;

use serde_json::{json, Value};
use tokio::net::TcpListener;

use helix_core::db::init_memory_db;
use helix_core::secrets::{SecretKeySource, SecretStore};
use helix_core::service::AcpSessionManager;
use helix_server::{build_router, ServerState};

async fn start_test_server() -> (String, String) {
    let db = init_memory_db().await.expect("init memory db");
    let store = Arc::new(SecretStore::with_master_key(
        [42u8; 32],
        SecretKeySource::Ephemeral,
    ));
    let acp_manager = Arc::new(AcpSessionManager::with_secret_store(store));
    let state = ServerState::with_shared(db, acp_manager);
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
            "deviceId": "test-device",
            "deviceName": "Test"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let token = pair_resp["token"].as_str().unwrap().to_string();
    (base_url, token)
}

async fn rpc(client: &reqwest::Client, base_url: &str, token: &str, cmd: &str, args: Value) -> Value {
    let resp = client
        .post(format!("{}/api/rpc/{}", base_url, cmd))
        .header("Authorization", format!("Bearer {}", token))
        .header("X-Helix-Device-Id", "test-device")
        .json(&args)
        .send()
        .await
        .unwrap();
    assert!(resp.status().is_success(), "RPC {} failed: {}", cmd, resp.status());
    resp.json().await.unwrap()
}

#[tokio::test]
async fn secrets_rpc_never_exposes_plaintext() {
    let (base_url, token) = start_test_server().await;
    let client = reqwest::Client::new();

    let info = rpc(&client, &base_url, &token, "get_secret_store_info", json!({})).await;
    assert_eq!(info["backend"], "ephemeral");

    let created = rpc(
        &client,
        &base_url,
        &token,
        "create_secret",
        json!({
            "name": "hermes-api-key",
            "value": "super-secret-xyz",
            "description": "Hermes gateway token"
        }),
    )
    .await;
    let created_str = created.to_string();
    assert!(!created_str.contains("super-secret-xyz"));
    assert_eq!(created["name"], "hermes-api-key");
    let secret_id = created["id"].as_str().unwrap().to_string();

    let listed = rpc(&client, &base_url, &token, "list_secrets", json!({})).await;
    assert!(!listed.to_string().contains("super-secret-xyz"));
    assert_eq!(listed.as_array().unwrap().len(), 1);

    let rotated = rpc(
        &client,
        &base_url,
        &token,
        "upsert_secret",
        json!({
            "name": "hermes-api-key",
            "value": "rotated-secret-999"
        }),
    )
    .await;
    assert!(!rotated.to_string().contains("rotated-secret-999"));
    assert_eq!(rotated["id"], secret_id);

    let updated = rpc(
        &client,
        &base_url,
        &token,
        "update_secret",
        json!({
            "id": secret_id,
            "description": "Rotated token"
        }),
    )
    .await;
    assert_eq!(updated["description"], "Rotated token");

    rpc(
        &client,
        &base_url,
        &token,
        "delete_secret",
        json!({ "id": secret_id }),
    )
    .await;

    let listed_after = rpc(&client, &base_url, &token, "list_secrets", json!({})).await;
    assert_eq!(listed_after.as_array().unwrap().len(), 0);
}
