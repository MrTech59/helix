use std::collections::HashMap;

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{query, query_as};
use tokio::sync::Mutex as TokioMutex;
use uuid::Uuid;

use crate::db::Db;
use crate::models::PairedDevice;

pub const SCOPE_RPC_FULL: &str = "rpc:full";
pub const SCOPE_WORKER_EXEC: &str = "worker:exec";
pub const SCOPE_WORKER_READ: &str = "worker:read";

pub const DEFAULT_WS_TICKET_TTL_SECS: i64 = 60;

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
    pub scopes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WsTicketInfo {
    pub ticket: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct AuthenticatedDevice {
    pub id: String,
    pub device_id: String,
    pub device_name: String,
    pub scopes: String,
}

#[derive(Debug, Clone)]
struct WsTicketEntry {
    device_id: String,
    scopes: String,
    expires_at: DateTime<Utc>,
}

#[derive(Default)]
pub struct AuthManager {
    active_code: TokioMutex<Option<PairingCodeInfo>>,
    ws_tickets: TokioMutex<HashMap<String, WsTicketEntry>>,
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

/// Normalize and validate a list of device token scopes.
/// Defaults to `rpc:full` when empty or omitted.
pub fn normalize_scopes(scopes: Option<&[String]>) -> Result<String, String> {
    let Some(list) = scopes else {
        return Ok(SCOPE_RPC_FULL.to_string());
    };
    let mut normalized = Vec::new();
    for raw in list {
        for part in raw.split(|c: char| c == ',' || c.is_whitespace()) {
            let clean = part.trim().to_ascii_lowercase();
            if clean.is_empty() {
                continue;
            }
            match clean.as_str() {
                SCOPE_RPC_FULL | SCOPE_WORKER_EXEC | SCOPE_WORKER_READ => {
                    if !normalized.contains(&clean) {
                        normalized.push(clean);
                    }
                }
                other => {
                    return Err(format!(
                        "Unsupported device scope '{}'. Expected one of '{}', '{}', or '{}'.",
                        other, SCOPE_RPC_FULL, SCOPE_WORKER_EXEC, SCOPE_WORKER_READ
                    ));
                }
            }
        }
    }
    if normalized.is_empty() {
        return Ok(SCOPE_RPC_FULL.to_string());
    }
    Ok(normalized.join(","))
}

/// Check whether a comma/whitespace-separated `granted_scopes` string satisfies `required_scope`.
///
/// Hierarchy:
/// - `rpc:full` (or `*`) implies `rpc:full`, `worker:exec`, and `worker:read`.
/// - `worker:exec` implies `worker:exec` and `worker:read`.
/// - `worker:read` implies `worker:read`.
pub fn scopes_satisfy(granted_scopes: &str, required_scope: &str) -> bool {
    let req = required_scope.trim().to_ascii_lowercase();
    if req.is_empty() {
        return true;
    }
    for raw in granted_scopes.split(|c: char| c == ',' || c.is_whitespace()) {
        let granted = raw.trim().to_ascii_lowercase();
        if granted.is_empty() {
            continue;
        }
        if granted == "*" || granted == SCOPE_RPC_FULL || granted == req {
            return true;
        }
        if granted == SCOPE_WORKER_EXEC && req == SCOPE_WORKER_READ {
            return true;
        }
    }
    false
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
        self.pair_device_with_scopes(db, code, device_id, device_name, None)
            .await
    }

    pub async fn pair_device_with_scopes(
        &self,
        db: &Db,
        code: &str,
        device_id: &str,
        device_name: &str,
        scopes: Option<&[String]>,
    ) -> Result<PairResult, String> {
        let device_id = device_id.trim();
        let device_name = device_name.trim();
        if device_id.is_empty() {
            return Err("deviceId is required".to_string());
        }
        if device_name.is_empty() {
            return Err("deviceName is required".to_string());
        }
        let scopes_str = normalize_scopes(scopes)?;

        {
            let mut guard = self.active_code.lock().await;
            let Some(active) = guard.as_ref() else {
                return Err(
                    "No active pairing code. Generate a new pairing code on the server."
                        .to_string(),
                );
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
            query(
                "UPDATE paired_devices SET device_name = ?, token_hash = ?, scopes = ?, last_seen_at = ? WHERE id = ?",
            )
            .bind(device_name)
            .bind(&token_hash)
            .bind(&scopes_str)
            .bind(&now)
            .bind(&existing_id)
            .execute(db)
            .await
            .map_err(|e| e.to_string())?;
        } else {
            let id = Uuid::new_v4().to_string();
            query(
                "INSERT INTO paired_devices (id, device_id, device_name, token_hash, scopes, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(&id)
            .bind(device_id)
            .bind(device_name)
            .bind(&token_hash)
            .bind(&scopes_str)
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
            scopes: scopes_str,
        })
    }

    /// Issue a single-use, short-lived WebSocket upgrade ticket (default TTL: 60s).
    pub async fn issue_ws_ticket(
        &self,
        device_id: &str,
        scopes: &str,
        ttl: Option<Duration>,
    ) -> WsTicketInfo {
        let ticket = format!("hwt_{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        let ticket_hash = hash_token(&ticket);
        let now = Utc::now();
        let lifetime = ttl.unwrap_or_else(|| Duration::seconds(DEFAULT_WS_TICKET_TTL_SECS));
        let expires_at = now + lifetime;

        let mut guard = self.ws_tickets.lock().await;
        guard.retain(|_, v| v.expires_at > now);
        guard.insert(
            ticket_hash,
            WsTicketEntry {
                device_id: device_id.to_string(),
                scopes: scopes.to_string(),
                expires_at,
            },
        );

        WsTicketInfo { ticket, expires_at }
    }

    /// Consume a single-use WebSocket upgrade ticket.
    /// Returns `Some((device_id, scopes))` if valid and unexpired; always removes the ticket on lookup.
    pub async fn consume_ws_ticket(&self, ticket: &str) -> Option<(String, String)> {
        let trimmed = ticket.trim();
        if trimmed.is_empty() {
            return None;
        }
        let ticket_hash = hash_token(trimmed);
        let now = Utc::now();
        let mut guard = self.ws_tickets.lock().await;
        guard.retain(|_, v| v.expires_at > now);
        let entry = guard.remove(&ticket_hash)?;
        if entry.expires_at > now {
            Some((entry.device_id, entry.scopes))
        } else {
            None
        }
    }
}

pub async fn authenticate_device_token(
    db: &Db,
    token: &str,
    device_id: &str,
) -> Result<Option<AuthenticatedDevice>, String> {
    if token.trim().is_empty() || device_id.trim().is_empty() {
        return Ok(None);
    }
    let token_hash = hash_token(token.trim());
    let row: Option<(String, String, String, String)> = query_as(
        "SELECT id, device_id, device_name, scopes FROM paired_devices WHERE device_id = ? AND token_hash = ?",
    )
    .bind(device_id.trim())
    .bind(&token_hash)
    .fetch_optional(db)
    .await
    .map_err(|e| e.to_string())?;

    if let Some((id, dev_id, dev_name, scopes)) = row {
        let now = Utc::now();
        let _ = query("UPDATE paired_devices SET last_seen_at = ? WHERE id = ?")
            .bind(&now)
            .bind(&id)
            .execute(db)
            .await;
        Ok(Some(AuthenticatedDevice {
            id,
            device_id: dev_id,
            device_name: dev_name,
            scopes,
        }))
    } else {
        Ok(None)
    }
}

pub async fn verify_device_token(db: &Db, token: &str, device_id: &str) -> Result<bool, String> {
    Ok(authenticate_device_token(db, token, device_id)
        .await?
        .is_some())
}

pub async fn verify_device_token_with_scope(
    db: &Db,
    token: &str,
    device_id: &str,
    required_scope: &str,
) -> Result<bool, String> {
    let Some(device) = authenticate_device_token(db, token, device_id).await? else {
        return Ok(false);
    };
    Ok(scopes_satisfy(&device.scopes, required_scope))
}

pub async fn list_paired_devices(db: &Db) -> Result<Vec<PairedDevice>, String> {
    query_as::<_, PairedDevice>(
        "SELECT id, device_id, device_name, scopes, created_at, last_seen_at FROM paired_devices ORDER BY last_seen_at DESC",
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

pub async fn rename_paired_device(db: &Db, id: &str, device_name: &str) -> Result<PairedDevice, String> {
    let name = device_name.trim();
    if name.is_empty() {
        return Err("Device name cannot be empty".to_string());
    }
    if name.chars().count() > 120 {
        return Err("Device name is too long (max 120 characters)".to_string());
    }
    let result = query("UPDATE paired_devices SET device_name = ? WHERE id = ?")
        .bind(name)
        .bind(id)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    if result.rows_affected() == 0 {
        return Err("Paired device not found".to_string());
    }
    query_as::<_, PairedDevice>(
        "SELECT id, device_id, device_name, scopes, created_at, last_seen_at FROM paired_devices WHERE id = ?",
    )
    .bind(id)
    .fetch_one(db)
    .await
    .map_err(|e| e.to_string())
}

/// Pre-authorize a device token in `paired_devices` with `rpc:full` scope (used by ephemeral
/// container workers booted with `HELIX_WORKER_TOKEN`).
pub async fn seed_preauthorized_device(
    db: &Db,
    device_id: &str,
    device_name: &str,
    token: &str,
) -> Result<(), String> {
    seed_preauthorized_device_with_scopes(db, device_id, device_name, token, SCOPE_RPC_FULL).await
}

/// Pre-authorize a device token in `paired_devices` with explicit comma-separated scopes.
pub async fn seed_preauthorized_device_with_scopes(
    db: &Db,
    device_id: &str,
    device_name: &str,
    token: &str,
    scopes: &str,
) -> Result<(), String> {
    let device_id = device_id.trim();
    let device_name = device_name.trim();
    let token = token.trim();
    if device_id.is_empty() || token.is_empty() {
        return Err("device_id and token are required".to_string());
    }
    let scope_parts: Vec<String> = scopes
        .split(|c: char| c == ',' || c.is_whitespace())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .collect();
    let scopes_str = normalize_scopes(if scope_parts.is_empty() {
        None
    } else {
        Some(&scope_parts)
    })?;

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
            "UPDATE paired_devices SET device_name = ?, token_hash = ?, scopes = ?, last_seen_at = ? WHERE id = ?",
        )
        .bind(device_name)
        .bind(&token_hash)
        .bind(&scopes_str)
        .bind(&now)
        .bind(&existing_id)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    } else {
        let id = Uuid::new_v4().to_string();
        query(
            "INSERT INTO paired_devices (id, device_id, device_name, token_hash, scopes, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(device_id)
        .bind(device_name)
        .bind(&token_hash)
        .bind(&scopes_str)
        .bind(&now)
        .bind(&now)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}
