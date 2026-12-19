import type { ContextTransferDefault } from "./types";

export type { ContextTransferDefault };

const VALID_CONTEXT_TRANSFER_DEFAULTS: ReadonlySet<string> = new Set([
  "ask",
  "compacted",
  "recent",
  "full",
  "fresh",
]);

function parseContextTransferDefault(value: unknown): ContextTransferDefault {
  if (typeof value === "string" && VALID_CONTEXT_TRANSFER_DEFAULTS.has(value)) {
    return value as ContextTransferDefault;
  }
  return DEFAULT_SETTINGS.contextTransferDefault;
}

export interface AppSettings {
  showThinking: boolean;
  showToolCalls: boolean;
  showFileDiffs: boolean;
  expandFileDiffsByDefault: boolean;
  autoScrollChat: boolean;
  compactMessages: boolean;
  autoOpenBrowserPanel: boolean;
  rememberOpenSessions: boolean;
  contextTransferDefault: ContextTransferDefault;
}

export const SETTINGS_STORAGE_KEY = "helix_settings";

export const DEFAULT_SETTINGS: AppSettings = {
  showThinking: true,
  showToolCalls: true,
  showFileDiffs: true,
  expandFileDiffsByDefault: false,
  autoScrollChat: true,
  compactMessages: false,
  autoOpenBrowserPanel: true,
  rememberOpenSessions: true,
  contextTransferDefault: "ask",
};

export function loadSettings(): AppSettings {
  if (typeof window === "undefined") {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...DEFAULT_SETTINGS };
    }
    return {
      showThinking:
        typeof parsed.showThinking === "boolean"
          ? parsed.showThinking
          : DEFAULT_SETTINGS.showThinking,
      showToolCalls:
        typeof parsed.showToolCalls === "boolean"
          ? parsed.showToolCalls
          : DEFAULT_SETTINGS.showToolCalls,
      showFileDiffs:
        typeof parsed.showFileDiffs === "boolean"
          ? parsed.showFileDiffs
          : DEFAULT_SETTINGS.showFileDiffs,
      expandFileDiffsByDefault:
        typeof parsed.expandFileDiffsByDefault === "boolean"
          ? parsed.expandFileDiffsByDefault
          : DEFAULT_SETTINGS.expandFileDiffsByDefault,
      autoScrollChat:
        typeof parsed.autoScrollChat === "boolean"
          ? parsed.autoScrollChat
          : DEFAULT_SETTINGS.autoScrollChat,
      compactMessages:
        typeof parsed.compactMessages === "boolean"
          ? parsed.compactMessages
          : DEFAULT_SETTINGS.compactMessages,
      autoOpenBrowserPanel:
        typeof parsed.autoOpenBrowserPanel === "boolean"
          ? parsed.autoOpenBrowserPanel
          : DEFAULT_SETTINGS.autoOpenBrowserPanel,
      rememberOpenSessions:
        typeof parsed.rememberOpenSessions === "boolean"
          ? parsed.rememberOpenSessions
          : DEFAULT_SETTINGS.rememberOpenSessions,
      contextTransferDefault: parseContextTransferDefault(
        parsed.contextTransferDefault,
      ),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / privacy errors
  }
}

// Appearance/theme settings are persisted under their own versioned storage key
// ("helix_appearance") with legacy "helix_theme" migration; re-exported here so
// settings consumers have a single import surface.
export {
  APPEARANCE_STORAGE_KEY,
  LEGACY_THEME_STORAGE_KEY,
  CUSTOM_THEMES_STORAGE_KEY,
  MAX_CUSTOM_THEMES,
  MAX_CUSTOM_THEME_NAME_LEN,
  DEFAULT_APPEARANCE,
  DEFAULT_GLASS_SETTINGS,
  THEME_TOKEN_KEYS,
  loadAppearance,
  saveAppearance,
  resetAppearance,
  sanitizeAppearance,
  loadCustomThemes,
  saveCustomThemesToStorage,
  sanitizeCustomThemes,
  sanitizeCustomTheme,
  sanitizeCustomThemeName,
  sanitizeTokenOverrides,
  sanitizeGlassSettings,
  clonePresetToCustomTheme,
  duplicateCustomTheme,
  resolveCustomThemeAsPreset,
  isCustomThemeId,
  isValidPresetId,
  isValidHslTriplet,
  normalizeTokenColor,
  hslToHex,
  hexToHsl,
  contrastRatio,
  ensureReadableForeground,
  resolvePolarity,
  resolveActivePreset,
  applyThemeToDocument,
  previewCustomThemeOnDocument,
  subscribeToSystemTheme,
  getActiveShikiTheme,
  subscribeToThemeChanges,
  getThemeRevision,
  type AppearanceSettings,
  type ColorMode,
  type ThemePolarity,
  type ThemePreset,
  type ThemePresetId,
  type CustomThemeId,
  type ThemeSelectionId,
  type CustomTheme,
  type ThemeGlassSettings,
  type ThemeTokenKey,
  type ThemeTokens,
  type DarkThemePresetId,
  type LightThemePresetId,
  type AccentColorId,
  type FontSizeScale,
  type CornerRadiusPreset,
  DARK_THEME_PRESETS,
  LIGHT_THEME_PRESETS,
  ACCENT_COLOR_PRESETS,
  FONT_SIZE_SCALES,
  CORNER_RADIUS_PRESETS,
} from "./themes";

export interface PersistedWorkspaceState {
  openSessionIds: string[];
  focusedSessionId: string | null;
  layoutMode: "single" | "split" | "grid";
}

function workspaceStorageKey(backendId: string): string {
  return `helix_open_workspace_${backendId || "local"}`;
}

export function loadPersistedWorkspace(
  backendId: string,
): PersistedWorkspaceState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(workspaceStorageKey(backendId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const openSessionIds = Array.isArray(parsed.openSessionIds)
      ? parsed.openSessionIds.filter(
          (id): id is string => typeof id === "string" && id.length > 0,
        )
      : [];
    const focusedSessionId =
      typeof parsed.focusedSessionId === "string"
        ? parsed.focusedSessionId
        : null;
    const layoutMode =
      parsed.layoutMode === "split" || parsed.layoutMode === "grid"
        ? parsed.layoutMode
        : "single";
    return { openSessionIds, focusedSessionId, layoutMode };
  } catch {
    return null;
  }
}

export function savePersistedWorkspace(
  backendId: string,
  state: PersistedWorkspaceState,
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      workspaceStorageKey(backendId),
      JSON.stringify(state),
    );
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function clearPersistedWorkspace(backendId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(workspaceStorageKey(backendId));
  } catch {
    // Ignore storage errors
  }
}
