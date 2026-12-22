use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use tokio::sync::Mutex as TokioMutex;
use zeroize::Zeroizing;

use crate::db::Db;
use crate::secrets::SecretStore;

use super::remote::normalize_host;
use super::{SourceControlConfig, SourceControlError, SourceControlProviderKind};

/// Azure DevOps Entra ID resource UUID for `az account get-access-token`.
const AZURE_DEVOPS_RESOURCE_ID: &str = "499b84ac-1321-427f-aa17-267ca6975798";

const CLI_TOKEN_TTL: Duration = Duration::from_secs(300);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CredentialScheme {
    Bearer,
    BasicPat,
}

#[derive(Clone)]
pub struct ResolvedCredential {
    pub token: Zeroizing<String>,
    pub scheme: CredentialScheme,
    /// Human-readable source label: `"secret"`, `"env"`, `"gh_cli"`, `"az_cli"`.
    pub source: &'static str,
}

#[derive(Clone)]
struct CachedCliToken {
    credential: ResolvedCredential,
    expires_at: Instant,
}

#[derive(Default)]
pub struct CredentialResolver {
    cli_cache: TokioMutex<HashMap<String, CachedCliToken>>,
}

impl CredentialResolver {
    pub async fn invalidate(&self, provider: SourceControlProviderKind, host: &str) {
        let key = cache_key(provider, host);
        self.cli_cache.lock().await.remove(&key);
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
