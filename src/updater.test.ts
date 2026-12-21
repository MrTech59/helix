import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  canCheckForUpdates,
  checkForAppUpdate,
  FALLBACK_APP_VERSION,
  getAppVersion,
} from "./updater";
import * as backend from "./backend";
import * as api from "./api";

const mockCheck = vi.fn();
const mockRelaunch = vi.fn();
const mockGetVersion = vi.fn();

vi.mock("./backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./backend")>();
  return {
    ...actual,
    isTauriEnv: vi.fn(),
    isLocalBackend: vi.fn(),
    getActiveRemoteBackend: vi.fn(),
    backendListen: vi.fn(),
  };
});

vi.mock("./api", () => ({
  checkServerUpdate: vi.fn(),
  applyServerUpdate: vi.fn(),
}));

vi.mock("@tauri-apps/api/app", () => ({
  getVersion: (...args: unknown[]) => mockGetVersion(...args),
}));

vi.mock("@tauri-apps/plugin-updater", () => ({
  check: (...args: unknown[]) => mockCheck(...args),
}));

vi.mock("@tauri-apps/plugin-process", () => ({
  relaunch: (...args: unknown[]) => mockRelaunch(...args),
}));

describe("updater", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(backend.isLocalBackend).mockReturnValue(false);
    vi.mocked(backend.getActiveRemoteBackend).mockReturnValue(null);
    vi.mocked(backend.backendListen).mockResolvedValue(() => {});
  });

  it("returns null outside Tauri when no remote backend is connected", async () => {
    vi.mocked(backend.isTauriEnv).mockReturnValue(false);
    expect(canCheckForUpdates()).toBe(false);
    expect(await checkForAppUpdate()).toBeNull();
    expect(mockCheck).not.toHaveBeenCalled();
  });

  it("returns null when no desktop update is available", async () => {
    vi.mocked(backend.isTauriEnv).mockReturnValue(true);
    vi.mocked(backend.isLocalBackend).mockReturnValue(true);
    mockCheck.mockResolvedValue(null);
    expect(await checkForAppUpdate()).toBeNull();
    expect(mockCheck).toHaveBeenCalledTimes(1);
  });

  it("returns UpdateInfo and tracks download progress before relaunching", async () => {
    vi.mocked(backend.isTauriEnv).mockReturnValue(true);
    vi.mocked(backend.isLocalBackend).mockReturnValue(true);
    const downloadAndInstall = vi.fn(
      async (cb: (ev: { event: string; data?: Record<string, number> }) => void) => {
        cb({ event: "Started", data: { contentLength: 200 } });
        cb({ event: "Progress", data: { chunkLength: 100 } });
        cb({ event: "Progress", data: { chunkLength: 100 } });
        cb({ event: "Finished" });
      },
    );
    mockCheck.mockResolvedValue({
      version: "0.2.0",
      currentVersion: "0.1.0",
      body: "Bug fixes",
      date: "2026-12-13",
      downloadAndInstall,
    });
    mockRelaunch.mockResolvedValue(undefined);

    const info = await checkForAppUpdate();
    expect(info).not.toBeNull();
    expect(info?.target).toBe("desktop");
    expect(info?.version).toBe("0.2.0");
    expect(info?.currentVersion).toBe("0.1.0");

    const percentages: Array<number | null> = [];
    await info!.install((p) => percentages.push(p));

    expect(downloadAndInstall).toHaveBeenCalledTimes(1);
    expect(percentages).toEqual([0, 50, 100, 100]);
    expect(mockRelaunch).toHaveBeenCalledTimes(1);
  });

  it("checks headless helix-server updates when connected to a remote backend", async () => {
    vi.mocked(backend.isTauriEnv).mockReturnValue(false);
    vi.mocked(backend.isLocalBackend).mockReturnValue(false);
    vi.mocked(backend.getActiveRemoteBackend).mockReturnValue({
      id: "remote-1",
      name: "Home Server",
      url: "http://192.168.1.10:7878",
      token: "tok",
    });
    vi.mocked(api.checkServerUpdate).mockResolvedValue({
      currentVersion: "0.1.71",
      latestVersion: "0.1.72",
      updateAvailable: true,
      platform: "linux-x64",
      downloadUrl: "https://example.invalid/helix-server-linux-x64.tar.gz",
      notes: "Server improvements",
      pubDate: "2026-12-20T00:00:00Z",
      selfUpdateSupported: true,
    });

    expect(canCheckForUpdates()).toBe(true);
    const info = await checkForAppUpdate();
    expect(info).not.toBeNull();
    expect(info?.target).toBe("server");
    expect(info?.version).toBe("0.1.72");
    expect(info?.currentVersion).toBe("0.1.71");
    expect(info?.notes).toBe("Server improvements");
  });

  it("reads app version from Tauri and falls back outside Tauri or on error", async () => {
    vi.mocked(backend.isTauriEnv).mockReturnValue(false);
    expect(await getAppVersion()).toBe(FALLBACK_APP_VERSION);
    expect(mockGetVersion).not.toHaveBeenCalled();

    vi.mocked(backend.isTauriEnv).mockReturnValue(true);
    mockGetVersion.mockResolvedValue("0.1.5");
    expect(await getAppVersion()).toBe("0.1.5");

    mockGetVersion.mockRejectedValue(new Error("unavailable"));
    expect(await getAppVersion()).toBe(FALLBACK_APP_VERSION);
  });
});
