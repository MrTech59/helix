use std::collections::HashMap;

use chrono::{DateTime, Duration, Utc};
use tokio::sync::Mutex as TokioMutex;
use uuid::Uuid;

use crate::auth::hash_token;

const DEFAULT_TOKEN_TTL_HOURS: i64 = 6;

#[derive(Debug, Clone)]
struct TaskTokenEntry {
    run_id: String,
    task_id: String,
    #[allow(dead_code)]
    created_at: DateTime<Utc>,
    expires_at: DateTime<Utc>,
}

/// Thread-safe registry for short-lived, task-scoped bearer tokens minted by
/// the Coordinator when dispatching a Teamwork task to a remote peer worker.
///
/// Tokens are stored as SHA-256 hashes and scoped to `(run_id, task_id)`:
/// - `verify_for_task` requires both `run_id` and `task_id` to match (used by
///   `POST /api/teamwork/mcp/run/{run_id}/task/{task_id}`).
/// - `verify_for_run` requires `run_id` to match (used by
///   `GET /api/teamwork/runs/{run_id}/bundle`).
#[derive(Default)]
pub struct TaskTokenRegistry {
    entries: TokioMutex<HashMap<String, TaskTokenEntry>>,
}

impl TaskTokenRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    /// Mint a new bearer token scoped to `(run_id, task_id)`.
    pub async fn mint(&self, run_id: &str, task_id: &str, ttl: Option<Duration>) -> String {
        let token = format!("htw_{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        let token_hash = hash_token(&token);
        let now = Utc::now();
        let lifetime = ttl.unwrap_or_else(|| Duration::hours(DEFAULT_TOKEN_TTL_HOURS));
        let entry = TaskTokenEntry {
            run_id: run_id.to_string(),
            task_id: task_id.to_string(),
            created_at: now,
            expires_at: now + lifetime,
        };

        let mut guard = self.entries.lock().await;
        guard.retain(|_, v| v.expires_at > now);
        guard.insert(token_hash, entry);
        token
    }

    /// Verify that `token` is active, unexpired, and scoped to exact `(run_id, task_id)`.
    pub async fn verify_for_task(&self, token: &str, run_id: &str, task_id: &str) -> bool {
        let trimmed = token.trim();
        if trimmed.is_empty() || run_id.trim().is_empty() || task_id.trim().is_empty() {
            return false;
        }
        let token_hash = hash_token(trimmed);
        let now = Utc::now();
        let guard = self.entries.lock().await;
        guard
            .get(&token_hash)
            .map(|e| e.expires_at > now && e.run_id == run_id && e.task_id == task_id)
            .unwrap_or(false)
    }

    /// Verify that `token` is active, unexpired, and scoped to `run_id`.
    pub async fn verify_for_run(&self, token: &str, run_id: &str) -> bool {
        let trimmed = token.trim();
        if trimmed.is_empty() || run_id.trim().is_empty() {
            return false;
        }
        let token_hash = hash_token(trimmed);
        let now = Utc::now();
        let guard = self.entries.lock().await;
        guard
            .get(&token_hash)
            .map(|e| e.expires_at > now && e.run_id == run_id)
            .unwrap_or(false)
    }

    /// Revoke a specific token. Returns `true` if the token existed.
    pub async fn revoke(&self, token: &str) -> bool {
        let trimmed = token.trim();
        if trimmed.is_empty() {
            return false;
        }
        let token_hash = hash_token(trimmed);
        self.entries.lock().await.remove(&token_hash).is_some()
    }

    /// Revoke all tokens scoped to `(run_id, task_id)`. Returns count removed.
    pub async fn revoke_for_task(&self, run_id: &str, task_id: &str) -> usize {
        let mut guard = self.entries.lock().await;
        let before = guard.len();
        guard.retain(|_, v| !(v.run_id == run_id && v.task_id == task_id));
        before.saturating_sub(guard.len())
    }

    /// Revoke all tokens scoped to `run_id`. Returns count removed.
    pub async fn revoke_for_run(&self, run_id: &str) -> usize {
        let mut guard = self.entries.lock().await;
        let before = guard.len();
        guard.retain(|_, v| v.run_id != run_id);
        before.saturating_sub(guard.len())
    }
}
