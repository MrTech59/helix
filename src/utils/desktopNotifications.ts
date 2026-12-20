import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriEnv } from "../backend";

export type DesktopNotificationPermission =
  | NotificationPermission
  | "unsupported";

export interface ShowSessionNotificationOptions {
  title: string;
  body?: string;
  tag?: string;
  silent?: boolean;
  onClick?: () => void;
}

function getNotificationApi(): typeof Notification | null {
  if (typeof window === "undefined" || typeof window.Notification !== "function") {
    return null;
  }
  return window.Notification;
}

export function isDesktopNotificationSupported(): boolean {
  return getNotificationApi() !== null;
}

export function getDesktopNotificationPermission(): DesktopNotificationPermission {
  const api = getNotificationApi();
  if (!api) return "unsupported";
  return api.permission;
}

export async function requestDesktopNotificationPermission(): Promise<DesktopNotificationPermission> {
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
): Notification | null {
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
