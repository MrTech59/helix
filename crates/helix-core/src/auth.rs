use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{query, query_as};
use tokio::sync::Mutex as TokioMutex;
use uuid::Uuid;

use crate::db::Db;
use crate::models::PairedDevice;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingCodeInfo {
    pub code: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairResult {
    pub token: String,
    pub device_id: String,
    pub device_name: String,
}

#[derive(Default)]
pub struct AuthManager {
    active_code: TokioMutex<Option<PairingCodeInfo>>,
}

fn normalize_code(input: &str) -> String {
    input
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_uppercase())
        .collect()
}

pub fn hash_token(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    hex::encode(hasher.finalize())
}

impl AuthManager {
    pub async fn generate_pairing_code(&self) -> PairingCodeInfo {
        let raw: String = Uuid::new_v4()
            .simple()
            .to_string()
            .chars()
            .take(8)
            .collect::<String>()
            .to_ascii_uppercase();
        let formatted = format!("{}-{}", &raw[0..4], &raw[4..8]);
        let info = PairingCodeInfo {
            code: formatted,
            expires_at: Utc::now() + Duration::minutes(10),
        };
        *self.active_code.lock().await = Some(info.clone());
        info
    }

    pub async fn pair_device(
        &self,
        db: &Db,
        code: &str,
        device_id: &str,
        device_name: &str,
    ) -> Result<PairResult, String> {
        let device_id = device_id.trim();
        let device_name = device_name.trim();
        if device_id.is_empty() {
            return Err("deviceId is required".to_string());
        }
        if device_name.is_empty() {
            return Err("deviceName is required".to_string());
        }

        {
            let mut guard = self.active_code.lock().await;
            let Some(active) = guard.as_ref() else {
                return Err("No active pairing code. Generate a new pairing code on the server.".to_string());
            };
            if Utc::now() > active.expires_at {
                *guard = None;
                return Err("Pairing code has expired. Generate a new one.".to_string());
            }
            if normalize_code(code) != normalize_code(&active.code) {
                return Err("Invalid pairing code.".to_string());
            }
            // Single-use: consume the pairing code on success.
            *guard = None;
        }

        let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        let token_hash = hash_token(&token);
        let now = Utc::now();

        let existing: Option<(String,)> =
            query_as("SELECT id FROM paired_devices WHERE device_id = ?")
                .bind(device_id)
                .fetch_optional(db)
                .await
                .map_err(|e| e.to_string())?;

        if let Some((existing_id,)) = existing {
            query("UPDATE paired_devices SET device_name = ?, token_hash = ?, last_seen_at = ? WHERE id = ?")
                .bind(device_name)
                .bind(&token_hash)
                .bind(&now)
                .bind(&existing_id)
                .execute(db)
                .await
                .map_err(|e| e.to_string())?;
        } else {
            let id = Uuid::new_v4().to_string();
            query(
                "INSERT INTO paired_devices (id, device_id, device_name, token_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)",
            )
            .bind(&id)
            .bind(device_id)
            .bind(device_name)
            .bind(&token_hash)
            .bind(&now)
            .bind(&now)
            .execute(db)
            .await
            .map_err(|e| e.to_string())?;
        }

        Ok(PairResult {
            token,
            device_id: device_id.to_string(),
            device_name: device_name.to_string(),
        })
    }
}

pub async fn verify_device_token(db: &Db, token: &str, device_id: &str) -> Result<bool, String> {
    if token.trim().is_empty() || device_id.trim().is_empty() {
        return Ok(false);
    }
    let token_hash = hash_token(token.trim());
    let row: Option<(String,)> = query_as(
        "SELECT id FROM paired_devices WHERE device_id = ? AND token_hash = ?",
    )
    .bind(device_id.trim())
    .bind(&token_hash)
    .fetch_optional(db)
    .await
    .map_err(|e| e.to_string())?;

    if let Some((id,)) = row {
        let now = Utc::now();
        let _ = query("UPDATE paired_devices SET last_seen_at = ? WHERE id = ?")
            .bind(&now)
            .bind(&id)
            .execute(db)
            .await;
        Ok(true)
    } else {
        Ok(false)
    }
}

pub async fn list_paired_devices(db: &Db) -> Result<Vec<PairedDevice>, String> {
    query_as::<_, PairedDevice>(
        "SELECT id, device_id, device_name, created_at, last_seen_at FROM paired_devices ORDER BY last_seen_at DESC",
    )
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())
}

pub async fn revoke_paired_device(db: &Db, id: &str) -> Result<(), String> {
    query("DELETE FROM paired_devices WHERE id = ?")
        .bind(id)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Pre-authorize a device token in `paired_devices` (used by ephemeral container workers
/// booted with `HELIX_WORKER_TOKEN` so the coordinator can authenticate immediately without pairing).
pub async fn seed_preauthorized_device(
    db: &Db,
    device_id: &str,
    device_name: &str,
    token: &str,
) -> Result<(), String> {
    let device_id = device_id.trim();
    let device_name = device_name.trim();
    let token = token.trim();
    if device_id.is_empty() || token.is_empty() {
        return Err("device_id and token are required".to_string());
    }
    let token_hash = hash_token(token);
    let now = Utc::now();

    let existing: Option<(String,)> =
        query_as("SELECT id FROM paired_devices WHERE device_id = ?")
            .bind(device_id)
            .fetch_optional(db)
            .await
            .map_err(|e| e.to_string())?;

    if let Some((existing_id,)) = existing {
        query(
            "UPDATE paired_devices SET device_name = ?, token_hash = ?, last_seen_at = ? WHERE id = ?",
        )
        .bind(device_name)
        .bind(&token_hash)
        .bind(&now)
        .bind(&existing_id)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    } else {
        let id = Uuid::new_v4().to_string();
        query(
            "INSERT INTO paired_devices (id, device_id, device_name, token_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(device_id)
        .bind(device_name)
        .bind(&token_hash)
        .bind(&now)
        .bind(&now)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}
