import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACCENT_COLOR_IDS,
  ACCENT_COLOR_PRESETS,
  ALL_PRESET_IDS,
  APPEARANCE_STORAGE_KEY,
  CORNER_RADIUS_IDS,
  CORNER_RADIUS_PRESETS,
  CUSTOM_THEMES_STORAGE_KEY,
  DARK_PRESET_IDS,
  DARK_THEME_PRESETS,
  DEFAULT_APPEARANCE,
  FONT_SIZE_SCALES,
  FONT_SIZE_SCALE_IDS,
  LEGACY_THEME_STORAGE_KEY,
  LIGHT_PRESET_IDS,
  LIGHT_THEME_PRESETS,
  MAX_CUSTOM_THEMES,
  MAX_CUSTOM_THEME_NAME_LEN,
  THEME_TOKEN_KEYS,
  applyThemeToDocument,
  clonePresetToCustomTheme,
  contrastRatio,
  duplicateCustomTheme,
  ensureReadableForeground,
  getActiveShikiTheme,
  getThemeRevision,
  hexToHsl,
  hslToHex,
  isCustomThemeId,
  isDarkPresetId,
  isLightPresetId,
  isValidHexColor,
  isValidHslTriplet,
  isValidPresetId,
  loadAppearance,
  loadCustomThemes,
  normalizeTokenColor,
  preferredPrimaryForeground,
  previewCustomThemeOnDocument,
  relativeLuminance,
  resetAppearance,
  resolveAccent,
  resolveActivePreset,
  resolveCustomThemeAsPreset,
  resolvePolarity,
  sanitizeAppearance,
  sanitizeBackgroundImage,
  sanitizeCustomThemes,
  saveAppearance,
  saveCustomThemesToStorage,
  setDocumentBackgroundImageUrl,
  subscribeToSystemTheme,
  subscribeToThemeChanges,
  systemPrefersDark,
  type AppearanceSettings,
  type CustomTheme,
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
  it("defines exactly the 7 curated dark and 5 curated light presets", () => {
    expect(DARK_PRESET_IDS).toEqual([
      "tron-grid",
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
    expect(ALL_PRESET_IDS).toHaveLength(12);
    expect(new Set(ALL_PRESET_IDS).size).toBe(12);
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

  it("keeps Tron Grid + Theme default + Sharp as the default dark appearance and preserves Helix OLED tokens", () => {
    const tronGrid = DARK_THEME_PRESETS["tron-grid"];
    expect(tronGrid.polarity).toBe("dark");
    expect(tronGrid.label).toBe("Tron Grid");
    expect(tronGrid.tokens.background).toBe("218.6 53.8% 5.1%");
    expect(tronGrid.tokens.primary).toBe("189.2 100% 50%");
    expect(tronGrid.tokens["primary-foreground"]).toBe("203.5 79.3% 5.7%");
    expect(tronGrid.tokens["code-bg"]).toBe("220 60% 3.9%");
    expect(tronGrid.tokens["code-border"]).toBe("207.1 65.8% 21.8%");
    expect(tronGrid.metaThemeColor).toBe("#060b14");
    expect(tronGrid.shikiTheme).toBe("nord");

    const oled = DARK_THEME_PRESETS["helix-oled"];
    expect(oled.polarity).toBe("dark");
    expect(oled.tokens.background).toBe("225 18% 4.3%");
    expect(oled.metaThemeColor).toBe("#090a0d");
    expect(oled.shikiTheme).toBe("github-dark-default");

    expect(DEFAULT_APPEARANCE.darkPreset).toBe("tron-grid");
    expect(DEFAULT_APPEARANCE.accentColor).toBe("preset");
    expect(DEFAULT_APPEARANCE.cornerRadius).toBe("sharp");
    expect(DEFAULT_APPEARANCE.fontSize).toBe("default");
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
    expect(resolveAccent(DEFAULT_APPEARANCE, "dark")).toBeNull();
    expect(
      resolveAccent({ ...DEFAULT_APPEARANCE, accentColor: "amber" }, "dark"),
    ).toEqual({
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
    expect(resolveActivePreset(system, true).id).toBe("tron-grid");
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
    expect(resolveActivePreset(corrupt, true).id).toBe("tron-grid");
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
    expect(resolved.preset.id).toBe("tron-grid");
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.getAttribute("data-theme")).toBe("tron-grid");
    expect(root.getAttribute("data-polarity")).toBe("dark");
    expect(root.style.colorScheme).toBe("dark");
    expect(root.getAttribute("data-font-size")).toBe("default");
    expect(rootStyleProperty("--radius")).toBe("0.25rem");
    expect(rootStyleProperty("--background")).toBe("218.6 53.8% 5.1%");
    expect(rootStyleProperty("--primary")).toBe("189.2 100% 50%");
    expect(rootStyleProperty("--code-bg")).toBe("220 60% 3.9%");
    expect(rootStyleProperty("--code-border")).toBe("207.1 65.8% 21.8%");
    expect(
      document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
    ).toBe("#060b14");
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
      "tron-grid",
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
    expect(rootStyleProperty("--primary")).toBe("189.2 100% 50%");

    applyThemeToDocument(
      {
        ...DEFAULT_APPEARANCE,
        accentColor: "custom",
        customAccentHex: "#12",
      },
      { prefersDark: true },
    );
    expect(rootStyleProperty("--primary")).toBe("189.2 100% 50%");
    expect(rootStyleProperty("--primary-foreground")).toBe("203.5 79.3% 5.7%");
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
    expect(rootStyleProperty("--primary")).toBe("189.2 100% 50%");
    expect(document.documentElement.getAttribute("data-theme")).toBe("tron-grid");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});

describe("custom theme color helpers & validation", () => {
  it("converts HSL triplets to hex and round-trips hex -> HSL -> hex", () => {
    expect(hslToHex("0 0% 100%")).toBe("#ffffff");
    expect(hslToHex("0 0% 0%")).toBe("#000000");
    expect(hslToHex("217.2 91.2% 59.8%")).toBe("#3b82f6");
    expect(hslToHex("120 100% 50%")).toBe("#00ff00");
    expect(hslToHex("not-valid")).toBeNull();
    expect(hslToHex("400 50% 50%")).toBeNull();

    for (const hex of ["#040804", "#00ff41", "#3b82f6", "#f59e0b", "#faf4ed"]) {
      const hsl = hexToHsl(hex);
      expect(hsl).not.toBeNull();
      const back = hslToHex(hsl!);
      expect(back).toMatch(HEX_COLOR);
    }
  });

  it("validates HSL triplets and normalizes hex/HSL token colors", () => {
    expect(isValidHslTriplet("220 16% 18%")).toBe(true);
    expect(isValidHslTriplet("217.2 91.2% 59.8%")).toBe(true);
    expect(isValidHslTriplet("0 0% 0%")).toBe(true);
    expect(isValidHslTriplet("360 100% 100%")).toBe(true);
    expect(isValidHslTriplet("361 50% 50%")).toBe(false);
    expect(isValidHslTriplet("220 101% 50%")).toBe(false);
    expect(isValidHslTriplet("220 50% 101%")).toBe(false);
    expect(isValidHslTriplet("-10 50% 50%")).toBe(false);
    expect(isValidHslTriplet("not a color")).toBe(false);

    expect(normalizeTokenColor("  220   16%   18% ")).toBe("220 16% 18%");
    expect(normalizeTokenColor("#3b82f6")).toBe("217.2 91.2% 59.8%");
    expect(normalizeTokenColor("#0f0")).toBe("120 100% 50%");
    expect(normalizeTokenColor("#fff")).toBe("0 0% 100%");
    expect(normalizeTokenColor("#12345")).toBeNull();
    expect(normalizeTokenColor(42)).toBeNull();
  });

  it("computes WCAG contrast ratio and ensures readable foregrounds", () => {
    expect(contrastRatio("0 0% 0%", "0 0% 100%")).toBeCloseTo(21, 3);
    expect(contrastRatio("0 0% 50%", "0 0% 50%")).toBeCloseTo(1, 3);
    expect(contrastRatio("invalid", "0 0% 100%")).toBeNull();

    // Already readable pair is not adjusted.
    expect(ensureReadableForeground("0 0% 0%", "0 0% 98%")).toEqual({
      hsl: "0 0% 98%",
      adjusted: false,
    });
    // Dark text on dark background gets adjusted to near-white.
    expect(ensureReadableForeground("220 16% 10%", "220 16% 14%")).toEqual({
      hsl: "0 0% 98%",
      adjusted: true,
    });
    // Light text on light background gets adjusted to near-black.
    expect(ensureReadableForeground("0 0% 98%", "0 0% 92%")).toEqual({
      hsl: "240 10% 6%",
      adjusted: true,
    });
  });

  it("validates custom theme IDs and built-in preset IDs", () => {
    expect(isValidPresetId("nord")).toBe(true);
    expect(isValidPresetId("helix-paper")).toBe(true);
    expect(isValidPresetId("custom-1234")).toBe(false);

    expect(isCustomThemeId("custom-abc123")).toBe(true);
    expect(isCustomThemeId("custom-a_b-1")).toBe(true);
    expect(isCustomThemeId("custom-ab")).toBe(false); // suffix too short (<4)
    expect(isCustomThemeId("nord")).toBe(false);
    expect(isCustomThemeId("custom-bad space")).toBe(false);
    expect(isCustomThemeId(null)).toBe(false);
  });
});

describe("custom theme cloning, resolution, sanitization & persistence", () => {
  it("clones built-in dark and light presets without mutating the source preset", () => {
    const nordBefore = { ...DARK_THEME_PRESETS.nord.tokens };
    const clonedDark = clonePresetToCustomTheme("nord", "My Nord");
    expect(isCustomThemeId(clonedDark.id)).toBe(true);
    expect(clonedDark.name).toBe("My Nord");
    expect(clonedDark.polarity).toBe("dark");
    expect(clonedDark.basePresetId).toBe("nord");
    expect(clonedDark.overrides).toEqual({});

    clonedDark.overrides.background = "120 50% 5%";
    expect(DARK_THEME_PRESETS.nord.tokens).toEqual(nordBefore);

    const clonedLight = clonePresetToCustomTheme("warm-alabaster");
    expect(clonedLight.polarity).toBe("light");
    expect(clonedLight.basePresetId).toBe("warm-alabaster");
    expect(clonedLight.name).toBe("Warm Alabaster Custom");
  });

  it("duplicates custom themes with a new ID, clamped Copy suffix, and independent overrides", () => {
    const source = clonePresetToCustomTheme(
      "helix-oled",
      "A".repeat(MAX_CUSTOM_THEME_NAME_LEN),
    );
    source.overrides = { primary: "135 100% 50%" };

    const dup = duplicateCustomTheme(source);
    expect(dup.id).not.toBe(source.id);
    expect(isCustomThemeId(dup.id)).toBe(true);
    expect(dup.name.length).toBeLessThanOrEqual(MAX_CUSTOM_THEME_NAME_LEN);
    expect(dup.name.endsWith(" Copy")).toBe(true);
    expect(dup.overrides).toEqual({ primary: "135 100% 50%" });

    dup.overrides.primary = "0 100% 50%";
    expect(source.overrides.primary).toBe("135 100% 50%");
  });

  it("resolves custom theme onto base preset, coerces hex overrides, and derives meta/shiki", () => {
    const custom: CustomTheme = {
      id: "custom-matrix01",
      name: "Matrix Terminal",
      polarity: "dark",
      basePresetId: "helix-oled",
      overrides: {
        background: "#040804",
        primary: "135 100% 50%",
        // Corrupt token should fall back to base preset token
        border: "not-a-color",
      },
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const resolved = resolveCustomThemeAsPreset(custom);
    expect(resolved.id).toBe("custom-matrix01");
    expect(resolved.label).toBe("Matrix Terminal");
    expect(resolved.description).toBe("Based on Helix OLED");
    expect(resolved.polarity).toBe("dark");
    expect(resolved.shikiTheme).toBe(DARK_THEME_PRESETS["helix-oled"].shikiTheme);
    expect(resolved.tokens.background).toBe(hexToHsl("#040804"));
    expect(resolved.tokens.primary).toBe("135 100% 50%");
    expect(resolved.tokens.border).toBe(DARK_THEME_PRESETS["helix-oled"].tokens.border);
    expect(resolved.metaThemeColor).toBe(hslToHex(resolved.tokens.background));
    for (const key of THEME_TOKEN_KEYS) {
      expect(resolved.tokens[key]).toMatch(HSL_TRIPLET);
    }

    // Polarity switched away from base preset falls back to polarity-safe Shiki theme
    const flipped = resolveCustomThemeAsPreset({
      ...custom,
      polarity: "light",
    });
    expect(flipped.shikiTheme).toBe("github-light-default");
  });

  it("sanitizes custom themes: strips unknown keys, deduplicates, enforces cap", () => {
    const rawList = [
      {
        id: "custom-valid1",
        name: "  Neon\nNight  ",
        polarity: "dark",
        basePresetId: "nonexistent-preset",
        overrides: {
          background: "#000",
          primary: "120 100% 50%",
          unknownToken: "#ff0000",
          border: "bad-value",
        },
      },
      // Duplicate ID should be ignored
      {
        id: "custom-valid1",
        name: "Duplicate",
        polarity: "dark",
        basePresetId: "nord",
        overrides: {},
      },
      // Invalid ID
      {
        id: "nord",
        name: "Illegal Override",
        polarity: "dark",
        basePresetId: "nord",
        overrides: {},
      },
      // Invalid polarity
      {
        id: "custom-badpol",
        name: "Sepia",
        polarity: "sepia",
        basePresetId: "nord",
        overrides: {},
      },
    ];

    const sanitized = sanitizeCustomThemes({ version: 1, themes: rawList });
    expect(sanitized).toHaveLength(1);
    expect(sanitized[0].id).toBe("custom-valid1");
    expect(sanitized[0].name).toBe("Neon Night");
    expect(sanitized[0].basePresetId).toBe("tron-grid");
    expect(sanitized[0].overrides).toEqual({
      background: "0 0% 0%",
      primary: "120 100% 50%",
    });

    // Enforce MAX_CUSTOM_THEMES cap
    const overflow = Array.from({ length: MAX_CUSTOM_THEMES + 10 }, (_, i) => ({
      id: `custom-item-${String(i).padStart(4, "0")}`,
      name: `Theme ${i}`,
      polarity: "dark",
      basePresetId: "nord",
      overrides: {},
    }));
    expect(sanitizeCustomThemes(overflow)).toHaveLength(MAX_CUSTOM_THEMES);
  });

  it("persists custom themes in localStorage and survives reload", () => {
    const matrix = clonePresetToCustomTheme("helix-oled", "Matrix");
    matrix.overrides = { background: "120 33% 2.4%", primary: "135 100% 50%" };
    saveCustomThemesToStorage([matrix]);

    expect(localStorage.getItem(CUSTOM_THEMES_STORAGE_KEY)).toBeTruthy();
    const loaded = loadCustomThemes();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe(matrix.id);
    expect(loaded[0].overrides).toEqual(matrix.overrides);

    // Corrupt storage falls back cleanly to []
    localStorage.setItem(CUSTOM_THEMES_STORAGE_KEY, "{not json");
    expect(loadCustomThemes()).toEqual([]);
  });

  it("resolves active custom themes and safely falls back when missing or deleted", () => {
    const darkCustom = clonePresetToCustomTheme("tokyo-night", "Cyberpunk");
    darkCustom.overrides = { primary: "320 100% 60%" };
    const lightCustom = clonePresetToCustomTheme("helix-paper", "Solar");
    lightCustom.overrides = { background: "45 40% 96%" };

    const appearance: AppearanceSettings = {
      ...DEFAULT_APPEARANCE,
      colorMode: "system",
      darkPreset: darkCustom.id,
      lightPreset: lightCustom.id,
      accentColor: "preset",
    };

    expect(resolveActivePreset(appearance, true, [darkCustom, lightCustom]).id).toBe(
      darkCustom.id,
    );
    expect(resolveActivePreset(appearance, true, [darkCustom, lightCustom]).tokens.primary).toBe(
      "320 100% 60%",
    );
    expect(resolveActivePreset(appearance, false, [darkCustom, lightCustom]).id).toBe(
      lightCustom.id,
    );

    // When custom themes are deleted / missing, falls back to Tron Grid / Helix Paper
    expect(resolveActivePreset(appearance, true, []).id).toBe("tron-grid");
    expect(resolveActivePreset(appearance, false, []).id).toBe("helix-paper");

    // sanitizeAppearance also drops missing custom IDs back to defaults
    expect(sanitizeAppearance(appearance, [darkCustom])?.darkPreset).toBe(darkCustom.id);
    expect(sanitizeAppearance(appearance, [darkCustom])?.lightPreset).toBe("helix-paper");
    expect(sanitizeAppearance(appearance, [])?.darkPreset).toBe("tron-grid");
  });

  it("preserves custom themes on resetAppearance", () => {
    const custom = clonePresetToCustomTheme("nord", "My Theme");
    saveCustomThemesToStorage([custom]);
    saveAppearance({ ...DEFAULT_APPEARANCE, darkPreset: custom.id });
    expect(loadAppearance().darkPreset).toBe(custom.id);

    const reset = resetAppearance();
    expect(reset.darkPreset).toBe("tron-grid");
    expect(loadCustomThemes()).toHaveLength(1);
    expect(loadCustomThemes()[0].id).toBe(custom.id);
  });

  it("previews draft custom themes live and restores committed theme with zero leaked CSS vars", () => {
    // Commit baseline Nord + Amber theme
    applyThemeToDocument(DEFAULT_APPEARANCE, { prefersDark: true });
    const baselineVars = Object.fromEntries(
      THEME_TOKEN_KEYS.map((key) => [key, rootStyleProperty(`--${key}`)]),
    );
    const baselineThemeAttr = document.documentElement.getAttribute("data-theme");
    const baselinePolarity = document.documentElement.getAttribute("data-polarity");
    const baselineMeta = document
      .querySelector('meta[name="theme-color"]')
      ?.getAttribute("content");

    // Preview a radically different light custom draft
    const draft = clonePresetToCustomTheme("warm-alabaster", "Draft Light");
    draft.overrides = {
      background: "120 40% 95%",
      primary: "135 100% 35%",
      border: "120 30% 70%",
    };
    const previewResolved = previewCustomThemeOnDocument(draft, DEFAULT_APPEARANCE);

    expect(previewResolved.polarity).toBe("light");
    expect(previewResolved.accent).toBeNull();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.getAttribute("data-theme")).toBe(draft.id);
    expect(document.documentElement.getAttribute("data-polarity")).toBe("light");
    expect(rootStyleProperty("--background")).toBe("120 40% 95%");
    // Accent is bypassed during preview so custom --primary is directly visible
    expect(rootStyleProperty("--primary")).toBe("135 100% 35%");
    // Preview does not write to localStorage
    expect(localStorage.getItem(CUSTOM_THEMES_STORAGE_KEY)).toBeNull();

    // Revert by re-applying committed appearance
    applyThemeToDocument(DEFAULT_APPEARANCE, { prefersDark: true, customThemes: [] });

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.getAttribute("data-theme")).toBe(baselineThemeAttr);
    expect(document.documentElement.getAttribute("data-polarity")).toBe(baselinePolarity);
    expect(
      document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
    ).toBe(baselineMeta);
    for (const key of THEME_TOKEN_KEYS) {
      expect(rootStyleProperty(`--${key}`), `--${key}`).toBe(baselineVars[key]);
    }
  });

  it("applies glassmorphism CSS variables when enabled and cleanly resets on revert", () => {
    const glassTheme = clonePresetToCustomTheme("helix-oled", "Frosted OLED");
    glassTheme.glass = {
      enabled: true,
      surfaceOpacity: 0.65,
      popoverOpacity: 0.74,
      blurPx: 18,
      borderOpacity: 0.28,
      ambientGlow: 0.45,
    };

    // Preview applies data-glass and CSS custom properties
    previewCustomThemeOnDocument(glassTheme, DEFAULT_APPEARANCE);
    expect(document.documentElement.getAttribute("data-glass")).toBe("true");
    expect(rootStyleProperty("--glass-surface-opacity")).toBe("0.65");
    expect(rootStyleProperty("--glass-popover-opacity")).toBe("0.74");
    expect(rootStyleProperty("--glass-blur")).toBe("18px");
    expect(rootStyleProperty("--glass-border-opacity")).toBe("0.28");
    expect(rootStyleProperty("--glass-ambient-glow")).toBe("0.45");

    // Persistence round-trip preserves sanitized glass settings
    const saved = saveCustomThemesToStorage([glassTheme]);
    expect(saved[0].glass).toEqual(glassTheme.glass);
    expect(loadCustomThemes()[0].glass).toEqual(glassTheme.glass);

    // Reverting to a standard opaque preset removes data-glass and resets vars
    applyThemeToDocument(DEFAULT_APPEARANCE, { prefersDark: true, customThemes: saved });
    expect(document.documentElement.getAttribute("data-glass")).toBeNull();
    expect(rootStyleProperty("--glass-surface-opacity")).toBe("1");
    expect(rootStyleProperty("--glass-popover-opacity")).toBe("1");
    expect(rootStyleProperty("--glass-blur")).toBe("0px");
    expect(rootStyleProperty("--glass-border-opacity")).toBe("1");
    expect(rootStyleProperty("--glass-ambient-glow")).toBe("0");
  });

  it("sanitizes, persists, duplicates, and applies theme backgroundImage settings", () => {
    expect(sanitizeBackgroundImage(null)).toBeUndefined();
    expect(
      sanitizeBackgroundImage({ enabled: true, assetId: "../bad" }),
    ).toBeUndefined();

    const sanitized = sanitizeBackgroundImage({
      enabled: true,
      assetId: "asset-iron-man-1",
      fileName: "suit.png",
      opacity: 2.5,
      blurPx: 40,
      fit: "fill",
      position: "top",
    });
    expect(sanitized).toEqual({
      enabled: true,
      assetId: "asset-iron-man-1",
      fileName: "suit.png",
      opacity: 1,
      blurPx: 24,
      fit: "fill",
      position: "top",
    });

    const bgTheme = clonePresetToCustomTheme("helix-oled", "Iron Man");
    bgTheme.backgroundImage = sanitized;

    previewCustomThemeOnDocument(bgTheme, DEFAULT_APPEARANCE);
    expect(document.documentElement.getAttribute("data-bg-image")).toBe("true");
    expect(rootStyleProperty("--bg-image-opacity")).toBe("1");
    expect(rootStyleProperty("--bg-image-blur")).toBe("24px");
    expect(rootStyleProperty("--bg-image-size")).toBe("100% 100%");
    expect(rootStyleProperty("--bg-image-position")).toBe("top");

    // setDocumentBackgroundImageUrl accepts blob:/data:image/ and rejects unsafe URLs
    setDocumentBackgroundImageUrl("blob:https://example.com/123");
    expect(rootStyleProperty("--bg-image-url")).toBe(
      'url("blob:https://example.com/123")',
    );
    setDocumentBackgroundImageUrl("javascript:alert(1)");
    expect(rootStyleProperty("--bg-image-url")).toBe("none");

    // Persistence & duplicate preserve backgroundImage
    const saved = saveCustomThemesToStorage([bgTheme]);
    expect(saved[0].backgroundImage).toEqual(sanitized);
    expect(loadCustomThemes()[0].backgroundImage).toEqual(sanitized);
    const copy = duplicateCustomTheme(bgTheme);
    expect(copy.backgroundImage).toEqual(sanitized);

    // Reverting to a standard preset clears data-bg-image and resets CSS vars
    applyThemeToDocument(DEFAULT_APPEARANCE, {
      prefersDark: true,
      customThemes: saved,
    });
    expect(document.documentElement.getAttribute("data-bg-image")).toBeNull();
    expect(rootStyleProperty("--bg-image-url")).toBe("none");
    expect(rootStyleProperty("--bg-image-opacity")).toBe("0");
    expect(rootStyleProperty("--bg-image-blur")).toBe("0px");
  });
});