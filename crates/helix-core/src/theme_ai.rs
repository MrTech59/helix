use std::collections::{HashMap, HashSet};
use std::time::Duration;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::db::Db;
use crate::secrets::SecretStore;
use crate::service;

pub const CUSTOM_THEMES_APP_SETTING_KEY: &str = "custom_themes_v1";
pub const MAX_CUSTOM_THEMES: usize = 50;
pub const MAX_CUSTOM_THEME_NAME_LEN: usize = 48;
pub const MAX_THEME_PROMPT_LEN: usize = 500;
pub const MIN_VALID_GENERATED_TOKENS: usize = 3;

const NEAR_WHITE: &str = "0 0% 98%";
const NEAR_BLACK: &str = "240 10% 6%";
const WCAG_AA_MIN_CONTRAST: f64 = 4.5;

const CONTRAST_PAIRS: [(&str, &str); 7] = [
    ("foreground", "background"),
    ("card-foreground", "card"),
    ("popover-foreground", "popover"),
    ("primary-foreground", "primary"),
    ("secondary-foreground", "secondary"),
    ("accent-foreground", "accent"),
    ("destructive-foreground", "destructive"),
];

pub const THEME_TOKEN_KEYS: [&str; 21] = [
    "background",
    "foreground",
    "card",
    "card-foreground",
    "popover",
    "popover-foreground",
    "primary",
    "primary-foreground",
    "secondary",
    "secondary-foreground",
    "muted",
    "muted-foreground",
    "accent",
    "accent-foreground",
    "destructive",
    "destructive-foreground",
    "border",
    "input",
    "ring",
    "code-bg",
    "code-border",
];

pub const DARK_PRESET_IDS: [&str; 7] = [
    "tron-grid",
    "helix-oled",
    "midnight-slate",
    "tokyo-night",
    "catppuccin-mocha",
    "nord",
    "high-contrast-dark",
];

pub const LIGHT_PRESET_IDS: [&str; 5] = [
    "helix-paper",
    "warm-alabaster",
    "catppuccin-latte",
    "rose-pine-dawn",
    "high-contrast-light",
];

fn default_surface_opacity() -> f64 {
    0.72
}
fn default_popover_opacity() -> f64 {
    0.78
}
fn default_blur_px() -> u8 {
    14
}
fn default_border_opacity() -> f64 {
    0.35
}
fn default_ambient_glow() -> f64 {
    0.35
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CustomThemeGlass {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_surface_opacity")]
    pub surface_opacity: f64,
    #[serde(default = "default_popover_opacity")]
    pub popover_opacity: f64,
    #[serde(default = "default_blur_px")]
    pub blur_px: u8,
    #[serde(default = "default_border_opacity")]
    pub border_opacity: f64,
    #[serde(default = "default_ambient_glow")]
    pub ambient_glow: f64,
}

fn clamp_rounded(val: f64, min: f64, max: f64, fallback: f64) -> f64 {
    if !val.is_finite() {
        return fallback;
    }
    (val.clamp(min, max) * 100.0).round() / 100.0
}

pub fn sanitize_glass_settings(glass: CustomThemeGlass) -> CustomThemeGlass {
    CustomThemeGlass {
        enabled: glass.enabled,
        surface_opacity: clamp_rounded(glass.surface_opacity, 0.10, 1.0, default_surface_opacity()),
        popover_opacity: clamp_rounded(glass.popover_opacity, 0.30, 1.0, default_popover_opacity()),
        blur_px: glass.blur_px.min(32),
        border_opacity: clamp_rounded(glass.border_opacity, 0.05, 1.0, default_border_opacity()),
        ambient_glow: clamp_rounded(glass.ambient_glow, 0.0, 1.0, default_ambient_glow()),
    }
}

fn parse_glass_from_json(value: &Value) -> Option<CustomThemeGlass> {
    let obj = value.as_object()?;
    let enabled = obj.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false);
    let surface_opacity = obj
        .get("surfaceOpacity")
        .and_then(|v| v.as_f64())
        .unwrap_or_else(default_surface_opacity);
    let popover_opacity = obj
        .get("popoverOpacity")
        .and_then(|v| v.as_f64())
        .unwrap_or_else(default_popover_opacity);
    let blur_px = obj
        .get("blurPx")
        .and_then(|v| v.as_f64())
        .filter(|v| v.is_finite())
        .map(|v| v.clamp(0.0, 32.0).round() as u8)
        .unwrap_or_else(default_blur_px);
    let border_opacity = obj
        .get("borderOpacity")
        .and_then(|v| v.as_f64())
        .unwrap_or_else(default_border_opacity);
    let ambient_glow = obj
        .get("ambientGlow")
        .and_then(|v| v.as_f64())
        .unwrap_or_else(default_ambient_glow);
    Some(sanitize_glass_settings(CustomThemeGlass {
        enabled,
        surface_opacity,
        popover_opacity,
        blur_px,
        border_opacity,
        ambient_glow,
    }))
}

fn default_bg_opacity() -> f64 {
    0.35
}
fn default_bg_blur_px() -> u8 {
    0
}
fn default_bg_fit() -> String {
    "cover".to_string()
}
fn default_bg_position() -> String {
    "center".to_string()
}

pub const MAX_BACKGROUND_ASSET_ID_LEN: usize = 128;
pub const MAX_BACKGROUND_FILE_NAME_LEN: usize = 128;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CustomThemeBackgroundImage {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_name: Option<String>,
    #[serde(default = "default_bg_opacity")]
    pub opacity: f64,
    #[serde(default = "default_bg_blur_px")]
    pub blur_px: u8,
    #[serde(default = "default_bg_fit")]
    pub fit: String,
    #[serde(default = "default_bg_position")]
    pub position: String,
}

pub fn sanitize_background_asset_id(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_BACKGROUND_ASSET_ID_LEN {
        return None;
    }
    if trimmed
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        Some(trimmed.to_string())
    } else {
        None
    }
}

pub fn sanitize_background_file_name(raw: Option<&str>) -> Option<String> {
    let single_line = raw?.replace(['\r', '\n'], " ");
    let trimmed = single_line.trim();
    let clamped: String = trimmed.chars().take(MAX_BACKGROUND_FILE_NAME_LEN).collect();
    let final_name = clamped.trim();
    if final_name.is_empty() {
        None
    } else {
        Some(final_name.to_string())
    }
}

pub fn sanitize_background_image(bg: CustomThemeBackgroundImage) -> Option<CustomThemeBackgroundImage> {
    let asset_id = sanitize_background_asset_id(bg.asset_id.as_deref());
    let file_name = sanitize_background_file_name(bg.file_name.as_deref());
    if asset_id.is_none() {
        return None;
    }
    let fit = match bg.fit.trim().to_ascii_lowercase().as_str() {
        "cover" | "contain" | "fill" => bg.fit.trim().to_ascii_lowercase(),
        _ => default_bg_fit(),
    };
    let position = match bg.position.trim().to_ascii_lowercase().as_str() {
        "center" | "top" | "bottom" | "left" | "right" => bg.position.trim().to_ascii_lowercase(),
        _ => default_bg_position(),
    };
    Some(CustomThemeBackgroundImage {
        enabled: bg.enabled,
        asset_id,
        file_name,
        opacity: clamp_rounded(bg.opacity, 0.05, 1.0, default_bg_opacity()),
        blur_px: bg.blur_px.min(24),
        fit,
        position,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CustomThemeRecord {
    pub id: String,
    pub name: String,
    pub polarity: String,
    pub base_preset_id: String,
    #[serde(default)]
    pub overrides: HashMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub glass: Option<CustomThemeGlass>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background_image: Option<CustomThemeBackgroundImage>,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum StoredCustomThemesPayload {
    List(Vec<CustomThemeRecord>),
    Envelope { themes: Vec<CustomThemeRecord> },
}

pub fn is_valid_custom_theme_id(id: &str) -> bool {
    let Some(suffix) = id.strip_prefix("custom-") else {
        return false;
    };
    let len = suffix.len();
    (4..=64).contains(&len)
        && suffix
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub fn is_valid_preset_id(id: &str) -> bool {
    DARK_PRESET_IDS.contains(&id) || LIGHT_PRESET_IDS.contains(&id)
}

pub fn default_preset_for_polarity(polarity: &str) -> &'static str {
    if polarity == "light" {
        "helix-paper"
    } else {
        "tron-grid"
    }
}

pub fn sanitize_custom_theme_name(raw: &str, fallback: &str) -> String {
    let single_line = raw.replace(['\r', '\n'], " ");
    let trimmed = single_line.trim();
    let clamped: String = trimmed.chars().take(MAX_CUSTOM_THEME_NAME_LEN).collect();
    let final_name = clamped.trim();
    if final_name.is_empty() {
        fallback.to_string()
    } else {
        final_name.to_string()
    }
}

fn format_number(value: f64) -> String {
    let rounded = (value * 10.0).round() / 10.0;
    if (rounded - rounded.round()).abs() < 1e-9 {
        format!("{}", rounded.round() as i64)
    } else {
        format!("{:.1}", rounded)
    }
}

pub fn parse_hsl_triplet(raw: &str) -> Option<(f64, f64, f64)> {
    let parts: Vec<&str> = raw.split_whitespace().collect();
    if parts.len() != 3 {
        return None;
    }
    let h_str = parts[0];
    let s_str = parts[1].strip_suffix('%')?;
    let l_str = parts[2].strip_suffix('%')?;

    let is_unsigned_decimal = |s: &str| -> bool {
        if s.is_empty() {
            return false;
        }
        let mut seen_dot = false;
        let mut seen_digit = false;
        for b in s.bytes() {
            if b.is_ascii_digit() {
                seen_digit = true;
            } else if b == b'.' && !seen_dot {
                seen_dot = true;
            } else {
                return false;
            }
        }
        seen_digit && !s.starts_with('.') && !s.ends_with('.')
    };

    if !is_unsigned_decimal(h_str) || !is_unsigned_decimal(s_str) || !is_unsigned_decimal(l_str) {
        return None;
    }

    let h: f64 = h_str.parse().ok()?;
    let s: f64 = s_str.parse().ok()?;
    let l: f64 = l_str.parse().ok()?;

    if !h.is_finite()
        || !s.is_finite()
        || !l.is_finite()
        || !(0.0..=360.0).contains(&h)
        || !(0.0..=100.0).contains(&s)
        || !(0.0..=100.0).contains(&l)
    {
        return None;
    }
    Some((h, s, l))
}

pub fn rgb_to_hsl_triplet(r: u8, g: u8, b: u8) -> String {
    let rn = r as f64 / 255.0;
    let gn = g as f64 / 255.0;
    let bn = b as f64 / 255.0;
    let max = rn.max(gn).max(bn);
    let min = rn.min(gn).min(bn);
    let delta = max - min;

    let mut h = if delta == 0.0 {
        0.0
    } else if (max - rn).abs() < f64::EPSILON {
        ((gn - bn) / delta) % 6.0
    } else if (max - gn).abs() < f64::EPSILON {
        (bn - rn) / delta + 2.0
    } else {
        (rn - gn) / delta + 4.0
    };
    h = (h * 600.0).round() / 10.0;
    if h < 0.0 {
        h += 360.0;
    }
    let l = (max + min) / 2.0;
    let s = if delta == 0.0 {
        0.0
    } else {
        delta / (1.0 - (2.0 * l - 1.0).abs())
    };
    format!(
        "{} {}% {}%",
        format_number(h),
        format_number(s * 100.0),
        format_number(l * 100.0)
    )
}

pub fn hex_to_hsl_triplet(hex: &str) -> Option<String> {
    let trimmed = hex.trim();
    let digits = trimmed.strip_prefix('#')?;
    let (r, g, b) = if digits.len() == 6 && digits.bytes().all(|b| b.is_ascii_hexdigit()) {
        let r = u8::from_str_radix(&digits[0..2], 16).ok()?;
        let g = u8::from_str_radix(&digits[2..4], 16).ok()?;
        let b = u8::from_str_radix(&digits[4..6], 16).ok()?;
        (r, g, b)
    } else if digits.len() == 3 && digits.bytes().all(|b| b.is_ascii_hexdigit()) {
        let expand = |ch: &str| -> Option<u8> {
            let doubled = format!("{}{}", ch, ch);
            u8::from_str_radix(&doubled, 16).ok()
        };
        (
            expand(&digits[0..1])?,
            expand(&digits[1..2])?,
            expand(&digits[2..3])?,
        )
    } else {
        return None;
    };
    Some(rgb_to_hsl_triplet(r, g, b))
}

/// Normalize a token color from either canonical HSL triplet ("H S% L%"),
/// 6-digit hex ("#rrggbb"), or 3-digit hex ("#rgb") into canonical "H S% L%".
pub fn normalize_token_color(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some((h, s, l)) = parse_hsl_triplet(trimmed) {
        return Some(format!(
            "{} {}% {}%",
            format_number(h),
            format_number(s),
            format_number(l)
        ));
    }
    hex_to_hsl_triplet(trimmed)
}

pub fn sanitize_custom_themes(themes: Vec<CustomThemeRecord>) -> Vec<CustomThemeRecord> {
    let now = Utc::now().to_rfc3339();
    let mut seen = HashSet::new();
    let mut sanitized = Vec::new();

    for theme in themes {
        if sanitized.len() >= MAX_CUSTOM_THEMES {
            break;
        }
        if !is_valid_custom_theme_id(&theme.id) {
            continue;
        }
        if theme.polarity != "dark" && theme.polarity != "light" {
            continue;
        }
        if !seen.insert(theme.id.clone()) {
            continue;
        }

        let base_preset_id = if is_valid_preset_id(&theme.base_preset_id) {
            theme.base_preset_id
        } else {
            default_preset_for_polarity(&theme.polarity).to_string()
        };

        let mut clean_overrides = HashMap::new();
        for (k, v) in theme.overrides {
            if !THEME_TOKEN_KEYS.contains(&k.as_str()) {
                continue;
            }
            if let Some(normalized) = normalize_token_color(&v) {
                clean_overrides.insert(k, normalized);
            }
        }

        let created_at = if theme.created_at.trim().is_empty() {
            now.clone()
        } else {
            theme.created_at.trim().to_string()
        };
        let updated_at = if theme.updated_at.trim().is_empty() {
            created_at.clone()
        } else {
            theme.updated_at.trim().to_string()
        };

        sanitized.push(CustomThemeRecord {
            id: theme.id,
            name: sanitize_custom_theme_name(&theme.name, "Custom Theme"),
            polarity: theme.polarity,
            base_preset_id,
            overrides: clean_overrides,
            glass: theme.glass.map(sanitize_glass_settings),
            background_image: theme.background_image.and_then(sanitize_background_image),
            created_at,
            updated_at,
        });
    }

    sanitized
}

pub async fn get_custom_themes(db: &Db) -> Vec<CustomThemeRecord> {
    let Some(raw) = service::get_app_setting(db, CUSTOM_THEMES_APP_SETTING_KEY).await else {
        return Vec::new();
    };
    match serde_json::from_str::<StoredCustomThemesPayload>(&raw) {
        Ok(StoredCustomThemesPayload::List(list)) => sanitize_custom_themes(list),
        Ok(StoredCustomThemesPayload::Envelope { themes }) => sanitize_custom_themes(themes),
        Err(_) => Vec::new(),
    }
}

/// Collect all attachment asset IDs referenced by saved custom theme background images
/// so attachment cleanup/sweeps never delete active theme wallpapers.
pub async fn referenced_theme_background_asset_ids(db: &Db) -> HashSet<String> {
    get_custom_themes(db)
        .await
        .into_iter()
        .filter_map(|t| t.background_image.and_then(|bg| bg.asset_id))
        .collect()
}

pub async fn save_custom_themes(
    db: &Db,
    themes: Vec<CustomThemeRecord>,
) -> Result<Vec<CustomThemeRecord>, String> {
    let sanitized = sanitize_custom_themes(themes);
    let json = serde_json::to_string(&sanitized).map_err(|e| e.to_string())?;
    service::set_app_setting(db, CUSTOM_THEMES_APP_SETTING_KEY, &json).await?;
    Ok(sanitized)
}

// ---------------------------------------------------------------------------
// AI-Assisted Custom Theme Generation
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateCustomThemeInput {
    pub prompt: String,
    #[serde(default)]
    pub mode: Option<String>,
    #[serde(default)]
    pub base_preset_id: Option<String>,
    #[serde(default)]
    pub preferred_polarity: Option<String>,
    #[serde(default)]
    pub agent_connection_id: Option<String>,
    #[serde(default)]
    pub current_name: Option<String>,
    #[serde(default)]
    pub current_tokens: Option<HashMap<String, String>>,
    #[serde(default)]
    pub current_glass: Option<CustomThemeGlass>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedCustomTheme {
    pub name: String,
    pub polarity: String,
    pub tokens: HashMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub glass: Option<CustomThemeGlass>,
    pub warnings: Vec<String>,
    pub agent_id: Option<String>,
}

/// Built-in fallback palette tokens (Tron Grid for dark, Helix Paper for light),
/// matching `src/themes.ts` so every missing/invalid AI token degrades cleanly.
pub fn fallback_tokens_for_polarity(polarity: &str) -> HashMap<String, String> {
    let pairs: [(&str, &str); 21] = if polarity == "light" {
        [
            ("background", "0 0% 100%"),
            ("foreground", "240 10% 6%"),
            ("card", "240 10% 98.5%"),
            ("card-foreground", "240 10% 6%"),
            ("popover", "0 0% 100%"),
            ("popover-foreground", "240 10% 6%"),
            ("primary", "221.2 83.2% 53.3%"),
            ("primary-foreground", "210 40% 98%"),
            ("secondary", "240 5% 95%"),
            ("secondary-foreground", "240 10% 6%"),
            ("muted", "240 5% 95%"),
            ("muted-foreground", "240 4% 43%"),
            ("accent", "240 5% 95%"),
            ("accent-foreground", "240 10% 6%"),
            ("destructive", "0 72% 41%"),
            ("destructive-foreground", "0 0% 98%"),
            ("border", "240 6% 88%"),
            ("input", "240 6% 88%"),
            ("ring", "221.2 83.2% 53.3%"),
            ("code-bg", "240 6% 96.5%"),
            ("code-border", "240 6% 88%"),
        ]
    } else {
        [
            ("background", "218.6 53.8% 5.1%"),
            ("foreground", "202.8 100% 94.3%"),
            ("card", "218.4 53.2% 9.2%"),
            ("card-foreground", "202.8 100% 94.3%"),
            ("popover", "217.7 52.2% 13.1%"),
            ("popover-foreground", "201 100% 96.1%"),
            ("primary", "189.2 100% 50%"),
            ("primary-foreground", "203.5 79.3% 5.7%"),
            ("secondary", "216.3 51.1% 18.4%"),
            ("secondary-foreground", "200 100% 90%"),
            ("muted", "216.9 49.4% 15.5%"),
            ("muted-foreground", "205.6 46.6% 68.4%"),
            ("accent", "207 63.8% 18.4%"),
            ("accent-foreground", "186.1 100% 71.2%"),
            ("destructive", "3.6 72.5% 45.7%"),
            ("destructive-foreground", "12 100% 98%"),
            ("border", "210.5 56.2% 20.6%"),
            ("input", "210.4 55.7% 25.7%"),
            ("ring", "189.2 100% 50%"),
            ("code-bg", "220 60% 3.9%"),
            ("code-border", "207.1 65.8% 21.8%"),
        ]
    };

    pairs
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect()
}

pub fn hsl_to_rgb_triplet(h: f64, s_pct: f64, l_pct: f64) -> (u8, u8, u8) {
    let h = ((h % 360.0) + 360.0) % 360.0;
    let s = (s_pct / 100.0).clamp(0.0, 1.0);
    let l = (l_pct / 100.0).clamp(0.0, 1.0);

    let c = (1.0 - (2.0 * l - 1.0).abs()) * s;
    let x = c * (1.0 - (((h / 60.0) % 2.0) - 1.0).abs());
    let m = l - c / 2.0;

    let (r1, g1, b1) = if h < 60.0 {
        (c, x, 0.0)
    } else if h < 120.0 {
        (x, c, 0.0)
    } else if h < 180.0 {
        (0.0, c, x)
    } else if h < 240.0 {
        (0.0, x, c)
    } else if h < 300.0 {
        (x, 0.0, c)
    } else {
        (c, 0.0, x)
    };

    let to_u8 = |v: f64| -> u8 { ((v + m) * 255.0).round().clamp(0.0, 255.0) as u8 };
    (to_u8(r1), to_u8(g1), to_u8(b1))
}

pub fn relative_luminance_rgb(r: u8, g: u8, b: u8) -> f64 {
    let linearize = |channel: u8| -> f64 {
        let c = channel as f64 / 255.0;
        if c <= 0.03928 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    };
    0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b)
}

pub fn relative_luminance_hsl(hsl: &str) -> Option<f64> {
    let (h, s, l) = parse_hsl_triplet(hsl)?;
    let (r, g, b) = hsl_to_rgb_triplet(h, s, l);
    Some(relative_luminance_rgb(r, g, b))
}

pub fn contrast_ratio_hsl(a: &str, b: &str) -> Option<f64> {
    let la = relative_luminance_hsl(a)?;
    let lb = relative_luminance_hsl(b)?;
    let lighter = la.max(lb);
    let darker = la.min(lb);
    Some((lighter + 0.05) / (darker + 0.05))
}

pub fn ensure_readable_foreground(bg_hsl: &str, fg_hsl: &str, min_ratio: f64) -> (String, bool) {
    if let Some(ratio) = contrast_ratio_hsl(bg_hsl, fg_hsl) {
        if ratio >= min_ratio {
            return (fg_hsl.to_string(), false);
        }
    }
    let white_ratio = contrast_ratio_hsl(bg_hsl, NEAR_WHITE).unwrap_or(0.0);
    let black_ratio = contrast_ratio_hsl(bg_hsl, NEAR_BLACK).unwrap_or(0.0);
    if white_ratio >= black_ratio {
        (NEAR_WHITE.to_string(), true)
    } else {
        (NEAR_BLACK.to_string(), true)
    }
}

pub fn build_theme_generator_prompt(input: &GenerateCustomThemeInput) -> String {
    let user_request = input.prompt.trim();
    let is_refine = input
        .mode
        .as_deref()
        .map(|m| m.trim().eq_ignore_ascii_case("refine"))
        .unwrap_or(false);
    let keys_list = THEME_TOKEN_KEYS
        .iter()
        .map(|k| format!("\"{}\"", k))
        .collect::<Vec<_>>()
        .join(", ");

    if is_refine {
        let current_name = input
            .current_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Custom Theme");
        let current_polarity = input
            .preferred_polarity
            .as_deref()
            .map(str::trim)
            .filter(|s| *s == "dark" || *s == "light")
            .unwrap_or("dark");

        let mut token_entries = serde_json::Map::new();
        if let Some(current) = input.current_tokens.as_ref() {
            for key in THEME_TOKEN_KEYS {
                if let Some(val) = current.get(key).and_then(|v| normalize_token_color(v)) {
                    token_entries.insert(key.to_string(), Value::String(val));
                }
            }
        }
        let current_tokens_json =
            serde_json::to_string_pretty(&Value::Object(token_entries)).unwrap_or_else(|_| "{}".to_string());
        let current_glass_json = input
            .current_glass
            .as_ref()
            .and_then(|g| serde_json::to_string(g).ok())
            .unwrap_or_else(|| "null".to_string());

        return format!(
            concat!(
                "You are a UI color system designer refining an EXISTING theme for the Helix coding assistant.\n",
                "Current theme name: {current_name}\n",
                "Current polarity: {current_polarity}\n",
                "Current glass settings: {current_glass}\n",
                "Current tokens (HSL triplets):\n{current_tokens}\n\n",
                "User tweak request: {request}\n\n",
                "Return ONLY a single valid JSON object (no prose before or after) with this schema:\n",
                "{{\n",
                "  \"name\": \"{current_name}\",\n",
                "  \"polarity\": \"{current_polarity}\",\n",
                "  \"tokens\": {{\n",
                "    \"primary\": \"#rrggbb\"\n",
                "  }},\n",
                "  \"glass\": {{ \"enabled\": true, \"surfaceOpacity\": 0.72, \"popoverOpacity\": 0.78, \"blurPx\": 14, \"borderOpacity\": 0.35, \"ambientGlow\": 0.35 }}\n",
                "}}\n\n",
                "Requirements:\n",
                "1. Preserve the existing theme's name, polarity, tokens, and glass settings EXCEPT for the specific aspect(s) the user asked to change.\n",
                "2. Inside \"tokens\", you may include ONLY the tokens you are changing (or all 21 keys: [{keys}]). Use 6-digit hex strings (\"#rrggbb\") or HSL triplets.\n",
                "3. Keep WCAG AA (>= 4.5:1) contrast on any affected foreground/background pairs.\n",
                "4. Omit \"glass\" if glassmorphism settings should remain unchanged; include \"glass\" with updated values if the user asked to adjust glass, opacity, blur, or glow.\n",
                "5. Respond with ONLY the JSON object."
            ),
            current_name = current_name,
            current_polarity = current_polarity,
            current_glass = current_glass_json,
            current_tokens = current_tokens_json,
            request = user_request,
            keys = keys_list,
        );
    }

    let mut context_lines = Vec::new();
    if let Some(base) = input
        .base_preset_id
        .as_deref()
        .map(str::trim)
        .filter(|s| is_valid_preset_id(s))
    {
        context_lines.push(format!("- Current base template: {}", base));
    }
    if let Some(pol) = input
        .preferred_polarity
        .as_deref()
        .map(str::trim)
        .filter(|s| *s == "dark" || *s == "light")
    {
        context_lines.push(format!(
            "- Current editor polarity: {} (change it only if the user's description calls for the opposite)",
            pol
        ));
    }
    if let Some(current) = input.current_tokens.as_ref() {
        let mut preview_pairs = Vec::new();
        for key in ["background", "card", "foreground", "primary", "border"] {
            if let Some(val) = current.get(key).and_then(|v| normalize_token_color(v)) {
                preview_pairs.push(format!("{}={}", key, val));
            }
        }
        if !preview_pairs.is_empty() {
            context_lines.push(format!(
                "- Current palette anchor tokens (HSL): {}",
                preview_pairs.join(", ")
            ));
        }
    }

    let context_block = if context_lines.is_empty() {
        String::new()
    } else {
        format!("\nContext:\n{}\n", context_lines.join("\n"))
    };

    format!(
        concat!(
            "You are a UI color system designer for the Helix desktop/web coding assistant.\n",
            "Design a cohesive, high-craft theme matching the user's description below.\n",
            "{context}\n",
            "User request: {request}\n\n",
            "Return ONLY a single valid JSON object (no prose before or after) with this exact schema:\n",
            "{{\n",
            "  \"name\": \"Short theme name (max 48 chars)\",\n",
            "  \"polarity\": \"dark\" | \"light\",\n",
            "  \"tokens\": {{\n",
            "    \"background\": \"#rrggbb\",\n",
            "    ...\n",
            "  }},\n",
            "  \"glass\": {{ \"enabled\": false, \"surfaceOpacity\": 0.72, \"popoverOpacity\": 0.78, \"blurPx\": 14, \"borderOpacity\": 0.35, \"ambientGlow\": 0.35 }}\n",
            "}}\n\n",
            "Requirements:\n",
            "1. Include ALL 21 required keys inside \"tokens\": [{keys}].\n",
            "2. Use 6-digit hex color strings (\"#rrggbb\") for every token value.\n",
            "3. Maintain clear surface elevation hierarchy: background -> card -> popover -> secondary/muted, with distinct subtle borders and code-bg/code-border.\n",
            "4. Guarantee WCAG AA (>= 4.5:1) contrast for all foreground/background pairs: ",
            "(foreground/background), (card-foreground/card), (popover-foreground/popover), ",
            "(primary-foreground/primary), (secondary-foreground/secondary), ",
            "(accent-foreground/accent), and (destructive-foreground/destructive).\n",
            "5. Optional \"glass\": set \"enabled\": true with translucent opacities (0.25-1.0), blurPx (0-32), borderOpacity (0.05-1.0), and ambientGlow (0-1.0) ONLY if the user asks for glass, frosted, translucent, or acrylic styling; otherwise omit \"glass\" or set \"enabled\": false.\n",
            "6. Respond with ONLY the JSON object."
        ),
        context = context_block,
        request = user_request,
        keys = keys_list,
    )
}

fn extract_json_object_candidates(text: &str) -> Vec<&str> {
    let mut candidates = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find("```") {
        let after_fence = &rest[start + 3..];
        let Some(nl) = after_fence.find('\n') else {
            break;
        };
        let lang = after_fence[..nl].trim().to_ascii_lowercase();
        let body_start = &after_fence[nl + 1..];
        let Some(end) = body_start.find("```") else {
            break;
        };
        let body = body_start[..end].trim();
        if lang == "json" || lang.is_empty() || lang.contains("json") {
            candidates.push(body);
        }
        rest = &body_start[end + 3..];
    }

    let mut ordered: Vec<&str> = candidates.into_iter().rev().collect();
    if let (Some(first_brace), Some(last_brace)) = (text.find('{'), text.rfind('}')) {
        if first_brace < last_brace {
            ordered.push(text[first_brace..=last_brace].trim());
        }
    }
    ordered
}

fn find_theme_root(text: &str) -> Option<Value> {
    let candidates = extract_json_object_candidates(text);
    let mut top_level_fallback: Option<Value> = None;

    for candidate in candidates {
        let Ok(val) = serde_json::from_str::<Value>(candidate) else {
            continue;
        };
        let Some(obj) = val.as_object() else {
            continue;
        };
        if obj.get("tokens").and_then(|t| t.as_object()).is_some()
            || obj.get("glass").and_then(|g| g.as_object()).is_some()
        {
            return Some(val);
        }
        if top_level_fallback.is_none()
            && THEME_TOKEN_KEYS.iter().any(|k| obj.contains_key(*k))
        {
            top_level_fallback = Some(val);
        }
    }

    top_level_fallback
}

pub fn parse_and_sanitize_generated_theme(
    raw_text: &str,
    preferred_polarity: Option<&str>,
    agent_id: Option<String>,
) -> Result<GeneratedCustomTheme, String> {
    parse_and_sanitize_generated_theme_with_context(
        raw_text,
        preferred_polarity,
        agent_id,
        false,
        None,
        None,
        None,
    )
}

pub fn parse_and_sanitize_generated_theme_with_context(
    raw_text: &str,
    preferred_polarity: Option<&str>,
    agent_id: Option<String>,
    is_refine: bool,
    current_name: Option<&str>,
    current_tokens: Option<&HashMap<String, String>>,
    current_glass: Option<&CustomThemeGlass>,
) -> Result<GeneratedCustomTheme, String> {
    let root = find_theme_root(raw_text).ok_or_else(|| {
        "AI response did not include a valid theme color palette. Please try again.".to_string()
    })?;

    let token_map = root
        .get("tokens")
        .and_then(|v| v.as_object())
        .or_else(|| root.as_object())
        .ok_or_else(|| {
            "AI response did not include a valid theme color palette. Please try again.".to_string()
        })?;

    let mut valid_tokens: HashMap<String, String> = HashMap::new();
    let mut invalid_or_missing = 0usize;

    for key in THEME_TOKEN_KEYS {
        match token_map.get(key).and_then(|v| v.as_str()) {
            Some(raw_val) => match normalize_token_color(raw_val) {
                Some(hsl) => {
                    valid_tokens.insert(key.to_string(), hsl);
                }
                None => {
                    invalid_or_missing += 1;
                }
            },
            None => {
                if !is_refine {
                    invalid_or_missing += 1;
                }
            }
        }
    }

    let parsed_glass = root.get("glass").and_then(parse_glass_from_json);

    if is_refine {
        if valid_tokens.is_empty() && parsed_glass.is_none() {
            return Err(
                "AI response did not include any valid theme changes. Please try again."
                    .to_string(),
            );
        }
    } else if valid_tokens.len() < MIN_VALID_GENERATED_TOKENS {
        return Err(
            "AI response did not include a valid theme color palette. Please try again."
                .to_string(),
        );
    }

    let explicit_polarity = root
        .get("polarity")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| s == "dark" || s == "light");

    let polarity = if let Some(pol) = explicit_polarity {
        pol
    } else if !is_refine {
        if let Some(bg_lum) = valid_tokens
            .get("background")
            .and_then(|bg| relative_luminance_hsl(bg))
        {
            if bg_lum < 0.35 {
                "dark".to_string()
            } else {
                "light".to_string()
            }
        } else if let Some(pref) = preferred_polarity
            .map(str::trim)
            .filter(|s| *s == "dark" || *s == "light")
        {
            pref.to_string()
        } else {
            "dark".to_string()
        }
    } else if let Some(pref) = preferred_polarity
        .map(str::trim)
        .filter(|s| *s == "dark" || *s == "light")
    {
        pref.to_string()
    } else {
        "dark".to_string()
    };

    let fallback = fallback_tokens_for_polarity(&polarity);
    let mut tokens = HashMap::with_capacity(THEME_TOKEN_KEYS.len());
    let mut warnings = Vec::new();

    for key in THEME_TOKEN_KEYS {
        if let Some(val) = valid_tokens.get(key) {
            tokens.insert(key.to_string(), val.clone());
        } else if is_refine {
            if let Some(existing) = current_tokens
                .and_then(|m| m.get(key))
                .and_then(|v| normalize_token_color(v))
            {
                tokens.insert(key.to_string(), existing);
            } else if let Some(fb) = fallback.get(key) {
                tokens.insert(key.to_string(), fb.clone());
            }
        } else if let Some(fb) = fallback.get(key) {
            tokens.insert(key.to_string(), fb.clone());
        }
    }

    if !is_refine && invalid_or_missing > 0 {
        warnings.push(format!(
            "Filled {} missing or invalid token{} from the default {} template.",
            invalid_or_missing,
            if invalid_or_missing == 1 { "" } else { "s" },
            polarity
        ));
    }

    let mut adjusted_contrast = false;
    for (fg_key, bg_key) in CONTRAST_PAIRS {
        let Some(bg_val) = tokens.get(bg_key).cloned() else {
            continue;
        };
        let Some(fg_val) = tokens.get(fg_key).cloned() else {
            continue;
        };
        let (safe_fg, changed) =
            ensure_readable_foreground(&bg_val, &fg_val, WCAG_AA_MIN_CONTRAST);
        if changed {
            tokens.insert(fg_key.to_string(), safe_fg);
            adjusted_contrast = true;
        }
    }
    if adjusted_contrast {
        warnings.push("Adjusted foreground contrast for readability.".to_string());
    }

    let raw_name = root.get("name").and_then(|v| v.as_str()).unwrap_or("");
    let fallback_name = if is_refine {
        current_name
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("AI Custom Theme")
    } else {
        "AI Custom Theme"
    };
    let name = sanitize_custom_theme_name(raw_name, fallback_name);
    let glass = parsed_glass.or_else(|| {
        if is_refine {
            current_glass.cloned().map(sanitize_glass_settings)
        } else {
            None
        }
    });

    Ok(GeneratedCustomTheme {
        name,
        polarity,
        tokens,
        glass,
        warnings,
        agent_id,
    })
}

pub async fn generate_custom_theme(
    db: &Db,
    secret_store: &SecretStore,
    input: GenerateCustomThemeInput,
) -> Result<GeneratedCustomTheme, String> {
    let trimmed_prompt = input.prompt.trim();
    if trimmed_prompt.is_empty() {
        return Err(
            "Describe the theme you want to generate (e.g., \"make it Matrix themed\")."
                .to_string(),
        );
    }
    if trimmed_prompt.chars().count() > MAX_THEME_PROMPT_LEN {
        return Err(format!(
            "Theme description must be {} characters or fewer.",
            MAX_THEME_PROMPT_LEN
        ));
    }

    let prompt_text = build_theme_generator_prompt(&input);
    let agent_id = input
        .agent_connection_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let (reply_text, resolved_agent_id) = service::run_ephemeral_acp_prompt(
        db,
        secret_store,
        agent_id,
        None,
        prompt_text,
        Duration::from_secs(90),
    )
    .await?;

    let is_refine = input
        .mode
        .as_deref()
        .map(|m| m.trim().eq_ignore_ascii_case("refine"))
        .unwrap_or(false);

    parse_and_sanitize_generated_theme_with_context(
        &reply_text,
        input.preferred_polarity.as_deref(),
        Some(resolved_agent_id),
        is_refine,
        input.current_name.as_deref(),
        input.current_tokens.as_ref(),
        input.current_glass.as_ref(),
    )
}
