use helix_acp_harness_lib::commands::native_browser_webview_label;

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
