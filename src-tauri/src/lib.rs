pub use helix_core::{acp, models};
pub mod commands;
pub mod db;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_snap_layout::init()
                .button_id("titlebar-maximize-btn")
                .cursor(tauri_plugin_snap_layout::SnapCursor::Hand)
                .build(),
        )
        .setup(|app| {
            let handle = app.handle().clone();
            tauri::async_runtime::block_on(async move {
                let pool = db::init_db(&handle).await.expect("failed to init db");
                handle.manage(pool);
                handle.manage(commands::AcpSessionManager::default());
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::greet,
            commands::open_file_link,
            commands::create_project,
            commands::list_projects,
            commands::get_project,
            commands::update_project,
            commands::delete_project,
            commands::create_skill,
            commands::list_skills_for_project,
            commands::update_skill,
            commands::delete_skill,
            commands::create_session,
            commands::list_sessions_for_project,
            commands::list_standalone_sessions,
            commands::get_session,
            commands::update_session_title,
            commands::update_session_agent,
            commands::delete_session,
            commands::create_message,
            commands::list_messages_for_session,
            commands::delete_message,
            commands::create_agent_connection,
            commands::list_agent_connections,
            commands::get_agent_connection,
            commands::update_agent_connection,
            commands::delete_agent_connection,
            commands::set_default_agent_connection,
            commands::detect_agent_executable,
            commands::test_agent_connection,
            commands::check_session_agent_auth,
            commands::session_supports_images,
            commands::list_session_available_commands,
            commands::list_agent_acp_sessions,
            commands::import_acp_session,
            commands::read_subagent_activity,
            commands::create_session_worktree,
            commands::commit_session_changes,
            commands::get_memory_config,
            commands::update_memory_config,
            commands::test_memory_connection,
            commands::list_hindsight_banks,
            commands::ensure_hindsight_bank,
            commands::get_usage_report,
            commands::get_session_stats,
            commands::list_memories,
            commands::retain_memory,
            commands::recall_memories,
            commands::reflect_memories,
            commands::set_memory_pinned,
            commands::forget_memory,
            commands::clear_memories,
            commands::create_mcp_server,
            commands::list_mcp_servers,
            commands::update_mcp_server,
            commands::delete_mcp_server,
            commands::update_project_mcp_servers,
            commands::update_project_memory,
            commands::update_session_mcp_servers,
            commands::get_quick_chat_permission_policy,
            commands::update_quick_chat_permission_policy,
            commands::get_terminal_config,
            commands::update_terminal_config,
            commands::list_available_shells,
            commands::get_browser_config,
            commands::update_browser_config,
            commands::detect_browser_executable,
            commands::browser_get_state,
            commands::browser_open,
            commands::browser_back,
            commands::browser_forward,
            commands::browser_reload,
            commands::browser_screenshot,
            commands::browser_scroll,
            commands::browser_click_at,
            commands::browser_send_key,
            commands::browser_manual_login,
            commands::browser_close,
            commands::browser_popout_window,
            commands::pick_executable_file,
            commands::pick_directory,
            commands::connect_acp_session,
            commands::probe_agent_config_options,
            commands::set_session_config_option,
            commands::respond_permission,
            commands::list_permission_rules,
            commands::delete_permission_rule,
            commands::cancel_prompt,
            commands::list_session_workspace_files,
            commands::send_prompt,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
