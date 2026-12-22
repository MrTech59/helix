pub mod azure_devops;
pub mod credentials;
pub mod github;
pub mod gitlab;
pub mod mcp;
pub mod remote;

use std::sync::Arc;

use async_trait::async_trait;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::{query, query_as};
use uuid::Uuid;

use crate::db::Db;
use crate::secrets::SecretStore;
use crate::service::FileChangeEntry;

use self::azure_devops::AzureDevOpsClient;
use self::credentials::{CredentialResolver, ResolvedCredential};
use self::github::GitHubClient;
use self::gitlab::GitLabClient;
use self::remote::{
    detect_repository_from_dir, normalize_host, parse_azure_issue_scope, parse_azure_repo_path,
};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum SourceControlProviderKind {
    Github,
    Gitlab,
    AzureDevops,
}

impl SourceControlProviderKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Github => "github",
            Self::Gitlab => "gitlab",
            Self::AzureDevops => "azure_devops",
        }
    }

    pub fn label(&self) -> &'static str {
        match self {
            Self::Github => "GitHub",
            Self::Gitlab => "GitLab",
            Self::AzureDevops => "Azure DevOps",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, String> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "github" | "gh" => Ok(Self::Github),
            "gitlab" | "gl" => Ok(Self::Gitlab),
            "azure_devops" | "azure-devops" | "ado" | "azure" => Ok(Self::AzureDevops),
            other => Err(format!("Unsupported source control provider '{}'", other)),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SourceControlErrorKind {
    MissingCredential,
    Unauthenticated,
    Forbidden,
    RateLimited,
    NotFound,
    InvalidConfig,
    Network,
    Internal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceControlError {
    pub kind: SourceControlErrorKind,
    pub message: String,
    pub retry_after_secs: Option<u64>,
}

impl SourceControlError {
    pub fn missing_credential(msg: impl Into<String>) -> Self {
        Self {
            kind: SourceControlErrorKind::MissingCredential,
            message: msg.into(),
            retry_after_secs: None,
        }
    }
    pub fn unauthenticated(msg: impl Into<String>) -> Self {
        Self {
            kind: SourceControlErrorKind::Unauthenticated,
            message: msg.into(),
            retry_after_secs: None,
        }
    }
    pub fn forbidden(msg: impl Into<String>) -> Self {
        Self {
            kind: SourceControlErrorKind::Forbidden,
            message: msg.into(),
            retry_after_secs: None,
        }
    }
    pub fn rate_limited(msg: impl Into<String>, retry_after_secs: Option<u64>) -> Self {
        Self {
            kind: SourceControlErrorKind::RateLimited,
            message: msg.into(),
            retry_after_secs,
        }
    }
    pub fn not_found(msg: impl Into<String>) -> Self {
        Self {
            kind: SourceControlErrorKind::NotFound,
            message: msg.into(),
            retry_after_secs: None,
        }
    }
    pub fn invalid_config(msg: impl Into<String>) -> Self {
        Self {
            kind: SourceControlErrorKind::InvalidConfig,
            message: msg.into(),
            retry_after_secs: None,
        }
    }
    pub fn network(msg: impl Into<String>) -> Self {
        Self {
            kind: SourceControlErrorKind::Network,
            message: msg.into(),
            retry_after_secs: None,
        }
    }
    pub fn internal(msg: impl Into<String>) -> Self {
        Self {
            kind: SourceControlErrorKind::Internal,
            message: msg.into(),
            retry_after_secs: None,
        }
    }
}

impl std::fmt::Display for SourceControlError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for SourceControlError {}

impl From<SourceControlError> for String {
    fn from(value: SourceControlError) -> Self {
        value.message
    }
}

// ---------------------------------------------------------------------------
// Configuration & Link Models (persisted in SQLite)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct SourceControlConfig {
    pub id: String,
    pub provider: String,
    pub host: String,
    pub auth_mode: String,
    pub token_ref: String,
    pub enabled: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSourceControl {
    pub project_id: String,
    pub provider: String,
    pub host: String,
    pub repo_path: String,
    pub issue_scope: String,
    pub default_branch: String,
    pub auto_detected: bool,
    pub enabled: bool,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct SessionSourceControlLink {
    pub id: String,
    pub session_id: String,
    pub link_type: String,
    pub provider: String,
    pub host: String,
    pub scope: String,
    pub item_key: String,
    pub title: String,
    pub url: String,
    pub state: String,
    pub link_source: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DetectedRepository {
    pub provider: SourceControlProviderKind,
    pub host: String,
    pub repo_path: String,
    pub issue_scope: String,
    pub remote_url: String,
    pub default_branch: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProjectGitBranches {
    pub current_branch: Option<String>,
    pub default_branch: Option<String>,
    pub branches: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthProbeResult {
    pub ok: bool,
    pub provider: SourceControlProviderKind,
    pub host: String,
    pub account: Option<String>,
    pub source: Option<String>,
    pub detail: String,
}

// ---------------------------------------------------------------------------
// Pull Request Neutral Models
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestCapabilities {
    pub create: bool,
    pub comment: bool,
    pub review: bool,
    pub merge: bool,
    pub diff: bool,
    pub checks: bool,
    pub draft: bool,
    #[serde(default)]
    pub resolve_threads: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestActor {
    pub login: String,
    pub display_name: Option<String>,
    pub avatar_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestLabel {
    pub name: String,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestSummary {
    pub provider: SourceControlProviderKind,
    pub number: u64,
    pub title: String,
    pub url: String,
    pub state: String, // "open" | "merged" | "closed"
    pub is_draft: bool,
    pub head_branch: String,
    pub base_branch: String,
    pub author: Option<PullRequestActor>,
    pub labels: Vec<PullRequestLabel>,
    pub checks_state: Option<String>, // "passing" | "failing" | "pending" | "none"
    pub review_decision: Option<String>, // "approved" | "changes_requested" | "pending"
    #[serde(default)]
    pub requested_reviewers: Vec<PullRequestActor>,
    #[serde(default)]
    pub is_authored_by_viewer: Option<bool>,
    #[serde(default)]
    pub is_review_requested: Option<bool>,
    #[serde(default)]
    pub comment_count: Option<usize>,
    #[serde(default)]
    pub changed_files: Option<usize>,
    #[serde(default)]
    pub additions: Option<usize>,
    #[serde(default)]
    pub deletions: Option<usize>,
    #[serde(default)]
    pub mergeable: Option<bool>,
    #[serde(default)]
    pub merge_state_status: Option<String>, // "clean" | "dirty" | "blocked" | "behind" | "unstable" | "draft" | "unknown"
    #[serde(default)]
    pub unresolved_thread_count: Option<usize>,
    #[serde(default)]
    pub checks_passing_count: Option<usize>,
    #[serde(default)]
    pub checks_failing_count: Option<usize>,
    #[serde(default)]
    pub checks_pending_count: Option<usize>,
    #[serde(default)]
    pub linked_session_count: Option<usize>,
    #[serde(default)]
    pub head_repo_full_name: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestReviewer {
    pub actor: PullRequestActor,
    pub status: String, // "approved" | "changes_requested" | "commented" | "pending"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestCheck {
    pub name: String,
    pub status: String, // "passing" | "failing" | "pending" | "neutral"
    pub detail: Option<String>,
    pub url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestComment {
    pub id: String,
    pub thread_id: Option<String>,
    #[serde(default)]
    pub thread_node_id: Option<String>,
    pub author: Option<PullRequestActor>,
    pub body: String,
    pub file_path: Option<String>,
    pub line: Option<u64>,
    pub is_resolved: Option<bool>,
    #[serde(default)]
    pub is_outdated: Option<bool>,
    #[serde(default)]
    pub kind: Option<String>, // "comment" | "review_comment" | "review_approved" | "review_changes_requested" | "review_commented"
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestDetail {
    pub summary: PullRequestSummary,
    pub body: String,
    pub mergeable: Option<bool>,
    #[serde(default)]
    pub merge_state_status: Option<String>,
    #[serde(default)]
    pub unresolved_thread_count: Option<usize>,
    pub head_sha: Option<String>,
    pub reviewers: Vec<PullRequestReviewer>,
    pub checks: Vec<PullRequestCheck>,
    pub comments: Vec<PullRequestComment>,
    pub capabilities: PullRequestCapabilities,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestListFilter {
    /// "open" | "closed" | "merged" | "all"
    pub state: Option<String>,
    /// "all" | "authored" | "review_requested"
    pub involvement: Option<String>,
    pub search: Option<String>,
    pub head_branch: Option<String>,
    pub limit: Option<usize>,
    pub page: Option<usize>,
    #[serde(default)]
    pub cursor: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestPage {
    pub items: Vec<PullRequestSummary>,
    pub has_more: bool,
    #[serde(default)]
    pub next_cursor: Option<String>,
    #[serde(default)]
    pub total_count: Option<usize>,
    pub capabilities: PullRequestCapabilities,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CrossProjectPullRequestFilter {
    /// "open" | "closed" | "merged" | "all"
    pub state: Option<String>,
    /// "all" | "authored" | "review_requested"
    pub involvement: Option<String>,
    pub search: Option<String>,
    /// Optional provider filter: "github" | "azure_devops"
    pub provider: Option<String>,
    /// Optional subset of project IDs to include
    pub project_ids: Option<Vec<String>>,
    pub limit_per_project: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrossProjectPullRequestItem {
    pub project_id: String,
    pub project_name: String,
    pub repo_path: String,
    pub host: String,
    pub pr: PullRequestSummary,
    #[serde(default)]
    pub linked_session_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrossProjectLinkedProject {
    pub project_id: String,
    pub project_name: String,
    pub provider: String,
    pub host: String,
    pub repo_path: String,
    pub default_branch: String,
    pub pr_count: usize,
    pub has_more: bool,
    #[serde(default)]
    pub next_cursor: Option<String>,
    #[serde(default)]
    pub total_count: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrossProjectUnlinkedProject {
    pub project_id: String,
    pub project_name: String,
    pub working_dir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrossProjectPullRequestError {
    pub project_id: String,
    pub project_name: String,
    pub provider: String,
    pub repo_path: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrossProjectPullRequestPage {
    pub items: Vec<CrossProjectPullRequestItem>,
    pub errors: Vec<CrossProjectPullRequestError>,
    pub configured_project_count: usize,
    #[serde(default)]
    pub linked_projects: Vec<CrossProjectLinkedProject>,
    #[serde(default)]
    pub unlinked_projects: Vec<CrossProjectUnlinkedProject>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatePullRequestInput {
    pub title: String,
    pub body: String,
    pub head_branch: String,
    pub base_branch: String,
    pub is_draft: Option<bool>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ReviewVerdict {
    Approve,
    RequestChanges,
    Comment,
}

impl ReviewVerdict {
    pub fn parse(raw: &str) -> Result<Self, String> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "approve" | "approved" => Ok(Self::Approve),
            "request_changes" | "request-changes" | "reject" => Ok(Self::RequestChanges),
            "comment" => Ok(Self::Comment),
            other => Err(format!("Unsupported review verdict '{}'", other)),
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum MergeMethod {
    Merge,
    Squash,
    Rebase,
}

impl MergeMethod {
    pub fn parse(raw: Option<&str>) -> Self {
        match raw.unwrap_or("squash").trim().to_ascii_lowercase().as_str() {
            "merge" => Self::Merge,
            "rebase" => Self::Rebase,
            _ => Self::Squash,
        }
    }
}

// ---------------------------------------------------------------------------
// Issue / Work Item Neutral Models
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueCapabilities {
    pub create: bool,
    pub comment: bool,
    pub set_state: bool,
    pub labels: bool,
    pub work_item_types: bool,
    pub linked_pull_requests: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueStateOption {
    pub name: String,
    /// "open" | "in_progress" | "closed"
    pub category: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueLinkedPullRequest {
    pub number: u64,
    pub title: Option<String>,
    pub url: String,
    pub state: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueSummary {
    pub provider: SourceControlProviderKind,
    pub key: String,
    pub display_key: String,
    pub title: String,
    pub url: String,
    pub state: String,
    /// "open" | "in_progress" | "closed"
    pub state_category: String,
    pub work_item_type: Option<String>,
    pub author: Option<PullRequestActor>,
    pub assignees: Vec<PullRequestActor>,
    pub labels: Vec<PullRequestLabel>,
    pub comment_count: usize,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueComment {
    pub id: String,
    pub author: Option<PullRequestActor>,
    pub body: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueDetail {
    pub summary: IssueSummary,
    pub body: String,
    pub states: Vec<IssueStateOption>,
    pub comments: Vec<IssueComment>,
    pub linked_pull_requests: Vec<IssueLinkedPullRequest>,
    pub capabilities: IssueCapabilities,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct IssueListFilter {
    /// "open" | "closed" | "all"
    pub state: Option<String>,
    /// "all" | "assigned" | "authored"
    pub involvement: Option<String>,
    pub search: Option<String>,
    pub labels: Option<Vec<String>>,
    pub limit: Option<usize>,
    pub page: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IssuePage {
    pub items: Vec<IssueSummary>,
    pub has_more: bool,
    pub capabilities: IssueCapabilities,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateIssueInput {
    pub title: String,
    pub body: String,
    pub labels: Option<Vec<String>>,
    pub work_item_type: Option<String>,
}

// ---------------------------------------------------------------------------
// Provider Traits
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
pub struct RepoTarget {
    pub host: String,
    pub repo_path: String,
}

#[derive(Debug, Clone)]
pub struct IssueScope {
    pub host: String,
    pub scope: String,
}

#[async_trait]
pub trait PullRequestProvider: Send + Sync {
    async fn list_pull_requests(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        filter: &PullRequestListFilter,
    ) -> Result<PullRequestPage, SourceControlError>;

    async fn get_pull_request(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
    ) -> Result<PullRequestDetail, SourceControlError>;

    async fn get_pull_request_diff(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
    ) -> Result<Vec<FileChangeEntry>, SourceControlError>;

    async fn create_pull_request(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        input: &CreatePullRequestInput,
    ) -> Result<PullRequestSummary, SourceControlError>;

    async fn comment_on_pull_request(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        body: &str,
        thread_id: Option<&str>,
    ) -> Result<PullRequestComment, SourceControlError>;

    async fn submit_review(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        verdict: ReviewVerdict,
        body: Option<&str>,
    ) -> Result<(), SourceControlError>;

    async fn merge_pull_request(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        method: MergeMethod,
        commit_title: Option<&str>,
    ) -> Result<(), SourceControlError>;

    async fn update_pull_request_state(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        state: &str,
    ) -> Result<PullRequestSummary, SourceControlError>;

    async fn set_pull_request_draft(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        is_draft: bool,
    ) -> Result<PullRequestSummary, SourceControlError>;

    async fn resolve_pull_request_thread(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        thread_id: &str,
        resolved: bool,
    ) -> Result<(), SourceControlError>;
}

#[async_trait]
pub trait IssueTracker: Send + Sync {
    async fn list_issues(
        &self,
        scope: &IssueScope,
        cred: &ResolvedCredential,
        filter: &IssueListFilter,
    ) -> Result<IssuePage, SourceControlError>;

    async fn get_issue(
        &self,
        scope: &IssueScope,
        cred: &ResolvedCredential,
        key: &str,
    ) -> Result<IssueDetail, SourceControlError>;

    async fn create_issue(
        &self,
        scope: &IssueScope,
        cred: &ResolvedCredential,
        input: &CreateIssueInput,
    ) -> Result<IssueSummary, SourceControlError>;

    async fn comment_on_issue(
        &self,
        scope: &IssueScope,
        cred: &ResolvedCredential,
        key: &str,
        body: &str,
    ) -> Result<IssueComment, SourceControlError>;

    async fn update_issue_state(
        &self,
        scope: &IssueScope,
        cred: &ResolvedCredential,
        key: &str,
        state: &str,
    ) -> Result<(), SourceControlError>;
}

// ---------------------------------------------------------------------------
// SourceControlManager (Central Facade)
// ---------------------------------------------------------------------------

pub struct SourceControlManager {
    pub credentials: CredentialResolver,
    pub github: GitHubClient,
    pub gitlab: GitLabClient,
    pub azure_devops: AzureDevOpsClient,
}

impl Default for SourceControlManager {
    fn default() -> Self {
        let http = reqwest::Client::builder()
            .user_agent("helix-acp")
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            credentials: CredentialResolver::default(),
            github: GitHubClient::new(http.clone(), None),
            gitlab: GitLabClient::new(http.clone(), None),
            azure_devops: AzureDevOpsClient::new(http, None),
        }
    }
}

impl SourceControlManager {
    pub async fn test_connection(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        provider: SourceControlProviderKind,
        host: &str,
        organization_hint: Option<&str>,
    ) -> AuthProbeResult {
        let normalized_host = normalize_host(host);
        self.credentials.invalidate(provider, &normalized_host).await;
        match self
            .credentials
            .resolve(db, secret_store, provider, &normalized_host)
            .await
        {
            Ok(cred) => match provider {
                SourceControlProviderKind::Github => {
                    match self.github.probe_viewer(&normalized_host, &cred).await {
                        Ok(login) => AuthProbeResult {
                            ok: true,
                            provider,
                            host: normalized_host,
                            account: Some(login.clone()),
                            source: Some(cred.source.to_string()),
                            detail: format!("Authenticated as {} via {}.", login, cred.source),
                        },
                        Err(err) => AuthProbeResult {
                            ok: false,
                            provider,
                            host: normalized_host,
                            account: None,
                            source: Some(cred.source.to_string()),
                            detail: err.message,
                        },
                    }
                }
                SourceControlProviderKind::Gitlab => {
                    match self.gitlab.probe_viewer(&normalized_host, &cred).await {
                        Ok(username) => AuthProbeResult {
                            ok: true,
                            provider,
                            host: normalized_host,
                            account: Some(username.clone()),
                            source: Some(cred.source.to_string()),
                            detail: format!("Authenticated as {} via {}.", username, cred.source),
                        },
                        Err(err) => AuthProbeResult {
                            ok: false,
                            provider,
                            host: normalized_host,
                            account: None,
                            source: Some(cred.source.to_string()),
                            detail: err.message,
                        },
                    }
                }
                SourceControlProviderKind::AzureDevops => {
                    let effective_org_hint: Option<String> = organization_hint
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string)
                        .or_else(|| {
                            if normalized_host.ends_with(".visualstudio.com")
                                && normalized_host != "app.vssps.visualstudio.com"
                            {
                                normalized_host.split('.').next().map(str::to_string)
                            } else {
                                None
                            }
                        });
                    let inferred_org = if effective_org_hint.is_none() {
                        infer_azure_organization_for_host(db, &normalized_host).await
                    } else {
                        None
                    };
                    let org_hint = effective_org_hint.as_deref().or(inferred_org.as_deref());
                    match self
                        .azure_devops
                        .probe_viewer(&normalized_host, org_hint, &cred)
                        .await
                    {
                        Ok(account) => AuthProbeResult {
                            ok: true,
                            provider,
                            host: normalized_host,
                            account: Some(account.clone()),
                            source: Some(cred.source.to_string()),
                            detail: format!("Authenticated as {} via {}.", account, cred.source),
                        },
                        Err(err) => AuthProbeResult {
                            ok: false,
                            provider,
                            host: normalized_host,
                            account: None,
                            source: Some(cred.source.to_string()),
                            detail: err.message,
                        },
                    }
                }
            },
            Err(err) => AuthProbeResult {
                ok: false,
                provider,
                host: normalized_host,
                account: None,
                source: None,
                detail: err.message,
            },
        }
    }

    pub async fn resolve_project_binding(
        &self,
        db: &Db,
        project_id: &str,
    ) -> Result<ProjectSourceControl, SourceControlError> {
        if let Some(existing) = get_project_source_control(db, project_id)
            .await
            .map_err(SourceControlError::internal)?
        {
            if !existing.enabled {
                return Err(SourceControlError::invalid_config(
                    "Source control integration is disabled for this project.",
                ));
            }
            return Ok(existing);
        }

        let project = crate::service::get_project(db, project_id.to_string())
            .await
            .map_err(|e| SourceControlError::not_found(format!("Project not found: {}", e)))?;

        if project.working_dir.trim().is_empty() {
            return Err(SourceControlError::invalid_config(
                "Project has no working directory configured.",
            ));
        }

        let detected = detect_repository_from_dir(&project.working_dir, None).ok_or_else(|| {
            SourceControlError::invalid_config(
                "Could not detect a GitHub, GitLab, or Azure DevOps git remote in this project's working directory. Configure one manually in Project Config.",
            )
        })?;

        let saved = upsert_project_source_control(
            db,
            project_id,
            detected.provider,
            &detected.host,
            &detected.repo_path,
            &detected.issue_scope,
            detected.default_branch.as_deref().unwrap_or("main"),
            true,
            true,
        )
        .await
        .map_err(SourceControlError::internal)?;

        Ok(saved)
    }

    pub async fn list_pull_requests(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        project_id: &str,
        filter: &PullRequestListFilter,
    ) -> Result<PullRequestPage, SourceControlError> {
        let binding = self.resolve_project_binding(db, project_id).await?;
        let provider = SourceControlProviderKind::parse(&binding.provider)
            .map_err(SourceControlError::invalid_config)?;
        let cred = self
            .credentials
            .resolve(db, secret_store, provider, &binding.host)
            .await?;
        let target = RepoTarget {
            host: binding.host,
            repo_path: binding.repo_path,
        };
        let mut page = match provider {
            SourceControlProviderKind::Github => {
                self.github.list_pull_requests(&target, &cred, filter).await?
            }
            SourceControlProviderKind::Gitlab => {
                self.gitlab.list_pull_requests(&target, &cred, filter).await?
            }
            SourceControlProviderKind::AzureDevops => {
                self.azure_devops
                    .list_pull_requests(&target, &cred, filter)
                    .await?
            }
        };
        if let Ok(linked_counts) = count_linked_sessions_for_project(db, project_id).await {
            for pr in &mut page.items {
                let count = linked_counts
                    .get(&pr.number.to_string())
                    .copied()
                    .unwrap_or(0);
                pr.linked_session_count = Some(count);
            }
        }
        Ok(page)
    }

    pub async fn list_all_pull_requests(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        filter: &CrossProjectPullRequestFilter,
    ) -> Result<CrossProjectPullRequestPage, SourceControlError> {
        use futures::stream::{self, StreamExt};

        let projects = crate::service::list_projects(db)
            .await
            .map_err(SourceControlError::internal)?;

        let provider_filter = match filter.provider.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(raw) if raw.eq_ignore_ascii_case("all") => None,
            Some(raw) => Some(
                SourceControlProviderKind::parse(raw)
                    .map_err(SourceControlError::invalid_config)?,
            ),
            None => None,
        };

        let project_id_filter: Option<std::collections::HashSet<&str>> = filter
            .project_ids
            .as_ref()
            .filter(|ids| !ids.is_empty())
            .map(|ids| ids.iter().map(String::as_str).collect());

        let mut targets: Vec<(String, String, ProjectSourceControl, SourceControlProviderKind)> =
            Vec::new();
        let mut unlinked_projects: Vec<CrossProjectUnlinkedProject> = Vec::new();

        for project in projects {
            let matches_project_filter = project_id_filter
                .as_ref()
                .map(|allowed| allowed.contains(project.id.as_str()))
                .unwrap_or(true);

            let binding = match get_project_source_control(db, &project.id)
                .await
                .map_err(SourceControlError::internal)?
            {
                Some(existing) => {
                    if !existing.enabled {
                        unlinked_projects.push(CrossProjectUnlinkedProject {
                            project_id: project.id,
                            project_name: project.name,
                            working_dir: project.working_dir,
                        });
                        continue;
                    }
                    existing
                }
                None => {
                    if project.working_dir.trim().is_empty() {
                        unlinked_projects.push(CrossProjectUnlinkedProject {
                            project_id: project.id,
                            project_name: project.name,
                            working_dir: project.working_dir,
                        });
                        continue;
                    }
                    let Some(detected) = detect_repository_from_dir(&project.working_dir, None) else {
                        unlinked_projects.push(CrossProjectUnlinkedProject {
                            project_id: project.id,
                            project_name: project.name,
                            working_dir: project.working_dir,
                        });
                        continue;
                    };
                    match upsert_project_source_control(
                        db,
                        &project.id,
                        detected.provider,
                        &detected.host,
                        &detected.repo_path,
                        &detected.issue_scope,
                        detected.default_branch.as_deref().unwrap_or("main"),
                        true,
                        true,
                    )
                    .await
                    {
                        Ok(saved) => saved,
                        Err(_) => {
                            unlinked_projects.push(CrossProjectUnlinkedProject {
                                project_id: project.id,
                                project_name: project.name,
                                working_dir: project.working_dir,
                            });
                            continue;
                        }
                    }
                }
            };

            let Ok(provider) = SourceControlProviderKind::parse(&binding.provider) else {
                continue;
            };
            if !matches_project_filter {
                continue;
            }
            if let Some(wanted) = provider_filter {
                if provider != wanted {
                    continue;
                }
            }

            targets.push((project.id, project.name, binding, provider));
        }

        let configured_project_count = targets.len();
        let pr_filter = PullRequestListFilter {
            state: filter.state.clone(),
            involvement: filter.involvement.clone(),
            search: filter.search.clone(),
            head_branch: None,
            limit: Some(filter.limit_per_project.unwrap_or(40).clamp(1, 100)),
            page: Some(1),
            cursor: None,
        };

        let results: Vec<(
            String,
            String,
            ProjectSourceControl,
            SourceControlProviderKind,
            Result<PullRequestPage, SourceControlError>,
        )> = stream::iter(targets)
            .map(|(project_id, project_name, binding, provider)| {
                let pr_filter = pr_filter.clone();
                async move {
                    let res = match self
                        .credentials
                        .resolve(db, secret_store, provider, &binding.host)
                        .await
                    {
                        Ok(cred) => {
                            let target = RepoTarget {
                                host: binding.host.clone(),
                                repo_path: binding.repo_path.clone(),
                            };
                            match provider {
                                SourceControlProviderKind::Github => {
                                    self.github.list_pull_requests(&target, &cred, &pr_filter).await
                                }
                                SourceControlProviderKind::Gitlab => {
                                    self.gitlab.list_pull_requests(&target, &cred, &pr_filter).await
                                }
                                SourceControlProviderKind::AzureDevops => {
                                    self.azure_devops
                                        .list_pull_requests(&target, &cred, &pr_filter)
                                        .await
                                }
                            }
                        }
                        Err(err) => Err(err),
                    };
                    (project_id, project_name, binding, provider, res)
                }
            })
            .buffer_unordered(6)
            .collect()
            .await;

        let linked_counts = count_linked_sessions_by_pr(db).await.unwrap_or_default();

        let mut items = Vec::new();
        let mut errors = Vec::new();
        let mut linked_projects = Vec::new();

        for (project_id, project_name, binding, provider, res) in results {
            match res {
                Ok(page) => {
                    let pr_count = page.items.len();
                    let has_more = page.has_more;
                    linked_projects.push(CrossProjectLinkedProject {
                        project_id: project_id.clone(),
                        project_name: project_name.clone(),
                        provider: provider.as_str().to_string(),
                        host: binding.host.clone(),
                        repo_path: binding.repo_path.clone(),
                        default_branch: binding.default_branch.clone(),
                        pr_count,
                        has_more,
                        next_cursor: page.next_cursor,
                        total_count: page.total_count,
                    });
                    for mut pr in page.items {
                        let linked_session_count = linked_counts
                            .get(&(project_id.clone(), pr.number.to_string()))
                            .copied()
                            .unwrap_or(0);
                        pr.linked_session_count = Some(linked_session_count);
                        items.push(CrossProjectPullRequestItem {
                            project_id: project_id.clone(),
                            project_name: project_name.clone(),
                            repo_path: binding.repo_path.clone(),
                            host: binding.host.clone(),
                            pr,
                            linked_session_count,
                        });
                    }
                }
                Err(err) => {
                    linked_projects.push(CrossProjectLinkedProject {
                        project_id: project_id.clone(),
                        project_name: project_name.clone(),
                        provider: provider.as_str().to_string(),
                        host: binding.host.clone(),
                        repo_path: binding.repo_path.clone(),
                        default_branch: binding.default_branch.clone(),
                        pr_count: 0,
                        has_more: false,
                        next_cursor: None,
                        total_count: None,
                    });
                    errors.push(CrossProjectPullRequestError {
                        project_id,
                        project_name,
                        provider: provider.as_str().to_string(),
                        repo_path: binding.repo_path,
                        message: err.message,
                    });
                }
            }
        }

        items.sort_by(|a, b| b.pr.updated_at.cmp(&a.pr.updated_at));
        errors.sort_by(|a, b| a.project_name.cmp(&b.project_name));
        linked_projects.sort_by(|a, b| a.project_name.cmp(&b.project_name));
        unlinked_projects.sort_by(|a, b| a.project_name.cmp(&b.project_name));

        Ok(CrossProjectPullRequestPage {
            items,
            errors,
            configured_project_count,
            linked_projects,
            unlinked_projects,
        })
    }

    pub async fn get_pull_request(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        project_id: &str,
        number: u64,
    ) -> Result<PullRequestDetail, SourceControlError> {
        let binding = self.resolve_project_binding(db, project_id).await?;
        let provider = SourceControlProviderKind::parse(&binding.provider)
            .map_err(SourceControlError::invalid_config)?;
        let cred = self
            .credentials
            .resolve(db, secret_store, provider, &binding.host)
            .await?;
        let target = RepoTarget {
            host: binding.host,
            repo_path: binding.repo_path,
        };
        match provider {
            SourceControlProviderKind::Github => {
                self.github.get_pull_request(&target, &cred, number).await
            }
            SourceControlProviderKind::Gitlab => {
                self.gitlab.get_pull_request(&target, &cred, number).await
            }
            SourceControlProviderKind::AzureDevops => {
                self.azure_devops
                    .get_pull_request(&target, &cred, number)
                    .await
            }
        }
    }

    pub async fn get_pull_request_diff(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        project_id: &str,
        number: u64,
    ) -> Result<Vec<FileChangeEntry>, SourceControlError> {
        let binding = self.resolve_project_binding(db, project_id).await?;
        let provider = SourceControlProviderKind::parse(&binding.provider)
            .map_err(SourceControlError::invalid_config)?;
        let cred = self
            .credentials
            .resolve(db, secret_store, provider, &binding.host)
            .await?;
        let target = RepoTarget {
            host: binding.host,
            repo_path: binding.repo_path,
        };
        match provider {
            SourceControlProviderKind::Github => {
                self.github
                    .get_pull_request_diff(&target, &cred, number)
                    .await
            }
            SourceControlProviderKind::Gitlab => {
                self.gitlab
                    .get_pull_request_diff(&target, &cred, number)
                    .await
            }
            SourceControlProviderKind::AzureDevops => {
                self.azure_devops
                    .get_pull_request_diff(&target, &cred, number)
                    .await
            }
        }
    }

    pub async fn create_pull_request(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        project_id: &str,
        input: &CreatePullRequestInput,
    ) -> Result<PullRequestSummary, SourceControlError> {
        let binding = self.resolve_project_binding(db, project_id).await?;
        let provider = SourceControlProviderKind::parse(&binding.provider)
            .map_err(SourceControlError::invalid_config)?;
        let cred = self
            .credentials
            .resolve(db, secret_store, provider, &binding.host)
            .await?;
        let target = RepoTarget {
            host: binding.host,
            repo_path: binding.repo_path,
        };
        match provider {
            SourceControlProviderKind::Github => {
                self.github.create_pull_request(&target, &cred, input).await
            }
            SourceControlProviderKind::Gitlab => {
                self.gitlab.create_pull_request(&target, &cred, input).await
            }
            SourceControlProviderKind::AzureDevops => {
                self.azure_devops
                    .create_pull_request(&target, &cred, input)
                    .await
            }
        }
    }

    pub async fn comment_on_pull_request(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        project_id: &str,
        number: u64,
        body: &str,
        thread_id: Option<&str>,
    ) -> Result<PullRequestComment, SourceControlError> {
        let binding = self.resolve_project_binding(db, project_id).await?;
        let provider = SourceControlProviderKind::parse(&binding.provider)
            .map_err(SourceControlError::invalid_config)?;
        let cred = self
            .credentials
            .resolve(db, secret_store, provider, &binding.host)
            .await?;
        let target = RepoTarget {
            host: binding.host,
            repo_path: binding.repo_path,
        };
        match provider {
            SourceControlProviderKind::Github => {
                self.github
                    .comment_on_pull_request(&target, &cred, number, body, thread_id)
                    .await
            }
            SourceControlProviderKind::Gitlab => {
                self.gitlab
                    .comment_on_pull_request(&target, &cred, number, body, thread_id)
                    .await
            }
            SourceControlProviderKind::AzureDevops => {
                self.azure_devops
                    .comment_on_pull_request(&target, &cred, number, body, thread_id)
                    .await
            }
        }
    }

    pub async fn submit_review(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        project_id: &str,
        number: u64,
        verdict: ReviewVerdict,
        body: Option<&str>,
    ) -> Result<(), SourceControlError> {
        let binding = self.resolve_project_binding(db, project_id).await?;
        let provider = SourceControlProviderKind::parse(&binding.provider)
            .map_err(SourceControlError::invalid_config)?;
        let cred = self
            .credentials
            .resolve(db, secret_store, provider, &binding.host)
            .await?;
        let target = RepoTarget {
            host: binding.host,
            repo_path: binding.repo_path,
        };
        match provider {
            SourceControlProviderKind::Github => {
                self.github
                    .submit_review(&target, &cred, number, verdict, body)
                    .await
            }
            SourceControlProviderKind::Gitlab => {
                self.gitlab
                    .submit_review(&target, &cred, number, verdict, body)
                    .await
            }
            SourceControlProviderKind::AzureDevops => {
                self.azure_devops
                    .submit_review(&target, &cred, number, verdict, body)
                    .await
            }
        }
    }

    pub async fn merge_pull_request(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        project_id: &str,
        number: u64,
        method: MergeMethod,
        commit_title: Option<&str>,
    ) -> Result<(), SourceControlError> {
        let binding = self.resolve_project_binding(db, project_id).await?;
        let provider = SourceControlProviderKind::parse(&binding.provider)
            .map_err(SourceControlError::invalid_config)?;
        let cred = self
            .credentials
            .resolve(db, secret_store, provider, &binding.host)
            .await?;
        let target = RepoTarget {
            host: binding.host,
            repo_path: binding.repo_path,
        };
        match provider {
            SourceControlProviderKind::Github => {
                self.github
                    .merge_pull_request(&target, &cred, number, method, commit_title)
                    .await
            }
            SourceControlProviderKind::Gitlab => {
                self.gitlab
                    .merge_pull_request(&target, &cred, number, method, commit_title)
                    .await
            }
            SourceControlProviderKind::AzureDevops => {
                self.azure_devops
                    .merge_pull_request(&target, &cred, number, method, commit_title)
                    .await
            }
        }
    }

    pub async fn update_pull_request_state(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        project_id: &str,
        number: u64,
        state: &str,
    ) -> Result<PullRequestSummary, SourceControlError> {
        let binding = self.resolve_project_binding(db, project_id).await?;
        let provider = SourceControlProviderKind::parse(&binding.provider)
            .map_err(SourceControlError::invalid_config)?;
        let cred = self
            .credentials
            .resolve(db, secret_store, provider, &binding.host)
            .await?;
        let target = RepoTarget {
            host: binding.host,
            repo_path: binding.repo_path,
        };
        match provider {
            SourceControlProviderKind::Github => {
                self.github
                    .update_pull_request_state(&target, &cred, number, state)
                    .await
            }
            SourceControlProviderKind::Gitlab => {
                self.gitlab
                    .update_pull_request_state(&target, &cred, number, state)
                    .await
            }
            SourceControlProviderKind::AzureDevops => {
                self.azure_devops
                    .update_pull_request_state(&target, &cred, number, state)
                    .await
            }
        }
    }

    pub async fn set_pull_request_draft(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        project_id: &str,
        number: u64,
        is_draft: bool,
    ) -> Result<PullRequestSummary, SourceControlError> {
        let binding = self.resolve_project_binding(db, project_id).await?;
        let provider = SourceControlProviderKind::parse(&binding.provider)
            .map_err(SourceControlError::invalid_config)?;
        let cred = self
            .credentials
            .resolve(db, secret_store, provider, &binding.host)
            .await?;
        let target = RepoTarget {
            host: binding.host,
            repo_path: binding.repo_path,
        };
        match provider {
            SourceControlProviderKind::Github => {
                self.github
                    .set_pull_request_draft(&target, &cred, number, is_draft)
                    .await
            }
            SourceControlProviderKind::Gitlab => {
                self.gitlab
                    .set_pull_request_draft(&target, &cred, number, is_draft)
                    .await
            }
            SourceControlProviderKind::AzureDevops => {
                self.azure_devops
                    .set_pull_request_draft(&target, &cred, number, is_draft)
                    .await
            }
        }
    }

    pub async fn resolve_pull_request_thread(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        project_id: &str,
        number: u64,
        thread_id: &str,
        resolved: bool,
    ) -> Result<(), SourceControlError> {
        let binding = self.resolve_project_binding(db, project_id).await?;
        let provider = SourceControlProviderKind::parse(&binding.provider)
            .map_err(SourceControlError::invalid_config)?;
        let cred = self
            .credentials
            .resolve(db, secret_store, provider, &binding.host)
            .await?;
        let target = RepoTarget {
            host: binding.host,
            repo_path: binding.repo_path,
        };
        match provider {
            SourceControlProviderKind::Github => {
                self.github
                    .resolve_pull_request_thread(&target, &cred, number, thread_id, resolved)
                    .await
            }
            SourceControlProviderKind::Gitlab => {
                self.gitlab
                    .resolve_pull_request_thread(&target, &cred, number, thread_id, resolved)
                    .await
            }
            SourceControlProviderKind::AzureDevops => {
                self.azure_devops
                    .resolve_pull_request_thread(&target, &cred, number, thread_id, resolved)
                    .await
            }
        }
    }

    pub async fn list_issues(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        project_id: &str,
        filter: &IssueListFilter,
    ) -> Result<IssuePage, SourceControlError> {
        let binding = self.resolve_project_binding(db, project_id).await?;
        let provider = SourceControlProviderKind::parse(&binding.provider)
            .map_err(SourceControlError::invalid_config)?;
        let cred = self
            .credentials
            .resolve(db, secret_store, provider, &binding.host)
            .await?;
        let scope = IssueScope {
            host: binding.host,
            scope: binding.issue_scope,
        };
        match provider {
            SourceControlProviderKind::Github => {
                self.github.list_issues(&scope, &cred, filter).await
            }
            SourceControlProviderKind::Gitlab => {
                self.gitlab.list_issues(&scope, &cred, filter).await
            }
            SourceControlProviderKind::AzureDevops => {
                self.azure_devops.list_issues(&scope, &cred, filter).await
            }
        }
    }

    pub async fn get_issue(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        project_id: &str,
        key: &str,
    ) -> Result<IssueDetail, SourceControlError> {
        let binding = self.resolve_project_binding(db, project_id).await?;
        let provider = SourceControlProviderKind::parse(&binding.provider)
            .map_err(SourceControlError::invalid_config)?;
        let cred = self
            .credentials
            .resolve(db, secret_store, provider, &binding.host)
            .await?;
        let scope = IssueScope {
            host: binding.host,
            scope: binding.issue_scope,
        };
        match provider {
            SourceControlProviderKind::Github => self.github.get_issue(&scope, &cred, key).await,
            SourceControlProviderKind::Gitlab => self.gitlab.get_issue(&scope, &cred, key).await,
            SourceControlProviderKind::AzureDevops => {
                self.azure_devops.get_issue(&scope, &cred, key).await
            }
        }
    }

    pub async fn create_issue(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        project_id: &str,
        input: &CreateIssueInput,
    ) -> Result<IssueSummary, SourceControlError> {
        let binding = self.resolve_project_binding(db, project_id).await?;
        let provider = SourceControlProviderKind::parse(&binding.provider)
            .map_err(SourceControlError::invalid_config)?;
        let cred = self
            .credentials
            .resolve(db, secret_store, provider, &binding.host)
            .await?;
        let scope = IssueScope {
            host: binding.host,
            scope: binding.issue_scope,
        };
        match provider {
            SourceControlProviderKind::Github => {
                self.github.create_issue(&scope, &cred, input).await
            }
            SourceControlProviderKind::Gitlab => {
                self.gitlab.create_issue(&scope, &cred, input).await
            }
            SourceControlProviderKind::AzureDevops => {
                self.azure_devops.create_issue(&scope, &cred, input).await
            }
        }
    }

    pub async fn comment_on_issue(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        project_id: &str,
        key: &str,
        body: &str,
    ) -> Result<IssueComment, SourceControlError> {
        let binding = self.resolve_project_binding(db, project_id).await?;
        let provider = SourceControlProviderKind::parse(&binding.provider)
            .map_err(SourceControlError::invalid_config)?;
        let cred = self
            .credentials
            .resolve(db, secret_store, provider, &binding.host)
            .await?;
        let scope = IssueScope {
            host: binding.host,
            scope: binding.issue_scope,
        };
        match provider {
            SourceControlProviderKind::Github => {
                self.github.comment_on_issue(&scope, &cred, key, body).await
            }
            SourceControlProviderKind::Gitlab => {
                self.gitlab.comment_on_issue(&scope, &cred, key, body).await
            }
            SourceControlProviderKind::AzureDevops => {
                self.azure_devops
                    .comment_on_issue(&scope, &cred, key, body)
                    .await
            }
        }
    }

    pub async fn update_issue_state(
        &self,
        db: &Db,
        secret_store: &Arc<SecretStore>,
        project_id: &str,
        key: &str,
        state: &str,
    ) -> Result<(), SourceControlError> {
        let binding = self.resolve_project_binding(db, project_id).await?;
        let provider = SourceControlProviderKind::parse(&binding.provider)
            .map_err(SourceControlError::invalid_config)?;
        let cred = self
            .credentials
            .resolve(db, secret_store, provider, &binding.host)
            .await?;
        let scope = IssueScope {
            host: binding.host,
            scope: binding.issue_scope,
        };
        match provider {
            SourceControlProviderKind::Github => {
                self.github
                    .update_issue_state(&scope, &cred, key, state)
                    .await
            }
            SourceControlProviderKind::Gitlab => {
                self.gitlab
                    .update_issue_state(&scope, &cred, key, state)
                    .await
            }
            SourceControlProviderKind::AzureDevops => {
                self.azure_devops
                    .update_issue_state(&scope, &cred, key, state)
                    .await
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Database CRUD Helpers
// ---------------------------------------------------------------------------

pub async fn list_source_control_configs(db: &Db) -> Result<Vec<SourceControlConfig>, String> {
    query_as::<_, SourceControlConfig>(
        "SELECT id, provider, host, auth_mode, token_ref, enabled, created_at, updated_at \
         FROM source_control_configs ORDER BY provider ASC, host ASC",
    )
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())
}

pub async fn get_source_control_config_by_host(
    db: &Db,
    provider: SourceControlProviderKind,
    host: &str,
) -> Result<Option<SourceControlConfig>, String> {
    let norm = normalize_host(host);
    query_as::<_, SourceControlConfig>(
        "SELECT id, provider, host, auth_mode, token_ref, enabled, created_at, updated_at \
         FROM source_control_configs WHERE provider = ? AND host = ?",
    )
    .bind(provider.as_str())
    .bind(&norm)
    .fetch_optional(db)
    .await
    .map_err(|e| e.to_string())
}

pub async fn upsert_source_control_config(
    db: &Db,
    provider: SourceControlProviderKind,
    host: &str,
    auth_mode: &str,
    token_ref: &str,
    enabled: bool,
) -> Result<SourceControlConfig, String> {
    let norm_host = normalize_host(host);
    if norm_host.is_empty() {
        return Err("Host cannot be empty".to_string());
    }
    let clean_mode = match auth_mode.trim().to_ascii_lowercase().as_str() {
        "auto" | "secret" | "env" | "cli" => auth_mode.trim().to_ascii_lowercase(),
        other => return Err(format!("Unsupported auth mode '{}'", other)),
    };
    let now = Utc::now().to_rfc3339();
    let existing = get_source_control_config_by_host(db, provider, &norm_host).await?;
    if let Some(row) = existing {
        query(
            "UPDATE source_control_configs SET auth_mode = ?, token_ref = ?, enabled = ?, updated_at = ? WHERE id = ?",
        )
        .bind(&clean_mode)
        .bind(token_ref.trim())
        .bind(enabled)
        .bind(&now)
        .bind(&row.id)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    } else {
        let id = Uuid::new_v4().to_string();
        query(
            "INSERT INTO source_control_configs (id, provider, host, auth_mode, token_ref, enabled, created_at, updated_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(provider.as_str())
        .bind(&norm_host)
        .bind(&clean_mode)
        .bind(token_ref.trim())
        .bind(enabled)
        .bind(&now)
        .bind(&now)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    }

    get_source_control_config_by_host(db, provider, &norm_host)
        .await?
        .ok_or_else(|| "Failed to load saved source control config".to_string())
}

pub async fn delete_source_control_config(db: &Db, id: &str) -> Result<(), String> {
    query("DELETE FROM source_control_configs WHERE id = ?")
        .bind(id)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn get_project_source_control(
    db: &Db,
    project_id: &str,
) -> Result<Option<ProjectSourceControl>, String> {
    query_as::<_, ProjectSourceControl>(
        "SELECT project_id, provider, host, repo_path, issue_scope, default_branch, auto_detected, enabled, updated_at \
         FROM project_source_control WHERE project_id = ?",
    )
    .bind(project_id)
    .fetch_optional(db)
    .await
    .map_err(|e| e.to_string())
}

async fn infer_azure_organization_for_host(db: &Db, normalized_host: &str) -> Option<String> {
    let rows: Vec<(String, String, String)> = query_as(
        "SELECT host, repo_path, issue_scope \
         FROM project_source_control \
         WHERE provider = 'azure_devops' \
         ORDER BY CASE WHEN host = ? THEN 0 ELSE 1 END, updated_at DESC",
    )
    .bind(normalized_host)
    .fetch_all(db)
    .await
    .ok()?;

    for (row_host, repo_path, issue_scope) in rows {
        let row_norm = normalize_host(&row_host);
        let host_matches = row_norm == normalized_host
            || (normalized_host == "dev.azure.com" && row_norm.ends_with(".visualstudio.com"));
        if !host_matches {
            continue;
        }
        if let Some(coords) = parse_azure_repo_path(&row_norm, &repo_path) {
            if !coords.organization.trim().is_empty() {
                return Some(coords.organization);
            }
        }
        if let Some((_base, org, _proj)) = parse_azure_issue_scope(&row_norm, &issue_scope) {
            if !org.trim().is_empty() {
                return Some(org);
            }
        }
    }
    None
}

#[allow(clippy::too_many_arguments)]
pub async fn upsert_project_source_control(
    db: &Db,
    project_id: &str,
    provider: SourceControlProviderKind,
    host: &str,
    repo_path: &str,
    issue_scope: &str,
    default_branch: &str,
    auto_detected: bool,
    enabled: bool,
) -> Result<ProjectSourceControl, String> {
    let norm_host = normalize_host(host);
    let now = Utc::now().to_rfc3339();
    query(
        "INSERT INTO project_source_control \
         (project_id, provider, host, repo_path, issue_scope, default_branch, auto_detected, enabled, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT(project_id) DO UPDATE SET \
         provider = excluded.provider, host = excluded.host, repo_path = excluded.repo_path, \
         issue_scope = excluded.issue_scope, default_branch = excluded.default_branch, \
         auto_detected = excluded.auto_detected, enabled = excluded.enabled, updated_at = excluded.updated_at",
    )
    .bind(project_id)
    .bind(provider.as_str())
    .bind(&norm_host)
    .bind(repo_path.trim())
    .bind(issue_scope.trim())
    .bind(default_branch.trim())
    .bind(auto_detected)
    .bind(enabled)
    .bind(&now)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    get_project_source_control(db, project_id)
        .await?
        .ok_or_else(|| "Failed to load project source control binding".to_string())
}

pub async fn delete_project_source_control(db: &Db, project_id: &str) -> Result<(), String> {
    query("DELETE FROM project_source_control WHERE project_id = ?")
        .bind(project_id)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn list_session_source_control_links(
    db: &Db,
    session_id: &str,
) -> Result<Vec<SessionSourceControlLink>, String> {
    query_as::<_, SessionSourceControlLink>(
        "SELECT id, session_id, link_type, provider, host, scope, item_key, title, url, state, link_source, created_at, updated_at \
         FROM session_source_control_links WHERE session_id = ? ORDER BY created_at DESC",
    )
    .bind(session_id)
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())
}

#[allow(clippy::too_many_arguments)]
pub async fn upsert_session_source_control_link(
    db: &Db,
    session_id: &str,
    link_type: &str,
    provider: SourceControlProviderKind,
    host: &str,
    scope: &str,
    item_key: &str,
    title: &str,
    url: &str,
    state: &str,
    link_source: &str,
) -> Result<SessionSourceControlLink, String> {
    let norm_host = normalize_host(host);
    let now = Utc::now().to_rfc3339();
    let id = Uuid::new_v4().to_string();
    query(
        "INSERT INTO session_source_control_links \
         (id, session_id, link_type, provider, host, scope, item_key, title, url, state, link_source, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT(session_id, link_type, provider, host, scope, item_key) DO UPDATE SET \
         title = CASE WHEN excluded.title != '' THEN excluded.title ELSE session_source_control_links.title END, \
         url = CASE WHEN excluded.url != '' THEN excluded.url ELSE session_source_control_links.url END, \
         state = CASE WHEN excluded.state != '' THEN excluded.state ELSE session_source_control_links.state END, \
         updated_at = excluded.updated_at",
    )
    .bind(&id)
    .bind(session_id)
    .bind(link_type)
    .bind(provider.as_str())
    .bind(&norm_host)
    .bind(scope.trim())
    .bind(item_key.trim())
    .bind(title.trim())
    .bind(url.trim())
    .bind(state.trim())
    .bind(link_source.trim())
    .bind(&now)
    .bind(&now)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    query_as::<_, SessionSourceControlLink>(
        "SELECT id, session_id, link_type, provider, host, scope, item_key, title, url, state, link_source, created_at, updated_at \
         FROM session_source_control_links \
         WHERE session_id = ? AND link_type = ? AND provider = ? AND host = ? AND scope = ? AND item_key = ?",
    )
    .bind(session_id)
    .bind(link_type)
    .bind(provider.as_str())
    .bind(&norm_host)
    .bind(scope.trim())
    .bind(item_key.trim())
    .fetch_one(db)
    .await
    .map_err(|e| e.to_string())
}

pub async fn delete_session_source_control_link(db: &Db, link_id: &str) -> Result<(), String> {
    query("DELETE FROM session_source_control_links WHERE id = ?")
        .bind(link_id)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn list_sessions_for_pull_request(
    db: &Db,
    project_id: &str,
    pr_number: u64,
) -> Result<Vec<crate::models::Session>, String> {
    query_as::<_, crate::models::Session>(
        "SELECT DISTINCT s.* \
         FROM sessions s \
         INNER JOIN session_source_control_links l ON l.session_id = s.id \
         WHERE s.project_id = ? AND l.link_type = 'pull_request' AND l.item_key = ? \
         ORDER BY s.updated_at DESC",
    )
    .bind(project_id)
    .bind(pr_number.to_string())
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())
}

pub async fn count_linked_sessions_by_pr(
    db: &Db,
) -> Result<std::collections::HashMap<(String, String), usize>, String> {
    let rows: Vec<(String, String, i64)> = query_as(
        "SELECT s.project_id, l.item_key, COUNT(DISTINCT s.id) \
         FROM sessions s \
         INNER JOIN session_source_control_links l ON l.session_id = s.id \
         WHERE s.project_id IS NOT NULL AND l.link_type = 'pull_request' \
         GROUP BY s.project_id, l.item_key",
    )
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())?;

    let mut map = std::collections::HashMap::with_capacity(rows.len());
    for (project_id, item_key, count) in rows {
        map.insert((project_id, item_key), count.max(0) as usize);
    }
    Ok(map)
}

pub async fn count_linked_sessions_for_project(
    db: &Db,
    project_id: &str,
) -> Result<std::collections::HashMap<String, usize>, String> {
    let rows: Vec<(String, i64)> = query_as(
        "SELECT l.item_key, COUNT(DISTINCT s.id) \
         FROM sessions s \
         INNER JOIN session_source_control_links l ON l.session_id = s.id \
         WHERE s.project_id = ? AND l.link_type = 'pull_request' \
         GROUP BY l.item_key",
    )
    .bind(project_id)
    .fetch_all(db)
    .await
    .map_err(|e| e.to_string())?;

    let mut map = std::collections::HashMap::with_capacity(rows.len());
    for (item_key, count) in rows {
        map.insert(item_key, count.max(0) as usize);
    }
    Ok(map)
}
