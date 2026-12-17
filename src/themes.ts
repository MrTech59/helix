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
  darkPreset: DarkThemePresetId;
  lightPreset: LightThemePresetId;
  accentColor: AccentColorId;
  customAccentHex: string;
  fontSize: FontSizeScale;
  cornerRadius: CornerRadiusPreset;
}

export const APPEARANCE_STORAGE_KEY = "helix_appearance";
export const LEGACY_THEME_STORAGE_KEY = "helix_theme";

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  colorMode: "dark",
  darkPreset: "nord",
  lightPreset: "helix-paper",
  accentColor: "amber",
  customAccentHex: "#3b82f6",
  fontSize: "default",
  cornerRadius: "default",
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
  id: ThemePresetId;
  polarity: ThemePolarity;
  label: string;
  description: string;
  metaThemeColor: string;
  shikiTheme: string;
  tokens: ThemeTokens;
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

function parseHslTriplet(hsl: string): [number, number, number] | null {
  const m = hsl.trim().match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/);
  if (!m) return null;
  return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])];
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
  return rgb.map((v) => Math.round((v + m) * 255)) as [number, number, number];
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

function sanitizeAppearance(raw: unknown): AppearanceSettings | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const hex = record.customAccentHex;
  return {
    colorMode: pickEnum(record.colorMode, COLOR_MODE_IDS, DEFAULT_APPEARANCE.colorMode),
    darkPreset: pickEnum(record.darkPreset, DARK_PRESET_IDS, DEFAULT_APPEARANCE.darkPreset),
    lightPreset: pickEnum(record.lightPreset, LIGHT_PRESET_IDS, DEFAULT_APPEARANCE.lightPreset),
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

/**
 * Load persisted appearance settings. Falls back to a legacy `helix_theme`
 * migration ("light" => colorMode "light") when `helix_appearance` is absent
 * or unparseable.
 */
export function loadAppearance(): AppearanceSettings {
  const storage = safeLocalStorage();
  if (storage) {
    const raw = storage.getItem(APPEARANCE_STORAGE_KEY);
    if (raw) {
      try {
        const parsed = sanitizeAppearance(JSON.parse(raw));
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
): ThemePreset {
  const polarity = resolvePolarity(appearance, prefersDark);
  if (polarity === "dark") {
    return (
      DARK_THEME_PRESETS[appearance.darkPreset] ??
      DARK_THEME_PRESETS[DEFAULT_APPEARANCE.darkPreset]
    );
  }
  return (
    LIGHT_THEME_PRESETS[appearance.lightPreset] ??
    LIGHT_THEME_PRESETS["helix-paper"]
  );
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

/**
 * Apply appearance settings to the document: `.dark` class, `data-theme`,
 * `data-polarity`, `color-scheme`, `data-font-size`, `--radius`, all semantic
 * token custom properties (plus accent overrides), and `<meta
 * name="theme-color">`. Notifies theme-change subscribers.
 */
export function applyThemeToDocument(
  appearance: AppearanceSettings,
  options?: { prefersDark?: boolean },
): ResolvedTheme {
  const prefersDark = options?.prefersDark ?? systemPrefersDark();
  const polarity = resolvePolarity(appearance, prefersDark);
  const preset = resolveActivePreset(appearance, prefersDark);
  const accent = resolveAccent(appearance, polarity);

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
    setMetaThemeColor(preset.metaThemeColor);
  }

  themeRevision += 1;
  lastResolved = { polarity, preset, accent, revision: themeRevision };
  for (const listener of themeChangeListeners) {
    listener(themeRevision);
  }
  return lastResolved;
}