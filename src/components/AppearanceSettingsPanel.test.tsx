import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect, useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AppearanceSettingsPanel from "./AppearanceSettingsPanel";
import {
  ACCENT_COLOR_PRESETS,
  applyThemeToDocument,
  CORNER_RADIUS_IDS,
  CORNER_RADIUS_PRESETS,
  DARK_PRESET_IDS,
  DARK_THEME_PRESETS,
  DEFAULT_APPEARANCE,
  FONT_SIZE_SCALE_IDS,
  hexToHsl,
  LIGHT_PRESET_IDS,
  LIGHT_THEME_PRESETS,
  type AppearanceSettings,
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
  systemPrefersDark?: boolean;
}

/**
 * Mirrors the App wiring: panel patches flow into state and are applied to
 * the live document, so DOM assertions verify real end-to-end theming.
 */
function renderPanel({
  initial = {},
  systemPrefersDark = true,
}: RenderPanelOptions = {}) {
  const onUpdateAppearance = vi.fn();
  function Harness() {
    const [appearance, setAppearance] = useState<AppearanceSettings>({
      ...DEFAULT_APPEARANCE,
      ...initial,
    });
    useEffect(() => {
      applyThemeToDocument(appearance, { prefersDark: systemPrefersDark });
    }, [appearance, systemPrefersDark]);
    return (
      <AppearanceSettingsPanel
        appearance={appearance}
        systemPrefersDark={systemPrefersDark}
        onUpdateAppearance={(patch) => {
          onUpdateAppearance(patch);
          setAppearance((prev) => ({ ...prev, ...patch }));
        }}
      />
    );
  }
  const utils = render(<Harness />);
  return { ...utils, onUpdateAppearance };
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
    ).toHaveLength(6);
    expect(screen.getByRole("radio", { name: "Helix OLED" })).toHaveAttribute(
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
        name: "Default",
      }),
    ).toHaveAttribute("aria-checked", "true");

    // Defaults are live on the document too
    expect(document.documentElement.getAttribute("data-theme")).toBe(
      "helix-oled",
    );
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
          DARK_THEME_PRESETS["helix-oled"].tokens.primary,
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

    // Back to dark, then preset grid: helix-oled -> ArrowRight -> midnight-slate
    await user.click(screen.getByRole("radio", { name: "Dark" }));
    screen.getByRole("radio", { name: "Helix OLED" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(document.documentElement.getAttribute("data-theme")).toBe(
      "midnight-slate",
    );
    expect(document.activeElement).toBe(
      screen.getByRole("radio", { name: "Midnight Slate" }),
    );

    // Accents: Theme default -> ArrowRight selects Cobalt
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

    // Corner radius: Default -> ArrowRight selects Rounded
    const radiusGroup = radioGroup("Corner radius");
    within(radiusGroup)
      .getByRole("radio", { name: "Default" })
      .focus();
    await user.keyboard("{ArrowRight}");
    expect(rootStyleProperty("--radius")).toBe("0.75rem");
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

    const card = screen.getByRole("radio", { name: "Nord" });
    expect(card.className).toContain("focus-visible:ring-2");
    expect(card.className).toContain("hover:border-primary/40");

    const swatch = screen.getByRole("radio", { name: "Violet" });
    expect(swatch.className).toContain("focus-visible:ring-2");
  });
});