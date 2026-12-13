import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkForAppUpdate,
  FALLBACK_APP_VERSION,
  getAppVersion,
} from "./updater";
import * as backend from "./backend";

const mockCheck = vi.fn();
const mockRelaunch = vi.fn();
const mockGetVersion = vi.fn();

vi.mock("./backend", () => ({
  isTauriEnv: vi.fn(),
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
  });

  it("returns null outside Tauri", async () => {
    vi.mocked(backend.isTauriEnv).mockReturnValue(false);
    expect(await checkForAppUpdate()).toBeNull();
    expect(mockCheck).not.toHaveBeenCalled();
  });

  it("returns null when no update is available", async () => {
    vi.mocked(backend.isTauriEnv).mockReturnValue(true);
    mockCheck.mockResolvedValue(null);
    expect(await checkForAppUpdate()).toBeNull();
    expect(mockCheck).toHaveBeenCalledTimes(1);
  });

  it("returns UpdateInfo and tracks download progress before relaunching", async () => {
    vi.mocked(backend.isTauriEnv).mockReturnValue(true);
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
    expect(info?.version).toBe("0.2.0");
    expect(info?.currentVersion).toBe("0.1.0");

    const percentages: Array<number | null> = [];
    await info!.install((p) => percentages.push(p));

    expect(downloadAndInstall).toHaveBeenCalledTimes(1);
    expect(percentages).toEqual([0, 50, 100, 100]);
    expect(mockRelaunch).toHaveBeenCalledTimes(1);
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
