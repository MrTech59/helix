use std::collections::HashMap;

use helix_core::db::init_memory_db;
use helix_core::service;
use helix_core::theme_ai::{
    get_custom_themes, normalize_token_color, save_custom_themes, CustomThemeGlass,
    CustomThemeRecord, CUSTOM_THEMES_APP_SETTING_KEY, MAX_CUSTOM_THEMES,
    MAX_CUSTOM_THEME_NAME_LEN,
};

fn sample_theme(id: &str, name: &str, polarity: &str, base: &str) -> CustomThemeRecord {
    let mut overrides = HashMap::new();
    overrides.insert("background".to_string(), "120 33% 2.4%".to_string());
    overrides.insert("primary".to_string(), "135 100% 50%".to_string());
    CustomThemeRecord {
        id: id.to_string(),
        name: name.to_string(),
        polarity: polarity.to_string(),
        base_preset_id: base.to_string(),
        overrides,
        glass: None,
        created_at: "2026-01-01T00:00:00Z".to_string(),
        updated_at: "2026-01-01T00:00:00Z".to_string(),
    }
}

#[tokio::test]
async fn get_custom_themes_defaults_empty_and_round_trips() {
    let db = init_memory_db().await.expect("init memory db");

    assert!(get_custom_themes(&db).await.is_empty());

    let dark = sample_theme("custom-matrix01", "Matrix Terminal", "dark", "helix-oled");
    let light = sample_theme("custom-solar01", "Solar Paper", "light", "warm-alabaster");

    let saved = save_custom_themes(&db, vec![dark.clone(), light.clone()])
        .await
        .expect("save custom themes");
    assert_eq!(saved.len(), 2);
    assert_eq!(saved[0], dark);
    assert_eq!(saved[1], light);

    let loaded = get_custom_themes(&db).await;
    assert_eq!(loaded, saved);
}

#[tokio::test]
async fn save_custom_themes_sanitizes_invalid_entries_and_normalizes_colors() {
    let db = init_memory_db().await.expect("init memory db");

    let mut overrides = HashMap::new();
    overrides.insert("background".to_string(), "#000".to_string());
    overrides.insert("primary".to_string(), "#3b82f6".to_string());
    overrides.insert("border".to_string(), "  220   16%   32%  ".to_string());
    overrides.insert("card".to_string(), "not-a-color".to_string());
    overrides.insert("unknown-key".to_string(), "#ffffff".to_string());

    let messy = CustomThemeRecord {
        id: "custom-messy01".to_string(),
        name: format!("  {}\nExtra  ", "X".repeat(MAX_CUSTOM_THEME_NAME_LEN + 20)),
        polarity: "dark".to_string(),
        base_preset_id: "does-not-exist".to_string(),
        overrides,
        glass: None,
        created_at: "".to_string(),
        updated_at: "".to_string(),
    };

    let duplicate = sample_theme("custom-messy01", "Duplicate", "dark", "nord");
    let invalid_id = sample_theme("nord", "Illegal Builtin", "dark", "nord");
    let invalid_polarity = sample_theme("custom-badpol1", "Sepia", "sepia", "nord");

    let saved = save_custom_themes(&db, vec![messy, duplicate, invalid_id, invalid_polarity])
        .await
        .expect("save sanitized");

    assert_eq!(saved.len(), 1);
    let item = &saved[0];
    assert_eq!(item.id, "custom-messy01");
    assert_eq!(item.name.chars().count(), MAX_CUSTOM_THEME_NAME_LEN);
    assert_eq!(item.base_preset_id, "tron-grid");
    assert!(!item.created_at.is_empty());
    assert!(!item.updated_at.is_empty());
    assert_eq!(item.overrides.get("background").map(String::as_str), Some("0 0% 0%"));
    assert_eq!(
        item.overrides.get("primary").map(String::as_str),
        Some("217.2 91.2% 59.8%")
    );
    assert_eq!(
        item.overrides.get("border").map(String::as_str),
        Some("220 16% 32%")
    );
    assert!(!item.overrides.contains_key("card"));
    assert!(!item.overrides.contains_key("unknown-key"));
}

#[tokio::test]
async fn save_custom_themes_enforces_max_cap() {
    let db = init_memory_db().await.expect("init memory db");
    let many: Vec<CustomThemeRecord> = (0..(MAX_CUSTOM_THEMES + 10))
        .map(|i| {
            sample_theme(
                &format!("custom-theme-{:04}", i),
                &format!("Theme {}", i),
                "dark",
                "nord",
            )
        })
        .collect();

    let saved = save_custom_themes(&db, many).await.expect("save capped");
    assert_eq!(saved.len(), MAX_CUSTOM_THEMES);
}

#[tokio::test]
async fn get_custom_themes_handles_envelope_and_corrupt_json() {
    let db = init_memory_db().await.expect("init memory db");

    // Versioned envelope format should also deserialize cleanly.
    let envelope = serde_json::json!({
        "version": 1,
        "themes": [sample_theme("custom-env01", "Envelope Theme", "light", "helix-paper")]
    })
    .to_string();
    service::set_app_setting(&db, CUSTOM_THEMES_APP_SETTING_KEY, &envelope)
        .await
        .expect("set envelope");

    let loaded = get_custom_themes(&db).await;
    assert_eq!(loaded.len(), 1);
    assert_eq!(loaded[0].id, "custom-env01");
    assert_eq!(loaded[0].name, "Envelope Theme");

    // Corrupt JSON falls back cleanly to empty vec.
    service::set_app_setting(&db, CUSTOM_THEMES_APP_SETTING_KEY, "{not valid json")
        .await
        .expect("set corrupt");
    assert!(get_custom_themes(&db).await.is_empty());
}

#[test]
fn normalize_token_color_handles_hex_and_hsl() {
    assert_eq!(normalize_token_color("#fff"), Some("0 0% 100%".to_string()));
    assert_eq!(normalize_token_color("#000000"), Some("0 0% 0%".to_string()));
    assert_eq!(
        normalize_token_color("217.2 91.2% 59.8%"),
        Some("217.2 91.2% 59.8%".to_string())
    );
    assert_eq!(normalize_token_color("361 50% 50%"), None);
    assert_eq!(normalize_token_color("200 101% 50%"), None);
    assert_eq!(normalize_token_color("invalid"), None);
}

#[tokio::test]
async fn save_custom_themes_persists_and_clamps_glass_settings() {
    let db = init_memory_db().await.expect("init memory db");

    let mut frosted = sample_theme("custom-glass01", "Frosted Cyber", "dark", "helix-oled");
    frosted.glass = Some(CustomThemeGlass {
        enabled: true,
        surface_opacity: 0.05, // should clamp to 0.25
        popover_opacity: 1.5,  // should clamp to 1.0
        blur_px: 80,           // should clamp to 32
        border_opacity: 0.35,
        ambient_glow: -0.2,    // should clamp to 0.0
    });

    let saved = save_custom_themes(&db, vec![frosted])
        .await
        .expect("save frosted theme");
    assert_eq!(saved.len(), 1);
    let glass = saved[0].glass.as_ref().expect("glass settings preserved");
    assert!(glass.enabled);
    assert_eq!(glass.surface_opacity, 0.25);
    assert_eq!(glass.popover_opacity, 1.0);
    assert_eq!(glass.blur_px, 32);
    assert_eq!(glass.border_opacity, 0.35);
    assert_eq!(glass.ambient_glow, 0.0);

    let reloaded = get_custom_themes(&db).await;
    assert_eq!(reloaded[0].glass, saved[0].glass);
}
