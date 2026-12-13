use helix_core::db::init_memory_db;
use helix_core::memory::hindsight::HindsightMemoryProvider;
use helix_core::memory::local::LocalSqliteMemoryProvider;
use helix_core::memory::mcp::MemoryMcpServer;
use helix_core::memory::{
    current_memory_version, load_memory_config, save_memory_config, MemoryConfig, MemoryProvider,
    MemoryScope,
};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpListener;

#[tokio::test]
async fn local_memory_provider_retains_recalls_pins_forgets_and_clears() {
    let db = init_memory_db().await.unwrap();
    let provider = LocalSqliteMemoryProvider::new(db.clone());

    assert!(provider.health_check().await.ok);

    let global = MemoryScope::global();
    let proj = MemoryScope::project("proj-1", None);

    let m1 = provider
        .retain(
            &global,
            "User prefers dark mode and Rust".to_string(),
            vec!["prefs".to_string()],
            "manual".to_string(),
            true,
        )
        .await
        .unwrap();
    let m2 = provider
        .retain(
            &proj,
            "Pong game uses HTML5 canvas and Web Audio".to_string(),
            vec!["pong".to_string()],
            "manual".to_string(),
            false,
        )
        .await
        .unwrap();

    let recalled = provider.recall(&proj, "canvas", 5).await.unwrap();
    assert!(!recalled.is_empty());
    assert_eq!(recalled[0].id, m2.id);

    let listed = provider.list(&proj, Some("Rust"), 10).await.unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, m1.id);

    let unpinned = provider.set_pinned(&m1.id, false).await.unwrap();
    assert!(!unpinned.pinned);

    provider.forget(&proj, &m2.id).await.unwrap();
    let after_forget = provider.list(&proj, None, 10).await.unwrap();
    assert_eq!(after_forget.len(), 1);

    let cleared = provider.clear(&global).await.unwrap();
    assert_eq!(cleared, 1);

    let cfg = MemoryConfig {
        provider: "hindsight".to_string(),
        retrieval_mode: "both".to_string(),
        auto_retain: true,
        max_recall_items: 8,
        hindsight_base_url: "http://127.0.0.1:8888".to_string(),
        hindsight_api_key: "secret".to_string(),
        hindsight_default_bank: "my-bank".to_string(),
    };
    save_memory_config(&db, &cfg).await.unwrap();
    let loaded = load_memory_config(&db).await;
    assert_eq!(loaded, cfg);
}

#[tokio::test]
async fn memory_mcp_server_handles_initialize_list_and_tool_calls() {
    let db = init_memory_db().await.unwrap();
    let server = MemoryMcpServer::start(db).await.unwrap();
    let url = server.url_for_scope(Some("proj-mcp"));

    let client = reqwest::Client::new();

    let init_resp: Value = client
        .post(&url)
        .json(&json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(init_resp["result"]["serverInfo"]["name"], "helix-memory");

    let list_resp: Value = client
        .post(&url)
        .json(&json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {} }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let tools = list_resp["result"]["tools"].as_array().unwrap();
    let recall_tool = tools.iter().find(|t| t["name"] == "memory_recall").unwrap();
    assert!(recall_tool["description"]
        .as_str()
        .unwrap()
        .contains("live-shared"));
    assert!(tools.iter().any(|t| t["name"] == "memory_retain"));

    let version_before = current_memory_version();

    let retain_resp: Value = client
        .post(&url)
        .json(&json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": "memory_retain",
                "arguments": { "content": "Always run cargo test", "tags": ["testing"] }
            }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let retain_text = retain_resp["result"]["content"][0]["text"].as_str().unwrap();
    assert!(retain_text.contains("Always run cargo test"));
    assert!(current_memory_version() > version_before);

    let recall_resp: Value = client
        .post(&url)
        .json(&json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {
                "name": "memory_recall",
                "arguments": { "query": "cargo test", "limit": 5 }
            }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let recall_text = recall_resp["result"]["content"][0]["text"].as_str().unwrap();
    assert!(recall_text.contains("Always run cargo test"));
}

#[tokio::test]
async fn hindsight_memory_provider_works_against_http_api() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();

    tokio::spawn(async move {
        for _ in 0..4 {
            let Ok((mut stream, _)) = listener.accept().await else {
                break;
            };
            tokio::spawn(async move {
                let mut reader = BufReader::new(&mut stream);
                let mut req_line = String::new();
                let _ = reader.read_line(&mut req_line).await;
                let mut content_len = 0usize;
                loop {
                    let mut h = String::new();
                    if reader.read_line(&mut h).await.unwrap_or(0) == 0 || h.trim().is_empty() {
                        break;
                    }
                    if let Some((k, v)) = h.split_once(':') {
                        if k.trim().eq_ignore_ascii_case("content-length") {
                            content_len = v.trim().parse().unwrap_or(0);
                        }
                    }
                }
                let mut buf = vec![0u8; content_len];
                if content_len > 0 {
                    let _ = reader.read_exact(&mut buf).await;
                }

                let body = if req_line.contains("/health") {
                    r#"{"status":"ok"}"#
                } else if req_line.contains("/memories/recall") {
                    r#"{"results":[{"id":"m1","text":"User likes Rust","score":0.95}]}"#
                } else if req_line.contains("/reflect") {
                    r#"{"text":"The user prefers Rust.","based_on":["User likes Rust"]}"#
                } else {
                    r#"{"ok":true}"#
                };
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = stream.write_all(resp.as_bytes()).await;
                let _ = stream.flush().await;
            });
        }
    });

    let cfg = MemoryConfig {
        provider: "hindsight".to_string(),
        hindsight_base_url: format!("http://127.0.0.1:{}", port),
        ..Default::default()
    };
    let provider = HindsightMemoryProvider::new(cfg);
    let scope = MemoryScope::global();

    assert!(provider.health_check().await.ok);
    provider
        .retain(&scope, "User likes Rust".to_string(), vec![], "manual".to_string(), false)
        .await
        .unwrap();
    let items = provider.recall(&scope, "Rust", 5).await.unwrap();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0].content, "User likes Rust");

    let reflected = provider.reflect(&scope, "What does user like?").await.unwrap();
    assert_eq!(reflected.text, "The user prefers Rust.");
    assert_eq!(reflected.based_on, vec!["User likes Rust"]);
}

#[tokio::test]
async fn hindsight_lists_and_ensures_banks_and_auto_creates_on_test_connection() {
    use std::sync::{Arc, Mutex};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let banks = Arc::new(Mutex::new(vec!["existing-bank".to_string()]));
    let banks_srv = banks.clone();

    tokio::spawn(async move {
        loop {
            let Ok((mut stream, _)) = listener.accept().await else {
                break;
            };
            let banks_ref = banks_srv.clone();
            tokio::spawn(async move {
                let mut buf = [0u8; 4096];
                let n = stream.read(&mut buf).await.unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let req_line = req.lines().next().unwrap_or("");

                let body = if req_line.starts_with("GET /health") {
                    r#"{"status":"ok"}"#.to_string()
                } else if req_line.starts_with("GET /v1/default/banks") {
                    let guard = banks_ref.lock().unwrap();
                    let list: Vec<Value> = guard
                        .iter()
                        .map(|id| json!({ "bankId": id, "name": id }))
                        .collect();
                    json!({ "banks": list }).to_string()
                } else if req_line.starts_with("PUT /v1/default/banks/") {
                    let bank_id = req_line
                        .split_whitespace()
                        .nth(1)
                        .unwrap_or("")
                        .trim_start_matches("/v1/default/banks/")
                        .to_string();
                    let mut guard = banks_ref.lock().unwrap();
                    if !guard.contains(&bank_id) {
                        guard.push(bank_id.clone());
                    }
                    json!({ "bankId": bank_id, "name": bank_id }).to_string()
                } else {
                    r#"{"ok":true}"#.to_string()
                };

                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = stream.write_all(resp.as_bytes()).await;
                let _ = stream.flush().await;
            });
        }
    });

    let db = init_memory_db().await.unwrap();
    let cfg = MemoryConfig {
        provider: "hindsight".to_string(),
        hindsight_base_url: format!("http://127.0.0.1:{}", port),
        hindsight_default_bank: "helix-global".to_string(),
        ..Default::default()
    };
    save_memory_config(&db, &cfg).await.unwrap();

    let hs = HindsightMemoryProvider::new(cfg.clone());
    let initial = hs.list_banks().await.unwrap();
    assert_eq!(initial.len(), 1);
    assert_eq!(initial[0].bank_id, "existing-bank");

    let health = helix_core::service::test_memory_connection(&db).await;
    assert!(health.ok);
    assert!(health.message.contains("created bank 'helix-global'"));

    let after = hs.list_banks().await.unwrap();
    assert!(after.iter().any(|b| b.bank_id == "helix-global"));

    let created = hs.ensure_bank("custom-bank", Some("Custom")).await.unwrap();
    assert_eq!(created.bank_id, "custom-bank");
    assert_eq!(created.name.as_deref(), Some("Custom"));
}
