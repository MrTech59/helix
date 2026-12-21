import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriEnv } from "../backend";
import {
  getAndroidBridge,
  subscribeAndroidNotificationPermission,
  type AndroidNotificationPermission,
  type HelixAndroidBridge,
} from "../androidBridge";

declare global {
  interface Window {
    __helixAndroidNotificationClick?: (id: string) => void;
  }
}

export type DesktopNotificationPermission =
  | NotificationPermission
  | "unsupported";

export interface SessionNotificationHandle {
  close: () => void;
}

export interface ShowSessionNotificationOptions {
  title: string;
  body?: string;
  tag?: string;
  silent?: boolean;
  onClick?: () => void;
}

const ANDROID_PERMISSION_TIMEOUT_MS = 30_000;
const androidPendingNotifications = new Map<
  string,
  { onClick?: () => void }
>();
let androidNotificationSequence = 0;

function getAndroidNotificationBridge(): HelixAndroidBridge | null {
  const bridge = getAndroidBridge();
  if (
    !bridge ||
    typeof bridge.showNotification !== "function" ||
    typeof bridge.getNotificationPermission !== "function"
  ) {
    return null;
  }
  return bridge;
}

function getAndroidPermissionState(): AndroidNotificationPermission {
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.getNotificationPermission !== "function") {
    return "denied";
  }
  try {
    const permission = bridge.getNotificationPermission();
    if (
      permission === "granted" ||
      permission === "denied" ||
      permission === "default"
    ) {
      return permission;
    }
  } catch {
    // Fall through to denied.
  }
  return "denied";
}

function installAndroidNotificationClickListener(): void {
  if (typeof window === "undefined") return;
  window.__helixAndroidNotificationClick = (id: string) => {
    const pending = androidPendingNotifications.get(id);
    if (!pending) return;
    androidPendingNotifications.delete(id);
    void focusHelixWindow();
    pending.onClick?.();
  };
}

function getNotificationApi(): typeof Notification | null {
  if (typeof window === "undefined" || typeof window.Notification !== "function") {
    return null;
  }
  return window.Notification;
}

export function isDesktopNotificationSupported(): boolean {
  if (getAndroidNotificationBridge()) return true;
  return getNotificationApi() !== null;
}

export function getDesktopNotificationPermission(): DesktopNotificationPermission {
  if (getAndroidNotificationBridge()) {
    return getAndroidPermissionState();
  }
  const api = getNotificationApi();
  if (!api) return "unsupported";
  return api.permission;
}

export async function requestDesktopNotificationPermission(): Promise<DesktopNotificationPermission> {
  const android = getAndroidNotificationBridge();
  if (android) {
    const current = getAndroidPermissionState();
    if (current !== "default") {
      return current;
    }
    if (typeof android.requestNotificationPermission !== "function") {
      return current;
    }
    const requestNotificationPermission =
      android.requestNotificationPermission.bind(android);
    return new Promise<DesktopNotificationPermission>((resolve) => {
      let settled = false;
      let timer: number | undefined;
      let unsubscribe: () => void = () => {};
      const finish = (permission: AndroidNotificationPermission) => {
        if (settled) return;
        settled = true;
        unsubscribe();
        clearTimeout(timer);
        resolve(permission);
      };
      unsubscribe = subscribeAndroidNotificationPermission(finish);
      timer = setTimeout(
        () => finish(getAndroidPermissionState()),
        ANDROID_PERMISSION_TIMEOUT_MS,
      );
      try {
        requestNotificationPermission();
      } catch {
        finish(current);
      }
    });
  }

  const api = getNotificationApi();
  if (!api) return "unsupported";
  if (api.permission === "granted" || api.permission === "denied") {
    return api.permission;
  }
  if (typeof api.requestPermission !== "function") {
    return api.permission;
  }

  try {
    const result = await new Promise<NotificationPermission>((resolve, reject) => {
      try {
        const maybePromise = api.requestPermission((perm) => {
          resolve(perm);
        });
        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then(resolve, reject);
        }
      } catch (err) {
        reject(err);
      }
    });
    return result;
  } catch {
    return api.permission;
  }
}

export async function focusHelixWindow(): Promise<void> {
  if (isTauriEnv()) {
    try {
      const win = getCurrentWindow();
      if (typeof win.unminimize === "function") {
        await win.unminimize();
      }
      if (typeof win.setFocus === "function") {
        await win.setFocus();
      }
      return;
    } catch {
      // Fall back to standard browser window focus
    }
  }

  if (typeof window !== "undefined" && typeof window.focus === "function") {
    try {
      window.focus();
    } catch {
      // Ignore focus errors in restricted environments
    }
  }
}

/**
 * Displays a desktop/browser notification for a session event when permission
 * has already been granted. Clicking the notification restores and focuses the
 * Helix window and invokes `options.onClick` (e.g. to focus the session tab).
 */
export function showSessionNotification(
  options: ShowSessionNotificationOptions,
): SessionNotificationHandle | null {
  const android = getAndroidNotificationBridge();
  if (android) {
    if (getAndroidPermissionState() !== "granted") {
      return null;
    }
    if (
      typeof document !== "undefined" &&
      document.visibilityState === "hidden"
    ) {
      // The native background event service owns alerts while the app is
      // backgrounded, avoiding duplicate notifications.
      return null;
    }
    const id = `helix-android-${Date.now()}-${androidNotificationSequence++}`;
    installAndroidNotificationClickListener();
    androidPendingNotifications.set(id, { onClick: options.onClick });
    const handle: SessionNotificationHandle = {
      close: () => {
        androidPendingNotifications.delete(id);
        try {
          android.cancelNotification?.(id);
        } catch {
          // Ignore cancellation errors from the native bridge.
        }
      },
    };
    try {
      android.showNotification?.(
        id,
        options.title,
        options.body ?? "",
        options.tag ?? "",
        options.silent === true,
      );
    } catch {
      androidPendingNotifications.delete(id);
      return null;
    }
    return handle;
  }

  const api = getNotificationApi();
  if (!api || api.permission !== "granted") {
    return null;
  }

  try {
    const init: NotificationOptions = {};
    if (options.body !== undefined) init.body = options.body;
    if (options.tag !== undefined) init.tag = options.tag;
    if (options.silent !== undefined) init.silent = options.silent;

    const notification = new api(options.title, init);
    notification.onclick = () => {
      void focusHelixWindow();
      options.onClick?.();
      if (typeof notification.close === "function") {
        try {
          notification.close();
        } catch {
          // Ignore close errors
        }
      }
    };
    return notification;
  } catch {
    return null;
  }
}
