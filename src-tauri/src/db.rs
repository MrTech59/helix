use std::path::PathBuf;
use tauri::{AppHandle, Manager};

pub use helix_core::db::{init_memory_db, Db};

pub fn db_filename_for_build(is_debug: bool) -> &'static str {
    if is_debug {
        "helix-dev.db"
    } else {
        "helix.db"
    }
}

pub async fn init_db(app: &AppHandle) -> Result<Db, sqlx::Error> {
    let app_dir = app
        .path()
        .app_data_dir()
        .expect("failed to resolve app data directory");
    let db_path: PathBuf = app_dir.join(db_filename_for_build(cfg!(debug_assertions)));
    helix_core::db::init_db_at(&db_path).await
}
