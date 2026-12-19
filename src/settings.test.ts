import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  loadSettings,
  saveSettings,
} from "./settings";

describe("settings persistence", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("defaults contextTransferDefault to 'ask'", () => {
    expect(DEFAULT_SETTINGS.contextTransferDefault).toBe("ask");
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it("persists and restores valid contextTransferDefault values", () => {
    for (const mode of ["ask", "compacted", "recent", "full", "fresh"] as const) {
      saveSettings({ ...DEFAULT_SETTINGS, contextTransferDefault: mode });
      expect(loadSettings().contextTransferDefault).toBe(mode);
    }
  });

  it("falls back to 'ask' when stored contextTransferDefault is invalid", () => {
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ contextTransferDefault: "bogus_mode" }),
    );
    expect(loadSettings().contextTransferDefault).toBe("ask");
  });
});
