import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import * as api from "./api";
import {
  ANDROID_NOTIFICATION_PERMISSION_EVENT,
  ANDROID_PAIRING_EVENT,
  getAndroidBridge,
  getAndroidDeviceName,
  getAndroidLastServerUrl,
  hasAndroidQrScanner,
  isAndroidApp,
  parseAndroidProbeResult,
  parseAndroidSaveResult,
  probeAndroidServer,
  rememberAndroidServerUrl,
  requestAndroidPairingScan,
  subscribeAndroidNotificationPermission,
  subscribeAndroidPairing,
} from "./androidBridge";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

describe("android bridge helpers", () => {
  beforeEach(() => {
    delete window.HelixAndroid;
    mockedInvoke.mockReset();
    mockedInvoke.mockResolvedValue(undefined);
  });

  it("reports no Android app when the native bridge is absent", () => {
    expect(getAndroidBridge()).toBeNull();
    expect(isAndroidApp()).toBe(false);
    expect(hasAndroidQrScanner()).toBe(false);
    expect(requestAndroidPairingScan()).toBe(false);
    expect(getAndroidDeviceName("Mobile / Web Browser")).toBe(
      "Mobile / Web Browser",
    );
    expect(getAndroidLastServerUrl()).toBe("");
  });

  it("reads device metadata and remembers server URLs through the bridge", () => {
    const rememberServerUrl = vi.fn();
    window.HelixAndroid = {
      getDeviceName: () => " Google Pixel 10 Pro XL ",
      getLastServerUrl: () => " http://192.168.1.50:7878 ",
      rememberServerUrl,
    };

    expect(isAndroidApp()).toBe(true);
    expect(getAndroidDeviceName("fallback")).toBe("Google Pixel 10 Pro XL");
    expect(getAndroidLastServerUrl()).toBe("http://192.168.1.50:7878");

    rememberAndroidServerUrl("http://192.168.1.50:7878");
    expect(rememberServerUrl).toHaveBeenCalledWith("http://192.168.1.50:7878");
  });

  it("triggers the native QR scanner and tolerates bridge failures", () => {
    const scanPairingQr = vi.fn();
    window.HelixAndroid = { scanPairingQr };
    expect(hasAndroidQrScanner()).toBe(true);
    expect(requestAndroidPairingScan()).toBe(true);
    expect(scanPairingQr).toHaveBeenCalledTimes(1);

    window.HelixAndroid = {
      scanPairingQr: () => {
        throw new Error("camera unavailable");
      },
      getDeviceName: () => {
        throw new Error("bridge error");
      },
      rememberServerUrl: () => {
        throw new Error("storage error");
      },
    };
    expect(requestAndroidPairingScan()).toBe(false);
    expect(getAndroidDeviceName("fallback")).toBe("fallback");
    expect(() => rememberAndroidServerUrl("http://host:7878")).not.toThrow();
  });

  it("subscribes to pairing results and ignores malformed events", () => {
    const received: Array<{ url: string; code: string }> = [];
    const unsubscribe = subscribeAndroidPairing((result) => received.push(result));

    window.dispatchEvent(
      new CustomEvent(ANDROID_PAIRING_EVENT, {
        detail: { url: " http://192.168.1.99:7878 ", code: " abcd-1234 " },
      }),
    );
    window.dispatchEvent(
      new CustomEvent(ANDROID_PAIRING_EVENT, { detail: { code: "" } }),
    );
    unsubscribe();
    window.dispatchEvent(
      new CustomEvent(ANDROID_PAIRING_EVENT, {
        detail: { url: "http://ignored:7878", code: "WXYZ-9999" },
      }),
    );

    expect(received).toEqual([
      { url: "http://192.168.1.99:7878", code: "abcd-1234" },
    ]);
  });

  it("subscribes to notification permission results", () => {
    const received: string[] = [];
    const unsubscribe = subscribeAndroidNotificationPermission((permission) =>
      received.push(permission),
    );

    window.dispatchEvent(
      new CustomEvent(ANDROID_NOTIFICATION_PERMISSION_EVENT, {
        detail: { permission: "granted" },
      }),
    );
    window.dispatchEvent(
      new CustomEvent(ANDROID_NOTIFICATION_PERMISSION_EVENT, {
        detail: { permission: "bogus" },
      }),
    );
    unsubscribe();
    window.dispatchEvent(
      new CustomEvent(ANDROID_NOTIFICATION_PERMISSION_EVENT, {
        detail: { permission: "denied" },
      }),
    );

    expect(received).toEqual(["granted"]);
  });

  it("parses native save results defensively", () => {
    expect(
      parseAndroidSaveResult(
        JSON.stringify({
          ok: true,
          uri: "content://media/external/downloads/7",
          name: "report.pdf",
          size: 1234,
        }),
      ),
    ).toEqual({
      ok: true,
      uri: "content://media/external/downloads/7",
      name: "report.pdf",
      size: 1234,
      error: undefined,
    });
    expect(parseAndroidSaveResult('{"ok":false,"error":"Disk full"}')).toEqual({
      ok: false,
      uri: undefined,
      name: undefined,
      size: undefined,
      error: "Disk full",
    });
    expect(parseAndroidSaveResult("not-json")).toEqual({
      ok: false,
      error: "Invalid native download response.",
    });
    expect(parseAndroidSaveResult('{"ok":"yes"}')).toEqual({
      ok: false,
      error: "Invalid native download response.",
    });
  });

  it("parses native server probe results defensively", () => {
    expect(parseAndroidProbeResult('{"ok":true,"status":200}')).toEqual({
      ok: true,
      status: 200,
      reason: undefined,
      message: undefined,
    });
    expect(
      parseAndroidProbeResult(
        '{"ok":false,"reason":"unknown_host","message":"Host not found"}',
      ),
    ).toEqual({
      ok: false,
      status: undefined,
      reason: "unknown_host",
      message: "Host not found",
    });
    expect(parseAndroidProbeResult("not-json")).toBeNull();
    expect(parseAndroidProbeResult('{"ok":"yes"}')).toBeNull();
    expect(parseAndroidProbeResult(null)).toBeNull();
  });

  it("routes server probes through the Android bridge", () => {
    expect(probeAndroidServer("http://100.64.0.10:7878")).toBeNull();

    const probeServer = vi.fn(() =>
      JSON.stringify({
        ok: false,
        reason: "connection_refused",
        message: "Connection refused",
      }),
    );
    window.HelixAndroid = { probeServer };

    expect(probeAndroidServer("http://100.64.0.10:7878")).toEqual({
      ok: false,
      status: undefined,
      reason: "connection_refused",
      message: "Connection refused",
    });
    expect(probeServer).toHaveBeenCalledWith("http://100.64.0.10:7878");

    window.HelixAndroid = {
      probeServer: () => {
        throw new Error("bridge unavailable");
      },
    };
    expect(probeAndroidServer("http://100.64.0.10:7878")).toBeNull();
  });

  it("routes file-open actions through the Android bridge instead of Tauri IPC", async () => {
    const openDownloadedFile = vi.fn();
    const openDownloads = vi.fn();
    window.HelixAndroid = { openDownloadedFile, openDownloads };

    await api.openFileInDefaultApp("content://media/external/downloads/7");
    await api.openFileLink("content://media/external/downloads/7");

    expect(openDownloadedFile).toHaveBeenCalledWith(
      "content://media/external/downloads/7",
    );
    expect(openDownloads).toHaveBeenCalledTimes(1);
    expect(mockedInvoke).not.toHaveBeenCalled();
  });
});
