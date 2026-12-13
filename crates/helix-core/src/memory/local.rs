use async_trait::async_trait;
use chrono::Utc;
use sqlx::{query, query_as};
use uuid::Uuid;

use crate::db::Db;

use super::{
    MemoryCapabilities, MemoryHealth, MemoryItem, MemoryProvider, MemoryReflectResult, MemoryScope,
};

pub struct LocalSqliteMemoryProvider {
    db: Db,
}

impl LocalSqliteMemoryProvider {
    pub fn new(db: Db) -> Self {
        Self { db }
    }
}

#[derive(sqlx::FromRow)]
struct MemoryRow {
    id: String,
    scope: String,
    project_id: Option<String>,
    content: String,
    tags: String,
    source: String,
    pinned: i64,
    created_at: String,
    updated_at: String,
}

impl MemoryRow {
    fn into_item(self, score: Option<f64>) -> MemoryItem {
        let tags: Vec<String> = serde_json::from_str(&self.tags).unwrap_or_default();
        MemoryItem {
            id: self.id,
            scope: self.scope,
            project_id: self.project_id,
            content: self.content,
            tags,
            source: self.source,
            pinned: self.pinned != 0,
            score,
            created_at: self.created_at,
            updated_at: self.updated_at,
        }
    }
}

fn tokenize(s: &str) -> Vec<String> {
    s.to_ascii_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| w.len() >= 2)
        .map(String::from)
        .collect()
}

#[async_trait]
impl MemoryProvider for LocalSqliteMemoryProvider {
    fn id(&self) -> &'static str {
        "local"
    }

    fn name(&self) -> &'static str {
        "Local SQLite"
    }

    fn capabilities(&self) -> MemoryCapabilities {
        MemoryCapabilities {
            supports_reflect: true,
            supports_graph: false,
            supports_list: true,
            supports_forget: true,
            supports_clear: true,
            supports_pin: true,
        }
    }

    async fn health_check(&self) -> MemoryHealth {
        match query("SELECT 1").execute(&self.db).await {
            Ok(_) => MemoryHealth {
                ok: true,
                provider: "local".to_string(),
                message: "Local SQLite memory store is ready.".to_string(),
            },
            Err(e) => MemoryHealth {
                ok: false,
                provider: "local".to_string(),
                message: format!("SQLite error: {}", e),
            },
        }
    }

    async fn retain(
        &self,
        scope: &MemoryScope,
        content: String,
        tags: Vec<String>,
        source: String,
        pinned: bool,
    ) -> Result<MemoryItem, String> {
        let trimmed = content.trim();
        if trimmed.is_empty() {
            return Err("Memory content cannot be empty".to_string());
        }
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        let tags_json = serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_string());
        let normalized_scope = if scope.scope == "project" && scope.project_id.is_some() {
            "project"
        } else {
            "global"
        };
        let pid = if normalized_scope == "project" {
            scope.project_id.clone()
        } else {
            None
        };

        query(
            "INSERT INTO memories (id, scope, project_id, content, tags, source, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(normalized_scope)
        .bind(&pid)
        .bind(trimmed)
        .bind(&tags_json)
        .bind(&source)
        .bind(if pinned { 1i64 } else { 0i64 })
        .bind(&now)
        .bind(&now)
        .execute(&self.db)
        .await
        .map_err(|e| e.to_string())?;

        Ok(MemoryItem {
            id,
            scope: normalized_scope.to_string(),
            project_id: pid,
            content: trimmed.to_string(),
            tags,
            source,
            pinned,
            score: None,
            created_at: now.clone(),
            updated_at: now,
        })
    }

    async fn recall(
        &self,
        scope: &MemoryScope,
        query_text: &str,
        limit: usize,
    ) -> Result<Vec<MemoryItem>, String> {
        let rows = self.fetch_scope_rows(scope).await?;
        let tokens = tokenize(query_text);
        let q_lower = query_text.trim().to_ascii_lowercase();

        let mut scored: Vec<(f64, MemoryItem)> = rows
            .into_iter()
            .filter_map(|row| {
                let hay = format!("{} {}", row.content, row.tags).to_ascii_lowercase();
                let mut score = if row.pinned != 0 { 1.5 } else { 0.0 };
                if !q_lower.is_empty() && hay.contains(&q_lower) {
                    score += 3.0;
                }
                for tok in &tokens {
                    if hay.contains(tok.as_str()) {
                        score += 1.0;
                    }
                }
                if score > 0.0 || q_lower.is_empty() {
                    Some((score, row.into_item(Some(score))))
                } else {
                    None
                }
            })
            .collect();

        scored.sort_by(|a, b| {
            b.0.partial_cmp(&a.0)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| b.1.updated_at.cmp(&a.1.updated_at))
        });

        Ok(scored
            .into_iter()
            .take(limit.max(1))
            .map(|(_, item)| item)
            .collect())
    }

    async fn reflect(
        &self,
        scope: &MemoryScope,
        query_text: &str,
    ) -> Result<MemoryReflectResult, String> {
        let matches = self.recall(scope, query_text, 5).await?;
        if matches.is_empty() {
            return Ok(MemoryReflectResult {
                text: "No matching memories found in local store.".to_string(),
                based_on: Vec::new(),
            });
        }
        let bullets: Vec<String> = matches.iter().map(|m| format!("- {}", m.content)).collect();
        let ids: Vec<String> = matches.iter().map(|m| m.id.clone()).collect();
        Ok(MemoryReflectResult {
            text: format!("Relevant local memories:\n{}", bullets.join("\n")),
            based_on: ids,
        })
    }

    async fn list(
        &self,
        scope: &MemoryScope,
        query_text: Option<&str>,
        limit: usize,
    ) -> Result<Vec<MemoryItem>, String> {
        let rows = self.fetch_scope_rows(scope).await?;
        let needle = query_text
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_ascii_lowercase());

        let items: Vec<MemoryItem> = rows
            .into_iter()
            .filter(|row| match &needle {
                Some(n) => {
                    row.content.to_ascii_lowercase().contains(n)
                        || row.tags.to_ascii_lowercase().contains(n)
                }
                None => true,
            })
            .take(limit.max(1))
            .map(|row| row.into_item(None))
            .collect();
        Ok(items)
    }

    async fn set_pinned(&self, id: &str, pinned: bool) -> Result<MemoryItem, String> {
        let now = Utc::now().to_rfc3339();
        query("UPDATE memories SET pinned = ?, updated_at = ? WHERE id = ?")
            .bind(if pinned { 1i64 } else { 0i64 })
            .bind(&now)
            .bind(id)
            .execute(&self.db)
            .await
            .map_err(|e| e.to_string())?;

        let row = query_as::<_, MemoryRow>("SELECT * FROM memories WHERE id = ?")
            .bind(id)
            .fetch_optional(&self.db)
            .await
            .map_err(|e| e.to_string())?
            .ok_or_else(|| format!("Memory '{}' not found", id))?;
        Ok(row.into_item(None))
    }

    async fn forget(&self, _scope: &MemoryScope, id: &str) -> Result<(), String> {
        query("DELETE FROM memories WHERE id = ?")
            .bind(id)
            .execute(&self.db)
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    async fn clear(&self, scope: &MemoryScope) -> Result<usize, String> {
        let res = if scope.scope == "project" {
            let pid = scope.project_id.as_deref().unwrap_or("");
            query("DELETE FROM memories WHERE scope = 'project' AND project_id = ?")
                .bind(pid)
                .execute(&self.db)
                .await
                .map_err(|e| e.to_string())?
        } else {
            query("DELETE FROM memories WHERE scope = 'global'")
                .execute(&self.db)
                .await
                .map_err(|e| e.to_string())?
        };
        Ok(res.rows_affected() as usize)
    }
}

impl LocalSqliteMemoryProvider {
    async fn fetch_scope_rows(&self, scope: &MemoryScope) -> Result<Vec<MemoryRow>, String> {
        if scope.scope == "project" {
            let pid = scope.project_id.as_deref().unwrap_or("");
            query_as::<_, MemoryRow>(
                "SELECT * FROM memories WHERE (scope = 'project' AND project_id = ?) OR scope = 'global' ORDER BY pinned DESC, updated_at DESC",
            )
            .bind(pid)
            .fetch_all(&self.db)
            .await
            .map_err(|e| e.to_string())
        } else {
            query_as::<_, MemoryRow>(
                "SELECT * FROM memories WHERE scope = 'global' ORDER BY pinned DESC, updated_at DESC",
            )
            .fetch_all(&self.db)
            .await
            .map_err(|e| e.to_string())
        }
    }
}
