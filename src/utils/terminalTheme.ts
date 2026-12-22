import type { ITheme } from "@xterm/xterm";
import {
  DARK_THEME_PRESETS,
  LIGHT_THEME_PRESETS,
  getLastResolvedTheme,
  hslToHex,
  type ThemeTokens,
} from "../themes";

function tokenHex(
  tokens: ThemeTokens,
  key: keyof ThemeTokens,
  fallback: string,
): string {
  return hslToHex(tokens[key]) ?? fallback;
}

function hexWithAlpha(hex: string, alphaHex: string): string {
  const clean = hex.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) {
    return `${clean}${alphaHex}`;
  }
  return clean;
}

/**
 * Derive an xterm.js `ITheme` from Helix's active dark/light/custom theme
 * (including accent overrides) so terminal colors stay visually harmonious
 * and high-contrast across all presets.
 */
export function buildXtermTheme(): ITheme {
  const resolved = getLastResolvedTheme();
  const isDark = resolved
    ? resolved.polarity === "dark"
    : typeof document === "undefined" ||
      document.documentElement.classList.contains("dark");

  const preset =
    resolved?.preset ??
    (isDark
      ? DARK_THEME_PRESETS["tron-grid"]
      : LIGHT_THEME_PRESETS["helix-paper"]);
  const t = preset.tokens;

  const primaryHsl = resolved?.accent?.primary ?? t.primary;
  const primaryFgHsl =
    resolved?.accent?.primaryForeground ?? t["primary-foreground"];

  const background = tokenHex(
    t,
    "code-bg",
    tokenHex(t, "background", isDark ? "#0b1120" : "#f8fafc"),
  );
  const foreground = tokenHex(t, "foreground", isDark ? "#e2e8f0" : "#0f172a");
  const mutedFg = tokenHex(
    t,
    "muted-foreground",
    isDark ? "#94a3b8" : "#64748b",
  );
  const primary = hslToHex(primaryHsl) ?? (isDark ? "#38bdf8" : "#2563eb");
  const primaryFg = hslToHex(primaryFgHsl) ?? (isDark ? "#090d16" : "#ffffff");
  const selectionBackground = hexWithAlpha(primary, isDark ? "44" : "33");

  if (isDark) {
    return {
      background,
      foreground,
      cursor: primary,
      cursorAccent: primaryFg,
      selectionBackground,
      selectionInactiveBackground: hexWithAlpha(mutedFg, "33"),
      black: "#1e293b",
      red: "#f87171",
      green: "#4ade80",
      yellow: "#facc15",
      blue: "#60a5fa",
      magenta: "#c084fc",
      cyan: "#22d3ee",
      white: "#e2e8f0",
      brightBlack: mutedFg,
      brightRed: "#fca5a5",
      brightGreen: "#86efac",
      brightYellow: "#fde047",
      brightBlue: "#93c5fd",
      brightMagenta: "#d8b4fe",
      brightCyan: "#67e8f9",
      brightWhite: "#f8fafc",
    };
  }

  return {
    background,
    foreground,
    cursor: primary,
    cursorAccent: primaryFg,
    selectionBackground,
    selectionInactiveBackground: hexWithAlpha(mutedFg, "28"),
    black: "#0f172a",
    red: "#dc2626",
    green: "#16a34a",
    yellow: "#ca8a04",
    blue: "#2563eb",
    magenta: "#9333ea",
    cyan: "#0891b2",
    white: "#e2e8f0",
    brightBlack: mutedFg,
    brightRed: "#ef4444",
    brightGreen: "#22c55e",
    brightYellow: "#eab308",
    brightBlue: "#3b82f6",
    brightMagenta: "#a855f7",
    brightCyan: "#06b6d4",
    brightWhite: "#ffffff",
  };
}

/**
 * Convert a printable ASCII character to its Ctrl+key control sequence.
 * Returns null if the key has no standard ASCII control mapping.
 */
export function applyCtrlModifier(input: string): string | null {
  if (input.length !== 1) return null;
  const code = input.toUpperCase().charCodeAt(0);
  if (code >= 64 && code <= 95) {
    return String.fromCharCode(code - 64);
  }
  return null;
}
