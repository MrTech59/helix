import { describe, expect, it } from "vitest";
import {
  detectDesktopOs,
  formatShortcut,
  getAutostartLabel,
  isMacOs,
} from "./platform";

describe("platform utilities", () => {
  it("detects macOS from navigator.platform or userAgent", () => {
    expect(isMacOs({ platform: "MacIntel", userAgent: "" })).toBe(true);
    expect(isMacOs({ platform: "MacARM64", userAgent: "" })).toBe(true);
    expect(
      isMacOs({
        platform: "",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      }),
    ).toBe(true);
  });

  it("returns false for Windows and Linux navigators", () => {
    expect(isMacOs({ platform: "Win32", userAgent: "Windows NT 10.0" })).toBe(
      false,
    );
    expect(
      isMacOs({ platform: "Linux x86_64", userAgent: "X11; Linux x86_64" }),
    ).toBe(false);
    expect(isMacOs({ platform: "", userAgent: "" })).toBe(false);
  });

  it("formats keyboard shortcuts using Command on macOS and Ctrl elsewhere", () => {
    expect(formatShortcut("K", { platform: "MacIntel" })).toBe("⌘K");
    expect(formatShortcut("K", { platform: "Win32" })).toBe("Ctrl+K");
    expect(formatShortcut("K", { platform: "Linux x86_64" })).toBe("Ctrl+K");
  });

  it("returns platform-appropriate autostart labels", () => {
    expect(detectDesktopOs({ platform: "Win32" })).toBe("windows");
    expect(detectDesktopOs({ platform: "MacIntel" })).toBe("macos");
    expect(detectDesktopOs({ platform: "Linux x86_64" })).toBe("linux");
    expect(getAutostartLabel({ platform: "Win32" })).toBe("Start with Windows");
    expect(getAutostartLabel({ platform: "MacIntel" })).toBe("Start with macOS");
    expect(getAutostartLabel({ platform: "Linux x86_64" })).toBe("Start on login");
  });
});
