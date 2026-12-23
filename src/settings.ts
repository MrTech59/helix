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

export type SoundAlertPreset = "soft-chime" | "crisp-ping" | "subtle-pop";

export const SOUND_ALERT_PRESETS: readonly SoundAlertPreset[] = [
  "soft-chime",
  "crisp-ping",
  "subtle-pop",
] as const;

const VALID_SOUND_ALERT_PRESETS: ReadonlySet<string> = new Set(
  SOUND_ALERT_PRESETS,
);

function parseSoundAlertPreset(value: unknown): SoundAlertPreset {
  if (typeof value === "string" && VALID_SOUND_ALERT_PRESETS.has(value)) {
    return value as SoundAlertPreset;
  }
  return DEFAULT_SETTINGS.soundAlertPreset;
}

function parseSoundAlertVolume(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.min(1, Math.max(0, value));
  }
  return DEFAULT_SETTINGS.soundAlertVolume;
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
  defaultUseWorktree: boolean;
  worktreeCheckpointsEnabled: boolean;
  contextTransferDefault: ContextTransferDefault;
  soundAlertsEnabled: boolean;
  soundAlertOnFinish: boolean;
  soundAlertOnError: boolean;
  soundAlertOnPermission: boolean;
  soundAlertOnlyWhenUnfocused: boolean;
  soundAlertPreset: SoundAlertPreset;
  soundAlertVolume: number;
  desktopNotificationsEnabled: boolean;
  experimentalProjectWorkerSync: boolean;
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
  defaultUseWorktree: false,
  worktreeCheckpointsEnabled: true,
  contextTransferDefault: "ask",
  soundAlertsEnabled: true,
  soundAlertOnFinish: true,
  soundAlertOnError: true,
  soundAlertOnPermission: true,
  soundAlertOnlyWhenUnfocused: true,
  soundAlertPreset: "crisp-ping",
  soundAlertVolume: 0.5,
  desktopNotificationsEnabled: false,
  experimentalProjectWorkerSync: false,
};

export function sanitizeSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_SETTINGS };
  }
  const parsed = raw as Record<string, unknown>;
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
    defaultUseWorktree:
      typeof parsed.defaultUseWorktree === "boolean"
        ? parsed.defaultUseWorktree
        : DEFAULT_SETTINGS.defaultUseWorktree,
    worktreeCheckpointsEnabled:
      typeof parsed.worktreeCheckpointsEnabled === "boolean"
        ? parsed.worktreeCheckpointsEnabled
        : DEFAULT_SETTINGS.worktreeCheckpointsEnabled,
    contextTransferDefault: parseContextTransferDefault(
      parsed.contextTransferDefault,
    ),
    soundAlertsEnabled:
      typeof parsed.soundAlertsEnabled === "boolean"
        ? parsed.soundAlertsEnabled
        : DEFAULT_SETTINGS.soundAlertsEnabled,
    soundAlertOnFinish:
      typeof parsed.soundAlertOnFinish === "boolean"
        ? parsed.soundAlertOnFinish
        : DEFAULT_SETTINGS.soundAlertOnFinish,
    soundAlertOnError:
      typeof parsed.soundAlertOnError === "boolean"
        ? parsed.soundAlertOnError
        : DEFAULT_SETTINGS.soundAlertOnError,
    soundAlertOnPermission:
      typeof parsed.soundAlertOnPermission === "boolean"
        ? parsed.soundAlertOnPermission
        : DEFAULT_SETTINGS.soundAlertOnPermission,
    soundAlertOnlyWhenUnfocused:
      typeof parsed.soundAlertOnlyWhenUnfocused === "boolean"
        ? parsed.soundAlertOnlyWhenUnfocused
        : DEFAULT_SETTINGS.soundAlertOnlyWhenUnfocused,
    soundAlertPreset: parseSoundAlertPreset(parsed.soundAlertPreset),
    soundAlertVolume: parseSoundAlertVolume(parsed.soundAlertVolume),
    desktopNotificationsEnabled:
      typeof parsed.desktopNotificationsEnabled === "boolean"
        ? parsed.desktopNotificationsEnabled
        : DEFAULT_SETTINGS.desktopNotificationsEnabled,
    experimentalProjectWorkerSync:
      typeof parsed.experimentalProjectWorkerSync === "boolean"
        ? parsed.experimentalProjectWorkerSync
        : DEFAULT_SETTINGS.experimentalProjectWorkerSync,
  };
}

export function hasStoredSettings(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SETTINGS_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export function loadSettings(): AppSettings {
  if (typeof window === "undefined") {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return sanitizeSettings(JSON.parse(raw));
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

export const PINNED_SESSIONS_STORAGE_KEY = "helix_pinned_sessions";
export const MAX_PINNED_SESSIONS = 500;

export function sanitizePinnedSessionIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= MAX_PINNED_SESSIONS) break;
  }
  return out;
}

export function hasStoredPinnedSessions(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(PINNED_SESSIONS_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export function loadPinnedSessions(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PINNED_SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    return sanitizePinnedSessionIds(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function savePinnedSessionsToStorage(ids: readonly string[]): string[] {
  const sanitized = sanitizePinnedSessionIds(ids);
  if (typeof window === "undefined") return sanitized;
  try {
    window.localStorage.setItem(
      PINNED_SESSIONS_STORAGE_KEY,
      JSON.stringify(sanitized),
    );
  } catch {
    // Ignore storage quota / privacy errors
  }
  return sanitized;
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
  hasStoredAppearance,
  loadCustomThemes,
  saveCustomThemesToStorage,
  hasStoredCustomThemes,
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
