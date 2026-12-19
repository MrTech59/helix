use sha2::{Digest, Sha384};
use sqlx::{migrate::MigrateDatabase, sqlite::SqliteConnectOptions, Sqlite, SqlitePool};
use std::path::Path;

pub type Db = SqlitePool;

pub fn migration_checksum(sql: &str) -> Vec<u8> {
    Sha384::digest(sql.as_bytes()).to_vec()
}

async fn normalize_crlf_migration_checksums(
    pool: &Db,
    migrator: &sqlx::migrate::Migrator,
) -> Result<(), sqlx::Error> {
    let table_exists: Option<(String,)> =
        sqlx::query_as("SELECT name FROM sqlite_master WHERE type = 'table' AND name = '_sqlx_migrations'")
            .fetch_optional(pool)
            .await?;
    if table_exists.is_none() {
        return Ok(());
    }

    for m in migrator.iter() {
        let row: Option<(Vec<u8>,)> =
            sqlx::query_as("SELECT checksum FROM _sqlx_migrations WHERE version = ?")
                .bind(m.version)
                .fetch_optional(pool)
                .await?;
        let Some((stored,)) = row else {
            continue;
        };
        if stored.as_slice() == m.checksum.as_ref() {
            continue;
        }
        let lf_sql = m.sql.replace("\r\n", "\n");
        let crlf_sql = lf_sql.replace('\n', "\r\n");
        let lf_hash = Sha384::digest(lf_sql.as_bytes());
        let crlf_hash = Sha384::digest(crlf_sql.as_bytes());
        if stored.as_slice() == lf_hash.as_slice() || stored.as_slice() == crlf_hash.as_slice() {
            sqlx::query("UPDATE _sqlx_migrations SET checksum = ? WHERE version = ?")
                .bind(m.checksum.as_ref())
                .bind(m.version)
                .execute(pool)
                .await?;
        }
    }
    Ok(())
}

pub async fn init_db_at(db_path: &Path) -> Result<Db, sqlx::Error> {
    if let Some(parent) = db_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }

    let db_url = format!("sqlite://{}", db_path.to_string_lossy());
    if !Sqlite::database_exists(&db_url).await.unwrap_or(false) {
        Sqlite::create_database(&db_url).await?;
    }

    let options = SqliteConnectOptions::new()
        .filename(db_path)
        .create_if_missing(true);

    let pool = SqlitePool::connect_with(options).await?;
    let migrator = sqlx::migrate!("./migrations");
    normalize_crlf_migration_checksums(&pool, &migrator).await?;
    migrator.run(&pool).await?;

    Ok(pool)
}

pub async fn init_memory_db() -> Result<Db, sqlx::Error> {
    let pool = SqlitePool::connect("sqlite::memory:").await?;
    sqlx::migrate!("./migrations").run(&pool).await?;
    Ok(pool)
}

pub async fn get_session_pending_context(
    pool: &Db,
    session_id: &str,
) -> Result<(Option<String>, Option<String>), sqlx::Error> {
    sqlx::query_as("SELECT pending_context_mode, pending_context_payload FROM sessions WHERE id = ?")
        .bind(session_id)
        .fetch_one(pool)
        .await
}

pub async fn set_session_pending_context(
    pool: &Db,
    session_id: &str,
    mode: Option<&str>,
    payload: Option<&str>,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE sessions SET pending_context_mode = ?, pending_context_payload = ? WHERE id = ?",
    )
    .bind(mode)
    .bind(payload)
    .bind(session_id)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn clear_session_pending_context(pool: &Db, session_id: &str) -> Result<(), sqlx::Error> {
    set_session_pending_context(pool, session_id, None, None).await
}
