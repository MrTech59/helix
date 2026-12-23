use std::sync::Arc;

use async_trait::async_trait;
use reqwest::StatusCode;
use serde_json::{json, Value};

use crate::service::FileChangeEntry;

use super::credentials::{apply_auth, ResolvedCredential};
use super::http_resilience::HttpResilience;
use super::remote::{normalize_host, parse_github_repo_path, url_encode_segment};
use super::{
    truncate_log_tail, CreateIssueInput, CreatePullRequestInput, IssueCapabilities, IssueComment,
    IssueDetail, IssueListFilter, IssuePage, IssueScope, IssueStateOption, IssueSummary,
    IssueTracker, MergeMethod, PullRequestActor, PullRequestCapabilities, PullRequestCheck,
    PullRequestCheckFailure, PullRequestCheckFeedback, PullRequestComment, PullRequestDetail,
    PullRequestLabel, PullRequestListFilter, PullRequestPage, PullRequestProvider,
    PullRequestReviewer, PullRequestSummary, RepoTarget, ReviewVerdict, SourceControlError,
    SourceControlProviderKind,
};

#[derive(Clone)]
pub struct GitHubClient {
    http: reqwest::Client,
    api_base_override: Option<String>,
    graphql_url_override: Option<String>,
    resilience: Arc<HttpResilience>,
}

impl GitHubClient {
    pub fn new(http: reqwest::Client, api_base_override: Option<String>) -> Self {
        Self {
            http,
            api_base_override,
            graphql_url_override: None,
            resilience: HttpResilience::shared_default(),
        }
    }

    pub fn with_resilience(mut self, resilience: Arc<HttpResilience>) -> Self {
        self.resilience = resilience;
        self
    }

    pub fn resilience(&self) -> &Arc<HttpResilience> {
        &self.resilience
    }

    pub fn with_graphql_override(mut self, graphql_url: impl Into<String>) -> Self {
        self.graphql_url_override = Some(graphql_url.into());
        self
    }

    fn api_base(&self, host: &str) -> String {
        if let Some(override_base) = &self.api_base_override {
            return override_base.trim_end_matches('/').to_string();
        }
        let h = normalize_host(host);
        if h == "github.com" {
            "https://api.github.com".to_string()
        } else {
            format!("https://{}/api/v3", h)
        }
    }

    fn graphql_url(&self, host: &str) -> Option<String> {
        if let Some(override_url) = &self.graphql_url_override {
            return Some(override_url.clone());
        }
        if self.api_base_override.is_some() {
            return None;
        }
        let h = normalize_host(host);
        if h == "github.com" {
            Some("https://api.github.com/graphql".to_string())
        } else {
            Some(format!("https://{}/api/graphql", h))
        }
    }

    async fn send_graphql(
        &self,
        host: &str,
        cred: &ResolvedCredential,
        query: &str,
        variables: Value,
        context: &str,
    ) -> Result<Value, SourceControlError> {
        let Some(url) = self.graphql_url(host) else {
            return Err(SourceControlError::internal(
                "GraphQL unavailable with custom REST base override",
            ));
        };
        let payload = json!({
            "query": query,
            "variables": variables,
        });
        let val = self
            .send_json(
                self.request(reqwest::Method::POST, &url, cred).json(&payload),
                context,
            )
            .await?;
        if let Some(errs) = val.get("errors").and_then(Value::as_array) {
            if !errs.is_empty() && val.get("data").is_none() {
                let msg = errs
                    .iter()
                    .filter_map(|e| e.get("message").and_then(Value::as_str))
                    .collect::<Vec<_>>()
                    .join("; ");
                return Err(SourceControlError::internal(format!(
                    "GitHub GraphQL {} error: {}",
                    context, msg
                )));
            }
        }
        Ok(val)
    }

    fn request(
        &self,
        method: reqwest::Method,
        url: &str,
        cred: &ResolvedCredential,
    ) -> reqwest::RequestBuilder {
        apply_auth(self.http.request(method, url), cred)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
    }

    async fn send_json(
        &self,
        req: reqwest::RequestBuilder,
        context: &str,
    ) -> Result<Value, SourceControlError> {
        let resp = self
            .resilience
            .execute_request(
                &self.http,
                SourceControlProviderKind::Github,
                None,
                req,
                context,
            )
            .await?;
        let status = resp.status;
        let retry_after = resp.retry_after_secs;
        let rate_remaining = resp.rate_limit_remaining;
        let body_text = resp.body_text;

        if status.is_success() {
            if body_text.trim().is_empty() {
                return Ok(Value::Null);
            }
            return serde_json::from_str(&body_text).map_err(|e| {
                SourceControlError::internal(format!(
                    "Invalid JSON from GitHub {}: {}",
                    context, e
                ))
            });
        }

        let api_msg = serde_json::from_str::<Value>(&body_text)
            .ok()
            .and_then(|v| v.get("message").and_then(Value::as_str).map(str::to_string))
            .unwrap_or_else(|| format!("HTTP {}", status.as_u16()));

        match status {
            StatusCode::UNAUTHORIZED => Err(SourceControlError::unauthenticated(format!(
                "GitHub authentication failed ({}): {}",
                context, api_msg
            ))),
            StatusCode::FORBIDDEN => {
                if rate_remaining == Some(0)
                    || retry_after.is_some()
                    || api_msg.to_ascii_lowercase().contains("rate limit")
                {
                    Err(SourceControlError::rate_limited(
                        format!("GitHub rate limit exceeded: {}", api_msg),
                        retry_after,
                    ))
                } else {
                    Err(SourceControlError::forbidden(format!(
                        "GitHub access denied ({}): {}",
                        context, api_msg
                    )))
                }
            }
            StatusCode::TOO_MANY_REQUESTS => Err(SourceControlError::rate_limited(
                format!("GitHub rate limit exceeded: {}", api_msg),
                retry_after,
            )),
            StatusCode::NOT_FOUND => Err(SourceControlError::not_found(format!(
                "GitHub resource not found ({}): {}",
                context, api_msg
            ))),
            _ => Err(SourceControlError::internal(format!(
                "GitHub {} error ({}): {}",
                context,
                status.as_u16(),
                api_msg
            ))),
        }
    }

    pub async fn probe_viewer(
        &self,
        host: &str,
        cred: &ResolvedCredential,
    ) -> Result<String, SourceControlError> {
        let url = format!("{}/user", self.api_base(host));
        let val = self
            .send_json(self.request(reqwest::Method::GET, &url, cred), "GET /user")
            .await?;
        val.get("login")
            .and_then(Value::as_str)
            .map(str::to_string)
            .ok_or_else(|| SourceControlError::internal("GitHub /user response missing login"))
    }
}

fn pr_capabilities() -> PullRequestCapabilities {
    PullRequestCapabilities {
        create: true,
        comment: true,
        review: true,
        merge: true,
        diff: true,
        checks: true,
        draft: true,
        resolve_threads: true,
    }
}

fn normalize_github_merge_state_status(raw: Option<&str>) -> Option<String> {
    match raw?.trim().to_ascii_uppercase().as_str() {
        "CLEAN" | "HAS_HOOKS" => Some("clean".to_string()),
        "DIRTY" => Some("dirty".to_string()),
        "BLOCKED" => Some("blocked".to_string()),
        "BEHIND" => Some("behind".to_string()),
        "UNSTABLE" => Some("unstable".to_string()),
        "DRAFT" => Some("draft".to_string()),
        "UNKNOWN" => Some("unknown".to_string()),
        _ => None,
    }
}

fn parse_graphql_requested_reviewers(nodes: Option<&Value>) -> Vec<PullRequestActor> {
    nodes
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|rr| {
                    let rev = rr.get("requestedReviewer")?;
                    if let Some(login) = rev.get("login").and_then(Value::as_str) {
                        Some(PullRequestActor {
                            login: login.to_string(),
                            display_name: rev
                                .get("name")
                                .and_then(Value::as_str)
                                .map(str::to_string),
                            avatar_url: rev
                                .get("avatarUrl")
                                .and_then(Value::as_str)
                                .map(str::to_string),
                        })
                    } else {
                        let team_login = rev
                            .get("combinedSlug")
                            .and_then(Value::as_str)
                            .or_else(|| rev.get("slug").and_then(Value::as_str))
                            .or_else(|| rev.get("name").and_then(Value::as_str))?;
                        Some(PullRequestActor {
                            login: team_login.to_string(),
                            display_name: rev
                                .get("name")
                                .and_then(Value::as_str)
                                .map(str::to_string),
                            avatar_url: None,
                        })
                    }
                })
                .collect()
        })
        .unwrap_or_default()
}

fn parse_graphql_checks_counts(
    rollup: &Value,
) -> (Option<usize>, Option<usize>, Option<usize>) {
    let Some(nodes) = rollup.pointer("/contexts/nodes").and_then(Value::as_array) else {
        return (None, None, None);
    };
    let mut passing = 0usize;
    let mut failing = 0usize;
    let mut pending = 0usize;
    for ctx in nodes {
        if let Some(run_status) = ctx.get("status").and_then(Value::as_str) {
            if !run_status.eq_ignore_ascii_case("COMPLETED") {
                pending += 1;
            } else {
                match ctx
                    .get("conclusion")
                    .and_then(Value::as_str)
                    .map(|s| s.to_ascii_uppercase())
                    .as_deref()
                {
                    Some("SUCCESS") => passing += 1,
                    Some("NEUTRAL") | Some("SKIPPED") => {}
                    _ => failing += 1,
                }
            }
        } else if let Some(st) = ctx.get("state").and_then(Value::as_str) {
            match st.to_ascii_uppercase().as_str() {
                "SUCCESS" => passing += 1,
                "FAILURE" | "ERROR" => failing += 1,
                "PENDING" | "EXPECTED" => pending += 1,
                _ => {}
            }
        }
    }
    (Some(passing), Some(failing), Some(pending))
}

fn count_pr_checks(checks: &[PullRequestCheck]) -> (usize, usize, usize) {
    let mut passing = 0usize;
    let mut failing = 0usize;
    let mut pending = 0usize;
    for c in checks {
        match c.status.as_str() {
            "passing" => passing += 1,
            "failing" => failing += 1,
            "pending" => pending += 1,
            _ => {}
        }
    }
    (passing, failing, pending)
}

fn issue_capabilities() -> IssueCapabilities {
    IssueCapabilities {
        create: true,
        comment: true,
        set_state: true,
        labels: true,
        work_item_types: false,
        linked_pull_requests: false,
    }
}

fn parse_actor(val: Option<&Value>) -> Option<PullRequestActor> {
    let obj = val?.as_object()?;
    let login = obj.get("login")?.as_str()?.to_string();
    Some(PullRequestActor {
        login,
        display_name: obj.get("name").and_then(Value::as_str).map(str::to_string),
        avatar_url: obj
            .get("avatar_url")
            .and_then(Value::as_str)
            .map(str::to_string),
    })
}

fn parse_labels(val: Option<&Value>) -> Vec<PullRequestLabel> {
    val.and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let name = item.get("name")?.as_str()?.to_string();
                    let color = item
                        .get("color")
                        .and_then(Value::as_str)
                        .map(|c| format!("#{}", c.trim_start_matches('#')));
                    Some(PullRequestLabel { name, color })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn parse_pr_summary(item: &Value) -> Option<PullRequestSummary> {
    let number = item.get("number")?.as_u64()?;
    let title = item.get("title")?.as_str()?.to_string();
    let url = item
        .get("html_url")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let merged_at = item.get("merged_at").and_then(Value::as_str);
    let raw_state = item.get("state").and_then(Value::as_str).unwrap_or("open");
    let state = if merged_at.is_some() {
        "merged".to_string()
    } else {
        raw_state.to_string()
    };
    let is_draft = item.get("draft").and_then(Value::as_bool).unwrap_or(false);
    let head_branch = item
        .pointer("/head/ref")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let base_branch = item
        .pointer("/base/ref")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let head_repo_full_name = item
        .pointer("/head/repo/full_name")
        .and_then(Value::as_str)
        .map(str::to_string);
    let mut requested_reviewers: Vec<PullRequestActor> = item
        .get("requested_reviewers")
        .and_then(Value::as_array)
        .map(|arr| arr.iter().filter_map(|v| parse_actor(Some(v))).collect())
        .unwrap_or_default();
    if let Some(teams) = item.get("requested_teams").and_then(Value::as_array) {
        for team in teams {
            let login = team
                .get("slug")
                .and_then(Value::as_str)
                .or_else(|| team.get("name").and_then(Value::as_str));
            if let Some(login) = login {
                requested_reviewers.push(PullRequestActor {
                    login: login.to_string(),
                    display_name: team
                        .get("name")
                        .and_then(Value::as_str)
                        .map(str::to_string),
                    avatar_url: None,
                });
            }
        }
    }
    let issue_comments = item.get("comments").and_then(Value::as_u64);
    let review_comments = item.get("review_comments").and_then(Value::as_u64);
    let comment_count = match (issue_comments, review_comments) {
        (Some(a), Some(b)) => Some((a + b) as usize),
        (Some(a), None) => Some(a as usize),
        (None, Some(b)) => Some(b as usize),
        (None, None) => None,
    };
    let changed_files = item
        .get("changed_files")
        .and_then(Value::as_u64)
        .map(|v| v as usize);
    let additions = item
        .get("additions")
        .and_then(Value::as_u64)
        .map(|v| v as usize);
    let deletions = item
        .get("deletions")
        .and_then(Value::as_u64)
        .map(|v| v as usize);
    let mergeable = item.get("mergeable").and_then(Value::as_bool);
    let merge_state_status =
        normalize_github_merge_state_status(item.get("mergeable_state").and_then(Value::as_str));
    let created_at = item
        .get("created_at")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let updated_at = item
        .get("updated_at")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();

    Some(PullRequestSummary {
        provider: SourceControlProviderKind::Github,
        number,
        title,
        url,
        state,
        is_draft,
        head_branch,
        base_branch,
        author: parse_actor(item.get("user")),
        labels: parse_labels(item.get("labels")),
        checks_state: None,
        review_decision: None,
        requested_reviewers,
        is_authored_by_viewer: None,
        is_review_requested: None,
        comment_count,
        changed_files,
        additions,
        deletions,
        mergeable,
        merge_state_status,
        unresolved_thread_count: None,
        checks_passing_count: None,
        checks_failing_count: None,
        checks_pending_count: None,
        linked_session_count: None,
        head_repo_full_name,
        created_at,
        updated_at,
    })
}

/// Parse a GitHub GraphQL `PullRequest` node into a rich `PullRequestSummary`.
pub fn parse_graphql_pr_node(
    node: &Value,
    viewer_login: Option<&str>,
) -> Option<PullRequestSummary> {
    let number = node.get("number")?.as_u64()?;
    let title = node.get("title")?.as_str()?.to_string();
    let url = node
        .get("url")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let raw_state = node.get("state").and_then(Value::as_str).unwrap_or("OPEN");
    let merged_at = node.get("mergedAt").and_then(Value::as_str);
    let state = if merged_at.is_some() || raw_state.eq_ignore_ascii_case("MERGED") {
        "merged".to_string()
    } else if raw_state.eq_ignore_ascii_case("CLOSED") {
        "closed".to_string()
    } else {
        "open".to_string()
    };
    let is_draft = node.get("isDraft").and_then(Value::as_bool).unwrap_or(false);
    let head_branch = node
        .get("headRefName")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let base_branch = node
        .get("baseRefName")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let head_repo_full_name = node
        .pointer("/headRepository/nameWithOwner")
        .and_then(Value::as_str)
        .map(str::to_string);

    let author = node.get("author").and_then(|a| {
        let login = a.get("login")?.as_str()?.to_string();
        Some(PullRequestActor {
            login,
            display_name: a.get("name").and_then(Value::as_str).map(str::to_string),
            avatar_url: a
                .get("avatarUrl")
                .and_then(Value::as_str)
                .map(str::to_string),
        })
    });

    let labels = node
        .pointer("/labels/nodes")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|l| {
                    let name = l.get("name")?.as_str()?.to_string();
                    let color = l
                        .get("color")
                        .and_then(Value::as_str)
                        .map(|c| format!("#{}", c.trim_start_matches('#')));
                    Some(PullRequestLabel { name, color })
                })
                .collect()
        })
        .unwrap_or_default();

    let requested_reviewers =
        parse_graphql_requested_reviewers(node.pointer("/reviewRequests/nodes"));

    let review_decision = node
        .get("reviewDecision")
        .and_then(Value::as_str)
        .and_then(|d| match d {
            "APPROVED" => Some("approved".to_string()),
            "CHANGES_REQUESTED" => Some("changes_requested".to_string()),
            "REVIEW_REQUIRED" => Some("pending".to_string()),
            _ => None,
        });

    let rollup = node.pointer("/commits/nodes/0/commit/statusCheckRollup");
    let checks_state = rollup
        .and_then(|r| r.get("state"))
        .and_then(Value::as_str)
        .map(|s| match s {
            "SUCCESS" => "passing".to_string(),
            "FAILURE" | "ERROR" => "failing".to_string(),
            "PENDING" | "EXPECTED" => "pending".to_string(),
            _ => "none".to_string(),
        });
    let (checks_passing_count, checks_failing_count, checks_pending_count) = rollup
        .map(parse_graphql_checks_counts)
        .unwrap_or((None, None, None));

    let mergeable = node
        .get("mergeable")
        .and_then(Value::as_str)
        .and_then(|m| match m {
            "MERGEABLE" => Some(true),
            "CONFLICTING" => Some(false),
            _ => None,
        });
    let merge_state_status =
        normalize_github_merge_state_status(node.get("mergeStateStatus").and_then(Value::as_str));

    let additions = node
        .get("additions")
        .and_then(Value::as_u64)
        .map(|v| v as usize);
    let deletions = node
        .get("deletions")
        .and_then(Value::as_u64)
        .map(|v| v as usize);
    let changed_files = node
        .get("changedFiles")
        .and_then(Value::as_u64)
        .map(|v| v as usize);
    let issue_comments = node
        .pointer("/comments/totalCount")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let review_threads = node
        .pointer("/reviewThreads/totalCount")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let unresolved_thread_count = node
        .pointer("/reviewThreads/nodes")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter(|t| !t.get("isResolved").and_then(Value::as_bool).unwrap_or(false))
                .count()
        });
    let comment_count = Some((issue_comments + review_threads) as usize);

    let is_authored_by_viewer = viewer_login.map(|viewer| {
        author
            .as_ref()
            .map(|a| a.login.eq_ignore_ascii_case(viewer))
            .unwrap_or(false)
    });
    let is_review_requested = viewer_login.map(|viewer| {
        requested_reviewers
            .iter()
            .any(|r| r.login.eq_ignore_ascii_case(viewer))
    });

    let created_at = node
        .get("createdAt")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let updated_at = node
        .get("updatedAt")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();

    Some(PullRequestSummary {
        provider: SourceControlProviderKind::Github,
        number,
        title,
        url,
        state,
        is_draft,
        head_branch,
        base_branch,
        author,
        labels,
        checks_state,
        review_decision,
        requested_reviewers,
        is_authored_by_viewer,
        is_review_requested,
        comment_count,
        changed_files,
        additions,
        deletions,
        mergeable,
        merge_state_status,
        unresolved_thread_count,
        checks_passing_count,
        checks_failing_count,
        checks_pending_count,
        linked_session_count: None,
        head_repo_full_name,
        created_at,
        updated_at,
    })
}

fn parse_issue_summary(item: &Value, viewer_login: Option<&str>) -> Option<IssueSummary> {
    let number = item.get("number")?.as_u64()?;
    let title = item.get("title")?.as_str()?.to_string();
    let url = item
        .get("html_url")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let state = item
        .get("state")
        .and_then(Value::as_str)
        .unwrap_or("open")
        .to_string();
    let state_category = if state.eq_ignore_ascii_case("closed") {
        "closed".to_string()
    } else {
        "open".to_string()
    };
    let author = parse_actor(item.get("user"));
    let assignees: Vec<PullRequestActor> = item
        .get("assignees")
        .and_then(Value::as_array)
        .map(|arr| arr.iter().filter_map(|v| parse_actor(Some(v))).collect())
        .unwrap_or_default();
    let is_authored_by_viewer = viewer_login.map(|viewer| {
        author
            .as_ref()
            .map(|a| a.login.eq_ignore_ascii_case(viewer))
            .unwrap_or(false)
    });
    let is_assigned_to_viewer = viewer_login.map(|viewer| {
        assignees
            .iter()
            .any(|a| a.login.eq_ignore_ascii_case(viewer))
    });
    let comment_count = item.get("comments").and_then(Value::as_u64).unwrap_or(0) as usize;
    let created_at = item
        .get("created_at")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let updated_at = item
        .get("updated_at")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();

    Some(IssueSummary {
        provider: SourceControlProviderKind::Github,
        key: number.to_string(),
        display_key: format!("#{}", number),
        title,
        url,
        state,
        state_category,
        work_item_type: None,
        author,
        assignees,
        labels: parse_labels(item.get("labels")),
        comment_count,
        is_assigned_to_viewer,
        is_authored_by_viewer,
        linked_session_count: None,
        created_at,
        updated_at,
    })
}

fn aggregate_checks_state(checks: &[PullRequestCheck]) -> Option<String> {
    if checks.is_empty() {
        return Some("none".to_string());
    }
    if checks.iter().any(|c| c.status == "failing") {
        Some("failing".to_string())
    } else if checks.iter().any(|c| c.status == "pending") {
        Some("pending".to_string())
    } else {
        Some("passing".to_string())
    }
}

#[async_trait]
impl PullRequestProvider for GitHubClient {
    async fn list_pull_requests(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        filter: &PullRequestListFilter,
    ) -> Result<PullRequestPage, SourceControlError> {
        let (owner, repo) = parse_github_repo_path(&target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitHub repository '{}'; expected 'owner/repo'.",
                target.repo_path
            ))
        })?;

        let limit = filter.limit.unwrap_or(30).clamp(1, 100);
        let page = filter.page.unwrap_or(1).max(1);

        let has_cursor = filter
            .cursor
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .is_some();

        // Fast rich GraphQL path for real GitHub / GHE (page 1 or cursor-paginated, no head_branch filter).
        // Returns checksState + counts, reviewDecision, mergeable, mergeStateStatus, unresolved threads,
        // diff stats, comment counts, requested reviewers (users + teams), and viewer involvement in one request.
        if self.graphql_url(&target.host).is_some()
            && (page == 1 || has_cursor)
            && filter
                .head_branch
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .is_none()
        {
            if let Ok(gql_page) = self
                .list_pull_requests_graphql(&target.host, &owner, &repo, cred, filter, limit)
                .await
            {
                return Ok(gql_page);
            }
        }

        let req_state = match filter.state.as_deref().unwrap_or("open") {
            "closed" | "merged" => "closed",
            "all" => "all",
            _ => "open",
        };

        let mut url = format!(
            "{}/repos/{}/{}/pulls?state={}&sort=updated&direction=desc&per_page={}&page={}",
            self.api_base(&target.host),
            url_encode_segment(&owner),
            url_encode_segment(&repo),
            req_state,
            limit,
            page
        );
        if let Some(head) = filter.head_branch.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let head_param = if head.contains(':') {
                head.to_string()
            } else {
                format!("{}:{}", owner, head)
            };
            url.push_str(&format!("&head={}", url_encode_segment(&head_param)));
        }

        let val = self
            .send_json(
                self.request(reqwest::Method::GET, &url, cred),
                "list pull requests",
            )
            .await?;

        let raw_items = val.as_array().cloned().unwrap_or_default();
        let has_more = raw_items.len() >= limit;

        let search_lower = filter
            .search
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let want_merged_only = filter.state.as_deref() == Some("merged");
        let want_unmerged_closed_only = filter.state.as_deref() == Some("closed");

        // Resolve viewer login only if involvement filter is active
        let viewer_login = match filter.involvement.as_deref() {
            Some("authored") | Some("review_requested") => {
                self.probe_viewer(&target.host, cred).await.ok()
            }
            _ => None,
        };

        let mut items = Vec::new();
        for raw in &raw_items {
            let Some(mut summary) = parse_pr_summary(raw) else {
                continue;
            };
            if want_merged_only && summary.state != "merged" {
                continue;
            }
            if want_unmerged_closed_only && summary.state != "closed" {
                continue;
            }
            if let Some(viewer) = viewer_login.as_deref() {
                let is_author = summary
                    .author
                    .as_ref()
                    .map(|a| a.login.eq_ignore_ascii_case(viewer))
                    .unwrap_or(false);
                let is_rev = summary
                    .requested_reviewers
                    .iter()
                    .any(|r| r.login.eq_ignore_ascii_case(viewer));
                summary.is_authored_by_viewer = Some(is_author);
                summary.is_review_requested = Some(is_rev);
            }
            if let Some(q) = &search_lower {
                let hay = format!(
                    "#{} {} {} {}",
                    summary.number,
                    summary.title.to_ascii_lowercase(),
                    summary.head_branch.to_ascii_lowercase(),
                    summary
                        .author
                        .as_ref()
                        .map(|a| a.login.to_ascii_lowercase())
                        .unwrap_or_default()
                );
                if !hay.contains(q) {
                    continue;
                }
            }
            if let (Some(inv), Some(viewer)) = (filter.involvement.as_deref(), viewer_login.as_deref()) {
                match inv {
                    "authored" => {
                        if !summary
                            .author
                            .as_ref()
                            .map(|a| a.login.eq_ignore_ascii_case(viewer))
                            .unwrap_or(false)
                        {
                            continue;
                        }
                    }
                    "review_requested" => {
                        let requested = summary
                            .requested_reviewers
                            .iter()
                            .any(|r| r.login.eq_ignore_ascii_case(viewer));
                        if !requested {
                            continue;
                        }
                    }
                    _ => {}
                }
            }
            items.push(summary);
        }

        Ok(PullRequestPage {
            items,
            has_more,
            next_cursor: None,
            total_count: None,
            capabilities: pr_capabilities(),
        })
    }

    async fn get_pull_request(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
    ) -> Result<PullRequestDetail, SourceControlError> {
        let (owner, repo) = parse_github_repo_path(&target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitHub repository '{}'.",
                target.repo_path
            ))
        })?;
        let base = self.api_base(&target.host);
        let owner_enc = url_encode_segment(&owner);
        let repo_enc = url_encode_segment(&repo);

        let pr_url = format!("{}/repos/{}/{}/pulls/{}", base, owner_enc, repo_enc, number);
        let pr_val = self
            .send_json(
                self.request(reqwest::Method::GET, &pr_url, cred),
                "get pull request",
            )
            .await?;

        let mut summary = parse_pr_summary(&pr_val)
            .ok_or_else(|| SourceControlError::internal("GitHub PR payload missing required fields"))?;
        let body = pr_val
            .get("body")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let mergeable = pr_val.get("mergeable").and_then(Value::as_bool);
        let head_sha = pr_val
            .pointer("/head/sha")
            .and_then(Value::as_str)
            .map(str::to_string);

        // Fetch comments, review comments, reviews, and checks in parallel
        let issue_comments_url = format!(
            "{}/repos/{}/{}/issues/{}/comments?per_page=100",
            base, owner_enc, repo_enc, number
        );
        let review_comments_url = format!(
            "{}/repos/{}/{}/pulls/{}/comments?per_page=100",
            base, owner_enc, repo_enc, number
        );
        let reviews_url = format!(
            "{}/repos/{}/{}/pulls/{}/reviews?per_page=100",
            base, owner_enc, repo_enc, number
        );

        let issue_comments_fut = self.send_json(
            self.request(reqwest::Method::GET, &issue_comments_url, cred),
            "list PR comments",
        );
        let review_comments_fut = self.send_json(
            self.request(reqwest::Method::GET, &review_comments_url, cred),
            "list PR review comments",
        );
        let reviews_fut = self.send_json(
            self.request(reqwest::Method::GET, &reviews_url, cred),
            "list PR reviews",
        );
        let gql_meta_fut = async {
            if self.graphql_url(&target.host).is_none() {
                return None;
            }
            const DETAIL_META_QUERY: &str = r#"
                query($owner: String!, $name: String!, $number: Int!) {
                    viewer { login }
                    repository(owner: $owner, name: $name) {
                        pullRequest(number: $number) {
                            reviewDecision
                            mergeable
                            mergeStateStatus
                            reviewRequests(first: 20) {
                                nodes {
                                    requestedReviewer {
                                        ... on User { login name avatarUrl }
                                        ... on Team { name slug combinedSlug }
                                    }
                                }
                            }
                            reviewThreads(first: 100) {
                                totalCount
                                nodes {
                                    id
                                    isResolved
                                    isOutdated
                                    comments(first: 50) {
                                        nodes {
                                            databaseId
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            "#;
            self.send_graphql(
                &target.host,
                cred,
                DETAIL_META_QUERY,
                json!({ "owner": owner, "name": repo, "number": number as i64 }),
                "get pull request metadata graphql",
            )
            .await
            .ok()
        };

        let (issue_comments_res, review_comments_res, reviews_res, gql_meta_val) =
            tokio::join!(issue_comments_fut, review_comments_fut, reviews_fut, gql_meta_fut);

        // Extract thread resolution metadata + viewer/merge/review metadata from GraphQL when available.
        let mut comment_thread_meta: std::collections::HashMap<String, (String, bool, bool)> =
            std::collections::HashMap::new();
        let mut unresolved_thread_count: Option<usize> = None;
        let mut gql_merge_state_status: Option<String> = None;
        let mut gql_mergeable: Option<bool> = None;
        let mut gql_review_decision: Option<String> = None;
        let mut gql_viewer_login: Option<String> = None;
        let mut gql_requested_reviewers: Vec<PullRequestActor> = Vec::new();

        if let Some(meta) = &gql_meta_val {
            gql_viewer_login = meta
                .pointer("/data/viewer/login")
                .and_then(Value::as_str)
                .map(str::to_string);
            if let Some(pr_node) = meta.pointer("/data/repository/pullRequest") {
                gql_merge_state_status = normalize_github_merge_state_status(
                    pr_node.get("mergeStateStatus").and_then(Value::as_str),
                );
                gql_mergeable = pr_node
                    .get("mergeable")
                    .and_then(Value::as_str)
                    .and_then(|m| match m {
                        "MERGEABLE" => Some(true),
                        "CONFLICTING" => Some(false),
                        _ => None,
                    });
                gql_review_decision = pr_node
                    .get("reviewDecision")
                    .and_then(Value::as_str)
                    .and_then(|d| match d {
                        "APPROVED" => Some("approved".to_string()),
                        "CHANGES_REQUESTED" => Some("changes_requested".to_string()),
                        "REVIEW_REQUIRED" => Some("pending".to_string()),
                        _ => None,
                    });
                gql_requested_reviewers =
                    parse_graphql_requested_reviewers(pr_node.pointer("/reviewRequests/nodes"));

                if let Some(threads) = pr_node
                    .pointer("/reviewThreads/nodes")
                    .and_then(Value::as_array)
                {
                    let mut unresolved = 0usize;
                    for t in threads {
                        let is_resolved = t
                            .get("isResolved")
                            .and_then(Value::as_bool)
                            .unwrap_or(false);
                        let is_outdated = t
                            .get("isOutdated")
                            .and_then(Value::as_bool)
                            .unwrap_or(false);
                        if !is_resolved {
                            unresolved += 1;
                        }
                        if let Some(tid) = t.get("id").and_then(Value::as_str) {
                            if let Some(t_comments) =
                                t.pointer("/comments/nodes").and_then(Value::as_array)
                            {
                                for tc in t_comments {
                                    if let Some(db_id) =
                                        tc.get("databaseId").and_then(Value::as_u64)
                                    {
                                        comment_thread_meta.insert(
                                            db_id.to_string(),
                                            (tid.to_string(), is_resolved, is_outdated),
                                        );
                                    }
                                }
                            }
                        }
                    }
                    unresolved_thread_count = Some(unresolved);
                }
            }
        }

        let mut comments = Vec::new();
        if let Ok(Value::Array(arr)) = issue_comments_res {
            for c in arr {
                comments.push(PullRequestComment {
                    id: c
                        .get("id")
                        .and_then(Value::as_u64)
                        .map(|n| n.to_string())
                        .unwrap_or_default(),
                    thread_id: None,
                    thread_node_id: None,
                    author: parse_actor(c.get("user")),
                    body: c
                        .get("body")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                    file_path: None,
                    line: None,
                    is_resolved: None,
                    is_outdated: None,
                    kind: Some("comment".to_string()),
                    created_at: c
                        .get("created_at")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                    updated_at: c
                        .get("updated_at")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                });
            }
        }
        if let Ok(Value::Array(arr)) = review_comments_res {
            for c in arr {
                let id_str = c
                    .get("id")
                    .and_then(Value::as_u64)
                    .map(|n| n.to_string())
                    .unwrap_or_default();
                let thread_id = c
                    .get("in_reply_to_id")
                    .and_then(Value::as_u64)
                    .map(|n| n.to_string())
                    .or_else(|| Some(id_str.clone()));
                let (thread_node_id, is_resolved, is_outdated) = comment_thread_meta
                    .get(&id_str)
                    .or_else(|| thread_id.as_ref().and_then(|tid| comment_thread_meta.get(tid)))
                    .map(|(nid, res, out)| (Some(nid.clone()), Some(*res), Some(*out)))
                    .unwrap_or((None, None, None));
                comments.push(PullRequestComment {
                    id: id_str,
                    thread_id,
                    thread_node_id,
                    author: parse_actor(c.get("user")),
                    body: c
                        .get("body")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                    file_path: c.get("path").and_then(Value::as_str).map(str::to_string),
                    line: c
                        .get("line")
                        .and_then(Value::as_u64)
                        .or_else(|| c.get("original_line").and_then(Value::as_u64)),
                    is_resolved,
                    is_outdated,
                    kind: Some("review_comment".to_string()),
                    created_at: c
                        .get("created_at")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                    updated_at: c
                        .get("updated_at")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                });
            }
        }
        comments.sort_by(|a, b| a.created_at.cmp(&b.created_at));

        // Aggregate latest review verdict per reviewer
        let mut reviewer_map: std::collections::BTreeMap<String, PullRequestReviewer> =
            std::collections::BTreeMap::new();
        if !gql_requested_reviewers.is_empty() {
            summary.requested_reviewers = gql_requested_reviewers.clone();
        }
        for actor in &summary.requested_reviewers {
            reviewer_map.insert(
                actor.login.to_ascii_lowercase(),
                PullRequestReviewer {
                    actor: actor.clone(),
                    status: "pending".to_string(),
                },
            );
        }
        if let Ok(Value::Array(arr)) = reviews_res {
            for r in arr {
                let Some(actor) = parse_actor(r.get("user")) else {
                    continue;
                };
                let state_str = r.get("state").and_then(Value::as_str).unwrap_or("");
                let status = match state_str {
                    "APPROVED" => "approved",
                    "CHANGES_REQUESTED" => "changes_requested",
                    "COMMENTED" => "commented",
                    _ => continue,
                };
                // Surface non-empty review feedback bodies in the PR conversation timeline
                let review_body = r
                    .get("body")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .trim();
                if !review_body.is_empty() {
                    let submitted_at = r
                        .get("submitted_at")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string();
                    let kind = match status {
                        "approved" => "review_approved",
                        "changes_requested" => "review_changes_requested",
                        _ => "review_commented",
                    };
                    comments.push(PullRequestComment {
                        id: format!(
                            "review-{}",
                            r.get("id")
                                .and_then(Value::as_u64)
                                .map(|n| n.to_string())
                                .unwrap_or_else(|| submitted_at.clone())
                        ),
                        thread_id: None,
                        thread_node_id: None,
                        author: Some(actor.clone()),
                        body: review_body.to_string(),
                        file_path: None,
                        line: None,
                        is_resolved: None,
                        is_outdated: None,
                        kind: Some(kind.to_string()),
                        created_at: submitted_at.clone(),
                        updated_at: submitted_at,
                    });
                }
                reviewer_map.insert(
                    actor.login.to_ascii_lowercase(),
                    PullRequestReviewer {
                        actor,
                        status: status.to_string(),
                    },
                );
            }
        }
        comments.sort_by(|a, b| a.created_at.cmp(&b.created_at));
        let reviewers: Vec<PullRequestReviewer> = reviewer_map.into_values().collect();
        if let Some(dec) = gql_review_decision {
            summary.review_decision = Some(dec);
        } else if reviewers.iter().any(|r| r.status == "changes_requested") {
            summary.review_decision = Some("changes_requested".to_string());
        } else if reviewers.iter().any(|r| r.status == "approved") {
            summary.review_decision = Some("approved".to_string());
        } else if !reviewers.is_empty() {
            summary.review_decision = Some("pending".to_string());
        }
        if let Some(viewer) = gql_viewer_login.as_deref() {
            summary.is_authored_by_viewer = Some(
                summary
                    .author
                    .as_ref()
                    .map(|a| a.login.eq_ignore_ascii_case(viewer))
                    .unwrap_or(false),
            );
            summary.is_review_requested = Some(
                summary
                    .requested_reviewers
                    .iter()
                    .any(|r| r.login.eq_ignore_ascii_case(viewer)),
            );
        }

        // Fetch check runs AND legacy commit statuses for head_sha in parallel
        let mut checks = Vec::new();
        let mut seen_check_names = std::collections::HashSet::new();
        if let Some(sha) = &head_sha {
            let checks_url = format!(
                "{}/repos/{}/{}/commits/{}/check-runs?per_page=50",
                base, owner_enc, repo_enc, sha
            );
            let status_url = format!(
                "{}/repos/{}/{}/commits/{}/status",
                base, owner_enc, repo_enc, sha
            );
            let (checks_res, status_res) = tokio::join!(
                self.send_json(
                    self.request(reqwest::Method::GET, &checks_url, cred),
                    "list check runs",
                ),
                self.send_json(
                    self.request(reqwest::Method::GET, &status_url, cred),
                    "get commit status",
                ),
            );
            if let Ok(val) = checks_res {
                if let Some(arr) = val.get("check_runs").and_then(Value::as_array) {
                    for run in arr {
                        let name = run
                            .get("name")
                            .and_then(Value::as_str)
                            .unwrap_or("Check")
                            .to_string();
                        let run_status = run.get("status").and_then(Value::as_str).unwrap_or("");
                        let conclusion = run.get("conclusion").and_then(Value::as_str);
                        let status = if run_status != "completed" {
                            "pending"
                        } else {
                            match conclusion {
                                Some("success") => "passing",
                                Some("neutral") | Some("skipped") => "neutral",
                                _ => "failing",
                            }
                        };
                        seen_check_names.insert(name.to_ascii_lowercase());
                        checks.push(PullRequestCheck {
                            name,
                            status: status.to_string(),
                            detail: conclusion.map(str::to_string),
                            url: run
                                .get("html_url")
                                .and_then(Value::as_str)
                                .map(str::to_string),
                        });
                    }
                }
            }
            if let Ok(val) = status_res {
                if let Some(arr) = val.get("statuses").and_then(Value::as_array) {
                    for st in arr {
                        let name = st
                            .get("context")
                            .and_then(Value::as_str)
                            .unwrap_or("Status")
                            .to_string();
                        if !seen_check_names.insert(name.to_ascii_lowercase()) {
                            continue;
                        }
                        let raw_state = st.get("state").and_then(Value::as_str).unwrap_or("");
                        let status = match raw_state {
                            "success" => "passing",
                            "failure" | "error" => "failing",
                            "pending" => "pending",
                            _ => "neutral",
                        };
                        checks.push(PullRequestCheck {
                            name,
                            status: status.to_string(),
                            detail: st
                                .get("description")
                                .and_then(Value::as_str)
                                .map(str::to_string),
                            url: st
                                .get("target_url")
                                .and_then(Value::as_str)
                                .map(str::to_string),
                        });
                    }
                }
            }
        }
        let resolved_mergeable = mergeable.or(gql_mergeable);
        let resolved_merge_state =
            gql_merge_state_status.or_else(|| summary.merge_state_status.clone());
        let (checks_passing, checks_failing, checks_pending) = count_pr_checks(&checks);
        summary.checks_state = aggregate_checks_state(&checks);
        summary.checks_passing_count = Some(checks_passing);
        summary.checks_failing_count = Some(checks_failing);
        summary.checks_pending_count = Some(checks_pending);
        summary.mergeable = resolved_mergeable;
        summary.merge_state_status = resolved_merge_state.clone();
        summary.unresolved_thread_count = unresolved_thread_count;

        Ok(PullRequestDetail {
            summary,
            body,
            mergeable: resolved_mergeable,
            merge_state_status: resolved_merge_state,
            unresolved_thread_count,
            head_sha,
            reviewers,
            checks,
            comments,
            capabilities: pr_capabilities(),
        })
    }

    async fn get_pull_request_diff(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
    ) -> Result<Vec<FileChangeEntry>, SourceControlError> {
        let (owner, repo) = parse_github_repo_path(&target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitHub repository '{}'.",
                target.repo_path
            ))
        })?;
        let url = format!(
            "{}/repos/{}/{}/pulls/{}/files?per_page=100",
            self.api_base(&target.host),
            url_encode_segment(&owner),
            url_encode_segment(&repo),
            number
        );
        let val = self
            .send_json(
                self.request(reqwest::Method::GET, &url, cred),
                "get pull request files",
            )
            .await?;

        let mut changes = Vec::new();
        if let Some(arr) = val.as_array() {
            for f in arr {
                let path = f
                    .get("filename")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let raw_status = f.get("status").and_then(Value::as_str).unwrap_or("modified");
                let status = match raw_status {
                    "added" => "added",
                    "removed" => "deleted",
                    _ => "modified",
                }
                .to_string();
                let added = f.get("additions").and_then(Value::as_u64).unwrap_or(0) as usize;
                let removed = f.get("deletions").and_then(Value::as_u64).unwrap_or(0) as usize;
                let diff = f
                    .get("patch")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                changes.push(FileChangeEntry {
                    path,
                    status,
                    added,
                    removed,
                    diff,
                    pruned: None,
                    diff_omitted_reason: None,
                });
            }
        }
        Ok(changes)
    }

    async fn create_pull_request(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        input: &CreatePullRequestInput,
    ) -> Result<PullRequestSummary, SourceControlError> {
        let (owner, repo) = parse_github_repo_path(&target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitHub repository '{}'.",
                target.repo_path
            ))
        })?;
        let url = format!(
            "{}/repos/{}/{}/pulls",
            self.api_base(&target.host),
            url_encode_segment(&owner),
            url_encode_segment(&repo)
        );
        let payload = json!({
            "title": input.title.trim(),
            "body": input.body,
            "head": input.head_branch.trim(),
            "base": input.base_branch.trim(),
            "draft": input.is_draft.unwrap_or(false),
        });
        let val = self
            .send_json(
                self.request(reqwest::Method::POST, &url, cred).json(&payload),
                "create pull request",
            )
            .await?;
        parse_pr_summary(&val)
            .ok_or_else(|| SourceControlError::internal("GitHub create PR response missing fields"))
    }

    async fn comment_on_pull_request(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        body: &str,
        thread_id: Option<&str>,
    ) -> Result<PullRequestComment, SourceControlError> {
        let (owner, repo) = parse_github_repo_path(&target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitHub repository '{}'.",
                target.repo_path
            ))
        })?;
        let base = self.api_base(&target.host);
        let url = if let Some(tid) = thread_id.filter(|s| !s.trim().is_empty()) {
            format!(
                "{}/repos/{}/{}/pulls/{}/comments/{}/replies",
                base,
                url_encode_segment(&owner),
                url_encode_segment(&repo),
                number,
                url_encode_segment(tid.trim())
            )
        } else {
            format!(
                "{}/repos/{}/{}/issues/{}/comments",
                base,
                url_encode_segment(&owner),
                url_encode_segment(&repo),
                number
            )
        };
        let val = self
            .send_json(
                self.request(reqwest::Method::POST, &url, cred)
                    .json(&json!({ "body": body })),
                "comment on pull request",
            )
            .await?;

        Ok(PullRequestComment {
            id: val
                .get("id")
                .and_then(Value::as_u64)
                .map(|n| n.to_string())
                .unwrap_or_default(),
            thread_id: thread_id.map(str::to_string),
            thread_node_id: None,
            author: parse_actor(val.get("user")),
            body: val
                .get("body")
                .and_then(Value::as_str)
                .unwrap_or(body)
                .to_string(),
            file_path: val.get("path").and_then(Value::as_str).map(str::to_string),
            line: val.get("line").and_then(Value::as_u64),
            is_resolved: None,
            is_outdated: None,
            kind: Some(if thread_id.is_some() {
                "review_comment".to_string()
            } else {
                "comment".to_string()
            }),
            created_at: val
                .get("created_at")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            updated_at: val
                .get("updated_at")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
        })
    }

    async fn submit_review(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        verdict: ReviewVerdict,
        body: Option<&str>,
    ) -> Result<(), SourceControlError> {
        let (owner, repo) = parse_github_repo_path(&target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitHub repository '{}'.",
                target.repo_path
            ))
        })?;
        let url = format!(
            "{}/repos/{}/{}/pulls/{}/reviews",
            self.api_base(&target.host),
            url_encode_segment(&owner),
            url_encode_segment(&repo),
            number
        );
        let event = match verdict {
            ReviewVerdict::Approve => "APPROVE",
            ReviewVerdict::RequestChanges => "REQUEST_CHANGES",
            ReviewVerdict::Comment => "COMMENT",
        };
        let payload = json!({
            "event": event,
            "body": body.unwrap_or(""),
        });
        self.send_json(
            self.request(reqwest::Method::POST, &url, cred).json(&payload),
            "submit pull request review",
        )
        .await?;
        Ok(())
    }

    async fn merge_pull_request(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        method: MergeMethod,
        commit_title: Option<&str>,
    ) -> Result<(), SourceControlError> {
        let (owner, repo) = parse_github_repo_path(&target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitHub repository '{}'.",
                target.repo_path
            ))
        })?;
        let url = format!(
            "{}/repos/{}/{}/pulls/{}/merge",
            self.api_base(&target.host),
            url_encode_segment(&owner),
            url_encode_segment(&repo),
            number
        );
        let method_str = match method {
            MergeMethod::Merge => "merge",
            MergeMethod::Squash => "squash",
            MergeMethod::Rebase => "rebase",
        };
        let mut payload = json!({ "merge_method": method_str });
        if let Some(title) = commit_title.filter(|s| !s.trim().is_empty()) {
            payload["commit_title"] = json!(title.trim());
        }
        self.send_json(
            self.request(reqwest::Method::PUT, &url, cred).json(&payload),
            "merge pull request",
        )
        .await?;
        Ok(())
    }

    async fn update_pull_request_state(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        state: &str,
    ) -> Result<PullRequestSummary, SourceControlError> {
        let (owner, repo) = parse_github_repo_path(&target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitHub repository '{}'.",
                target.repo_path
            ))
        })?;
        let next_state = match state.trim().to_ascii_lowercase().as_str() {
            "open" | "reopen" => "open",
            "closed" | "close" => "closed",
            other => {
                return Err(SourceControlError::invalid_config(format!(
                    "Unsupported pull request state '{}'; expected 'open' or 'closed'.",
                    other
                )));
            }
        };
        let url = format!(
            "{}/repos/{}/{}/pulls/{}",
            self.api_base(&target.host),
            url_encode_segment(&owner),
            url_encode_segment(&repo),
            number
        );
        let val = self
            .send_json(
                self.request(reqwest::Method::PATCH, &url, cred)
                    .json(&json!({ "state": next_state })),
                "update pull request state",
            )
            .await?;
        parse_pr_summary(&val)
            .ok_or_else(|| SourceControlError::internal("GitHub update PR state response missing fields"))
    }

    async fn set_pull_request_draft(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        is_draft: bool,
    ) -> Result<PullRequestSummary, SourceControlError> {
        let (owner, repo) = parse_github_repo_path(&target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitHub repository '{}'.",
                target.repo_path
            ))
        })?;
        let pr_url = format!(
            "{}/repos/{}/{}/pulls/{}",
            self.api_base(&target.host),
            url_encode_segment(&owner),
            url_encode_segment(&repo),
            number
        );
        let pr_val = self
            .send_json(
                self.request(reqwest::Method::GET, &pr_url, cred),
                "fetch PR for draft update",
            )
            .await?;
        let node_id = pr_val
            .get("node_id")
            .and_then(Value::as_str)
            .ok_or_else(|| {
                SourceControlError::internal("GitHub PR response missing node_id for draft update")
            })?;

        let mutation = if is_draft {
            "mutation($id: ID!) { convertPullRequestToDraft(input: { pullRequestId: $id }) { pullRequest { number isDraft } } }"
        } else {
            "mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { number isDraft } } }"
        };
        let mutation_val = self
            .send_graphql(
                &target.host,
                cred,
                mutation,
                json!({ "id": node_id }),
                "update pull request draft state",
            )
            .await?;
        if let Some(errs) = mutation_val.get("errors").and_then(Value::as_array) {
            if !errs.is_empty() {
                let msg = errs
                    .iter()
                    .filter_map(|e| e.get("message").and_then(Value::as_str))
                    .collect::<Vec<_>>()
                    .join("; ");
                return Err(SourceControlError::internal(format!(
                    "GitHub draft update failed: {}",
                    msg
                )));
            }
        }

        let updated = self
            .send_json(
                self.request(reqwest::Method::GET, &pr_url, cred),
                "reload pull request after draft update",
            )
            .await?;
        parse_pr_summary(&updated)
            .ok_or_else(|| SourceControlError::internal("GitHub PR payload missing required fields"))
    }

    async fn resolve_pull_request_thread(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        _number: u64,
        thread_id: &str,
        resolved: bool,
    ) -> Result<(), SourceControlError> {
        let tid = thread_id.trim();
        if tid.is_empty() {
            return Err(SourceControlError::invalid_config(
                "Review thread ID cannot be empty.",
            ));
        }
        let mutation = if resolved {
            "mutation($id: ID!) { resolveReviewThread(input: { threadId: $id }) { thread { id isResolved } } }"
        } else {
            "mutation($id: ID!) { unresolveReviewThread(input: { threadId: $id }) { thread { id isResolved } } }"
        };
        let val = self
            .send_graphql(
                &target.host,
                cred,
                mutation,
                json!({ "id": tid }),
                if resolved {
                    "resolve review thread"
                } else {
                    "unresolve review thread"
                },
            )
            .await?;
        if let Some(errs) = val.get("errors").and_then(Value::as_array) {
            if !errs.is_empty() {
                let msg = errs
                    .iter()
                    .filter_map(|e| e.get("message").and_then(Value::as_str))
                    .collect::<Vec<_>>()
                    .join("; ");
                return Err(SourceControlError::internal(format!(
                    "GitHub review thread update failed: {}",
                    msg
                )));
            }
        }
        Ok(())
    }

    async fn get_pull_request_check_feedback(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
    ) -> Result<PullRequestCheckFeedback, SourceControlError> {
        let (owner, repo) = parse_github_repo_path(&target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitHub repository '{}'.",
                target.repo_path
            ))
        })?;
        let base = self.api_base(&target.host);
        let owner_enc = url_encode_segment(&owner);
        let repo_enc = url_encode_segment(&repo);

        let pr_url = format!("{}/repos/{}/{}/pulls/{}", base, owner_enc, repo_enc, number);
        let pr_val = self
            .send_json(
                self.request(reqwest::Method::GET, &pr_url, cred),
                "get pull request for check feedback",
            )
            .await?;

        let pr_title = pr_val
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let pr_url_web = pr_val
            .get("html_url")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let head_branch = pr_val
            .pointer("/head/ref")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let head_sha = pr_val
            .pointer("/head/sha")
            .and_then(Value::as_str)
            .map(str::to_string);

        let mut total_checks = 0usize;
        let mut failing_checks: Vec<PullRequestCheckFailure> = Vec::new();
        let mut seen_names = std::collections::HashSet::new();

        if let Some(sha) = head_sha.as_deref().filter(|s| !s.trim().is_empty()) {
            let checks_url = format!(
                "{}/repos/{}/{}/commits/{}/check-runs?per_page=100",
                base, owner_enc, repo_enc, sha
            );
            let status_url = format!(
                "{}/repos/{}/{}/commits/{}/status",
                base, owner_enc, repo_enc, sha
            );
            let (checks_res, status_res) = tokio::join!(
                self.send_json(
                    self.request(reqwest::Method::GET, &checks_url, cred),
                    "list check runs for feedback",
                ),
                self.send_json(
                    self.request(reqwest::Method::GET, &status_url, cred),
                    "get commit status for feedback",
                ),
            );

            let mut log_fetches_remaining = 5usize;

            if let Ok(val) = checks_res {
                if let Some(arr) = val.get("check_runs").and_then(Value::as_array) {
                    for run in arr {
                        total_checks += 1;
                        let name = run
                            .get("name")
                            .and_then(Value::as_str)
                            .unwrap_or("Check")
                            .to_string();
                        seen_names.insert(name.to_ascii_lowercase());
                        let run_status = run.get("status").and_then(Value::as_str).unwrap_or("");
                        let conclusion = run.get("conclusion").and_then(Value::as_str);
                        let is_failing = run_status == "completed"
                            && !matches!(
                                conclusion,
                                Some("success") | Some("neutral") | Some("skipped")
                            );
                        if !is_failing {
                            continue;
                        }

                        let check_id = run.get("id").and_then(Value::as_u64);
                        let url = run
                            .get("html_url")
                            .or_else(|| run.get("details_url"))
                            .and_then(Value::as_str)
                            .map(str::to_string);

                        let output_title = run
                            .pointer("/output/title")
                            .and_then(Value::as_str)
                            .map(str::trim)
                            .filter(|s| !s.is_empty());
                        let output_summary = run
                            .pointer("/output/summary")
                            .and_then(Value::as_str)
                            .map(str::trim)
                            .filter(|s| !s.is_empty());
                        let output_text = run
                            .pointer("/output/text")
                            .and_then(Value::as_str)
                            .map(str::trim)
                            .filter(|s| !s.is_empty());

                        let mut summary_parts = Vec::new();
                        if let Some(t) = output_title {
                            summary_parts.push(t.to_string());
                        }
                        if let Some(s) = output_summary {
                            summary_parts.push(s.to_string());
                        }
                        let summary = if summary_parts.is_empty() {
                            conclusion.map(str::to_string)
                        } else {
                            Some(truncate_log_tail(&summary_parts.join("\n"), 2_000, 40))
                        };

                        let mut log_parts: Vec<String> = Vec::new();
                        if let Some(t) = output_text {
                            log_parts.push(truncate_log_tail(t, 4_000, 80));
                        }

                        if let Some(cid) = check_id {
                            if log_fetches_remaining > 0 {
                                log_fetches_remaining -= 1;

                                // Fetch check-run annotations (best-effort)
                                let ann_url = format!(
                                    "{}/repos/{}/{}/check-runs/{}/annotations?per_page=30",
                                    base, owner_enc, repo_enc, cid
                                );
                                if let Ok(Value::Array(anns)) = self
                                    .send_json(
                                        self.request(reqwest::Method::GET, &ann_url, cred),
                                        "list check run annotations",
                                    )
                                    .await
                                {
                                    let formatted: Vec<String> = anns
                                        .iter()
                                        .filter_map(|a| {
                                            let msg = a
                                                .get("message")
                                                .and_then(Value::as_str)?
                                                .trim();
                                            if msg.is_empty() {
                                                return None;
                                            }
                                            let path = a
                                                .get("path")
                                                .and_then(Value::as_str)
                                                .unwrap_or("");
                                            let line = a
                                                .get("start_line")
                                                .and_then(Value::as_u64)
                                                .unwrap_or(0);
                                            let level = a
                                                .get("annotation_level")
                                                .and_then(Value::as_str)
                                                .unwrap_or("failure");
                                            if path.is_empty() {
                                                Some(format!("[{}] {}", level, msg))
                                            } else if line > 0 {
                                                Some(format!("{}:{} [{}]: {}", path, line, level, msg))
                                            } else {
                                                Some(format!("{} [{}]: {}", path, level, msg))
                                            }
                                        })
                                        .collect();
                                    if !formatted.is_empty() {
                                        log_parts.push(formatted.join("\n"));
                                    }
                                }

                                // Fetch GitHub Actions job logs (best-effort plain text)
                                let job_logs_url = format!(
                                    "{}/repos/{}/{}/actions/jobs/{}/logs",
                                    base, owner_enc, repo_enc, cid
                                );
                                if let Ok(resp) = self
                                    .request(reqwest::Method::GET, &job_logs_url, cred)
                                    .send()
                                    .await
                                {
                                    if resp.status().is_success() {
                                        if let Ok(text) = resp.text().await {
                                            let excerpt = truncate_log_tail(&text, 8_000, 120);
                                            if !excerpt.is_empty() {
                                                log_parts.push(excerpt);
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        let log_excerpt = if log_parts.is_empty() {
                            None
                        } else {
                            Some(truncate_log_tail(&log_parts.join("\n\n"), 8_000, 140))
                        };

                        failing_checks.push(PullRequestCheckFailure {
                            name,
                            status: "failing".to_string(),
                            conclusion: conclusion.map(str::to_string),
                            summary,
                            log_excerpt,
                            url,
                        });
                    }
                }
            }

            if let Ok(val) = status_res {
                if let Some(arr) = val.get("statuses").and_then(Value::as_array) {
                    for st in arr {
                        let name = st
                            .get("context")
                            .and_then(Value::as_str)
                            .unwrap_or("Status")
                            .to_string();
                        if !seen_names.insert(name.to_ascii_lowercase()) {
                            continue;
                        }
                        total_checks += 1;
                        let raw_state = st.get("state").and_then(Value::as_str).unwrap_or("");
                        if !matches!(raw_state, "failure" | "error") {
                            continue;
                        }
                        failing_checks.push(PullRequestCheckFailure {
                            name,
                            status: "failing".to_string(),
                            conclusion: Some(raw_state.to_string()),
                            summary: st
                                .get("description")
                                .and_then(Value::as_str)
                                .map(str::to_string),
                            log_excerpt: None,
                            url: st
                                .get("target_url")
                                .and_then(Value::as_str)
                                .map(str::to_string),
                        });
                    }
                }
            }
        }

        Ok(PullRequestCheckFeedback {
            pr_number: number,
            pr_title,
            pr_url: pr_url_web,
            head_branch,
            head_sha,
            total_checks,
            failing_count: failing_checks.len(),
            failing_checks,
        })
    }
}

impl GitHubClient {
    async fn list_pull_requests_graphql(
        &self,
        host: &str,
        owner: &str,
        repo: &str,
        cred: &ResolvedCredential,
        filter: &PullRequestListFilter,
        limit: usize,
    ) -> Result<PullRequestPage, SourceControlError> {
        let inv = filter.involvement.as_deref().unwrap_or("all");
        let search_text = filter
            .search
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let cursor = filter
            .cursor
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());

        const PR_FIELDS: &str = r#"
            number
            title
            url
            state
            isDraft
            headRefName
            baseRefName
            headRepository { nameWithOwner }
            author { login avatarUrl ... on User { name } }
            labels(first: 10) { nodes { name color } }
            reviewDecision
            mergeable
            mergeStateStatus
            additions
            deletions
            changedFiles
            comments { totalCount }
            reviewThreads(first: 100) {
                totalCount
                nodes {
                    isResolved
                    isOutdated
                }
            }
            reviewRequests(first: 20) {
                nodes {
                    requestedReviewer {
                        ... on User { login name avatarUrl }
                        ... on Team { name slug combinedSlug }
                    }
                }
            }
            commits(last: 1) {
                nodes {
                    commit {
                        statusCheckRollup {
                            state
                            contexts(first: 50) {
                                totalCount
                                nodes {
                                    ... on CheckRun { status conclusion }
                                    ... on StatusContext { state }
                                }
                            }
                        }
                    }
                }
            }
            createdAt
            updatedAt
            mergedAt
        "#;

        let use_search = inv == "authored" || inv == "review_requested" || search_text.is_some();

        let (val, nodes_ptr, has_more_ptr, end_cursor_ptr, total_count_ptr) = if use_search {
            let mut q = format!("is:pr repo:{}/{}", owner, repo);
            match filter.state.as_deref().unwrap_or("open") {
                "open" => q.push_str(" is:open"),
                "merged" => q.push_str(" is:merged"),
                "closed" => q.push_str(" is:closed is:unmerged"),
                _ => {}
            }
            match inv {
                "authored" => q.push_str(" author:@me"),
                "review_requested" => q.push_str(" review-requested:@me"),
                _ => {}
            }
            if let Some(s) = search_text {
                let sanitized = s.replace('"', " ");
                q.push(' ');
                q.push_str(&sanitized);
            }
            q.push_str(" sort:updated-desc");

            let query = format!(
                "query($q: String!, $limit: Int!, $cursor: String) {{ viewer {{ login }} search(query: $q, type: ISSUE, first: $limit, after: $cursor) {{ issueCount pageInfo {{ hasNextPage endCursor }} nodes {{ ... on PullRequest {{ {} }} }} }} }}",
                PR_FIELDS
            );
            let v = self
                .send_graphql(
                    host,
                    cred,
                    &query,
                    json!({ "q": q, "limit": limit as i64, "cursor": cursor }),
                    "search pull requests",
                )
                .await?;
            (
                v,
                "/data/search/nodes",
                "/data/search/pageInfo/hasNextPage",
                "/data/search/pageInfo/endCursor",
                "/data/search/issueCount",
            )
        } else {
            let states: Value = match filter.state.as_deref().unwrap_or("open") {
                "merged" => json!(["MERGED"]),
                "closed" => json!(["CLOSED"]),
                "all" => json!(["OPEN", "MERGED", "CLOSED"]),
                _ => json!(["OPEN"]),
            };
            let query = format!(
                "query($owner: String!, $name: String!, $limit: Int!, $cursor: String, $states: [PullRequestState!]) {{ viewer {{ login }} repository(owner: $owner, name: $name) {{ pullRequests(first: $limit, after: $cursor, states: $states, orderBy: {{ field: UPDATED_AT, direction: DESC }}) {{ totalCount pageInfo {{ hasNextPage endCursor }} nodes {{ {} }} }} }} }}",
                PR_FIELDS
            );
            let v = self
                .send_graphql(
                    host,
                    cred,
                    &query,
                    json!({ "owner": owner, "name": repo, "limit": limit as i64, "cursor": cursor, "states": states }),
                    "list pull requests graphql",
                )
                .await?;
            (
                v,
                "/data/repository/pullRequests/nodes",
                "/data/repository/pullRequests/pageInfo/hasNextPage",
                "/data/repository/pullRequests/pageInfo/endCursor",
                "/data/repository/pullRequests/totalCount",
            )
        };

        let viewer_login = val.pointer("/data/viewer/login").and_then(Value::as_str);
        let nodes = val
            .pointer(nodes_ptr)
            .and_then(Value::as_array)
            .ok_or_else(|| SourceControlError::internal("GitHub GraphQL missing PR nodes"))?;
        let has_more = val
            .pointer(has_more_ptr)
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let next_cursor = if has_more {
            val.pointer(end_cursor_ptr)
                .and_then(Value::as_str)
                .map(str::to_string)
        } else {
            None
        };
        let total_count = val
            .pointer(total_count_ptr)
            .and_then(Value::as_u64)
            .map(|n| n as usize);

        let mut items = Vec::with_capacity(nodes.len());
        for node in nodes {
            if let Some(mut summary) = parse_graphql_pr_node(node, viewer_login) {
                if inv == "review_requested" {
                    summary.is_review_requested = Some(true);
                }
                items.push(summary);
            }
        }

        Ok(PullRequestPage {
            items,
            has_more,
            next_cursor,
            total_count,
            capabilities: pr_capabilities(),
        })
    }
}

#[async_trait]
impl IssueTracker for GitHubClient {
    async fn list_issues(
        &self,
        scope: &IssueScope,
        cred: &ResolvedCredential,
        filter: &IssueListFilter,
    ) -> Result<IssuePage, SourceControlError> {
        let (owner, repo) = parse_github_repo_path(&scope.scope).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitHub issue scope '{}'; expected 'owner/repo'.",
                scope.scope
            ))
        })?;

        let limit = filter.limit.unwrap_or(30).clamp(1, 100);
        let page = filter.page.unwrap_or(1).max(1);
        let state = match filter.state.as_deref().unwrap_or("open") {
            "closed" => "closed",
            "all" => "all",
            _ => "open",
        };

        let mut url = format!(
            "{}/repos/{}/{}/issues?state={}&sort=updated&direction=desc&per_page={}&page={}",
            self.api_base(&scope.host),
            url_encode_segment(&owner),
            url_encode_segment(&repo),
            state,
            limit,
            page
        );

        if let Some(labels) = &filter.labels {
            let clean: Vec<&str> = labels
                .iter()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .collect();
            if !clean.is_empty() {
                url.push_str(&format!("&labels={}", url_encode_segment(&clean.join(","))));
            }
        }

        let viewer_login = self.probe_viewer(&scope.host, cred).await.ok();

        if let Some(inv) = filter.involvement.as_deref() {
            if inv == "assigned" || inv == "authored" {
                if let Some(viewer) = viewer_login.as_deref() {
                    let param = if inv == "assigned" { "assignee" } else { "creator" };
                    url.push_str(&format!("&{}={}", param, url_encode_segment(viewer)));
                }
            }
        }

        let val = self
            .send_json(
                self.request(reqwest::Method::GET, &url, cred),
                "list issues",
            )
            .await?;

        let raw_items = val.as_array().cloned().unwrap_or_default();
        let has_more = raw_items.len() >= limit;

        let search_lower = filter
            .search
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let mut items = Vec::new();
        for raw in &raw_items {
            // GitHub's /issues endpoint includes PRs; exclude items with `pull_request`.
            if raw.get("pull_request").is_some() {
                continue;
            }
            let Some(summary) = parse_issue_summary(raw, viewer_login.as_deref()) else {
                continue;
            };
            if let Some(q) = &search_lower {
                let hay = format!(
                    "{} {} {}",
                    summary.display_key.to_ascii_lowercase(),
                    summary.title.to_ascii_lowercase(),
                    summary
                        .labels
                        .iter()
                        .map(|l| l.name.to_ascii_lowercase())
                        .collect::<Vec<_>>()
                        .join(" ")
                );
                if !hay.contains(q) {
                    continue;
                }
            }
            items.push(summary);
        }

        Ok(IssuePage {
            items,
            has_more,
            capabilities: issue_capabilities(),
        })
    }

    async fn get_issue(
        &self,
        scope: &IssueScope,
        cred: &ResolvedCredential,
        key: &str,
    ) -> Result<IssueDetail, SourceControlError> {
        let (owner, repo) = parse_github_repo_path(&scope.scope).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitHub issue scope '{}'.",
                scope.scope
            ))
        })?;
        let number = key.trim().trim_start_matches('#');
        let base = self.api_base(&scope.host);
        let owner_enc = url_encode_segment(&owner);
        let repo_enc = url_encode_segment(&repo);

        let issue_url = format!(
            "{}/repos/{}/{}/issues/{}",
            base, owner_enc, repo_enc, number
        );
        let comments_url = format!(
            "{}/repos/{}/{}/issues/{}/comments?per_page=100",
            base, owner_enc, repo_enc, number
        );

        let (issue_res, comments_res, viewer_res) = tokio::join!(
            self.send_json(
                self.request(reqwest::Method::GET, &issue_url, cred),
                "get issue"
            ),
            self.send_json(
                self.request(reqwest::Method::GET, &comments_url, cred),
                "list issue comments"
            ),
            self.probe_viewer(&scope.host, cred),
        );

        let issue_val = issue_res?;
        let viewer_login = viewer_res.ok();
        let summary = parse_issue_summary(&issue_val, viewer_login.as_deref())
            .ok_or_else(|| SourceControlError::internal("GitHub issue payload missing fields"))?;
        let body = issue_val
            .get("body")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();

        let comments = match comments_res {
            Ok(Value::Array(arr)) => arr
                .into_iter()
                .map(|c| IssueComment {
                    id: c
                        .get("id")
                        .and_then(Value::as_u64)
                        .map(|n| n.to_string())
                        .unwrap_or_default(),
                    author: parse_actor(c.get("user")),
                    body: c
                        .get("body")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                    created_at: c
                        .get("created_at")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                    updated_at: c
                        .get("updated_at")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                })
                .collect(),
            _ => Vec::new(),
        };

        Ok(IssueDetail {
            summary,
            body,
            states: vec![
                IssueStateOption {
                    name: "open".to_string(),
                    category: "open".to_string(),
                },
                IssueStateOption {
                    name: "closed".to_string(),
                    category: "closed".to_string(),
                },
            ],
            comments,
            linked_pull_requests: Vec::new(),
            capabilities: issue_capabilities(),
        })
    }

    async fn create_issue(
        &self,
        scope: &IssueScope,
        cred: &ResolvedCredential,
        input: &CreateIssueInput,
    ) -> Result<IssueSummary, SourceControlError> {
        let (owner, repo) = parse_github_repo_path(&scope.scope).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitHub issue scope '{}'.",
                scope.scope
            ))
        })?;
        let url = format!(
            "{}/repos/{}/{}/issues",
            self.api_base(&scope.host),
            url_encode_segment(&owner),
            url_encode_segment(&repo)
        );
        let mut payload = json!({
            "title": input.title.trim(),
            "body": input.body,
        });
        if let Some(labels) = &input.labels {
            if !labels.is_empty() {
                payload["labels"] = json!(labels);
            }
        }
        let val = self
            .send_json(
                self.request(reqwest::Method::POST, &url, cred).json(&payload),
                "create issue",
            )
            .await?;
        let mut summary = parse_issue_summary(&val, None).ok_or_else(|| {
            SourceControlError::internal("GitHub create issue response missing fields")
        })?;
        summary.is_authored_by_viewer = Some(true);
        Ok(summary)
    }

    async fn comment_on_issue(
        &self,
        scope: &IssueScope,
        cred: &ResolvedCredential,
        key: &str,
        body: &str,
    ) -> Result<IssueComment, SourceControlError> {
        let (owner, repo) = parse_github_repo_path(&scope.scope).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitHub issue scope '{}'.",
                scope.scope
            ))
        })?;
        let number = key.trim().trim_start_matches('#');
        let url = format!(
            "{}/repos/{}/{}/issues/{}/comments",
            self.api_base(&scope.host),
            url_encode_segment(&owner),
            url_encode_segment(&repo),
            number
        );
        let val = self
            .send_json(
                self.request(reqwest::Method::POST, &url, cred)
                    .json(&json!({ "body": body })),
                "comment on issue",
            )
            .await?;
        Ok(IssueComment {
            id: val
                .get("id")
                .and_then(Value::as_u64)
                .map(|n| n.to_string())
                .unwrap_or_default(),
            author: parse_actor(val.get("user")),
            body: val
                .get("body")
                .and_then(Value::as_str)
                .unwrap_or(body)
                .to_string(),
            created_at: val
                .get("created_at")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            updated_at: val
                .get("updated_at")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
        })
    }

    async fn update_issue_state(
        &self,
        scope: &IssueScope,
        cred: &ResolvedCredential,
        key: &str,
        state: &str,
    ) -> Result<(), SourceControlError> {
        let (owner, repo) = parse_github_repo_path(&scope.scope).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitHub issue scope '{}'.",
                scope.scope
            ))
        })?;
        let number = key.trim().trim_start_matches('#');
        let normalized_state = if state.trim().eq_ignore_ascii_case("closed") {
            "closed"
        } else {
            "open"
        };
        let url = format!(
            "{}/repos/{}/{}/issues/{}",
            self.api_base(&scope.host),
            url_encode_segment(&owner),
            url_encode_segment(&repo),
            number
        );
        self.send_json(
            self.request(reqwest::Method::PATCH, &url, cred)
                .json(&json!({ "state": normalized_state })),
            "update issue state",
        )
        .await?;
        Ok(())
    }
}
