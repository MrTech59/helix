use async_trait::async_trait;
use reqwest::StatusCode;
use serde_json::{json, Value};

use crate::service::FileChangeEntry;

use super::credentials::{apply_auth, ResolvedCredential};
use super::remote::{normalize_host, parse_github_repo_path, url_encode_segment};
use super::{
    CreateIssueInput, CreatePullRequestInput, IssueCapabilities, IssueComment, IssueDetail,
    IssueListFilter, IssuePage, IssueScope, IssueStateOption, IssueSummary, IssueTracker,
    MergeMethod, PullRequestActor, PullRequestCapabilities, PullRequestCheck, PullRequestComment,
    PullRequestDetail, PullRequestLabel, PullRequestListFilter, PullRequestPage,
    PullRequestProvider, PullRequestReviewer, PullRequestSummary, RepoTarget, ReviewVerdict,
    SourceControlError, SourceControlProviderKind,
};

pub struct GitHubClient {
    http: reqwest::Client,
    api_base_override: Option<String>,
}

impl GitHubClient {
    pub fn new(http: reqwest::Client, api_base_override: Option<String>) -> Self {
        Self {
            http,
            api_base_override,
        }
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
        let resp = req
            .send()
            .await
            .map_err(|e| SourceControlError::network(format!("GitHub {} failed: {}", context, e)))?;
        let status = resp.status();
        let retry_after = resp
            .headers()
            .get("retry-after")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<u64>().ok());
        let rate_remaining = resp
            .headers()
            .get("x-ratelimit-remaining")
            .and_then(|v| v.to_str().ok())
            .map(str::to_string);
        let body_text = resp.text().await.unwrap_or_default();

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
                if rate_remaining.as_deref() == Some("0")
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
    }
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
        created_at,
        updated_at,
    })
}

fn parse_issue_summary(item: &Value) -> Option<IssueSummary> {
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
    let assignees = item
        .get("assignees")
        .and_then(Value::as_array)
        .map(|arr| arr.iter().filter_map(|v| parse_actor(Some(v))).collect())
        .unwrap_or_default();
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
        author: parse_actor(item.get("user")),
        assignees,
        labels: parse_labels(item.get("labels")),
        comment_count,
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

        // Resolve viewer login only if involvement filter is active
        let viewer_login = match filter.involvement.as_deref() {
            Some("authored") | Some("review_requested") => {
                self.probe_viewer(&target.host, cred).await.ok()
            }
            _ => None,
        };

        let mut items = Vec::new();
        for raw in &raw_items {
            let Some(summary) = parse_pr_summary(raw) else {
                continue;
            };
            if want_merged_only && summary.state != "merged" {
                continue;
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
                        let requested = raw
                            .get("requested_reviewers")
                            .and_then(Value::as_array)
                            .map(|arr| {
                                arr.iter().any(|r| {
                                    r.get("login")
                                        .and_then(Value::as_str)
                                        .map(|l| l.eq_ignore_ascii_case(viewer))
                                        .unwrap_or(false)
                                })
                            })
                            .unwrap_or(false);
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

        let (issue_comments_res, review_comments_res, reviews_res) =
            tokio::join!(issue_comments_fut, review_comments_fut, reviews_fut);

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
                    author: parse_actor(c.get("user")),
                    body: c
                        .get("body")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                    file_path: None,
                    line: None,
                    is_resolved: None,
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
                comments.push(PullRequestComment {
                    id: id_str,
                    thread_id,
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
                    is_resolved: None,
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
        if let Some(req_arr) = pr_val.get("requested_reviewers").and_then(Value::as_array) {
            for r in req_arr {
                if let Some(actor) = parse_actor(Some(r)) {
                    reviewer_map.insert(
                        actor.login.to_ascii_lowercase(),
                        PullRequestReviewer {
                            actor,
                            status: "pending".to_string(),
                        },
                    );
                }
            }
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
                reviewer_map.insert(
                    actor.login.to_ascii_lowercase(),
                    PullRequestReviewer {
                        actor,
                        status: status.to_string(),
                    },
                );
            }
        }
        let reviewers: Vec<PullRequestReviewer> = reviewer_map.into_values().collect();
        if reviewers.iter().any(|r| r.status == "changes_requested") {
            summary.review_decision = Some("changes_requested".to_string());
        } else if reviewers.iter().any(|r| r.status == "approved") {
            summary.review_decision = Some("approved".to_string());
        } else if !reviewers.is_empty() {
            summary.review_decision = Some("pending".to_string());
        }

        // Fetch check runs for head_sha
        let mut checks = Vec::new();
        if let Some(sha) = &head_sha {
            let checks_url = format!(
                "{}/repos/{}/{}/commits/{}/check-runs?per_page=50",
                base, owner_enc, repo_enc, sha
            );
            if let Ok(val) = self
                .send_json(
                    self.request(reqwest::Method::GET, &checks_url, cred),
                    "list check runs",
                )
                .await
            {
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
        }
        summary.checks_state = aggregate_checks_state(&checks);

        Ok(PullRequestDetail {
            summary,
            body,
            mergeable,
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
            author: parse_actor(val.get("user")),
            body: val
                .get("body")
                .and_then(Value::as_str)
                .unwrap_or(body)
                .to_string(),
            file_path: val.get("path").and_then(Value::as_str).map(str::to_string),
            line: val.get("line").and_then(Value::as_u64),
            is_resolved: None,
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

        if let Some(inv) = filter.involvement.as_deref() {
            if inv == "assigned" || inv == "authored" {
                if let Ok(viewer) = self.probe_viewer(&scope.host, cred).await {
                    let param = if inv == "assigned" { "assignee" } else { "creator" };
                    url.push_str(&format!("&{}={}", param, url_encode_segment(&viewer)));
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
            let Some(summary) = parse_issue_summary(raw) else {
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

        let (issue_res, comments_res) = tokio::join!(
            self.send_json(
                self.request(reqwest::Method::GET, &issue_url, cred),
                "get issue"
            ),
            self.send_json(
                self.request(reqwest::Method::GET, &comments_url, cred),
                "list issue comments"
            )
        );

        let issue_val = issue_res?;
        let summary = parse_issue_summary(&issue_val)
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
        parse_issue_summary(&val)
            .ok_or_else(|| SourceControlError::internal("GitHub create issue response missing fields"))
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
