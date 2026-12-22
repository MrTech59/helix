/**
 * Helix theme engine: curated dark/light presets, accent swatches, font-size
 * scale, corner-radius presets, persistence (with legacy `helix_theme`
 * migration), OS `prefers-color-scheme` sync, and DOM application of CSS
 * custom properties.
 *
 * Token values are HSL triplets ("H S% L%") matching the Tailwind semantic
 * token contract in tailwind.config.js (`hsl(var(--token))`).
 */

export type ColorMode = "system" | "dark" | "light";
export type ThemePolarity = "dark" | "light";

export type DarkThemePresetId =
  | "tron-grid"
  | "helix-oled"
  | "midnight-slate"
  | "tokyo-night"
  | "catppuccin-mocha"
  | "nord"
  | "high-contrast-dark";

export type LightThemePresetId =
  | "helix-paper"
  | "warm-alabaster"
  | "catppuccin-latte"
  | "rose-pine-dawn"
  | "high-contrast-light";

export type ThemePresetId = DarkThemePresetId | LightThemePresetId;
export type CustomThemeId = `custom-${string}`;
export type ThemeSelectionId = ThemePresetId | CustomThemeId;

export interface CustomTheme {
  /** Prefixed with "custom-" (e.g. `custom-${crypto.randomUUID()}`). Never collides with built-in preset IDs. */
  id: CustomThemeId;
  /** User-facing name, trimmed, 1–48 characters. */
  name: string;
  /** Determines `.dark` class, `color-scheme`, and which slot (darkPreset vs lightPreset) it occupies. */
  polarity: ThemePolarity;
  /** Built-in preset this theme was cloned from; used for fallback tokens, reset-to-base, and Shiki derivation. */
  basePresetId: ThemePresetId;
  /** Sparse token overrides in canonical HSL triplet format ("H S% L%"). Keys must be in THEME_TOKEN_KEYS. */
  overrides: Partial<ThemeTokens>;
  /** Optional in-app glassmorphism settings (translucent surfaces, backdrop blur, ambient glow). */
  glass?: ThemeGlassSettings;
  /** Optional asset-backed workspace background image settings. */
  backgroundImage?: ThemeBackgroundImage;
  /** ISO-8601 timestamps. */
  createdAt: string;
  updatedAt: string;
}

export type BackgroundImageFit = "cover" | "contain" | "fill";
export type BackgroundImagePosition =
  | "center"
  | "top"
  | "bottom"
  | "left"
  | "right";

export interface ThemeBackgroundImage {
  /** Master toggle so users can temporarily disable the image without removing it. */
  enabled: boolean;
  /** Backend attachment asset UUID returned by uploadAttachmentFile. */
  assetId?: string;
  /** Optional original filename for display in the editor UI. */
  fileName?: string;
  /** Image visibility opacity over --background (0.05 .. 1.0). */
  opacity: number;
  /** Image blur radius in pixels (0 .. 24). */
  blurPx: number;
  /** CSS background sizing mode. */
  fit: BackgroundImageFit;
  /** CSS background alignment position. */
  position: BackgroundImagePosition;
}

export const DEFAULT_BACKGROUND_IMAGE: ThemeBackgroundImage = {
  enabled: false,
  opacity: 0.35,
  blurPx: 0,
  fit: "cover",
  position: "center",
};

export const BACKGROUND_IMAGE_FITS: readonly BackgroundImageFit[] = [
  "cover",
  "contain",
  "fill",
];

export const BACKGROUND_IMAGE_POSITIONS: readonly BackgroundImagePosition[] = [
  "center",
  "top",
  "bottom",
  "left",
  "right",
];

export interface ThemeGlassSettings {
  /** Master toggle for in-app glassmorphism effects. */
  enabled: boolean;
  /** Surface opacity for cards, sidebars, and panels (0.10 .. 1.0). */
  surfaceOpacity: number;
  /** Surface opacity for modals, popovers, and dialogs (0.30 .. 1.0). */
  popoverOpacity: number;
  /** Backdrop blur radius in pixels (0 .. 32). */
  blurPx: number;
  /** Border opacity (0.05 .. 1.0). */
  borderOpacity: number;
  /** Ambient background glow intensity (0 .. 1.0). */
  ambientGlow: number;
}

export const DEFAULT_GLASS_SETTINGS: ThemeGlassSettings = {
  enabled: false,
  surfaceOpacity: 0.72,
  popoverOpacity: 0.78,
  blurPx: 14,
  borderOpacity: 0.35,
  ambientGlow: 0.35,
};

export type AccentColorId =
  | "preset"
  | "blue"
  | "violet"
  | "emerald"
  | "amber"
  | "rose"
  | "cyan"
  | "orange"
  | "custom";

export type FontSizeScale = "compact" | "default" | "comfortable" | "large";
export type CornerRadiusPreset = "sharp" | "default" | "rounded";

export interface AppearanceSettings {
  colorMode: ColorMode;
  darkPreset: DarkThemePresetId | CustomThemeId;
  lightPreset: LightThemePresetId | CustomThemeId;
  accentColor: AccentColorId;
  customAccentHex: string;
  fontSize: FontSizeScale;
  cornerRadius: CornerRadiusPreset;
}

export const APPEARANCE_STORAGE_KEY = "helix_appearance";
export const LEGACY_THEME_STORAGE_KEY = "helix_theme";
export const CUSTOM_THEMES_STORAGE_KEY = "helix_custom_themes";
export const MAX_CUSTOM_THEMES = 50;
export const MAX_CUSTOM_THEME_NAME_LEN = 48;

export const DEFAULT_APPEARANCE: AppearanceSettings & {
  darkPreset: DarkThemePresetId;
  lightPreset: LightThemePresetId;
} = {
  colorMode: "dark",
  darkPreset: "tron-grid",
  lightPreset: "helix-paper",
  accentColor: "preset",
  customAccentHex: "#3b82f6",
  fontSize: "default",
  cornerRadius: "sharp",
};

// ---------------------------------------------------------------------------
// Tokens & presets
// ---------------------------------------------------------------------------

export const THEME_TOKEN_KEYS = [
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
] as const;

export type ThemeTokenKey = (typeof THEME_TOKEN_KEYS)[number];
export type ThemeTokens = Record<ThemeTokenKey, string>;

export interface ThemePreset {
  id: ThemeSelectionId;
  polarity: ThemePolarity;
  label: string;
  description: string;
  metaThemeColor: string;
  shikiTheme: string;
  tokens: ThemeTokens;
  glass?: ThemeGlassSettings;
  backgroundImage?: ThemeBackgroundImage;
}

const DARK_DESTRUCTIVE = "0 72% 51%";
const LIGHT_DESTRUCTIVE = "0 72% 41%";
const DESTRUCTIVE_FOREGROUND = "0 0% 98%";
const NEAR_WHITE = "0 0% 98%";
const NEAR_BLACK = "240 10% 6%";

function tokens(partial: Omit<ThemeTokens, "code-border"> & { "code-border"?: string }): ThemeTokens {
  return {
    ...partial,
    "code-border": partial["code-border"] ?? partial.border,
  };
}

export const DARK_THEME_PRESETS: Record<DarkThemePresetId, ThemePreset> = {
  "tron-grid": {
    id: "tron-grid",
    polarity: "dark",
    label: "Tron Grid",
    description: "Deep midnight navy with electric cyan grid accents.",
    metaThemeColor: "#060b14",
    shikiTheme: "nord",
    tokens: tokens({
      background: "218.6 53.8% 5.1%",
      foreground: "202.8 100% 94.3%",
      card: "218.4 53.2% 9.2%",
      "card-foreground": "202.8 100% 94.3%",
      popover: "217.7 52.2% 13.1%",
      "popover-foreground": "201 100% 96.1%",
      primary: "189.2 100% 50%",
      "primary-foreground": "203.5 79.3% 5.7%",
      secondary: "216.3 51.1% 18.4%",
      "secondary-foreground": "200 100% 90%",
      muted: "216.9 49.4% 15.5%",
      "muted-foreground": "205.6 46.6% 68.4%",
      accent: "207 63.8% 18.4%",
      "accent-foreground": "186.1 100% 71.2%",
      destructive: "3.6 72.5% 45.7%",
      "destructive-foreground": "12 100% 98%",
      border: "210.5 56.2% 20.6%",
      input: "210.4 55.7% 25.7%",
      ring: "189.2 100% 50%",
      "code-bg": "220 60% 3.9%",
      "code-border": "207.1 65.8% 21.8%",
    }),
  },
  "helix-oled": {
    id: "helix-oled",
    polarity: "dark",
    label: "Helix OLED",
    description: "Deep OLED black with crisp cobalt accents.",
    metaThemeColor: "#090a0d",
    shikiTheme: "github-dark-default",
    tokens: tokens({
      background: "225 18% 4.3%",
      foreground: "0 0% 98%",
      card: "228 15% 6.5%",
      "card-foreground": "0 0% 98%",
      popover: "228 14% 8.5%",
      "popover-foreground": "0 0% 98%",
      primary: "217.2 91.2% 59.8%",
      "primary-foreground": "222.2 47.4% 11.2%",
      secondary: "228 10% 13%",
      "secondary-foreground": "0 0% 98%",
      muted: "228 10% 13%",
      "muted-foreground": "225 8% 64%",
      accent: "228 10% 13%",
      "accent-foreground": "0 0% 98%",
      destructive: DARK_DESTRUCTIVE,
      "destructive-foreground": DESTRUCTIVE_FOREGROUND,
      border: "228 10% 16%",
      input: "228 10% 16%",
      ring: "217.2 91.2% 59.8%",
      "code-bg": "228 16% 5.5%",
    }),
  },
  "midnight-slate": {
    id: "midnight-slate",
    polarity: "dark",
    label: "Midnight Slate",
    description: "Elevated cool charcoal with soft slate contrast.",
    metaThemeColor: "#11151d",
    shikiTheme: "github-dark-default",
    tokens: tokens({
      background: "222 24% 9%",
      foreground: "210 25% 96%",
      card: "222 22% 12%",
      "card-foreground": "210 25% 96%",
      popover: "222 20% 14.5%",
      "popover-foreground": "210 25% 96%",
      primary: "213 94% 64%",
      "primary-foreground": NEAR_WHITE,
      secondary: "220 18% 17%",
      "secondary-foreground": "210 25% 96%",
      muted: "220 18% 17%",
      "muted-foreground": "215 16% 65%",
      accent: "220 18% 17%",
      "accent-foreground": "210 25% 96%",
      destructive: DARK_DESTRUCTIVE,
      "destructive-foreground": DESTRUCTIVE_FOREGROUND,
      border: "220 16% 21%",
      input: "220 16% 21%",
      ring: "213 94% 64%",
      "code-bg": "222 26% 7.5%",
    }),
  },
  "tokyo-night": {
    id: "tokyo-night",
    polarity: "dark",
    label: "Tokyo Night",
    description: "Indigo-tinted twilight with electric periwinkle.",
    metaThemeColor: "#161722",
    shikiTheme: "tokyo-night",
    tokens: tokens({
      background: "235 21% 11%",
      foreground: "227 68% 88%",
      card: "234 21% 14%",
      "card-foreground": "227 68% 88%",
      popover: "234 20% 17%",
      "popover-foreground": "227 68% 88%",
      primary: "221 89% 72%",
      "primary-foreground": NEAR_WHITE,
      secondary: "235 19% 20%",
      "secondary-foreground": "227 68% 88%",
      muted: "235 19% 20%",
      "muted-foreground": "229 22% 60%",
      accent: "235 19% 20%",
      "accent-foreground": "227 68% 88%",
      destructive: DARK_DESTRUCTIVE,
      "destructive-foreground": DESTRUCTIVE_FOREGROUND,
      border: "235 18% 24%",
      input: "235 18% 24%",
      ring: "221 89% 72%",
      "code-bg": "236 23% 9%",
    }),
  },
  "catppuccin-mocha": {
    id: "catppuccin-mocha",
    polarity: "dark",
    label: "Catppuccin Mocha",
    description: "Warm dark espresso with pastel lavender.",
    metaThemeColor: "#1e1e2e",
    shikiTheme: "catppuccin-mocha",
    tokens: tokens({
      background: "240 21% 15%",
      foreground: "226 64% 88%",
      card: "240 21% 12%",
      "card-foreground": "226 64% 88%",
      popover: "237 16% 20%",
      "popover-foreground": "226 64% 88%",
      primary: "232 97% 85%",
      "primary-foreground": NEAR_BLACK,
      secondary: "237 16% 23%",
      "secondary-foreground": "226 64% 88%",
      muted: "237 16% 23%",
      "muted-foreground": "228 24% 68%",
      accent: "237 16% 23%",
      "accent-foreground": "226 64% 88%",
      destructive: DARK_DESTRUCTIVE,
      "destructive-foreground": DESTRUCTIVE_FOREGROUND,
      border: "234 14% 28%",
      input: "234 14% 28%",
      ring: "232 97% 85%",
      "code-bg": "240 23% 10%",
    }),
  },
  nord: {
    id: "nord",
    polarity: "dark",
    label: "Nord",
    description: "Arctic polar night with frost cyan.",
    metaThemeColor: "#272c36",
    shikiTheme: "nord",
    tokens: tokens({
      background: "220 16% 18%",
      foreground: "218 27% 92%",
      card: "222 16% 22%",
      "card-foreground": "218 27% 92%",
      popover: "220 17% 25%",
      "popover-foreground": "218 27% 92%",
      primary: "193 43% 67%",
      "primary-foreground": NEAR_BLACK,
      secondary: "220 16% 28%",
      "secondary-foreground": "218 27% 92%",
      muted: "220 16% 28%",
      "muted-foreground": "219 18% 68%",
      accent: "220 16% 28%",
      "accent-foreground": "218 27% 92%",
      destructive: DARK_DESTRUCTIVE,
      "destructive-foreground": DESTRUCTIVE_FOREGROUND,
      border: "220 16% 32%",
      input: "220 16% 32%",
      ring: "193 43% 67%",
      "code-bg": "220 18% 15%",
    }),
  },
  "high-contrast-dark": {
    id: "high-contrast-dark",
    polarity: "dark",
    label: "High Contrast Dark",
    description: "Pure black with WCAG AAA borders and text.",
    metaThemeColor: "#000000",
    shikiTheme: "github-dark-high-contrast",
    tokens: tokens({
      background: "0 0% 0%",
      foreground: "0 0% 100%",
      card: "0 0% 4%",
      "card-foreground": "0 0% 100%",
      popover: "0 0% 7%",
      "popover-foreground": "0 0% 100%",
      primary: "210 100% 66%",
      "primary-foreground": NEAR_WHITE,
      secondary: "0 0% 14%",
      "secondary-foreground": "0 0% 100%",
      muted: "0 0% 14%",
      "muted-foreground": "0 0% 78%",
      accent: "0 0% 14%",
      "accent-foreground": "0 0% 100%",
      destructive: "0 90% 60%",
      "destructive-foreground": DESTRUCTIVE_FOREGROUND,
      border: "0 0% 42%",
      input: "0 0% 42%",
      ring: "210 100% 66%",
      "code-bg": "0 0% 3%",
    }),
  },
};

export const LIGHT_THEME_PRESETS: Record<LightThemePresetId, ThemePreset> = {
  "helix-paper": {
    id: "helix-paper",
    polarity: "light",
    label: "Helix Paper",
    description: "Crisp daylight white with neutral zinc chrome.",
    metaThemeColor: "#ffffff",
    shikiTheme: "github-light-default",
    tokens: tokens({
      background: "0 0% 100%",
      foreground: "240 10% 6%",
      card: "240 10% 98.5%",
      "card-foreground": "240 10% 6%",
      popover: "0 0% 100%",
      "popover-foreground": "240 10% 6%",
      primary: "221.2 83.2% 53.3%",
      "primary-foreground": "210 40% 98%",
      secondary: "240 5% 95%",
      "secondary-foreground": "240 10% 6%",
      muted: "240 5% 95%",
      "muted-foreground": "240 4% 43%",
      accent: "240 5% 95%",
      "accent-foreground": "240 10% 6%",
      destructive: LIGHT_DESTRUCTIVE,
      "destructive-foreground": DESTRUCTIVE_FOREGROUND,
      border: "240 6% 88%",
      input: "240 6% 88%",
      ring: "221.2 83.2% 53.3%",
      "code-bg": "240 6% 96.5%",
    }),
  },
  "warm-alabaster": {
    id: "warm-alabaster",
    polarity: "light",
    label: "Warm Alabaster",
    description: "Soft paper tone engineered for long reading sessions.",
    metaThemeColor: "#f9f7f3",
    shikiTheme: "vitesse-light",
    tokens: tokens({
      background: "40 25% 97%",
      foreground: "30 14% 12%",
      card: "40 22% 94.5%",
      "card-foreground": "30 14% 12%",
      popover: "40 25% 98%",
      "popover-foreground": "30 14% 12%",
      primary: "217 78% 48%",
      "primary-foreground": NEAR_WHITE,
      secondary: "38 18% 91%",
      "secondary-foreground": "30 14% 12%",
      muted: "38 18% 91%",
      "muted-foreground": "30 8% 42%",
      accent: "38 18% 91%",
      "accent-foreground": "30 14% 12%",
      destructive: LIGHT_DESTRUCTIVE,
      "destructive-foreground": DESTRUCTIVE_FOREGROUND,
      border: "36 14% 84%",
      input: "36 14% 84%",
      ring: "217 78% 48%",
      "code-bg": "38 20% 93%",
    }),
  },
  "catppuccin-latte": {
    id: "catppuccin-latte",
    polarity: "light",
    label: "Catppuccin Latte",
    description: "Cool pastel cream with crisp indigo.",
    metaThemeColor: "#eff1f5",
    shikiTheme: "catppuccin-latte",
    tokens: tokens({
      background: "220 23% 95%",
      foreground: "234 16% 25%",
      card: "220 22% 92%",
      "card-foreground": "234 16% 25%",
      popover: "220 23% 97%",
      "popover-foreground": "234 16% 25%",
      primary: "231 97% 62%",
      "primary-foreground": NEAR_WHITE,
      secondary: "223 16% 87%",
      "secondary-foreground": "234 16% 25%",
      muted: "223 16% 87%",
      "muted-foreground": "233 12% 42%",
      accent: "223 16% 87%",
      "accent-foreground": "234 16% 25%",
      destructive: LIGHT_DESTRUCTIVE,
      "destructive-foreground": DESTRUCTIVE_FOREGROUND,
      border: "225 14% 80%",
      input: "225 14% 80%",
      ring: "231 97% 62%",
      "code-bg": "220 21% 90%",
    }),
  },
  "rose-pine-dawn": {
    id: "rose-pine-dawn",
    polarity: "light",
    label: "Rosé Pine Dawn",
    description: "Warm sunlit ivory with muted pine accents.",
    metaThemeColor: "#faf4ed",
    shikiTheme: "rose-pine-dawn",
    tokens: tokens({
      background: "32 57% 95%",
      foreground: "248 19% 30%",
      card: "35 100% 98%",
      "card-foreground": "248 19% 30%",
      popover: "32 45% 97%",
      "popover-foreground": "248 19% 30%",
      primary: "197 49% 38%",
      "primary-foreground": NEAR_WHITE,
      secondary: "33 43% 90%",
      "secondary-foreground": "248 19% 30%",
      muted: "33 43% 90%",
      "muted-foreground": "248 12% 45%",
      accent: "33 43% 90%",
      "accent-foreground": "248 19% 30%",
      destructive: LIGHT_DESTRUCTIVE,
      "destructive-foreground": DESTRUCTIVE_FOREGROUND,
      border: "32 25% 84%",
      input: "32 25% 84%",
      ring: "197 49% 38%",
      "code-bg": "33 42% 92%",
    }),
  },
  "high-contrast-light": {
    id: "high-contrast-light",
    polarity: "light",
    label: "High Contrast Light",
    description: "Pure white with stark borders and WCAG AAA contrast.",
    metaThemeColor: "#ffffff",
    shikiTheme: "github-light-high-contrast",
    tokens: tokens({
      background: "0 0% 100%",
      foreground: "0 0% 0%",
      card: "0 0% 98%",
      "card-foreground": "0 0% 0%",
      popover: "0 0% 100%",
      "popover-foreground": "0 0% 0%",
      primary: "220 100% 38%",
      "primary-foreground": NEAR_WHITE,
      secondary: "0 0% 93%",
      "secondary-foreground": "0 0% 0%",
      muted: "0 0% 93%",
      "muted-foreground": "0 0% 22%",
      accent: "0 0% 93%",
      "accent-foreground": "0 0% 0%",
      destructive: "0 90% 36%",
      "destructive-foreground": DESTRUCTIVE_FOREGROUND,
      border: "0 0% 28%",
      input: "0 0% 28%",
      ring: "220 100% 38%",
      "code-bg": "0 0% 96%",
    }),
  },
};

export const DARK_PRESET_IDS = Object.keys(DARK_THEME_PRESETS) as DarkThemePresetId[];
export const LIGHT_PRESET_IDS = Object.keys(LIGHT_THEME_PRESETS) as LightThemePresetId[];
export const ALL_PRESET_IDS: ThemePresetId[] = [...DARK_PRESET_IDS, ...LIGHT_PRESET_IDS];

export function isDarkPresetId(id: string): id is DarkThemePresetId {
  return (DARK_PRESET_IDS as string[]).includes(id);
}

export function isLightPresetId(id: string): id is LightThemePresetId {
  return (LIGHT_PRESET_IDS as string[]).includes(id);
}

export function isValidPresetId(id: string): id is ThemePresetId {
  return isDarkPresetId(id) || isLightPresetId(id);
}

export function isCustomThemeId(id: unknown): id is CustomThemeId {
  return typeof id === "string" && /^custom-[a-zA-Z0-9_-]{4,64}$/.test(id);
}

export function defaultPresetForPolarity(polarity: ThemePolarity): ThemePresetId {
  return polarity === "dark" ? "tron-grid" : "helix-paper";
}

export function getPresetById(id: ThemePresetId): ThemePreset {
  return isDarkPresetId(id)
    ? DARK_THEME_PRESETS[id]
    : LIGHT_THEME_PRESETS[id];
}

// ---------------------------------------------------------------------------
// Accent colors
// ---------------------------------------------------------------------------

export interface AccentPreset {
  id: AccentColorId;
  label: string;
  /** Preview swatch hex; "" for "preset" (uses the active preset's native accent). */
  swatch: string;
  /** Resolved --primary HSL triplet per polarity; "" when native to preset. */
  dark: string;
  light: string;
}

export const ACCENT_COLOR_PRESETS: AccentPreset[] = [
  { id: "preset", label: "Theme default", swatch: "", dark: "", light: "" },
  { id: "blue", label: "Cobalt", swatch: "#3b82f6", dark: "217 91% 60%", light: "221 83% 53%" },
  { id: "violet", label: "Violet", swatch: "#8b5cf6", dark: "263 85% 68%", light: "262 80% 52%" },
  { id: "emerald", label: "Emerald", swatch: "#10b981", dark: "160 84% 45%", light: "160 84% 34%" },
  { id: "amber", label: "Amber", swatch: "#f59e0b", dark: "38 92% 55%", light: "32 95% 42%" },
  { id: "rose", label: "Rose", swatch: "#f43f5e", dark: "350 89% 63%", light: "347 77% 48%" },
  { id: "cyan", label: "Cyan", swatch: "#06b6d4", dark: "190 90% 52%", light: "192 91% 36%" },
  { id: "orange", label: "Tangerine", swatch: "#f97316", dark: "24 95% 58%", light: "21 90% 45%" },
  { id: "custom", label: "Custom", swatch: "", dark: "", light: "" },
];

export const ACCENT_COLOR_IDS = ACCENT_COLOR_PRESETS.map((a) => a.id);

export const FONT_SIZE_SCALES: Record<FontSizeScale, string> = {
  compact: "14.5px",
  default: "16px",
  comfortable: "17px",
  large: "18px",
};

export const FONT_SIZE_SCALE_IDS: FontSizeScale[] = [
  "compact",
  "default",
  "comfortable",
  "large",
];

export const CORNER_RADIUS_PRESETS: Record<CornerRadiusPreset, string> = {
  sharp: "0.25rem",
  default: "0.5rem",
  rounded: "0.75rem",
};

export const CORNER_RADIUS_IDS: CornerRadiusPreset[] = [
  "sharp",
  "default",
  "rounded",
];

const COLOR_MODE_IDS: ColorMode[] = ["system", "dark", "light"];

// ---------------------------------------------------------------------------
// Color math (WCAG-aware accent foregrounds)
// ---------------------------------------------------------------------------

export function isValidHexColor(hex: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(hex);
}

export function hexToRgb(hex: string): [number, number, number] | null {
  if (!isValidHexColor(hex)) return null;
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

export function rgbToHsl(r: number, g: number, b: number): string {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  let h = 0;
  if (delta !== 0) {
    if (max === rn) h = ((gn - bn) / delta) % 6;
    else if (max === gn) h = (bn - rn) / delta + 2;
    else h = (rn - gn) / delta + 4;
  }
  h = Math.round(h * 600) / 10;
  if (h < 0) h += 360;
  const l = (max + min) / 2;
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));
  return `${h} ${Math.round(s * 1000) / 10}% ${Math.round(l * 1000) / 10}%`;
}

export function hexToHsl(hex: string): string | null {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  return rgbToHsl(rgb[0], rgb[1], rgb[2]);
}

const HSL_TRIPLET_REGEX = /^(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%$/;

function parseHslTriplet(hsl: string): [number, number, number] | null {
  const m = hsl.trim().match(HSL_TRIPLET_REGEX);
  if (!m) return null;
  const h = parseFloat(m[1]);
  const s = parseFloat(m[2]);
  const l = parseFloat(m[3]);
  if (
    !Number.isFinite(h) ||
    !Number.isFinite(s) ||
    !Number.isFinite(l) ||
    h < 0 ||
    h > 360 ||
    s < 0 ||
    s > 100 ||
    l < 0 ||
    l > 100
  ) {
    return null;
  }
  return [h, s, l];
}

export function isValidHslTriplet(value: string): boolean {
  return parseHslTriplet(value) !== null;
}

/**
 * Normalize a token color from either a canonical HSL triplet ("H S% L%"),
 * a 6-digit hex color ("#rrggbb"), or a 3-digit hex color ("#rgb") into a
 * canonical HSL triplet. Returns null if invalid.
 */
export function normalizeTokenColor(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = parseHslTriplet(trimmed);
  if (parsed) {
    return `${parsed[0]} ${parsed[1]}% ${parsed[2]}%`;
  }
  if (isValidHexColor(trimmed)) {
    return hexToHsl(trimmed);
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return hexToHsl(`#${r}${r}${g}${g}${b}${b}`);
  }
  return null;
}

function hslToRgbTriplet(hsl: string): [number, number, number] | null {
  const parsed = parseHslTriplet(hsl);
  if (!parsed) return null;
  const [h, s, l] = parsed;
  const sn = s / 100;
  const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let rgb: [number, number, number];
  if (hp < 1) rgb = [c, x, 0];
  else if (hp < 2) rgb = [x, c, 0];
  else if (hp < 3) rgb = [0, c, x];
  else if (hp < 4) rgb = [0, x, c];
  else if (hp < 5) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  const m = ln - c / 2;
  return rgb.map((v) =>
    Math.min(255, Math.max(0, Math.round((v + m) * 255))),
  ) as [number, number, number];
}

/** Convert an HSL triplet ("H S% L%") to lowercase 6-digit hex ("#rrggbb"). */
export function hslToHex(hsl: string): string | null {
  const rgb = hslToRgbTriplet(hsl);
  if (!rgb) return null;
  const toHex = (n: number) => n.toString(16).padStart(2, "0");
  return `#${toHex(rgb[0])}${toHex(rgb[1])}${toHex(rgb[2])}`;
}

/** WCAG 2.x relative luminance of an HSL triplet, in [0, 1]. */
export function relativeLuminance(hsl: string): number | null {
  const rgb = hslToRgbTriplet(hsl);
  if (!rgb) return null;
  const [r, g, b] = rgb.map((v) => {
    const n = v / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio between two HSL triplets, in [1, 21]. */
export function contrastRatio(hslA: string, hslB: string): number | null {
  const lumA = relativeLuminance(hslA);
  const lumB = relativeLuminance(hslB);
  if (lumA === null || lumB === null) return null;
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Ensure `fgHsl` meets `minRatio` contrast against `bgHsl`. If it fails,
 * returns whichever of near-white or near-black yields higher contrast.
 */
export function ensureReadableForeground(
  bgHsl: string,
  fgHsl: string,
  minRatio = 4.5,
): { hsl: string; adjusted: boolean } {
  const current = contrastRatio(bgHsl, fgHsl);
  if (current !== null && current >= minRatio) {
    return { hsl: fgHsl, adjusted: false };
  }
  const whiteRatio = contrastRatio(bgHsl, NEAR_WHITE);
  const blackRatio = contrastRatio(bgHsl, NEAR_BLACK);
  if (whiteRatio === null || blackRatio === null) {
    return { hsl: fgHsl, adjusted: false };
  }
  const chosen = whiteRatio >= blackRatio ? NEAR_WHITE : NEAR_BLACK;
  return { hsl: chosen, adjusted: chosen !== fgHsl };
}

/**
 * Readable --primary-foreground for a given --primary triplet: near-black for
 * bright accents (luminance > 0.42, e.g. #facc15), near-white otherwise.
 */
export function preferredPrimaryForeground(primaryHsl: string): string {
  const luminance = relativeLuminance(primaryHsl);
  if (luminance !== null && luminance > 0.42) return NEAR_BLACK;
  return NEAR_WHITE;
}

// ---------------------------------------------------------------------------
// Custom themes (cloning, validation, sanitization, persistence)
// ---------------------------------------------------------------------------

function generateCustomThemeId(): CustomThemeId {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `custom-${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `custom-${Date.now().toString(36)}-${rand}`;
}

export function sanitizeCustomThemeName(
  raw: unknown,
  fallback = "Custom Theme",
): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, MAX_CUSTOM_THEME_NAME_LEN)
    .trim();
  return cleaned || fallback;
}

export function sanitizeTokenOverrides(raw: unknown): Partial<ThemeTokens> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const record = raw as Record<string, unknown>;
  const out: Partial<ThemeTokens> = {};
  for (const key of THEME_TOKEN_KEYS) {
    if (!(key in record)) continue;
    const normalized = normalizeTokenColor(record[key]);
    if (normalized) {
      out[key] = normalized;
    }
  }
  return out;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const clamped = Math.min(max, Math.max(min, value));
  return Math.round(clamped * 100) / 100;
}

export function sanitizeGlassSettings(raw: unknown): ThemeGlassSettings | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const enabled = typeof record.enabled === "boolean" ? record.enabled : false;
  return {
    enabled,
    surfaceOpacity: clampNumber(
      record.surfaceOpacity,
      0.1,
      1,
      DEFAULT_GLASS_SETTINGS.surfaceOpacity,
    ),
    popoverOpacity: clampNumber(
      record.popoverOpacity,
      0.3,
      1,
      DEFAULT_GLASS_SETTINGS.popoverOpacity,
    ),
    blurPx: Math.round(
      clampNumber(record.blurPx, 0, 32, DEFAULT_GLASS_SETTINGS.blurPx),
    ),
    borderOpacity: clampNumber(
      record.borderOpacity,
      0.05,
      1,
      DEFAULT_GLASS_SETTINGS.borderOpacity,
    ),
    ambientGlow: clampNumber(
      record.ambientGlow,
      0,
      1,
      DEFAULT_GLASS_SETTINGS.ambientGlow,
    ),
  };
}

export function sanitizeBackgroundAssetId(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128) return undefined;
  return /^[a-zA-Z0-9_-]+$/.test(trimmed) ? trimmed : undefined;
}

export function sanitizeBackgroundFileName(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw.replace(/[\r\n]+/g, " ").trim().slice(0, 128).trim();
  return cleaned || undefined;
}

export function sanitizeBackgroundImage(
  raw: unknown,
): ThemeBackgroundImage | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const assetId = sanitizeBackgroundAssetId(record.assetId);
  if (!assetId) return undefined;
  const fileName = sanitizeBackgroundFileName(record.fileName);
  const enabled = typeof record.enabled === "boolean" ? record.enabled : false;
  const fit = pickEnum(
    typeof record.fit === "string" ? record.fit.trim().toLowerCase() : "",
    BACKGROUND_IMAGE_FITS,
    DEFAULT_BACKGROUND_IMAGE.fit,
  );
  const position = pickEnum(
    typeof record.position === "string"
      ? record.position.trim().toLowerCase()
      : "",
    BACKGROUND_IMAGE_POSITIONS,
    DEFAULT_BACKGROUND_IMAGE.position,
  );
  return {
    enabled,
    assetId,
    ...(fileName ? { fileName } : {}),
    opacity: clampNumber(
      record.opacity,
      0.05,
      1,
      DEFAULT_BACKGROUND_IMAGE.opacity,
    ),
    blurPx: Math.round(
      clampNumber(record.blurPx, 0, 24, DEFAULT_BACKGROUND_IMAGE.blurPx),
    ),
    fit,
    position,
  };
}

export function sanitizeCustomTheme(raw: unknown): CustomTheme | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (!isCustomThemeId(record.id)) return null;
  const polarity: ThemePolarity | null =
    record.polarity === "dark" || record.polarity === "light"
      ? record.polarity
      : null;
  if (!polarity) return null;

  const basePresetId: ThemePresetId =
    typeof record.basePresetId === "string" && isValidPresetId(record.basePresetId)
      ? record.basePresetId
      : defaultPresetForPolarity(polarity);

  const now = new Date().toISOString();
  const createdAt =
    typeof record.createdAt === "string" && record.createdAt.trim()
      ? record.createdAt.trim()
      : now;
  const updatedAt =
    typeof record.updatedAt === "string" && record.updatedAt.trim()
      ? record.updatedAt.trim()
      : createdAt;
  const glass = sanitizeGlassSettings(record.glass);
  const backgroundImage = sanitizeBackgroundImage(record.backgroundImage);

  return {
    id: record.id,
    name: sanitizeCustomThemeName(record.name),
    polarity,
    basePresetId,
    overrides: sanitizeTokenOverrides(record.overrides),
    ...(glass ? { glass } : {}),
    ...(backgroundImage ? { backgroundImage } : {}),
    createdAt,
    updatedAt,
  };
}

export function sanitizeCustomThemes(raw: unknown): CustomTheme[] {
  let list: unknown[];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (
    raw &&
    typeof raw === "object" &&
    Array.isArray((raw as Record<string, unknown>).themes)
  ) {
    list = (raw as Record<string, unknown>).themes as unknown[];
  } else {
    return [];
  }

  const seen = new Set<string>();
  const result: CustomTheme[] = [];
  for (const item of list) {
    if (result.length >= MAX_CUSTOM_THEMES) break;
    const sanitized = sanitizeCustomTheme(item);
    if (!sanitized || seen.has(sanitized.id)) continue;
    seen.add(sanitized.id);
    result.push(sanitized);
  }
  return result;
}

/**
 * Clone any built-in dark or light preset into a brand-new CustomTheme with
 * empty overrides (leaving built-in presets strictly immutable).
 */
export function clonePresetToCustomTheme(
  basePresetId: ThemePresetId,
  name?: string,
): CustomTheme {
  const safeBaseId: ThemePresetId = isValidPresetId(basePresetId)
    ? basePresetId
    : "tron-grid";
  const base = getPresetById(safeBaseId);
  const now = new Date().toISOString();
  const defaultName = `${base.label} Custom`;
  return {
    id: generateCustomThemeId(),
    name: sanitizeCustomThemeName(name ?? defaultName, defaultName),
    polarity: base.polarity,
    basePresetId: safeBaseId,
    overrides: {},
    createdAt: now,
    updatedAt: now,
  };
}

/** Duplicate an existing CustomTheme with a fresh ID and shallow-cloned overrides. */
export function duplicateCustomTheme(source: CustomTheme): CustomTheme {
  const now = new Date().toISOString();
  const suffix = " Copy";
  const baseName = sanitizeCustomThemeName(source.name);
  const trimmedBase =
    baseName.length + suffix.length > MAX_CUSTOM_THEME_NAME_LEN
      ? baseName.slice(0, MAX_CUSTOM_THEME_NAME_LEN - suffix.length).trimEnd()
      : baseName;
  const copyName = sanitizeCustomThemeName(`${trimmedBase}${suffix}`);
  const glass = sanitizeGlassSettings(source.glass);
  const backgroundImage = sanitizeBackgroundImage(source.backgroundImage);
  return {
    id: generateCustomThemeId(),
    name: copyName,
    polarity: source.polarity,
    basePresetId: isValidPresetId(source.basePresetId)
      ? source.basePresetId
      : defaultPresetForPolarity(source.polarity),
    overrides: sanitizeTokenOverrides(source.overrides),
    ...(glass ? { glass } : {}),
    ...(backgroundImage ? { backgroundImage } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Resolve a CustomTheme into a complete ThemePreset by merging validated
 * overrides onto its base preset and deriving metaThemeColor and shikiTheme.
 */
export function resolveCustomThemeAsPreset(custom: CustomTheme): ThemePreset {
  const baseId: ThemePresetId = isValidPresetId(custom.basePresetId)
    ? custom.basePresetId
    : defaultPresetForPolarity(custom.polarity);
  const base = getPresetById(baseId);

  const resolvedTokens = {} as ThemeTokens;
  for (const key of THEME_TOKEN_KEYS) {
    const override = normalizeTokenColor(custom.overrides?.[key]);
    resolvedTokens[key] = override ?? base.tokens[key];
  }

  const metaThemeColor = hslToHex(resolvedTokens.background) ?? base.metaThemeColor;
  const shikiTheme =
    custom.polarity === base.polarity
      ? base.shikiTheme
      : custom.polarity === "dark"
        ? "github-dark-default"
        : "github-light-default";

  const glass = sanitizeGlassSettings(custom.glass);
  const backgroundImage = sanitizeBackgroundImage(custom.backgroundImage);

  return {
    id: custom.id,
    polarity: custom.polarity,
    label: sanitizeCustomThemeName(custom.name),
    description: `Based on ${base.label}`,
    metaThemeColor,
    shikiTheme,
    tokens: resolvedTokens,
    ...(glass ? { glass } : {}),
    ...(backgroundImage ? { backgroundImage } : {}),
  };
}

export function hasStoredCustomThemes(): boolean {
  const storage = safeLocalStorage();
  if (!storage) return false;
  return storage.getItem(CUSTOM_THEMES_STORAGE_KEY) !== null;
}

/** Load persisted custom themes from localStorage (returns [] on missing/corrupt). */
export function loadCustomThemes(): CustomTheme[] {
  const storage = safeLocalStorage();
  if (!storage) return [];
  const raw = storage.getItem(CUSTOM_THEMES_STORAGE_KEY);
  if (!raw) return [];
  try {
    return sanitizeCustomThemes(JSON.parse(raw));
  } catch {
    return [];
  }
}

/** Persist custom themes to localStorage under versioned envelope and return sanitized list. */
export function saveCustomThemesToStorage(
  themes: readonly CustomTheme[],
): CustomTheme[] {
  const sanitized = sanitizeCustomThemes(themes);
  const storage = safeLocalStorage();
  if (!storage) return sanitized;
  try {
    storage.setItem(
      CUSTOM_THEMES_STORAGE_KEY,
      JSON.stringify({ version: 1, themes: sanitized }),
    );
  } catch {
    // storage unavailable (private mode etc.)
  }
  return sanitized;
}

// ---------------------------------------------------------------------------
// Persistence & migration
// ---------------------------------------------------------------------------

function safeLocalStorage(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage
      ? window.localStorage
      : null;
  } catch {
    return null;
  }
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function pickPresetSelection<T extends DarkThemePresetId | LightThemePresetId>(
  value: unknown,
  allowedBuiltins: readonly T[],
  polarity: ThemePolarity,
  customThemes: readonly CustomTheme[],
  fallback: T,
): T | CustomThemeId {
  if (typeof value === "string") {
    if ((allowedBuiltins as readonly string[]).includes(value)) {
      return value as T;
    }
    if (
      isCustomThemeId(value) &&
      customThemes.some((t) => t.id === value && t.polarity === polarity)
    ) {
      return value;
    }
  }
  return fallback;
}

export function sanitizeAppearance(
  raw: unknown,
  customThemes: readonly CustomTheme[] = [],
): AppearanceSettings | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const hex = record.customAccentHex;
  return {
    colorMode: pickEnum(record.colorMode, COLOR_MODE_IDS, DEFAULT_APPEARANCE.colorMode),
    darkPreset: pickPresetSelection(
      record.darkPreset,
      DARK_PRESET_IDS,
      "dark",
      customThemes,
      DEFAULT_APPEARANCE.darkPreset as DarkThemePresetId,
    ),
    lightPreset: pickPresetSelection(
      record.lightPreset,
      LIGHT_PRESET_IDS,
      "light",
      customThemes,
      DEFAULT_APPEARANCE.lightPreset as LightThemePresetId,
    ),
    accentColor: pickEnum(record.accentColor, ACCENT_COLOR_IDS, DEFAULT_APPEARANCE.accentColor),
    customAccentHex:
      typeof hex === "string" && isValidHexColor(hex)
        ? hex.toLowerCase()
        : DEFAULT_APPEARANCE.customAccentHex,
    fontSize: pickEnum(record.fontSize, FONT_SIZE_SCALE_IDS, DEFAULT_APPEARANCE.fontSize),
    cornerRadius: pickEnum(
      record.cornerRadius,
      CORNER_RADIUS_IDS,
      DEFAULT_APPEARANCE.cornerRadius,
    ),
  };
}

export function hasStoredAppearance(): boolean {
  const storage = safeLocalStorage();
  if (!storage) return false;
  return (
    storage.getItem(APPEARANCE_STORAGE_KEY) !== null ||
    storage.getItem(LEGACY_THEME_STORAGE_KEY) !== null
  );
}

/**
 * Load persisted appearance settings. Falls back to a legacy `helix_theme`
 * migration ("light" => colorMode "light") when `helix_appearance` is absent
 * or unparseable.
 */
export function loadAppearance(
  customThemes: readonly CustomTheme[] = loadCustomThemes(),
): AppearanceSettings {
  const storage = safeLocalStorage();
  if (storage) {
    const raw = storage.getItem(APPEARANCE_STORAGE_KEY);
    if (raw) {
      try {
        const parsed = sanitizeAppearance(JSON.parse(raw), customThemes);
        if (parsed) return parsed;
      } catch {
        // fall through to legacy migration
      }
    }
    if (storage.getItem(LEGACY_THEME_STORAGE_KEY) === "light") {
      return { ...DEFAULT_APPEARANCE, colorMode: "light" };
    }
  }
  return { ...DEFAULT_APPEARANCE };
}

/** Persist appearance settings and mirror resolved polarity to the legacy key. */
export function saveAppearance(appearance: AppearanceSettings): void {
  const storage = safeLocalStorage();
  if (!storage) return;
  try {
    storage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(appearance));
    const polarity = resolvePolarity(appearance);
    storage.setItem(LEGACY_THEME_STORAGE_KEY, polarity);
  } catch {
    // storage unavailable (private mode etc.) — theme still applies in-memory
  }
}

/** Reset appearance to defaults, persist, and return the reset settings. */
export function resetAppearance(): AppearanceSettings {
  const next = { ...DEFAULT_APPEARANCE };
  saveAppearance(next);
  return next;
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

/** True when the OS prefers a dark color scheme (defaults to dark). */
export function systemPrefersDark(): boolean {
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function"
  ) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  return true;
}

export function resolvePolarity(
  appearance: AppearanceSettings,
  prefersDark: boolean = systemPrefersDark(),
): ThemePolarity {
  if (appearance.colorMode === "system") {
    return prefersDark ? "dark" : "light";
  }
  return appearance.colorMode;
}

export function resolveActivePreset(
  appearance: AppearanceSettings,
  prefersDark: boolean = systemPrefersDark(),
  customThemes: readonly CustomTheme[] = [],
): ThemePreset {
  const polarity = resolvePolarity(appearance, prefersDark);
  if (polarity === "dark") {
    if (isCustomThemeId(appearance.darkPreset)) {
      const custom = customThemes.find(
        (t) => t.id === appearance.darkPreset && t.polarity === "dark",
      );
      if (custom) return resolveCustomThemeAsPreset(custom);
      return DARK_THEME_PRESETS[DEFAULT_APPEARANCE.darkPreset as DarkThemePresetId];
    }
    if (isDarkPresetId(appearance.darkPreset)) {
      return DARK_THEME_PRESETS[appearance.darkPreset];
    }
    return DARK_THEME_PRESETS[DEFAULT_APPEARANCE.darkPreset as DarkThemePresetId];
  }
  if (isCustomThemeId(appearance.lightPreset)) {
    const custom = customThemes.find(
      (t) => t.id === appearance.lightPreset && t.polarity === "light",
    );
    if (custom) return resolveCustomThemeAsPreset(custom);
    return LIGHT_THEME_PRESETS["helix-paper"];
  }
  if (isLightPresetId(appearance.lightPreset)) {
    return LIGHT_THEME_PRESETS[appearance.lightPreset];
  }
  return LIGHT_THEME_PRESETS["helix-paper"];
}

export interface ResolvedAccent {
  primary: string;
  primaryForeground: string;
}

/**
 * Resolve the accent override for the given appearance/polarity. Returns null
 * when the preset-native accent should be used (id "preset", or a custom hex
 * that fails validation).
 */
export function resolveAccent(
  appearance: AppearanceSettings,
  polarity: ThemePolarity,
): ResolvedAccent | null {
  if (appearance.accentColor === "preset") return null;
  if (appearance.accentColor === "custom") {
    const primary = hexToHsl(appearance.customAccentHex);
    if (!primary) return null;
    return { primary, primaryForeground: preferredPrimaryForeground(primary) };
  }
  const accent = ACCENT_COLOR_PRESETS.find((a) => a.id === appearance.accentColor);
  if (!accent) return null;
  const primary = polarity === "dark" ? accent.dark : accent.light;
  if (!primary) return null;
  return { primary, primaryForeground: preferredPrimaryForeground(primary) };
}

/** Subscribe to OS `prefers-color-scheme` changes. Returns an unsubscribe fn. */
export function subscribeToSystemTheme(
  callback: (prefersDark: boolean) => void,
): () => void {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return () => {};
  }
  const mql = window.matchMedia("(prefers-color-scheme: dark)");
  const handler = (event: MediaQueryListEvent) => callback(event.matches);
  mql.addEventListener("change", handler);
  return () => mql.removeEventListener("change", handler);
}

// ---------------------------------------------------------------------------
// DOM application
// ---------------------------------------------------------------------------

export interface ResolvedTheme {
  polarity: ThemePolarity;
  preset: ThemePreset;
  accent: ResolvedAccent | null;
  /** Revision counter bumped on every apply; used to re-run Shiki highlighting. */
  revision: number;
}

let lastResolved: ResolvedTheme | null = null;
let themeRevision = 0;
const themeChangeListeners = new Set<(revision: number) => void>();

/** Revision bumped every time a theme is applied to the document. */
export function getThemeRevision(): number {
  return themeRevision;
}

/** Subscribe to theme applications (e.g. to re-highlight code with Shiki). */
export function subscribeToThemeChanges(
  callback: (revision: number) => void,
): () => void {
  themeChangeListeners.add(callback);
  return () => themeChangeListeners.delete(callback);
}

/** Shiki theme of the most recently applied theme (default preset's theme). */
export function getActiveShikiTheme(): string {
  return lastResolved?.preset.shikiTheme ?? "github-dark-default";
}

/** Most recently applied theme (committed or live preview). */
export function getLastResolvedTheme(): ResolvedTheme | null {
  return lastResolved;
}

/**
 * Set or clear the resolved CSS `--bg-image-url` custom property on `<html>`.
 * Accepts a safe `blob:` or `data:image/` URL, or `null` to clear.
 */
export function setDocumentBackgroundImageUrl(url: string | null): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (
    url &&
    (url.startsWith("blob:") || url.startsWith("data:image/"))
  ) {
    const escaped = url.replace(/["\\]/g, "\\$&");
    root.style.setProperty("--bg-image-url", `url("${escaped}")`);
  } else {
    root.style.setProperty("--bg-image-url", "none");
  }
}

function setMetaThemeColor(hex: string): void {
  if (typeof document === "undefined") return;
  let meta = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]',
  );
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", hex);
}

function applyResolvedPresetToDom(
  preset: ThemePreset,
  polarity: ThemePolarity,
  appearance: AppearanceSettings,
  accent: ResolvedAccent | null,
): ResolvedTheme {
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.classList.toggle("dark", polarity === "dark");
    root.setAttribute("data-theme", preset.id);
    root.setAttribute("data-polarity", polarity);
    root.style.colorScheme = polarity;
    root.setAttribute("data-font-size", appearance.fontSize);
    root.style.setProperty(
      "--radius",
      CORNER_RADIUS_PRESETS[appearance.cornerRadius] ??
        CORNER_RADIUS_PRESETS.default,
    );
    for (const key of THEME_TOKEN_KEYS) {
      root.style.setProperty(`--${key}`, preset.tokens[key]);
    }
    if (accent) {
      root.style.setProperty("--primary", accent.primary);
      root.style.setProperty("--primary-foreground", accent.primaryForeground);
      root.style.setProperty("--ring", accent.primary);
    }
    const glass = sanitizeGlassSettings(preset.glass);
    if (glass?.enabled) {
      root.setAttribute("data-glass", "true");
      root.style.setProperty("--glass-surface-opacity", String(glass.surfaceOpacity));
      root.style.setProperty("--glass-popover-opacity", String(glass.popoverOpacity));
      root.style.setProperty("--glass-blur", `${glass.blurPx}px`);
      root.style.setProperty("--glass-border-opacity", String(glass.borderOpacity));
      root.style.setProperty("--glass-ambient-glow", String(glass.ambientGlow));
    } else {
      root.removeAttribute("data-glass");
      root.style.setProperty("--glass-surface-opacity", "1");
      root.style.setProperty("--glass-popover-opacity", "1");
      root.style.setProperty("--glass-blur", "0px");
      root.style.setProperty("--glass-border-opacity", "1");
      root.style.setProperty("--glass-ambient-glow", "0");
    }
    const bgImage = sanitizeBackgroundImage(preset.backgroundImage);
    if (bgImage?.enabled && bgImage.assetId) {
      root.setAttribute("data-bg-image", "true");
      root.style.setProperty("--bg-image-opacity", String(bgImage.opacity));
      root.style.setProperty("--bg-image-blur", `${bgImage.blurPx}px`);
      root.style.setProperty(
        "--bg-image-size",
        bgImage.fit === "fill" ? "100% 100%" : bgImage.fit,
      );
      root.style.setProperty("--bg-image-position", bgImage.position);
    } else {
      root.removeAttribute("data-bg-image");
      root.style.setProperty("--bg-image-url", "none");
      root.style.setProperty("--bg-image-opacity", "0");
      root.style.setProperty("--bg-image-blur", "0px");
      root.style.setProperty("--bg-image-size", "cover");
      root.style.setProperty("--bg-image-position", "center");
    }
    setMetaThemeColor(preset.metaThemeColor);
  }

  themeRevision += 1;
  lastResolved = { polarity, preset, accent, revision: themeRevision };
  for (const listener of themeChangeListeners) {
    listener(themeRevision);
  }
  return lastResolved;
}

/**
 * Apply appearance settings to the document: `.dark` class, `data-theme`,
 * `data-polarity`, `color-scheme`, `data-font-size`, `--radius`, all semantic
 * token custom properties (plus accent overrides), and `<meta
 * name="theme-color">`. Notifies theme-change subscribers.
 */
export function applyThemeToDocument(
  appearance: AppearanceSettings,
  options?: { prefersDark?: boolean; customThemes?: readonly CustomTheme[] },
): ResolvedTheme {
  const prefersDark = options?.prefersDark ?? systemPrefersDark();
  const polarity = resolvePolarity(appearance, prefersDark);
  const preset = resolveActivePreset(
    appearance,
    prefersDark,
    options?.customThemes,
  );
  const accent = resolveAccent(appearance, polarity);
  return applyResolvedPresetToDom(preset, polarity, appearance, accent);
}

/**
 * Apply a draft CustomTheme to the document for live preview without modifying
 * persisted appearance or custom theme storage. Uses `accent = null` so custom
 * `--primary`, `--primary-foreground`, and `--ring` edits are always visible.
 * Call `applyThemeToDocument` with the committed appearance to cleanly revert.
 */
export function previewCustomThemeOnDocument(
  draft: CustomTheme,
  appearance: AppearanceSettings,
): ResolvedTheme {
  const preset = resolveCustomThemeAsPreset(draft);
  return applyResolvedPresetToDom(preset, draft.polarity, appearance, null);
}