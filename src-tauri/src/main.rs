// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if helix_core::acp::auth_flow::maybe_run_browser_helper() {
        return;
    }
    if let Some(url) = helix_core::mcp_proxy::parse_stdio_proxy_arg() {
        helix_core::mcp_proxy::run_stdio_proxy_blocking(&url);
        return;
    }
    helix_acp_harness_lib::run()
}
