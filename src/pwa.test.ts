import { beforeEach, describe, expect, it, vi } from "vitest";
import * as backend from "./backend";
import { registerPwaServiceWorker } from "./pwa";

vi.mock("./backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./backend")>();
  return {
    ...actual,
    isTauriEnv: vi.fn(),
  };
});

describe("pwa", () => {
  const registerMock = vi.fn().mockResolvedValue({});

  beforeEach(() => {
    vi.clearAllMocks();
    delete window.HelixAndroid;
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { register: registerMock },
    });
  });

  it("registers /sw.js in web browser mode", () => {
    vi.mocked(backend.isTauriEnv).mockReturnValue(false);
    registerPwaServiceWorker();
    expect(registerMock).toHaveBeenCalledWith("/sw.js");
  });

  it("skips service worker registration inside Tauri desktop", () => {
    vi.mocked(backend.isTauriEnv).mockReturnValue(true);
    registerPwaServiceWorker();
    expect(registerMock).not.toHaveBeenCalled();
  });

  it("skips service worker registration inside the Android app", () => {
    vi.mocked(backend.isTauriEnv).mockReturnValue(false);
    window.HelixAndroid = {};
    try {
      registerPwaServiceWorker();
      expect(registerMock).not.toHaveBeenCalled();
    } finally {
      delete window.HelixAndroid;
    }
  });
});
