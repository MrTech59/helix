use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::{DateTime, Utc};
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, ETAG, IF_NONE_MATCH};
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::sync::RwLock;

use super::remote::normalize_host;
use super::{SourceControlError, SourceControlProviderKind};

const DEFAULT_MAX_ETAG_ENTRIES: usize = 512;

/// Per-provider / per-host rate-limit budget snapshot captured from HTTP response headers.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RateLimitBudgetSnapshot {
    pub provider: SourceControlProviderKind,
    pub host: String,
    /// Resource bucket (e.g., `"core"`, `"graphql"`, `"search"`, `"rest"`).
    pub resource: String,
    pub limit: Option<u64>,
    pub remaining: Option<u64>,
    /// RFC3339 UTC timestamp when the rate-limit window resets.
    pub reset_at: Option<String>,
    pub is_rate_limited: bool,
    pub retry_after_secs: Option<u64>,
    /// RFC3339 UTC timestamp when this snapshot was last updated.
    pub updated_at: String,
}

/// Configuration for bounded automatic retry/backoff on rate-limited responses.
#[derive(Debug, Clone)]
pub struct RetryPolicy {
    /// Maximum number of retry attempts after the initial request fails with rate-limiting.
    pub max_retries: usize,
    /// Base backoff duration when no explicit `retry-after` or reset header is available.
    pub base_backoff: Duration,
    /// Maximum wait cap per retry attempt so requests never hang indefinitely.
    pub max_retry_wait: Duration,
}

impl Default for RetryPolicy {
    fn default() -> Self {
        Self {
            max_retries: 2,
            base_backoff: Duration::from_millis(500),
            max_retry_wait: Duration::from_secs(10),
        }
    }
}

/// Parsed rate-limit metadata extracted from HTTP response headers.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ParsedRateLimitHeaders {
    pub limit: Option<u64>,
    pub remaining: Option<u64>,
    pub reset_unix: Option<i64>,
    pub reset_at: Option<String>,
    pub retry_after_secs: Option<u64>,
    pub resource: Option<String>,
}

impl ParsedRateLimitHeaders {
    pub fn has_any_budget_info(&self) -> bool {
        self.limit.is_some()
            || self.remaining.is_some()
            || self.reset_at.is_some()
            || self.retry_after_secs.is_some()
    }

    pub fn effective_retry_after_secs(&self, now_unix: i64) -> Option<u64> {
        if let Some(secs) = self.retry_after_secs {
            return Some(secs);
        }
        self.reset_unix
            .and_then(|reset| (reset > now_unix).then_some((reset - now_unix) as u64))
    }
}

fn header_str<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

fn header_u64(headers: &HeaderMap, names: &[&str]) -> Option<u64> {
    for name in names {
        if let Some(raw) = header_str(headers, name) {
            if let Ok(val) = raw.parse::<u64>() {
                return Some(val);
            }
            if let Ok(fval) = raw.parse::<f64>() {
                if fval.is_finite() && fval >= 0.0 {
                    return Some(fval.ceil() as u64);
                }
            }
        }
    }
    None
}

fn parse_retry_after_header(headers: &HeaderMap, now_unix: i64) -> Option<u64> {
    if let Some(raw) = header_str(headers, "retry-after") {
        if let Ok(secs) = raw.parse::<u64>() {
            return Some(secs);
        }
        if let Ok(dt) = DateTime::parse_from_rfc2822(raw) {
            let delta = dt.timestamp() - now_unix;
            return Some(delta.max(0) as u64);
        }
    }
    // Azure DevOps may send x-ratelimit-delay (in seconds, sometimes fractional)
    header_u64(headers, &["x-ratelimit-delay"])
}

fn parse_reset_unix(headers: &HeaderMap) -> Option<i64> {
    for name in ["x-ratelimit-reset", "ratelimit-reset"] {
        if let Some(raw) = header_str(headers, name) {
            if let Ok(ts) = raw.parse::<i64>() {
                return Some(ts);
            }
        }
    }
    // GitLab may also send `ratelimit-resettime` as an HTTP-date
    if let Some(raw) = header_str(headers, "ratelimit-resettime") {
        if let Ok(dt) = DateTime::parse_from_rfc2822(raw) {
            return Some(dt.timestamp());
        }
    }
    None
}

/// Extract normalized rate-limit headers across GitHub, GitLab, and Azure DevOps.
pub fn parse_rate_limit_headers(headers: &HeaderMap, now_unix: i64) -> ParsedRateLimitHeaders {
    let limit = header_u64(headers, &["x-ratelimit-limit", "ratelimit-limit"]);
    let remaining = header_u64(headers, &["x-ratelimit-remaining", "ratelimit-remaining"]);
    let reset_unix = parse_reset_unix(headers);
    let reset_at = reset_unix.and_then(|ts| DateTime::from_timestamp(ts, 0).map(|d| d.to_rfc3339()));
    let retry_after_secs = parse_retry_after_header(headers, now_unix);
    let resource = header_str(headers, "x-ratelimit-resource").map(str::to_string);

    ParsedRateLimitHeaders {
        limit,
        remaining,
        reset_unix,
        reset_at,
        retry_after_secs,
        resource,
    }
}

/// Compute the bounded retry delay for a rate-limited response.
///
/// Returns `None` if retries are exhausted or if the server explicitly requests waiting
/// longer than `policy.max_retry_wait` (failing fast instead of hanging).
pub fn compute_retry_delay(
    attempt: usize,
    parsed: &ParsedRateLimitHeaders,
    now_unix: i64,
    policy: &RetryPolicy,
) -> Option<Duration> {
    if attempt >= policy.max_retries {
        return None;
    }

    if let Some(secs) = parsed.retry_after_secs {
        if secs == 0 {
            return Some(policy.base_backoff.min(policy.max_retry_wait));
        }
        let wait = Duration::from_secs(secs);
        return (wait <= policy.max_retry_wait).then_some(wait);
    }

    if let Some(reset_unix) = parsed.reset_unix {
        let delta = reset_unix - now_unix;
        if delta <= 0 {
            return Some(policy.base_backoff.min(policy.max_retry_wait));
        }
        let wait = Duration::from_secs(delta as u64);
        return (wait <= policy.max_retry_wait).then_some(wait);
    }

    let multiplier = 1u32.checked_shl(attempt as u32).unwrap_or(u32::MAX);
    let wait = policy.base_backoff.saturating_mul(multiplier);
    Some(wait.min(policy.max_retry_wait))
}

#[derive(Debug, Clone)]
struct EtagCacheEntry {
    etag: String,
    body_text: String,
    next_page: Option<String>,
    total_count: Option<usize>,
    provider: SourceControlProviderKind,
    host: String,
    stored_at: Instant,
}

/// Result of executing an HTTP request through `HttpResilience`.
#[derive(Debug, Clone)]
pub struct HttpResponseData {
    pub status: StatusCode,
    pub body_text: String,
    pub from_not_modified: bool,
    pub etag: Option<String>,
    pub next_page: Option<String>,
    pub total_count: Option<usize>,
    pub rate_limit_remaining: Option<u64>,
    pub retry_after_secs: Option<u64>,
}

/// Shared HTTP resilience layer providing:
/// - Conditional `ETag` / `If-None-Match` caching with `304 Not Modified` handling
/// - Cross-provider rate-limit header parsing & per-provider/host budget tracking
/// - Bounded automatic retry/backoff for rate-limited responses
pub struct HttpResilience {
    retry_policy: RetryPolicy,
    max_etag_entries: usize,
    budgets: RwLock<HashMap<(SourceControlProviderKind, String, String), RateLimitBudgetSnapshot>>,
    etags: RwLock<HashMap<String, EtagCacheEntry>>,
}

impl Default for HttpResilience {
    fn default() -> Self {
        Self::new(RetryPolicy::default())
    }
}

impl HttpResilience {
    pub fn new(retry_policy: RetryPolicy) -> Self {
        Self {
            retry_policy,
            max_etag_entries: DEFAULT_MAX_ETAG_ENTRIES,
            budgets: RwLock::new(HashMap::new()),
            etags: RwLock::new(HashMap::new()),
        }
    }

    pub fn shared_default() -> Arc<Self> {
        Arc::new(Self::default())
    }

    pub fn retry_policy(&self) -> &RetryPolicy {
        &self.retry_policy
    }

    /// List all tracked rate-limit budget snapshots sorted deterministically.
    pub async fn list_rate_limit_budgets(&self) -> Vec<RateLimitBudgetSnapshot> {
        let map = self.budgets.read().await;
        let mut items: Vec<RateLimitBudgetSnapshot> = map.values().cloned().collect();
        items.sort_by(|a, b| {
            a.provider
                .as_str()
                .cmp(b.provider.as_str())
                .then_with(|| a.host.cmp(&b.host))
                .then_with(|| a.resource.cmp(&b.resource))
        });
        items
    }

    /// Look up the primary rate-limit budget snapshot for a provider and host.
    ///
    /// If multiple resources exist (e.g. GitHub `core` and `graphql`), prefers any currently
    /// rate-limited bucket, then the bucket with lowest remaining quota.
    pub async fn get_rate_limit_budget(
        &self,
        provider: SourceControlProviderKind,
        host: &str,
    ) -> Option<RateLimitBudgetSnapshot> {
        let norm_host = normalize_host(host);
        let map = self.budgets.read().await;
        let mut matches: Vec<&RateLimitBudgetSnapshot> = map
            .values()
            .filter(|s| s.provider == provider && s.host == norm_host)
            .collect();
        if matches.is_empty() {
            return None;
        }
        matches.sort_by(|a, b| {
            b.is_rate_limited
                .cmp(&a.is_rate_limited)
                .then_with(|| {
                    a.remaining
                        .unwrap_or(u64::MAX)
                        .cmp(&b.remaining.unwrap_or(u64::MAX))
                })
                .then_with(|| a.resource.cmp(&b.resource))
        });
        matches.into_iter().next().cloned()
    }

    pub async fn invalidate_etags_for_host(&self, provider: SourceControlProviderKind, host: &str) {
        let norm_host = normalize_host(host);
        let mut guard = self.etags.write().await;
        guard.retain(|_, entry| {
            !(entry.provider == provider
                && (entry.host == norm_host
                    || entry.host == "127.0.0.1"
                    || entry.host == "localhost"))
        });
    }

    pub async fn invalidate_etags_for_provider(&self, provider: SourceControlProviderKind) {
        let mut guard = self.etags.write().await;
        guard.retain(|_, entry| entry.provider != provider);
    }

    pub async fn invalidate_all_etags(&self) {
        self.etags.write().await.clear();
    }

    pub async fn etag_cache_len(&self) -> usize {
        self.etags.read().await.len()
    }

    async fn record_budget(
        &self,
        provider: SourceControlProviderKind,
        host: String,
        default_resource: &str,
        parsed: &ParsedRateLimitHeaders,
        is_rate_limited: bool,
        now: DateTime<Utc>,
    ) {
        if !is_rate_limited && !parsed.has_any_budget_info() {
            return;
        }
        let resource = parsed
            .resource
            .clone()
            .unwrap_or_else(|| default_resource.to_string());
        let effective_retry = if is_rate_limited {
            parsed.effective_retry_after_secs(now.timestamp())
        } else {
            parsed.retry_after_secs
        };
        let snapshot = RateLimitBudgetSnapshot {
            provider,
            host: host.clone(),
            resource: resource.clone(),
            limit: parsed.limit,
            remaining: parsed.remaining,
            reset_at: parsed.reset_at.clone(),
            is_rate_limited: is_rate_limited || parsed.remaining == Some(0),
            retry_after_secs: effective_retry,
            updated_at: now.to_rfc3339(),
        };
        self.budgets
            .write()
            .await
            .insert((provider, host, resource), snapshot);
    }

    async fn store_etag(&self, key: String, entry: EtagCacheEntry) {
        let mut guard = self.etags.write().await;
        if guard.len() >= self.max_etag_entries && !guard.contains_key(&key) {
            if let Some(oldest_key) = guard
                .iter()
                .min_by_key(|(_, v)| v.stored_at)
                .map(|(k, _)| k.clone())
            {
                guard.remove(&oldest_key);
            }
        }
        guard.insert(key, entry);
    }

    /// Execute an HTTP request with ETag conditional caching (on GET), rate-limit budget tracking,
    /// and bounded automatic retry/backoff on rate-limited responses.
    pub async fn execute_request(
        &self,
        http: &reqwest::Client,
        provider: SourceControlProviderKind,
        logical_host: Option<&str>,
        req_builder: reqwest::RequestBuilder,
        context: &str,
    ) -> Result<HttpResponseData, SourceControlError> {
        let base_req = req_builder.build().map_err(|e| {
            SourceControlError::network(format!(
                "{} {} request build failed: {}",
                provider.label(),
                context,
                e
            ))
        })?;

        let is_get = *base_req.method() == reqwest::Method::GET;
        let url_str = base_req.url().as_str().to_string();
        let host = logical_host
            .map(normalize_host)
            .filter(|h| !h.is_empty())
            .unwrap_or_else(|| logical_host_from_url(provider, base_req.url()));
        let default_resource = if base_req.url().path().ends_with("/graphql") {
            "graphql"
        } else if provider == SourceControlProviderKind::Github {
            "core"
        } else {
            "rest"
        };
        let etag_key = is_get
            .then(|| etag_cache_key(provider, &url_str, base_req.headers().get(AUTHORIZATION)));

        let mut attempt = 0usize;
        let mut bypass_etag_once = false;

        loop {
            let mut attempt_req = base_req.try_clone().ok_or_else(|| {
                SourceControlError::internal(format!(
                    "{} {} request could not be cloned for execution",
                    provider.label(),
                    context
                ))
            })?;

            if is_get && !bypass_etag_once && !attempt_req.headers().contains_key(IF_NONE_MATCH) {
                if let Some(key) = &etag_key {
                    let cached_etag = self.etags.read().await.get(key).map(|e| e.etag.clone());
                    if let Some(etag) = cached_etag {
                        if let Ok(val) = HeaderValue::from_str(&etag) {
                            attempt_req.headers_mut().insert(IF_NONE_MATCH, val);
                        }
                    }
                }
            }
            bypass_etag_once = false;

            let resp = http.execute(attempt_req).await.map_err(|e| {
                SourceControlError::network(format!(
                    "{} {} failed: {}",
                    provider.label(),
                    context,
                    e
                ))
            })?;

            let now = Utc::now();
            let status = resp.status();
            let headers = resp.headers().clone();
            let parsed_rl = parse_rate_limit_headers(&headers, now.timestamp());

            let next_page = header_str(&headers, "x-next-page").map(str::to_string);
            let total_count = header_str(&headers, "x-total").and_then(|s| s.parse::<usize>().ok());
            let etag = headers
                .get(ETAG)
                .and_then(|v| v.to_str().ok())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);

            if status == StatusCode::NOT_MODIFIED && is_get {
                self.record_budget(
                    provider,
                    host.clone(),
                    default_resource,
                    &parsed_rl,
                    false,
                    now,
                )
                .await;

                if let Some(key) = &etag_key {
                    if let Some(cached) = self.etags.read().await.get(key).cloned() {
                        return Ok(HttpResponseData {
                            status: StatusCode::OK,
                            body_text: cached.body_text,
                            from_not_modified: true,
                            etag: etag.or(Some(cached.etag)),
                            next_page: next_page.or(cached.next_page),
                            total_count: total_count.or(cached.total_count),
                            rate_limit_remaining: parsed_rl.remaining,
                            retry_after_secs: parsed_rl.retry_after_secs,
                        });
                    }
                    // Entry was evicted concurrently; re-issue once without If-None-Match.
                    bypass_etag_once = true;
                    continue;
                }
            }

            let body_text = resp.text().await.unwrap_or_default();

            let is_rate_limited = is_rate_limited_response(provider, status, &parsed_rl, &body_text);
            self.record_budget(
                provider,
                host.clone(),
                default_resource,
                &parsed_rl,
                is_rate_limited,
                now,
            )
            .await;

            if is_rate_limited {
                if let Some(delay) =
                    compute_retry_delay(attempt, &parsed_rl, now.timestamp(), &self.retry_policy)
                {
                    tokio::time::sleep(delay).await;
                    attempt += 1;
                    continue;
                }
            }

            if status.is_success() && is_get {
                if let (Some(key), Some(etag_val)) = (&etag_key, etag.clone()) {
                    self.store_etag(
                        key.clone(),
                        EtagCacheEntry {
                            etag: etag_val,
                            body_text: body_text.clone(),
                            next_page: next_page.clone(),
                            total_count,
                            provider,
                            host: host.clone(),
                            stored_at: Instant::now(),
                        },
                    )
                    .await;
                }
            }

            let effective_retry_after = if is_rate_limited {
                parsed_rl.effective_retry_after_secs(now.timestamp())
            } else {
                parsed_rl.retry_after_secs
            };

            return Ok(HttpResponseData {
                status,
                body_text,
                from_not_modified: false,
                etag,
                next_page,
                total_count,
                rate_limit_remaining: parsed_rl.remaining,
                retry_after_secs: effective_retry_after,
            });
        }
    }
}

fn is_rate_limited_response(
    provider: SourceControlProviderKind,
    status: StatusCode,
    parsed: &ParsedRateLimitHeaders,
    body_text: &str,
) -> bool {
    if status == StatusCode::TOO_MANY_REQUESTS {
        return true;
    }
    if status == StatusCode::FORBIDDEN && provider == SourceControlProviderKind::Github {
        if parsed.remaining == Some(0) || parsed.retry_after_secs.is_some() {
            return true;
        }
        let lower = body_text.to_ascii_lowercase();
        if lower.contains("rate limit") || lower.contains("abuse detection") {
            return true;
        }
    }
    false
}

fn logical_host_from_url(provider: SourceControlProviderKind, url: &reqwest::Url) -> String {
    let raw = url.host_str().unwrap_or_default();
    let norm = normalize_host(raw);
    if provider == SourceControlProviderKind::Github && norm == "api.github.com" {
        "github.com".to_string()
    } else {
        norm
    }
}

fn etag_cache_key(
    provider: SourceControlProviderKind,
    url: &str,
    auth_header: Option<&HeaderValue>,
) -> String {
    let mut hasher = Sha256::new();
    if let Some(val) = auth_header {
        hasher.update(val.as_bytes());
    } else {
        hasher.update(b"anonymous");
    }
    let digest = hex::encode(hasher.finalize());
    format!("{}|{}|{}", provider.as_str(), url, &digest[..16])
}
