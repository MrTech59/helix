use helix_core::db::init_memory_db;
use helix_core::service::{
    export_custom_themes, export_single_custom_theme, import_custom_themes,
};
use helix_core::theme_ai::CustomThemeRecord;
use std::fs;

fn temp_dir(tag: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "helix-custom-themes-test-{tag}-{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn make_theme(id: &str, name: &str, polarity: &str) -> CustomThemeRecord {
    CustomThemeRecord {
        id: id.to_string(),
        name: name.to_string(),
        polarity: polarity.to_string(),
        base_preset_id: "tron-grid".to_string(),
        overrides: Default::default(),
        glass: None,
        background_image: None,
        created_at: "2026-01-01T00:00:00Z".to_string(),
        updated_at: "2026-01-01T00:00:00Z".to_string(),
    }
}

#[tokio::test]
async fn export_custom_themes_writes_versioned_json_envelope() {
    let dir = temp_dir("export-all");
    let db = init_memory_db().await.unwrap();

    let themes = vec![
        make_theme("custom-aaaa", "Theme A", "dark"),
        make_theme("custom-bbbb", "Theme B", "light"),
    ];
    helix_core::theme_ai::save_custom_themes(&db, themes.clone())
        .await
        .unwrap();

    let result = export_custom_themes(&db, &dir).await.unwrap();
    let saved_path = std::path::PathBuf::from(&result.saved_path);
    assert!(saved_path.exists());
    assert_eq!(result.file_name, "helix-custom-themes.json");

    let contents = fs::read_to_string(&saved_path).unwrap();
    let parsed: serde_json::Value = serde_json::from_str(&contents).unwrap();
    assert_eq!(parsed["version"], 1);
    assert!(parsed["exported_at"].is_string());
    let themes_arr = parsed["themes"].as_array().unwrap();
    assert_eq!(themes_arr.len(), 2);
    assert_eq!(themes_arr[0]["name"], "Theme A");
    assert_eq!(themes_arr[1]["name"], "Theme B");

    let _ = fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn export_single_custom_theme_writes_single_theme_json() {
    let dir = temp_dir("export-single");
    let db = init_memory_db().await.unwrap();

    let theme = make_theme("custom-cccc", "My Custom Theme", "dark");
    helix_core::theme_ai::save_custom_themes(&db, vec![theme.clone()])
        .await
        .unwrap();

    let payload = serde_json::to_vec_pretty(&serde_json::json!({
        "version": 1,
        "exported_at": "2026-01-01T00:00:00Z",
        "themes": [theme],
    }))
    .unwrap();

    let result = futures::executor::block_on(export_single_custom_theme(
        "My Custom Theme",
        &payload,
        &dir,
    ))
    .unwrap();
    let saved_path = std::path::PathBuf::from(&result.saved_path);
    assert!(saved_path.exists());
    assert_eq!(result.file_name, "My_Custom_Theme.json");

    let contents = fs::read_to_string(&saved_path).unwrap();
    let parsed: serde_json::Value = serde_json::from_str(&contents).unwrap();
    assert_eq!(parsed["version"], 1);
    let themes_arr = parsed["themes"].as_array().unwrap();
    assert_eq!(themes_arr.len(), 1);
    assert_eq!(themes_arr[0]["name"], "My Custom Theme");

    let _ = fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn export_single_custom_theme_deduplicates_filename() {
    let dir = temp_dir("export-dedup");
    let db = init_memory_db().await.unwrap();

    let theme = make_theme("custom-dddd", "Duplicate Name", "dark");
    helix_core::theme_ai::save_custom_themes(&db, vec![theme])
        .await
        .unwrap();

    let payload = serde_json::to_vec_pretty(&serde_json::json!({
        "version": 1,
        "exported_at": "2026-01-01T00:00:00Z",
        "themes": [],
    }))
    .unwrap();

    let r1 = export_single_custom_theme("Duplicate Name", &payload, &dir)
        .await
        .unwrap();
    assert_eq!(r1.file_name, "Duplicate_Name.json");

    let r2 = export_single_custom_theme("Duplicate Name", &payload, &dir)
        .await
        .unwrap();
    assert_eq!(r2.file_name, "Duplicate_Name (1).json");

    let _ = fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn import_custom_themes_validates_and_saves() {
    let dir = temp_dir("import");
    let db = init_memory_db().await.unwrap();

    let themes = vec![
        make_theme("custom-eeee", "Imported A", "dark"),
        make_theme("custom-ffff", "Imported B", "light"),
        // Invalid theme: bad id
        CustomThemeRecord {
            id: "not-valid".to_string(),
            name: "Bad".to_string(),
            polarity: "dark".to_string(),
            base_preset_id: "tron-grid".to_string(),
            overrides: Default::default(),
            glass: None,
            background_image: None,
            created_at: "2026-01-01T00:00:00Z".to_string(),
            updated_at: "2026-01-01T00:00:00Z".to_string(),
        },
        // Invalid theme: bad polarity
        CustomThemeRecord {
            id: "custom-gggg".to_string(),
            name: "Bad Polarity".to_string(),
            polarity: "invalid".to_string(),
            base_preset_id: "tron-grid".to_string(),
            overrides: Default::default(),
            glass: None,
            background_image: None,
            created_at: "2026-01-01T00:00:00Z".to_string(),
            updated_at: "2026-01-01T00:00:00Z".to_string(),
        },
    ];

    let result = import_custom_themes(&db, themes, None).await.unwrap();
    // Only the 2 valid themes should be saved
    assert_eq!(result.len(), 2);
    assert!(result.iter().any(|t| t.name == "Imported A"));
    assert!(result.iter().any(|t| t.name == "Imported B"));

    let _ = fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn import_custom_themes_respects_max_limit() {
    let dir = temp_dir("import-limit");
    let db = init_memory_db().await.unwrap();

    // Create more than MAX_CUSTOM_THEMES (50) themes
    let themes: Vec<CustomThemeRecord> = (0..60)
        .map(|i| make_theme(&format!("custom-{:04x}", i), &format!("Theme {i}"), "dark"))
        .collect();

    let result = import_custom_themes(&db, themes, None).await.unwrap();
    assert_eq!(result.len(), helix_core::theme_ai::MAX_CUSTOM_THEMES);

    let _ = fs::remove_dir_all(&dir);
}
