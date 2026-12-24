use std::sync::Arc;

use async_trait::async_trait;
use reqwest::StatusCode;
use serde_json::{json, Value};

use crate::service::FileChangeEntry;

use super::credentials::{apply_auth, ResolvedCredential};
use super::http_resilience::HttpResilience;
use super::remote::{normalize_host, parse_gitlab_repo_path, url_encode_segment};
use super::{
    truncate_log_tail, CreateIssueInput, CreatePullRequestInput, IssueCapabilities, IssueComment,
    IssueDetail, IssueLinkedPullRequest, IssueListFilter, IssuePage, IssueScope, IssueStateOption,
    IssueSummary, IssueTracker, MergeMethod, PullRequestActor, PullRequestCapabilities,
    PullRequestCheck, PullRequestCheckFailure, PullRequestCheckFeedback, PullRequestComment,
    PullRequestDetail, PullRequestLabel, PullRequestListFilter, PullRequestPage,
    PullRequestProvider, PullRequestReviewer, PullRequestSummary, RepoTarget, ReviewVerdict,
    SourceControlError, SourceControlProviderKind,
};

#[derive(Clone)]
pub struct GitLabClient {
    http: reqwest::Client,
    api_base_override: Option<String>,
    resilience: Arc<HttpResilience>,
}

impl GitLabClient {
    pub fn new(http: reqwest::Client, api_base_override: Option<String>) -> Self {
        Self {
            http,
            api_base_override,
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

    fn api_base(&self, host: &str) -> String {
        if let Some(override_base) = &self.api_base_override {
            return override_base.trim_end_matches('/').to_string();
        }
        let h = normalize_host(host);
        format!("https://{}/api/v4", h)
    }

    fn encoded_project(&self, repo_path: &str) -> Result<String, SourceControlError> {
        let normalized = parse_gitlab_repo_path(repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid GitLab repository path '{}' (expected 'group/project' or 'group/subgroup/project').",
                repo_path
            ))
        })?;
        Ok(url_encode_segment(&normalized))
    }

    fn request(
        &self,
        method: reqwest::Method,
        url: &str,
        cred: &ResolvedCredential,
    ) -> reqwest::RequestBuilder {
        apply_auth(self.http.request(method, url), cred).header("Accept", "application/json")
    }

    async fn send_json_with_headers(
        &self,
        req: reqwest::RequestBuilder,
        context: &str,
    ) -> Result<(Value, Option<String>, Option<usize>), SourceControlError> {
        let resp = self
            .resilience
            .execute_request(
                &self.http,
                SourceControlProviderKind::Gitlab,
                None,
                req,
                context,
            )
            .await?;
        let status = resp.status;
        let retry_after = resp.retry_after_secs;
        let next_page = resp.next_page;
        let total_count = resp.total_count;
        let body_text = resp.body_text;

        if status.is_success() {
            if body_text.trim().is_empty() {
                return Ok((Value::Null, next_page, total_count));
            }
            let val = serde_json::from_str(&body_text).map_err(|e| {
                SourceControlError::internal(format!(
                    "Invalid JSON from GitLab {}: {}",
                    context, e
                ))
            })?;
            return Ok((val, next_page, total_count));
        }

        let api_msg = serde_json::from_str::<Value>(&body_text)
            .ok()
            .and_then(|v| {
                v.get("message")
                    .or_else(|| v.get("error"))
                    .map(|m| match m {
                        Value::String(s) => s.clone(),
                        other => other.to_string(),
                    })
            })
            .unwrap_or_else(|| format!("HTTP {}", status.as_u16()));

        match status {
            StatusCode::UNAUTHORIZED => Err(SourceControlError::unauthenticated(format!(
                "GitLab authentication failed ({}): {}",
                context, api_msg
            ))),
            StatusCode::FORBIDDEN => Err(SourceControlError::forbidden(format!(
                "GitLab access denied ({}): {}",
                context, api_msg
            ))),
            StatusCode::TOO_MANY_REQUESTS => Err(SourceControlError::rate_limited(
                format!("GitLab rate limit exceeded: {}", api_msg),
                retry_after,
            )),
            StatusCode::NOT_FOUND => Err(SourceControlError::not_found(format!(
                "GitLab resource not found ({}): {}",
                context, api_msg
            ))),
            _ => Err(SourceControlError::internal(format!(
                "GitLab {} error ({}): {}",
                context,
                status.as_u16(),
                api_msg
            ))),
        }
    }

    async fn send_json(
        &self,
        req: reqwest::RequestBuilder,
        context: &str,
    ) -> Result<Value, SourceControlError> {
        let (val, _, _) = self.send_json_with_headers(req, context).await?;
        Ok(val)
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
        val.get("username")
            .or_else(|| val.get("name"))
            .and_then(Value::as_str)
            .map(str::to_string)
            .ok_or_else(|| SourceControlError::internal("GitLab /user response missing username"))
    }
}

fn mr_capabilities() -> PullRequestCapabilities {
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

fn issue_capabilities() -> IssueCapabilities {
    IssueCapabilities {
        create: true,
        comment: true,
        set_state: true,
        labels: true,
        work_item_types: false,
        linked_pull_requests: true,
    }
}

fn parse_gitlab_actor(val: Option<&Value>) -> Option<PullRequestActor> {
    let obj = val?.as_object()?;
    let login = obj
        .get("username")
        .or_else(|| obj.get("name"))
        .and_then(Value::as_str)?
        .to_string();
    Some(PullRequestActor {
        login,
        display_name: obj.get("name").and_then(Value::as_str).map(str::to_string),
        avatar_url: obj
            .get("avatar_url")
            .and_then(Value::as_str)
            .map(str::to_string),
    })
}

fn parse_gitlab_labels(val: Option<&Value>) -> Vec<PullRequestLabel> {
    val.and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    if let Some(name) = item.as_str() {
                        Some(PullRequestLabel {
                            name: name.to_string(),
                            color: None,
                        })
                    } else if let Some(obj) = item.as_object() {
                        let name = obj.get("name").and_then(Value::as_str)?.to_string();
                        let color = obj
                            .get("color")
                            .and_then(Value::as_str)
                            .map(str::to_string);
                        Some(PullRequestLabel { name, color })
                    } else {
                        None
                    }
                })
                .collect()
        })
        .unwrap_or_default()
}

fn normalize_gitlab_mr_state(raw: Option<&str>) -> String {
    match raw.unwrap_or("opened").trim().to_ascii_lowercase().as_str() {
        "opened" | "open" | "locked" => "open".to_string(),
        "merged" => "merged".to_string(),
        "closed" => "closed".to_string(),
        other => other.to_string(),
    }
}

fn normalize_gitlab_pipeline_status(raw: Option<&str>) -> Option<String> {
    match raw?.trim().to_ascii_lowercase().as_str() {
        "success" => Some("passing".to_string()),
        "failed" | "canceled" | "cancelled" => Some("failing".to_string()),
        "running" | "pending" | "created" | "waiting_for_resource" | "preparing" | "scheduled" => {
            Some("pending".to_string())
        }
        "manual" | "skipped" => Some("none".to_string()),
        _ => None,
    }
}

fn normalize_gitlab_merge_state(val: &Value, is_draft: bool) -> (Option<bool>, Option<String>) {
    if is_draft {
        return (Some(false), Some("draft".to_string()));
    }
    let has_conflicts = val
        .get("has_conflicts")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    if has_conflicts {
        return (Some(false), Some("dirty".to_string()));
    }
    let detailed = val
        .get("detailed_merge_status")
        .or_else(|| val.get("merge_status"))
        .and_then(Value::as_str)
        .map(|s| s.trim().to_ascii_lowercase());
    match detailed.as_deref() {
        Some("mergeable") | Some("can_be_merged") => (Some(true), Some("clean".to_string())),
        Some("conflict") | Some("cannot_be_merged") => (Some(false), Some("dirty".to_string())),
        Some("draft_status") => (Some(false), Some("draft".to_string())),
        Some("need_rebase") => (Some(false), Some("behind".to_string())),
        Some("ci_still_running") | Some("ci_must_pass") => {
            (Some(false), Some("unstable".to_string()))
        }
        Some("not_approved") | Some("discussions_not_resolved") | Some("blocked_status") => {
            (Some(false), Some("blocked".to_string()))
        }
        _ => (None, Some("unknown".to_string())),
    }
}

fn parse_gitlab_mr_summary(val: &Value) -> PullRequestSummary {
    let number = val.get("iid").and_then(Value::as_u64).unwrap_or(0);
    let title = val
        .get("title")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let url = val
        .get("web_url")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let state = normalize_gitlab_mr_state(val.get("state").and_then(Value::as_str));
    let is_draft = val
        .get("draft")
        .or_else(|| val.get("work_in_progress"))
        .and_then(Value::as_bool)
        .unwrap_or_else(|| {
            let lower = title.to_ascii_lowercase();
            lower.starts_with("draft:") || lower.starts_with("wip:")
        });
    let head_branch = val
        .get("source_branch")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let base_branch = val
        .get("target_branch")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let author = parse_gitlab_actor(val.get("author"));
    let labels = parse_gitlab_labels(val.get("labels"));
    let requested_reviewers = val
        .get("reviewers")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|r| parse_gitlab_actor(Some(r)))
                .collect()
        })
        .unwrap_or_default();
    let checks_state = normalize_gitlab_pipeline_status(
        val.get("head_pipeline")
            .and_then(|p| p.get("status"))
            .and_then(Value::as_str),
    );
    let (mergeable, merge_state_status) = normalize_gitlab_merge_state(val, is_draft);
    let comment_count = val
        .get("user_notes_count")
        .and_then(Value::as_u64)
        .map(|n| n as usize);
    let created_at = val
        .get("created_at")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let updated_at = val
        .get("updated_at")
        .and_then(Value::as_str)
        .unwrap_or(&created_at)
        .to_string();

    PullRequestSummary {
        provider: SourceControlProviderKind::Gitlab,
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
        review_decision: None,
        requested_reviewers,
        is_authored_by_viewer: None,
        is_review_requested: None,
        comment_count,
        changed_files: None,
        additions: None,
        deletions: None,
        mergeable,
        merge_state_status,
        unresolved_thread_count: None,
        checks_passing_count: None,
        checks_failing_count: None,
        checks_pending_count: None,
        linked_session_count: None,
        head_repo_full_name: None,
        created_at,
        updated_at,
    }
}

fn count_diff_lines(diff: &str) -> (usize, usize) {
    let mut added = 0usize;
    let mut removed = 0usize;
    for line in diff.lines() {
        if line.starts_with("+++") || line.starts_with("---") || line.starts_with("@@") {
            continue;
        }
        if line.starts_with('+') {
            added += 1;
        } else if line.starts_with('-') {
            removed += 1;
        }
    }
    (added, removed)
}

fn parse_gitlab_issue_summary(val: &Value, viewer_login: Option<&str>) -> IssueSummary {
    let iid = val.get("iid").and_then(Value::as_u64).unwrap_or(0);
    let key = iid.to_string();
    let raw_state = val
        .get("state")
        .and_then(Value::as_str)
        .unwrap_or("opened");
    let (state, state_category) = if raw_state.eq_ignore_ascii_case("closed") {
        ("closed".to_string(), "closed".to_string())
    } else {
        ("open".to_string(), "open".to_string())
    };
    let author = parse_gitlab_actor(val.get("author"));
    let assignees: Vec<PullRequestActor> = val
        .get("assignees")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|a| parse_gitlab_actor(Some(a)))
                .collect()
        })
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
    let created_at = val
        .get("created_at")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let updated_at = val
        .get("updated_at")
        .and_then(Value::as_str)
        .unwrap_or(&created_at)
        .to_string();

    IssueSummary {
        provider: SourceControlProviderKind::Gitlab,
        display_key: format!("#{}", key),
        key,
        title: val
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        url: val
            .get("web_url")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        state,
        state_category,
        work_item_type: val
            .get("issue_type")
            .and_then(Value::as_str)
            .map(str::to_string),
        author,
        assignees,
        labels: parse_gitlab_labels(val.get("labels")),
        comment_count: val
            .get("user_notes_count")
            .and_then(Value::as_u64)
            .unwrap_or(0) as usize,
        is_assigned_to_viewer,
        is_authored_by_viewer,
        linked_session_count: None,
        created_at,
        updated_at,
    }
}

#[async_trait]
impl PullRequestProvider for GitLabClient {
    async fn list_pull_requests(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        filter: &PullRequestListFilter,
    ) -> Result<PullRequestPage, SourceControlError> {
        let proj = self.encoded_project(&target.repo_path)?;
        let per_page = filter.limit.unwrap_or(30).clamp(1, 100);
        let page_num = filter
            .cursor
            .as_deref()
            .and_then(|c| c.parse::<usize>().ok())
            .or(filter.page)
            .unwrap_or(1)
            .max(1);

        let gl_state = match filter
            .state
            .as_deref()
            .unwrap_or("open")
            .trim()
            .to_ascii_lowercase()
            .as_str()
        {
            "open" | "opened" => "opened",
            "merged" => "merged",
            "closed" => "closed",
            "all" => "all",
            _ => "opened",
        };

        let mut query_params: Vec<(String, String)> = vec![
            ("state".into(), gl_state.into()),
            ("per_page".into(), per_page.to_string()),
            ("page".into(), page_num.to_string()),
            ("order_by".into(), "updated_at".into()),
            ("sort".into(), "desc".into()),
        ];

        match filter.involvement.as_deref() {
            Some("authored") => query_params.push(("scope".into(), "created_by_me".into())),
            Some("review_requested") => {
                query_params.push(("scope".into(), "assigned_to_me".into()))
            }
            _ => query_params.push(("scope".into(), "all".into())),
        }

        if let Some(search) = filter
            .search
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            query_params.push(("search".into(), search.to_string()));
        }
        if let Some(head) = filter
            .head_branch
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            query_params.push(("source_branch".into(), head.to_string()));
        }

        let url = format!("{}/projects/{}/merge_requests", self.api_base(&target.host), proj);
        let req = self
            .request(reqwest::Method::GET, &url, cred)
            .query(&query_params);
        let (val, next_page, total_count) = self
            .send_json_with_headers(req, "GET merge_requests")
            .await?;

        let items: Vec<PullRequestSummary> = val
            .as_array()
            .map(|arr| arr.iter().map(parse_gitlab_mr_summary).collect())
            .unwrap_or_default();

        let has_more = next_page.is_some();
        Ok(PullRequestPage {
            items,
            has_more,
            next_cursor: next_page,
            total_count,
            capabilities: mr_capabilities(),
        })
    }

    async fn get_pull_request(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
    ) -> Result<PullRequestDetail, SourceControlError> {
        let proj = self.encoded_project(&target.repo_path)?;
        let base = self.api_base(&target.host);
        let mr_url = format!("{}/projects/{}/merge_requests/{}", base, proj, number);
        let mr_val = self
            .send_json(
                self.request(reqwest::Method::GET, &mr_url, cred),
                "GET merge_request",
            )
            .await?;

        let mut summary = parse_gitlab_mr_summary(&mr_val);
        let body = mr_val
            .get("description")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let head_sha = mr_val
            .get("sha")
            .or_else(|| mr_val.get("diff_refs").and_then(|d| d.get("head_sha")))
            .and_then(Value::as_str)
            .map(str::to_string);

        // Approvals (best-effort: CE/self-hosted or limited permissions may return 403/404)
        let approvals_url = format!("{}/approvals", mr_url);
        let mut reviewers: Vec<PullRequestReviewer> = Vec::new();
        let mut approved_logins = std::collections::HashSet::new();
        if let Ok(app_val) = self
            .send_json(
                self.request(reqwest::Method::GET, &approvals_url, cred),
                "GET mr approvals",
            )
            .await
        {
            if let Some(arr) = app_val.get("approved_by").and_then(Value::as_array) {
                for entry in arr {
                    let user_val = entry.get("user").unwrap_or(entry);
                    if let Some(actor) = parse_gitlab_actor(Some(user_val)) {
                        approved_logins.insert(actor.login.clone());
                        reviewers.push(PullRequestReviewer {
                            actor,
                            status: "approved".to_string(),
                        });
                    }
                }
            }
            if !approved_logins.is_empty() {
                summary.review_decision = Some("approved".to_string());
            }
        }
        for req_rev in &summary.requested_reviewers {
            if !approved_logins.contains(&req_rev.login) {
                reviewers.push(PullRequestReviewer {
                    actor: req_rev.clone(),
                    status: "pending".to_string(),
                });
            }
        }

        // Discussions / Notes
        let disc_url = format!("{}/discussions?per_page=100", mr_url);
        let mut comments = Vec::new();
        let mut unresolved_count = 0usize;
        if let Ok(disc_val) = self
            .send_json(
                self.request(reqwest::Method::GET, &disc_url, cred),
                "GET mr discussions",
            )
            .await
        {
            if let Some(discussions) = disc_val.as_array() {
                for disc in discussions {
                    let disc_id = disc
                        .get("id")
                        .and_then(Value::as_str)
                        .map(str::to_string);
                    let notes = disc
                        .get("notes")
                        .and_then(Value::as_array)
                        .cloned()
                        .unwrap_or_default();
                    let mut disc_has_unresolved = false;
                    for note in notes {
                        if note.get("system").and_then(Value::as_bool) == Some(true) {
                            continue;
                        }
                        let resolvable = note
                            .get("resolvable")
                            .and_then(Value::as_bool)
                            .unwrap_or(false);
                        let resolved = note.get("resolved").and_then(Value::as_bool);
                        if resolvable && resolved == Some(false) {
                            disc_has_unresolved = true;
                        }
                        let pos = note.get("position");
                        let file_path = pos
                            .and_then(|p| p.get("new_path").or_else(|| p.get("old_path")))
                            .and_then(Value::as_str)
                            .map(str::to_string);
                        let line = pos
                            .and_then(|p| p.get("new_line").or_else(|| p.get("old_line")))
                            .and_then(Value::as_u64);
                        let kind = if file_path.is_some() {
                            Some("review_comment".to_string())
                        } else {
                            Some("comment".to_string())
                        };
                        let created_at = note
                            .get("created_at")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string();
                        let updated_at = note
                            .get("updated_at")
                            .and_then(Value::as_str)
                            .unwrap_or(&created_at)
                            .to_string();
                        comments.push(PullRequestComment {
                            id: note
                                .get("id")
                                .and_then(Value::as_u64)
                                .map(|n| n.to_string())
                                .unwrap_or_default(),
                            thread_id: disc_id.clone(),
                            thread_node_id: disc_id.clone(),
                            author: parse_gitlab_actor(note.get("author")),
                            body: note
                                .get("body")
                                .and_then(Value::as_str)
                                .unwrap_or("")
                                .to_string(),
                            file_path,
                            line,
                            is_resolved: if resolvable { resolved } else { None },
                            is_outdated: None,
                            kind,
                            created_at,
                            updated_at,
                        });
                    }
                    if disc_has_unresolved {
                        unresolved_count += 1;
                    }
                }
            }
        }
        summary.unresolved_thread_count = Some(unresolved_count);

        // Pipelines / Checks
        let mut checks = Vec::new();
        if let Some(hp) = mr_val.get("head_pipeline").filter(|v| v.is_object()) {
            let raw_status = hp.get("status").and_then(Value::as_str);
            let mapped = normalize_gitlab_pipeline_status(raw_status)
                .unwrap_or_else(|| "neutral".to_string());
            checks.push(PullRequestCheck {
                name: format!(
                    "Pipeline #{}",
                    hp.get("id").and_then(Value::as_u64).unwrap_or(0)
                ),
                status: if mapped == "none" {
                    "neutral".to_string()
                } else {
                    mapped
                },
                detail: raw_status.map(str::to_string),
                url: hp.get("web_url").and_then(Value::as_str).map(str::to_string),
            });
        }

        let mergeable = summary.mergeable;
        let merge_state_status = summary.merge_state_status.clone();

        Ok(PullRequestDetail {
            summary,
            body,
            mergeable,
            merge_state_status,
            unresolved_thread_count: Some(unresolved_count),
            head_sha,
            reviewers,
            checks,
            comments,
            capabilities: mr_capabilities(),
        })
    }

    async fn get_pull_request_diff(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
    ) -> Result<Vec<FileChangeEntry>, SourceControlError> {
        let proj = self.encoded_project(&target.repo_path)?;
        let url = format!(
            "{}/projects/{}/merge_requests/{}/changes",
            self.api_base(&target.host),
            proj,
            number
        );
        let val = self
            .send_json(
                self.request(reqwest::Method::GET, &url, cred),
                "GET mr changes",
            )
            .await?;

        let raw_changes = val
            .get("changes")
            .and_then(Value::as_array)
            .or_else(|| val.as_array())
            .cloned()
            .unwrap_or_default();

        let mut changes = Vec::with_capacity(raw_changes.len());
        for entry in raw_changes {
            let new_path = entry
                .get("new_path")
                .and_then(Value::as_str)
                .unwrap_or("");
            let old_path = entry
                .get("old_path")
                .and_then(Value::as_str)
                .unwrap_or("");
            let path = if !new_path.is_empty() {
                new_path.to_string()
            } else {
                old_path.to_string()
            };
            let status = if entry.get("new_file").and_then(Value::as_bool) == Some(true) {
                "added".to_string()
            } else if entry.get("deleted_file").and_then(Value::as_bool) == Some(true) {
                "deleted".to_string()
            } else if entry.get("renamed_file").and_then(Value::as_bool) == Some(true) {
                "renamed".to_string()
            } else {
                "modified".to_string()
            };
            let diff = entry
                .get("diff")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let (added, removed) = count_diff_lines(&diff);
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

        Ok(changes)
    }

    async fn create_pull_request(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        input: &CreatePullRequestInput,
    ) -> Result<PullRequestSummary, SourceControlError> {
        let proj = self.encoded_project(&target.repo_path)?;
        let url = format!(
            "{}/projects/{}/merge_requests",
            self.api_base(&target.host),
            proj
        );
        let raw_title = input.title.trim();
        let effective_title = if input.is_draft == Some(true)
            && !raw_title.to_ascii_lowercase().starts_with("draft:")
        {
            format!("Draft: {}", raw_title)
        } else {
            raw_title.to_string()
        };
        let payload = json!({
            "title": effective_title,
            "description": input.body,
            "source_branch": input.head_branch.trim(),
            "target_branch": input.base_branch.trim(),
        });
        let val = self
            .send_json(
                self.request(reqwest::Method::POST, &url, cred).json(&payload),
                "POST merge_requests",
            )
            .await?;
        Ok(parse_gitlab_mr_summary(&val))
    }

    async fn comment_on_pull_request(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        body: &str,
        thread_id: Option<&str>,
    ) -> Result<PullRequestComment, SourceControlError> {
        let proj = self.encoded_project(&target.repo_path)?;
        let base = self.api_base(&target.host);
        let url = if let Some(disc_id) = thread_id.map(str::trim).filter(|s| !s.is_empty()) {
            format!(
                "{}/projects/{}/merge_requests/{}/discussions/{}/notes",
                base,
                proj,
                number,
                url_encode_segment(disc_id)
            )
        } else {
            format!(
                "{}/projects/{}/merge_requests/{}/notes",
                base, proj, number
            )
        };
        let payload = json!({ "body": body });
        let val = self
            .send_json(
                self.request(reqwest::Method::POST, &url, cred).json(&payload),
                "POST mr note",
            )
            .await?;
        let created_at = val
            .get("created_at")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let updated_at = val
            .get("updated_at")
            .and_then(Value::as_str)
            .unwrap_or(&created_at)
            .to_string();
        Ok(PullRequestComment {
            id: val
                .get("id")
                .and_then(Value::as_u64)
                .map(|n| n.to_string())
                .unwrap_or_default(),
            thread_id: thread_id.map(str::to_string),
            thread_node_id: thread_id.map(str::to_string),
            author: parse_gitlab_actor(val.get("author")),
            body: val
                .get("body")
                .and_then(Value::as_str)
                .unwrap_or(body)
                .to_string(),
            file_path: None,
            line: None,
            is_resolved: None,
            is_outdated: None,
            kind: Some("comment".to_string()),
            created_at,
            updated_at,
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
        let proj = self.encoded_project(&target.repo_path)?;
        let base = self.api_base(&target.host);
        let trimmed_body = body.map(str::trim).filter(|s| !s.is_empty());

        match verdict {
            ReviewVerdict::Approve => {
                let url = format!(
                    "{}/projects/{}/merge_requests/{}/approve",
                    base, proj, number
                );
                self.send_json(
                    self.request(reqwest::Method::POST, &url, cred),
                    "POST mr approve",
                )
                .await?;
                if let Some(note_body) = trimmed_body {
                    let _ = self
                        .comment_on_pull_request(target, cred, number, note_body, None)
                        .await?;
                }
            }
            ReviewVerdict::RequestChanges => {
                // Best-effort unapprove (GitLab returns 404 if user hadn't previously approved)
                let unapprove_url = format!(
                    "{}/projects/{}/merge_requests/{}/unapprove",
                    base, proj, number
                );
                let _ = self
                    .send_json(
                        self.request(reqwest::Method::POST, &unapprove_url, cred),
                        "POST mr unapprove",
                    )
                    .await;
                let note_body = trimmed_body.unwrap_or("Changes requested.");
                self.comment_on_pull_request(target, cred, number, note_body, None)
                    .await?;
            }
            ReviewVerdict::Comment => {
                let note_body = trimmed_body.ok_or_else(|| {
                    SourceControlError::invalid_config("Comment review requires a non-empty body.")
                })?;
                self.comment_on_pull_request(target, cred, number, note_body, None)
                    .await?;
            }
        }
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
        let proj = self.encoded_project(&target.repo_path)?;
        let base = self.api_base(&target.host);

        if method == MergeMethod::Rebase {
            let rebase_url = format!(
                "{}/projects/{}/merge_requests/{}/rebase",
                base, proj, number
            );
            let _ = self
                .send_json(
                    self.request(reqwest::Method::PUT, &rebase_url, cred),
                    "PUT mr rebase",
                )
                .await;
        }

        let merge_url = format!(
            "{}/projects/{}/merge_requests/{}/merge",
            base, proj, number
        );
        let mut payload = serde_json::Map::new();
        if method == MergeMethod::Squash {
            payload.insert("squash".into(), Value::Bool(true));
        }
        if let Some(title) = commit_title.map(str::trim).filter(|s| !s.is_empty()) {
            if method == MergeMethod::Squash {
                payload.insert("squash_commit_message".into(), Value::String(title.to_string()));
            } else {
                payload.insert("merge_commit_message".into(), Value::String(title.to_string()));
            }
        }
        self.send_json(
            self.request(reqwest::Method::PUT, &merge_url, cred)
                .json(&Value::Object(payload)),
            "PUT mr merge",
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
        let proj = self.encoded_project(&target.repo_path)?;
        let url = format!(
            "{}/projects/{}/merge_requests/{}",
            self.api_base(&target.host),
            proj,
            number
        );
        let state_event = match state.trim().to_ascii_lowercase().as_str() {
            "closed" | "close" => "close",
            "open" | "opened" | "reopen" => "reopen",
            other => {
                return Err(SourceControlError::invalid_config(format!(
                    "Unsupported GitLab MR state '{}'",
                    other
                )))
            }
        };
        let payload = json!({ "state_event": state_event });
        let val = self
            .send_json(
                self.request(reqwest::Method::PUT, &url, cred).json(&payload),
                "PUT mr state",
            )
            .await?;
        Ok(parse_gitlab_mr_summary(&val))
    }

    async fn set_pull_request_draft(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        is_draft: bool,
    ) -> Result<PullRequestSummary, SourceControlError> {
        let proj = self.encoded_project(&target.repo_path)?;
        let url = format!(
            "{}/projects/{}/merge_requests/{}",
            self.api_base(&target.host),
            proj,
            number
        );
        let current = self
            .send_json(
                self.request(reqwest::Method::GET, &url, cred),
                "GET mr for draft toggle",
            )
            .await?;
        let raw_title = current
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        let stripped = raw_title
            .strip_prefix("Draft:")
            .or_else(|| raw_title.strip_prefix("draft:"))
            .or_else(|| raw_title.strip_prefix("WIP:"))
            .or_else(|| raw_title.strip_prefix("wip:"))
            .map(str::trim)
            .unwrap_or(raw_title);
        let next_title = if is_draft {
            format!("Draft: {}", stripped)
        } else {
            stripped.to_string()
        };
        let payload = json!({ "title": next_title });
        let val = self
            .send_json(
                self.request(reqwest::Method::PUT, &url, cred).json(&payload),
                "PUT mr draft",
            )
            .await?;
        Ok(parse_gitlab_mr_summary(&val))
    }

    async fn resolve_pull_request_thread(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        thread_id: &str,
        resolved: bool,
    ) -> Result<(), SourceControlError> {
        let proj = self.encoded_project(&target.repo_path)?;
        let url = format!(
            "{}/projects/{}/merge_requests/{}/discussions/{}",
            self.api_base(&target.host),
            proj,
            number,
            url_encode_segment(thread_id.trim())
        );
        let payload = json!({ "resolved": resolved });
        self.send_json(
            self.request(reqwest::Method::PUT, &url, cred).json(&payload),
            "PUT mr discussion resolve",
        )
        .await?;
        Ok(())
    }

    async fn get_pull_request_check_feedback(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
    ) -> Result<PullRequestCheckFeedback, SourceControlError> {
        let proj = self.encoded_project(&target.repo_path)?;
        let base = self.api_base(&target.host);
        let mr_url = format!("{}/projects/{}/merge_requests/{}", base, proj, number);
        let mr_val = self
            .send_json(
                self.request(reqwest::Method::GET, &mr_url, cred),
                "GET merge_request for check feedback",
            )
            .await?;

        let pr_title = mr_val
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let pr_url = mr_val
            .get("web_url")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let head_branch = mr_val
            .get("source_branch")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let head_sha = mr_val
            .get("sha")
            .or_else(|| mr_val.get("diff_refs").and_then(|d| d.get("head_sha")))
            .and_then(Value::as_str)
            .map(str::to_string);

        let mut total_checks = 0usize;
        let mut failing_checks: Vec<PullRequestCheckFailure> = Vec::new();

        if let Some(hp) = mr_val.get("head_pipeline").filter(|v| v.is_object()) {
            let pipeline_id = hp.get("id").and_then(Value::as_u64);
            let pipeline_status = hp
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let pipeline_web_url = hp
                .get("web_url")
                .and_then(Value::as_str)
                .map(str::to_string);

            if let Some(pid) = pipeline_id {
                let jobs_url = format!(
                    "{}/projects/{}/pipelines/{}/jobs?per_page=100",
                    base, proj, pid
                );
                if let Ok(Value::Array(jobs)) = self
                    .send_json(
                        self.request(reqwest::Method::GET, &jobs_url, cred),
                        "GET pipeline jobs",
                    )
                    .await
                {
                    let mut log_fetches_remaining = 5usize;
                    for job in jobs {
                        total_checks += 1;
                        let job_status = job
                            .get("status")
                            .and_then(Value::as_str)
                            .unwrap_or_default()
                            .to_ascii_lowercase();
                        let allow_failure = job
                            .get("allow_failure")
                            .and_then(Value::as_bool)
                            .unwrap_or(false);
                        if allow_failure
                            || !matches!(job_status.as_str(), "failed" | "canceled" | "cancelled")
                        {
                            continue;
                        }

                        let job_name = job
                            .get("name")
                            .and_then(Value::as_str)
                            .unwrap_or("Job")
                            .to_string();
                        let stage = job.get("stage").and_then(Value::as_str);
                        let failure_reason = job.get("failure_reason").and_then(Value::as_str);
                        let summary = match (stage, failure_reason) {
                            (Some(st), Some(reason)) if !reason.is_empty() => {
                                Some(format!("Stage '{}': {}", st, reason))
                            }
                            (Some(st), _) => Some(format!("Stage '{}': {}", st, job_status)),
                            (None, Some(reason)) if !reason.is_empty() => {
                                Some(reason.to_string())
                            }
                            _ => Some(job_status.clone()),
                        };

                        let mut log_excerpt = None;
                        if let Some(job_id) = job.get("id").and_then(Value::as_u64) {
                            if log_fetches_remaining > 0 {
                                log_fetches_remaining -= 1;
                                let trace_url = format!(
                                    "{}/projects/{}/jobs/{}/trace",
                                    base, proj, job_id
                                );
                                if let Ok(resp) = apply_auth(
                                    self.http.request(reqwest::Method::GET, &trace_url),
                                    cred,
                                )
                                .header("Accept", "text/plain")
                                .send()
                                .await
                                {
                                    if resp.status().is_success() {
                                        if let Ok(text) = resp.text().await {
                                            let excerpt = truncate_log_tail(&text, 8_000, 120);
                                            if !excerpt.is_empty() {
                                                log_excerpt = Some(excerpt);
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        failing_checks.push(PullRequestCheckFailure {
                            name: job_name,
                            status: "failing".to_string(),
                            conclusion: Some(job_status),
                            summary,
                            log_excerpt,
                            url: job
                                .get("web_url")
                                .and_then(Value::as_str)
                                .map(str::to_string)
                                .or_else(|| pipeline_web_url.clone()),
                        });
                    }
                }
            }

            if failing_checks.is_empty()
                && normalize_gitlab_pipeline_status(Some(pipeline_status)).as_deref()
                    == Some("failing")
            {
                if total_checks == 0 {
                    total_checks = 1;
                }
                failing_checks.push(PullRequestCheckFailure {
                    name: format!("Pipeline #{}", pipeline_id.unwrap_or(0)),
                    status: "failing".to_string(),
                    conclusion: Some(pipeline_status.to_string()),
                    summary: Some(format!("GitLab pipeline {}", pipeline_status)),
                    log_excerpt: None,
                    url: pipeline_web_url,
                });
            }
        }

        Ok(PullRequestCheckFeedback {
            pr_number: number,
            pr_title,
            pr_url,
            head_branch,
            head_sha,
            total_checks,
            failing_count: failing_checks.len(),
            failing_checks,
        })
    }
}

#[async_trait]
impl IssueTracker for GitLabClient {
    async fn list_issues(
        &self,
        scope: &IssueScope,
        cred: &ResolvedCredential,
        filter: &IssueListFilter,
    ) -> Result<IssuePage, SourceControlError> {
        let proj = self.encoded_project(&scope.scope)?;
        let per_page = filter.limit.unwrap_or(30).clamp(1, 100);
        let page_num = filter.page.unwrap_or(1).max(1);
        let gl_state = match filter
            .state
            .as_deref()
            .unwrap_or("open")
            .trim()
            .to_ascii_lowercase()
            .as_str()
        {
            "open" | "opened" => "opened",
            "closed" => "closed",
            "all" => "all",
            _ => "opened",
        };

        let mut query_params: Vec<(String, String)> = vec![
            ("state".into(), gl_state.into()),
            ("per_page".into(), per_page.to_string()),
            ("page".into(), page_num.to_string()),
            ("order_by".into(), "updated_at".into()),
            ("sort".into(), "desc".into()),
        ];

        match filter.involvement.as_deref() {
            Some("authored") => query_params.push(("scope".into(), "created_by_me".into())),
            Some("assigned") => query_params.push(("scope".into(), "assigned_to_me".into())),
            _ => query_params.push(("scope".into(), "all".into())),
        }

        if let Some(search) = filter
            .search
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            query_params.push(("search".into(), search.to_string()));
        }
        if let Some(labels) = &filter.labels {
            let joined: Vec<&str> = labels
                .iter()
                .map(String::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .collect();
            if !joined.is_empty() {
                query_params.push(("labels".into(), joined.join(",")));
            }
        }

        let url = format!("{}/projects/{}/issues", self.api_base(&scope.host), proj);
        let req = self
            .request(reqwest::Method::GET, &url, cred)
            .query(&query_params);
        let (list_res, viewer_res) = tokio::join!(
            self.send_json_with_headers(req, "GET issues"),
            self.probe_viewer(&scope.host, cred),
        );
        let (val, next_page, _) = list_res?;
        let viewer_login = viewer_res.ok();

        let items: Vec<IssueSummary> = val
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|item| parse_gitlab_issue_summary(item, viewer_login.as_deref()))
                    .collect()
            })
            .unwrap_or_default();

        Ok(IssuePage {
            items,
            has_more: next_page.is_some(),
            capabilities: issue_capabilities(),
        })
    }

    async fn get_issue(
        &self,
        scope: &IssueScope,
        cred: &ResolvedCredential,
        key: &str,
    ) -> Result<IssueDetail, SourceControlError> {
        let proj = self.encoded_project(&scope.scope)?;
        let iid = key.trim().trim_start_matches('#');
        let base = self.api_base(&scope.host);
        let issue_url = format!("{}/projects/{}/issues/{}", base, proj, url_encode_segment(iid));
        let (issue_res, viewer_res) = tokio::join!(
            self.send_json(
                self.request(reqwest::Method::GET, &issue_url, cred),
                "GET issue",
            ),
            self.probe_viewer(&scope.host, cred),
        );
        let val = issue_res?;
        let viewer_login = viewer_res.ok();

        let summary = parse_gitlab_issue_summary(&val, viewer_login.as_deref());
        let body = val
            .get("description")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();

        // Comments (notes)
        let notes_url = format!("{}/notes?per_page=100", issue_url);
        let mut comments = Vec::new();
        if let Ok(notes_val) = self
            .send_json(
                self.request(reqwest::Method::GET, &notes_url, cred),
                "GET issue notes",
            )
            .await
        {
            if let Some(arr) = notes_val.as_array() {
                for note in arr {
                    if note.get("system").and_then(Value::as_bool) == Some(true) {
                        continue;
                    }
                    let created_at = note
                        .get("created_at")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    let updated_at = note
                        .get("updated_at")
                        .and_then(Value::as_str)
                        .unwrap_or(&created_at)
                        .to_string();
                    comments.push(IssueComment {
                        id: note
                            .get("id")
                            .and_then(Value::as_u64)
                            .map(|n| n.to_string())
                            .unwrap_or_default(),
                        author: parse_gitlab_actor(note.get("author")),
                        body: note
                            .get("body")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string(),
                        created_at,
                        updated_at,
                    });
                }
            }
        }

        // Related merge requests
        let related_url = format!("{}/related_merge_requests", issue_url);
        let mut linked_pull_requests = Vec::new();
        if let Ok(rel_val) = self
            .send_json(
                self.request(reqwest::Method::GET, &related_url, cred),
                "GET issue related MRs",
            )
            .await
        {
            if let Some(arr) = rel_val.as_array() {
                for mr in arr {
                    if let Some(num) = mr.get("iid").and_then(Value::as_u64) {
                        linked_pull_requests.push(IssueLinkedPullRequest {
                            number: num,
                            title: mr.get("title").and_then(Value::as_str).map(str::to_string),
                            url: mr
                                .get("web_url")
                                .and_then(Value::as_str)
                                .unwrap_or("")
                                .to_string(),
                            state: mr
                                .get("state")
                                .and_then(Value::as_str)
                                .map(|s| normalize_gitlab_mr_state(Some(s))),
                        });
                    }
                }
            }
        }

        let states = vec![
            IssueStateOption {
                name: "open".to_string(),
                category: "open".to_string(),
            },
            IssueStateOption {
                name: "closed".to_string(),
                category: "closed".to_string(),
            },
        ];

        Ok(IssueDetail {
            summary,
            body,
            states,
            comments,
            linked_pull_requests,
            capabilities: issue_capabilities(),
        })
    }

    async fn create_issue(
        &self,
        scope: &IssueScope,
        cred: &ResolvedCredential,
        input: &CreateIssueInput,
    ) -> Result<IssueSummary, SourceControlError> {
        let proj = self.encoded_project(&scope.scope)?;
        let url = format!("{}/projects/{}/issues", self.api_base(&scope.host), proj);
        let mut payload = serde_json::Map::new();
        payload.insert("title".into(), Value::String(input.title.trim().to_string()));
        payload.insert("description".into(), Value::String(input.body.clone()));
        if let Some(labels) = &input.labels {
            let joined: Vec<&str> = labels
                .iter()
                .map(String::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .collect();
            if !joined.is_empty() {
                payload.insert("labels".into(), Value::String(joined.join(",")));
            }
        }
        let val = self
            .send_json(
                self.request(reqwest::Method::POST, &url, cred)
                    .json(&Value::Object(payload)),
                "POST issue",
            )
            .await?;
        let mut summary = parse_gitlab_issue_summary(&val, None);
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
        let proj = self.encoded_project(&scope.scope)?;
        let iid = key.trim().trim_start_matches('#');
        let url = format!(
            "{}/projects/{}/issues/{}/notes",
            self.api_base(&scope.host),
            proj,
            url_encode_segment(iid)
        );
        let payload = json!({ "body": body });
        let val = self
            .send_json(
                self.request(reqwest::Method::POST, &url, cred).json(&payload),
                "POST issue note",
            )
            .await?;
        let created_at = val
            .get("created_at")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let updated_at = val
            .get("updated_at")
            .and_then(Value::as_str)
            .unwrap_or(&created_at)
            .to_string();
        Ok(IssueComment {
            id: val
                .get("id")
                .and_then(Value::as_u64)
                .map(|n| n.to_string())
                .unwrap_or_default(),
            author: parse_gitlab_actor(val.get("author")),
            body: val
                .get("body")
                .and_then(Value::as_str)
                .unwrap_or(body)
                .to_string(),
            created_at,
            updated_at,
        })
    }

    async fn update_issue_state(
        &self,
        scope: &IssueScope,
        cred: &ResolvedCredential,
        key: &str,
        state: &str,
    ) -> Result<(), SourceControlError> {
        let proj = self.encoded_project(&scope.scope)?;
        let iid = key.trim().trim_start_matches('#');
        let url = format!(
            "{}/projects/{}/issues/{}",
            self.api_base(&scope.host),
            proj,
            url_encode_segment(iid)
        );
        let state_event = match state.trim().to_ascii_lowercase().as_str() {
            "closed" | "close" => "close",
            "open" | "opened" | "reopen" => "reopen",
            other => {
                return Err(SourceControlError::invalid_config(format!(
                    "Unsupported GitLab issue state '{}'",
                    other
                )))
            }
        };
        let payload = json!({ "state_event": state_event });
        self.send_json(
            self.request(reqwest::Method::PUT, &url, cred).json(&payload),
            "PUT issue state",
        )
        .await?;
        Ok(())
    }
}
