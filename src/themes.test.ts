import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACCENT_COLOR_IDS,
  ACCENT_COLOR_PRESETS,
  ALL_PRESET_IDS,
  APPEARANCE_STORAGE_KEY,
  CORNER_RADIUS_IDS,
  CORNER_RADIUS_PRESETS,
  DARK_PRESET_IDS,
  DARK_THEME_PRESETS,
  DEFAULT_APPEARANCE,
  FONT_SIZE_SCALES,
  FONT_SIZE_SCALE_IDS,
  LEGACY_THEME_STORAGE_KEY,
  LIGHT_PRESET_IDS,
  LIGHT_THEME_PRESETS,
  THEME_TOKEN_KEYS,
  applyThemeToDocument,
  getActiveShikiTheme,
  getThemeRevision,
  hexToHsl,
  isDarkPresetId,
  isLightPresetId,
  isValidHexColor,
  loadAppearance,
  preferredPrimaryForeground,
  relativeLuminance,
  resetAppearance,
  resolveAccent,
  resolveActivePreset,
  resolvePolarity,
  saveAppearance,
  subscribeToSystemTheme,
  subscribeToThemeChanges,
  systemPrefersDark,
  type AppearanceSettings,
  type ThemePreset,
} from "./themes";

const HSL_TRIPLET = /^[\d.]+ [\d.]+% [\d.]+%$/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const ALL_PRESETS: ThemePreset[] = [
  ...Object.values(DARK_THEME_PRESETS),
  ...Object.values(LIGHT_THEME_PRESETS),
];

function rootStyleProperty(name: string): string | null {
  return document.documentElement.style.getPropertyValue(name);
}

function resetDocumentState(): void {
  const root = document.documentElement;
  root.className = "";
  root.removeAttribute("data-theme");
  root.removeAttribute("data-polarity");
  root.removeAttribute("data-font-size");
  root.removeAttribute("style");
  document.querySelector('meta[name="theme-color"]')?.remove();
}

beforeEach(() => {
  localStorage.clear();
  resetDocumentState();
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetDocumentState();
});

describe("preset registry", () => {
  it("defines exactly the 6 curated dark and 5 curated light presets", () => {
    expect(DARK_PRESET_IDS).toEqual([
      "helix-oled",
      "midnight-slate",
      "tokyo-night",
      "catppuccin-mocha",
      "nord",
      "high-contrast-dark",
    ]);
    expect(LIGHT_PRESET_IDS).toEqual([
      "helix-paper",
      "warm-alabaster",
      "catppuccin-latte",
      "rose-pine-dawn",
      "high-contrast-light",
    ]);
    expect(ALL_PRESET_IDS).toHaveLength(11);
    expect(new Set(ALL_PRESET_IDS).size).toBe(11);
  });

  it("every preset declares polarity, meta color, shiki theme and full token set", () => {
    for (const preset of ALL_PRESETS) {
      expect(preset.label).toBeTruthy();
      expect(preset.description).toBeTruthy();
      expect(preset.metaThemeColor).toMatch(HEX_COLOR);
      expect(preset.shikiTheme).toBeTruthy();
      expect(preset.polarity).toBe(
        preset.id in DARK_THEME_PRESETS ? "dark" : "light",
      );
      for (const key of THEME_TOKEN_KEYS) {
        expect(preset.tokens[key], `${preset.id}.${key}`).toMatch(HSL_TRIPLET);
      }
    }
  });

  it("keeps Nord + Amber as the default dark appearance and preserves Helix OLED tokens", () => {
    const oled = DARK_THEME_PRESETS["helix-oled"];
    expect(oled.polarity).toBe("dark");
    expect(oled.tokens.background).toBe("225 18% 4.3%");
    expect(oled.metaThemeColor).toBe("#090a0d");
    expect(oled.shikiTheme).toBe("github-dark-default");
    expect(DEFAULT_APPEARANCE.darkPreset).toBe("nord");
    expect(DEFAULT_APPEARANCE.accentColor).toBe("amber");
  });

  it("keeps Helix Paper as the default light preset with light Shiki parity", () => {
    const paper = LIGHT_THEME_PRESETS["helix-paper"];
    expect(paper.polarity).toBe("light");
    expect(paper.tokens.background).toBe("0 0% 100%");
    expect(paper.metaThemeColor).toBe("#ffffff");
    expect(paper.shikiTheme).toBe("github-light-default");
    expect(DEFAULT_APPEARANCE.lightPreset).toBe("helix-paper");
  });

  it("gives every preset a distinct Shiki theme per polarity family", () => {
    expect(new Set(ALL_PRESETS.map((p) => p.shikiTheme)).size).toBe(10);
    expect(DARK_THEME_PRESETS["high-contrast-dark"].shikiTheme).toBe(
      "github-dark-high-contrast",
    );
    expect(LIGHT_THEME_PRESETS["high-contrast-light"].shikiTheme).toBe(
      "github-light-high-contrast",
    );
    expect(DARK_THEME_PRESETS["tokyo-night"].shikiTheme).toBe("tokyo-night");
    expect(DARK_THEME_PRESETS["catppuccin-mocha"].shikiTheme).toBe(
      "catppuccin-mocha",
    );
    expect(DARK_THEME_PRESETS.nord.shikiTheme).toBe("nord");
    expect(LIGHT_THEME_PRESETS["warm-alabaster"].shikiTheme).toBe(
      "vitesse-light",
    );
    expect(LIGHT_THEME_PRESETS["catppuccin-latte"].shikiTheme).toBe(
      "catppuccin-latte",
    );
    expect(LIGHT_THEME_PRESETS["rose-pine-dawn"].shikiTheme).toBe(
      "rose-pine-dawn",
    );
  });

  it("exposes id guards and lookup", () => {
    expect(isDarkPresetId("nord")).toBe(true);
    expect(isDarkPresetId("helix-paper")).toBe(false);
    expect(isLightPresetId("helix-paper")).toBe(true);
    expect(isLightPresetId("nord")).toBe(false);
    expect(isDarkPresetId("nope")).toBe(false);
    expect(isLightPresetId("nope")).toBe(false);
  });
});

describe("accent swatches", () => {
  it("covers preset + 7 curated swatches + custom in order", () => {
    expect(ACCENT_COLOR_IDS).toEqual([
      "preset",
      "blue",
      "violet",
      "emerald",
      "amber",
      "rose",
      "cyan",
      "orange",
      "custom",
    ]);
    expect(ACCENT_COLOR_PRESETS).toHaveLength(9);
  });

  it("every curated swatch has a valid preview hex and dark/light HSL pair", () => {
    for (const accent of ACCENT_COLOR_PRESETS) {
      if (accent.id === "preset" || accent.id === "custom") {
        expect(accent.swatch).toBe("");
        continue;
      }
      expect(accent.swatch).toMatch(HEX_COLOR);
      expect(accent.dark).toMatch(HSL_TRIPLET);
      expect(accent.light).toMatch(HSL_TRIPLET);
    }
  });

  it("defines the 4-step font scale and 3-step radius scale", () => {
    expect(FONT_SIZE_SCALE_IDS).toEqual([
      "compact",
      "default",
      "comfortable",
      "large",
    ]);
    expect(FONT_SIZE_SCALES).toEqual({
      compact: "14.5px",
      default: "16px",
      comfortable: "17px",
      large: "18px",
    });
    expect(CORNER_RADIUS_IDS).toEqual(["sharp", "default", "rounded"]);
    expect(CORNER_RADIUS_PRESETS).toEqual({
      sharp: "0.25rem",
      default: "0.5rem",
      rounded: "0.75rem",
    });
  });
});

describe("color math", () => {
  it("validates 6-digit hex colors only", () => {
    expect(isValidHexColor("#3b82f6")).toBe(true);
    expect(isValidHexColor("#ABCDEF")).toBe(true);
    expect(isValidHexColor("#000000")).toBe(true);
    expect(isValidHexColor("#12")).toBe(false);
    expect(isValidHexColor("xyz")).toBe(false);
    expect(isValidHexColor("3b82f6")).toBe(false);
    expect(isValidHexColor("#1234567")).toBe(false);
    expect(isValidHexColor("#GGGGGG")).toBe(false);
    expect(isValidHexColor("")).toBe(false);
  });

  it("converts hex to HSL triplets", () => {
    expect(hexToHsl("#ffffff")).toBe("0 0% 100%");
    expect(hexToHsl("#000000")).toBe("0 0% 0%");
    expect(hexToHsl("#3b82f6")).toBe("217.2 91.2% 59.8%");
    expect(hexToHsl("#facc15")).toMatch(HSL_TRIPLET);
    expect(hexToHsl("#12")).toBeNull();
  });

  it("computes WCAG relative luminance", () => {
    expect(relativeLuminance("0 0% 0%")).toBeCloseTo(0, 5);
    expect(relativeLuminance("0 0% 100%")).toBeCloseTo(1, 5);
    expect(relativeLuminance("not a color")).toBeNull();
  });

  it("picks readable accent foregrounds by luminance threshold", () => {
    // Bright accents (yellow, lime, cyan) get near-black text.
    expect(preferredPrimaryForeground("48 96% 53%")).toBe("240 10% 6%");
    expect(preferredPrimaryForeground("84 81% 55%")).toBe("240 10% 6%");
    expect(preferredPrimaryForeground("190 90% 52%")).toBe("240 10% 6%");
    // Dark/mid accents get near-white text.
    expect(preferredPrimaryForeground("221.2 83.2% 53.3%")).toBe("0 0% 98%");
    expect(preferredPrimaryForeground("262 80% 52%")).toBe("0 0% 98%");
    expect(preferredPrimaryForeground("160 84% 34%")).toBe("0 0% 98%");
  });

  it("resolves accents per polarity and rejects invalid custom hex", () => {
    const dark = { ...DEFAULT_APPEARANCE, accentColor: "emerald" as const };
    expect(resolveAccent(dark, "dark")).toEqual({
      primary: "160 84% 45%",
      primaryForeground: "240 10% 6%",
    });
    expect(resolveAccent(dark, "light")).toEqual({
      primary: "160 84% 34%",
      primaryForeground: "0 0% 98%",
    });
    expect(
      resolveAccent({ ...DEFAULT_APPEARANCE, accentColor: "preset" }, "dark"),
    ).toBeNull();
    expect(resolveAccent(DEFAULT_APPEARANCE, "dark")).toEqual({
      primary: "38 92% 55%",
      primaryForeground: "240 10% 6%",
    });

    const customValid = {
      ...DEFAULT_APPEARANCE,
      accentColor: "custom" as const,
      customAccentHex: "#facc15",
    };
    expect(resolveAccent(customValid, "dark")?.primary).toBe(
      hexToHsl("#facc15"),
    );
    expect(resolveAccent(customValid, "dark")?.primaryForeground).toBe(
      "240 10% 6%",
    );

    const customInvalid = {
      ...DEFAULT_APPEARANCE,
      accentColor: "custom" as const,
      customAccentHex: "#12",
    };
    expect(resolveAccent(customInvalid, "dark")).toBeNull();
  });
});

describe("persistence & legacy migration", () => {
  it("returns defaults when storage is empty", () => {
    expect(loadAppearance()).toEqual(DEFAULT_APPEARANCE);
  });

  it("migrates legacy helix_theme=light to colorMode light", () => {
    localStorage.setItem(LEGACY_THEME_STORAGE_KEY, "light");
    expect(loadAppearance()).toEqual({
      ...DEFAULT_APPEARANCE,
      colorMode: "light",
    });
  });

  it("migrates legacy helix_theme=dark to default dark appearance", () => {
    localStorage.setItem(LEGACY_THEME_STORAGE_KEY, "dark");
    expect(loadAppearance()).toEqual(DEFAULT_APPEARANCE);
  });

  it("falls back to legacy migration when helix_appearance is corrupt", () => {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, "{not json");
    localStorage.setItem(LEGACY_THEME_STORAGE_KEY, "light");
    expect(loadAppearance()).toEqual({
      ...DEFAULT_APPEARANCE,
      colorMode: "light",
    });
  });

  it("sanitizes partial and invalid persisted values field by field", () => {
    localStorage.setItem(
      APPEARANCE_STORAGE_KEY,
      JSON.stringify({
        colorMode: "sepia",
        darkPreset: "does-not-exist",
        accentColor: "chartreuse",
        customAccentHex: "#ZZZ",
        fontSize: "gigantic",
        cornerRadius: "pill",
      }),
    );
    expect(loadAppearance()).toEqual(DEFAULT_APPEARANCE);

    localStorage.setItem(
      APPEARANCE_STORAGE_KEY,
      JSON.stringify({ colorMode: "light", fontSize: "large" }),
    );
    expect(loadAppearance()).toEqual({
      ...DEFAULT_APPEARANCE,
      colorMode: "light",
      fontSize: "large",
    });
  });

  it("normalizes custom accent hex to lowercase", () => {
    localStorage.setItem(
      APPEARANCE_STORAGE_KEY,
      JSON.stringify({ customAccentHex: "#3B82F6" }),
    );
    expect(loadAppearance().customAccentHex).toBe("#3b82f6");
  });

  it("saves appearance and mirrors resolved polarity to the legacy key", () => {
    saveAppearance({ ...DEFAULT_APPEARANCE, colorMode: "light" });
    expect(
      JSON.parse(localStorage.getItem(APPEARANCE_STORAGE_KEY) as string),
    ).toMatchObject({ colorMode: "light" });
    expect(localStorage.getItem(LEGACY_THEME_STORAGE_KEY)).toBe("light");

    saveAppearance(DEFAULT_APPEARANCE);
    expect(localStorage.getItem(LEGACY_THEME_STORAGE_KEY)).toBe("dark");

    // System mode mirrors the current OS polarity (defaults to dark here).
    saveAppearance({ ...DEFAULT_APPEARANCE, colorMode: "system" });
    expect(localStorage.getItem(LEGACY_THEME_STORAGE_KEY)).toBe("dark");
  });

  it("round-trips through loadAppearance", () => {
    const custom: AppearanceSettings = {
      colorMode: "system",
      darkPreset: "tokyo-night",
      lightPreset: "rose-pine-dawn",
      accentColor: "custom",
      customAccentHex: "#8b5cf6",
      fontSize: "comfortable",
      cornerRadius: "rounded",
    };
    saveAppearance(custom);
    expect(loadAppearance()).toEqual(custom);
  });

  it("resetAppearance restores defaults and persists them", () => {
    saveAppearance({
      ...DEFAULT_APPEARANCE,
      colorMode: "light",
      darkPreset: "nord",
      accentColor: "rose",
      fontSize: "large",
      cornerRadius: "sharp",
    });
    const reset = resetAppearance();
    expect(reset).toEqual(DEFAULT_APPEARANCE);
    expect(loadAppearance()).toEqual(DEFAULT_APPEARANCE);
    expect(localStorage.getItem(LEGACY_THEME_STORAGE_KEY)).toBe("dark");
  });
});

describe("resolution", () => {
  it("resolves polarity for system/dark/light modes", () => {
    expect(resolvePolarity({ ...DEFAULT_APPEARANCE, colorMode: "system" }, true)).toBe("dark");
    expect(resolvePolarity({ ...DEFAULT_APPEARANCE, colorMode: "system" }, false)).toBe("light");
    expect(resolvePolarity({ ...DEFAULT_APPEARANCE, colorMode: "dark" }, false)).toBe("dark");
    expect(resolvePolarity({ ...DEFAULT_APPEARANCE, colorMode: "light" }, true)).toBe("light");
  });

  it("picks the preset matching the resolved polarity", () => {
    const system = { ...DEFAULT_APPEARANCE, colorMode: "system" as const };
    expect(resolveActivePreset(system, true).id).toBe("nord");
    expect(resolveActivePreset(system, false).id).toBe("helix-paper");

    const custom = {
      ...DEFAULT_APPEARANCE,
      colorMode: "system" as const,
      darkPreset: "catppuccin-mocha" as const,
      lightPreset: "warm-alabaster" as const,
    };
    expect(resolveActivePreset(custom, true).id).toBe("catppuccin-mocha");
    expect(resolveActivePreset(custom, false).id).toBe("warm-alabaster");
  });

  it("falls back to default presets for corrupt stored ids", () => {
    const corrupt = {
      ...DEFAULT_APPEARANCE,
      darkPreset: "nope" as AppearanceSettings["darkPreset"],
    };
    expect(resolveActivePreset(corrupt, true).id).toBe("nord");
  });

  it("reads the OS dark preference, defaulting to dark without matchMedia", () => {
    expect(systemPrefersDark()).toBe(true);
    const mql = {
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal("matchMedia", vi.fn(() => mql));
    expect(systemPrefersDark()).toBe(false);
  });

  it("subscribes to and unsubscribes from system theme changes", () => {
    const handlerRef: { current: ((event: { matches: boolean }) => void) | null } = { current: null };
    const mql = {
      matches: true,
      addEventListener: vi.fn(
        (_name: string, cb: (event: { matches: boolean }) => void) => {
          handlerRef.current = cb;
        },
      ),
      removeEventListener: vi.fn(
        (_name: string, cb: unknown) => {
          if (cb === handlerRef.current) handlerRef.current = null;
        },
      ),
    };
    vi.stubGlobal("matchMedia", vi.fn(() => mql));

    const callback = vi.fn();
    const unsubscribe = subscribeToSystemTheme(callback);
    expect(mql.addEventListener).toHaveBeenCalledWith(
      "change",
      expect.any(Function),
    );

    handlerRef.current?.({ matches: false });
    expect(callback).toHaveBeenCalledWith(false);

    unsubscribe();
    expect(mql.removeEventListener).toHaveBeenCalledWith(
      "change",
      expect.any(Function),
    );
    handlerRef.current?.({ matches: true });
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("no-ops system subscription when matchMedia is unavailable", () => {
    const unsubscribe = subscribeToSystemTheme(vi.fn());
    expect(() => unsubscribe()).not.toThrow();
  });
});

describe("applyThemeToDocument", () => {
  it("applies the default dark theme: class, data attrs, tokens, radius, meta", () => {
    const resolved = applyThemeToDocument(DEFAULT_APPEARANCE, {
      prefersDark: true,
    });
    const root = document.documentElement;
    expect(resolved.polarity).toBe("dark");
    expect(resolved.preset.id).toBe("nord");
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.getAttribute("data-theme")).toBe("nord");
    expect(root.getAttribute("data-polarity")).toBe("dark");
    expect(root.style.colorScheme).toBe("dark");
    expect(root.getAttribute("data-font-size")).toBe("default");
    expect(rootStyleProperty("--radius")).toBe("0.5rem");
    expect(rootStyleProperty("--background")).toBe("220 16% 18%");
    expect(rootStyleProperty("--primary")).toBe("38 92% 55%");
    expect(rootStyleProperty("--code-bg")).toBe("220 18% 15%");
    expect(rootStyleProperty("--code-border")).toBe("220 16% 32%");
    expect(
      document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
    ).toBe("#272c36");
  });

  it("applies light polarity by removing .dark and switching tokens", () => {
    const resolved = applyThemeToDocument(
      { ...DEFAULT_APPEARANCE, colorMode: "light" },
      { prefersDark: true },
    );
    const root = document.documentElement;
    expect(resolved.polarity).toBe("light");
    expect(root.classList.contains("dark")).toBe(false);
    expect(root.getAttribute("data-theme")).toBe("helix-paper");
    expect(root.style.colorScheme).toBe("light");
    expect(rootStyleProperty("--background")).toBe("0 0% 100%");
    expect(
      document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
    ).toBe("#ffffff");
  });

  it("honors system mode against the OS preference", () => {
    const system = { ...DEFAULT_APPEARANCE, colorMode: "system" as const };
    expect(applyThemeToDocument(system, { prefersDark: true }).preset.id).toBe(
      "nord",
    );
    expect(applyThemeToDocument(system, { prefersDark: false }).preset.id).toBe(
      "helix-paper",
    );
  });

  it("applies every dark and light preset end to end", () => {
    for (const preset of ALL_PRESETS) {
      resetDocumentState();
      const appearance: AppearanceSettings = {
        ...DEFAULT_APPEARANCE,
        colorMode: preset.polarity,
        darkPreset: "helix-oled",
        lightPreset: "helix-paper",
      };
      if (preset.polarity === "dark") {
        appearance.darkPreset = preset.id as AppearanceSettings["darkPreset"];
      } else {
        appearance.lightPreset = preset.id as AppearanceSettings["lightPreset"];
      }
      const resolved = applyThemeToDocument(appearance, {
        prefersDark: true,
      });
      const root = document.documentElement;
      expect(resolved.preset.id).toBe(preset.id);
      expect(root.classList.contains("dark")).toBe(preset.polarity === "dark");
      expect(root.getAttribute("data-theme")).toBe(preset.id);
      expect(rootStyleProperty("--background")).toBe(preset.tokens.background);
      expect(rootStyleProperty("--foreground")).toBe(preset.tokens.foreground);
      expect(rootStyleProperty("--border")).toBe(preset.tokens.border);
      expect(getActiveShikiTheme()).toBe(preset.shikiTheme);
      expect(
        document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
      ).toBe(preset.metaThemeColor);
    }
  });

  it("applies each font size scale and corner radius preset", () => {
    for (const scale of FONT_SIZE_SCALE_IDS) {
      applyThemeToDocument(
        { ...DEFAULT_APPEARANCE, fontSize: scale },
        { prefersDark: true },
      );
      expect(document.documentElement.getAttribute("data-font-size")).toBe(
        scale,
      );
    }
    for (const radius of CORNER_RADIUS_IDS) {
      applyThemeToDocument(
        { ...DEFAULT_APPEARANCE, cornerRadius: radius },
        { prefersDark: true },
      );
      expect(rootStyleProperty("--radius")).toBe(CORNER_RADIUS_PRESETS[radius]);
    }
  });

  it("overrides --primary/--ring/--primary-foreground for accent swatches", () => {
    applyThemeToDocument(
      { ...DEFAULT_APPEARANCE, accentColor: "violet" },
      { prefersDark: true },
    );
    expect(rootStyleProperty("--primary")).toBe("263 85% 68%");
    expect(rootStyleProperty("--ring")).toBe("263 85% 68%");
    expect(rootStyleProperty("--primary-foreground")).toBe("0 0% 98%");

    applyThemeToDocument(
      { ...DEFAULT_APPEARANCE, colorMode: "light", accentColor: "cyan" },
      { prefersDark: true },
    );
    expect(rootStyleProperty("--primary")).toBe("192 91% 36%");
    expect(rootStyleProperty("--primary-foreground")).toBe("0 0% 98%");

    // Bright custom hex gets a contrast-adjusted near-black foreground.
    applyThemeToDocument(
      {
        ...DEFAULT_APPEARANCE,
        accentColor: "custom",
        customAccentHex: "#facc15",
      },
      { prefersDark: true },
    );
    expect(rootStyleProperty("--primary")).toBe(hexToHsl("#facc15"));
    expect(rootStyleProperty("--primary-foreground")).toBe("240 10% 6%");
  });

  it("keeps preset-native primary when accent is preset or custom hex invalid", () => {
    applyThemeToDocument(
      { ...DEFAULT_APPEARANCE, accentColor: "preset" },
      { prefersDark: true },
    );
    expect(rootStyleProperty("--primary")).toBe("193 43% 67%");

    applyThemeToDocument(
      {
        ...DEFAULT_APPEARANCE,
        accentColor: "custom",
        customAccentHex: "#12",
      },
      { prefersDark: true },
    );
    expect(rootStyleProperty("--primary")).toBe("193 43% 67%");
    expect(rootStyleProperty("--primary-foreground")).toBe("240 10% 6%");
  });

  it("tracks Shiki theme, revision counter, and change subscribers", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToThemeChanges(listener);
    const before = getThemeRevision();

    applyThemeToDocument(
      { ...DEFAULT_APPEARANCE, darkPreset: "tokyo-night" },
      { prefersDark: true },
    );
    expect(getActiveShikiTheme()).toBe("tokyo-night");
    expect(getThemeRevision()).toBe(before + 1);
    expect(listener).toHaveBeenCalledWith(before + 1);

    applyThemeToDocument(
      { ...DEFAULT_APPEARANCE, colorMode: "light" },
      { prefersDark: true },
    );
    expect(getActiveShikiTheme()).toBe("github-light-default");
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    applyThemeToDocument(DEFAULT_APPEARANCE, { prefersDark: true });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("reset then apply restores default theme and accent overrides", () => {
    applyThemeToDocument(
      { ...DEFAULT_APPEARANCE, darkPreset: "tokyo-night", accentColor: "rose" },
      { prefersDark: true },
    );
    expect(rootStyleProperty("--primary")).toBe("350 89% 63%");

    const reset = resetAppearance();
    applyThemeToDocument(reset, { prefersDark: true });
    expect(rootStyleProperty("--primary")).toBe("38 92% 55%");
    expect(document.documentElement.getAttribute("data-theme")).toBe("nord");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});