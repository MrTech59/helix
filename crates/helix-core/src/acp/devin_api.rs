use chrono::Utc;
use reqwest::multipart::{Form, Part};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;

pub const DEFAULT_DEVIN_WS_URL: &str = "wss://api.devin.ai/acp/live";
pub const DEFAULT_DEVIN_API_BASE_URL: &str = "https://api.devin.ai/v3";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DevinCloudConfig {
    /// Devin Personal Access Token (`cog_...`) or `$SECRET:...` reference.
    #[serde(default)]
    pub token: String,
    /// Optional default Devin organization ID (`org-...`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub org_id: Option<String>,
    /// Optional override for the ACP WebSocket endpoint.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ws_url: Option<String>,
    /// Optional override for the REST v3 base URL.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub api_base_url: Option<String>,
    /// Optional default repositories (e.g. `org/repo` or full GitHub URLs).
    #[serde(default)]
    pub default_repos: Vec<String>,
}

impl DevinCloudConfig {
    pub fn effective_ws_url(&self) -> String {
        self.ws_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(DEFAULT_DEVIN_WS_URL)
            .to_string()
    }

    pub fn effective_api_base_url(&self) -> String {
        self.api_base_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(DEFAULT_DEVIN_API_BASE_URL)
            .trim_end_matches('/')
            .to_string()
    }

    pub fn effective_org_id(&self, project_override: Option<&ProjectDevinConfig>) -> Option<String> {
        project_override
            .map(|p| p.org_id.trim())
            .filter(|s| !s.is_empty())
            .map(String::from)
            .or_else(|| {
                self.org_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from)
            })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDevinConfig {
    pub project_id: String,
    #[serde(default)]
    pub org_id: String,
    #[serde(default)]
    pub repos: Vec<String>,
    #[serde(default)]
    pub playbook_id: String,
    #[serde(default)]
    pub playbook_title: String,
    #[serde(default)]
    pub snapshot_id: String,
    #[serde(default)]
    pub snapshot_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_acu_limit: Option<i64>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub updated_at: String,
}

impl ProjectDevinConfig {
    pub fn empty_for(project_id: impl Into<String>) -> Self {
        Self {
            project_id: project_id.into(),
            org_id: String::new(),
            repos: Vec::new(),
            playbook_id: String::new(),
            playbook_title: String::new(),
            snapshot_id: String::new(),
            snapshot_name: String::new(),
            max_acu_limit: None,
            tags: Vec::new(),
            updated_at: Utc::now().to_rfc3339(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DevinPullRequest {
    #[serde(alias = "pr_url")]
    pub pr_url: String,
    #[serde(default, alias = "pr_state")]
    pub pr_state: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DevinSessionInfo {
    #[serde(alias = "session_id")]
    pub session_id: String,
    #[serde(default, alias = "org_id")]
    pub org_id: Option<String>,
    #[serde(default)]
    pub status: String,
    #[serde(default, alias = "status_detail")]
    pub status_detail: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default, alias = "acus_consumed")]
    pub acus_consumed: Option<f64>,
    #[serde(default, alias = "session_size")]
    pub session_size: Option<String>,
    #[serde(default, alias = "num_user_messages")]
    pub num_user_messages: Option<i64>,
    #[serde(default, alias = "num_devin_messages")]
    pub num_devin_messages: Option<i64>,
    #[serde(default, alias = "devin_mode")]
    pub devin_mode: Option<String>,
    #[serde(default, alias = "pull_requests")]
    pub pull_requests: Vec<DevinPullRequest>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default, alias = "created_at")]
    pub created_at: Option<Value>,
    #[serde(default, alias = "updated_at")]
    pub updated_at: Option<Value>,
}

impl DevinSessionInfo {
    pub fn web_url(&self) -> String {
        if let Some(ref u) = self.url {
            if !u.trim().is_empty() {
                return u.clone();
            }
        }
        let clean_id = self
            .session_id
            .strip_prefix("devin-")
            .unwrap_or(&self.session_id);
        format!("https://app.devin.ai/sessions/{}", clean_id)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DevinSessionListPage {
    pub items: Vec<DevinSessionInfo>,
    #[serde(default, alias = "end_cursor")]
    pub end_cursor: Option<String>,
    #[serde(default, alias = "has_next_page")]
    pub has_next_page: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct DevinCreateSessionRequest {
    pub prompt: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub playbook_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub snapshot_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repos: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_acu_limit: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attachment_urls: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DevinCreateSessionResponse {
    #[serde(alias = "session_id")]
    pub session_id: String,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DevinMessage {
    pub id: Option<String>,
    pub role: String,
    pub content: String,
    pub timestamp: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DevinRepository {
    #[serde(default)]
    pub id: Option<String>,
    pub full_name: String,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub default_branch: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DevinPlaybook {
    pub playbook_id: String,
    pub title: String,
    #[serde(default)]
    pub body: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DevinBlueprint {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DevinSessionAttachment {
    #[serde(alias = "attachment_id")]
    pub attachment_id: String,
    pub name: String,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default, alias = "content_type")]
    pub content_type: Option<String>,
    #[serde(default)]
    pub source: Option<String>,
}

#[derive(Debug, Clone)]
pub struct DevinDownloadedAttachment {
    pub name: String,
    pub mime_type: String,
    pub bytes: Vec<u8>,
    pub size_bytes: u64,
}

/// Parses a Devin attachment URL into `(attachment_uuid, filename)`.
/// Supports:
/// - `https://app.devin.ai/attachments/{uuid}/{name}`
/// - `https://api.devin.ai/v1/attachments/{uuid}/{name}`
/// - `https://api.devin.ai/v3/organizations/{org_id}/attachments/{uuid}/{name}`
/// - Optional `ATTACHMENT:"<url>"` wrapper.
pub fn parse_devin_attachment_url(raw: &str) -> Option<(String, String)> {
    let trimmed = raw.trim();
    let unwrapped = trimmed
        .strip_prefix("ATTACHMENT:")
        .map(|s| s.trim().trim_matches('"').trim_matches('\''))
        .unwrap_or(trimmed);
    let parsed = reqwest::Url::parse(unwrapped).ok()?;
    let host = parsed.host_str()?.to_ascii_lowercase();
    if host != "app.devin.ai" && host != "api.devin.ai" && !host.ends_with(".devin.ai") {
        return None;
    }
    let segs: Vec<&str> = parsed
        .path_segments()
        .map(|it| it.filter(|s| !s.is_empty()).collect())
        .unwrap_or_default();
    let att_idx = segs.iter().position(|&s| s == "attachments")?;
    let uuid = segs.get(att_idx + 1)?.trim();
    let name = segs.get(att_idx + 2)?.trim();
    if uuid.is_empty() || name.is_empty() {
        return None;
    }
    Some((uuid.to_string(), name.to_string()))
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DevinOrgResources {
    pub repositories: Vec<DevinRepository>,
    pub playbooks: Vec<DevinPlaybook>,
    pub blueprints: Vec<DevinBlueprint>,
}

#[derive(Clone)]
pub struct DevinApiClient {
    http: reqwest::Client,
    base_url: String,
    token: String,
}

impl DevinApiClient {
    pub fn new(token: impl Into<String>, base_url: Option<String>) -> Result<Self, String> {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .map_err(|e| format!("Failed to create HTTP client: {}", e))?;
        let base = base_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(DEFAULT_DEVIN_API_BASE_URL)
            .trim_end_matches('/')
            .to_string();
        Ok(Self {
            http,
            base_url: base,
            token: token.into().trim().to_string(),
        })
    }

    pub fn from_config(config: &DevinCloudConfig) -> Result<Self, String> {
        Self::new(config.token.clone(), Some(config.effective_api_base_url()))
    }

    fn auth_header(&self) -> String {
        format!("Bearer {}", self.token)
    }

    fn check_token(&self) -> Result<(), String> {
        if self.token.is_empty() {
            return Err("Missing Devin API token (cog_...)".to_string());
        }
        Ok(())
    }

    async fn parse_json_response(resp: reqwest::Response) -> Result<Value, String> {
        let status = resp.status();
        let text = resp
            .text()
            .await
            .map_err(|e| format!("Failed to read Devin API response: {}", e))?;
        if !status.is_success() {
            let detail = serde_json::from_str::<Value>(&text)
                .ok()
                .and_then(|v| {
                    v.get("detail")
                        .or_else(|| v.get("message"))
                        .or_else(|| v.get("error"))
                        .and_then(|d| d.as_str())
                        .map(String::from)
                })
                .unwrap_or_else(|| text.chars().take(240).collect());
            return Err(format!("Devin API {} error: {}", status.as_u16(), detail));
        }
        if text.trim().is_empty() {
            return Ok(Value::Null);
        }
        serde_json::from_str(&text)
            .map_err(|e| format!("Invalid JSON from Devin API: {}", e))
    }

    pub async fn get_session(
        &self,
        org_id: &str,
        devin_id: &str,
    ) -> Result<DevinSessionInfo, String> {
        self.check_token()?;
        // Prefer `/sessions/insights?session_ids=...` so we also receive
        // `session_size`, `num_user_messages`, `num_devin_messages`, and `devin_mode`
        // in a single request; fall back to `/sessions/{devin_id}` if unavailable.
        let insights_url = format!(
            "{}/organizations/{}/sessions/insights?session_ids={}",
            self.base_url,
            org_id,
            urlencoding_simple(devin_id)
        );
        if let Ok(resp) = self
            .http
            .get(&insights_url)
            .header("Authorization", self.auth_header())
            .send()
            .await
        {
            if let Ok(val) = Self::parse_json_response(resp).await {
                if let Some(first) = val
                    .get("items")
                    .and_then(|v| v.as_array())
                    .and_then(|arr| arr.first())
                {
                    if let Some(info) = parse_session_info(first) {
                        return Ok(info);
                    }
                }
            }
        }

        let url = format!(
            "{}/organizations/{}/sessions/{}",
            self.base_url, org_id, devin_id
        );
        let resp = self
            .http
            .get(&url)
            .header("Authorization", self.auth_header())
            .send()
            .await
            .map_err(|e| format!("Devin get_session failed: {}", e))?;
        let val = Self::parse_json_response(resp).await?;
        parse_session_info(&val)
            .ok_or_else(|| "Unexpected Devin session response format".to_string())
    }

    pub async fn list_sessions(
        &self,
        org_id: &str,
        first: Option<u32>,
        after: Option<&str>,
    ) -> Result<DevinSessionListPage, String> {
        self.check_token()?;
        let mut url = format!("{}/organizations/{}/sessions", self.base_url, org_id);
        let mut params: Vec<(&str, String)> = Vec::new();
        if let Some(f) = first {
            params.push(("first", f.to_string()));
        }
        if let Some(a) = after.filter(|s| !s.trim().is_empty()) {
            params.push(("after", a.to_string()));
        }
        if !params.is_empty() {
            let query = params
                .iter()
                .map(|(k, v)| format!("{}={}", k, urlencoding_simple(v)))
                .collect::<Vec<_>>()
                .join("&");
            url.push('?');
            url.push_str(&query);
        }
        let resp = self
            .http
            .get(&url)
            .header("Authorization", self.auth_header())
            .send()
            .await
            .map_err(|e| format!("Devin list_sessions failed: {}", e))?;
        let val = Self::parse_json_response(resp).await?;
        let raw_items = val
            .get("items")
            .or_else(|| val.get("sessions"))
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        let items = raw_items
            .iter()
            .filter_map(parse_session_info)
            .collect::<Vec<_>>();
        let end_cursor = val
            .get("end_cursor")
            .or_else(|| val.get("endCursor"))
            .and_then(|v| v.as_str())
            .map(String::from);
        let has_next_page = val
            .get("has_next_page")
            .or_else(|| val.get("hasNextPage"))
            .and_then(|v| v.as_bool())
            .unwrap_or(end_cursor.is_some());
        Ok(DevinSessionListPage {
            items,
            end_cursor,
            has_next_page,
        })
    }

    pub async fn create_session(
        &self,
        org_id: &str,
        req: &DevinCreateSessionRequest,
    ) -> Result<DevinCreateSessionResponse, String> {
        self.check_token()?;
        let url = format!("{}/organizations/{}/sessions", self.base_url, org_id);
        let resp = self
            .http
            .post(&url)
            .header("Authorization", self.auth_header())
            .json(req)
            .send()
            .await
            .map_err(|e| format!("Devin create_session failed: {}", e))?;
        let val = Self::parse_json_response(resp).await?;
        let session_id = val
            .get("session_id")
            .or_else(|| val.get("sessionId"))
            .or_else(|| val.get("devin_id"))
            .and_then(|v| v.as_str())
            .map(String::from)
            .ok_or_else(|| "Devin create_session response missing session_id".to_string())?;
        let session_url = val
            .get("url")
            .and_then(|v| v.as_str())
            .map(String::from);
        let status = val
            .get("status")
            .and_then(|v| v.as_str())
            .map(String::from);
        Ok(DevinCreateSessionResponse {
            session_id,
            url: session_url,
            status,
        })
    }

    pub async fn send_message(
        &self,
        org_id: &str,
        devin_id: &str,
        message: &str,
        attachment_urls: Vec<String>,
    ) -> Result<(), String> {
        self.check_token()?;
        let url = format!(
            "{}/organizations/{}/sessions/{}/messages",
            self.base_url, org_id, devin_id
        );
        let body = if attachment_urls.is_empty() {
            json!({ "message": message })
        } else {
            json!({ "message": message, "attachment_urls": attachment_urls })
        };
        let resp = self
            .http
            .post(&url)
            .header("Authorization", self.auth_header())
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Devin send_message failed: {}", e))?;
        let _ = Self::parse_json_response(resp).await?;
        Ok(())
    }

    pub async fn list_messages(
        &self,
        org_id: &str,
        devin_id: &str,
        first: Option<u32>,
    ) -> Result<Vec<DevinMessage>, String> {
        self.check_token()?;
        let page_size = first.unwrap_or(100);
        let mut all_msgs = Vec::new();
        let mut after: Option<String> = None;

        for _ in 0..5 {
            let mut url = format!(
                "{}/organizations/{}/sessions/{}/messages?first={}",
                self.base_url, org_id, devin_id, page_size
            );
            if let Some(ref cursor) = after {
                url.push_str(&format!("&after={}", urlencoding_simple(cursor)));
            }
            let resp = self
                .http
                .get(&url)
                .header("Authorization", self.auth_header())
                .send()
                .await
                .map_err(|e| format!("Devin list_messages failed: {}", e))?;
            let val = Self::parse_json_response(resp).await?;
            let raw_items = val
                .get("items")
                .or_else(|| val.get("messages"))
                .and_then(|v| v.as_array())
                .or_else(|| val.as_array())
                .cloned()
                .unwrap_or_default();
            all_msgs.extend(raw_items.iter().filter_map(parse_message));

            let has_next = val
                .get("has_next_page")
                .or_else(|| val.get("hasNextPage"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let next_cursor = val
                .get("end_cursor")
                .or_else(|| val.get("endCursor"))
                .and_then(|v| v.as_str())
                .map(String::from);
            if !has_next || next_cursor.is_none() {
                break;
            }
            after = next_cursor;
        }
        Ok(all_msgs)
    }

    pub async fn archive_session(&self, org_id: &str, devin_id: &str) -> Result<(), String> {
        self.check_token()?;
        let url = format!(
            "{}/organizations/{}/sessions/{}/archive",
            self.base_url, org_id, devin_id
        );
        let resp = self
            .http
            .post(&url)
            .header("Authorization", self.auth_header())
            .send()
            .await
            .map_err(|e| format!("Devin archive_session failed: {}", e))?;
        let _ = Self::parse_json_response(resp).await?;
        Ok(())
    }

    pub async fn unarchive_session(&self, org_id: &str, devin_id: &str) -> Result<(), String> {
        self.check_token()?;
        let url = format!(
            "{}/organizations/{}/sessions/{}/unarchive",
            self.base_url, org_id, devin_id
        );
        let resp = self
            .http
            .post(&url)
            .header("Authorization", self.auth_header())
            .send()
            .await
            .map_err(|e| format!("Devin unarchive_session failed: {}", e))?;
        let _ = Self::parse_json_response(resp).await?;
        Ok(())
    }

    pub async fn terminate_session(&self, org_id: &str, devin_id: &str) -> Result<(), String> {
        self.check_token()?;
        let url = format!(
            "{}/organizations/{}/sessions/{}",
            self.base_url, org_id, devin_id
        );
        let resp = self
            .http
            .delete(&url)
            .header("Authorization", self.auth_header())
            .send()
            .await
            .map_err(|e| format!("Devin terminate_session failed: {}", e))?;
        let _ = Self::parse_json_response(resp).await?;
        Ok(())
    }

    pub async fn upload_attachment(
        &self,
        org_id: &str,
        filename: String,
        bytes: Vec<u8>,
        content_type: Option<&str>,
    ) -> Result<String, String> {
        self.check_token()?;
        let url = format!("{}/organizations/{}/attachments", self.base_url, org_id);
        let mut part = Part::bytes(bytes).file_name(filename);
        if let Some(ct) = content_type.filter(|s| !s.trim().is_empty()) {
            part = part
                .mime_str(ct)
                .map_err(|e| format!("Invalid attachment MIME type: {}", e))?;
        }
        let form = Form::new().part("file", part);
        let resp = self
            .http
            .post(&url)
            .header("Authorization", self.auth_header())
            .multipart(form)
            .send()
            .await
            .map_err(|e| format!("Devin upload_attachment failed: {}", e))?;
        let status = resp.status();
        let text = resp
            .text()
            .await
            .map_err(|e| format!("Failed to read attachment response: {}", e))?;
        if !status.is_success() {
            return Err(format!(
                "Devin upload_attachment {} error: {}",
                status.as_u16(),
                text.chars().take(240).collect::<String>()
            ));
        }
        // Devin may return either a raw URL string or JSON `{ "url": "..." }` / `{ "attachment_url": "..." }`.
        if let Ok(val) = serde_json::from_str::<Value>(&text) {
            if let Some(u) = val
                .as_str()
                .or_else(|| val.get("url").and_then(|v| v.as_str()))
                .or_else(|| val.get("attachment_url").and_then(|v| v.as_str()))
            {
                return Ok(u.to_string());
            }
        }
        let trimmed = text.trim().trim_matches('"');
        if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
            return Ok(trimmed.to_string());
        }
        Err("Devin upload_attachment did not return an attachment URL".to_string())
    }

    pub async fn list_session_attachments(
        &self,
        org_id: &str,
        devin_id: &str,
    ) -> Result<Vec<DevinSessionAttachment>, String> {
        self.check_token()?;
        let url = format!(
            "{}/organizations/{}/sessions/{}/attachments",
            self.base_url,
            org_id,
            urlencoding_simple(devin_id)
        );
        let resp = self
            .http
            .get(&url)
            .header("Authorization", self.auth_header())
            .send()
            .await
            .map_err(|e| format!("Devin list_session_attachments failed: {}", e))?;
        let val = Self::parse_json_response(resp).await?;
        let arr = val
            .as_array()
            .or_else(|| val.get("items").and_then(|v| v.as_array()))
            .or_else(|| val.get("attachments").and_then(|v| v.as_array()))
            .cloned()
            .unwrap_or_default();
        let mut out = Vec::new();
        for item in arr {
            if let Ok(att) = serde_json::from_value::<DevinSessionAttachment>(item) {
                if !att.attachment_id.is_empty() && !att.name.is_empty() {
                    out.push(att);
                }
            }
        }
        Ok(out)
    }

    pub async fn download_attachment(
        &self,
        org_id: &str,
        uuid: &str,
        name: &str,
        max_bytes: u64,
    ) -> Result<DevinDownloadedAttachment, String> {
        self.check_token()?;
        let url = format!(
            "{}/organizations/{}/attachments/{}/{}",
            self.base_url,
            org_id,
            urlencoding_simple(uuid),
            urlencoding_simple(name)
        );
        let resp = self
            .http
            .get(&url)
            .header("Authorization", self.auth_header())
            .send()
            .await
            .map_err(|e| format!("Devin download_attachment failed: {}", e))?;
        let status = resp.status();
        if !status.is_success() {
            let text = resp.text().await.unwrap_or_default();
            return Err(format!(
                "Devin download_attachment {} error: {}",
                status.as_u16(),
                text.chars().take(240).collect::<String>()
            ));
        }
        if let Some(cl) = resp.content_length() {
            if cl > max_bytes {
                return Err(format!(
                    "File exceeds {} MB download limit ({} bytes)",
                    max_bytes / (1024 * 1024),
                    cl
                ));
            }
        }
        let mime_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "application/octet-stream".to_string());
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed to read Devin attachment stream: {}", e))?;
        let size_bytes = bytes.len() as u64;
        if size_bytes > max_bytes {
            return Err(format!(
                "File exceeds {} MB download limit ({} bytes)",
                max_bytes / (1024 * 1024),
                size_bytes
            ));
        }
        Ok(DevinDownloadedAttachment {
            name: name.to_string(),
            mime_type,
            bytes: bytes.to_vec(),
            size_bytes,
        })
    }

    pub async fn list_repositories(&self, org_id: &str) -> Result<Vec<DevinRepository>, String> {
        self.check_token()?;
        let url = format!(
            "{}/organizations/{}/repositories?first=100",
            self.base_url, org_id
        );
        let resp = self
            .http
            .get(&url)
            .header("Authorization", self.auth_header())
            .send()
            .await
            .map_err(|e| format!("Devin list_repositories failed: {}", e))?;
        let val = Self::parse_json_response(resp).await?;
        let raw_items = val
            .get("items")
            .or_else(|| val.get("data"))
            .or_else(|| val.get("repositories"))
            .and_then(|v| v.as_array())
            .or_else(|| val.as_array())
            .cloned()
            .unwrap_or_default();
        Ok(raw_items
            .iter()
            .filter_map(|item| {
                let full_name = item
                    .get("full_name")
                    .or_else(|| item.get("qualified_name"))
                    .or_else(|| item.get("name"))
                    .or_else(|| item.get("repo"))
                    .or_else(|| item.get("repo_name"))
                    .or_else(|| item.get("url"))
                    .and_then(|v| v.as_str())?
                    .trim()
                    .to_string();
                if full_name.is_empty() {
                    return None;
                }
                let full_name = if !full_name.contains('/') {
                    if let Some(owner) = item
                        .get("owner")
                        .or_else(|| item.get("repo_owner"))
                        .or_else(|| item.get("org"))
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                    {
                        format!("{}/{}", owner, full_name)
                    } else {
                        full_name
                    }
                } else {
                    full_name
                };
                Some(DevinRepository {
                    id: item
                        .get("id")
                        .or_else(|| item.get("provider_repository_id"))
                        .and_then(|v| v.as_str())
                        .map(String::from),
                    full_name,
                    url: item.get("url").and_then(|v| v.as_str()).map(String::from),
                    default_branch: item
                        .get("default_branch")
                        .and_then(|v| v.as_str())
                        .map(String::from),
                })
            })
            .collect())
    }

    pub async fn list_playbooks(&self, org_id: &str) -> Result<Vec<DevinPlaybook>, String> {
        self.check_token()?;
        let org_url = format!("{}/organizations/{}/playbooks", self.base_url, org_id);
        let resp = self
            .http
            .get(&org_url)
            .header("Authorization", self.auth_header())
            .send()
            .await
            .map_err(|e| format!("Devin list_playbooks failed: {}", e))?;
        let val = match Self::parse_json_response(resp).await {
            Ok(v) => v,
            Err(_) => {
                // Fallback to enterprise playbooks endpoint if org endpoint is unavailable.
                let ent_url = format!("{}/enterprise/playbooks?first=100", self.base_url);
                let ent_resp = self
                    .http
                    .get(&ent_url)
                    .header("Authorization", self.auth_header())
                    .send()
                    .await
                    .map_err(|e| format!("Devin list_playbooks (enterprise) failed: {}", e))?;
                Self::parse_json_response(ent_resp).await?
            }
        };
        let raw_items = val
            .get("items")
            .or_else(|| val.get("playbooks"))
            .and_then(|v| v.as_array())
            .or_else(|| val.as_array())
            .cloned()
            .unwrap_or_default();
        Ok(raw_items
            .iter()
            .filter_map(|item| {
                let playbook_id = item
                    .get("playbook_id")
                    .or_else(|| item.get("id"))
                    .and_then(|v| v.as_str())?
                    .trim()
                    .to_string();
                if playbook_id.is_empty() {
                    return None;
                }
                let title = item
                    .get("title")
                    .or_else(|| item.get("name"))
                    .and_then(|v| v.as_str())
                    .unwrap_or(&playbook_id)
                    .to_string();
                Some(DevinPlaybook {
                    playbook_id,
                    title,
                    body: item.get("body").and_then(|v| v.as_str()).map(String::from),
                })
            })
            .collect())
    }

    pub async fn list_blueprints(&self, org_id: &str) -> Result<Vec<DevinBlueprint>, String> {
        self.check_token()?;
        let url = format!(
            "{}/organizations/{}/snapshot-setup/blueprints",
            self.base_url, org_id
        );
        let resp = self
            .http
            .get(&url)
            .header("Authorization", self.auth_header())
            .send()
            .await
            .map_err(|e| format!("Devin list_blueprints failed: {}", e))?;
        let val = Self::parse_json_response(resp).await?;
        let raw_items = val
            .get("items")
            .or_else(|| val.get("data"))
            .or_else(|| val.get("blueprints"))
            .and_then(|v| v.as_array())
            .or_else(|| val.as_array())
            .cloned()
            .unwrap_or_default();
        Ok(raw_items
            .iter()
            .filter_map(|item| {
                let id = item
                    .get("id")
                    .or_else(|| item.get("blueprint_id"))
                    .or_else(|| item.get("snapshot_id"))
                    .and_then(|v| v.as_str())?
                    .trim()
                    .to_string();
                if id.is_empty() {
                    return None;
                }
                let name = item
                    .get("name")
                    .or_else(|| item.get("title"))
                    .and_then(|v| v.as_str())
                    .unwrap_or(&id)
                    .to_string();
                Some(DevinBlueprint {
                    id,
                    name,
                    description: item
                        .get("description")
                        .and_then(|v| v.as_str())
                        .map(String::from),
                    status: item
                        .get("status")
                        .and_then(|v| v.as_str())
                        .map(String::from),
                })
            })
            .collect())
    }

    pub async fn list_org_resources(&self, org_id: &str) -> DevinOrgResources {
        let (repos, playbooks, blueprints) = tokio::join!(
            self.list_repositories(org_id),
            self.list_playbooks(org_id),
            self.list_blueprints(org_id),
        );
        DevinOrgResources {
            repositories: repos.unwrap_or_default(),
            playbooks: playbooks.unwrap_or_default(),
            blueprints: blueprints.unwrap_or_default(),
        }
    }
}

fn urlencoding_simple(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn parse_session_info(val: &Value) -> Option<DevinSessionInfo> {
    let session_id = val
        .get("session_id")
        .or_else(|| val.get("sessionId"))
        .or_else(|| val.get("devin_id"))
        .and_then(|v| v.as_str())?
        .to_string();
    let pull_requests = val
        .get("pull_requests")
        .or_else(|| val.get("pullRequests"))
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|pr| {
                    let pr_url = pr
                        .get("pr_url")
                        .or_else(|| pr.get("prUrl"))
                        .or_else(|| pr.get("url"))
                        .and_then(|v| v.as_str())?
                        .to_string();
                    let pr_state = pr
                        .get("pr_state")
                        .or_else(|| pr.get("prState"))
                        .or_else(|| pr.get("state"))
                        .and_then(|v| v.as_str())
                        .map(String::from);
                    Some(DevinPullRequest { pr_url, pr_state })
                })
                .collect()
        })
        .unwrap_or_default();
    let tags = val
        .get("tags")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|t| t.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();
    Some(DevinSessionInfo {
        session_id,
        org_id: val
            .get("org_id")
            .or_else(|| val.get("orgId"))
            .and_then(|v| v.as_str())
            .map(String::from),
        status: val
            .get("status")
            .and_then(|v| v.as_str())
            .unwrap_or("unknown")
            .to_string(),
        status_detail: val
            .get("status_detail")
            .or_else(|| val.get("statusDetail"))
            .and_then(|v| v.as_str())
            .map(String::from),
        title: val.get("title").and_then(|v| v.as_str()).map(String::from),
        url: val.get("url").and_then(|v| v.as_str()).map(String::from),
        acus_consumed: val
            .get("acus_consumed")
            .or_else(|| val.get("acusConsumed"))
            .and_then(|v| v.as_f64()),
        session_size: val
            .get("session_size")
            .or_else(|| val.get("sessionSize"))
            .and_then(|v| v.as_str())
            .map(String::from),
        num_user_messages: val
            .get("num_user_messages")
            .or_else(|| val.get("numUserMessages"))
            .and_then(|v| v.as_i64()),
        num_devin_messages: val
            .get("num_devin_messages")
            .or_else(|| val.get("numDevinMessages"))
            .and_then(|v| v.as_i64()),
        devin_mode: val
            .get("devin_mode")
            .or_else(|| val.get("devinMode"))
            .and_then(|v| v.as_str())
            .map(String::from),
        pull_requests,
        tags,
        created_at: val
            .get("created_at")
            .or_else(|| val.get("createdAt"))
            .cloned(),
        updated_at: val
            .get("updated_at")
            .or_else(|| val.get("updatedAt"))
            .cloned(),
    })
}

fn parse_message(val: &Value) -> Option<DevinMessage> {
    let content = val
        .get("message")
        .or_else(|| val.get("content"))
        .or_else(|| val.get("text"))
        .and_then(|v| v.as_str())?
        .to_string();
    let raw_role = val
        .get("source")
        .or_else(|| val.get("type"))
        .or_else(|| val.get("origin"))
        .or_else(|| val.get("role"))
        .and_then(|v| v.as_str())
        .unwrap_or("assistant")
        .to_ascii_lowercase();
    let role = if raw_role.contains("user") || raw_role == "human" {
        "user".to_string()
    } else {
        "assistant".to_string()
    };
    let id = val
        .get("event_id")
        .or_else(|| val.get("id"))
        .and_then(|v| v.as_str())
        .map(String::from);
    let timestamp = val
        .get("timestamp")
        .or_else(|| val.get("created_at"))
        .map(|v| match v {
            Value::String(s) => s.clone(),
            other => other.to_string(),
        });
    Some(DevinMessage {
        id,
        role,
        content,
        timestamp,
    })
}
