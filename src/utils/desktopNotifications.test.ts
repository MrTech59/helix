import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  focusHelixWindow,
  getDesktopNotificationPermission,
  isDesktopNotificationSupported,
  requestDesktopNotificationPermission,
  showSessionNotification,
} from "./desktopNotifications";
import { ANDROID_NOTIFICATION_PERMISSION_EVENT } from "../androidBridge";

const mockIsTauri = vi.hoisted(() => ({ value: false }));
const mockTauriWindow = vi.hoisted(() => ({
  unminimize: vi.fn(() => Promise.resolve()),
  setFocus: vi.fn(() => Promise.resolve()),
}));

vi.mock("../backend", () => ({
  isTauriEnv: () => mockIsTauri.value,
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => mockTauriWindow,
}));

interface MockNotificationInstance {
  title: string;
  options?: NotificationOptions;
  onclick: ((this: Notification, ev: Event) => unknown) | null;
  close: ReturnType<typeof vi.fn>;
}

function installMockNotification(
  permission: NotificationPermission = "granted",
  requestPermissionImpl?: () => Promise<NotificationPermission>,
) {
  const instances: MockNotificationInstance[] = [];
  const requestPermission = vi.fn(
    requestPermissionImpl ?? (() => Promise.resolve("granted" as NotificationPermission)),
  );

  class MockNotification {
    static permission: NotificationPermission = permission;
    static requestPermission = requestPermission;

    title: string;
    options?: NotificationOptions;
    onclick: ((this: Notification, ev: Event) => unknown) | null = null;
    close = vi.fn();

    constructor(title: string, options?: NotificationOptions) {
      this.title = title;
      this.options = options;
      instances.push(this);
    }
  }

  Object.defineProperty(window, "Notification", {
    configurable: true,
    writable: true,
    value: MockNotification,
  });

  return { MockNotification, instances, requestPermission };
}

describe("desktopNotifications", () => {
  const originalNotification = window.Notification;
  const originalWindowFocus = window.focus;

  beforeEach(() => {
    mockIsTauri.value = false;
    mockTauriWindow.unminimize.mockClear();
    mockTauriWindow.setFocus.mockClear();
    window.focus = vi.fn();
    delete window.HelixAndroid;
    delete window.__helixAndroidNotificationClick;
  });

  afterEach(() => {
    Object.defineProperty(window, "Notification", {
      configurable: true,
      writable: true,
      value: originalNotification,
    });
    window.focus = originalWindowFocus;
    delete window.HelixAndroid;
    delete window.__helixAndroidNotificationClick;
  });

  it("detects when Notification API is unavailable", async () => {
    Object.defineProperty(window, "Notification", {
      configurable: true,
      writable: true,
      value: undefined,
    });

    expect(isDesktopNotificationSupported()).toBe(false);
    expect(getDesktopNotificationPermission()).toBe("unsupported");
    expect(await requestDesktopNotificationPermission()).toBe("unsupported");
    expect(showSessionNotification({ title: "Done" })).toBeNull();
  });

  it("requests permission only when current permission is 'default'", async () => {
    const { MockNotification, requestPermission } =
      installMockNotification("default");

    expect(isDesktopNotificationSupported()).toBe(true);
    expect(getDesktopNotificationPermission()).toBe("default");
    expect(await requestDesktopNotificationPermission()).toBe("granted");
    expect(requestPermission).toHaveBeenCalledTimes(1);

    MockNotification.permission = "granted";
    requestPermission.mockClear();
    expect(await requestDesktopNotificationPermission()).toBe("granted");
    expect(requestPermission).not.toHaveBeenCalled();

    MockNotification.permission = "denied";
    expect(await requestDesktopNotificationPermission()).toBe("denied");
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it("does not display notifications when permission is not granted", () => {
    const { instances } = installMockNotification("default");
    expect(showSessionNotification({ title: "Session finished" })).toBeNull();
    expect(instances).toHaveLength(0);
  });

  it("shows a notification and focuses browser window on click in web mode", async () => {
    const { instances } = installMockNotification("granted");
    const onClick = vi.fn();

    const notif = showSessionNotification({
      title: "Agent finished",
      body: "Refactor completed",
      tag: "session-1",
      silent: true,
      onClick,
    });

    expect(notif).not.toBeNull();
    expect(instances).toHaveLength(1);
    expect(instances[0].title).toBe("Agent finished");
    expect(instances[0].options).toEqual({
      body: "Refactor completed",
      tag: "session-1",
      silent: true,
    });

    instances[0].onclick?.call(notif as Notification, new Event("click"));
    await Promise.resolve();

    expect(window.focus).toHaveBeenCalledTimes(1);
    expect(mockTauriWindow.unminimize).not.toHaveBeenCalled();
    expect(mockTauriWindow.setFocus).not.toHaveBeenCalled();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(instances[0].close).toHaveBeenCalledTimes(1);
  });

  it("unminimizes and focuses the Tauri window on click when running in Tauri", async () => {
    mockIsTauri.value = true;
    const { instances } = installMockNotification("granted");
    const onClick = vi.fn();

    const notif = showSessionNotification({
      title: "Approval needed",
      body: "Allow shell command?",
      onClick,
    });

    expect(notif).not.toBeNull();
    instances[0].onclick?.call(notif as Notification, new Event("click"));

    // Wait for async unminimize -> setFocus chain
    await vi.waitFor(() => {
      expect(mockTauriWindow.unminimize).toHaveBeenCalledTimes(1);
      expect(mockTauriWindow.setFocus).toHaveBeenCalledTimes(1);
    });
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(instances[0].close).toHaveBeenCalledTimes(1);
  });

  it("falls back to window.focus() if Tauri focus throws", async () => {
    mockIsTauri.value = true;
    mockTauriWindow.unminimize.mockRejectedValueOnce(new Error("tauri error"));

    await focusHelixWindow();

    expect(window.focus).toHaveBeenCalledTimes(1);
  });

  it("returns null safely if Notification constructor throws", () => {
    const ThrowingNotification = function () {
      throw new Error("blocked");
    } as unknown as typeof Notification;
    Object.defineProperty(ThrowingNotification, "permission", {
      value: "granted",
    });
    Object.defineProperty(window, "Notification", {
      configurable: true,
      writable: true,
      value: ThrowingNotification,
    });

    expect(showSessionNotification({ title: "Test" })).toBeNull();
  });

  it("reports support and permission from the Android bridge", () => {
    window.HelixAndroid = {
      getNotificationPermission: vi.fn(() => "default"),
      requestNotificationPermission: vi.fn(),
      showNotification: vi.fn(),
    };

    expect(isDesktopNotificationSupported()).toBe(true);
    expect(getDesktopNotificationPermission()).toBe("default");
  });

  it("requests Android notification permission and resolves on the native callback", async () => {
    const requestNotificationPermission = vi.fn(() => {
      window.dispatchEvent(
        new CustomEvent(ANDROID_NOTIFICATION_PERMISSION_EVENT, {
          detail: { permission: "granted" },
        }),
      );
    });
    window.HelixAndroid = {
      getNotificationPermission: vi.fn(() => "default"),
      requestNotificationPermission,
      showNotification: vi.fn(),
    };

    await expect(requestDesktopNotificationPermission()).resolves.toBe(
      "granted",
    );
    expect(requestNotificationPermission).toHaveBeenCalledTimes(1);
  });

  it("shows, routes clicks, and cancels notifications through the Android bridge", () => {
    const showNotification = vi.fn();
    const cancelNotification = vi.fn();
    const onClick = vi.fn();
    window.HelixAndroid = {
      getNotificationPermission: vi.fn(() => "granted"),
      requestNotificationPermission: vi.fn(),
      showNotification,
      cancelNotification,
    };

    const handle = showSessionNotification({
      title: "Agent finished",
      body: "Refactor completed",
      tag: "session-1",
      silent: true,
      onClick,
    });

    expect(handle).not.toBeNull();
    expect(showNotification).toHaveBeenCalledWith(
      expect.any(String),
      "Agent finished",
      "Refactor completed",
      "session-1",
      true,
    );
    const notificationId = String(showNotification.mock.calls[0][0]);
    window.__helixAndroidNotificationClick?.(notificationId);
    expect(onClick).toHaveBeenCalledTimes(1);

    handle?.close();
    expect(cancelNotification).toHaveBeenCalledWith(notificationId);
  });

  it("skips web-view notifications while Android is backgrounded", () => {
    const showNotification = vi.fn();
    window.HelixAndroid = {
      getNotificationPermission: vi.fn(() => "granted"),
      requestNotificationPermission: vi.fn(),
      showNotification,
    };
    const originalState = Object.getOwnPropertyDescriptor(
      document,
      "visibilityState",
    );
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    try {
      expect(showSessionNotification({ title: "Done" })).toBeNull();
      expect(showNotification).not.toHaveBeenCalled();
    } finally {
      if (originalState) {
        Object.defineProperty(document, "visibilityState", originalState);
      } else {
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          value: "visible",
        });
      }
    }
  });

  it("does not post Android notifications when permission is denied", () => {
    const showNotification = vi.fn();
    window.HelixAndroid = {
      getNotificationPermission: vi.fn(() => "denied"),
      requestNotificationPermission: vi.fn(),
      showNotification,
    };

    expect(showSessionNotification({ title: "Done" })).toBeNull();
    expect(showNotification).not.toHaveBeenCalled();
  });
});
