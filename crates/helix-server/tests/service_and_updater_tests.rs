use std::io::Write;
use std::path::PathBuf;
use std::sync::Arc;

use axum::routing::get;
use axum::{Json, Router};
use serde_json::json;
use sha2::{Digest, Sha256};

use helix_core::db::init_db_at;
use helix_core::service::AcpSessionManager;
use helix_server::service_mgr::{
    render_launchd_plist, render_systemd_unit, render_windows_task_xml, ServiceInstallOptions,
};
use helix_server::updater::{
    current_platform_key, extract_and_install_archive, is_newer_version, verify_sha256,
};
use helix_server::{build_router, ServerState};

#[test]
fn systemd_unit_renders_user_and_system_modes() {
    let opts = ServiceInstallOptions {
        exe_path: PathBuf::from("/opt/helix server/helix-server"),
        host: "0.0.0.0".to_string(),
        port: 7878,
        db_path: Some(PathBuf::from("/var/lib/helix/helix-server.db")),
        static_dir: None,
        auto_update: true,
        system_wide: false,
    };

    let unit = render_systemd_unit(&opts);
    assert!(unit.contains("Restart=always"));
    assert!(unit.contains("Environment=HELIX_MANAGED_SERVICE=systemd"));
    assert!(unit.contains("\"/opt/helix server/helix-server\""));
    assert!(unit.contains("--auto-update"));
    assert!(unit.contains("WantedBy=default.target"));

    let mut sys_opts = opts.clone();
    sys_opts.system_wide = true;
    let sys_unit = render_systemd_unit(&sys_opts);
    assert!(sys_unit.contains("WantedBy=multi-user.target"));
}

#[test]
fn launchd_plist_renders_keepalive_and_logs() {
    let opts = ServiceInstallOptions {
        exe_path: PathBuf::from("/Users/test/.local/share/helix-server/app/helix-server"),
        host: "0.0.0.0".to_string(),
        port: 7878,
        db_path: None,
        static_dir: None,
        auto_update: true,
        system_wide: false,
    };

    let plist = render_launchd_plist(&opts, &PathBuf::from("/Users/test/Library/Logs"));
    assert!(plist.contains("<string>com.toolsmith.helix-server</string>"));
    assert!(plist.contains("<key>RunAtLoad</key>"));
    assert!(plist.contains("<key>KeepAlive</key>"));
    assert!(plist.contains("<string>launchd</string>"));
    assert!(plist.contains("<string>--auto-update</string>"));
    assert!(plist.contains("helix-server.out.log"));
}

#[test]
fn windows_task_xml_renders_logon_trigger_and_args() {
    let opts = ServiceInstallOptions {
        exe_path: PathBuf::from(r"C:\Users\test\AppData\Local\helix-server\app\helix-server.exe"),
        host: "0.0.0.0".to_string(),
        port: 8080,
        db_path: None,
        static_dir: None,
        auto_update: true,
        system_wide: false,
    };

    let xml = render_windows_task_xml(&opts);
    assert!(xml.contains("<LogonTrigger>"));
    assert!(xml.contains("<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>"));
    assert!(xml.contains("helix-server.exe"));
    assert!(xml.contains("--port 8080 --auto-update"));
}

#[test]
fn semver_comparison_handles_versions_and_prereleases() {
    assert!(is_newer_version("0.1.71", "0.1.72"));
    assert!(is_newer_version("0.1.71", "v0.2.0"));
    assert!(is_newer_version("0.1.71", "1.0.0"));
    assert!(is_newer_version("0.1.71-beta.1", "0.1.71"));
    assert!(!is_newer_version("0.1.71", "0.1.71"));
    assert!(!is_newer_version("0.1.71", "0.1.70"));
    assert!(!is_newer_version("0.1.71", "0.1.71-beta.1"));
}

#[test]
fn sha256_verification_succeeds_and_rejects_mismatch() {
    let payload = b"helix-server-test-binary";
    let expected = hex::encode(Sha256::digest(payload));
    assert!(verify_sha256(payload, &expected).is_ok());
    assert!(verify_sha256(payload, &expected.to_uppercase()).is_ok());
    assert!(verify_sha256(payload, "0000000000000000").is_err());
}

#[test]
fn extract_and_install_replaces_binary_and_dist_from_zip() {
    let tmp = std::env::temp_dir().join(format!(
        "helix-updater-zip-test-{}",
        chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
    ));
    std::fs::create_dir_all(tmp.join("dist")).unwrap();

    let bin_name = if cfg!(windows) {
        "helix-server.exe"
    } else {
        "helix-server"
    };
    let target_exe = tmp.join(bin_name);
    let target_dist = tmp.join("dist");
    std::fs::write(&target_exe, b"old-binary").unwrap();
    std::fs::write(target_dist.join("index.html"), b"old-ui").unwrap();

    // Build an in-memory zip archive matching release layout: helix-server-test/<bin> & dist/index.html
    let mut cursor = std::io::Cursor::new(Vec::new());
    {
        let mut zip_writer = zip::ZipWriter::new(&mut cursor);
        let options = zip::write::SimpleFileOptions::default();
        zip_writer
            .start_file(format!("helix-server-test/{bin_name}"), options)
            .unwrap();
        zip_writer.write_all(b"new-binary-v2").unwrap();
        zip_writer
            .start_file("helix-server-test/dist/index.html", options)
            .unwrap();
        zip_writer.write_all(b"new-ui-v2").unwrap();
        zip_writer.finish().unwrap();
    }
    let zip_bytes = cursor.into_inner();

    extract_and_install_archive(&zip_bytes, true, &target_exe, Some(&target_dist)).unwrap();

    assert_eq!(std::fs::read(&target_exe).unwrap(), b"new-binary-v2");
    assert_eq!(
        std::fs::read(target_dist.join("index.html")).unwrap(),
        b"new-ui-v2"
    );

    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn extract_and_install_replaces_binary_and_dist_from_targz() {
    let tmp = std::env::temp_dir().join(format!(
        "helix-updater-tgz-test-{}",
        chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
    ));
    std::fs::create_dir_all(tmp.join("dist")).unwrap();

    let bin_name = if cfg!(windows) {
        "helix-server.exe"
    } else {
        "helix-server"
    };
    let target_exe = tmp.join(bin_name);
    let target_dist = tmp.join("dist");
    std::fs::write(&target_exe, b"old-binary").unwrap();
    std::fs::write(target_dist.join("index.html"), b"old-ui").unwrap();

    let mut tgz_buf = Vec::new();
    {
        let enc = flate2::write::GzEncoder::new(&mut tgz_buf, flate2::Compression::default());
        let mut tar_builder = tar::Builder::new(enc);

        let bin_data = b"new-tgz-binary";
        let mut h1 = tar::Header::new_gnu();
        h1.set_size(bin_data.len() as u64);
        h1.set_mode(0o755);
        h1.set_cksum();
        tar_builder
            .append_data(&mut h1, format!("helix-server-linux-x64/{bin_name}"), &bin_data[..])
            .unwrap();

        let ui_data = b"new-tgz-ui";
        let mut h2 = tar::Header::new_gnu();
        h2.set_size(ui_data.len() as u64);
        h2.set_mode(0o644);
        h2.set_cksum();
        tar_builder
            .append_data(&mut h2, "helix-server-linux-x64/dist/index.html", &ui_data[..])
            .unwrap();

        let enc = tar_builder.into_inner().unwrap();
        enc.finish().unwrap();
    }

    extract_and_install_archive(&tgz_buf, false, &target_exe, Some(&target_dist)).unwrap();

    assert_eq!(std::fs::read(&target_exe).unwrap(), b"new-tgz-binary");
    assert_eq!(
        std::fs::read(target_dist.join("index.html")).unwrap(),
        b"new-tgz-ui"
    );

    let _ = std::fs::remove_dir_all(&tmp);
}

#[tokio::test]
async fn server_update_rpcs_check_manifest_and_persist_auto_update_config() {
    // 1. Start mock manifest server
    let platform = current_platform_key();
    let manifest_payload = json!({
        "version": "99.0.0",
        "pub_date": "2026-12-20T00:00:00Z",
        "notes": "Test release v99.0.0",
        "platforms": {
            platform.clone(): {
                "url": "https://example.invalid/helix-server.tar.gz",
                "sha256": "deadbeef"
            }
        }
    });
    let manifest_router = Router::new().route(
        "/helix-server-latest.json",
        get(move || {
            let body = manifest_payload.clone();
            async move { Json(body) }
        }),
    );
    let manifest_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let manifest_addr = manifest_listener.local_addr().unwrap();
    tokio::spawn(async move {
        let _ = axum::serve(manifest_listener, manifest_router).await;
    });
    let manifest_url = format!("http://{manifest_addr}/helix-server-latest.json");

    // 2. Start helix-server with self-update enabled pointing at mock manifest
    let tmp_dir = std::env::temp_dir().join(format!(
        "helix-updater-rpc-test-{}",
        chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
    ));
    std::fs::create_dir_all(&tmp_dir).unwrap();
    let db = init_db_at(&tmp_dir.join("test.db")).await.unwrap();
    let (tx, _rx) = tokio::sync::oneshot::channel();
    let state = ServerState::with_self_update(
        db,
        Arc::new(AcpSessionManager::default()),
        None,
        Some(manifest_url),
        Some(tx),
    );
    let pairing = state.auth.generate_pairing_code().await;
    let router = build_router(state, None);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });

    let client = reqwest::Client::new();
    let base = format!("http://{addr}");

    // Health reports selfUpdateSupported: true
    let health: serde_json::Value = client
        .get(format!("{base}/api/health"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(health["selfUpdateSupported"], true);

    // Pair device
    let pair_resp: serde_json::Value = client
        .post(format!("{base}/api/auth/pair"))
        .json(&json!({
            "code": pairing.code,
            "deviceId": "dev-updater-test",
            "deviceName": "Updater Test"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let token = pair_resp["token"].as_str().unwrap().to_string();

    // Check server update
    let check_resp: serde_json::Value = client
        .post(format!("{base}/api/rpc/check_server_update"))
        .header("Authorization", format!("Bearer {token}"))
        .header("X-Helix-Device-Id", "dev-updater-test")
        .json(&json!({}))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(check_resp["updateAvailable"], true);
    assert_eq!(check_resp["latestVersion"], "99.0.0");
    assert_eq!(check_resp["selfUpdateSupported"], true);

    // Default auto-update config
    let cfg_resp: serde_json::Value = client
        .post(format!("{base}/api/rpc/get_server_update_config"))
        .header("Authorization", format!("Bearer {token}"))
        .header("X-Helix-Device-Id", "dev-updater-test")
        .json(&json!({}))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(cfg_resp["autoUpdateEnabled"], false);
    assert_eq!(cfg_resp["checkIntervalMinutes"], 60);
    assert_eq!(cfg_resp["selfUpdateSupported"], true);

    // Update auto-update config (and verify clamping)
    let updated_cfg: serde_json::Value = client
        .post(format!("{base}/api/rpc/update_server_update_config"))
        .header("Authorization", format!("Bearer {token}"))
        .header("X-Helix-Device-Id", "dev-updater-test")
        .json(&json!({
            "autoUpdateEnabled": true,
            "checkIntervalMinutes": 5
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(updated_cfg["autoUpdateEnabled"], true);
    assert_eq!(updated_cfg["checkIntervalMinutes"], 10);
}
