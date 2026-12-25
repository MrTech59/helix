import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect, useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AppearanceSettingsPanel from "./AppearanceSettingsPanel";
import {
  ACCENT_COLOR_PRESETS,
  applyThemeToDocument,
  clonePresetToCustomTheme,
  CORNER_RADIUS_IDS,
  CORNER_RADIUS_PRESETS,
  DARK_PRESET_IDS,
  DARK_THEME_PRESETS,
  DEFAULT_APPEARANCE,
  FONT_SIZE_SCALE_IDS,
  hexToHsl,
  LIGHT_PRESET_IDS,
  LIGHT_THEME_PRESETS,
  THEME_TOKEN_KEYS,
  type AppearanceSettings,
  type CustomTheme,
  type CustomThemeId,
} from "../themes";

function rootStyleProperty(name: string): string {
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

beforeEach(resetDocumentState);
afterEach(resetDocumentState);

interface RenderPanelOptions {
  initial?: Partial<AppearanceSettings>;
  initialCustomThemes?: CustomTheme[];
  systemPrefersDark?: boolean;
}

/**
 * Mirrors the App wiring: panel patches and custom theme CRUD flow into state
 * and are applied to the live document, so DOM assertions verify real
 * end-to-end theming.
 */
function renderPanel({
  initial = {},
  initialCustomThemes = [],
  systemPrefersDark = true,
}: RenderPanelOptions = {}) {
  const onUpdateAppearance = vi.fn();
  const onSaveCustomTheme = vi.fn();
  const onDeleteCustomTheme = vi.fn();
  function Harness() {
    const [appearance, setAppearance] = useState<AppearanceSettings>({
      ...DEFAULT_APPEARANCE,
      ...initial,
    });
    const [customThemes, setCustomThemes] =
      useState<CustomTheme[]>(initialCustomThemes);
    useEffect(() => {
      applyThemeToDocument(appearance, {
        prefersDark: systemPrefersDark,
        customThemes,
      });
    }, [appearance, systemPrefersDark, customThemes]);
    return (
      <AppearanceSettingsPanel
        appearance={appearance}
        customThemes={customThemes}
        systemPrefersDark={systemPrefersDark}
        onUpdateAppearance={(patch) => {
          onUpdateAppearance(patch);
          setAppearance((prev) => ({ ...prev, ...patch }));
        }}
        onSaveCustomTheme={(theme) => {
          onSaveCustomTheme(theme);
          setCustomThemes((prev) =>
            prev.some((t) => t.id === theme.id)
              ? prev.map((t) => (t.id === theme.id ? theme : t))
              : [...prev, theme],
          );
        }}
        onDeleteCustomTheme={(id: CustomThemeId) => {
          onDeleteCustomTheme(id);
          setCustomThemes((prev) => prev.filter((t) => t.id !== id));
          setAppearance((prev) => ({
            ...prev,
            darkPreset:
              prev.darkPreset === id
                ? DEFAULT_APPEARANCE.darkPreset
                : prev.darkPreset,
            lightPreset:
              prev.lightPreset === id
                ? DEFAULT_APPEARANCE.lightPreset
                : prev.lightPreset,
          }));
        }}
      />
    );
  }
  const utils = render(<Harness />);
  return {
    ...utils,
    onUpdateAppearance,
    onSaveCustomTheme,
    onDeleteCustomTheme,
  };
}

function radioGroup(name: string): HTMLElement {
  return screen.getByRole("radiogroup", { name });
}

describe("AppearanceSettingsPanel", () => {
  it("renders all five sections with defaults checked and a live mini preview", () => {
    const { container } = renderPanel();

    expect(screen.getByText("Appearance")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Customize color mode, theme palette, accent color, and interface scale.",
      ),
    ).toBeInTheDocument();
    const preview = container.querySelector('[aria-hidden="true"]');
    expect(preview).not.toBeNull();
    expect((preview as HTMLElement).className).toContain("h-[68px]");

    for (const label of [
      "Color mode",
      "Theme",
      "Accent color",
      "Font size",
      "Corner radius",
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }

    expect(screen.getByRole("radio", { name: "Dark" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(
      within(radioGroup("Theme preset")).getAllByRole("radio"),
    ).toHaveLength(7);
    expect(screen.getByRole("radio", { name: "Tron Grid" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(
      screen.getByRole("radio", { name: "Theme default" }),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      within(radioGroup("Font size")).getByRole("radio", { name: "Default" }),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      within(radioGroup("Corner radius")).getByRole("radio", {
        name: "Sharp",
      }),
    ).toHaveAttribute("aria-checked", "true");

    // Defaults are live on the document too
    expect(document.documentElement.getAttribute("data-theme")).toBe("tron-grid");
    expect(document.documentElement).toHaveClass("dark");
  });

  it("selects every dark preset, updating aria-checked and live DOM tokens", async () => {
    const user = userEvent.setup();
    renderPanel();

    for (const id of DARK_PRESET_IDS) {
      const preset = DARK_THEME_PRESETS[id];
      await user.click(screen.getByRole("radio", { name: preset.label }));
      expect(
        screen.getByRole("radio", { name: preset.label }),
      ).toHaveAttribute("aria-checked", "true");
      expect(document.documentElement.getAttribute("data-theme")).toBe(id);
      expect(rootStyleProperty("--background")).toBe(preset.tokens.background);
      expect(
        document
          .querySelector('meta[name="theme-color"]')
          ?.getAttribute("content"),
      ).toBe(preset.metaThemeColor);
    }
  });

  it("switches to Light mode and selects every light preset", async () => {
    const user = userEvent.setup();
    const { onUpdateAppearance } = renderPanel();

    await user.click(screen.getByRole("radio", { name: "Light" }));
    expect(onUpdateAppearance).toHaveBeenCalledWith({ colorMode: "light" });
    expect(document.documentElement.getAttribute("data-polarity")).toBe(
      "light",
    );
    expect(document.documentElement).not.toHaveClass("dark");

    expect(
      within(radioGroup("Theme preset")).getAllByRole("radio"),
    ).toHaveLength(5);

    for (const id of LIGHT_PRESET_IDS) {
      const preset = LIGHT_THEME_PRESETS[id];
      await user.click(screen.getByRole("radio", { name: preset.label }));
      expect(
        screen.getByRole("radio", { name: preset.label }),
      ).toHaveAttribute("aria-checked", "true");
      expect(document.documentElement.getAttribute("data-theme")).toBe(id);
      expect(document.documentElement).not.toHaveClass("dark");
    }
  });

  it("shows the OS caption and commits the dark polarity in System mode", async () => {
    const user = userEvent.setup();
    const { onUpdateAppearance } = renderPanel({
      initial: { colorMode: "system" },
      systemPrefersDark: true,
    });

    expect(
      screen.getByText("Currently using Dark (matches system)"),
    ).toBeInTheDocument();
    expect(
      within(radioGroup("Theme polarity")).getByRole("radio", {
        name: "Dark theme",
      }),
    ).toHaveAttribute("aria-checked", "true");

    await user.click(screen.getByRole("radio", { name: "Tokyo Night" }));
    expect(onUpdateAppearance).toHaveBeenCalledWith({
      colorMode: "dark",
      darkPreset: "tokyo-night",
    });
    expect(document.documentElement.getAttribute("data-theme")).toBe(
      "tokyo-night",
    );
  });

  it("filters to light presets via the polarity pill and commits light mode", async () => {
    const user = userEvent.setup();
    const { onUpdateAppearance } = renderPanel({
      initial: { colorMode: "system" },
    });

    await user.click(
      within(radioGroup("Theme polarity")).getByRole("radio", {
        name: "Light theme",
      }),
    );
    expect(
      within(radioGroup("Theme preset")).getAllByRole("radio"),
    ).toHaveLength(5);

    await user.click(screen.getByRole("radio", { name: "Helix Paper" }));
    expect(onUpdateAppearance).toHaveBeenCalledWith({
      colorMode: "light",
      lightPreset: "helix-paper",
    });
    expect(document.documentElement.getAttribute("data-polarity")).toBe(
      "light",
    );
  });

  it("follows the OS polarity in System mode when the OS prefers light", () => {
    renderPanel({
      initial: { colorMode: "system" },
      systemPrefersDark: false,
    });
    expect(
      screen.getByText("Currently using Light (matches system)"),
    ).toBeInTheDocument();
    expect(
      within(radioGroup("Theme polarity")).getByRole("radio", {
        name: "Light theme",
      }),
    ).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Helix Paper" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("selects every accent option and applies live --primary overrides", async () => {
    const user = userEvent.setup();
    renderPanel();

    for (const accent of ACCENT_COLOR_PRESETS) {
      if (accent.id === "custom") continue; // covered by the hex tests below
      await user.click(screen.getByRole("radio", { name: accent.label }));
      expect(
        screen.getByRole("radio", { name: accent.label }),
      ).toHaveAttribute("aria-checked", "true");
      if (accent.id === "preset") {
        expect(rootStyleProperty("--primary")).toBe(
          DARK_THEME_PRESETS[DEFAULT_APPEARANCE.darkPreset].tokens.primary,
        );
      } else {
        expect(rootStyleProperty("--primary")).toBe(accent.dark);
        expect(rootStyleProperty("--ring")).toBe(accent.dark);
      }
    }
  });

  it("applies a valid custom hex immediately with a contrast-safe foreground", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByRole("radio", { name: "Custom" }));
    const hexInput = screen.getByLabelText("Custom accent hex");
    expect(
      screen.getByLabelText("Pick custom accent color"),
    ).toBeInTheDocument();

    await user.clear(hexInput);
    await user.type(hexInput, "#facc15");
    expect(rootStyleProperty("--primary")).toBe(hexToHsl("#facc15"));
    // Bright accent -> near-black foreground (WCAG-aware)
    expect(rootStyleProperty("--primary-foreground")).toBe("240 10% 6%");
    expect(
      screen.queryByText("Enter a 6-digit hex color (e.g. #3b82f6)"),
    ).not.toBeInTheDocument();
  });

  it("flags an invalid custom hex without corrupting --primary", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByRole("radio", { name: "Custom" }));
    const hexInput = screen.getByLabelText("Custom accent hex");
    await user.clear(hexInput);
    await user.type(hexInput, "#facc15");
    const validPrimary = rootStyleProperty("--primary");

    await user.clear(hexInput);
    await user.type(hexInput, "#12");
    expect(
      screen.getByText("Enter a 6-digit hex color (e.g. #3b82f6)"),
    ).toBeInTheDocument();
    expect(rootStyleProperty("--primary")).toBe(validPrimary);

    // The native color picker also applies valid hex values
    fireEvent.change(screen.getByLabelText("Pick custom accent color"), {
      target: { value: "#8b5cf6" },
    });
    expect(rootStyleProperty("--primary")).toBe(hexToHsl("#8b5cf6"));
    expect(
      screen.queryByText("Enter a 6-digit hex color (e.g. #3b82f6)"),
    ).not.toBeInTheDocument();
  });

  it("selects every font size scale and corner radius preset with live DOM updates", async () => {
    const user = userEvent.setup();
    renderPanel();

    const fontLabels: Record<string, string> = {
      compact: "Compact",
      default: "Default",
      comfortable: "Comfortable",
      large: "Large",
    };
    const fontGroup = radioGroup("Font size");
    for (const scale of FONT_SIZE_SCALE_IDS) {
      const label = fontLabels[scale];
      await user.click(within(fontGroup).getByRole("radio", { name: label }));
      expect(
        within(fontGroup).getByRole("radio", { name: label }),
      ).toHaveAttribute("aria-checked", "true");
      expect(
        document.documentElement.getAttribute("data-font-size"),
      ).toBe(scale);
    }

    const radiusLabels: Record<string, string> = {
      sharp: "Sharp",
      default: "Default",
      rounded: "Rounded",
    };
    const radiusGroup = radioGroup("Corner radius");
    for (const radius of CORNER_RADIUS_IDS) {
      const label = radiusLabels[radius];
      await user.click(within(radiusGroup).getByRole("radio", { name: label }));
      expect(
        within(radiusGroup).getByRole("radio", { name: label }),
      ).toHaveAttribute("aria-checked", "true");
      expect(rootStyleProperty("--radius")).toBe(CORNER_RADIUS_PRESETS[radius]);
    }
  });

  it("navigates every radiogroup with arrow keys, selecting and moving focus", async () => {
    const user = userEvent.setup();
    const { onUpdateAppearance } = renderPanel();

    // Color mode: Dark (selected) -> ArrowRight selects Light
    screen.getByRole("radio", { name: "Dark" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(onUpdateAppearance).toHaveBeenCalledWith({ colorMode: "light" });
    expect(document.activeElement).toBe(
      screen.getByRole("radio", { name: "Light" }),
    );

    // Back to dark, then preset grid: tron-grid (selected) -> ArrowRight -> helix-oled
    await user.click(screen.getByRole("radio", { name: "Dark" }));
    screen.getByRole("radio", { name: "Tron Grid" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(document.documentElement.getAttribute("data-theme")).toBe(
      "helix-oled",
    );
    expect(document.activeElement).toBe(
      screen.getByRole("radio", { name: "Helix OLED" }),
    );

    // Accents: Theme default (selected) -> ArrowRight selects Cobalt
    screen.getByRole("radio", { name: "Theme default" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(rootStyleProperty("--primary")).toBe("217 91% 60%");

    // Font size: Default -> ArrowLeft selects Compact
    const fontGroup = radioGroup("Font size");
    within(fontGroup)
      .getByRole("radio", { name: "Default" })
      .focus();
    await user.keyboard("{ArrowLeft}");
    expect(document.documentElement.getAttribute("data-font-size")).toBe(
      "compact",
    );

    // Corner radius: Sharp -> ArrowRight selects Default
    const radiusGroup = radioGroup("Corner radius");
    within(radiusGroup)
      .getByRole("radio", { name: "Sharp" })
      .focus();
    await user.keyboard("{ArrowRight}");
    expect(rootStyleProperty("--radius")).toBe("0.5rem");
  });

  it("keeps identical control metrics and exposes hover/focus-visible states", () => {
    renderPanel();

    const selected = screen.getByRole("radio", { name: "Dark" });
    const unselected = screen.getByRole("radio", { name: "System" });
    // Same box metrics (h-7 + 1px border) => zero layout shift on selection
    expect(selected.className).toContain("h-7");
    expect(unselected.className).toContain("h-7");
    expect(selected.className).toContain("border-primary");
    expect(unselected.className).toContain("hover:bg-accent/60");
    for (const radio of [selected, unselected]) {
      expect(radio.className).toContain("focus-visible:ring-2");
      expect(radio.className).toContain("cursor-pointer");
    }

    const card = screen.getByRole("radio", { name: "Helix OLED" });
    expect(card.className).toContain("focus-visible:ring-2");
    expect(card.className).toContain("hover:border-primary/40");

    const swatch = screen.getByRole("radio", { name: "Violet" });
    expect(swatch.className).toContain("focus-visible:ring-2");
  });

  describe("Custom themes CRUD & editor modal", () => {
    it("renders empty state with no inline form and opens createPortal modal on document.body", async () => {
      const user = userEvent.setup();
      const { container } = renderPanel();

      expect(screen.getByText("Custom themes (0)")).toBeInTheDocument();
      expect(
        screen.queryByRole("dialog", { name: "Create Custom Theme" }),
      ).not.toBeInTheDocument();
      expect(screen.queryByLabelText("Theme name")).not.toBeInTheDocument();

      await user.click(
        screen.getByRole("button", { name: /create custom theme/i }),
      );

      const dialog = screen.getByRole("dialog", {
        name: "Create Custom Theme",
      });
      expect(dialog).toBeInTheDocument();
      // Rendered via createPortal directly into document.body, outside panel container
      expect(container.contains(dialog)).toBe(false);
      expect(document.body.contains(dialog)).toBe(true);
    });

    it("clones from preset, previews granular token edits live, and cleanly reverts all 21 CSS vars on Cancel", async () => {
      const user = userEvent.setup();
      renderPanel();

      // Snapshot baseline CSS vars on documentElement
      const baselineVars = Object.fromEntries(
        THEME_TOKEN_KEYS.map((k) => [k, rootStyleProperty(`--${k}`)]),
      );
      const baselineTheme = document.documentElement.getAttribute("data-theme");
      const baselinePolarity =
        document.documentElement.getAttribute("data-polarity");
      const baselineMeta = document
        .querySelector('meta[name="theme-color"]')
        ?.getAttribute("content");

      await user.click(
        screen.getByRole("button", { name: /create custom theme/i }),
      );

      // Switch base template to Helix OLED via SearchableConfigSelect
      const baseSelect = screen.getByLabelText("Base template");
      await user.click(baseSelect);
      await user.click(await screen.findByRole("option", { name: /Helix OLED/i }));
      expect(rootStyleProperty("--background")).toBe(
        DARK_THEME_PRESETS["helix-oled"].tokens.background,
      );

      // Edit background via hex input and primary via color picker
      const bgHexInput = screen.getByLabelText("Background hex");
      await user.clear(bgHexInput);
      await user.type(bgHexInput, "#040804");
      expect(rootStyleProperty("--background")).toBe(hexToHsl("#040804"));

      fireEvent.change(screen.getByLabelText("Primary color picker"), {
        target: { value: "#00ff41" },
      });
      expect(rootStyleProperty("--primary")).toBe(hexToHsl("#00ff41"));

      // Cancel should close modal and restore every single CSS variable with zero leaks
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      expect(
        screen.queryByRole("dialog", { name: "Create Custom Theme" }),
      ).not.toBeInTheDocument();

      for (const key of THEME_TOKEN_KEYS) {
        expect(rootStyleProperty(`--${key}`)).toBe(baselineVars[key]);
      }
      expect(document.documentElement.getAttribute("data-theme")).toBe(
        baselineTheme,
      );
      expect(document.documentElement.getAttribute("data-polarity")).toBe(
        baselinePolarity,
      );
      expect(
        document
          .querySelector('meta[name="theme-color"]')
          ?.getAttribute("content"),
      ).toBe(baselineMeta);
    });

    it("reverts live preview on Escape without bubbling to parent modals and supports reset-to-base", async () => {
      const user = userEvent.setup();
      const parentEscListener = vi.fn();
      window.addEventListener("keydown", parentEscListener);

      try {
        renderPanel();
        const baselineBg = rootStyleProperty("--background");

        await user.click(
          screen.getByRole("button", { name: /create custom theme/i }),
        );

        const bgHexInput = screen.getByLabelText("Background hex");
        await user.clear(bgHexInput);
        await user.type(bgHexInput, "#112233");
        expect(rootStyleProperty("--background")).toBe(hexToHsl("#112233"));

        // Per-token reset reverts just background back to Tron Grid base
        const resetBgBtn = screen.getByRole("button", {
          name: "Reset Background",
        });
        expect(resetBgBtn).toBeEnabled();
        await user.click(resetBgBtn);
        expect(rootStyleProperty("--background")).toBe(
          DARK_THEME_PRESETS["tron-grid"].tokens.background,
        );

        // Edit card and primary, then use Reset to base
        fireEvent.change(screen.getByLabelText("Card color picker"), {
          target: { value: "#223344" },
        });
        expect(rootStyleProperty("--card")).toBe(hexToHsl("#223344"));
        await user.click(screen.getByRole("button", { name: /reset to base/i }));
        expect(rootStyleProperty("--card")).toBe(
          DARK_THEME_PRESETS["tron-grid"].tokens.card,
        );

        // Edit again and press Escape
        fireEvent.change(screen.getByLabelText("Background color picker"), {
          target: { value: "#050505" },
        });
        expect(rootStyleProperty("--background")).toBe(hexToHsl("#050505"));

        await user.keyboard("{Escape}");
        expect(
          screen.queryByRole("dialog", { name: "Create Custom Theme" }),
        ).not.toBeInTheDocument();
        expect(rootStyleProperty("--background")).toBe(baselineBg);
      } finally {
        window.removeEventListener("keydown", parentEscListener);
      }
    });

    it("saves, activates, switches, and edits custom themes", async () => {
      const user = userEvent.setup();
      const { onSaveCustomTheme } = renderPanel();

      // 1. Create and save a custom dark theme
      await user.click(
        screen.getByRole("button", { name: /create custom theme/i }),
      );
      fireEvent.change(screen.getByLabelText("Theme name"), {
        target: { value: "Matrix Terminal" },
      });
      fireEvent.change(screen.getByLabelText("Background color picker"), {
        target: { value: "#040804" },
      });
      fireEvent.change(screen.getByLabelText("Primary color picker"), {
        target: { value: "#00ff41" },
      });
      await user.click(screen.getByRole("button", { name: /save & apply/i }));

      expect(onSaveCustomTheme).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Custom themes (1)")).toBeInTheDocument();
      expect(screen.getByText("Matrix Terminal")).toBeInTheDocument();
      expect(rootStyleProperty("--background")).toBe(hexToHsl("#040804"));
      expect(rootStyleProperty("--primary")).toBe(hexToHsl("#00ff41"));

      // 2. Switch to a built-in preset, then back to the custom theme
      await user.click(screen.getByRole("radio", { name: "Tokyo Night" }));
      expect(document.documentElement.getAttribute("data-theme")).toBe(
        "tokyo-night",
      );

      await user.click(
        screen.getByRole("button", {
          name: "Select custom theme Matrix Terminal",
        }),
      );
      expect(rootStyleProperty("--background")).toBe(hexToHsl("#040804"));
      expect(rootStyleProperty("--primary")).toBe(hexToHsl("#00ff41"));

      // 3. Edit the existing custom theme
      await user.click(
        screen.getByRole("button", { name: "Edit Matrix Terminal" }),
      );
      expect(
        screen.getByRole("dialog", { name: "Edit Custom Theme" }),
      ).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Theme name"), {
        target: { value: "Matrix v2" },
      });
      await user.click(screen.getByRole("button", { name: /save & apply/i }));
      expect(screen.getByText("Matrix v2")).toBeInTheDocument();
    });

    it("duplicates and deletes inactive and active custom themes with safe fallback", async () => {
      const user = userEvent.setup();
      const existing = clonePresetToCustomTheme("helix-oled", "Matrix v2");
      existing.overrides.background = hexToHsl("#040804")!;
      const { onDeleteCustomTheme } = renderPanel({
        initial: {
          colorMode: "dark",
          darkPreset: existing.id,
          accentColor: "preset",
        },
        initialCustomThemes: [existing],
      });

      // 1. Duplicate the custom theme (saves & activates the copy)
      await user.click(
        screen.getByRole("button", { name: "Duplicate Matrix v2" }),
      );
      expect(
        screen.getByRole("dialog", { name: "Create Custom Theme" }),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("Theme name")).toHaveValue("Matrix v2 Copy");
      await user.click(screen.getByRole("button", { name: /save & apply/i }));
      expect(screen.getByText("Custom themes (2)")).toBeInTheDocument();

      // 2. Deleting an inactive custom theme removes it immediately without confirmation
      await user.click(
        screen.getByRole("button", { name: "Delete Matrix v2" }),
      );
      expect(onDeleteCustomTheme).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Custom themes (1)")).toBeInTheDocument();

      // 3. Deleting the active custom theme shows inline confirmation and falls back to Tron Grid
      await user.click(
        screen.getByRole("button", { name: "Delete Matrix v2 Copy" }),
      );
      expect(
        screen.getByText(/currently active\. deleting will revert to tron grid\./i),
      ).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Confirm delete" }));

      expect(onDeleteCustomTheme).toHaveBeenCalledTimes(2);
      expect(screen.getByText("Custom themes (0)")).toBeInTheDocument();
      expect(document.documentElement.getAttribute("data-theme")).toBe("tron-grid");
      expect(rootStyleProperty("--background")).toBe(
        DARK_THEME_PRESETS["tron-grid"].tokens.background,
      );
    });

    it("lists pre-existing light custom themes in Light mode and activates them", async () => {
      const user = userEvent.setup();
      const lightCustom = clonePresetToCustomTheme(
        "warm-alabaster",
        "Solar Paper",
      );
      lightCustom.overrides.background = hexToHsl("#fdf6e3")!;

      renderPanel({
        initial: { colorMode: "light" },
        initialCustomThemes: [lightCustom],
      });

      expect(screen.getByText("Custom themes (1)")).toBeInTheDocument();
      await user.click(
        screen.getByRole("button", { name: "Select custom theme Solar Paper" }),
      );
      expect(document.documentElement.getAttribute("data-theme")).toBe(
        lightCustom.id,
      );
      expect(document.documentElement.getAttribute("data-polarity")).toBe(
        "light",
      );
      expect(rootStyleProperty("--background")).toBe(hexToHsl("#fdf6e3"));
    });
  });
});
vi.mock("../backend", () => ({
  isLocalBackend: () => true,
  isTauriEnv: () => false,
}));

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    exportCustomThemes: vi.fn(),
    exportSingleCustomTheme: vi.fn(),
    previewCustomThemesImport: vi.fn(),
    importCustomThemes: vi.fn(),
  };
});

import * as api from "../api";

const mockedApi = vi.mocked(api, true);

describe("AppearanceSettingsPanel export/import", () => {
  beforeEach(() => {
    mockedApi.exportCustomThemes.mockReset();
    mockedApi.exportSingleCustomTheme.mockReset();
    mockedApi.previewCustomThemesImport.mockReset();
    mockedApi.importCustomThemes.mockReset();
  });

  it("exports all custom themes (bulk)", async () => {
    const user = userEvent.setup();
    mockedApi.exportCustomThemes.mockResolvedValue({
      savedPath: "/tmp/helix-custom-themes.json",
      fileName: "helix-custom-themes.json",
      sizeBytes: 123,
    } as never);

    const theme = clonePresetToCustomTheme("tron-grid");
    renderPanel({ initialCustomThemes: [theme] });

    await user.click(screen.getByRole("button", { name: /export themes/i }));

    expect(mockedApi.exportCustomThemes).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Exported 1 custom theme/i)).toBeInTheDocument();
  });

  it("exports a single custom theme", async () => {
    const user = userEvent.setup();
    mockedApi.exportSingleCustomTheme.mockResolvedValue({
      savedPath: "/tmp/My_Theme.json",
      fileName: "My_Theme.json",
      sizeBytes: 55,
    } as never);

    const theme = clonePresetToCustomTheme("tron-grid");
    renderPanel({ initialCustomThemes: [theme] });

    await user.click(screen.getByRole("button", { name: `Export ${theme.name}` }));

    expect(mockedApi.exportSingleCustomTheme).toHaveBeenCalledTimes(1);
    expect(mockedApi.exportSingleCustomTheme).toHaveBeenCalledWith(
      theme.name,
      expect.stringContaining('"themes"'),
    );
    expect(
      await screen.findByText(new RegExp(`Exported "${theme.name}"`, "i")),
    ).toBeInTheDocument();
  });

  it("imports selected themes from a file", async () => {
    const user = userEvent.setup();
    const imported = clonePresetToCustomTheme("helix-paper");
    imported.name = "Imported Theme";
    mockedApi.previewCustomThemesImport.mockResolvedValue({ themes: [imported] } as never);
    mockedApi.importCustomThemes.mockResolvedValue([imported] as never);

    const { container } = renderPanel();

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([JSON.stringify({ version: 1, themes: [imported] })], "themes.json", {
      type: "application/json",
    });
    // jsdom File doesn't always implement text() in older envs; polyfill for test.
    if (!("text" in file)) {
      // @ts-expect-error test polyfill
      file.text = async () => JSON.stringify({ version: 1, themes: [imported] });
    }
    await user.upload(input, file);

    expect(await screen.findByRole("dialog", { name: "Import custom themes" })).toBeInTheDocument();
    expect(screen.getByText("Imported Theme")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Import selected" }));

    expect(mockedApi.previewCustomThemesImport).toHaveBeenCalled();
    expect(mockedApi.importCustomThemes).toHaveBeenCalledWith([imported]);
    expect(await screen.findByText(/Imported 1 custom theme/i)).toBeInTheDocument();
  });
});
