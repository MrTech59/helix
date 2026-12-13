use async_trait::async_trait;
use chrono::Utc;
use reqwest::Client;
use serde_json::{json, Value};

use super::{
    HindsightBank, MemoryCapabilities, MemoryConfig, MemoryHealth, MemoryItem, MemoryProvider,
    MemoryReflectResult, MemoryScope,
};

pub struct HindsightMemoryProvider {
    client: Client,
    config: MemoryConfig,
}

impl HindsightMemoryProvider {
    pub fn new(config: MemoryConfig) -> Self {
        let client = Client::builder()
            .timeout(std::time::Duration::from_secs(15))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self { client, config }
    }

    fn base_url(&self) -> String {
        self.config
            .hindsight_base_url
            .trim()
            .trim_end_matches('/')
            .to_string()
    }

    fn bank_id(&self, scope: &MemoryScope) -> String {
        if let Some(b) = scope
            .bank_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return b.to_string();
        }
        if scope.scope == "project" {
            if let Some(pid) = scope
                .project_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                return format!("helix-project-{}", pid);
            }
        }
        let default_bank = self.config.hindsight_default_bank.trim();
        if default_bank.is_empty() {
            "helix-global".to_string()
        } else {
            default_bank.to_string()
        }
    }

    fn apply_auth(&self, req: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        let key = self.config.hindsight_api_key.trim();
        if key.is_empty() {
            req
        } else {
            req.bearer_auth(key)
        }
    }

    fn parse_items_from_value(val: &Value, scope: &MemoryScope) -> Vec<MemoryItem> {
        let arr = val
            .get("results")
            .and_then(|v| v.as_array())
            .or_else(|| val.get("memories").and_then(|v| v.as_array()))
            .or_else(|| val.get("items").and_then(|v| v.as_array()))
            .or_else(|| val.as_array());

        let Some(items) = arr else {
            return Vec::new();
        };
        let now = Utc::now().to_rfc3339();
        items
            .iter()
            .enumerate()
            .filter_map(|(idx, obj)| {
                let text = obj
                    .get("text")
                    .or_else(|| obj.get("content"))
                    .or_else(|| obj.get("fact"))
                    .and_then(|v| v.as_str())?
                    .trim()
                    .to_string();
                if text.is_empty() {
                    return None;
                }
                let id = obj
                    .get("id")
                    .or_else(|| obj.get("memory_id"))
                    .and_then(|v| v.as_str())
                    .map(String::from)
                    .unwrap_or_else(|| format!("hs-{}", idx));
                let tags = obj
                    .get("tags")
                    .and_then(|t| t.as_array())
                    .map(|a| {
                        a.iter()
                            .filter_map(|x| x.as_str().map(String::from))
                            .collect()
                    })
                    .unwrap_or_default();
                let score = obj.get("score").and_then(|s| s.as_f64());
                let created_at = obj
                    .get("created_at")
                    .and_then(|v| v.as_str())
                    .unwrap_or(&now)
                    .to_string();
                let updated_at = obj
                    .get("updated_at")
                    .and_then(|v| v.as_str())
                    .unwrap_or(&created_at)
                    .to_string();
                Some(MemoryItem {
                    id,
                    scope: scope.scope.clone(),
                    project_id: scope.project_id.clone(),
                    content: text,
                    tags,
                    source: "hindsight".to_string(),
                    pinned: false,
                    score,
                    created_at,
                    updated_at,
                })
            })
            .collect()
    }

    pub async fn list_banks(&self) -> Result<Vec<HindsightBank>, String> {
        let base = self.base_url();
        if base.is_empty() {
            return Err("Hindsight Base URL is empty.".to_string());
        }
        let url = format!("{}/v1/default/banks", base);
        let resp = self
            .apply_auth(self.client.get(&url))
            .send()
            .await
            .map_err(|e| format!("Hindsight list banks failed: {}", e))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Hindsight list banks HTTP {}: {}", status, body));
        }
        let val: Value = resp.json().await.map_err(|e| e.to_string())?;
        let arr = val
            .get("banks")
            .and_then(|v| v.as_array())
            .or_else(|| val.get("items").and_then(|v| v.as_array()))
            .or_else(|| val.as_array());
        let Some(entries) = arr else {
            return Ok(Vec::new());
        };
        let banks = entries
            .iter()
            .filter_map(|item| {
                if let Some(s) = item.as_str() {
                    let trimmed = s.trim();
                    if trimmed.is_empty() {
                        return None;
                    }
                    return Some(HindsightBank {
                        bank_id: trimmed.to_string(),
                        name: None,
                    });
                }
                let bank_id = item
                    .get("bank_id")
                    .or_else(|| item.get("bankId"))
                    .or_else(|| item.get("id"))
                    .and_then(|v| v.as_str())?
                    .trim()
                    .to_string();
                if bank_id.is_empty() {
                    return None;
                }
                let name = item
                    .get("name")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from);
                Some(HindsightBank { bank_id, name })
            })
            .collect();
        Ok(banks)
    }

    pub async fn ensure_bank(
        &self,
        bank_id: &str,
        name: Option<&str>,
    ) -> Result<HindsightBank, String> {
        let base = self.base_url();
        if base.is_empty() {
            return Err("Hindsight Base URL is empty.".to_string());
        }
        let trimmed = bank_id.trim();
        if trimmed.is_empty() {
            return Err("Bank ID cannot be empty.".to_string());
        }
        let display_name = name
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(trimmed);
        let url = format!("{}/v1/default/banks/{}", base, trimmed);
        let payload = json!({ "name": display_name });

        let mut resp = self
            .apply_auth(self.client.put(&url).json(&payload))
            .send()
            .await
            .map_err(|e| format!("Hindsight create bank failed: {}", e))?;
        if resp.status() == reqwest::StatusCode::METHOD_NOT_ALLOWED {
            resp = self
                .apply_auth(self.client.post(&url).json(&payload))
                .send()
                .await
                .map_err(|e| format!("Hindsight create bank failed: {}", e))?;
        }
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Hindsight create bank HTTP {}: {}", status, body));
        }
        Ok(HindsightBank {
            bank_id: trimmed.to_string(),
            name: Some(display_name.to_string()),
        })
    }
}

#[async_trait]
impl MemoryProvider for HindsightMemoryProvider {
    fn id(&self) -> &'static str {
        "hindsight"
    }

    fn name(&self) -> &'static str {
        "Hindsight"
    }

    fn capabilities(&self) -> MemoryCapabilities {
        MemoryCapabilities {
            supports_reflect: true,
            supports_graph: true,
            supports_list: true,
            supports_forget: true,
            supports_clear: true,
            supports_pin: false,
        }
    }

    async fn health_check(&self) -> MemoryHealth {
        let base = self.base_url();
        if base.is_empty() {
            return MemoryHealth {
                ok: false,
                provider: "hindsight".to_string(),
                message: "Hindsight Base URL is empty.".to_string(),
            };
        }

        let health_url = format!("{}/health", base);
        match self.apply_auth(self.client.get(&health_url)).send().await {
            Ok(resp) if resp.status().is_success() => MemoryHealth {
                ok: true,
                provider: "hindsight".to_string(),
                message: format!("Connected to Hindsight at {}", base),
            },
            Ok(resp) => {
                let status = resp.status();
                let banks_url = format!("{}/v1/default/banks", base);
                match self.apply_auth(self.client.get(&banks_url)).send().await {
                    Ok(r2) if r2.status().is_success() => MemoryHealth {
                        ok: true,
                        provider: "hindsight".to_string(),
                        message: format!("Connected to Hindsight at {}", base),
                    },
                    _ => MemoryHealth {
                        ok: false,
                        provider: "hindsight".to_string(),
                        message: format!("Hindsight returned HTTP {}", status),
                    },
                }
            }
            Err(e) => MemoryHealth {
                ok: false,
                provider: "hindsight".to_string(),
                message: format!("Failed to reach {}: {}", base, e),
            },
        }
    }

    async fn retain(
        &self,
        scope: &MemoryScope,
        content: String,
        tags: Vec<String>,
        source: String,
        _pinned: bool,
    ) -> Result<MemoryItem, String> {
        let trimmed = content.trim().to_string();
        if trimmed.is_empty() {
            return Err("Memory content cannot be empty".to_string());
        }
        let bank = self.bank_id(scope);
        let url = format!("{}/v1/default/banks/{}/memories", self.base_url(), bank);
        let payload = json!({
            "items": [{
                "content": trimmed,
                "context": source,
                "tags": tags,
            }]
        });

        let resp = self
            .apply_auth(self.client.post(&url).json(&payload))
            .send()
            .await
            .map_err(|e| format!("Hindsight retain failed: {}", e))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Hindsight retain HTTP {}: {}", status, body));
        }
        let now = Utc::now().to_rfc3339();
        Ok(MemoryItem {
            id: uuid::Uuid::new_v4().to_string(),
            scope: scope.scope.clone(),
            project_id: scope.project_id.clone(),
            content: trimmed,
            tags,
            source,
            pinned: false,
            score: None,
            created_at: now.clone(),
            updated_at: now,
        })
    }

    async fn recall(
        &self,
        scope: &MemoryScope,
        query: &str,
        limit: usize,
    ) -> Result<Vec<MemoryItem>, String> {
        let bank = self.bank_id(scope);
        let url = format!(
            "{}/v1/default/banks/{}/memories/recall",
            self.base_url(),
            bank
        );
        let payload = json!({
            "query": query,
            "limit": limit.max(1),
        });
        let resp = self
            .apply_auth(self.client.post(&url).json(&payload))
            .send()
            .await
            .map_err(|e| format!("Hindsight recall failed: {}", e))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Hindsight recall HTTP {}: {}", status, body));
        }
        let val: Value = resp.json().await.map_err(|e| e.to_string())?;
        Ok(Self::parse_items_from_value(&val, scope))
    }

    async fn reflect(
        &self,
        scope: &MemoryScope,
        query: &str,
    ) -> Result<MemoryReflectResult, String> {
        let bank = self.bank_id(scope);
        let url = format!("{}/v1/default/banks/{}/reflect", self.base_url(), bank);
        let payload = json!({ "query": query });
        let resp = self
            .apply_auth(self.client.post(&url).json(&payload))
            .send()
            .await
            .map_err(|e| format!("Hindsight reflect failed: {}", e))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Hindsight reflect HTTP {}: {}", status, body));
        }
        let val: Value = resp.json().await.map_err(|e| e.to_string())?;
        let text = val
            .get("text")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let based_on = val
            .get("based_on")
            .and_then(|a| a.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| {
                        x.as_str()
                            .map(String::from)
                            .or_else(|| x.get("text").and_then(|t| t.as_str()).map(String::from))
                    })
                    .collect()
            })
            .unwrap_or_default();
        Ok(MemoryReflectResult { text, based_on })
    }

    async fn list(
        &self,
        scope: &MemoryScope,
        query: Option<&str>,
        limit: usize,
    ) -> Result<Vec<MemoryItem>, String> {
        let bank = self.bank_id(scope);
        let mut url = format!(
            "{}/v1/default/banks/{}/memories/list?limit={}",
            self.base_url(),
            bank,
            limit.max(1)
        );
        if let Some(q) = query.map(str::trim).filter(|s| !s.is_empty()) {
            url.push_str("&q=");
            for b in q.as_bytes() {
                if b.is_ascii_alphanumeric() || *b == b'-' || *b == b'_' {
                    url.push(*b as char);
                } else {
                    url.push_str(&format!("%{:02X}", b));
                }
            }
        }
        let resp = self
            .apply_auth(self.client.get(&url))
            .send()
            .await
            .map_err(|e| format!("Hindsight list failed: {}", e))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Hindsight list HTTP {}: {}", status, body));
        }
        let val: Value = resp.json().await.map_err(|e| e.to_string())?;
        Ok(Self::parse_items_from_value(&val, scope))
    }

    async fn set_pinned(&self, _id: &str, _pinned: bool) -> Result<MemoryItem, String> {
        Err("Pinning individual memories is only supported on the Local SQLite provider".to_string())
    }

    async fn forget(&self, scope: &MemoryScope, id: &str) -> Result<(), String> {
        let bank = self.bank_id(scope);
        let url = format!(
            "{}/v1/default/banks/{}/memories/{}",
            self.base_url(),
            bank,
            id
        );
        let resp = self
            .apply_auth(self.client.delete(&url))
            .send()
            .await
            .map_err(|e| format!("Hindsight forget failed: {}", e))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Hindsight forget HTTP {}: {}", status, body));
        }
        Ok(())
    }

    async fn clear(&self, scope: &MemoryScope) -> Result<usize, String> {
        let bank = self.bank_id(scope);
        let url = format!("{}/v1/default/banks/{}/memories", self.base_url(), bank);
        let resp = self
            .apply_auth(self.client.delete(&url))
            .send()
            .await
            .map_err(|e| format!("Hindsight clear failed: {}", e))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Hindsight clear HTTP {}: {}", status, body));
        }
        Ok(0)
    }
}
