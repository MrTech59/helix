use helix_acp_harness_lib::{
    resolve_tray_menu_action, should_hide_to_tray_on_close, TrayAction,
};

#[test]
fn main_window_hides_to_tray_on_close_while_other_windows_close() {
    assert!(should_hide_to_tray_on_close("main"));
    assert!(!should_hide_to_tray_on_close("browser-popout"));
    assert!(!should_hide_to_tray_on_close(""));
}

#[test]
fn resolves_tray_menu_actions() {
    assert_eq!(resolve_tray_menu_action("open"), Some(TrayAction::Open));
    assert_eq!(resolve_tray_menu_action("quit"), Some(TrayAction::Quit));
    assert_eq!(resolve_tray_menu_action("unknown"), None);
}
