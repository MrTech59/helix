import { describe, expect, it } from "vitest";
import { applyThemeToDocument, DEFAULT_APPEARANCE } from "../themes";
import { applyCtrlModifier, buildXtermTheme } from "./terminalTheme";

describe("terminalTheme", () => {
  it("derives dark and light xterm themes from Helix appearance presets", () => {
    applyThemeToDocument({
      ...DEFAULT_APPEARANCE,
      colorMode: "dark",
      darkPreset: "tron-grid",
    });
    const darkTheme = buildXtermTheme();
    expect(darkTheme.background).toMatch(/^#[0-9a-f]{6}$/i);
    expect(darkTheme.foreground).toMatch(/^#[0-9a-f]{6}$/i);
    expect(darkTheme.cursor).toMatch(/^#[0-9a-f]{6}$/i);

    applyThemeToDocument({
      ...DEFAULT_APPEARANCE,
      colorMode: "light",
      lightPreset: "helix-paper",
    });
    const lightTheme = buildXtermTheme();
    expect(lightTheme.background).toMatch(/^#[0-9a-f]{6}$/i);
    expect(lightTheme.background).not.toBe(darkTheme.background);
    expect(lightTheme.foreground).not.toBe(darkTheme.foreground);
  });

  it("maps printable ASCII keys to Ctrl control sequences", () => {
    expect(applyCtrlModifier("c")).toBe("\x03");
    expect(applyCtrlModifier("C")).toBe("\x03");
    expect(applyCtrlModifier("d")).toBe("\x04");
    expect(applyCtrlModifier("l")).toBe("\x0c");
    expect(applyCtrlModifier("z")).toBe("\x1a");
    expect(applyCtrlModifier("ab")).toBeNull();
    expect(applyCtrlModifier("")).toBeNull();
  });
});
