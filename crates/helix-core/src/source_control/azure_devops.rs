use std::sync::Arc;

use async_trait::async_trait;
use reqwest::StatusCode;
use serde_json::{json, Value};

use crate::service::FileChangeEntry;

use super::credentials::{apply_auth, ResolvedCredential};
use super::http_resilience::HttpResilience;
use super::remote::{
    normalize_host, parse_azure_issue_scope, parse_azure_repo_path, url_encode_segment,
};
use super::{
    truncate_log_tail, CreateIssueInput, CreatePullRequestInput, IssueCapabilities, IssueComment,
    IssueDetail, IssueLinkedPullRequest, IssueListFilter, IssuePage, IssueScope, IssueStateOption,
    IssueSummary, IssueTracker, MergeMethod, PullRequestActor, PullRequestCapabilities,
    PullRequestCheck, PullRequestCheckFailure, PullRequestCheckFeedback, PullRequestComment,
    PullRequestDetail, PullRequestLabel, PullRequestListFilter, PullRequestPage,
    PullRequestProvider, PullRequestReviewer, PullRequestSummary, RepoTarget, ReviewVerdict,
    SourceControlError, SourceControlProviderKind,
};

const API_VERSION: &str = "7.1";
const CONNECTION_DATA_API_VERSION: &str = "7.1-preview";
const MAX_DIFF_BLOB_FILES: usize = 50;
const MAX_DIFF_BLOB_BYTES: usize = 256 * 1024;

#[derive(Clone)]
pub struct AzureDevOpsClient {
    http: reqwest::Client,
    api_base_override: Option<String>,
    resilience: Arc<HttpResilience>,
}

#[derive(Debug, Clone)]
struct AdoViewerIdentity {
    id: String,
    display_name: Option<String>,
    unique_name: Option<String>,
}

impl AdoViewerIdentity {
    fn matches_actor(&self, actor_val: Option<&Value>) -> bool {
        let Some(val) = actor_val else {
            return false;
        };
        if let Some(raw) = val.as_str() {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                return false;
            }
            if let Some(u) = self.unique_name.as_deref().filter(|s| !s.is_empty()) {
                if trimmed.eq_ignore_ascii_case(u)
                    || trimmed
                        .to_ascii_lowercase()
                        .contains(&format!("<{}>", u.to_ascii_lowercase()))
                {
                    return true;
                }
            }
            if let Some(d) = self.display_name.as_deref().filter(|s| !s.is_empty()) {
                if trimmed.eq_ignore_ascii_case(d) {
                    return true;
                }
            }
            return false;
        }
        let Some(obj) = val.as_object() else {
            return false;
        };
        if let Some(id) = obj.get("id").and_then(Value::as_str) {
            if !self.id.is_empty() && id.eq_ignore_ascii_case(&self.id) {
                return true;
            }
        }
        if let (Some(u1), Some(u2)) = (
            self.unique_name.as_deref(),
            obj.get("uniqueName").and_then(Value::as_str),
        ) {
            if !u1.is_empty() && u1.eq_ignore_ascii_case(u2) {
                return true;
            }
        }
        if let (Some(d1), Some(d2)) = (
            self.display_name.as_deref(),
            obj.get("displayName").and_then(Value::as_str),
        ) {
            if !d1.is_empty() && d1.eq_ignore_ascii_case(d2) {
                return true;
            }
        }
        false
    }
}

impl AzureDevOpsClient {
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

    fn org_base(&self, default_base: &str) -> String {
        if let Some(override_base) = &self.api_base_override {
            override_base.trim_end_matches('/').to_string()
        } else {
            default_base.trim_end_matches('/').to_string()
        }
    }

    fn request(
        &self,
        method: reqwest::Method,
        url: &str,
        cred: &ResolvedCredential,
    ) -> reqwest::RequestBuilder {
        apply_auth(self.http.request(method, url), cred).header("Accept", "application/json")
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
                SourceControlProviderKind::AzureDevops,
                None,
                req,
                context,
            )
            .await?;
        let status = resp.status;
        let retry_after = resp.retry_after_secs;
        let body_text = resp.body_text;

        if status.is_success() {
            if body_text.trim().is_empty() {
                return Ok(Value::Null);
            }
            // ADO sometimes returns an HTML sign-in redirect with 203 Non-Authoritative Information
            if status == StatusCode::NON_AUTHORITATIVE_INFORMATION
                || body_text.trim_start().starts_with("<!DOCTYPE")
                || body_text.trim_start().starts_with("<html")
            {
                return Err(SourceControlError::unauthenticated(format!(
                    "Azure DevOps returned an HTML sign-in page ({}). Check your PAT or `az login` session.",
                    context
                )));
            }
            return serde_json::from_str(&body_text).map_err(|e| {
                SourceControlError::internal(format!(
                    "Invalid JSON from Azure DevOps {}: {}",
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
                "Azure DevOps authentication failed ({}): {}",
                context, api_msg
            ))),
            StatusCode::FORBIDDEN => Err(SourceControlError::forbidden(format!(
                "Azure DevOps access denied ({}): {}",
                context, api_msg
            ))),
            StatusCode::TOO_MANY_REQUESTS => Err(SourceControlError::rate_limited(
                format!("Azure DevOps rate limit exceeded: {}", api_msg),
                retry_after,
            )),
            StatusCode::NOT_FOUND => Err(SourceControlError::not_found(format!(
                "Azure DevOps resource not found ({}): {}",
                context, api_msg
            ))),
            _ => Err(SourceControlError::internal(format!(
                "Azure DevOps {} error ({}): {}",
                context,
                status.as_u16(),
                api_msg
            ))),
        }
    }

    pub async fn probe_viewer(
        &self,
        host: &str,
        organization_hint: Option<&str>,
        cred: &ResolvedCredential,
    ) -> Result<String, SourceControlError> {
        let url = if let Some(override_base) = &self.api_base_override {
            format!(
                "{}/_apis/connectionData?api-version={}",
                override_base.trim_end_matches('/'),
                CONNECTION_DATA_API_VERSION
            )
        } else {
            let norm = normalize_host(host);
            if norm.ends_with(".visualstudio.com") && norm != "app.vssps.visualstudio.com" {
                format!(
                    "https://{}/_apis/connectionData?api-version={}",
                    norm, CONNECTION_DATA_API_VERSION
                )
            } else if let Some(org) = organization_hint.map(str::trim).filter(|s| !s.is_empty()) {
                format!(
                    "https://{}/{}/_apis/connectionData?api-version={}",
                    norm,
                    url_encode_segment(org),
                    CONNECTION_DATA_API_VERSION
                )
            } else {
                // Global VSSPS profile endpoint works for dev.azure.com without knowing org name
                "https://app.vssps.visualstudio.com/_apis/profile/profiles/me?api-version=7.1"
                    .to_string()
            }
        };

        let val = self
            .send_json(
                self.request(reqwest::Method::GET, &url, cred),
                "probe connection",
            )
            .await?;

        let name = val
            .pointer("/authenticatedUser/providerDisplayName")
            .and_then(Value::as_str)
            .or_else(|| val.get("displayName").and_then(Value::as_str))
            .or_else(|| val.get("emailAddress").and_then(Value::as_str))
            .unwrap_or("Azure DevOps User");
        Ok(name.to_string())
    }

    async fn current_user_identity(
        &self,
        org_base: &str,
        cred: &ResolvedCredential,
    ) -> Result<AdoViewerIdentity, SourceControlError> {
        let url = format!(
            "{}/_apis/connectionData?api-version={}",
            org_base, CONNECTION_DATA_API_VERSION
        );
        let val = self
            .send_json(
                self.request(reqwest::Method::GET, &url, cred),
                "get connectionData",
            )
            .await?;
        let id = val
            .pointer("/authenticatedUser/id")
            .and_then(Value::as_str)
            .map(str::to_string)
            .ok_or_else(|| {
                SourceControlError::internal("Azure DevOps connectionData missing authenticatedUser.id")
            })?;
        let display_name = val
            .pointer("/authenticatedUser/providerDisplayName")
            .and_then(Value::as_str)
            .or_else(|| {
                val.pointer("/authenticatedUser/customDisplayName")
                    .and_then(Value::as_str)
            })
            .map(str::to_string);
        let unique_name = val
            .pointer("/authenticatedUser/properties/Account/$value")
            .and_then(Value::as_str)
            .or_else(|| {
                val.pointer("/authenticatedUser/uniqueName")
                    .and_then(Value::as_str)
            })
            .map(str::to_string);
        Ok(AdoViewerIdentity {
            id,
            display_name,
            unique_name,
        })
    }

    async fn current_user_id(
        &self,
        org_base: &str,
        cred: &ResolvedCredential,
    ) -> Result<String, SourceControlError> {
        Ok(self.current_user_identity(org_base, cred).await?.id)
    }

    async fn fetch_blob_text(
        &self,
        org_base: &str,
        proj_enc: &str,
        repo_enc: &str,
        object_id: &str,
        cred: &ResolvedCredential,
    ) -> BlobFetch {
        let url = format!(
            "{}/{}/_apis/git/repositories/{}/blobs/{}?$format=text&api-version={}",
            org_base,
            proj_enc,
            repo_enc,
            url_encode_segment(object_id),
            API_VERSION
        );
        let req = apply_auth(self.http.request(reqwest::Method::GET, &url), cred)
            .header("Accept", "text/plain");
        let Ok(resp) = req.send().await else {
            return BlobFetch::Unavailable;
        };
        if !resp.status().is_success() {
            return BlobFetch::Unavailable;
        }
        if let Some(len) = resp.content_length() {
            if len as usize > MAX_DIFF_BLOB_BYTES {
                return BlobFetch::TooLarge;
            }
        }
        let Ok(bytes) = resp.bytes().await else {
            return BlobFetch::Unavailable;
        };
        if bytes.len() > MAX_DIFF_BLOB_BYTES {
            return BlobFetch::TooLarge;
        }
        if bytes.contains(&0) {
            return BlobFetch::Binary;
        }
        BlobFetch::Text(String::from_utf8_lossy(&bytes).into_owned())
    }
}

enum BlobFetch {
    Text(String),
    Binary,
    TooLarge,
    Unavailable,
}

#[derive(Clone, Copy)]
enum DiffOp<'a> {
    Keep(&'a str),
    Delete(&'a str),
    Insert(&'a str),
}

fn compute_unified_diff(old_text: &str, new_text: &str) -> (usize, usize, String) {
    let old_lines: Vec<&str> = if old_text.is_empty() {
        Vec::new()
    } else {
        old_text.lines().collect()
    };
    let new_lines: Vec<&str> = if new_text.is_empty() {
        Vec::new()
    } else {
        new_text.lines().collect()
    };

    if old_lines.is_empty() && new_lines.is_empty() {
        return (0, 0, String::new());
    }
    if old_lines.is_empty() {
        let added = new_lines.len();
        let mut out = format!("@@ -0,0 +1,{} @@\n", added);
        for line in &new_lines {
            out.push('+');
            out.push_str(line);
            out.push('\n');
        }
        return (added, 0, out);
    }
    if new_lines.is_empty() {
        let removed = old_lines.len();
        let mut out = format!("@@ -1,{} +0,0 @@\n", removed);
        for line in &old_lines {
            out.push('-');
            out.push_str(line);
            out.push('\n');
        }
        return (0, removed, out);
    }

    let mut prefix = 0usize;
    while prefix < old_lines.len()
        && prefix < new_lines.len()
        && old_lines[prefix] == new_lines[prefix]
    {
        prefix += 1;
    }
    if prefix == old_lines.len() && prefix == new_lines.len() {
        return (0, 0, String::new());
    }

    let mut suffix = 0usize;
    while suffix < (old_lines.len() - prefix)
        && suffix < (new_lines.len() - prefix)
        && old_lines[old_lines.len() - 1 - suffix] == new_lines[new_lines.len() - 1 - suffix]
    {
        suffix += 1;
    }

    let mid_old = &old_lines[prefix..old_lines.len() - suffix];
    let mid_new = &new_lines[prefix..new_lines.len() - suffix];

    let mut ops: Vec<DiffOp<'_>> = Vec::with_capacity(old_lines.len() + new_lines.len());
    for &line in &old_lines[..prefix] {
        ops.push(DiffOp::Keep(line));
    }

    let m = mid_old.len();
    let n = mid_new.len();
    if m.saturating_mul(n) <= 2_000_000 {
        let cols = n + 1;
        let mut dp = vec![0u32; (m + 1) * cols];
        for i in (0..m).rev() {
            for j in (0..n).rev() {
                dp[i * cols + j] = if mid_old[i] == mid_new[j] {
                    dp[(i + 1) * cols + (j + 1)] + 1
                } else {
                    dp[(i + 1) * cols + j].max(dp[i * cols + (j + 1)])
                };
            }
        }
        let (mut i, mut j) = (0usize, 0usize);
        while i < m && j < n {
            if mid_old[i] == mid_new[j] {
                ops.push(DiffOp::Keep(mid_old[i]));
                i += 1;
                j += 1;
            } else if dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)] {
                ops.push(DiffOp::Delete(mid_old[i]));
                i += 1;
            } else {
                ops.push(DiffOp::Insert(mid_new[j]));
                j += 1;
            }
        }
        while i < m {
            ops.push(DiffOp::Delete(mid_old[i]));
            i += 1;
        }
        while j < n {
            ops.push(DiffOp::Insert(mid_new[j]));
            j += 1;
        }
    } else {
        for &line in mid_old {
            ops.push(DiffOp::Delete(line));
        }
        for &line in mid_new {
            ops.push(DiffOp::Insert(line));
        }
    }

    for &line in &old_lines[old_lines.len() - suffix..] {
        ops.push(DiffOp::Keep(line));
    }

    let mut added = 0usize;
    let mut removed = 0usize;
    let mut change_indices = Vec::new();
    for (idx, op) in ops.iter().enumerate() {
        match op {
            DiffOp::Insert(_) => {
                added += 1;
                change_indices.push(idx);
            }
            DiffOp::Delete(_) => {
                removed += 1;
                change_indices.push(idx);
            }
            DiffOp::Keep(_) => {}
        }
    }
    if change_indices.is_empty() {
        return (0, 0, String::new());
    }

    const CONTEXT: usize = 3;
    let mut ranges: Vec<(usize, usize)> = Vec::new();
    for idx in change_indices {
        let start = idx.saturating_sub(CONTEXT);
        let end = (idx + CONTEXT + 1).min(ops.len());
        if let Some(last) = ranges.last_mut() {
            if start <= last.1 {
                last.1 = last.1.max(end);
                continue;
            }
        }
        ranges.push((start, end));
    }

    // Track 1-based line numbers before each op
    let mut old_line_at = Vec::with_capacity(ops.len() + 1);
    let mut new_line_at = Vec::with_capacity(ops.len() + 1);
    let (mut ol, mut nl) = (1usize, 1usize);
    for op in &ops {
        old_line_at.push(ol);
        new_line_at.push(nl);
        match op {
            DiffOp::Keep(_) => {
                ol += 1;
                nl += 1;
            }
            DiffOp::Delete(_) => ol += 1,
            DiffOp::Insert(_) => nl += 1,
        }
    }

    let mut out = String::new();
    for (start, end) in ranges {
        let old_start = old_line_at[start];
        let new_start = new_line_at[start];
        let mut old_count = 0usize;
        let mut new_count = 0usize;
        for op in &ops[start..end] {
            match op {
                DiffOp::Keep(_) => {
                    old_count += 1;
                    new_count += 1;
                }
                DiffOp::Delete(_) => old_count += 1,
                DiffOp::Insert(_) => new_count += 1,
            }
        }
        let adj_old_start = if old_count == 0 {
            old_start.saturating_sub(1)
        } else {
            old_start
        };
        let adj_new_start = if new_count == 0 {
            new_start.saturating_sub(1)
        } else {
            new_start
        };
        out.push_str(&format!(
            "@@ -{},{} +{},{} @@\n",
            adj_old_start, old_count, adj_new_start, new_count
        ));
        for op in &ops[start..end] {
            match op {
                DiffOp::Keep(l) => {
                    out.push(' ');
                    out.push_str(l);
                    out.push('\n');
                }
                DiffOp::Delete(l) => {
                    out.push('-');
                    out.push_str(l);
                    out.push('\n');
                }
                DiffOp::Insert(l) => {
                    out.push('+');
                    out.push_str(l);
                    out.push('\n');
                }
            }
        }
    }

    (added, removed, out)
}

fn append_ado_status_checks(
    val: &Value,
    checks: &mut Vec<PullRequestCheck>,
    seen_keys: &mut std::collections::HashSet<String>,
) {
    let Some(arr) = val.get("value").and_then(Value::as_array) else {
        return;
    };
    for st in arr {
        let genre = st
            .pointer("/context/genre")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        let name = st
            .pointer("/context/name")
            .and_then(Value::as_str)
            .or_else(|| st.get("description").and_then(Value::as_str))
            .unwrap_or("Status")
            .to_string();
        let dedup_key = format!(
            "{}::{}",
            genre.to_ascii_lowercase(),
            name.trim().to_ascii_lowercase()
        );
        if !seen_keys.insert(dedup_key) {
            continue;
        }
        let raw_state = st.get("state").and_then(Value::as_str).unwrap_or("");
        let status = match raw_state.to_ascii_lowercase().as_str() {
            "succeeded" => "passing",
            "failed" | "error" => "failing",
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
                .get("targetUrl")
                .and_then(Value::as_str)
                .map(str::to_string),
        });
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

fn normalize_ado_merge_state_status(raw: Option<&str>, is_draft: bool) -> Option<String> {
    match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("succeeded") => {
            if is_draft {
                Some("draft".to_string())
            } else {
                Some("clean".to_string())
            }
        }
        Some("conflicts") => Some("dirty".to_string()),
        Some("rejectedbypolicy") => Some("blocked".to_string()),
        Some("failure") => Some("unstable".to_string()),
        Some("queued") | Some("notset") => {
            if is_draft {
                Some("draft".to_string())
            } else {
                Some("unknown".to_string())
            }
        }
        _ => {
            if is_draft {
                Some("draft".to_string())
            } else {
                None
            }
        }
    }
}

fn issue_capabilities() -> IssueCapabilities {
    IssueCapabilities {
        create: true,
        comment: true,
        set_state: true,
        labels: true,
        work_item_types: true,
        linked_pull_requests: true,
    }
}

fn strip_refs_heads(r: &str) -> String {
    r.strip_prefix("refs/heads/").unwrap_or(r).to_string()
}

fn parse_ado_actor(val: Option<&Value>) -> Option<PullRequestActor> {
    let obj = val?.as_object()?;
    let display_name = obj
        .get("displayName")
        .and_then(Value::as_str)
        .map(str::to_string);
    let login = obj
        .get("uniqueName")
        .and_then(Value::as_str)
        .or_else(|| display_name.as_deref())
        .map(str::to_string)?;
    let avatar_url = obj
        .get("imageUrl")
        .and_then(Value::as_str)
        .map(str::to_string);
    Some(PullRequestActor {
        login,
        display_name,
        avatar_url,
    })
}

fn ado_pr_web_url(org_base: &str, project: &str, repo: &str, pr_id: u64) -> String {
    format!(
        "{}/{}/_git/{}/pullrequest/{}",
        org_base.trim_end_matches('/'),
        url_encode_segment(project),
        url_encode_segment(repo),
        pr_id
    )
}

fn ado_work_item_web_url(org_base: &str, project: &str, id: u64) -> String {
    format!(
        "{}/{}/_workitems/edit/{}",
        org_base.trim_end_matches('/'),
        url_encode_segment(project),
        id
    )
}

fn parse_ado_pr_summary(
    item: &Value,
    org_base: &str,
    project: &str,
    repo: &str,
    viewer: Option<&AdoViewerIdentity>,
) -> Option<PullRequestSummary> {
    let number = item.get("pullRequestId")?.as_u64()?;
    let title = item.get("title")?.as_str()?.to_string();
    let raw_status = item
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("active");
    let state = match raw_status.to_ascii_lowercase().as_str() {
        "completed" => "merged",
        "abandoned" => "closed",
        _ => "open",
    }
    .to_string();
    let is_draft = item
        .get("isDraft")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let head_branch = strip_refs_heads(
        item.get("sourceRefName")
            .and_then(Value::as_str)
            .unwrap_or_default(),
    );
    let base_branch = strip_refs_heads(
        item.get("targetRefName")
            .and_then(Value::as_str)
            .unwrap_or_default(),
    );
    let created_at = item
        .get("creationDate")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let updated_at = item
        .get("closedDate")
        .and_then(Value::as_str)
        .or_else(|| {
            item.pointer("/lastMergeSourceCommit/committer/date")
                .and_then(Value::as_str)
        })
        .unwrap_or(&created_at)
        .to_string();
    let labels = item
        .get("labels")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|l| {
                    let name = l.get("name")?.as_str()?.to_string();
                    Some(PullRequestLabel { name, color: None })
                })
                .collect()
        })
        .unwrap_or_default();

    let mut review_decision = None;
    let mut requested_reviewers = Vec::new();
    let mut viewer_is_pending_reviewer = false;
    if let Some(revs) = item.get("reviewers").and_then(Value::as_array) {
        let mut any_approved = false;
        let mut any_rejected = false;
        for r in revs {
            let vote = r.get("vote").and_then(Value::as_i64).unwrap_or(0);
            if vote <= -5 {
                any_rejected = true;
            } else if vote >= 5 {
                any_approved = true;
            } else {
                if let Some(v) = viewer {
                    if v.matches_actor(Some(r)) {
                        viewer_is_pending_reviewer = true;
                    }
                }
                if let Some(actor) = parse_ado_actor(Some(r)) {
                    requested_reviewers.push(actor);
                }
            }
        }
        if any_rejected {
            review_decision = Some("changes_requested".to_string());
        } else if any_approved {
            review_decision = Some("approved".to_string());
        } else if !revs.is_empty() {
            review_decision = Some("pending".to_string());
        }
    }

    let is_authored_by_viewer = viewer.map(|v| v.matches_actor(item.get("createdBy")));
    let is_review_requested = viewer.map(|_| viewer_is_pending_reviewer);

    let raw_merge_status = item.get("mergeStatus").and_then(Value::as_str);
    let mergeable = raw_merge_status.and_then(|s| match s.to_ascii_lowercase().as_str() {
        "succeeded" => Some(true),
        "conflicts" | "rejectedbypolicy" | "failure" => Some(false),
        _ => None,
    });
    let merge_state_status = normalize_ado_merge_state_status(raw_merge_status, is_draft);

    Some(PullRequestSummary {
        provider: SourceControlProviderKind::AzureDevops,
        number,
        title,
        url: ado_pr_web_url(org_base, project, repo, number),
        state,
        is_draft,
        head_branch,
        base_branch,
        author: parse_ado_actor(item.get("createdBy")),
        labels,
        checks_state: None,
        review_decision,
        requested_reviewers,
        is_authored_by_viewer,
        is_review_requested,
        comment_count: None,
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
    })
}

fn categorize_ado_state(state: &str) -> String {
    match state.trim().to_ascii_lowercase().as_str() {
        "closed" | "done" | "removed" | "completed" | "resolved" => "closed".to_string(),
        "active" | "doing" | "in progress" | "committed" => "in_progress".to_string(),
        _ => "open".to_string(),
    }
}

fn parse_ado_work_item_summary(
    item: &Value,
    org_base: &str,
    project: &str,
    viewer: Option<&AdoViewerIdentity>,
) -> Option<IssueSummary> {
    let id = item.get("id")?.as_u64()?;
    let fields = item.get("fields")?;
    let title = fields
        .get("System.Title")
        .and_then(Value::as_str)
        .unwrap_or("(Untitled)")
        .to_string();
    let state = fields
        .get("System.State")
        .and_then(Value::as_str)
        .unwrap_or("New")
        .to_string();
    let work_item_type = fields
        .get("System.WorkItemType")
        .and_then(Value::as_str)
        .map(str::to_string);
    let created_by_val = fields.get("System.CreatedBy");
    let assigned_to_val = fields.get("System.AssignedTo");
    let author = parse_ado_actor(created_by_val);
    let assignees = parse_ado_actor(assigned_to_val)
        .into_iter()
        .collect();
    let is_authored_by_viewer = viewer.map(|v| v.matches_actor(created_by_val));
    let is_assigned_to_viewer = viewer.map(|v| v.matches_actor(assigned_to_val));
    let labels = fields
        .get("System.Tags")
        .and_then(Value::as_str)
        .map(|raw| {
            raw.split(';')
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|name| PullRequestLabel {
                    name: name.to_string(),
                    color: None,
                })
                .collect()
        })
        .unwrap_or_default();
    let comment_count = fields
        .get("System.CommentCount")
        .and_then(Value::as_u64)
        .unwrap_or(0) as usize;
    let created_at = fields
        .get("System.CreatedDate")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let updated_at = fields
        .get("System.ChangedDate")
        .and_then(Value::as_str)
        .unwrap_or(&created_at)
        .to_string();

    Some(IssueSummary {
        provider: SourceControlProviderKind::AzureDevops,
        key: id.to_string(),
        display_key: format!("AB#{}", id),
        title,
        url: ado_work_item_web_url(org_base, project, id),
        state_category: categorize_ado_state(&state),
        state,
        work_item_type,
        author,
        assignees,
        labels,
        comment_count,
        is_assigned_to_viewer,
        is_authored_by_viewer,
        linked_session_count: None,
        created_at,
        updated_at,
    })
}

fn wiql_escape(s: &str) -> String {
    s.replace('\'', "''")
}

#[async_trait]
impl PullRequestProvider for AzureDevOpsClient {
    async fn list_pull_requests(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        filter: &PullRequestListFilter,
    ) -> Result<PullRequestPage, SourceControlError> {
        let coords = parse_azure_repo_path(&target.host, &target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid Azure DevOps repository '{}'; expected 'org/project/repo'.",
                target.repo_path
            ))
        })?;
        let org_base = self.org_base(&coords.org_base_url());
        let limit = filter.limit.unwrap_or(30).clamp(1, 100);
        let page = filter.page.unwrap_or(1).max(1);
        let skip = filter
            .cursor
            .as_deref()
            .and_then(|c| c.trim().parse::<usize>().ok())
            .unwrap_or_else(|| (page - 1) * limit);

        let status_param = match filter.state.as_deref().unwrap_or("open") {
            "merged" => "completed",
            "closed" => "abandoned",
            "all" => "all",
            _ => "active",
        };

        let mut url = format!(
            "{}/{}/_apis/git/repositories/{}/pullrequests?searchCriteria.status={}&$top={}&$skip={}&api-version={}",
            org_base,
            url_encode_segment(&coords.project),
            url_encode_segment(&coords.repository),
            status_param,
            limit,
            skip,
            API_VERSION
        );
        if let Some(head) = filter
            .head_branch
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let full_ref = if head.starts_with("refs/heads/") {
                head.to_string()
            } else {
                format!("refs/heads/{}", head)
            };
            url.push_str(&format!(
                "&searchCriteria.sourceRefName={}",
                url_encode_segment(&full_ref)
            ));
        }

        let inv = filter.involvement.as_deref();
        let needs_viewer_for_query = matches!(inv, Some("authored") | Some("review_requested"));

        let (val, viewer) = if needs_viewer_for_query {
            let v = self.current_user_identity(&org_base, cred).await?;
            if let Some(inv_val) = inv {
                let param = if inv_val == "authored" {
                    "searchCriteria.creatorId"
                } else {
                    "searchCriteria.reviewerId"
                };
                url.push_str(&format!("&{}={}", param, url_encode_segment(&v.id)));
            }
            let pr_val = self
                .send_json(
                    self.request(reqwest::Method::GET, &url, cred),
                    "list pull requests",
                )
                .await?;
            (pr_val, Some(v))
        } else {
            let (pr_res, viewer_res) = tokio::join!(
                self.send_json(
                    self.request(reqwest::Method::GET, &url, cred),
                    "list pull requests",
                ),
                self.current_user_identity(&org_base, cred)
            );
            (pr_res?, viewer_res.ok())
        };

        let raw_items = val
            .get("value")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let has_more = raw_items.len() >= limit;
        let next_cursor = if has_more {
            Some((skip + raw_items.len()).to_string())
        } else {
            None
        };

        let search_lower = filter
            .search
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let mut items = Vec::new();
        for raw in &raw_items {
            let Some(mut summary) = parse_ado_pr_summary(
                raw,
                &org_base,
                &coords.project,
                &coords.repository,
                viewer.as_ref(),
            ) else {
                continue;
            };
            if inv == Some("authored") && viewer.is_some() {
                summary.is_authored_by_viewer = Some(true);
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
            items.push(summary);
        }

        Ok(PullRequestPage {
            items,
            has_more,
            next_cursor,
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
        let coords = parse_azure_repo_path(&target.host, &target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid Azure DevOps repository '{}'.",
                target.repo_path
            ))
        })?;
        let org_base = self.org_base(&coords.org_base_url());
        let proj_enc = url_encode_segment(&coords.project);
        let repo_enc = url_encode_segment(&coords.repository);

        let pr_url = format!(
            "{}/{}/_apis/git/repositories/{}/pullrequests/{}?api-version={}",
            org_base, proj_enc, repo_enc, number, API_VERSION
        );
        let threads_url = format!(
            "{}/{}/_apis/git/repositories/{}/pullrequests/{}/threads?api-version={}",
            org_base, proj_enc, repo_enc, number, API_VERSION
        );
        let statuses_url = format!(
            "{}/{}/_apis/git/repositories/{}/pullrequests/{}/statuses?api-version={}",
            org_base, proj_enc, repo_enc, number, API_VERSION
        );

        let (pr_res, threads_res, statuses_res, viewer_res) = tokio::join!(
            self.send_json(
                self.request(reqwest::Method::GET, &pr_url, cred),
                "get pull request"
            ),
            self.send_json(
                self.request(reqwest::Method::GET, &threads_url, cred),
                "list pull request threads"
            ),
            self.send_json(
                self.request(reqwest::Method::GET, &statuses_url, cred),
                "list pull request statuses"
            ),
            self.current_user_identity(&org_base, cred)
        );

        let pr_val = pr_res?;
        let viewer = viewer_res.ok();
        let mut summary = parse_ado_pr_summary(
            &pr_val,
            &org_base,
            &coords.project,
            &coords.repository,
            viewer.as_ref(),
        )
        .ok_or_else(|| {
            SourceControlError::internal("Azure DevOps PR payload missing required fields")
        })?;

        let body = pr_val
            .get("description")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let raw_merge_status = pr_val.get("mergeStatus").and_then(Value::as_str);
        let mergeable = raw_merge_status.and_then(|s| match s.to_ascii_lowercase().as_str() {
            "succeeded" => Some(true),
            "conflicts" | "rejectedbypolicy" | "failure" => Some(false),
            _ => None,
        });
        let merge_state_status =
            normalize_ado_merge_state_status(raw_merge_status, summary.is_draft);
        let head_sha = pr_val
            .pointer("/lastMergeSourceCommit/commitId")
            .and_then(Value::as_str)
            .map(str::to_string);

        let reviewers = pr_val
            .get("reviewers")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(|r| {
                        let actor = parse_ado_actor(Some(r))?;
                        let vote = r.get("vote").and_then(Value::as_i64).unwrap_or(0);
                        let status = if vote >= 5 {
                            "approved"
                        } else if vote <= -5 {
                            "changes_requested"
                        } else {
                            "pending"
                        };
                        Some(PullRequestReviewer {
                            actor,
                            status: status.to_string(),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();

        // Flatten user comments from threads (skip system-generated status updates)
        let mut comments = Vec::new();
        let mut unresolved_thread_count: Option<usize> = None;
        if let Ok(val) = threads_res {
            if let Some(threads) = val.get("value").and_then(Value::as_array) {
                let mut unresolved = 0usize;
                for thread in threads {
                    let thread_id = thread
                        .get("id")
                        .and_then(Value::as_u64)
                        .map(|n| n.to_string());
                    let is_resolved = thread.get("status").and_then(Value::as_str).map(|s| {
                        matches!(
                            s.to_ascii_lowercase().as_str(),
                            "fixed" | "wontfix" | "closed" | "bydesign"
                        )
                    });
                    let file_path = thread
                        .pointer("/threadContext/filePath")
                        .and_then(Value::as_str)
                        .map(|p| p.trim_start_matches('/').to_string());
                    let line = thread
                        .pointer("/threadContext/rightFileStart/line")
                        .and_then(Value::as_u64);

                    let mut thread_has_user_comment = false;
                    if let Some(thread_comments) = thread.get("comments").and_then(Value::as_array) {
                        for c in thread_comments {
                            let ctype = c
                                .get("commentType")
                                .and_then(Value::as_str)
                                .unwrap_or("text");
                            if ctype.eq_ignore_ascii_case("system") {
                                continue;
                            }
                            let is_deleted =
                                c.get("isDeleted").and_then(Value::as_bool).unwrap_or(false);
                            if is_deleted {
                                continue;
                            }
                            let content = c
                                .get("content")
                                .and_then(Value::as_str)
                                .unwrap_or_default()
                                .to_string();
                            if content.trim().is_empty() {
                                continue;
                            }
                            thread_has_user_comment = true;
                            comments.push(PullRequestComment {
                                id: c
                                    .get("id")
                                    .and_then(Value::as_u64)
                                    .map(|n| n.to_string())
                                    .unwrap_or_default(),
                                thread_id: thread_id.clone(),
                                thread_node_id: thread_id.clone(),
                                author: parse_ado_actor(c.get("author")),
                                body: content,
                                file_path: file_path.clone(),
                                line,
                                is_resolved,
                                is_outdated: None,
                                kind: Some(if file_path.is_some() {
                                    "review_comment".to_string()
                                } else {
                                    "comment".to_string()
                                }),
                                created_at: c
                                    .get("publishedDate")
                                    .and_then(Value::as_str)
                                    .unwrap_or_default()
                                    .to_string(),
                                updated_at: c
                                    .get("lastUpdatedDate")
                                    .and_then(Value::as_str)
                                    .unwrap_or_default()
                                    .to_string(),
                            });
                        }
                    }
                    if thread_has_user_comment && is_resolved == Some(false) {
                        unresolved += 1;
                    }
                }
                unresolved_thread_count = Some(unresolved);
            }
        }

        let mut checks = Vec::new();
        let mut seen_check_keys = std::collections::HashSet::new();
        if let Ok(val) = statuses_res {
            append_ado_status_checks(&val, &mut checks, &mut seen_check_keys);
        }
        if let Some(sha) = head_sha.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let commit_statuses_url = format!(
                "{}/{}/_apis/git/repositories/{}/commits/{}/statuses?api-version={}",
                org_base,
                proj_enc,
                repo_enc,
                url_encode_segment(sha),
                API_VERSION
            );
            if let Ok(commit_statuses_val) = self
                .send_json(
                    self.request(reqwest::Method::GET, &commit_statuses_url, cred),
                    "list commit statuses",
                )
                .await
            {
                append_ado_status_checks(&commit_statuses_val, &mut checks, &mut seen_check_keys);
            }
        }
        let passing_count = checks.iter().filter(|c| c.status == "passing").count();
        let failing_count = checks.iter().filter(|c| c.status == "failing").count();
        let pending_count = checks.iter().filter(|c| c.status == "pending").count();
        summary.checks_state = if checks.is_empty() {
            Some("none".to_string())
        } else if failing_count > 0 {
            Some("failing".to_string())
        } else if pending_count > 0 {
            Some("pending".to_string())
        } else {
            Some("passing".to_string())
        };
        summary.checks_passing_count = Some(passing_count);
        summary.checks_failing_count = Some(failing_count);
        summary.checks_pending_count = Some(pending_count);
        summary.comment_count = Some(comments.len());
        summary.unresolved_thread_count = unresolved_thread_count;
        summary.mergeable = mergeable;
        summary.merge_state_status = merge_state_status.clone();

        Ok(PullRequestDetail {
            summary,
            body,
            mergeable,
            merge_state_status,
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
        let coords = parse_azure_repo_path(&target.host, &target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid Azure DevOps repository '{}'.",
                target.repo_path
            ))
        })?;
        let org_base = self.org_base(&coords.org_base_url());
        let proj_enc = url_encode_segment(&coords.project);
        let repo_enc = url_encode_segment(&coords.repository);

        let iterations_url = format!(
            "{}/{}/_apis/git/repositories/{}/pullrequests/{}/iterations?api-version={}",
            org_base, proj_enc, repo_enc, number, API_VERSION
        );
        let iter_val = self
            .send_json(
                self.request(reqwest::Method::GET, &iterations_url, cred),
                "list PR iterations",
            )
            .await?;

        let latest_id = iter_val
            .get("value")
            .and_then(Value::as_array)
            .and_then(|arr| arr.last())
            .and_then(|i| i.get("id"))
            .and_then(Value::as_u64)
            .unwrap_or(1);

        let changes_url = format!(
            "{}/{}/_apis/git/repositories/{}/pullrequests/{}/iterations/{}/changes?$top=200&api-version={}",
            org_base, proj_enc, repo_enc, number, latest_id, API_VERSION
        );
        let changes_val = self
            .send_json(
                self.request(reqwest::Method::GET, &changes_url, cred),
                "list PR iteration changes",
            )
            .await?;

        struct RawAdoChange {
            path: String,
            status: String,
            new_object_id: Option<String>,
            old_object_id: Option<String>,
        }

        let mut raw_changes = Vec::new();
        if let Some(arr) = changes_val.get("changeEntries").and_then(Value::as_array) {
            for entry in arr {
                let is_folder = entry
                    .pointer("/item/isFolder")
                    .and_then(Value::as_bool)
                    .unwrap_or(false)
                    || entry
                        .pointer("/item/gitObjectType")
                        .and_then(Value::as_str)
                        .map(|s| s.eq_ignore_ascii_case("tree"))
                        .unwrap_or(false);
                if is_folder {
                    continue;
                }
                let path = entry
                    .pointer("/item/path")
                    .and_then(Value::as_str)
                    .filter(|p| !p.trim().is_empty())
                    .or_else(|| entry.get("originalPath").and_then(Value::as_str))
                    .map(|p| p.trim_start_matches('/').to_string())
                    .unwrap_or_default();
                if path.is_empty() {
                    continue;
                }
                let change_type = entry
                    .get("changeType")
                    .and_then(Value::as_str)
                    .unwrap_or("edit")
                    .to_ascii_lowercase();
                let status = if change_type.contains("add") {
                    "added"
                } else if change_type.contains("delete") {
                    "deleted"
                } else if change_type.contains("rename") {
                    "renamed"
                } else {
                    "modified"
                }
                .to_string();
                let new_object_id = entry
                    .pointer("/item/objectId")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);
                let old_object_id = entry
                    .pointer("/item/originalObjectId")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);
                raw_changes.push(RawAdoChange {
                    path,
                    status,
                    new_object_id,
                    old_object_id,
                });
            }
        }

        use futures::stream::{self, StreamExt};
        let entries: Vec<FileChangeEntry> = stream::iter(raw_changes.into_iter().enumerate())
            .map(|(idx, change)| {
                let org_base = org_base.clone();
                let proj_enc = proj_enc.clone();
                let repo_enc = repo_enc.clone();
                async move {
                    let has_blobs = change.new_object_id.is_some() || change.old_object_id.is_some();
                    if !has_blobs {
                        return (
                            idx,
                            FileChangeEntry {
                                path: change.path,
                                status: change.status,
                                added: 0,
                                removed: 0,
                                diff: String::new(),
                                pruned: None,
                                diff_omitted_reason: None,
                            },
                        );
                    }
                    if idx >= MAX_DIFF_BLOB_FILES {
                        return (
                            idx,
                            FileChangeEntry {
                                path: change.path,
                                status: change.status,
                                added: 0,
                                removed: 0,
                                diff: String::new(),
                                pruned: Some(true),
                                diff_omitted_reason: Some("Too many changed files".to_string()),
                            },
                        );
                    }

                    let old_fut = async {
                        if let Some(sha) = change.old_object_id.as_deref() {
                            self.fetch_blob_text(&org_base, &proj_enc, &repo_enc, sha, cred)
                                .await
                        } else {
                            BlobFetch::Text(String::new())
                        }
                    };
                    let new_fut = async {
                        if let Some(sha) = change.new_object_id.as_deref() {
                            self.fetch_blob_text(&org_base, &proj_enc, &repo_enc, sha, cred)
                                .await
                        } else {
                            BlobFetch::Text(String::new())
                        }
                    };
                    let (old_res, new_res) = tokio::join!(old_fut, new_fut);

                    let entry = match (old_res, new_res) {
                        (BlobFetch::Binary, _) | (_, BlobFetch::Binary) => FileChangeEntry {
                            path: change.path,
                            status: change.status,
                            added: 0,
                            removed: 0,
                            diff: String::new(),
                            pruned: Some(true),
                            diff_omitted_reason: Some("Binary file".to_string()),
                        },
                        (BlobFetch::TooLarge, _) | (_, BlobFetch::TooLarge) => FileChangeEntry {
                            path: change.path,
                            status: change.status,
                            added: 0,
                            removed: 0,
                            diff: String::new(),
                            pruned: Some(true),
                            diff_omitted_reason: Some("File too large".to_string()),
                        },
                        (BlobFetch::Text(old_txt), BlobFetch::Text(new_txt)) => {
                            let (added, removed, diff) = compute_unified_diff(&old_txt, &new_txt);
                            FileChangeEntry {
                                path: change.path,
                                status: change.status,
                                added,
                                removed,
                                diff,
                                pruned: None,
                                diff_omitted_reason: None,
                            }
                        }
                        _ => FileChangeEntry {
                            path: change.path,
                            status: change.status,
                            added: 0,
                            removed: 0,
                            diff: String::new(),
                            pruned: None,
                            diff_omitted_reason: None,
                        },
                    };
                    (idx, entry)
                }
            })
            .buffer_unordered(8)
            .collect::<Vec<_>>()
            .await
            .into_iter()
            .collect::<std::collections::BTreeMap<usize, FileChangeEntry>>()
            .into_values()
            .collect();

        Ok(entries)
    }

    async fn create_pull_request(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        input: &CreatePullRequestInput,
    ) -> Result<PullRequestSummary, SourceControlError> {
        let coords = parse_azure_repo_path(&target.host, &target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid Azure DevOps repository '{}'.",
                target.repo_path
            ))
        })?;
        let org_base = self.org_base(&coords.org_base_url());
        let url = format!(
            "{}/{}/_apis/git/repositories/{}/pullrequests?api-version={}",
            org_base,
            url_encode_segment(&coords.project),
            url_encode_segment(&coords.repository),
            API_VERSION
        );
        let source_ref = if input.head_branch.starts_with("refs/heads/") {
            input.head_branch.trim().to_string()
        } else {
            format!("refs/heads/{}", input.head_branch.trim())
        };
        let target_ref = if input.base_branch.starts_with("refs/heads/") {
            input.base_branch.trim().to_string()
        } else {
            format!("refs/heads/{}", input.base_branch.trim())
        };
        let payload = json!({
            "sourceRefName": source_ref,
            "targetRefName": target_ref,
            "title": input.title.trim(),
            "description": input.body,
            "isDraft": input.is_draft.unwrap_or(false),
        });
        let val = self
            .send_json(
                self.request(reqwest::Method::POST, &url, cred).json(&payload),
                "create pull request",
            )
            .await?;

        parse_ado_pr_summary(&val, &org_base, &coords.project, &coords.repository, None).ok_or_else(
            || SourceControlError::internal("Azure DevOps create PR response missing fields"),
        )
    }

    async fn comment_on_pull_request(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        body: &str,
        thread_id: Option<&str>,
    ) -> Result<PullRequestComment, SourceControlError> {
        let coords = parse_azure_repo_path(&target.host, &target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid Azure DevOps repository '{}'.",
                target.repo_path
            ))
        })?;
        let org_base = self.org_base(&coords.org_base_url());
        let proj_enc = url_encode_segment(&coords.project);
        let repo_enc = url_encode_segment(&coords.repository);

        if let Some(tid) = thread_id.filter(|s| !s.trim().is_empty()) {
            let tid_enc = url_encode_segment(tid.trim());
            let url = format!(
                "{}/{}/_apis/git/repositories/{}/pullrequests/{}/threads/{}/comments?api-version={}",
                org_base, proj_enc, repo_enc, number, tid_enc, API_VERSION
            );
            let thread_url = format!(
                "{}/{}/_apis/git/repositories/{}/pullrequests/{}/threads/{}?api-version={}",
                org_base, proj_enc, repo_enc, number, tid_enc, API_VERSION
            );
            let val = self
                .send_json(
                    self.request(reqwest::Method::POST, &url, cred)
                        .json(&json!({ "content": body, "commentType": 1 })),
                    "reply to PR thread",
                )
                .await?;
            let thread_meta = self
                .send_json(
                    self.request(reqwest::Method::GET, &thread_url, cred),
                    "get PR thread",
                )
                .await
                .ok();
            let file_path = thread_meta
                .as_ref()
                .and_then(|t| t.pointer("/threadContext/filePath"))
                .and_then(Value::as_str)
                .map(|p| p.trim_start_matches('/').to_string());
            let line = thread_meta
                .as_ref()
                .and_then(|t| t.pointer("/threadContext/rightFileStart/line"))
                .and_then(Value::as_u64);
            let is_resolved = thread_meta
                .as_ref()
                .and_then(|t| t.get("status"))
                .and_then(Value::as_str)
                .map(|s| {
                    matches!(
                        s.to_ascii_lowercase().as_str(),
                        "fixed" | "wontfix" | "closed" | "bydesign"
                    )
                });
            let kind = if file_path.is_some() {
                "review_comment"
            } else {
                "comment"
            };
            return Ok(PullRequestComment {
                id: val
                    .get("id")
                    .and_then(Value::as_u64)
                    .map(|n| n.to_string())
                    .unwrap_or_default(),
                thread_id: Some(tid.trim().to_string()),
                thread_node_id: Some(tid.trim().to_string()),
                author: parse_ado_actor(val.get("author")),
                body: val
                    .get("content")
                    .and_then(Value::as_str)
                    .unwrap_or(body)
                    .to_string(),
                file_path,
                line,
                is_resolved,
                is_outdated: None,
                kind: Some(kind.to_string()),
                created_at: val
                    .get("publishedDate")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                updated_at: val
                    .get("lastUpdatedDate")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
            });
        }

        let url = format!(
            "{}/{}/_apis/git/repositories/{}/pullrequests/{}/threads?api-version={}",
            org_base, proj_enc, repo_enc, number, API_VERSION
        );
        let payload = json!({
            "comments": [{ "parentCommentId": 0, "content": body, "commentType": 1 }],
            "status": 1
        });
        let val = self
            .send_json(
                self.request(reqwest::Method::POST, &url, cred).json(&payload),
                "create PR comment thread",
            )
            .await?;

        let new_tid = val.get("id").and_then(Value::as_u64).map(|n| n.to_string());
        let first_c = val
            .get("comments")
            .and_then(Value::as_array)
            .and_then(|arr| arr.first());

        Ok(PullRequestComment {
            id: first_c
                .and_then(|c| c.get("id"))
                .and_then(Value::as_u64)
                .map(|n| n.to_string())
                .unwrap_or_default(),
            thread_id: new_tid.clone(),
            thread_node_id: new_tid,
            author: parse_ado_actor(first_c.and_then(|c| c.get("author"))),
            body: body.to_string(),
            file_path: None,
            line: None,
            is_resolved: Some(false),
            is_outdated: None,
            kind: Some("comment".to_string()),
            created_at: first_c
                .and_then(|c| c.get("publishedDate"))
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            updated_at: first_c
                .and_then(|c| c.get("lastUpdatedDate"))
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
        let coords = parse_azure_repo_path(&target.host, &target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid Azure DevOps repository '{}'.",
                target.repo_path
            ))
        })?;
        let org_base = self.org_base(&coords.org_base_url());
        let me_id = self.current_user_id(&org_base, cred).await?;
        let vote: i32 = match verdict {
            ReviewVerdict::Approve => 10,
            ReviewVerdict::RequestChanges => -5,
            ReviewVerdict::Comment => 0,
        };
        let url = format!(
            "{}/{}/_apis/git/repositories/{}/pullrequests/{}/reviewers/{}?api-version={}",
            org_base,
            url_encode_segment(&coords.project),
            url_encode_segment(&coords.repository),
            number,
            url_encode_segment(&me_id),
            API_VERSION
        );
        self.send_json(
            self.request(reqwest::Method::PUT, &url, cred)
                .json(&json!({ "vote": vote })),
            "submit PR vote",
        )
        .await?;

        if let Some(text) = body.map(str::trim).filter(|s| !s.is_empty()) {
            let _ = self
                .comment_on_pull_request(target, cred, number, text, None)
                .await?;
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
        let coords = parse_azure_repo_path(&target.host, &target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid Azure DevOps repository '{}'.",
                target.repo_path
            ))
        })?;
        let org_base = self.org_base(&coords.org_base_url());
        let url = format!(
            "{}/{}/_apis/git/repositories/{}/pullrequests/{}?api-version={}",
            org_base,
            url_encode_segment(&coords.project),
            url_encode_segment(&coords.repository),
            number,
            API_VERSION
        );

        // Fetch current PR to obtain lastMergeSourceCommit
        let pr_val = self
            .send_json(
                self.request(reqwest::Method::GET, &url, cred),
                "fetch PR for completion",
            )
            .await?;
        let last_commit = pr_val
            .pointer("/lastMergeSourceCommit/commitId")
            .and_then(Value::as_str)
            .ok_or_else(|| {
                SourceControlError::internal("Azure DevOps PR missing lastMergeSourceCommit")
            })?;

        let strategy = match method {
            MergeMethod::Merge => "noFastForward",
            MergeMethod::Squash => "squash",
            MergeMethod::Rebase => "rebase",
        };
        let mut completion_options = json!({
            "mergeStrategy": strategy,
        });
        if let Some(title) = commit_title.filter(|s| !s.trim().is_empty()) {
            completion_options["mergeCommitMessage"] = json!(title.trim());
        }

        let payload = json!({
            "status": "completed",
            "lastMergeSourceCommit": { "commitId": last_commit },
            "completionOptions": completion_options
        });
        let patched = self
            .send_json(
                self.request(reqwest::Method::PATCH, &url, cred).json(&payload),
                "complete pull request",
            )
            .await?;

        let is_completed = patched
            .get("status")
            .and_then(Value::as_str)
            .map(|s| s.eq_ignore_ascii_case("completed"))
            .unwrap_or(false);
        if !is_completed {
            // ADO processes PR completion asynchronously; briefly poll until completed or failed.
            for _ in 0..8 {
                tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                let Ok(polled) = self
                    .send_json(
                        self.request(reqwest::Method::GET, &url, cred),
                        "poll PR completion",
                    )
                    .await
                else {
                    break;
                };
                if polled
                    .get("status")
                    .and_then(Value::as_str)
                    .map(|s| s.eq_ignore_ascii_case("completed"))
                    .unwrap_or(false)
                {
                    break;
                }
                if let Some(ms) = polled.get("mergeStatus").and_then(Value::as_str) {
                    let ms_lower = ms.to_ascii_lowercase();
                    if matches!(
                        ms_lower.as_str(),
                        "conflicts" | "rejectedbypolicy" | "failure"
                    ) {
                        let detail = polled
                            .get("mergeFailureMessage")
                            .and_then(Value::as_str)
                            .unwrap_or(ms);
                        return Err(SourceControlError::internal(format!(
                            "Azure DevOps pull request merge failed ({}): {}",
                            ms, detail
                        )));
                    }
                }
            }
        }
        Ok(())
    }

    async fn update_pull_request_state(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        state: &str,
    ) -> Result<PullRequestSummary, SourceControlError> {
        let coords = parse_azure_repo_path(&target.host, &target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid Azure DevOps repository '{}'.",
                target.repo_path
            ))
        })?;
        let org_base = self.org_base(&coords.org_base_url());
        let ado_status = match state.trim().to_ascii_lowercase().as_str() {
            "open" | "reopen" | "active" => "active",
            "closed" | "close" | "abandoned" => "abandoned",
            other => {
                return Err(SourceControlError::invalid_config(format!(
                    "Unsupported pull request state '{}'; expected 'open' or 'closed'.",
                    other
                )));
            }
        };
        let url = format!(
            "{}/{}/_apis/git/repositories/{}/pullrequests/{}?api-version={}",
            org_base,
            url_encode_segment(&coords.project),
            url_encode_segment(&coords.repository),
            number,
            API_VERSION
        );
        let val = self
            .send_json(
                self.request(reqwest::Method::PATCH, &url, cred)
                    .json(&json!({ "status": ado_status })),
                "update pull request status",
            )
            .await?;
        parse_ado_pr_summary(&val, &org_base, &coords.project, &coords.repository, None).ok_or_else(
            || SourceControlError::internal("Azure DevOps update PR status response missing fields"),
        )
    }

    async fn set_pull_request_draft(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        is_draft: bool,
    ) -> Result<PullRequestSummary, SourceControlError> {
        let coords = parse_azure_repo_path(&target.host, &target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid Azure DevOps repository '{}'.",
                target.repo_path
            ))
        })?;
        let org_base = self.org_base(&coords.org_base_url());
        let url = format!(
            "{}/{}/_apis/git/repositories/{}/pullrequests/{}?api-version={}",
            org_base,
            url_encode_segment(&coords.project),
            url_encode_segment(&coords.repository),
            number,
            API_VERSION
        );
        let val = self
            .send_json(
                self.request(reqwest::Method::PATCH, &url, cred)
                    .json(&json!({ "isDraft": is_draft })),
                "update pull request draft state",
            )
            .await?;
        parse_ado_pr_summary(&val, &org_base, &coords.project, &coords.repository, None).ok_or_else(
            || SourceControlError::internal("Azure DevOps update PR draft response missing fields"),
        )
    }

    async fn resolve_pull_request_thread(
        &self,
        target: &RepoTarget,
        cred: &ResolvedCredential,
        number: u64,
        thread_id: &str,
        resolved: bool,
    ) -> Result<(), SourceControlError> {
        let coords = parse_azure_repo_path(&target.host, &target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid Azure DevOps repository '{}'.",
                target.repo_path
            ))
        })?;
        let tid = thread_id.trim();
        if tid.is_empty() {
            return Err(SourceControlError::invalid_config(
                "Review thread ID cannot be empty.",
            ));
        }
        let org_base = self.org_base(&coords.org_base_url());
        let url = format!(
            "{}/{}/_apis/git/repositories/{}/pullrequests/{}/threads/{}?api-version={}",
            org_base,
            url_encode_segment(&coords.project),
            url_encode_segment(&coords.repository),
            number,
            url_encode_segment(tid),
            API_VERSION
        );
        let status = if resolved { "fixed" } else { "active" };
        self.send_json(
            self.request(reqwest::Method::PATCH, &url, cred)
                .json(&json!({ "status": status })),
            if resolved {
                "resolve pull request thread"
            } else {
                "reactivate pull request thread"
            },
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
        let coords = parse_azure_repo_path(&target.host, &target.repo_path).ok_or_else(|| {
            SourceControlError::invalid_config(format!(
                "Invalid Azure DevOps repository '{}'.",
                target.repo_path
            ))
        })?;
        let org_base = self.org_base(&coords.org_base_url());
        let proj_enc = url_encode_segment(&coords.project);
        let repo_enc = url_encode_segment(&coords.repository);

        let pr_url = format!(
            "{}/{}/_apis/git/repositories/{}/pullrequests/{}?api-version={}",
            org_base, proj_enc, repo_enc, number, API_VERSION
        );
        let statuses_url = format!(
            "{}/{}/_apis/git/repositories/{}/pullrequests/{}/statuses?api-version={}",
            org_base, proj_enc, repo_enc, number, API_VERSION
        );
        let builds_url = format!(
            "{}/{}/_apis/build/builds?branchName={}&statusFilter=completed&$top=5&api-version={}",
            org_base,
            proj_enc,
            url_encode_segment(&format!("refs/pull/{}/merge", number)),
            API_VERSION
        );

        let (pr_res, statuses_res, builds_res) = tokio::join!(
            self.send_json(
                self.request(reqwest::Method::GET, &pr_url, cred),
                "get pull request for check feedback",
            ),
            self.send_json(
                self.request(reqwest::Method::GET, &statuses_url, cred),
                "list pull request statuses for feedback",
            ),
            self.send_json(
                self.request(reqwest::Method::GET, &builds_url, cred),
                "list pull request builds for feedback",
            ),
        );

        let pr_val = pr_res?;
        let pr_title = pr_val
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let pr_url_web = ado_pr_web_url(&org_base, &coords.project, &coords.repository, number);
        let head_branch = strip_refs_heads(
            pr_val
                .get("sourceRefName")
                .and_then(Value::as_str)
                .unwrap_or_default(),
        );
        let head_sha = pr_val
            .pointer("/lastMergeSourceCommit/commitId")
            .and_then(Value::as_str)
            .map(str::to_string);

        let mut checks = Vec::new();
        let mut seen_check_keys = std::collections::HashSet::new();
        if let Ok(val) = statuses_res {
            append_ado_status_checks(&val, &mut checks, &mut seen_check_keys);
        }
        if let Some(sha) = head_sha.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let commit_statuses_url = format!(
                "{}/{}/_apis/git/repositories/{}/commits/{}/statuses?api-version={}",
                org_base,
                proj_enc,
                repo_enc,
                url_encode_segment(sha),
                API_VERSION
            );
            if let Ok(commit_statuses_val) = self
                .send_json(
                    self.request(reqwest::Method::GET, &commit_statuses_url, cred),
                    "list commit statuses for feedback",
                )
                .await
            {
                append_ado_status_checks(&commit_statuses_val, &mut checks, &mut seen_check_keys);
            }
        }

        let mut total_checks = checks.len();
        let mut failing_checks: Vec<PullRequestCheckFailure> = Vec::new();
        let mut fetched_build_ids = std::collections::HashSet::new();
        let mut log_fetches_remaining = 5usize;

        // First collect failing builds from Azure Pipelines API (with timeline issues + logs)
        if let Ok(val) = builds_res {
            if let Some(builds) = val.get("value").and_then(Value::as_array) {
                for build in builds {
                    let result = build
                        .get("result")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_ascii_lowercase();
                    if !matches!(result.as_str(), "failed" | "partiallysucceeded" | "canceled") {
                        continue;
                    }
                    let Some(build_id) = build.get("id").and_then(Value::as_u64) else {
                        continue;
                    };
                    fetched_build_ids.insert(build_id);
                    let def_name = build
                        .pointer("/definition/name")
                        .and_then(Value::as_str)
                        .unwrap_or("Azure Pipeline");
                    let build_num = build
                        .get("buildNumber")
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let name = if build_num.is_empty() {
                        def_name.to_string()
                    } else {
                        format!("{} ({})", def_name, build_num)
                    };
                    let web_url = build
                        .pointer("/_links/web/href")
                        .and_then(Value::as_str)
                        .map(str::to_string);

                    let (summary, log_excerpt) = if log_fetches_remaining > 0 {
                        log_fetches_remaining -= 1;
                        self.fetch_ado_build_failure_details(&org_base, &proj_enc, build_id, cred)
                            .await
                    } else {
                        (None, None)
                    };

                    failing_checks.push(PullRequestCheckFailure {
                        name,
                        status: "failing".to_string(),
                        conclusion: Some(result),
                        summary,
                        log_excerpt,
                        url: web_url,
                    });
                }
            }
        }

        // Also include failing PR/commit statuses (enriching via buildId in targetUrl if not yet fetched)
        for check in checks.into_iter().filter(|c| c.status == "failing") {
            let linked_build_id = check
                .url
                .as_deref()
                .and_then(extract_ado_build_id_from_url);
            if let Some(bid) = linked_build_id {
                if fetched_build_ids.contains(&bid) {
                    continue;
                }
                fetched_build_ids.insert(bid);
                let (timeline_summary, log_excerpt) = if log_fetches_remaining > 0 {
                    log_fetches_remaining -= 1;
                    self.fetch_ado_build_failure_details(&org_base, &proj_enc, bid, cred)
                        .await
                } else {
                    (None, None)
                };
                failing_checks.push(PullRequestCheckFailure {
                    name: check.name,
                    status: "failing".to_string(),
                    conclusion: Some("failed".to_string()),
                    summary: timeline_summary.or(check.detail),
                    log_excerpt,
                    url: check.url,
                });
            } else {
                failing_checks.push(PullRequestCheckFailure {
                    name: check.name,
                    status: "failing".to_string(),
                    conclusion: Some("failed".to_string()),
                    summary: check.detail,
                    log_excerpt: None,
                    url: check.url,
                });
            }
        }

        if total_checks < failing_checks.len() {
            total_checks = failing_checks.len();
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

fn extract_ado_build_id_from_url(url: &str) -> Option<u64> {
    let lower = url.to_ascii_lowercase();
    let idx = lower.find("buildid=")?;
    let rest = &url[idx + "buildid=".len()..];
    let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
    digits.parse::<u64>().ok()
}

impl AzureDevOpsClient {
    async fn fetch_ado_build_failure_details(
        &self,
        org_base: &str,
        proj_enc: &str,
        build_id: u64,
        cred: &ResolvedCredential,
    ) -> (Option<String>, Option<String>) {
        let timeline_url = format!(
            "{}/{}/_apis/build/builds/{}/timeline?api-version={}",
            org_base, proj_enc, build_id, API_VERSION
        );
        let Ok(timeline) = self
            .send_json(
                self.request(reqwest::Method::GET, &timeline_url, cred),
                "get build timeline",
            )
            .await
        else {
            return (None, None);
        };

        let mut issue_lines = Vec::new();
        let mut first_log_url: Option<String> = None;

        if let Some(records) = timeline.get("records").and_then(Value::as_array) {
            for rec in records {
                let res = rec
                    .get("result")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                if !res.eq_ignore_ascii_case("failed") {
                    continue;
                }
                let rec_name = rec.get("name").and_then(Value::as_str).unwrap_or("Task");
                if let Some(issues) = rec.get("issues").and_then(Value::as_array) {
                    for issue in issues {
                        if let Some(msg) = issue
                            .get("message")
                            .and_then(Value::as_str)
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                        {
                            issue_lines.push(format!("[{}] {}", rec_name, msg));
                        }
                    }
                }
                if first_log_url.is_none() {
                    if let Some(lurl) = rec
                        .pointer("/log/url")
                        .and_then(Value::as_str)
                        .map(str::trim)
                        .filter(|u| u.starts_with(org_base))
                    {
                        first_log_url = Some(lurl.to_string());
                    }
                }
            }
        }

        let summary = if issue_lines.is_empty() {
            None
        } else {
            Some(truncate_log_tail(&issue_lines.join("\n"), 2_000, 40))
        };

        let mut log_excerpt = None;
        if let Some(lurl) = first_log_url {
            if let Ok(resp) = apply_auth(self.http.request(reqwest::Method::GET, &lurl), cred)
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

        (summary, log_excerpt)
    }
}

#[async_trait]
impl IssueTracker for AzureDevOpsClient {
    async fn list_issues(
        &self,
        scope: &IssueScope,
        cred: &ResolvedCredential,
        filter: &IssueListFilter,
    ) -> Result<IssuePage, SourceControlError> {
        let (default_org_base, _org, project) = parse_azure_issue_scope(&scope.host, &scope.scope)
            .ok_or_else(|| {
                SourceControlError::invalid_config(format!(
                    "Invalid Azure DevOps issue scope '{}'; expected 'org/project'.",
                    scope.scope
                ))
            })?;
        let org_base = self.org_base(&default_org_base);
        let limit = filter.limit.unwrap_or(30).clamp(1, 200);
        let page = filter.page.unwrap_or(1).max(1);
        let skip = (page - 1).saturating_mul(limit);
        let top = page.saturating_mul(limit).clamp(1, 200);

        let mut clauses = vec![format!("[System.TeamProject] = '{}'", wiql_escape(&project))];
        match filter.state.as_deref().unwrap_or("open") {
            "closed" => {
                clauses.push(
                    "[System.State] IN ('Closed', 'Done', 'Completed', 'Resolved')".to_string(),
                );
            }
            "all" => {}
            _ => {
                clauses.push(
                    "[System.State] NOT IN ('Closed', 'Done', 'Completed', 'Removed')".to_string(),
                );
            }
        }

        match filter.involvement.as_deref() {
            Some("assigned") => clauses.push("[System.AssignedTo] = @Me".to_string()),
            Some("authored") => clauses.push("[System.CreatedBy] = @Me".to_string()),
            _ => {}
        }

        if let Some(q) = filter
            .search
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if let Ok(id_num) = q.trim_start_matches("AB#").trim_start_matches('#').parse::<u64>() {
                clauses.push(format!("[System.Id] = {}", id_num));
            } else {
                clauses.push(format!("[System.Title] CONTAINS '{}'", wiql_escape(q)));
            }
        }

        if let Some(labels) = &filter.labels {
            for tag in labels.iter().map(|s| s.trim()).filter(|s| !s.is_empty()) {
                clauses.push(format!("[System.Tags] CONTAINS '{}'", wiql_escape(tag)));
            }
        }

        let wiql = format!(
            "SELECT [System.Id] FROM WorkItems WHERE {} ORDER BY [System.ChangedDate] DESC",
            clauses.join(" AND ")
        );

        let wiql_url = format!(
            "{}/{}/_apis/wit/wiql?$top={}&api-version={}",
            org_base,
            url_encode_segment(&project),
            top,
            API_VERSION
        );
        let (wiql_res, viewer_res) = tokio::join!(
            self.send_json(
                self.request(reqwest::Method::POST, &wiql_url, cred)
                    .json(&json!({ "query": wiql })),
                "query work items (WIQL)",
            ),
            self.current_user_identity(&org_base, cred),
        );
        let wiql_val = wiql_res?;
        let viewer = viewer_res.ok();

        let all_ids: Vec<u64> = wiql_val
            .get("workItems")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(|w| w.get("id").and_then(Value::as_u64))
                    .collect()
            })
            .unwrap_or_default();

        let ids: Vec<u64> = all_ids.into_iter().skip(skip).take(limit).collect();

        if ids.is_empty() {
            return Ok(IssuePage {
                items: Vec::new(),
                has_more: false,
                capabilities: issue_capabilities(),
            });
        }

        let has_more = ids.len() >= limit && skip.saturating_add(ids.len()) < 200;
        let batch_url = format!("{}/_apis/wit/workitemsbatch?api-version={}", org_base, API_VERSION);
        let batch_payload = json!({
            "ids": ids,
            "fields": [
                "System.Id",
                "System.Title",
                "System.State",
                "System.WorkItemType",
                "System.CreatedBy",
                "System.AssignedTo",
                "System.Tags",
                "System.CommentCount",
                "System.CreatedDate",
                "System.ChangedDate"
            ]
        });
        let batch_val = self
            .send_json(
                self.request(reqwest::Method::POST, &batch_url, cred)
                    .json(&batch_payload),
                "batch fetch work items",
            )
            .await?;

        let mut items = Vec::new();
        if let Some(arr) = batch_val.get("value").and_then(Value::as_array) {
            for wi in arr {
                if let Some(mut summary) =
                    parse_ado_work_item_summary(wi, &org_base, &project, viewer.as_ref())
                {
                    if filter.involvement.as_deref() == Some("assigned")
                        && summary.is_assigned_to_viewer.is_none()
                    {
                        summary.is_assigned_to_viewer = Some(true);
                    }
                    if filter.involvement.as_deref() == Some("authored")
                        && summary.is_authored_by_viewer.is_none()
                    {
                        summary.is_authored_by_viewer = Some(true);
                    }
                    items.push(summary);
                }
            }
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
        let (default_org_base, _org, project) = parse_azure_issue_scope(&scope.host, &scope.scope)
            .ok_or_else(|| {
                SourceControlError::invalid_config(format!(
                    "Invalid Azure DevOps issue scope '{}'.",
                    scope.scope
                ))
            })?;
        let org_base = self.org_base(&default_org_base);
        let id_str = key.trim().trim_start_matches("AB#").trim_start_matches('#');
        let proj_enc = url_encode_segment(&project);

        let wi_url = format!(
            "{}/{}/_apis/wit/workitems/{}?$expand=relations&api-version={}",
            org_base, proj_enc, id_str, API_VERSION
        );
        let comments_url = format!(
            "{}/{}/_apis/wit/workitems/{}/comments?api-version=7.1-preview.4",
            org_base, proj_enc, id_str
        );

        let (wi_res, comments_res, viewer_res) = tokio::join!(
            self.send_json(
                self.request(reqwest::Method::GET, &wi_url, cred),
                "get work item"
            ),
            self.send_json(
                self.request(reqwest::Method::GET, &comments_url, cred),
                "list work item comments"
            ),
            self.current_user_identity(&org_base, cred),
        );

        let wi_val = wi_res?;
        let viewer = viewer_res.ok();
        let summary = parse_ado_work_item_summary(&wi_val, &org_base, &project, viewer.as_ref())
            .ok_or_else(|| {
                SourceControlError::internal("Azure DevOps work item payload missing fields")
            })?;
        let body = wi_val
            .pointer("/fields/System.Description")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();

        // Extract linked pull requests from ArtifactLink relations
        let mut linked_pull_requests = Vec::new();
        if let Some(rels) = wi_val.get("relations").and_then(Value::as_array) {
            for rel in rels {
                let rel_type = rel.get("rel").and_then(Value::as_str).unwrap_or("");
                if rel_type != "ArtifactLink" {
                    continue;
                }
                let raw_url = rel.get("url").and_then(Value::as_str).unwrap_or("");
                if raw_url.contains("PullRequestId/") {
                    // Format: vstfs:///Git/PullRequestId/{projectId}%2F{repoId}%2F{prId}
                    let decoded = raw_url.replace("%2F", "/").replace("%2f", "/");
                    if let Some(pr_num) = decoded
                        .rsplit('/')
                        .next()
                        .and_then(|s| s.parse::<u64>().ok())
                    {
                        linked_pull_requests.push(IssueLinkedPullRequest {
                            number: pr_num,
                            title: rel
                                .pointer("/attributes/name")
                                .and_then(Value::as_str)
                                .map(str::to_string),
                            url: format!(
                                "{}/{}/_git/pullrequest/{}",
                                org_base, proj_enc, pr_num
                            ),
                            state: None,
                        });
                    }
                }
            }
        }

        // Fetch valid workflow states for this work item type
        let mut states = Vec::new();
        if let Some(wi_type) = &summary.work_item_type {
            let states_url = format!(
                "{}/{}/_apis/wit/workitemtypes/{}/states?api-version={}",
                org_base,
                proj_enc,
                url_encode_segment(wi_type),
                API_VERSION
            );
            if let Ok(val) = self
                .send_json(
                    self.request(reqwest::Method::GET, &states_url, cred),
                    "list work item states",
                )
                .await
            {
                if let Some(arr) = val.get("value").and_then(Value::as_array) {
                    for st in arr {
                        if let Some(name) = st.get("name").and_then(Value::as_str) {
                            let cat = match st.get("category").and_then(Value::as_str) {
                                Some("Completed") | Some("Removed") | Some("Resolved") => "closed",
                                Some("InProgress") => "in_progress",
                                _ => "open",
                            };
                            states.push(IssueStateOption {
                                name: name.to_string(),
                                category: cat.to_string(),
                            });
                        }
                    }
                }
            }
        }
        if states.is_empty() {
            states = vec![
                IssueStateOption {
                    name: "New".to_string(),
                    category: "open".to_string(),
                },
                IssueStateOption {
                    name: "Active".to_string(),
                    category: "in_progress".to_string(),
                },
                IssueStateOption {
                    name: "Resolved".to_string(),
                    category: "closed".to_string(),
                },
                IssueStateOption {
                    name: "Closed".to_string(),
                    category: "closed".to_string(),
                },
            ];
        }

        let comments = match comments_res {
            Ok(val) => val
                .get("comments")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .map(|c| IssueComment {
                            id: c
                                .get("id")
                                .and_then(Value::as_u64)
                                .map(|n| n.to_string())
                                .unwrap_or_default(),
                            author: parse_ado_actor(c.get("createdBy")),
                            body: c
                                .get("text")
                                .and_then(Value::as_str)
                                .unwrap_or_default()
                                .to_string(),
                            created_at: c
                                .get("createdDate")
                                .and_then(Value::as_str)
                                .unwrap_or_default()
                                .to_string(),
                            updated_at: c
                                .get("modifiedDate")
                                .and_then(Value::as_str)
                                .unwrap_or_default()
                                .to_string(),
                        })
                        .collect()
                })
                .unwrap_or_default(),
            _ => Vec::new(),
        };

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
        let (default_org_base, _org, project) = parse_azure_issue_scope(&scope.host, &scope.scope)
            .ok_or_else(|| {
                SourceControlError::invalid_config(format!(
                    "Invalid Azure DevOps issue scope '{}'.",
                    scope.scope
                ))
            })?;
        let org_base = self.org_base(&default_org_base);
        let wi_type = input
            .work_item_type
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Issue");

        let url = format!(
            "{}/{}/_apis/wit/workitems/${}?api-version={}",
            org_base,
            url_encode_segment(&project),
            url_encode_segment(wi_type),
            API_VERSION
        );

        let mut ops = vec![
            json!({
                "op": "add",
                "path": "/fields/System.Title",
                "value": input.title.trim()
            }),
            json!({
                "op": "add",
                "path": "/fields/System.Description",
                "value": input.body
            }),
        ];
        if let Some(labels) = &input.labels {
            let joined = labels
                .iter()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join("; ");
            if !joined.is_empty() {
                ops.push(json!({
                    "op": "add",
                    "path": "/fields/System.Tags",
                    "value": joined
                }));
            }
        }

        let val = self
            .send_json(
                self.request(reqwest::Method::POST, &url, cred)
                    .header("Content-Type", "application/json-patch+json")
                    .json(&ops),
                "create work item",
            )
            .await?;

        let mut summary = parse_ado_work_item_summary(&val, &org_base, &project, None)
            .ok_or_else(|| {
                SourceControlError::internal("Azure DevOps create work item response missing fields")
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
        let (default_org_base, _org, project) = parse_azure_issue_scope(&scope.host, &scope.scope)
            .ok_or_else(|| {
                SourceControlError::invalid_config(format!(
                    "Invalid Azure DevOps issue scope '{}'.",
                    scope.scope
                ))
            })?;
        let org_base = self.org_base(&default_org_base);
        let id_str = key.trim().trim_start_matches("AB#").trim_start_matches('#');
        let url = format!(
            "{}/{}/_apis/wit/workitems/{}/comments?api-version=7.1-preview.4",
            org_base,
            url_encode_segment(&project),
            id_str
        );
        let val = self
            .send_json(
                self.request(reqwest::Method::POST, &url, cred)
                    .json(&json!({ "text": body })),
                "comment on work item",
            )
            .await?;

        Ok(IssueComment {
            id: val
                .get("id")
                .and_then(Value::as_u64)
                .map(|n| n.to_string())
                .unwrap_or_default(),
            author: parse_ado_actor(val.get("createdBy")),
            body: val
                .get("text")
                .and_then(Value::as_str)
                .unwrap_or(body)
                .to_string(),
            created_at: val
                .get("createdDate")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            updated_at: val
                .get("modifiedDate")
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
        let (default_org_base, _org, project) = parse_azure_issue_scope(&scope.host, &scope.scope)
            .ok_or_else(|| {
                SourceControlError::invalid_config(format!(
                    "Invalid Azure DevOps issue scope '{}'.",
                    scope.scope
                ))
            })?;
        let org_base = self.org_base(&default_org_base);
        let id_str = key.trim().trim_start_matches("AB#").trim_start_matches('#');
        let url = format!(
            "{}/{}/_apis/wit/workitems/{}?api-version={}",
            org_base,
            url_encode_segment(&project),
            id_str,
            API_VERSION
        );
        let ops = json!([{
            "op": "replace",
            "path": "/fields/System.State",
            "value": state.trim()
        }]);
        self.send_json(
            self.request(reqwest::Method::PATCH, &url, cred)
                .header("Content-Type", "application/json-patch+json")
                .json(&ops),
            "update work item state",
        )
        .await?;
        Ok(())
    }
}
