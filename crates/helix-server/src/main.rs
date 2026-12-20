use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use helix_core::db::init_db_at;
use helix_core::secrets::SecretStore;
use helix_core::service::AcpSessionManager;
use helix_server::{build_router, render_qr_unicode, resolve_static_dir, ServerState};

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

fn resolve_default_db_path() -> PathBuf {
    let cwd_db = PathBuf::from("helix-server.db");
    if cwd_db.exists() {
        return cwd_db;
    }
    #[cfg(not(windows))]
    {
        if let Some(xdg) = std::env::var_os("XDG_DATA_HOME").filter(|v| !v.is_empty()) {
            return PathBuf::from(xdg).join("helix-server").join("helix-server.db");
        }
        if let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()) {
            return PathBuf::from(home)
                .join(".local")
                .join("share")
                .join("helix-server")
                .join("helix-server.db");
        }
    }
    #[cfg(windows)]
    {
        if let Some(local_app) = std::env::var_os("LOCALAPPDATA").filter(|v| !v.is_empty()) {
            return PathBuf::from(local_app)
                .join("helix-server")
                .join("helix-server.db");
        }
    }
    cwd_db
}

fn has_flag(flags: &[&str]) -> bool {
    std::env::args().skip(1).any(|a| flags.iter().any(|f| a == *f))
}

#[tokio::main]
async fn main() {
    if helix_core::acp::auth_flow::maybe_run_browser_helper() {
        return;
    }
    if let Some(url) = helix_core::mcp_proxy::parse_stdio_proxy_arg() {
        let _ = helix_core::mcp_proxy::run_stdio_proxy_stdio(&url).await;
        return;
    }
    if has_flag(&["-h", "--help"]) {
        println!(
            "Helix ACP Server v{}\n\n\
             Usage: helix-server [OPTIONS]\n\n\
             Options:\n  \
               --host <ADDR>        Bind address (env: HELIX_HOST, default: 127.0.0.1)\n  \
               --port <PORT>        HTTP & WebSocket port (env: HELIX_PORT, default: 7878)\n  \
               --db <PATH>          SQLite database path (env: HELIX_DB, default: helix-server.db)\n  \
               --static-dir <DIR>   Web UI dist directory (env: HELIX_STATIC_DIR, auto-detects ./dist)\n  \
               -V, --version        Print version\n  \
               -h, --help           Print help",
            env!("CARGO_PKG_VERSION")
        );
        return;
    }
    if has_flag(&["-V", "--version"]) {
        println!("helix-server {}", env!("CARGO_PKG_VERSION"));
        return;
    }
    let host = arg_or_env("--host", "HELIX_HOST").unwrap_or_else(|| "127.0.0.1".to_string());
    let port: u16 = arg_or_env("--port", "HELIX_PORT")
        .and_then(|p| p.parse().ok())
        .unwrap_or(7878);
    let db_path = arg_or_env("--db", "HELIX_DB")
        .map(PathBuf::from)
        .unwrap_or_else(resolve_default_db_path);
    let explicit_static_dir = arg_or_env("--static-dir", "HELIX_STATIC_DIR").map(PathBuf::from);
    let current_exe = std::env::current_exe().ok();
    let current_dir = std::env::current_dir().ok();
    let static_dir = resolve_static_dir(
        explicit_static_dir,
        current_exe.as_deref(),
        current_dir.as_deref(),
    );

    let db = init_db_at(&db_path)
        .await
        .expect("failed to initialize helix-server SQLite database");

    if let Ok(worker_token) = std::env::var("HELIX_WORKER_TOKEN") {
        let trimmed = worker_token.trim();
        if !trimmed.is_empty() {
            let worker_device_id = std::env::var("HELIX_WORKER_DEVICE_ID")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "helix-ephemeral-coordinator".to_string());
            let worker_scopes = std::env::var("HELIX_WORKER_SCOPES")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| helix_core::auth::SCOPE_RPC_FULL.to_string());
            helix_core::auth::seed_preauthorized_device_with_scopes(
                &db,
                &worker_device_id,
                "Helix Ephemeral Coordinator",
                trimmed,
                &worker_scopes,
            )
            .await
            .expect("failed to seed ephemeral worker auth token");
        }
    }
    let environment_id = helix_core::worker_nodes::get_or_create_environment_id(&db)
        .await
        .expect("failed to initialize server environment_id");
    let secret_store = SecretStore::init(db_path.parent())
        .expect("failed to initialize helix-server secret store");
    let secret_backend = secret_store.info().backend;
    let data_dir = db_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
    let acp_manager = Arc::new(AcpSessionManager::with_secret_store_and_data_dir(
        Arc::new(secret_store),
        data_dir,
    ));
    acp_manager.start_idle_reaper();
    helix_core::storage::spawn_auto_retention_task(db.clone(), acp_manager.clone());
    tokio::task::spawn_blocking(|| {
        let _ = helix_core::acp::discovery::enriched_search_dirs();
    });
    let state = ServerState::with_shared(db, acp_manager);

    let pairing = state.auth.generate_pairing_code().await;

    let addr: SocketAddr = format!("{}:{}", host, port)
        .parse()
        .expect("invalid host:port address");

    let pairing_url = format!("http://{}/?pair={}", addr, pairing.code);
    println!("============================================================");
    println!("Helix ACP Server ({} / {})", std::env::consts::OS, std::env::consts::ARCH);
    println!("Environment:   {}", environment_id);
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
