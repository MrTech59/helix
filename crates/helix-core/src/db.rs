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

#[derive(Debug, Clone, Default)]
pub struct SqlitePageStats {
    pub page_size: u64,
    pub page_count: u64,
    pub freelist_count: u64,
}

impl SqlitePageStats {
    pub fn freelist_reclaimable_bytes(&self) -> u64 {
        self.freelist_count.saturating_mul(self.page_size)
    }
}

/// Returns the filesystem path of SQLite's `main` database, or `None` for in-memory databases.
pub async fn main_db_file_path(pool: &Db) -> Result<Option<String>, sqlx::Error> {
    let rows: Vec<(i64, String, String)> = sqlx::query_as("PRAGMA database_list")
        .fetch_all(pool)
        .await?;
    for (_, name, file) in rows {
        if name == "main" {
            let trimmed = file.trim();
            if !trimmed.is_empty() {
                return Ok(Some(trimmed.to_string()));
            }
        }
    }
    Ok(None)
}

/// Queries SQLite page size, page count, and freelist count.
pub async fn sqlite_page_stats(pool: &Db) -> Result<SqlitePageStats, sqlx::Error> {
    let (page_size,): (i64,) = sqlx::query_as("PRAGMA page_size").fetch_one(pool).await?;
    let (page_count,): (i64,) = sqlx::query_as("PRAGMA page_count").fetch_one(pool).await?;
    let (freelist_count,): (i64,) = sqlx::query_as("PRAGMA freelist_count")
        .fetch_one(pool)
        .await?;
    Ok(SqlitePageStats {
        page_size: page_size.max(0) as u64,
        page_count: page_count.max(0) as u64,
        freelist_count: freelist_count.max(0) as u64,
    })
}

/// Runs `PRAGMA wal_checkpoint(TRUNCATE)` followed by `VACUUM` to reclaim disk space.
pub async fn wal_checkpoint_and_vacuum(pool: &Db) -> Result<(), sqlx::Error> {
    let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(pool)
        .await?;
    sqlx::query("VACUUM").execute(pool).await?;
    let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(pool)
        .await;
    Ok(())
}

const MAX_PR_PRESET_NAME_LEN: usize = 80;
const MAX_PR_VIEW_SCOPE_LEN: usize = 200;

fn validate_pr_preset_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Preset name cannot be empty".to_string());
    }
    if trimmed.chars().count() > MAX_PR_PRESET_NAME_LEN {
        return Err(format!(
            "Preset name must be at most {} characters",
            MAX_PR_PRESET_NAME_LEN
        ));
    }
    Ok(trimmed.to_string())
}

fn validate_pr_view_scope(scope_key: &str) -> Result<String, String> {
    let trimmed = scope_key.trim();
    if trimmed.is_empty() {
        return Err("Scope key cannot be empty".to_string());
    }
    if trimmed.chars().count() > MAX_PR_VIEW_SCOPE_LEN {
        return Err(format!(
            "Scope key must be at most {} characters",
            MAX_PR_VIEW_SCOPE_LEN
        ));
    }
    Ok(trimmed.to_string())
}

fn parse_pr_filter_state_json(raw: &str) -> crate::models::PrFilterState {
    serde_json::from_str::<crate::models::PrFilterState>(raw)
        .unwrap_or_default()
        .sanitized()
}

pub async fn get_pr_view_state(
    db: &Db,
    scope_key: &str,
) -> Result<Option<crate::models::PrViewState>, String> {
    let scope_key = validate_pr_view_scope(scope_key)?;
    let row: Option<(String, String, Option<String>, chrono::DateTime<chrono::Utc>)> =
        sqlx::query_as(
            "SELECT scope_key, filters_json, active_preset_id, updated_at
             FROM pr_view_states
             WHERE scope_key = ?",
        )
        .bind(&scope_key)
        .fetch_optional(db)
        .await
        .map_err(|e| e.to_string())?;

    Ok(row.map(|(scope_key, filters_json, active_preset_id, updated_at)| {
        crate::models::PrViewState {
            scope_key,
            filters: parse_pr_filter_state_json(&filters_json),
            active_preset_id,
            updated_at,
        }
    }))
}

pub async fn save_pr_view_state(
    db: &Db,
    scope_key: &str,
    filters: crate::models::PrFilterState,
    active_preset_id: Option<String>,
) -> Result<crate::models::PrViewState, String> {
    let scope_key = validate_pr_view_scope(scope_key)?;
    let filters = filters.sanitized();
    let filters_json = serde_json::to_string(&filters).map_err(|e| e.to_string())?;

    let normalized_preset_id = match active_preset_id {
        Some(raw_id) => {
            let trimmed = raw_id.trim();
            if trimmed.is_empty() {
                None
            } else {
                let exists: Option<(String,)> =
                    sqlx::query_as("SELECT id FROM pr_filter_presets WHERE id = ?")
                        .bind(trimmed)
                        .fetch_optional(db)
                        .await
                        .map_err(|e| e.to_string())?;
                exists.map(|(id,)| id)
            }
        }
        None => None,
    };

    let now = chrono::Utc::now();
    sqlx::query(
        "INSERT INTO pr_view_states (scope_key, filters_json, active_preset_id, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(scope_key) DO UPDATE SET
             filters_json = excluded.filters_json,
             active_preset_id = excluded.active_preset_id,
             updated_at = excluded.updated_at",
    )
    .bind(&scope_key)
    .bind(&filters_json)
    .bind(&normalized_preset_id)
    .bind(now)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    Ok(crate::models::PrViewState {
        scope_key,
        filters,
        active_preset_id: normalized_preset_id,
        updated_at: now,
    })
}

pub async fn list_pr_filter_presets(
    db: &Db,
) -> Result<Vec<crate::models::PrFilterPreset>, String> {
    let rows: Vec<(
        String,
        String,
        String,
        chrono::DateTime<chrono::Utc>,
        chrono::DateTime<chrono::Utc>,
    )> = sqlx::query_as(
        "SELECT id, name, filters_json, created_at, updated_at
         FROM pr_filter_presets
         ORDER BY name COLLATE NOCASE ASC",
    )
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())?;

    Ok(rows
        .into_iter()
        .map(|(id, name, filters_json, created_at, updated_at)| {
            crate::models::PrFilterPreset {
                id,
                name,
                filters: parse_pr_filter_state_json(&filters_json),
                created_at,
                updated_at,
            }
        })
        .collect())
}

pub async fn create_pr_filter_preset(
    db: &Db,
    name: &str,
    filters: crate::models::PrFilterState,
) -> Result<crate::models::PrFilterPreset, String> {
    let name = validate_pr_preset_name(name)?;
    let filters = filters.sanitized();
    let filters_json = serde_json::to_string(&filters).map_err(|e| e.to_string())?;
    let id = uuid::Uuid::new_v4().to_string();
    let now = chrono::Utc::now();

    sqlx::query(
        "INSERT INTO pr_filter_presets (id, name, filters_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&name)
    .bind(&filters_json)
    .bind(now)
    .bind(now)
    .execute(db)
    .await
    .map_err(|e| {
        let msg = e.to_string();
        if msg.contains("UNIQUE") {
            format!("A preset named '{}' already exists", name)
        } else {
            msg
        }
    })?;

    Ok(crate::models::PrFilterPreset {
        id,
        name,
        filters,
        created_at: now,
        updated_at: now,
    })
}

pub async fn update_pr_filter_preset(
    db: &Db,
    id: &str,
    name: &str,
    filters: crate::models::PrFilterState,
) -> Result<crate::models::PrFilterPreset, String> {
    let name = validate_pr_preset_name(name)?;
    let filters = filters.sanitized();
    let filters_json = serde_json::to_string(&filters).map_err(|e| e.to_string())?;
    let now = chrono::Utc::now();

    let result = sqlx::query(
        "UPDATE pr_filter_presets
         SET name = ?, filters_json = ?, updated_at = ?
         WHERE id = ?",
    )
    .bind(&name)
    .bind(&filters_json)
    .bind(now)
    .bind(id)
    .execute(db)
    .await
    .map_err(|e| {
        let msg = e.to_string();
        if msg.contains("UNIQUE") {
            format!("A preset named '{}' already exists", name)
        } else {
            msg
        }
    })?;

    if result.rows_affected() == 0 {
        return Err("Preset not found".to_string());
    }

    let (id, name, filters_json, created_at, updated_at): (
        String,
        String,
        String,
        chrono::DateTime<chrono::Utc>,
        chrono::DateTime<chrono::Utc>,
    ) = sqlx::query_as(
        "SELECT id, name, filters_json, created_at, updated_at
         FROM pr_filter_presets
         WHERE id = ?",
    )
    .bind(id)
    .fetch_one(db)
    .await
    .map_err(|e| e.to_string())?;

    Ok(crate::models::PrFilterPreset {
        id,
        name,
        filters: parse_pr_filter_state_json(&filters_json),
        created_at,
        updated_at,
    })
}

pub async fn delete_pr_filter_preset(db: &Db, id: &str) -> Result<(), String> {
    sqlx::query("DELETE FROM pr_filter_presets WHERE id = ?")
        .bind(id)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}
