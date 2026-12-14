use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use helix_core::db::init_db_at;
use helix_core::secrets::SecretStore;
use helix_core::service::AcpSessionManager;
use helix_server::{build_router, render_qr_unicode, ServerState};

fn arg_or_env(flag: &str, env_key: &str) -> Option<String> {
    let args: Vec<String> = std::env::args().collect();
    for i in 0..args.len() {
        if args[i] == flag {
            if let Some(val) = args.get(i + 1) {
                return Some(val.clone());
            }
        }
    }
    std::env::var(env_key).ok()
}

#[tokio::main]
async fn main() {
    if let Some(url) = helix_core::mcp_proxy::parse_stdio_proxy_arg() {
        let _ = helix_core::mcp_proxy::run_stdio_proxy_stdio(&url).await;
        return;
    }
    let host = arg_or_env("--host", "HELIX_HOST").unwrap_or_else(|| "127.0.0.1".to_string());
    let port: u16 = arg_or_env("--port", "HELIX_PORT")
        .and_then(|p| p.parse().ok())
        .unwrap_or(7878);
    let db_path = PathBuf::from(
        arg_or_env("--db", "HELIX_DB").unwrap_or_else(|| "helix-server.db".to_string()),
    );
    let static_dir = arg_or_env("--static-dir", "HELIX_STATIC_DIR").map(PathBuf::from);

    let db = init_db_at(&db_path)
        .await
        .expect("failed to initialize helix-server SQLite database");
    let secret_store = SecretStore::init(db_path.parent())
        .expect("failed to initialize helix-server secret store");
    let secret_backend = secret_store.info().backend;
    let acp_manager = Arc::new(AcpSessionManager::with_secret_store(Arc::new(secret_store)));
    let state = ServerState::with_shared(db, acp_manager);

    let pairing = state.auth.generate_pairing_code().await;

    let addr: SocketAddr = format!("{}:{}", host, port)
        .parse()
        .expect("invalid host:port address");

    let pairing_url = format!("http://{}/?pair={}", addr, pairing.code);
    println!("============================================================");
    println!("Helix ACP Server ({} / {})", std::env::consts::OS, std::env::consts::ARCH);
    println!("Listening on:  http://{}", addr);
    println!("Database:      {}", db_path.display());
    println!("Secrets key:   {}", secret_backend);
    if let Some(dir) = &static_dir {
        println!("Web UI dir:    {}", dir.display());
    }
    println!("Pairing code:  {}  (expires at {})", pairing.code, pairing.expires_at.format("%H:%M:%S UTC"));
    println!("Pairing URL:   {}", pairing_url);
    if let Ok(qr) = render_qr_unicode(&pairing_url) {
        println!("\n{}", qr);
    }
    println!("============================================================");

    let router = build_router(state, static_dir);
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("failed to bind TCP listener");
    axum::serve(listener, router).await.expect("server error");
}
