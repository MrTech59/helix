use std::net::SocketAddr;
use std::sync::Arc;

use helix_acp_harness_lib::remote_server::{build_urls_for_bind, guess_mime_type};
use helix_core::db::init_memory_db;
use helix_core::service::AcpSessionManager;
use helix_server::{
    build_router_with_asset_lookup, start_server_on, AssetLookup, ServerState,
};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

async fn send_http(addr: SocketAddr, request: &str) -> (u16, String) {
    let mut stream = tokio::net::TcpStream::connect(addr).await.unwrap();
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut raw = String::new();
    stream.read_to_string(&mut raw).await.unwrap();
    let (head, body) = raw.split_once("\r\n\r\n").unwrap_or((&raw, ""));
    let status = head
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(0);
    (status, body.to_string())
}

#[test]
fn build_urls_for_bind_handles_all_interfaces_localhost_and_custom_ip() {
    assert_eq!(
        build_urls_for_bind("0.0.0.0", 7878, Some("192.168.1.42")),
        (
            "http://127.0.0.1:7878".to_string(),
            Some("http://192.168.1.42:7878".to_string())
        )
    );
    assert_eq!(
        build_urls_for_bind("0.0.0.0", 7878, None),
        ("http://127.0.0.1:7878".to_string(), None)
    );
    assert_eq!(
        build_urls_for_bind("127.0.0.1", 8080, Some("192.168.1.42")),
        ("http://127.0.0.1:8080".to_string(), None)
    );
    assert_eq!(
        build_urls_for_bind("100.64.0.10", 7878, None),
        (
            "http://127.0.0.1:7878".to_string(),
            Some("http://100.64.0.10:7878".to_string())
        )
    );
}

#[test]
fn guess_mime_type_maps_common_web_assets() {
    assert_eq!(guess_mime_type("index.html"), "text/html; charset=utf-8");
    assert_eq!(
        guess_mime_type("assets/app.js"),
        "application/javascript; charset=utf-8"
    );
    assert_eq!(guess_mime_type("assets/style.css"), "text/css; charset=utf-8");
    assert_eq!(guess_mime_type("logo.svg"), "image/svg+xml");
    assert_eq!(
        guess_mime_type("manifest.webmanifest"),
        "application/manifest+json; charset=utf-8"
    );
    assert_eq!(guess_mime_type("data.bin"), "application/octet-stream");
}

#[tokio::test]
async fn embedded_router_serves_health_spa_assets_and_pairing_with_graceful_shutdown() {
    let db = init_memory_db().await.unwrap();
    let acp = Arc::new(AcpSessionManager::default());
    let state = ServerState::with_shared(db, acp);

    let asset_lookup: AssetLookup = Arc::new(|path: &str| match path {
        "index.html" => Some((
            b"<!doctype html><html><body>Helix</body></html>".to_vec(),
            "text/html; charset=utf-8".to_string(),
        )),
        "assets/app.js" => Some((
            b"console.log('helix');".to_vec(),
            "application/javascript; charset=utf-8".to_string(),
        )),
        _ => None,
    });

    let router = build_router_with_asset_lookup(state.clone(), asset_lookup);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let (tx, rx) = tokio::sync::oneshot::channel::<()>();

    let srv = tokio::spawn(async move {
        let _ = start_server_on(listener, router, rx).await;
    });

    let (status, body) = send_http(
        addr,
        &format!("GET /api/health HTTP/1.1\r\nHost: {}\r\nConnection: close\r\n\r\n", addr),
    )
    .await;
    assert_eq!(status, 200);
    let health_json: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(health_json["status"], "ok");

    let (status, body) = send_http(
        addr,
        &format!("GET /projects/p1 HTTP/1.1\r\nHost: {}\r\nConnection: close\r\n\r\n", addr),
    )
    .await;
    assert_eq!(status, 200);
    assert!(body.contains("Helix"));

    let (status, body) = send_http(
        addr,
        &format!("GET /assets/app.js HTTP/1.1\r\nHost: {}\r\nConnection: close\r\n\r\n", addr),
    )
    .await;
    assert_eq!(status, 200);
    assert!(body.contains("console.log"));

    let pairing = state.auth.generate_pairing_code().await;
    let payload = serde_json::json!({
        "code": pairing.code,
        "deviceId": "dev-1",
        "deviceName": "Test Browser"
    })
    .to_string();
    let (status, _body) = send_http(
        addr,
        &format!(
            "POST /api/auth/pair HTTP/1.1\r\nHost: {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            addr,
            payload.len(),
            payload
        ),
    )
    .await;
    assert_eq!(status, 200);

    let _ = tx.send(());
    srv.await.unwrap();
}
