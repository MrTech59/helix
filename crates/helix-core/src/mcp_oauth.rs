use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use aes_gcm::aead::rand_core::RngCore;
use aes_gcm::aead::OsRng;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpListener;
use tokio::sync::{oneshot, Mutex as TokioMutex};
use url::Url;
use uuid::Uuid;

use crate::db::Db;
use crate::events::EventSink;
use crate::models::{McpOAuthConfig, McpOAuthStartResult, McpOAuthStateEvent, McpOAuthStatus, McpServer};
use crate::secrets::SecretStore;

pub const MCP_OAUTH_STATE_EVENT: &str = "mcp-oauth-state";
const OAUTH_FLOW_TIMEOUT_SECS: u64 = 300;
const TOKEN_EXPIRY_SKEW_SECS: i64 = 60;

#[derive(Debug, Clone)]
pub struct DiscoveredOAuthMetadata {
    pub resource: String,
    pub issuer: String,
    pub authorization_endpoint: String,
    pub token_endpoint: String,
    pub registration_endpoint: Option<String>,
    pub default_scope: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ProtectedResourceMetadata {
    #[serde(default)]
    resource: Option<String>,
    #[serde(default)]
    authorization_servers: Vec<String>,
    #[serde(default)]
    scopes_supported: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct AuthorizationServerMetadata {
    #[serde(default)]
    issuer: Option<String>,
    #[serde(default)]
    authorization_endpoint: Option<String>,
    #[serde(default)]
    token_endpoint: Option<String>,
    #[serde(default)]
    registration_endpoint: Option<String>,
}

#[derive(Debug, Deserialize)]
struct DynamicClientRegistrationResponse {
    client_id: String,
    #[serde(default)]
    client_secret: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TokenEndpointResponse {
    access_token: String,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    token_type: Option<String>,
    #[serde(default)]
    expires_in: Option<i64>,
    #[serde(default)]
    scope: Option<String>,
}

#[derive(Debug, sqlx::FromRow)]
struct McpOAuthCredentialRow {
    mcp_server_id: String,
    issuer: Option<String>,
    authorization_endpoint: Option<String>,
    token_endpoint: Option<String>,
    registration_endpoint: Option<String>,
    client_id: Option<String>,
    client_secret_enc: Option<Vec<u8>>,
    client_secret_nonce: Option<Vec<u8>>,
    access_token_enc: Option<Vec<u8>>,
    access_token_nonce: Option<Vec<u8>>,
    refresh_token_enc: Option<Vec<u8>>,
    refresh_token_nonce: Option<Vec<u8>>,
    token_type: Option<String>,
    scope: Option<String>,
    expires_at: Option<String>,
    updated_at: String,
}

struct PendingOAuthFlow {
    flow_id: String,
    mcp_server_id: String,
    metadata: DiscoveredOAuthMetadata,
    client_id: String,
    client_secret: Option<String>,
    redirect_uri: String,
    code_verifier: String,
    state: String,
    cancel_tx: Option<oneshot::Sender<()>>,
    created_at: DateTime<Utc>,
}

#[derive(Default)]
pub struct McpOAuthManager {
    pending_flows: TokioMutex<HashMap<String, PendingOAuthFlow>>,
    refresh_locks: TokioMutex<HashMap<String, Arc<TokioMutex<()>>>>,
}

/// Parse the optional `oauth` section from an `McpServer`'s JSON `config`.
pub fn parse_mcp_oauth_config(config_json: &str) -> Option<McpOAuthConfig> {
    let parsed: Value = serde_json::from_str(config_json).ok()?;
    let oauth_val = parsed.get("oauth")?;
    serde_json::from_value::<McpOAuthConfig>(oauth_val.clone()).ok()
}

/// Returns `true` when an `McpServer` is an `http` server with OAuth 2.1 enabled.
pub fn is_mcp_oauth_enabled(srv: &McpServer) -> bool {
    if !srv.transport.trim().eq_ignore_ascii_case("http") {
        return false;
    }
    parse_mcp_oauth_config(&srv.config)
        .map(|c| c.enabled)
        .unwrap_or(false)
}

/// Extract the configured HTTP URL from an `McpServer`.
pub fn extract_mcp_http_url(srv: &McpServer) -> Result<String, String> {
    let parsed: Value = serde_json::from_str(&srv.config)
        .map_err(|e| format!("Invalid MCP config JSON for '{}': {}", srv.name, e))?;
    parsed
        .get("url")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .ok_or_else(|| format!("MCP server '{}' is missing 'url'", srv.name))
}

/// Validate that an OAuth/MCP endpoint URL uses `https://`, or `http://` only for loopback hosts.
pub fn validate_oauth_url(raw: &str, label: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw.trim())
        .map_err(|e| format!("Invalid {} URL '{}': {}", label, raw, e))?;
    match parsed.scheme() {
        "https" => Ok(parsed),
        "http" => {
            let is_loopback = matches!(
                parsed.host_str(),
                Some("127.0.0.1") | Some("localhost") | Some("::1") | Some("[::1]")
            );
            if is_loopback {
                Ok(parsed)
            } else {
                Err(format!(
                    "{} URL must use https:// (http:// is only allowed for localhost/127.0.0.1)",
                    label
                ))
            }
        }
        other => Err(format!(
            "{} URL has unsupported scheme '{}'",
            label, other
        )),
    }
}

/// Generate a cryptographically random PKCE verifier and its `S256` challenge.
pub fn generate_pkce_pair() -> (String, String) {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    let verifier = URL_SAFE_NO_PAD.encode(bytes);
    let challenge = compute_pkce_s256_challenge(&verifier);
    (verifier, challenge)
}

pub fn compute_pkce_s256_challenge(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
}

fn generate_random_state() -> String {
    let mut bytes = [0u8; 24];
    OsRng.fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

fn origin_string(url: &Url) -> Result<String, String> {
    let host = url
        .host_str()
        .ok_or_else(|| format!("URL '{}' is missing host", url))?;
    let host_part = if host.contains(':') && !host.starts_with('[') {
        format!("[{}]", host)
    } else {
        host.to_string()
    };
    match url.port() {
        Some(port) => Ok(format!("{}://{}:{}", url.scheme(), host_part, port)),
        None => Ok(format!("{}://{}", url.scheme(), host_part)),
    }
}

fn canonical_resource_uri(url: &Url) -> String {
    let mut clone = url.clone();
    clone.set_query(None);
    clone.set_fragment(None);
    clone.to_string()
}

/// Parse `resource_metadata="..."` and `scope="..."` from a `WWW-Authenticate` header.
pub fn parse_www_authenticate_bearer(header_val: &str) -> (Option<String>, Option<String>) {
    let mut resource_metadata = None;
    let mut scope = None;

    for key in ["resource_metadata", "scope"] {
        let lower = header_val.to_ascii_lowercase();
        let needle = format!("{}=", key);
        if let Some(idx) = lower.find(&needle) {
            let rest = &header_val[idx + needle.len()..];
            let extracted = if let Some(after_quote) = rest.strip_prefix('"') {
                after_quote.split('"').next().map(str::trim)
            } else {
                rest.split([',', ' ']).next().map(str::trim)
            };
            if let Some(val) = extracted.filter(|s| !s.is_empty()) {
                if key == "resource_metadata" {
                    resource_metadata = Some(val.to_string());
                } else {
                    scope = Some(val.to_string());
                }
            }
        }
    }

    (resource_metadata, scope)
}

fn build_protected_resource_candidates(
    mcp_url: &Url,
    hint_url: Option<&str>,
) -> Result<Vec<String>, String> {
    let mut candidates = Vec::new();
    if let Some(hint) = hint_url.map(str::trim).filter(|s| !s.is_empty()) {
        if validate_oauth_url(hint, "protected resource metadata").is_ok() {
            candidates.push(hint.to_string());
        }
    }
    let origin = origin_string(mcp_url)?;
    let path = mcp_url.path().trim_end_matches('/');
    if !path.is_empty() && path != "/" {
        let scoped = format!("{}/.well-known/oauth-protected-resource{}", origin, path);
        if !candidates.contains(&scoped) {
            candidates.push(scoped);
        }
    }
    let root = format!("{}/.well-known/oauth-protected-resource", origin);
    if !candidates.contains(&root) {
        candidates.push(root);
    }
    Ok(candidates)
}

fn build_auth_server_metadata_candidates(issuer_url: &Url) -> Result<Vec<String>, String> {
    let origin = origin_string(issuer_url)?;
    let path = issuer_url.path().trim_end_matches('/');
    let mut candidates = Vec::new();
    if !path.is_empty() && path != "/" {
        candidates.push(format!("{}/.well-known/oauth-authorization-server{}", origin, path));
        candidates.push(format!("{}/.well-known/openid-configuration{}", origin, path));
        candidates.push(format!("{}{}/.well-known/openid-configuration", origin, path));
    }
    candidates.push(format!("{}/.well-known/oauth-authorization-server", origin));
    candidates.push(format!("{}/.well-known/openid-configuration", origin));
    Ok(candidates)
}

/// Discover OAuth 2.1 Protected Resource and Authorization Server metadata for an MCP server URL.
pub async fn discover_oauth_metadata(
    client: &reqwest::Client,
    mcp_url_raw: &str,
) -> Result<DiscoveredOAuthMetadata, String> {
    let mcp_url = validate_oauth_url(mcp_url_raw, "MCP server")?;
    let default_resource = canonical_resource_uri(&mcp_url);

    // Step 1: Probe the MCP endpoint to see if it advertises `WWW-Authenticate: Bearer resource_metadata=...`
    let mut hint_resource_metadata: Option<String> = None;
    let mut www_auth_scope: Option<String> = None;

    let probe_body = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2025-03-26",
            "capabilities": {},
            "clientInfo": { "name": "helix-acp", "version": env!("CARGO_PKG_VERSION") }
        }
    });
    if let Ok(resp) = client
        .post(mcp_url.as_str())
        .header("Content-Type", "application/json")
        .header("Accept", "application/json, text/event-stream")
        .json(&probe_body)
        .timeout(Duration::from_secs(12))
        .send()
        .await
    {
        if resp.status() == reqwest::StatusCode::UNAUTHORIZED {
            if let Some(val) = resp
                .headers()
                .get(reqwest::header::WWW_AUTHENTICATE)
                .and_then(|h| h.to_str().ok())
            {
                let (rm, sc) = parse_www_authenticate_bearer(val);
                hint_resource_metadata = rm;
                www_auth_scope = sc;
            }
        }
    }

    // Step 2: Fetch Protected Resource Metadata (RFC 9728)
    let mut discovered_resource = default_resource.clone();
    let mut auth_server_issuer: Option<String> = None;
    let mut prm_scope: Option<String> = None;

    for candidate in build_protected_resource_candidates(&mcp_url, hint_resource_metadata.as_deref())? {
        let Ok(resp) = client
            .get(&candidate)
            .header("Accept", "application/json")
            .timeout(Duration::from_secs(10))
            .send()
            .await
        else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        if let Ok(meta) = resp.json::<ProtectedResourceMetadata>().await {
            if let Some(res) = meta.resource.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                discovered_resource = res.to_string();
            }
            if let Some(first_as) = meta
                .authorization_servers
                .into_iter()
                .map(|s| s.trim().to_string())
                .find(|s| !s.is_empty())
            {
                auth_server_issuer = Some(first_as);
            }
            if !meta.scopes_supported.is_empty() {
                prm_scope = Some(meta.scopes_supported.join(" "));
            }
            break;
        }
    }

    // Fall back to MCP server origin if Protected Resource Metadata is not served (older MCP spec).
    let issuer_raw = match auth_server_issuer {
        Some(iss) => iss,
        None => origin_string(&mcp_url)?,
    };
    let issuer_url = validate_oauth_url(&issuer_raw, "OAuth authorization server")?;

    // Step 3: Fetch Authorization Server Metadata (RFC 8414 / OIDC Discovery)
    let mut auth_meta: Option<AuthorizationServerMetadata> = None;
    for candidate in build_auth_server_metadata_candidates(&issuer_url)? {
        let Ok(resp) = client
            .get(&candidate)
            .header("Accept", "application/json")
            .timeout(Duration::from_secs(10))
            .send()
            .await
        else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        if let Ok(meta) = resp.json::<AuthorizationServerMetadata>().await {
            if meta.authorization_endpoint.is_some() && meta.token_endpoint.is_some() {
                auth_meta = Some(meta);
                break;
            }
        }
    }

    let meta = auth_meta.ok_or_else(|| {
        format!(
            "Failed to discover OAuth 2.1 authorization server metadata for '{}' (issuer: '{}'). Ensure the server supports MCP OAuth discovery.",
            mcp_url_raw, issuer_raw
        )
    })?;

    let authorization_endpoint = meta
        .authorization_endpoint
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "OAuth metadata is missing authorization_endpoint".to_string())?
        .to_string();
    let token_endpoint = meta
        .token_endpoint
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "OAuth metadata is missing token_endpoint".to_string())?
        .to_string();
    validate_oauth_url(&authorization_endpoint, "authorization_endpoint")?;
    validate_oauth_url(&token_endpoint, "token_endpoint")?;

    let registration_endpoint = meta
        .registration_endpoint
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    if let Some(ref reg) = registration_endpoint {
        validate_oauth_url(reg, "registration_endpoint")?;
    }

    let issuer = meta
        .issuer
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or(issuer_raw);

    Ok(DiscoveredOAuthMetadata {
        resource: discovered_resource,
        issuer,
        authorization_endpoint,
        token_endpoint,
        registration_endpoint,
        default_scope: www_auth_scope.or(prm_scope),
    })
}

/// Perform Dynamic Client Registration (RFC 7591) for a public PKCE client.
async fn register_dynamic_client(
    client: &reqwest::Client,
    registration_endpoint: &str,
    redirect_uri: &str,
) -> Result<(String, Option<String>), String> {
    let payload = json!({
        "client_name": "Helix ACP",
        "redirect_uris": [redirect_uri],
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none"
    });

    let resp = client
        .post(registration_endpoint)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json")
        .json(&payload)
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|e| format!("Dynamic client registration failed: {}", e))?;

    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!(
            "Dynamic client registration rejected (HTTP {}): {}",
            status,
            body.trim()
        ));
    }

    let parsed: DynamicClientRegistrationResponse = serde_json::from_str(&body)
        .map_err(|e| format!("Invalid dynamic client registration response: {}", e))?;
    let client_id = parsed.client_id.trim().to_string();
    if client_id.is_empty() {
        return Err("Dynamic client registration returned an empty client_id".to_string());
    }
    let client_secret = parsed
        .client_secret
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    Ok((client_id, client_secret))
}

fn emit_oauth_event(
    sink: Option<&Arc<dyn EventSink>>,
    flow_id: &str,
    mcp_server_id: &str,
    phase: &str,
    message: Option<String>,
    authorization_url: Option<String>,
    redirect_uri: Option<String>,
) {
    if let Some(s) = sink {
        let ev = McpOAuthStateEvent {
            flow_id: flow_id.to_string(),
            mcp_server_id: mcp_server_id.to_string(),
            phase: phase.to_string(),
            message,
            authorization_url,
            redirect_uri,
        };
        if let Ok(val) = serde_json::to_value(ev) {
            s.emit(MCP_OAUTH_STATE_EVENT, val);
        }
    }
}

fn status_from_row(row: &McpOAuthCredentialRow) -> McpOAuthStatus {
    let has_access = row
        .access_token_enc
        .as_ref()
        .map(|b| !b.is_empty())
        .unwrap_or(false);
    let has_refresh = row
        .refresh_token_enc
        .as_ref()
        .map(|b| !b.is_empty())
        .unwrap_or(false);

    let status = if !has_access {
        "not_connected".to_string()
    } else if is_expired(row.expires_at.as_deref(), 0) {
        if has_refresh {
            "connected".to_string()
        } else {
            "expired".to_string()
        }
    } else {
        "connected".to_string()
    };

    McpOAuthStatus {
        mcp_server_id: row.mcp_server_id.clone(),
        status,
        expires_at: row.expires_at.clone(),
        scope: row.scope.clone(),
        has_refresh_token: has_refresh,
        updated_at: Some(row.updated_at.clone()),
    }
}

fn is_expired(expires_at: Option<&str>, skew_secs: i64) -> bool {
    let Some(raw) = expires_at.map(str::trim).filter(|s| !s.is_empty()) else {
        return false;
    };
    let Ok(dt) = DateTime::parse_from_rfc3339(raw) else {
        return false;
    };
    let threshold = Utc::now() + chrono::Duration::seconds(skew_secs);
    dt.with_timezone(&Utc) <= threshold
}

async fn load_credential_row(
    db: &Db,
    mcp_server_id: &str,
) -> Result<Option<McpOAuthCredentialRow>, String> {
    sqlx::query_as::<_, McpOAuthCredentialRow>(
        "SELECT mcp_server_id, issuer, authorization_endpoint, token_endpoint, registration_endpoint,
                client_id, client_secret_enc, client_secret_nonce,
                access_token_enc, access_token_nonce,
                refresh_token_enc, refresh_token_nonce,
                token_type, scope, expires_at, updated_at
         FROM mcp_oauth_credentials
         WHERE mcp_server_id = ?",
    )
    .bind(mcp_server_id)
    .fetch_optional(db)
    .await
    .map_err(|e| format!("Failed to load MCP OAuth credentials: {}", e))
}

#[allow(clippy::too_many_arguments)]
async fn save_credentials(
    db: &Db,
    secret_store: &SecretStore,
    mcp_server_id: &str,
    issuer: Option<&str>,
    authorization_endpoint: Option<&str>,
    token_endpoint: Option<&str>,
    registration_endpoint: Option<&str>,
    client_id: Option<&str>,
    client_secret: Option<&str>,
    access_token: &str,
    refresh_token: Option<&str>,
    keep_existing_refresh: bool,
    token_type: Option<&str>,
    scope: Option<&str>,
    expires_at: Option<&str>,
) -> Result<(), String> {
    let (access_enc, access_nonce) = secret_store.encrypt(access_token)?;

    let existing = if keep_existing_refresh && refresh_token.is_none() {
        load_credential_row(db, mcp_server_id).await?
    } else {
        None
    };

    let (refresh_enc, refresh_nonce) = match refresh_token.filter(|s| !s.trim().is_empty()) {
        Some(rt) => {
            let (enc, nonce) = secret_store.encrypt(rt)?;
            (Some(enc), Some(nonce))
        }
        None => match existing {
            Some(row) => (row.refresh_token_enc, row.refresh_token_nonce),
            None => (None, None),
        },
    };

    let (secret_enc, secret_nonce) = match client_secret.filter(|s| !s.trim().is_empty()) {
        Some(cs) => {
            let (enc, nonce) = secret_store.encrypt(cs)?;
            (Some(enc), Some(nonce))
        }
        None => (None, None),
    };

    let now = Utc::now().to_rfc3339();
    sqlx::query(
        "INSERT INTO mcp_oauth_credentials (
            mcp_server_id, issuer, authorization_endpoint, token_endpoint, registration_endpoint,
            client_id, client_secret_enc, client_secret_nonce,
            access_token_enc, access_token_nonce,
            refresh_token_enc, refresh_token_nonce,
            token_type, scope, expires_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(mcp_server_id) DO UPDATE SET
            issuer = excluded.issuer,
            authorization_endpoint = excluded.authorization_endpoint,
            token_endpoint = excluded.token_endpoint,
            registration_endpoint = excluded.registration_endpoint,
            client_id = excluded.client_id,
            client_secret_enc = COALESCE(excluded.client_secret_enc, mcp_oauth_credentials.client_secret_enc),
            client_secret_nonce = COALESCE(excluded.client_secret_nonce, mcp_oauth_credentials.client_secret_nonce),
            access_token_enc = excluded.access_token_enc,
            access_token_nonce = excluded.access_token_nonce,
            refresh_token_enc = excluded.refresh_token_enc,
            refresh_token_nonce = excluded.refresh_token_nonce,
            token_type = excluded.token_type,
            scope = COALESCE(excluded.scope, mcp_oauth_credentials.scope),
            expires_at = excluded.expires_at,
            updated_at = excluded.updated_at",
    )
    .bind(mcp_server_id)
    .bind(issuer)
    .bind(authorization_endpoint)
    .bind(token_endpoint)
    .bind(registration_endpoint)
    .bind(client_id)
    .bind(secret_enc)
    .bind(secret_nonce)
    .bind(access_enc)
    .bind(access_nonce)
    .bind(refresh_enc)
    .bind(refresh_nonce)
    .bind(token_type)
    .bind(scope)
    .bind(expires_at)
    .bind(&now)
    .execute(db)
    .await
    .map_err(|e| format!("Failed to save MCP OAuth credentials: {}", e))?;

    Ok(())
}

/// Parse an authorization code (and optional state/error) from either a full callback URL
/// or a raw authorization code string.
pub fn parse_callback_input(
    raw: &str,
    expected_state: &str,
) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Callback URL or authorization code is empty.".to_string());
    }

    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        let parsed = Url::parse(trimmed)
            .map_err(|e| format!("Invalid callback URL: {}", e))?;
        let mut code: Option<String> = None;
        let mut state: Option<String> = None;
        let mut error: Option<String> = None;
        let mut error_description: Option<String> = None;

        for (k, v) in parsed.query_pairs() {
            match k.as_ref() {
                "code" => code = Some(v.into_owned()),
                "state" => state = Some(v.into_owned()),
                "error" => error = Some(v.into_owned()),
                "error_description" => error_description = Some(v.into_owned()),
                _ => {}
            }
        }

        if let Some(err) = error {
            let detail = error_description
                .filter(|s| !s.trim().is_empty())
                .map(|d| format!("{}: {}", err, d))
                .unwrap_or(err);
            return Err(format!("OAuth provider returned an error: {}", detail));
        }

        let got_state = state
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "Callback URL is missing the OAuth 'state' parameter.".to_string())?;
        if got_state != expected_state {
            return Err("OAuth 'state' mismatch. Please retry connecting.".to_string());
        }

        code.map(|c| c.trim().to_string())
            .filter(|c| !c.is_empty())
            .ok_or_else(|| "Callback URL is missing the OAuth 'code' parameter.".to_string())
    } else {
        Ok(trimmed.to_string())
    }
}

fn render_callback_html(success: bool, detail: &str) -> String {
    let (title, heading, color) = if success {
        ("Helix MCP Connected", "Authorization Complete", "#16a34a")
    } else {
        ("Helix MCP Authorization Failed", "Authorization Failed", "#dc2626")
    };
    let escaped = detail
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    format!(
        r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>{title}</title>
<style>
  body {{ font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #e2e8f0; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 16px; }}
  .card {{ max-width: 440px; width: 100%; background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 24px; text-align: center; }}
  h1 {{ margin: 0 0 8px; font-size: 18px; color: {color}; }}
  p {{ margin: 0; font-size: 14px; color: #cbd5e1; line-height: 1.5; }}
</style>
</head>
<body>
  <div class="card">
    <h1>{heading}</h1>
    <p>{escaped}</p>
  </div>
</body>
</html>"#
    )
}

async fn write_html_http_response(
    stream: &mut tokio::net::TcpStream,
    status_code: u16,
    reason: &str,
    html: &str,
) {
    let resp = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        status_code,
        reason,
        html.len(),
        html
    );
    let _ = stream.write_all(resp.as_bytes()).await;
    let _ = stream.flush().await;
}

impl McpOAuthManager {
    pub fn new() -> Self {
        Self::default()
    }

    async fn refresh_lock_for(&self, mcp_server_id: &str) -> Arc<TokioMutex<()>> {
        let mut map = self.refresh_locks.lock().await;
        map.entry(mcp_server_id.to_string())
            .or_insert_with(|| Arc::new(TokioMutex::new(())))
            .clone()
    }

    pub async fn get_status(&self, db: &Db, mcp_server_id: &str) -> Result<McpOAuthStatus, String> {
        match load_credential_row(db, mcp_server_id).await? {
            Some(row) => Ok(status_from_row(&row)),
            None => Ok(McpOAuthStatus {
                mcp_server_id: mcp_server_id.to_string(),
                status: "not_connected".to_string(),
                expires_at: None,
                scope: None,
                has_refresh_token: false,
                updated_at: None,
            }),
        }
    }

    pub async fn list_statuses(&self, db: &Db) -> Result<Vec<McpOAuthStatus>, String> {
        let rows = sqlx::query_as::<_, McpOAuthCredentialRow>(
            "SELECT mcp_server_id, issuer, authorization_endpoint, token_endpoint, registration_endpoint,
                    client_id, client_secret_enc, client_secret_nonce,
                    access_token_enc, access_token_nonce,
                    refresh_token_enc, refresh_token_nonce,
                    token_type, scope, expires_at, updated_at
             FROM mcp_oauth_credentials",
        )
        .fetch_all(db)
        .await
        .map_err(|e| format!("Failed to list MCP OAuth statuses: {}", e))?;

        Ok(rows.iter().map(status_from_row).collect())
    }

    pub async fn disconnect(
        &self,
        db: &Db,
        mcp_server_id: &str,
        sink: Option<&Arc<dyn EventSink>>,
    ) -> Result<(), String> {
        // Cancel any pending flows for this server.
        {
            let mut flows = self.pending_flows.lock().await;
            let matching_ids: Vec<String> = flows
                .iter()
                .filter(|(_, f)| f.mcp_server_id == mcp_server_id)
                .map(|(k, _)| k.clone())
                .collect();
            for id in matching_ids {
                if let Some(mut flow) = flows.remove(&id) {
                    if let Some(tx) = flow.cancel_tx.take() {
                        let _ = tx.send(());
                    }
                }
            }
        }

        sqlx::query("DELETE FROM mcp_oauth_credentials WHERE mcp_server_id = ?")
            .bind(mcp_server_id)
            .execute(db)
            .await
            .map_err(|e| format!("Failed to delete MCP OAuth credentials: {}", e))?;

        emit_oauth_event(
            sink,
            "",
            mcp_server_id,
            "disconnected",
            Some("Disconnected OAuth credentials.".to_string()),
            None,
            None,
        );

        Ok(())
    }

    pub async fn cancel_flow(
        &self,
        flow_id: &str,
        sink: Option<&Arc<dyn EventSink>>,
    ) -> Result<(), String> {
        let removed = {
            let mut flows = self.pending_flows.lock().await;
            flows.remove(flow_id)
        };
        if let Some(mut flow) = removed {
            if let Some(tx) = flow.cancel_tx.take() {
                let _ = tx.send(());
            }
            emit_oauth_event(
                sink,
                &flow.flow_id,
                &flow.mcp_server_id,
                "cancelled",
                Some("OAuth login cancelled.".to_string()),
                None,
                None,
            );
        }
        Ok(())
    }

    /// Start an interactive OAuth 2.1 + PKCE authorization flow for an HTTP MCP server.
    ///
    /// When `redirect_uri_override` is `None`, binds an ephemeral `127.0.0.1:<port>/callback`
    /// listener on this host to capture the browser redirect automatically.
    /// When `redirect_uri_override` is `Some(uri)`, uses that redirect URI (e.g. Tauri desktop
    /// client's local loopback listener or `https://<host>/api/mcp/oauth/callback`).
    pub async fn start_flow(
        self: &Arc<Self>,
        db: Db,
        secret_store: Arc<SecretStore>,
        srv: &McpServer,
        redirect_uri_override: Option<String>,
        sink: Option<Arc<dyn EventSink>>,
    ) -> Result<McpOAuthStartResult, String> {
        if !srv.transport.trim().eq_ignore_ascii_case("http") {
            return Err(format!(
                "MCP server '{}' uses '{}' transport; OAuth 2.1 is only supported for HTTP MCP servers.",
                srv.name, srv.transport
            ));
        }

        let mcp_url = extract_mcp_http_url(srv)?;
        let oauth_cfg = parse_mcp_oauth_config(&srv.config).unwrap_or_default();
        let flow_id = Uuid::new_v4().to_string();

        emit_oauth_event(
            sink.as_ref(),
            &flow_id,
            &srv.id,
            "starting",
            Some("Discovering OAuth server metadata…".to_string()),
            None,
            None,
        );

        let http_client = reqwest::Client::new();
        let metadata = match discover_oauth_metadata(&http_client, &mcp_url).await {
            Ok(m) => m,
            Err(e) => {
                emit_oauth_event(
                    sink.as_ref(),
                    &flow_id,
                    &srv.id,
                    "failed",
                    Some(e.clone()),
                    None,
                    None,
                );
                return Err(e);
            }
        };

        // Determine redirect URI and optional local loopback listener.
        let (redirect_uri, listener_opt) = match redirect_uri_override
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
        {
            Some(custom) => {
                validate_oauth_url(&custom, "redirect_uri")?;
                (custom, None)
            }
            None => {
                let listener = TcpListener::bind("127.0.0.1:0")
                    .await
                    .map_err(|e| format!("Failed to bind local OAuth callback listener: {}", e))?;
                let port = listener
                    .local_addr()
                    .map_err(|e| format!("Failed to read local OAuth callback port: {}", e))?
                    .port();
                (format!("http://127.0.0.1:{}/callback", port), Some(listener))
            }
        };

        // Resolve static client credentials or perform Dynamic Client Registration.
        let static_client_id = oauth_cfg
            .client_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);

        let (client_id, client_secret) = if let Some(cid) = static_client_id {
            let resolved_secret = match oauth_cfg
                .client_secret
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                Some(raw_secret) => {
                    let raw_val = Value::String(raw_secret.to_string());
                    let (resolved, _) = secret_store.resolve_json_strings(&db, &raw_val).await?;
                    resolved
                        .as_str()
                        .map(|s| s.to_string())
                        .filter(|s| !s.is_empty())
                }
                None => None,
            };
            (cid, resolved_secret)
        } else if let Some(ref reg_ep) = metadata.registration_endpoint {
            match register_dynamic_client(&http_client, reg_ep, &redirect_uri).await {
                Ok(pair) => pair,
                Err(e) => {
                    emit_oauth_event(
                        sink.as_ref(),
                        &flow_id,
                        &srv.id,
                        "failed",
                        Some(e.clone()),
                        None,
                        None,
                    );
                    return Err(e);
                }
            }
        } else {
            let msg = "This OAuth server does not advertise dynamic client registration. Please configure a Client ID in Advanced OAuth Settings.".to_string();
            emit_oauth_event(
                sink.as_ref(),
                &flow_id,
                &srv.id,
                "failed",
                Some(msg.clone()),
                None,
                None,
            );
            return Err(msg);
        };

        let (code_verifier, code_challenge) = generate_pkce_pair();
        let state = generate_random_state();

        let mut auth_url = Url::parse(&metadata.authorization_endpoint)
            .map_err(|e| format!("Invalid authorization_endpoint URL: {}", e))?;
        {
            let mut pairs = auth_url.query_pairs_mut();
            pairs.append_pair("response_type", "code");
            pairs.append_pair("client_id", &client_id);
            pairs.append_pair("redirect_uri", &redirect_uri);
            pairs.append_pair("code_challenge", &code_challenge);
            pairs.append_pair("code_challenge_method", "S256");
            pairs.append_pair("state", &state);
            pairs.append_pair("resource", &metadata.resource);

            let effective_scope = oauth_cfg
                .scopes
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty());
            if let Some(sc) = effective_scope {
                pairs.append_pair("scope", sc);
            }
        }
        let authorization_url = auth_url.to_string();

        let (cancel_tx, cancel_rx) = oneshot::channel::<()>();
        let uses_local_loopback = listener_opt.is_some();

        // Cancel any previous pending flow for the same server and insert this one.
        {
            let mut flows = self.pending_flows.lock().await;
            let stale_ids: Vec<String> = flows
                .iter()
                .filter(|(_, f)| f.mcp_server_id == srv.id)
                .map(|(k, _)| k.clone())
                .collect();
            for stale_id in stale_ids {
                if let Some(mut old) = flows.remove(&stale_id) {
                    if let Some(tx) = old.cancel_tx.take() {
                        let _ = tx.send(());
                    }
                }
            }
            flows.insert(
                flow_id.clone(),
                PendingOAuthFlow {
                    flow_id: flow_id.clone(),
                    mcp_server_id: srv.id.clone(),
                    metadata,
                    client_id,
                    client_secret,
                    redirect_uri: redirect_uri.clone(),
                    code_verifier,
                    state: state.clone(),
                    cancel_tx: Some(cancel_tx),
                    created_at: Utc::now(),
                },
            );
        }

        emit_oauth_event(
            sink.as_ref(),
            &flow_id,
            &srv.id,
            "waiting",
            Some("Waiting for browser authorization…".to_string()),
            Some(authorization_url.clone()),
            Some(redirect_uri.clone()),
        );

        if let Some(listener) = listener_opt {
            let mgr = Arc::clone(self);
            let flow_id_bg = flow_id.clone();
            let server_id_bg = srv.id.clone();
            let db_bg = db.clone();
            let secret_store_bg = Arc::clone(&secret_store);
            let sink_bg = sink.clone();

            tokio::spawn(async move {
                let mut cancel_rx = cancel_rx;
                let deadline = tokio::time::Instant::now()
                    + Duration::from_secs(OAUTH_FLOW_TIMEOUT_SECS);
                loop {
                    let accepted = tokio::select! {
                        res = listener.accept() => match res {
                            Ok((stream, _)) => Some(stream),
                            Err(_) => None,
                        },
                        _ = &mut cancel_rx => None,
                        _ = tokio::time::sleep_until(deadline) => {
                            let expired = {
                                let mut flows = mgr.pending_flows.lock().await;
                                flows.remove(&flow_id_bg).is_some()
                            };
                            if expired {
                                emit_oauth_event(
                                    sink_bg.as_ref(),
                                    &flow_id_bg,
                                    &server_id_bg,
                                    "failed",
                                    Some("OAuth login timed out after 5 minutes.".to_string()),
                                    None,
                                    None,
                                );
                            }
                            None
                        }
                    };
                    let Some(mut stream) = accepted else {
                        break;
                    };
                    let mut reader = BufReader::new(&mut stream);
                    let mut request_line = String::new();
                    if reader.read_line(&mut request_line).await.is_err() {
                        continue;
                    }
                    // Drain headers until blank line.
                    let mut line = String::new();
                    loop {
                        line.clear();
                        match reader.read_line(&mut line).await {
                            Ok(0) | Err(_) => break,
                            Ok(_) => {
                                if line == "\r\n" || line == "\n" {
                                    break;
                                }
                            }
                        }
                    }

                    let target = request_line
                        .split_whitespace()
                        .nth(1)
                        .unwrap_or("/");
                    if !target.starts_with("/callback") {
                        let stream_ref = reader.into_inner();
                        write_html_http_response(
                            stream_ref,
                            404,
                            "Not Found",
                            &render_callback_html(false, "Unknown callback path."),
                        )
                        .await;
                        continue;
                    }

                    let full_url = format!("http://127.0.0.1{}", target);
                    let stream_ref = reader.into_inner();
                    match mgr
                        .complete_flow_by_id(
                            &db_bg,
                            &secret_store_bg,
                            &flow_id_bg,
                            &full_url,
                            sink_bg.as_ref(),
                        )
                        .await
                    {
                        Ok(_) => {
                            write_html_http_response(
                                stream_ref,
                                200,
                                "OK",
                                &render_callback_html(
                                    true,
                                    "Your MCP server is now connected to Helix. You can close this tab.",
                                ),
                            )
                            .await;
                        }
                        Err(err) => {
                            write_html_http_response(
                                stream_ref,
                                400,
                                "Bad Request",
                                &render_callback_html(false, &err),
                            )
                            .await;
                        }
                    }
                    break;
                }
            });
        }

        Ok(McpOAuthStartResult {
            flow_id,
            mcp_server_id: srv.id.clone(),
            authorization_url,
            redirect_uri,
            uses_local_loopback,
        })
    }

    /// Complete a pending OAuth flow by `flow_id` using either a full callback URL
    /// or a raw authorization code.
    pub async fn complete_flow_by_id(
        &self,
        db: &Db,
        secret_store: &SecretStore,
        flow_id: &str,
        callback_url_or_code: &str,
        sink: Option<&Arc<dyn EventSink>>,
    ) -> Result<McpOAuthStatus, String> {
        let mut flow = {
            let mut flows = self.pending_flows.lock().await;
            flows
                .remove(flow_id)
                .ok_or_else(|| "OAuth flow not found or already completed.".to_string())?
        };
        if let Some(tx) = flow.cancel_tx.take() {
            let _ = tx.send(());
        }

        let code = match parse_callback_input(callback_url_or_code, &flow.state) {
            Ok(c) => c,
            Err(e) => {
                emit_oauth_event(
                    sink,
                    &flow.flow_id,
                    &flow.mcp_server_id,
                    "failed",
                    Some(e.clone()),
                    None,
                    None,
                );
                return Err(e);
            }
        };

        self.exchange_code_and_store(db, secret_store, flow, &code, sink)
            .await
    }

    /// Complete a pending OAuth flow via the remote `helix-server` `/api/mcp/oauth/callback` route
    /// using query parameters (`state`, `code`, `error`, `error_description`).
    pub async fn complete_flow_by_state(
        &self,
        db: &Db,
        secret_store: &SecretStore,
        state: &str,
        code: Option<&str>,
        error: Option<&str>,
        error_description: Option<&str>,
        sink: Option<&Arc<dyn EventSink>>,
    ) -> Result<(McpOAuthStatus, String), String> {
        let mut flow = {
            let mut flows = self.pending_flows.lock().await;
            let matched_id = flows
                .iter()
                .find(|(_, f)| f.state == state)
                .map(|(k, _)| k.clone());
            match matched_id {
                Some(id) => flows.remove(&id),
                None => None,
            }
        }
        .ok_or_else(|| "Unknown or expired OAuth state parameter.".to_string())?;

        if let Some(tx) = flow.cancel_tx.take() {
            let _ = tx.send(());
        }

        if let Some(err) = error.map(str::trim).filter(|s| !s.is_empty()) {
            let detail = error_description
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|d| format!("{}: {}", err, d))
                .unwrap_or_else(|| err.to_string());
            let msg = format!("OAuth provider returned an error: {}", detail);
            emit_oauth_event(
                sink,
                &flow.flow_id,
                &flow.mcp_server_id,
                "failed",
                Some(msg.clone()),
                None,
                None,
            );
            return Err(msg);
        }

        let auth_code = code
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "Missing OAuth authorization code.".to_string())?;

        let status = self
            .exchange_code_and_store(db, secret_store, flow, auth_code, sink)
            .await?;
        let html = render_callback_html(
            true,
            "Your MCP server is now connected to Helix. You can close this tab.",
        );
        Ok((status, html))
    }

    async fn exchange_code_and_store(
        &self,
        db: &Db,
        secret_store: &SecretStore,
        flow: PendingOAuthFlow,
        code: &str,
        sink: Option<&Arc<dyn EventSink>>,
    ) -> Result<McpOAuthStatus, String> {
        let age = Utc::now().signed_duration_since(flow.created_at);
        if age.num_seconds() > OAUTH_FLOW_TIMEOUT_SECS as i64 {
            let msg = "OAuth login timed out. Please try connecting again.".to_string();
            emit_oauth_event(
                sink,
                &flow.flow_id,
                &flow.mcp_server_id,
                "failed",
                Some(msg.clone()),
                None,
                None,
            );
            return Err(msg);
        }

        emit_oauth_event(
            sink,
            &flow.flow_id,
            &flow.mcp_server_id,
            "exchanging",
            Some("Exchanging authorization code for tokens…".to_string()),
            None,
            None,
        );

        let mut form: Vec<(&str, String)> = vec![
            ("grant_type", "authorization_code".to_string()),
            ("code", code.to_string()),
            ("redirect_uri", flow.redirect_uri.clone()),
            ("client_id", flow.client_id.clone()),
            ("code_verifier", flow.code_verifier.clone()),
            ("resource", flow.metadata.resource.clone()),
        ];
        if let Some(ref cs) = flow.client_secret {
            form.push(("client_secret", cs.clone()));
        }

        let http_client = reqwest::Client::new();
        let resp = match http_client
            .post(&flow.metadata.token_endpoint)
            .header("Accept", "application/json")
            .form(&form)
            .timeout(Duration::from_secs(15))
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                let msg = format!("Token exchange request failed: {}", e);
                emit_oauth_event(
                    sink,
                    &flow.flow_id,
                    &flow.mcp_server_id,
                    "failed",
                    Some(msg.clone()),
                    None,
                    None,
                );
                return Err(msg);
            }
        };

        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        if !status.is_success() {
            let msg = format!(
                "Token exchange failed (HTTP {}): {}",
                status,
                body.trim()
            );
            emit_oauth_event(
                sink,
                &flow.flow_id,
                &flow.mcp_server_id,
                "failed",
                Some(msg.clone()),
                None,
                None,
            );
            return Err(msg);
        }

        let token_resp: TokenEndpointResponse = match serde_json::from_str(&body) {
            Ok(t) => t,
            Err(e) => {
                let msg = format!("Invalid token endpoint response: {}", e);
                emit_oauth_event(
                    sink,
                    &flow.flow_id,
                    &flow.mcp_server_id,
                    "failed",
                    Some(msg.clone()),
                    None,
                    None,
                );
                return Err(msg);
            }
        };

        let expires_at = token_resp
            .expires_in
            .filter(|&secs| secs > 0)
            .map(|secs| (Utc::now() + chrono::Duration::seconds(secs)).to_rfc3339());

        save_credentials(
            db,
            secret_store,
            &flow.mcp_server_id,
            Some(&flow.metadata.issuer),
            Some(&flow.metadata.authorization_endpoint),
            Some(&flow.metadata.token_endpoint),
            flow.metadata.registration_endpoint.as_deref(),
            Some(&flow.client_id),
            flow.client_secret.as_deref(),
            &token_resp.access_token,
            token_resp.refresh_token.as_deref(),
            false,
            token_resp.token_type.as_deref().or(Some("Bearer")),
            token_resp.scope.as_deref(),
            expires_at.as_deref(),
        )
        .await?;

        emit_oauth_event(
            sink,
            &flow.flow_id,
            &flow.mcp_server_id,
            "connected",
            Some("Connected!".to_string()),
            None,
            None,
        );

        self.get_status(db, &flow.mcp_server_id).await
    }

    /// Retrieve a valid OAuth access token for `mcp_server_id`, refreshing automatically
    /// if expired (within 60s skew) or if `force_refresh` is `true` (e.g. after a `401`).
    pub async fn get_valid_access_token(
        &self,
        db: &Db,
        secret_store: &SecretStore,
        mcp_server_id: &str,
        force_refresh: bool,
    ) -> Result<String, String> {
        let row = load_credential_row(db, mcp_server_id)
            .await?
            .ok_or_else(|| {
                "MCP server is not connected via OAuth. Please connect it in MCP Servers settings."
                    .to_string()
            })?;

        if !force_refresh && !is_expired(row.expires_at.as_deref(), TOKEN_EXPIRY_SKEW_SECS) {
            if let (Some(enc), Some(nonce)) =
                (row.access_token_enc.as_deref(), row.access_token_nonce.as_deref())
            {
                let decrypted = secret_store.decrypt(enc, nonce)?;
                if !decrypted.trim().is_empty() {
                    return Ok(decrypted.to_string());
                }
            }
        }

        // Acquire per-server refresh lock to prevent concurrent refresh races.
        let lock = self.refresh_lock_for(mcp_server_id).await;
        let _guard = lock.lock().await;

        let latest = load_credential_row(db, mcp_server_id)
            .await?
            .ok_or_else(|| "MCP OAuth credentials were disconnected.".to_string())?;

        // Double-check after acquiring lock: another request may have just refreshed.
        if !force_refresh && !is_expired(latest.expires_at.as_deref(), TOKEN_EXPIRY_SKEW_SECS) {
            if let (Some(enc), Some(nonce)) = (
                latest.access_token_enc.as_deref(),
                latest.access_token_nonce.as_deref(),
            ) {
                let decrypted = secret_store.decrypt(enc, nonce)?;
                if !decrypted.trim().is_empty() {
                    return Ok(decrypted.to_string());
                }
            }
        }

        let (refresh_enc, refresh_nonce) = match (
            latest.refresh_token_enc.as_deref(),
            latest.refresh_token_nonce.as_deref(),
        ) {
            (Some(e), Some(n)) if !e.is_empty() => (e, n),
            _ => {
                return Err(
                    "MCP OAuth access token expired and no refresh token is available. Please reconnect in MCP Servers settings."
                        .to_string(),
                );
            }
        };
        let refresh_token = secret_store.decrypt(refresh_enc, refresh_nonce)?;

        let token_endpoint = latest
            .token_endpoint
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "Missing token_endpoint for OAuth refresh.".to_string())?;
        let client_id = latest
            .client_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "Missing client_id for OAuth refresh.".to_string())?;

        let client_secret = match (
            latest.client_secret_enc.as_deref(),
            latest.client_secret_nonce.as_deref(),
        ) {
            (Some(e), Some(n)) if !e.is_empty() => Some(secret_store.decrypt(e, n)?.to_string()),
            _ => None,
        };

        let mut form: Vec<(&str, String)> = vec![
            ("grant_type", "refresh_token".to_string()),
            ("refresh_token", refresh_token.to_string()),
            ("client_id", client_id.to_string()),
        ];
        if let Some(ref cs) = client_secret {
            form.push(("client_secret", cs.clone()));
        }

        let http_client = reqwest::Client::new();
        let resp = http_client
            .post(token_endpoint)
            .header("Accept", "application/json")
            .form(&form)
            .timeout(Duration::from_secs(15))
            .send()
            .await
            .map_err(|e| format!("OAuth token refresh request failed: {}", e))?;

        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        if !status.is_success() {
            return Err(format!(
                "OAuth token refresh failed (HTTP {}): {}. Please reconnect in MCP Servers settings.",
                status,
                body.trim()
            ));
        }

        let token_resp: TokenEndpointResponse = serde_json::from_str(&body)
            .map_err(|e| format!("Invalid OAuth refresh response: {}", e))?;

        let expires_at = token_resp
            .expires_in
            .filter(|&secs| secs > 0)
            .map(|secs| (Utc::now() + chrono::Duration::seconds(secs)).to_rfc3339());

        save_credentials(
            db,
            secret_store,
            mcp_server_id,
            latest.issuer.as_deref(),
            latest.authorization_endpoint.as_deref(),
            latest.token_endpoint.as_deref(),
            latest.registration_endpoint.as_deref(),
            latest.client_id.as_deref(),
            client_secret.as_deref(),
            &token_resp.access_token,
            token_resp.refresh_token.as_deref(),
            true,
            token_resp
                .token_type
                .as_deref()
                .or(latest.token_type.as_deref())
                .or(Some("Bearer")),
            token_resp.scope.as_deref().or(latest.scope.as_deref()),
            expires_at.as_deref(),
        )
        .await?;

        Ok(token_resp.access_token)
    }

    pub fn render_error_html(detail: &str) -> String {
        render_callback_html(false, detail)
    }
}
