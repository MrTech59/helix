use helix_acp_harness_lib::commands::{
    native_browser_webview_label, parse_native_browser_url, resolve_external_browser_target,
    ExternalBrowserTarget,
};

#[test]
fn sanitizes_session_id_for_native_browser_webview_label() {
    assert_eq!(
        native_browser_webview_label("sess-123_abc"),
        "helix-browser-sess-123_abc"
    );
    assert_eq!(
        native_browser_webview_label("bad/chars:here!"),
        "helix-browser-badcharshere"
    );
    assert_eq!(native_browser_webview_label("///"), "helix-browser-default");
    let long_id = "a".repeat(60);
    let label = native_browser_webview_label(&long_id);
    assert_eq!(label, format!("helix-browser-{}", "a".repeat(40)));
}

#[test]
fn parse_native_browser_url_allows_http_https_file_and_local_paths() {
    assert_eq!(
        parse_native_browser_url("https://example.com").unwrap().as_str(),
        "https://example.com/"
    );
    assert_eq!(
        parse_native_browser_url("http://127.0.0.1:8765/index.html")
            .unwrap()
            .as_str(),
        "http://127.0.0.1:8765/index.html"
    );
    assert_eq!(
        parse_native_browser_url("file:///C:/dev/report.html")
            .unwrap()
            .as_str(),
        "file:///C:/dev/report.html"
    );
    assert_eq!(
        parse_native_browser_url(r"C:\dev\my game.html")
            .unwrap()
            .as_str(),
        "file:///C:/dev/my%20game.html"
    );
    assert_eq!(parse_native_browser_url("").unwrap().as_str(), "about:blank");
    assert!(parse_native_browser_url("file:///").is_err());
    assert!(parse_native_browser_url("file://evil/share/index.html").is_err());
    assert!(parse_native_browser_url("javascript:alert(1)").is_err());
    assert!(parse_native_browser_url("ftp://example.com/a.html").is_err());
}

#[test]
fn resolve_external_browser_target_handles_web_urls_and_local_files() {
    assert_eq!(
        resolve_external_browser_target("https://example.com/game").unwrap(),
        ExternalBrowserTarget::Url("https://example.com/game".to_string())
    );
    #[cfg(windows)]
    {
        assert_eq!(
            resolve_external_browser_target(r#""C:\dev\flappbird2\index.html""#).unwrap(),
            ExternalBrowserTarget::FilePath(std::path::PathBuf::from(
                r"C:\dev\flappbird2\index.html"
            ))
        );
        assert_eq!(
            resolve_external_browser_target("file:///C:/dev/my%20game/index.html").unwrap(),
            ExternalBrowserTarget::FilePath(std::path::PathBuf::from(
                r"C:\dev\my game\index.html"
            ))
        );
        assert_eq!(
            resolve_external_browser_target(r"C:\dev\diagram.svg").unwrap(),
            ExternalBrowserTarget::FilePath(std::path::PathBuf::from(r"C:\dev\diagram.svg"))
        );
        assert!(resolve_external_browser_target(r"C:\Windows\System32\calc.exe").is_err());
        assert!(resolve_external_browser_target(r"C:\dev\script.ps1").is_err());
        assert!(resolve_external_browser_target(r"C:\dev\run.bat").is_err());
        assert!(resolve_external_browser_target(r"C:\dev\flappbird2").is_err());
    }
    #[cfg(unix)]
    {
        assert_eq!(
            resolve_external_browser_target(r#""/tmp/flappbird2/index.html""#).unwrap(),
            ExternalBrowserTarget::FilePath(std::path::PathBuf::from(
                "/tmp/flappbird2/index.html"
            ))
        );
        assert_eq!(
            resolve_external_browser_target("/tmp/my game/index.html").unwrap(),
            ExternalBrowserTarget::FilePath(std::path::PathBuf::from("/tmp/my game/index.html"))
        );
        assert_eq!(
            resolve_external_browser_target("file:///tmp/my%20game/index.html").unwrap(),
            ExternalBrowserTarget::FilePath(std::path::PathBuf::from("/tmp/my game/index.html"))
        );
        assert!(resolve_external_browser_target("/usr/bin/sh").is_err());
        assert!(resolve_external_browser_target("/tmp/run.sh").is_err());
        assert!(resolve_external_browser_target("/tmp").is_err());
    }
    assert!(resolve_external_browser_target("file://evil/share/index.html").is_err());
    assert!(resolve_external_browser_target("file://evil/share/payload.exe").is_err());
    assert!(resolve_external_browser_target("").is_err());
    assert!(resolve_external_browser_target("javascript:alert(1)").is_err());
}
