use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use reqwest::StatusCode;
use rsa::pkcs1::DecodeRsaPrivateKey;
use rsa::pkcs1v15::SigningKey;
use rsa::pkcs8::DecodePrivateKey;
use rsa::signature::{SignatureEncoding, Signer};
use rsa::RsaPrivateKey;
use serde_json::{json, Value};
use sha2::Sha256;
use tokio::sync::Mutex as TokioMutex;
use zeroize::Zeroizing;

use crate::db::Db;
use crate::secrets::SecretStore;

use super::remote::normalize_host;
use super::{SourceControlConfig, SourceControlError, SourceControlProviderKind};

/// Azure DevOps Entra ID resource UUID for `az account get-access-token`.
const AZURE_DEVOPS_RESOURCE_ID: &str = "499b84ac-1321-427f-aa17-267ca6975798";

const CLI_TOKEN_TTL: Duration = Duration::from_secs(300);

/// Proactively refresh cached GitHub App installation tokens when less than 5 minutes remain.
pub const GITHUB_APP_REFRESH_MARGIN_SECS: i64 = 300;
const GITHUB_APP_DEFAULT_TOKEN_TTL_SECS: i64 = 3600;
const GITHUB_APP_JWT_IAT_DRIFT_SECS: i64 = 60;
const GITHUB_APP_JWT_EXP_SECS: i64 = 540;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CredentialScheme {
    Bearer,
    BasicPat,
}

#[derive(Clone)]
pub struct ResolvedCredential {
    pub token: Zeroizing<String>,
    pub scheme: CredentialScheme,
    /// Human-readable source label: `"secret"`, `"env"`, `"gh_cli"`, `"glab_cli"`, `"az_cli"`, `"github_app"`.
    pub source: &'static str,
}

#[derive(Clone)]
struct CachedCliToken {
    credential: ResolvedCredential,
    expires_at: Instant,
}

#[derive(Clone)]
struct CachedInstallationToken {
    credential: ResolvedCredential,
    app_id: String,
    installation_id: String,
    expires_at: DateTime<Utc>,
}

pub struct CredentialResolver {
    http: reqwest::Client,
    github_api_base_override: Option<String>,
    cli_cache: TokioMutex<HashMap<String, CachedCliToken>>,
    github_app_cache: TokioMutex<HashMap<String, CachedInstallationToken>>,
}

impl Default for CredentialResolver {
    fn default() -> Self {
        let http = reqwest::Client::builder()
            .user_agent("helix-acp")
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self::new(http, None)
    }
}

impl CredentialResolver {
    pub fn new(http: reqwest::Client, github_api_base_override: Option<String>) -> Self {
        Self {
            http,
            github_api_base_override,
            cli_cache: TokioMutex::new(HashMap::new()),
            github_app_cache: TokioMutex::new(HashMap::new()),
        }
    }

    pub fn with_github_api_base_override(base: impl Into<String>) -> Self {
        let http = reqwest::Client::builder()
            .user_agent("helix-acp")
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self::new(http, Some(base.into()))
    }

    pub async fn invalidate(&self, provider: SourceControlProviderKind, host: &str) {
        let key = cache_key(provider, host);
        self.cli_cache.lock().await.remove(&key);
        self.github_app_cache.lock().await.remove(&key);
    }

    pub async fn resolve(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        provider: SourceControlProviderKind,
        host: &str,
    ) -> Result<ResolvedCredential, SourceControlError> {
        let normalized_host = normalize_host(host);
        let mut config = super::get_source_control_config_by_host(db, provider, &normalized_host)
            .await
            .map_err(SourceControlError::internal)?;
        if config.is_none()
            && provider == SourceControlProviderKind::AzureDevops
            && normalized_host.ends_with(".visualstudio.com")
        {
            config = super::get_source_control_config_by_host(db, provider, "dev.azure.com")
                .await
                .map_err(SourceControlError::internal)?;
        }

        if let Some(cfg) = &config {
            if !cfg.enabled {
                return Err(SourceControlError::unauthenticated(format!(
                    "{} host '{}' is disabled in Settings → Source Control.",
                    provider.label(),
                    normalized_host
                )));
            }
        }

        let auth_mode = config
            .as_ref()
            .map(|c| c.auth_mode.as_str())
            .unwrap_or("auto");

        match auth_mode {
            "secret" => {
                let cfg = config.as_ref().ok_or_else(|| {
                    SourceControlError::missing_credential(format!(
                        "No saved token configured for {} ({}).",
                        provider.label(),
                        normalized_host
                    ))
                })?;
                self.resolve_from_config_secret(db, secret_store, provider, &normalized_host, cfg)
                    .await
            }
            "env" => self.resolve_from_env(provider, &normalized_host).ok_or_else(|| {
                SourceControlError::missing_credential(env_hint(provider, &normalized_host))
            }),
            "cli" => self.resolve_from_cli(provider, &normalized_host).await,
            "github_app" => {
                if provider != SourceControlProviderKind::Github {
                    return Err(SourceControlError::invalid_config(format!(
                        "Auth mode 'github_app' is only supported for GitHub (not {}).",
                        provider.label()
                    )));
                }
                let cfg = config.as_ref().ok_or_else(|| {
                    SourceControlError::invalid_config(format!(
                        "No GitHub App configuration found for '{}'.",
                        normalized_host
                    ))
                })?;
                self.resolve_from_github_app(db, secret_store, &normalized_host, cfg)
                    .await
            }
            _ => {
                // "auto": 1. Saved secret -> 2. Environment variable -> 3. Cached CLI token
                if let Some(cfg) = &config {
                    if !cfg.token_ref.trim().is_empty() {
                        return self
                            .resolve_from_config_secret(
                                db,
                                secret_store,
                                provider,
                                &normalized_host,
                                cfg,
                            )
                            .await;
                    }
                }
                if let Some(cred) = self.resolve_from_env(provider, &normalized_host) {
                    return Ok(cred);
                }
                self.resolve_from_cli(provider, &normalized_host).await
            }
        }
    }

    async fn resolve_from_config_secret(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        provider: SourceControlProviderKind,
        host: &str,
        cfg: &SourceControlConfig,
    ) -> Result<ResolvedCredential, SourceControlError> {
        let raw_ref = cfg.token_ref.trim();
        if raw_ref.is_empty() {
            return Err(SourceControlError::missing_credential(format!(
                "No PAT configured for {} ({}) in Settings → Source Control.",
                provider.label(),
                host
            )));
        }
        let (resolved, _) = secret_store
            .resolve_template(db, raw_ref)
            .await
            .map_err(SourceControlError::missing_credential)?;
        let token = resolved.trim().to_string();
        if token.is_empty() {
            return Err(SourceControlError::missing_credential(format!(
                "Configured token for {} ({}) is empty.",
                provider.label(),
                host
            )));
        }
        let scheme = match provider {
            SourceControlProviderKind::Github | SourceControlProviderKind::Gitlab => {
                CredentialScheme::Bearer
            }
            SourceControlProviderKind::AzureDevops => CredentialScheme::BasicPat,
        };
        Ok(ResolvedCredential {
            token: Zeroizing::new(token),
            scheme,
            source: "secret",
        })
    }

    fn resolve_from_env(
        &self,
        provider: SourceControlProviderKind,
        host: &str,
    ) -> Option<ResolvedCredential> {
        match provider {
            SourceControlProviderKind::Github => {
                let vars: &[&str] = if host == "github.com" || host.ends_with(".ghe.com") {
                    &["GH_TOKEN", "GITHUB_TOKEN"]
                } else if std::env::var("GH_HOST")
                    .ok()
                    .map(|h| normalize_host(&h) == host)
                    .unwrap_or(false)
                {
                    &["GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"]
                } else {
                    &[]
                };
                for var in vars {
                    if let Ok(val) = std::env::var(var) {
                        let trimmed = val.trim();
                        if !trimmed.is_empty() {
                            return Some(ResolvedCredential {
                                token: Zeroizing::new(trimmed.to_string()),
                                scheme: CredentialScheme::Bearer,
                                source: "env",
                            });
                        }
                    }
                }
                None
            }
            SourceControlProviderKind::Gitlab => {
                let allow_env = host == "gitlab.com"
                    || host.ends_with(".gitlab.com")
                    || std::env::var("GITLAB_HOST")
                        .ok()
                        .map(|h| normalize_host(&h) == host)
                        .unwrap_or(true);
                if allow_env {
                    for var in ["GITLAB_TOKEN", "GL_TOKEN"] {
                        if let Ok(val) = std::env::var(var) {
                            let trimmed = val.trim();
                            if !trimmed.is_empty() {
                                return Some(ResolvedCredential {
                                    token: Zeroizing::new(trimmed.to_string()),
                                    scheme: CredentialScheme::Bearer,
                                    source: "env",
                                });
                            }
                        }
                    }
                }
                None
            }
            SourceControlProviderKind::AzureDevops => {
                for var in ["AZURE_DEVOPS_EXT_PAT", "ADO_PAT"] {
                    if let Ok(val) = std::env::var(var) {
                        let trimmed = val.trim();
                        if !trimmed.is_empty() {
                            return Some(ResolvedCredential {
                                token: Zeroizing::new(trimmed.to_string()),
                                scheme: CredentialScheme::BasicPat,
                                source: "env",
                            });
                        }
                    }
                }
                None
            }
        }
    }

    async fn resolve_from_cli(
        &self,
        provider: SourceControlProviderKind,
        host: &str,
    ) -> Result<ResolvedCredential, SourceControlError> {
        let key = cache_key(provider, host);
        {
            let guard = self.cli_cache.lock().await;
            if let Some(entry) = guard.get(&key) {
                if Instant::now() < entry.expires_at {
                    return Ok(entry.credential.clone());
                }
            }
        }

        let cred = match provider {
            SourceControlProviderKind::Github => fetch_gh_cli_token(host).await?,
            SourceControlProviderKind::Gitlab => fetch_glab_cli_token(host).await?,
            SourceControlProviderKind::AzureDevops => fetch_az_cli_token().await?,
        };

        self.cli_cache.lock().await.insert(
            key,
            CachedCliToken {
                credential: cred.clone(),
                expires_at: Instant::now() + CLI_TOKEN_TTL,
            },
        );
        Ok(cred)
    }

    async fn resolve_from_github_app(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        host: &str,
        cfg: &SourceControlConfig,
    ) -> Result<ResolvedCredential, SourceControlError> {
        let app_id = validate_github_app_id(cfg.app_id.as_deref(), host)?;
        let installation_id = validate_github_installation_id(cfg.installation_id.as_deref(), host)?;

        let key = cache_key(SourceControlProviderKind::Github, host);
        let refresh_cutoff = Utc::now() + ChronoDuration::seconds(GITHUB_APP_REFRESH_MARGIN_SECS);
        {
            let guard = self.github_app_cache.lock().await;
            if let Some(entry) = guard.get(&key) {
                if entry.app_id == app_id
                    && entry.installation_id == installation_id
                    && refresh_cutoff < entry.expires_at
                {
                    return Ok(entry.credential.clone());
                }
            }
        }

        let raw_ref = cfg.token_ref.trim();
        if raw_ref.is_empty() {
            return Err(SourceControlError::missing_credential(format!(
                "No GitHub App private key (PEM) configured for '{}' in Settings → Source Control.",
                host
            )));
        }
        let (resolved_pem, _) = secret_store
            .resolve_template(db, raw_ref)
            .await
            .map_err(SourceControlError::missing_credential)?;
        let pem = Zeroizing::new(resolved_pem.trim().to_string());
        if pem.is_empty() {
            return Err(SourceControlError::missing_credential(format!(
                "Configured GitHub App private key (PEM) for '{}' is empty.",
                host
            )));
        }

        let jwt = Zeroizing::new(sign_github_app_jwt(&app_id, &pem)?);
        let api_base = github_api_base_for_host(host, self.github_api_base_override.as_deref());
        let url = format!("{}/app/installations/{}/access_tokens", api_base, installation_id);

        let resp = self
            .http
            .post(&url)
            .bearer_auth(jwt.as_str())
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .send()
            .await
            .map_err(|e| {
                SourceControlError::network(format!(
                    "Failed to exchange GitHub App JWT for installation token on '{}': {}",
                    host, e
                ))
            })?;

        let status = resp.status();
        let retry_after = resp
            .headers()
            .get("retry-after")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<u64>().ok());
        let body_text = resp.text().await.unwrap_or_default();

        if !status.is_success() {
            let api_msg = serde_json::from_str::<Value>(&body_text)
                .ok()
                .and_then(|v| v.get("message").and_then(Value::as_str).map(str::to_string))
                .unwrap_or_else(|| {
                    if body_text.trim().is_empty() {
                        status.to_string()
                    } else {
                        body_text.chars().take(240).collect()
                    }
                });

            return Err(match status {
                StatusCode::UNAUTHORIZED => SourceControlError::unauthenticated(format!(
                    "GitHub App authentication failed on '{}' (401): {}. Verify App ID, private key PEM, and system clock.",
                    host, api_msg
                )),
                StatusCode::FORBIDDEN => SourceControlError::forbidden(format!(
                    "GitHub App installation access denied on '{}' (403): {}. Verify App permissions and installation status.",
                    host, api_msg
                )),
                StatusCode::NOT_FOUND => SourceControlError::not_found(format!(
                    "GitHub App installation '{}' not found on '{}' (404): {}. Verify the Installation ID.",
                    installation_id, host, api_msg
                )),
                StatusCode::TOO_MANY_REQUESTS => SourceControlError::rate_limited(
                    format!(
                        "GitHub App token exchange rate limited on '{}' (429): {}",
                        host, api_msg
                    ),
                    retry_after,
                ),
                _ => SourceControlError::internal(format!(
                    "GitHub App token exchange failed on '{}' (HTTP {}): {}",
                    host,
                    status.as_u16(),
                    api_msg
                )),
            });
        }

        let payload: Value = serde_json::from_str(&body_text).map_err(|e| {
            SourceControlError::internal(format!(
                "Invalid JSON response from GitHub App token exchange on '{}': {}",
                host, e
            ))
        })?;

        let token = payload
            .get("token")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                SourceControlError::internal(format!(
                    "GitHub App token exchange response on '{}' did not include a valid installation token.",
                    host
                ))
            })?
            .to_string();

        let expires_at = payload
            .get("expires_at")
            .and_then(Value::as_str)
            .and_then(|raw| DateTime::parse_from_rfc3339(raw).ok())
            .map(|dt| dt.with_timezone(&Utc))
            .unwrap_or_else(|| Utc::now() + ChronoDuration::seconds(GITHUB_APP_DEFAULT_TOKEN_TTL_SECS));

        let credential = ResolvedCredential {
            token: Zeroizing::new(token),
            scheme: CredentialScheme::Bearer,
            source: "github_app",
        };

        self.github_app_cache.lock().await.insert(
            key,
            CachedInstallationToken {
                credential: credential.clone(),
                app_id,
                installation_id,
                expires_at,
            },
        );

        Ok(credential)
    }
}

/// Resolve the GitHub REST API base URL for `github.com` or a GitHub Enterprise host.
pub fn github_api_base_for_host(host: &str, api_base_override: Option<&str>) -> String {
    if let Some(override_base) = api_base_override {
        return override_base.trim_end_matches('/').to_string();
    }
    let normalized = normalize_host(host);
    if normalized == "github.com" {
        "https://api.github.com".to_string()
    } else {
        format!("https://{}/api/v3", normalized)
    }
}

fn validate_github_app_id(
    app_id: Option<&str>,
    host: &str,
) -> Result<String, SourceControlError> {
    let clean = app_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "GitHub App ID is required for GitHub App authentication on '{}'. Configure App ID in Settings → Source Control.",
                host
            ))
        })?;
    if clean.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(SourceControlError::invalid_config(format!(
            "Invalid GitHub App ID '{}' for '{}': App ID must not contain whitespace or control characters.",
            clean, host
        )));
    }
    Ok(clean.to_string())
}

fn validate_github_installation_id(
    installation_id: Option<&str>,
    host: &str,
) -> Result<String, SourceControlError> {
    let clean = installation_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "GitHub App Installation ID is required for GitHub App authentication on '{}'. Configure Installation ID in Settings → Source Control.",
                host
            ))
        })?;
    let parsed = clean.parse::<u64>().ok().filter(|&n| n > 0).ok_or_else(|| {
        SourceControlError::invalid_config(format!(
            "Invalid GitHub App Installation ID '{}' for '{}': must be a positive numeric ID.",
            clean, host
        ))
    })?;
    Ok(parsed.to_string())
}

fn parse_rsa_private_key_pem(pem: &str) -> Result<RsaPrivateKey, SourceControlError> {
    let trimmed = pem.trim();
    if trimmed.is_empty() {
        return Err(SourceControlError::missing_credential(
            "GitHub App private key (PEM) is empty.",
        ));
    }

    if let Ok(key) = RsaPrivateKey::from_pkcs1_pem(trimmed) {
        return Ok(key);
    }
    if let Ok(key) = RsaPrivateKey::from_pkcs8_pem(trimmed) {
        return Ok(key);
    }

    if trimmed.contains("\\n") && !trimmed.contains('\n') {
        let normalized = trimmed.replace("\\n", "\n");
        if let Ok(key) = RsaPrivateKey::from_pkcs1_pem(&normalized) {
            return Ok(key);
        }
        if let Ok(key) = RsaPrivateKey::from_pkcs8_pem(&normalized) {
            return Ok(key);
        }
    }

    let pkcs1_err = RsaPrivateKey::from_pkcs1_pem(trimmed)
        .err()
        .map(|e| e.to_string())
        .unwrap_or_default();
    let pkcs8_err = RsaPrivateKey::from_pkcs8_pem(trimmed)
        .err()
        .map(|e| e.to_string())
        .unwrap_or_default();

    Err(SourceControlError::invalid_config(format!(
        "Invalid GitHub App private key PEM: expected an RSA PKCS#1 ('BEGIN RSA PRIVATE KEY') or PKCS#8 ('BEGIN PRIVATE KEY') PEM private key (PKCS#1: {}; PKCS#8: {}).",
        pkcs1_err, pkcs8_err
    )))
}

/// Sign a GitHub App RS256 JWT using the current UTC timestamp.
pub fn sign_github_app_jwt(
    app_id: &str,
    private_key_pem: &str,
) -> Result<String, SourceControlError> {
    sign_github_app_jwt_at(app_id, private_key_pem, Utc::now().timestamp())
}

/// Sign a GitHub App RS256 JWT at a specific Unix timestamp (seconds).
pub fn sign_github_app_jwt_at(
    app_id: &str,
    private_key_pem: &str,
    now_unix: i64,
) -> Result<String, SourceControlError> {
    let clean_app_id = app_id.trim();
    if clean_app_id.is_empty() {
        return Err(SourceControlError::invalid_config(
            "GitHub App ID is required to sign a GitHub App JWT.",
        ));
    }
    if clean_app_id
        .chars()
        .any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(SourceControlError::invalid_config(format!(
            "Invalid GitHub App ID '{}': App ID must not contain whitespace or control characters.",
            clean_app_id
        )));
    }

    let private_key = parse_rsa_private_key_pem(private_key_pem)?;

    let header = json!({
        "alg": "RS256",
        "typ": "JWT",
    });
    let payload = json!({
        "iat": now_unix - GITHUB_APP_JWT_IAT_DRIFT_SECS,
        "exp": now_unix + GITHUB_APP_JWT_EXP_SECS,
        "iss": clean_app_id,
    });

    let header_bytes = serde_json::to_vec(&header)
        .map_err(|e| SourceControlError::internal(format!("Failed to serialize JWT header: {}", e)))?;
    let payload_bytes = serde_json::to_vec(&payload)
        .map_err(|e| SourceControlError::internal(format!("Failed to serialize JWT payload: {}", e)))?;

    let signing_input = format!(
        "{}.{}",
        URL_SAFE_NO_PAD.encode(header_bytes),
        URL_SAFE_NO_PAD.encode(payload_bytes)
    );

    let signing_key = SigningKey::<Sha256>::new(private_key);
    let signature = signing_key.sign(signing_input.as_bytes());
    let encoded_sig = URL_SAFE_NO_PAD.encode(signature.to_bytes());

    Ok(format!("{}.{}", signing_input, encoded_sig))
}

fn cache_key(provider: SourceControlProviderKind, host: &str) -> String {
    format!("{}:{}", provider.as_str(), normalize_host(host))
}

fn env_hint(provider: SourceControlProviderKind, host: &str) -> String {
    match provider {
        SourceControlProviderKind::Github => format!(
            "No GitHub token in environment for '{}'. Set GH_TOKEN / GITHUB_TOKEN or configure a PAT in Settings → Source Control.",
            host
        ),
        SourceControlProviderKind::Gitlab => format!(
            "No GitLab token in environment for '{}'. Set GITLAB_TOKEN / GL_TOKEN or configure a PAT in Settings → Source Control.",
            host
        ),
        SourceControlProviderKind::AzureDevops => format!(
            "No Azure DevOps PAT in environment for '{}'. Set AZURE_DEVOPS_EXT_PAT or configure a PAT in Settings → Source Control.",
            host
        ),
    }
}

fn build_cli_command(program: &str) -> tokio::process::Command {
    let resolved = crate::acp::discovery::resolve_executable_path(program)
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| program.to_string());
    let mut cmd = tokio::process::Command::new(resolved);
    if let Some(enriched_path) = crate::acp::transports::enriched_process_path(None) {
        cmd.env("PATH", enriched_path);
    }
    #[cfg(windows)]
    {
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

async fn fetch_gh_cli_token(host: &str) -> Result<ResolvedCredential, SourceControlError> {
    let mut cmd = build_cli_command("gh");
    cmd.args(["auth", "token", "--hostname", host]);
    let output = tokio::time::timeout(Duration::from_secs(15), cmd.output())
        .await
        .map_err(|_| {
            SourceControlError::network(format!(
                "Timed out running `gh auth token --hostname {}`.",
                host
            ))
        })?
        .map_err(|_| {
            SourceControlError::missing_credential(format!(
                "No GitHub credential for '{}'. Configure a PAT in Settings → Source Control, set GH_TOKEN, or install `gh` and run `gh auth login`.",
                host
            ))
        })?;

    if !output.status.success() {
        return Err(SourceControlError::unauthenticated(format!(
            "GitHub CLI is not authenticated for '{}'. Run `gh auth login --hostname {}` or configure a PAT in Settings → Source Control.",
            host, host
        )));
    }

    let token = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if token.is_empty() {
        return Err(SourceControlError::unauthenticated(format!(
            "`gh auth token` returned an empty token for '{}'.",
            host
        )));
    }
    Ok(ResolvedCredential {
        token: Zeroizing::new(token),
        scheme: CredentialScheme::Bearer,
        source: "gh_cli",
    })
}

async fn fetch_glab_cli_token(host: &str) -> Result<ResolvedCredential, SourceControlError> {
    let mut cmd = build_cli_command("glab");
    cmd.args(["config", "get", "token", "--host", host]);
    let output = tokio::time::timeout(Duration::from_secs(15), cmd.output())
        .await
        .map_err(|_| {
            SourceControlError::network(format!(
                "Timed out running `glab config get token --host {}`.",
                host
            ))
        })?
        .map_err(|_| {
            SourceControlError::missing_credential(format!(
                "No GitLab credential for '{}'. Configure a PAT in Settings → Source Control, set GITLAB_TOKEN, or install `glab` and run `glab auth login`.",
                host
            ))
        })?;

    if !output.status.success() {
        return Err(SourceControlError::unauthenticated(format!(
            "GitLab CLI is not authenticated for '{}'. Run `glab auth login --hostname {}` or configure a PAT in Settings → Source Control.",
            host, host
        )));
    }

    let token = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if token.is_empty() || token == "null" {
        return Err(SourceControlError::unauthenticated(format!(
            "`glab config get token` returned an empty token for '{}'.",
            host
        )));
    }
    Ok(ResolvedCredential {
        token: Zeroizing::new(token),
        scheme: CredentialScheme::Bearer,
        source: "glab_cli",
    })
}

async fn fetch_az_cli_token() -> Result<ResolvedCredential, SourceControlError> {
    let mut cmd = build_cli_command("az");
    cmd.args([
        "account",
        "get-access-token",
        "--resource",
        AZURE_DEVOPS_RESOURCE_ID,
        "--query",
        "accessToken",
        "-o",
        "tsv",
    ]);
    let output = tokio::time::timeout(Duration::from_secs(30), cmd.output())
        .await
        .map_err(|_| {
            SourceControlError::network(
                "Timed out waiting for Azure CLI (`az account get-access-token`). Consider configuring a PAT in Settings → Source Control for faster access.",
            )
        })?
        .map_err(|_| {
            SourceControlError::missing_credential(
                "No Azure DevOps credential found. Configure a PAT in Settings → Source Control, set AZURE_DEVOPS_EXT_PAT, or install Azure CLI and run `az login`.",
            )
        })?;

    if !output.status.success() {
        return Err(SourceControlError::unauthenticated(
            "Azure CLI is not authenticated. Run `az login` or configure a PAT in Settings → Source Control.",
        ));
    }

    let token = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if token.is_empty() {
        return Err(SourceControlError::unauthenticated(
            "`az account get-access-token` returned an empty token.",
        ));
    }
    Ok(ResolvedCredential {
        token: Zeroizing::new(token),
        scheme: CredentialScheme::Bearer,
        source: "az_cli",
    })
}

/// Apply a resolved credential to a `reqwest::RequestBuilder`.
pub fn apply_auth(
    req: reqwest::RequestBuilder,
    cred: &ResolvedCredential,
) -> reqwest::RequestBuilder {
    match cred.scheme {
        CredentialScheme::Bearer => req.bearer_auth(cred.token.as_str()),
        CredentialScheme::BasicPat => req.basic_auth("", Some(cred.token.as_str())),
    }
}
