use helix_core::source_control::remote::{
    list_git_branches, parse_azure_issue_scope, parse_azure_repo_path, parse_github_repo_path,
    parse_remote_url,
};
use helix_core::source_control::SourceControlProviderKind;

#[test]
fn parses_github_https_and_ssh_remotes() {
    let https = parse_remote_url("https://github.com/octocat/hello-world.git", None)
        .expect("should parse github https");
    assert_eq!(https.provider, SourceControlProviderKind::Github);
    assert_eq!(https.host, "github.com");
    assert_eq!(https.repo_path, "octocat/hello-world");
    assert_eq!(https.issue_scope, "octocat/hello-world");

    let ssh = parse_remote_url("git@github.com:octocat/hello-world.git", None)
        .expect("should parse github ssh");
    assert_eq!(ssh.provider, SourceControlProviderKind::Github);
    assert_eq!(ssh.host, "github.com");
    assert_eq!(ssh.repo_path, "octocat/hello-world");

    let ghe = parse_remote_url("https://acme.ghe.com/team/service", None)
        .expect("should parse ghe.com");
    assert_eq!(ghe.provider, SourceControlProviderKind::Github);
    assert_eq!(ghe.host, "acme.ghe.com");
    assert_eq!(ghe.repo_path, "team/service");

    let custom_ghe = parse_remote_url(
        "git@git.corp.internal:platform/core.git",
        Some(SourceControlProviderKind::Github),
    )
    .expect("should parse hinted custom GHE");
    assert_eq!(custom_ghe.provider, SourceControlProviderKind::Github);
    assert_eq!(custom_ghe.host, "git.corp.internal");
    assert_eq!(custom_ghe.repo_path, "platform/core");
}

#[test]
fn parses_azure_devops_https_ssh_legacy_and_self_hosted_remotes() {
    let https = parse_remote_url(
        "https://dev.azure.com/myorg/My%20Project/_git/my-repo",
        None,
    )
    .expect("should parse ADO https");
    assert_eq!(https.provider, SourceControlProviderKind::AzureDevops);
    assert_eq!(https.host, "dev.azure.com");
    assert_eq!(https.repo_path, "myorg/My Project/my-repo");
    assert_eq!(https.issue_scope, "myorg/My Project");

    let ssh = parse_remote_url("git@ssh.dev.azure.com:v3/myorg/My%20Project/my-repo", None)
        .expect("should parse ADO ssh");
    assert_eq!(ssh.provider, SourceControlProviderKind::AzureDevops);
    assert_eq!(ssh.host, "dev.azure.com");
    assert_eq!(ssh.repo_path, "myorg/My Project/my-repo");
    assert_eq!(ssh.issue_scope, "myorg/My Project");

    let shorthand = parse_remote_url("https://dev.azure.com/myorg/_git/solo-repo", None)
        .expect("should parse ADO shorthand");
    assert_eq!(shorthand.repo_path, "myorg/solo-repo/solo-repo");
    assert_eq!(shorthand.issue_scope, "myorg/solo-repo");

    let legacy = parse_remote_url(
        "https://contoso.visualstudio.com/DefaultCollection/WebApp/_git/api",
        None,
    )
    .expect("should parse legacy visualstudio.com");
    assert_eq!(legacy.provider, SourceControlProviderKind::AzureDevops);
    assert_eq!(legacy.host, "dev.azure.com");
    assert_eq!(legacy.repo_path, "contoso/WebApp/api");
    assert_eq!(legacy.issue_scope, "contoso/WebApp");

    let self_hosted = parse_remote_url(
        "https://ado.corp.local/DefaultCollection/Payments/_git/ledger",
        None,
    )
    .expect("should parse self-hosted ADO Server");
    assert_eq!(self_hosted.provider, SourceControlProviderKind::AzureDevops);
    assert_eq!(self_hosted.host, "ado.corp.local");
    assert_eq!(self_hosted.repo_path, "DefaultCollection/Payments/ledger");
    assert_eq!(self_hosted.issue_scope, "DefaultCollection/Payments");
}

#[test]
fn parses_repo_path_and_issue_scope_helpers() {
    assert_eq!(
        parse_github_repo_path("octocat/hello.git"),
        Some(("octocat".to_string(), "hello".to_string()))
    );
    assert_eq!(parse_github_repo_path("invalid"), None);

    let coords = parse_azure_repo_path("dev.azure.com", "myorg/My Project/my-repo")
        .expect("should parse ADO coords");
    assert_eq!(coords.organization, "myorg");
    assert_eq!(coords.project, "My Project");
    assert_eq!(coords.repository, "my-repo");
    assert_eq!(coords.org_base_url(), "https://dev.azure.com/myorg");

    let (org_base, org, proj) =
        parse_azure_issue_scope("dev.azure.com", "myorg/My Project").expect("should parse scope");
    assert_eq!(org_base, "https://dev.azure.com/myorg");
    assert_eq!(org, "myorg");
    assert_eq!(proj, "My Project");
}

#[test]
fn lists_local_git_branches_with_current_branch_first() {
    let tmp = std::env::temp_dir().join(format!("helix-branches-test-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&tmp).unwrap();
    let dir = tmp.to_string_lossy().to_string();

    let run_git = |args: &[&str]| {
        let status = std::process::Command::new("git")
            .arg("-C")
            .arg(&dir)
            .args(args)
            .output()
            .expect("run git");
        assert!(
            status.status.success(),
            "git {:?} failed: {}",
            args,
            String::from_utf8_lossy(&status.stderr)
        );
    };

    run_git(&["init", "-b", "main"]);
    run_git(&["config", "user.email", "test@example.com"]);
    run_git(&["config", "user.name", "Test"]);
    std::fs::write(tmp.join("README.md"), "hello").unwrap();
    run_git(&["add", "."]);
    run_git(&["commit", "-m", "init"]);
    run_git(&["checkout", "-b", "feat/pr-branches"]);

    let res = list_git_branches(&dir);
    assert_eq!(res.current_branch.as_deref(), Some("feat/pr-branches"));
    assert_eq!(res.branches.first().map(String::as_str), Some("feat/pr-branches"));
    assert!(res.branches.contains(&"main".to_string()));

    let _ = std::fs::remove_dir_all(&tmp);
}
