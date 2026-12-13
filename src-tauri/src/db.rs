use std::path::PathBuf;
use tauri::{AppHandle, Manager};

pub use helix_core::db::{init_memory_db, Db};

pub async fn init_db(app: &AppHandle) -> Result<Db, sqlx::Error> {
    let app_dir = app
        .path()
        .app_data_dir()
        .expect("failed to resolve app data directory");
    let db_path: PathBuf = app_dir.join("helix.db");
    helix_core::db::init_db_at(&db_path).await
}
