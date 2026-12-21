export type AndroidNotificationPermission = "granted" | "denied" | "default";

export interface AndroidPairingResult {
  url: string;
  code: string;
}

export interface HelixAndroidSaveFileResult {
  ok: boolean;
  uri?: string;
  name?: string;
  size?: number;
  error?: string;
}

export interface AndroidServerProbeResult {
  ok: boolean;
  status?: number;
  reason?: string;
  message?: string;
}

export interface AndroidBackgroundConfig {
  backendId: string;
  url: string;
  fallbackUrl?: string;
  token: string;
  deviceId: string;
  deviceName?: string;
}

export interface AndroidOpenSessionResult {
  sessionId: string;
  backendId: string;
}

export interface HelixAndroidBridge {
  getDeviceName?: () => string;
  getAppVersion?: () => string;
  getLastServerUrl?: () => string;
  rememberServerUrl?: (url: string) => void;
  scanPairingQr?: () => void;
  getNotificationPermission?: () => string;
  requestNotificationPermission?: () => void;
  showNotification?: (
    id: string,
    title: string,
    body: string,
    tag: string,
    silent: boolean,
  ) => void;
  cancelNotification?: (id: string) => void;
  saveBase64File?: (
    fileName: string,
    mimeType: string,
    base64Data: string,
  ) => string;
  saveDataUrlFile?: (fileName: string, dataUrl: string) => string;
  openDownloadedFile?: (uri: string) => void;
  openDownloads?: () => void;
  setTheme?: (dark: boolean, color: string) => void;
  probeServer?: (url: string) => string;
  configureBackgroundEvents?: (configJson: string) => void;
  consumeOpenSession?: () => string;
}

export const ANDROID_PAIRING_EVENT = "helix-android-pairing";
export const ANDROID_NOTIFICATION_PERMISSION_EVENT =
  "helix-android-notification-permission";
export const ANDROID_OPEN_SESSION_EVENT = "helix-android-open-session";

declare global {
  interface Window {
    HelixAndroid?: HelixAndroidBridge;
  }
}

export function getAndroidBridge(): HelixAndroidBridge | null {
  if (typeof window === "undefined") return null;
  const candidate: unknown = window.HelixAndroid;
  if (!candidate || typeof candidate !== "object") return null;
  // The native bridge exposes methods on window.HelixAndroid; callers feature-detect each method.
  const bridge = candidate as HelixAndroidBridge;
  return bridge;
}

export function isAndroidApp(): boolean {
  return getAndroidBridge() !== null;
}

export function hasAndroidQrScanner(): boolean {
  const bridge = getAndroidBridge();
  return !!bridge && typeof bridge.scanPairingQr === "function";
}

export function requestAndroidPairingScan(): boolean {
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.scanPairingQr !== "function") return false;
  try {
    bridge.scanPairingQr();
    return true;
  } catch {
    return false;
  }
}

export function getAndroidDeviceName(fallback: string): string {
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.getDeviceName !== "function") return fallback;
  try {
    const name = bridge.getDeviceName();
    return typeof name === "string" && name.trim() ? name.trim() : fallback;
  } catch {
    return fallback;
  }
}

export function getAndroidLastServerUrl(): string {
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.getLastServerUrl !== "function") return "";
  try {
    const url = bridge.getLastServerUrl();
    return typeof url === "string" ? url.trim() : "";
  } catch {
    return "";
  }
}

export function rememberAndroidServerUrl(url: string): void {
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.rememberServerUrl !== "function") return;
  try {
    bridge.rememberServerUrl(url);
  } catch {
    // Ignore failures; remembering the URL is a convenience only.
  }
}

export function parseAndroidProbeResult(
  raw: unknown,
): AndroidServerProbeResult | null {
  const text = typeof raw === "string" ? raw : "";
  try {
    const parsed: unknown = JSON.parse(text);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !("ok" in parsed) ||
      typeof parsed.ok !== "boolean"
    ) {
      return null;
    }
    return {
      ok: parsed.ok,
      status:
        "status" in parsed && typeof parsed.status === "number"
          ? parsed.status
          : undefined,
      reason:
        "reason" in parsed && typeof parsed.reason === "string"
          ? parsed.reason
          : undefined,
      message:
        "message" in parsed && typeof parsed.message === "string"
          ? parsed.message
          : undefined,
    };
  } catch {
    return null;
  }
}

export function probeAndroidServer(url: string): AndroidServerProbeResult | null {
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.probeServer !== "function") return null;
  try {
    return parseAndroidProbeResult(bridge.probeServer(url));
  } catch {
    return null;
  }
}

export function syncAndroidBackgroundConfig(
  config: AndroidBackgroundConfig | null,
): void {
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.configureBackgroundEvents !== "function") return;
  const payload = config
    ? { ...config, enabled: true }
    : {
        enabled: false,
        backendId: "",
        url: "",
        fallbackUrl: "",
        token: "",
        deviceId: "",
        deviceName: "",
      };
  try {
    bridge.configureBackgroundEvents(JSON.stringify(payload));
  } catch {
    // Background alerting is best-effort on older bridge builds.
  }
}

export function consumeAndroidOpenSession(): AndroidOpenSessionResult | null {
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.consumeOpenSession !== "function") return null;
  try {
    return parseAndroidOpenSessionRaw(bridge.consumeOpenSession());
  } catch {
    return null;
  }
}

export function parseAndroidOpenSessionRaw(
  raw: unknown,
): AndroidOpenSessionResult | null {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object") return null;
    const sessionId =
      "sessionId" in parsed && typeof parsed.sessionId === "string"
        ? parsed.sessionId.trim()
        : "";
    if (!sessionId) return null;
    const backendId =
      "backendId" in parsed && typeof parsed.backendId === "string"
        ? parsed.backendId.trim()
        : "";
    return { sessionId, backendId };
  } catch {
    return null;
  }
}

export function subscribeAndroidOpenSession(
  handler: (result: AndroidOpenSessionResult) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (event: Event) => {
    if (!(event instanceof CustomEvent)) return;
    const detail: unknown = event.detail;
    if (!detail || typeof detail !== "object") return;
    const sessionId =
      "sessionId" in detail && typeof detail.sessionId === "string"
        ? detail.sessionId.trim()
        : "";
    if (!sessionId) return;
    const backendId =
      "backendId" in detail && typeof detail.backendId === "string"
        ? detail.backendId.trim()
        : "";
    handler({ sessionId, backendId });
  };
  window.addEventListener(ANDROID_OPEN_SESSION_EVENT, listener);
  return () => window.removeEventListener(ANDROID_OPEN_SESSION_EVENT, listener);
}

export function subscribeAndroidPairing(
  handler: (result: AndroidPairingResult) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (event: Event) => {
    if (!(event instanceof CustomEvent)) return;
    const detail: unknown = event.detail;
    if (!detail || typeof detail !== "object") return;
    const code =
      "code" in detail && typeof detail.code === "string"
        ? detail.code.trim()
        : "";
    if (!code) return;
    const url =
      "url" in detail && typeof detail.url === "string"
        ? detail.url.trim()
        : "";
    handler({ url, code });
  };
  window.addEventListener(ANDROID_PAIRING_EVENT, listener);
  return () => window.removeEventListener(ANDROID_PAIRING_EVENT, listener);
}

export function subscribeAndroidNotificationPermission(
  handler: (permission: AndroidNotificationPermission) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (event: Event) => {
    if (!(event instanceof CustomEvent)) return;
    const detail: unknown = event.detail;
    if (!detail || typeof detail !== "object" || !("permission" in detail)) {
      return;
    }
    const permission = detail.permission;
    if (
      permission === "granted" ||
      permission === "denied" ||
      permission === "default"
    ) {
      handler(permission);
    }
  };
  window.addEventListener(ANDROID_NOTIFICATION_PERMISSION_EVENT, listener);
  return () =>
    window.removeEventListener(ANDROID_NOTIFICATION_PERMISSION_EVENT, listener);
}

export function parseAndroidSaveResult(
  raw: unknown,
): HelixAndroidSaveFileResult {
  const invalid: HelixAndroidSaveFileResult = {
    ok: false,
    error: "Invalid native download response.",
  };
  const text = typeof raw === "string" ? raw : "";
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || !("ok" in parsed)) {
      return invalid;
    }
    if (typeof parsed.ok !== "boolean") return invalid;
    return {
      ok: parsed.ok,
      uri:
        "uri" in parsed && typeof parsed.uri === "string"
          ? parsed.uri
          : undefined,
      name:
        "name" in parsed && typeof parsed.name === "string"
          ? parsed.name
          : undefined,
      size:
        "size" in parsed && typeof parsed.size === "number"
          ? parsed.size
          : undefined,
      error:
        "error" in parsed && typeof parsed.error === "string"
          ? parsed.error
          : undefined,
    };
  } catch {
    return invalid;
  }
}
