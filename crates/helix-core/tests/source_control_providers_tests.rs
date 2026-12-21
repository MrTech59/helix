use std::sync::Arc;

use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpListener;
use zeroize::Zeroizing;

use helix_core::db::init_memory_db;
use helix_core::secrets::SecretStore;
use helix_core::source_control::azure_devops::AzureDevOpsClient;
use helix_core::source_control::credentials::{CredentialScheme, ResolvedCredential};
use helix_core::source_control::github::GitHubClient;
use helix_core::source_control::mcp::SourceControlMcpServer;
use helix_core::source_control::{
    CreateIssueInput, CreatePullRequestInput, IssueListFilter, IssueScope, IssueTracker,
    MergeMethod, PullRequestListFilter, PullRequestProvider, RepoTarget, ReviewVerdict,
    SourceControlManager,
};

async fn spawn_mock_http_server(
    handler: impl Fn(String, String, String) -> (u16, Value) + Send + Sync + 'static,
) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let handler = Arc::new(handler);

    tokio::spawn(async move {
        loop {
            let Ok((mut stream, _)) = listener.accept().await else {
                break;
            };
            let h = Arc::clone(&handler);
            tokio::spawn(async move {
                let mut reader = BufReader::new(&mut stream);
                let mut req_line = String::new();
                if reader.read_line(&mut req_line).await.unwrap_or(0) == 0 {
                    return;
                }
                let parts: Vec<&str> = req_line.split_whitespace().collect();
                if parts.len() < 2 {
                    return;
                }
                let method = parts[0].to_string();
                let target = parts[1].to_string();
                let mut content_len = 0usize;
                loop {
                    let mut line = String::new();
                    let n = reader.read_line(&mut line).await.unwrap_or(0);
                    if n == 0 || line == "\r\n" || line == "\n" {
                        break;
                    }
                    if let Some((k, v)) = line.split_once(':') {
                        if k.trim().eq_ignore_ascii_case("content-length") {
                            content_len = v.trim().parse().unwrap_or(0);
                        }
                    }
                }
                let mut body_bytes = vec![0u8; content_len];
                if content_len > 0 {
                    let _ = reader.read_exact(&mut body_bytes).await;
                }
                let body = String::from_utf8_lossy(&body_bytes).to_string();
                let (status, resp_val) = h(method, target, body);
                let resp_body = resp_val.to_string();
                let reason = if status < 300 { "OK" } else { "Error" };
                let resp = format!(
                    "HTTP/1.1 {} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    status,
                    reason,
                    resp_body.len(),
                    resp_body
                );
                let s = reader.into_inner();
                let _ = s.write_all(resp.as_bytes()).await;
                let _ = s.flush().await;
            });
        }
    });

    format!("http://127.0.0.1:{}", port)
}

fn dummy_cred(scheme: CredentialScheme) -> ResolvedCredential {
    ResolvedCredential {
        token: Zeroizing::new("test-token".to_string()),
        scheme,
        source: "secret",
    }
}

#[tokio::test]
async fn github_provider_prs_and_issues_roundtrip() {
    let base = spawn_mock_http_server(|method, path, _body| {
        if method == "GET" && path == "/user" {
            return (200, json!({ "login": "octocat" }));
        }
        if method == "GET" && path.starts_with("/repos/acme/app/pulls?") {
            return (
                200,
                json!([{
                    "number": 7,
                    "title": "Add PR support",
                    "html_url": "https://github.com/acme/app/pull/7",
                    "state": "open",
                    "draft": false,
                    "head": { "ref": "feat/pr", "sha": "abc123" },
                    "base": { "ref": "main" },
                    "user": { "login": "octocat" },
                    "labels": [{ "name": "enhancement", "color": "0e8a16" }],
                    "created_at": "2026-01-01T00:00:00Z",
                    "updated_at": "2026-01-02T00:00:00Z"
                }]),
            );
        }
        if method == "GET" && path == "/repos/acme/app/pulls/7" {
            return (
                200,
                json!({
                    "number": 7,
                    "title": "Add PR support",
                    "body": "Implements GitHub & ADO",
                    "html_url": "https://github.com/acme/app/pull/7",
                    "state": "open",
                    "draft": false,
                    "mergeable": true,
                    "head": { "ref": "feat/pr", "sha": "abc123" },
                    "base": { "ref": "main" },
                    "user": { "login": "octocat" },
                    "requested_reviewers": [],
                    "labels": [],
                    "created_at": "2026-01-01T00:00:00Z",
                    "updated_at": "2026-01-02T00:00:00Z"
                }),
            );
        }
        if method == "GET" && path.starts_with("/repos/acme/app/issues/7/comments") {
            return (
                200,
                json!([{
                    "id": 101,
                    "user": { "login": "reviewer" },
                    "body": "Looks great!",
                    "created_at": "2026-01-02T01:00:00Z",
                    "updated_at": "2026-01-02T01:00:00Z"
                }]),
            );
        }
        if method == "GET" && path.starts_with("/repos/acme/app/pulls/7/comments") {
            return (200, json!([]));
        }
        if method == "GET" && path.starts_with("/repos/acme/app/pulls/7/reviews") {
            return (
                200,
                json!([{
                    "user": { "login": "reviewer" },
                    "state": "APPROVED"
                }]),
            );
        }
        if method == "GET" && path.starts_with("/repos/acme/app/commits/abc123/check-runs") {
            return (
                200,
                json!({
                    "check_runs": [{
                        "name": "CI",
                        "status": "completed",
                        "conclusion": "success",
                        "html_url": "https://github.com/acme/app/runs/1"
                    }]
                }),
            );
        }
        if method == "GET" && path.starts_with("/repos/acme/app/pulls/7/files") {
            return (
                200,
                json!([{
                    "filename": "src/lib.rs",
                    "status": "modified",
                    "additions": 10,
                    "deletions": 2,
                    "patch": "@@ -1,2 +1,10 @@\n+pub mod source_control;"
                }]),
            );
        }
        if method == "POST" && path == "/repos/acme/app/pulls" {
            return (
                201,
                json!({
                    "number": 8,
                    "title": "New PR",
                    "html_url": "https://github.com/acme/app/pull/8",
                    "state": "open",
                    "draft": true,
                    "head": { "ref": "feat/new" },
                    "base": { "ref": "main" },
                    "created_at": "2026-01-03T00:00:00Z",
                    "updated_at": "2026-01-03T00:00:00Z"
                }),
            );
        }
        if method == "POST" && path == "/repos/acme/app/issues/7/comments" {
            return (
                201,
                json!({
                    "id": 202,
                    "user": { "login": "octocat" },
                    "body": "Ship it",
                    "created_at": "2026-01-03T00:00:00Z",
                    "updated_at": "2026-01-03T00:00:00Z"
                }),
            );
        }
        if method == "POST" && path == "/repos/acme/app/pulls/7/reviews" {
            return (200, json!({ "id": 1 }));
        }
        if method == "PUT" && path == "/repos/acme/app/pulls/7/merge" {
            return (200, json!({ "merged": true }));
        }
        if method == "GET" && path.starts_with("/repos/acme/app/issues?") {
            return (
                200,
                json!([
                    {
                        "number": 7,
                        "title": "PR disguised as issue",
                        "pull_request": { "url": "..." },
                        "state": "open"
                    },
                    {
                        "number": 12,
                        "title": "Fix login bug",
                        "html_url": "https://github.com/acme/app/issues/12",
                        "state": "open",
                        "user": { "login": "alice" },
                        "assignees": [{ "login": "bob" }],
                        "labels": [{ "name": "bug", "color": "d73a4a" }],
                        "comments": 1,
                        "created_at": "2026-01-01T00:00:00Z",
                        "updated_at": "2026-01-02T00:00:00Z"
                    }
                ]),
            );
        }
        if method == "GET" && path == "/repos/acme/app/issues/12" {
            return (
                200,
                json!({
                    "number": 12,
                    "title": "Fix login bug",
                    "body": "Steps to reproduce",
                    "html_url": "https://github.com/acme/app/issues/12",
                    "state": "open",
                    "user": { "login": "alice" },
                    "assignees": [],
                    "labels": [],
                    "comments": 0,
                    "created_at": "2026-01-01T00:00:00Z",
                    "updated_at": "2026-01-02T00:00:00Z"
                }),
            );
        }
        if method == "GET" && path.starts_with("/repos/acme/app/issues/12/comments") {
            return (200, json!([]));
        }
        if method == "POST" && path == "/repos/acme/app/issues" {
            return (
                201,
                json!({
                    "number": 13,
                    "title": "Created issue",
                    "html_url": "https://github.com/acme/app/issues/13",
                    "state": "open",
                    "created_at": "2026-01-03T00:00:00Z",
                    "updated_at": "2026-01-03T00:00:00Z"
                }),
            );
        }
        if method == "PATCH" && path == "/repos/acme/app/issues/12" {
            return (200, json!({ "number": 12, "state": "closed" }));
        }
        (404, json!({ "message": format!("unhandled {} {}", method, path) }))
    })
    .await;

    let client = GitHubClient::new(reqwest::Client::new(), Some(base));
    let cred = dummy_cred(CredentialScheme::Bearer);
    let target = RepoTarget {
        host: "github.com".to_string(),
        repo_path: "acme/app".to_string(),
    };
    let scope = IssueScope {
        host: "github.com".to_string(),
        scope: "acme/app".to_string(),
    };

    assert_eq!(client.probe_viewer("github.com", &cred).await.unwrap(), "octocat");

    let page = client
        .list_pull_requests(&target, &cred, &PullRequestListFilter::default())
        .await
        .unwrap();
    assert_eq!(page.items.len(), 1);
    assert_eq!(page.items[0].number, 7);

    let detail = client.get_pull_request(&target, &cred, 7).await.unwrap();
    assert_eq!(detail.summary.review_decision.as_deref(), Some("approved"));
    assert_eq!(detail.summary.checks_state.as_deref(), Some("passing"));
    assert_eq!(detail.comments.len(), 1);

    let diff = client.get_pull_request_diff(&target, &cred, 7).await.unwrap();
    assert_eq!(diff.len(), 1);
    assert_eq!(diff[0].path, "src/lib.rs");

    let created = client
        .create_pull_request(
            &target,
            &cred,
            &CreatePullRequestInput {
                title: "New PR".to_string(),
                body: "desc".to_string(),
                head_branch: "feat/new".to_string(),
                base_branch: "main".to_string(),
                is_draft: Some(true),
            },
        )
        .await
        .unwrap();
    assert_eq!(created.number, 8);
    assert!(created.is_draft);

    let comment = client
        .comment_on_pull_request(&target, &cred, 7, "Ship it", None)
        .await
        .unwrap();
    assert_eq!(comment.id, "202");

    client
        .submit_review(&target, &cred, 7, ReviewVerdict::Approve, Some("LGTM"))
        .await
        .unwrap();
    client
        .merge_pull_request(&target, &cred, 7, MergeMethod::Squash, None)
        .await
        .unwrap();

    // Issues should exclude the PR item (#7)
    let issues = client
        .list_issues(&scope, &cred, &IssueListFilter::default())
        .await
        .unwrap();
    assert_eq!(issues.items.len(), 1);
    assert_eq!(issues.items[0].display_key, "#12");

    let issue_detail = client.get_issue(&scope, &cred, "12").await.unwrap();
    assert_eq!(issue_detail.body, "Steps to reproduce");
    assert_eq!(issue_detail.states.len(), 2);

    let created_issue = client
        .create_issue(
            &scope,
            &cred,
            &CreateIssueInput {
                title: "Created issue".to_string(),
                body: "details".to_string(),
                labels: Some(vec!["bug".to_string()]),
                work_item_type: None,
            },
        )
        .await
        .unwrap();
    assert_eq!(created_issue.key, "13");

    client
        .update_issue_state(&scope, &cred, "12", "closed")
        .await
        .unwrap();
}

#[tokio::test]
async fn azure_devops_provider_prs_and_work_items_roundtrip() {
    let base = spawn_mock_http_server(|method, path, _body| {
        if method == "GET" && path.starts_with("/_apis/connectionData") {
            return (
                200,
                json!({
                    "authenticatedUser": {
                        "id": "user-guid-1",
                        "providerDisplayName": "Jane Doe"
                    }
                }),
            );
        }
        if method == "GET"
            && path.starts_with("/MyProj/_apis/git/repositories/my-repo/pullrequests?")
        {
            return (
                200,
                json!({
                    "value": [{
                        "pullRequestId": 55,
                        "title": "ADO Feature PR",
                        "status": "active",
                        "isDraft": false,
                        "sourceRefName": "refs/heads/feat/ado",
                        "targetRefName": "refs/heads/main",
                        "creationDate": "2026-01-01T00:00:00Z",
                        "createdBy": { "displayName": "Jane Doe", "uniqueName": "jane@corp.com" },
                        "reviewers": [{ "displayName": "Bob", "uniqueName": "bob@corp.com", "vote": 10 }]
                    }]
                }),
            );
        }
        if method == "GET"
            && path.starts_with("/MyProj/_apis/git/repositories/my-repo/pullrequests/55?")
        {
            return (
                200,
                json!({
                    "pullRequestId": 55,
                    "title": "ADO Feature PR",
                    "description": "Adds ADO support",
                    "status": "active",
                    "mergeStatus": "succeeded",
                    "sourceRefName": "refs/heads/feat/ado",
                    "targetRefName": "refs/heads/main",
                    "lastMergeSourceCommit": { "commitId": "deadbeef" },
                    "creationDate": "2026-01-01T00:00:00Z",
                    "createdBy": { "displayName": "Jane Doe", "uniqueName": "jane@corp.com" },
                    "reviewers": [{ "displayName": "Bob", "uniqueName": "bob@corp.com", "vote": 10 }]
                }),
            );
        }
        if method == "GET"
            && path.starts_with("/MyProj/_apis/git/repositories/my-repo/pullrequests/55/threads")
        {
            return (
                200,
                json!({
                    "value": [{
                        "id": 10,
                        "status": "active",
                        "threadContext": { "filePath": "/src/main.rs", "rightFileStart": { "line": 42 } },
                        "comments": [
                            { "id": 1, "commentType": "system", "content": "Policy updated" },
                            { "id": 2, "commentType": "text", "content": "Nit: rename var", "author": { "displayName": "Bob", "uniqueName": "bob@corp.com" }, "publishedDate": "2026-01-02T00:00:00Z" }
                        ]
                    }]
                }),
            );
        }
        if method == "GET"
            && path.starts_with("/MyProj/_apis/git/repositories/my-repo/pullrequests/55/statuses")
        {
            return (
                200,
                json!({
                    "value": [{
                        "state": "succeeded",
                        "description": "Build passed",
                        "context": { "name": "Azure Pipelines" }
                    }]
                }),
            );
        }
        if method == "GET"
            && path.starts_with("/MyProj/_apis/git/repositories/my-repo/pullrequests/55/iterations/1/changes")
        {
            return (
                200,
                json!({
                    "changeEntries": [{
                        "changeType": "edit",
                        "item": { "path": "/src/main.rs" }
                    }]
                }),
            );
        }
        if method == "GET"
            && path.starts_with("/MyProj/_apis/git/repositories/my-repo/pullrequests/55/iterations")
        {
            return (200, json!({ "value": [{ "id": 1 }] }));
        }
        if method == "PUT"
            && path.starts_with("/MyProj/_apis/git/repositories/my-repo/pullrequests/55/reviewers/user-guid-1")
        {
            return (200, json!({ "vote": 10 }));
        }
        if method == "PATCH"
            && path.starts_with("/MyProj/_apis/git/repositories/my-repo/pullrequests/55?")
        {
            return (200, json!({ "status": "completed" }));
        }
        if method == "POST" && path.starts_with("/MyProj/_apis/wit/wiql") {
            return (200, json!({ "workItems": [{ "id": 1001 }] }));
        }
        if method == "POST" && path.starts_with("/_apis/wit/workitemsbatch") {
            return (
                200,
                json!({
                    "value": [{
                        "id": 1001,
                        "fields": {
                            "System.Title": "Fix billing timeout",
                            "System.State": "Active",
                            "System.WorkItemType": "Bug",
                            "System.Tags": "backend; urgent",
                            "System.CommentCount": 2,
                            "System.CreatedDate": "2026-01-01T00:00:00Z",
                            "System.ChangedDate": "2026-01-02T00:00:00Z"
                        }
                    }]
                }),
            );
        }
        if method == "GET" && path.starts_with("/MyProj/_apis/wit/workitems/1001?") {
            return (
                200,
                json!({
                    "id": 1001,
                    "fields": {
                        "System.Title": "Fix billing timeout",
                        "System.Description": "Timeouts under load",
                        "System.State": "Active",
                        "System.WorkItemType": "Bug",
                        "System.Tags": "backend",
                        "System.CreatedDate": "2026-01-01T00:00:00Z",
                        "System.ChangedDate": "2026-01-02T00:00:00Z"
                    },
                    "relations": [{
                        "rel": "ArtifactLink",
                        "url": "vstfs:///Git/PullRequestId/projguid%2Frepoguid%2F55",
                        "attributes": { "name": "Pull Request" }
                    }]
                }),
            );
        }
        if method == "GET" && path.starts_with("/MyProj/_apis/wit/workitems/1001/comments") {
            return (
                200,
                json!({
                    "comments": [{
                        "id": 5,
                        "text": "Investigating now",
                        "createdBy": { "displayName": "Jane Doe", "uniqueName": "jane@corp.com" },
                        "createdDate": "2026-01-02T00:00:00Z",
                        "modifiedDate": "2026-01-02T00:00:00Z"
                    }]
                }),
            );
        }
        if method == "GET" && path.starts_with("/MyProj/_apis/wit/workitemtypes/Bug/states") {
            return (
                200,
                json!({
                    "value": [
                        { "name": "New", "category": "Proposed" },
                        { "name": "Active", "category": "InProgress" },
                        { "name": "Resolved", "category": "Resolved" },
                        { "name": "Closed", "category": "Completed" }
                    ]
                }),
            );
        }
        if method == "PATCH" && path.starts_with("/MyProj/_apis/wit/workitems/1001?") {
            return (200, json!({ "id": 1001 }));
        }
        (404, json!({ "message": format!("unhandled {} {}", method, path) }))
    })
    .await;

    let client = AzureDevOpsClient::new(reqwest::Client::new(), Some(base));
    let cred = dummy_cred(CredentialScheme::BasicPat);
    let target = RepoTarget {
        host: "dev.azure.com".to_string(),
        repo_path: "myorg/MyProj/my-repo".to_string(),
    };
    let scope = IssueScope {
        host: "dev.azure.com".to_string(),
        scope: "myorg/MyProj".to_string(),
    };

    assert_eq!(
        client
            .probe_viewer("dev.azure.com", Some("myorg"), &cred)
            .await
            .unwrap(),
        "Jane Doe"
    );

    let prs = client
        .list_pull_requests(&target, &cred, &PullRequestListFilter::default())
        .await
        .unwrap();
    assert_eq!(prs.items.len(), 1);
    assert_eq!(prs.items[0].number, 55);
    assert_eq!(prs.items[0].head_branch, "feat/ado");

    let pr_detail = client.get_pull_request(&target, &cred, 55).await.unwrap();
    assert_eq!(pr_detail.comments.len(), 1); // system comment skipped
    assert_eq!(pr_detail.comments[0].file_path.as_deref(), Some("src/main.rs"));
    assert_eq!(pr_detail.checks.len(), 1);
    assert_eq!(pr_detail.summary.checks_state.as_deref(), Some("passing"));

    let diff = client.get_pull_request_diff(&target, &cred, 55).await.unwrap();
    assert_eq!(diff.len(), 1);
    assert_eq!(diff[0].path, "src/main.rs");

    client
        .submit_review(&target, &cred, 55, ReviewVerdict::Approve, None)
        .await
        .unwrap();
    client
        .merge_pull_request(&target, &cred, 55, MergeMethod::Squash, Some("Merge PR 55"))
        .await
        .unwrap();

    let issues = client
        .list_issues(&scope, &cred, &IssueListFilter::default())
        .await
        .unwrap();
    assert_eq!(issues.items.len(), 1);
    assert_eq!(issues.items[0].display_key, "AB#1001");
    assert_eq!(issues.items[0].work_item_type.as_deref(), Some("Bug"));
    assert_eq!(issues.items[0].labels.len(), 2);

    let wi_detail = client.get_issue(&scope, &cred, "AB#1001").await.unwrap();
    assert_eq!(wi_detail.linked_pull_requests.len(), 1);
    assert_eq!(wi_detail.linked_pull_requests[0].number, 55);
    assert_eq!(wi_detail.states.len(), 4);
    assert_eq!(wi_detail.comments.len(), 1);

    client
        .update_issue_state(&scope, &cred, "1001", "Resolved")
        .await
        .unwrap();
}

#[tokio::test]
async fn source_control_mcp_server_lists_tools() {
    let db = init_memory_db().await.unwrap();
    let secrets = Arc::new(SecretStore::ephemeral());
    let mgr = Arc::new(SourceControlManager::default());
    let srv = SourceControlMcpServer::start(db, secrets, mgr)
        .await
        .expect("start mcp server");

    let http = reqwest::Client::new();
    let auth = format!("Bearer {}", srv.bearer_token());

    // Verify 401/403/202 hardening and no CORS headers
    let unauth = http
        .post(srv.url())
        .json(&json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} }))
        .send()
        .await
        .unwrap();
    assert_eq!(unauth.status(), reqwest::StatusCode::UNAUTHORIZED);
    assert!(unauth.headers().get("access-control-allow-origin").is_none());

    let origin_rej = http
        .post(srv.url())
        .header("Authorization", &auth)
        .header("Origin", "https://evil.example")
        .json(&json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} }))
        .send()
        .await
        .unwrap();
    assert_eq!(origin_rej.status(), reqwest::StatusCode::FORBIDDEN);

    let notif = http
        .post(srv.url())
        .header("Authorization", &auth)
        .json(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized", "params": {} }))
        .send()
        .await
        .unwrap();
    assert_eq!(notif.status(), reqwest::StatusCode::ACCEPTED);
    assert!(notif.text().await.unwrap().is_empty());

    let init_resp: Value = http
        .post(srv.url())
        .header("Authorization", &auth)
        .json(&json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        init_resp.pointer("/result/serverInfo/name").and_then(Value::as_str),
        Some("helix-source-control")
    );
    assert_eq!(
        init_resp.pointer("/result/serverInfo/version").and_then(Value::as_str),
        Some(env!("CARGO_PKG_VERSION"))
    );

    let tools_resp: Value = http
        .post(srv.url())
        .header("Authorization", &auth)
        .json(&json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {} }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let tools = tools_resp
        .pointer("/result/tools")
        .and_then(Value::as_array)
        .expect("tools array");
    assert!(tools.iter().any(|t| t["name"] == "pr_list"));
    assert!(tools.iter().any(|t| t["name"] == "issue_list"));
    assert!(tools.iter().any(|t| t["name"] == "pr_merge"));
    assert!(tools.iter().any(|t| t["name"] == "issue_set_state"));
}

#[tokio::test]
async fn list_all_pull_requests_combines_github_and_ado_with_partial_errors() {
    use helix_core::source_control::credentials::CredentialResolver;
    use helix_core::source_control::{
        upsert_project_source_control, upsert_source_control_config, CrossProjectPullRequestFilter,
        SourceControlProviderKind,
    };

    let gh_base = spawn_mock_http_server(|method, path, _body| {
        if method == "GET" && path.starts_with("/repos/acme/alpha/pulls") {
            return (
                200,
                json!([{
                    "number": 12,
                    "title": "GitHub Feature",
                    "html_url": "https://github.com/acme/alpha/pull/12",
                    "state": "open",
                    "draft": false,
                    "head": { "ref": "feat/gh", "sha": "aaa111" },
                    "base": { "ref": "main" },
                    "user": { "login": "octocat" },
                    "labels": [],
                    "created_at": "2026-02-01T10:00:00Z",
                    "updated_at": "2026-02-02T10:00:00Z"
                }]),
            );
        }
        if method == "GET" && path.starts_with("/repos/acme/broken/pulls") {
            return (401, json!({ "message": "Bad credentials" }));
        }
        (404, json!({ "message": "not found" }))
    })
    .await;

    let ado_base = spawn_mock_http_server(|method, path, _body| {
        if method == "GET"
            && path.contains("/myproj/_apis/git/repositories/beta/pullrequests")
        {
            return (
                200,
                json!({
                    "value": [{
                        "pullRequestId": 44,
                        "title": "ADO Hotfix",
                        "status": "active",
                        "isDraft": true,
                        "sourceRefName": "refs/heads/fix/ado",
                        "targetRefName": "refs/heads/main",
                        "createdBy": { "uniqueName": "dev@corp.com", "displayName": "Dev User" },
                        "creationDate": "2026-02-03T12:00:00Z",
                        "closedDate": null
                    }]
                }),
            );
        }
        (404, json!({ "message": "not found" }))
    })
    .await;

    let db = init_memory_db().await.unwrap();
    let secrets = Arc::new(SecretStore::ephemeral());
    secrets
        .upsert_secret(&db, "gh_pat", "tok_gh", None)
        .await
        .unwrap();
    secrets
        .upsert_secret(&db, "ado_pat", "tok_ado", None)
        .await
        .unwrap();

    upsert_source_control_config(
        &db,
        SourceControlProviderKind::Github,
        "github.com",
        "secret",
        "gh_pat",
        true,
    )
    .await
    .unwrap();
    upsert_source_control_config(
        &db,
        SourceControlProviderKind::AzureDevops,
        "dev.azure.com",
        "secret",
        "ado_pat",
        true,
    )
    .await
    .unwrap();

    let p_gh = helix_core::service::create_project(
        &db,
        "Alpha GH".into(),
        "".into(),
        "".into(),
        "".into(),
        None,
        None,
        None,
    )
    .await
    .unwrap();
    let p_ado = helix_core::service::create_project(
        &db,
        "Beta ADO".into(),
        "".into(),
        "".into(),
        "".into(),
        None,
        None,
        None,
    )
    .await
    .unwrap();
    let p_err = helix_core::service::create_project(
        &db,
        "Broken GH".into(),
        "".into(),
        "".into(),
        "".into(),
        None,
        None,
        None,
    )
    .await
    .unwrap();

    upsert_project_source_control(
        &db,
        &p_gh.id,
        SourceControlProviderKind::Github,
        "github.com",
        "acme/alpha",
        "acme/alpha",
        "main",
        false,
        true,
    )
    .await
    .unwrap();
    upsert_project_source_control(
        &db,
        &p_ado.id,
        SourceControlProviderKind::AzureDevops,
        "dev.azure.com",
        "myorg/myproj/beta",
        "myorg/myproj",
        "main",
        false,
        true,
    )
    .await
    .unwrap();
    upsert_project_source_control(
        &db,
        &p_err.id,
        SourceControlProviderKind::Github,
        "github.com",
        "acme/broken",
        "acme/broken",
        "main",
        false,
        true,
    )
    .await
    .unwrap();

    let mgr = SourceControlManager {
        credentials: CredentialResolver::default(),
        github: GitHubClient::new(reqwest::Client::new(), Some(gh_base)),
        azure_devops: AzureDevOpsClient::new(reqwest::Client::new(), Some(ado_base)),
    };

    let page = mgr
        .list_all_pull_requests(
            &db,
            &secrets,
            &CrossProjectPullRequestFilter {
                state: Some("open".into()),
                ..Default::default()
            },
        )
        .await
        .unwrap();

    assert_eq!(page.configured_project_count, 3);
    assert_eq!(page.items.len(), 2);
    assert_eq!(page.errors.len(), 1);
    assert_eq!(page.errors[0].project_id, p_err.id);
    // Sorted by updated_at desc: ADO PR (2026-02-03) before GH PR (2026-02-02)
    assert_eq!(page.items[0].project_id, p_ado.id);
    assert_eq!(page.items[0].pr.number, 44);
    assert_eq!(page.items[1].project_id, p_gh.id);
    assert_eq!(page.items[1].pr.number, 12);

    // Provider filter
    let gh_only = mgr
        .list_all_pull_requests(
            &db,
            &secrets,
            &CrossProjectPullRequestFilter {
                provider: Some("github".into()),
                ..Default::default()
            },
        )
        .await
        .unwrap();
    assert_eq!(gh_only.configured_project_count, 2);
    assert_eq!(gh_only.items.len(), 1);
    assert_eq!(gh_only.items[0].project_id, p_gh.id);
}
