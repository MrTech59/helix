export interface AppSettings {
  showThinking: boolean;
  showToolCalls: boolean;
  showFileDiffs: boolean;
  expandFileDiffsByDefault: boolean;
  autoScrollChat: boolean;
  compactMessages: boolean;
  autoOpenBrowserPanel: boolean;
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
