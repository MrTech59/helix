import {
  type ComponentType,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import {
  ACCENT_COLOR_PRESETS,
  CORNER_RADIUS_IDS,
  CORNER_RADIUS_PRESETS,
  DARK_PRESET_IDS,
  DARK_THEME_PRESETS,
  FONT_SIZE_SCALE_IDS,
  FONT_SIZE_SCALES,
  isDarkPresetId,
  isLightPresetId,
  isValidHexColor,
  LIGHT_PRESET_IDS,
  LIGHT_THEME_PRESETS,
  resolveActivePreset,
  resolvePolarity,
  type AccentColorId,
  type AppearanceSettings,
  type CornerRadiusPreset,
  type DarkThemePresetId,
  type FontSizeScale,
  type ColorMode,
  type LightThemePresetId,
  type ThemePolarity,
  type ThemePreset,
} from "../themes";
import { cn } from "../lib/utils";
import { Input } from "./ui/input";

interface AppearanceSettingsPanelProps {
  appearance: AppearanceSettings;
  systemPrefersDark: boolean;
  onUpdateAppearance: (patch: Partial<AppearanceSettings>) => void;
}

interface SegmentOption<T extends string> {
  id: T;
  label: string;
  icon?: ComponentType<{ className?: string }>;
  title?: string;
}

const FONT_SIZE_LABELS: Record<FontSizeScale, string> = {
  compact: "Compact",
  default: "Default",
  comfortable: "Comfortable",
  large: "Large",
};

const CORNER_RADIUS_LABELS: Record<CornerRadiusPreset, string> = {
  sharp: "Sharp",
  default: "Default",
  rounded: "Rounded",
};

const COLOR_MODE_OPTIONS: SegmentOption<ColorMode>[] = [
  { id: "system", label: "System", icon: Monitor },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "light", label: "Light", icon: Sun },
];

/** Roving-tabindex arrow navigation shared by every radiogroup in the panel. */
function navigateRadioGroup(
  event: KeyboardEvent,
  length: number,
  selectedIndex: number,
  onMove: (index: number) => void,
): void {
  let next = -1;
  if (event.key === "ArrowRight" || event.key === "ArrowDown") {
    next = (selectedIndex + 1) % length;
  } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
    next = (selectedIndex - 1 + length) % length;
  } else if (event.key === "Home") {
    next = 0;
  } else if (event.key === "End") {
    next = length - 1;
  }
  if (next < 0) return;
  event.preventDefault();
  onMove(next);
}

interface SegmentedRadiogroupProps<T extends string> {
  ariaLabel: string;
  value: T;
  options: SegmentOption<T>[];
  onChange: (id: T) => void;
}

/**
 * Segmented radiogroup (Color mode / Font size / Corner radius). Every
 * segment keeps identical box metrics (same height, padding, 1px border) so
 * selecting one never shifts layout; selection is signalled by color plus
 * `aria-checked`.
 */
function SegmentedRadiogroup<T extends string>({
  ariaLabel,
  value,
  options,
  onChange,
}: SegmentedRadiogroupProps<T>) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.id === value),
  );

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={(event) =>
        navigateRadioGroup(event, options.length, selectedIndex, (index) => {
          onChange(options[index].id);
          buttonRefs.current[index]?.focus();
        })
      }
      className="inline-flex items-center gap-0.5 rounded-md border border-border bg-muted/40 p-0.5"
    >
      {options.map((option, index) => {
        const selected = option.id === value;
        const Icon = option.icon;
        return (
          <button
            key={option.id}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            title={option.title}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.id)}
            className={cn(
              "flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded border px-2.5 text-xs font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "border-primary bg-primary/10 text-primary"
                : "border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground",
            )}
          >
            {Icon ? (
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : null}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

interface ThemePresetRadiogroupProps {
  presets: ThemePreset[];
  selectedId: string;
  onSelect: (preset: ThemePreset) => void;
}

/**
 * Visual preset cards. Each card previews its OWN palette via inline styles
 * (independent of the currently active theme) and reserves the checkmark
 * badge slot with `invisible` so selection never shifts the label.
 */
function ThemePresetRadiogroup({
  presets,
  selectedId,
  onSelect,
}: ThemePresetRadiogroupProps) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(
    0,
    presets.findIndex((preset) => preset.id === selectedId),
  );

  return (
    <div
      role="radiogroup"
      aria-label="Theme preset"
      onKeyDown={(event) =>
        navigateRadioGroup(event, presets.length, selectedIndex, (index) => {
          onSelect(presets[index]);
          buttonRefs.current[index]?.focus();
        })
      }
      className="grid grid-cols-2 gap-2 sm:grid-cols-3"
    >
      {presets.map((preset, index) => {
        const selected = preset.id === selectedId;
        return (
          <button
            key={preset.id}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={preset.label}
            title={preset.description}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(preset)}
            className={cn(
              "flex cursor-pointer flex-col gap-1.5 rounded-md border p-1.5 text-left transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "border-primary bg-primary/5 ring-1 ring-primary/40"
                : "border-border hover:border-primary/40 hover:bg-accent/40",
            )}
          >
            <span
              aria-hidden="true"
              className="flex h-6 w-full items-center gap-1 rounded-sm border px-1.5"
              style={{
                background: `hsl(${preset.tokens.background})`,
                borderColor: `hsl(${preset.tokens.border})`,
              }}
            >
              <span
                className="h-3 w-8 rounded-sm"
                style={{ background: `hsl(${preset.tokens.card})` }}
              />
              <span
                className="ml-auto h-2.5 w-2.5 rounded-full"
                style={{ background: `hsl(${preset.tokens.primary})` }}
              />
            </span>
            <span className="flex w-full items-center gap-1">
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                {preset.label}
              </span>
              <span
                className={cn(
                  "flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground",
                  !selected && "invisible",
                )}
              >
                <Check className="h-2.5 w-2.5" aria-hidden="true" />
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

interface AccentSwatchRadiogroupProps {
  appearance: AppearanceSettings;
  systemPrefersDark: boolean;
  onSelect: (id: AccentColorId) => void;
}

function AccentSwatchRadiogroup({
  appearance,
  systemPrefersDark,
  onSelect,
}: AccentSwatchRadiogroupProps) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(
    0,
    ACCENT_COLOR_PRESETS.findIndex(
      (accent) => accent.id === appearance.accentColor,
    ),
  );
  const nativePrimary = `hsl(${resolveActivePreset(appearance, systemPrefersDark).tokens.primary})`;

  return (
    <div
      role="radiogroup"
      aria-label="Accent color"
      onKeyDown={(event) =>
        navigateRadioGroup(
          event,
          ACCENT_COLOR_PRESETS.length,
          selectedIndex,
          (index) => {
            onSelect(ACCENT_COLOR_PRESETS[index].id);
            buttonRefs.current[index]?.focus();
          },
        )
      }
      className="flex flex-wrap items-center gap-2"
    >
      {ACCENT_COLOR_PRESETS.map((accent, index) => {
        const selected = accent.id === appearance.accentColor;
        const background =
          accent.id === "preset"
            ? nativePrimary
            : accent.id === "custom"
              ? "conic-gradient(from 210deg, #f43f5e, #f59e0b, #10b981, #06b6d4, #8b5cf6, #f43f5e)"
              : accent.swatch;
        return (
          <button
            key={accent.id}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={accent.label}
            title={accent.label}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(accent.id)}
            className={cn(
              "h-6 w-6 shrink-0 cursor-pointer rounded-full border border-border/60 transition-shadow",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              selected &&
                "ring-2 ring-primary ring-offset-2 ring-offset-background",
            )}
            style={{ background }}
          />
        );
      })}
    </div>
  );
}

/**
 * Settings → Appearance panel: color mode, theme presets, accent color, font
 * size, and corner radius. All changes flow through `onUpdateAppearance`;
 * the host (App) applies them to the document, so previews here rely on
 * live CSS variables and never duplicate theme state.
 */
export default function AppearanceSettingsPanel({
  appearance,
  systemPrefersDark,
  onUpdateAppearance,
}: AppearanceSettingsPanelProps) {
  const resolvedPolarity = resolvePolarity(appearance, systemPrefersDark);
  const [polarityChoice, setPolarityChoice] = useState<ThemePolarity | null>(
    null,
  );
  useEffect(() => {
    setPolarityChoice(null);
  }, [appearance.colorMode]);
  const visiblePolarity =
    appearance.colorMode === "system"
      ? (polarityChoice ?? resolvedPolarity)
      : resolvedPolarity;

  const [hexDraft, setHexDraft] = useState(appearance.customAccentHex);
  useEffect(() => {
    setHexDraft(appearance.customAccentHex);
  }, [appearance.customAccentHex]);
  const hexValid = isValidHexColor(hexDraft);
  const colorInputValue = hexValid
    ? hexDraft
    : isValidHexColor(appearance.customAccentHex)
      ? appearance.customAccentHex
      : "#3b82f6";

  const applyCustomHex = (value: string) => {
    setHexDraft(value);
    if (isValidHexColor(value)) {
      onUpdateAppearance({ customAccentHex: value });
    }
  };

  const commitDarkPreset = (id: DarkThemePresetId) => {
    onUpdateAppearance(
      appearance.colorMode === "system"
        ? { colorMode: "dark", darkPreset: id }
        : { darkPreset: id },
    );
  };
  const commitLightPreset = (id: LightThemePresetId) => {
    onUpdateAppearance(
      appearance.colorMode === "system"
        ? { colorMode: "light", lightPreset: id }
        : { lightPreset: id },
    );
  };

  const handlePresetSelect = (preset: ThemePreset) => {
    if (isDarkPresetId(preset.id)) commitDarkPreset(preset.id);
    else if (isLightPresetId(preset.id)) commitLightPreset(preset.id);
  };

  return (
    <div className="space-y-3">
      {/* 1. Header + live mini preview (paints live CSS variables) */}
      <div className="space-y-2.5">
        <div>
          <h3 className="text-sm font-semibold">Appearance</h3>
          <p className="text-xs text-muted-foreground">
            Customize color mode, theme palette, accent color, and interface
            scale.
          </p>
        </div>
        <div
          aria-hidden="true"
          className="flex h-[68px] overflow-hidden rounded-md border border-border bg-background"
        >
          <div className="flex w-16 shrink-0 flex-col gap-1.5 border-r border-border bg-card p-2">
            <span className="h-1.5 w-full rounded-sm bg-muted-foreground/20" />
            <span className="h-1.5 w-3/4 rounded-sm bg-muted-foreground/20" />
            <span className="h-1.5 w-full rounded-sm border-l-2 border-primary bg-primary/15" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 p-2.5">
            <span className="ml-auto h-2.5 w-2/3 rounded-md rounded-br-sm bg-secondary" />
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-1/2 rounded-sm bg-muted" />
              <span className="h-2 w-10 rounded-sm border border-[hsl(var(--code-border))] bg-[hsl(var(--code-bg))]" />
            </span>
            <span className="h-4 w-16 rounded-full bg-primary" />
          </div>
        </div>
      </div>

      {/* 2. Color mode */}
      <section className="space-y-2 border-t border-border/60 pt-3">
        <div>
          <p className="text-xs font-medium text-foreground">Color mode</p>
          <p className="text-[11px] text-muted-foreground">
            Follow your OS setting or lock Helix to Dark or Light.
          </p>
        </div>
        <SegmentedRadiogroup
          ariaLabel="Color mode"
          value={appearance.colorMode}
          options={COLOR_MODE_OPTIONS}
          onChange={(colorMode) => onUpdateAppearance({ colorMode })}
        />
        <div className="h-4">
          {appearance.colorMode === "system" && (
            <p className="text-[11px] text-muted-foreground">
              Currently using {resolvedPolarity === "dark" ? "Dark" : "Light"}{" "}
              (matches system)
            </p>
          )}
        </div>
      </section>

      {/* 3. Theme preset (progressive disclosure: active polarity only) */}
      <section className="space-y-2 border-t border-border/60 pt-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-foreground">Theme</p>
          {appearance.colorMode === "system" && (
            <PolarityPillSwitch
              value={visiblePolarity}
              onChange={setPolarityChoice}
            />
          )}
        </div>
        {visiblePolarity === "dark" ? (
          <ThemePresetRadiogroup
            presets={DARK_PRESET_IDS.map((id) => DARK_THEME_PRESETS[id])}
            selectedId={appearance.darkPreset}
            onSelect={handlePresetSelect}
          />
        ) : (
          <ThemePresetRadiogroup
            presets={LIGHT_PRESET_IDS.map((id) => LIGHT_THEME_PRESETS[id])}
            selectedId={appearance.lightPreset}
            onSelect={handlePresetSelect}
          />
        )}
      </section>

      {/* 4. Accent color */}
      <section className="space-y-2 border-t border-border/60 pt-3">
        <div>
          <p className="text-xs font-medium text-foreground">Accent color</p>
          <p className="text-[11px] text-muted-foreground">
            Highlights active tabs, buttons, and focus rings.
          </p>
        </div>
        <AccentSwatchRadiogroup
          appearance={appearance}
          systemPrefersDark={systemPrefersDark}
          onSelect={(accentColor) => onUpdateAppearance({ accentColor })}
        />
        {appearance.accentColor === "custom" && (
          <div className="space-y-1 pt-1">
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Pick custom accent color"
                value={colorInputValue}
                onChange={(event) => applyCustomHex(event.target.value)}
                className="h-8 w-10 shrink-0 cursor-pointer rounded-md border border-border bg-background p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <Input
                aria-label="Custom accent hex"
                value={hexDraft}
                onChange={(event) => applyCustomHex(event.target.value)}
                placeholder="#3b82f6"
                spellCheck={false}
                autoComplete="off"
                className="h-8 w-32 font-mono text-xs"
              />
            </div>
            <div className="h-4">
              {!hexValid && (
                <p className="text-[11px] text-destructive">
                  Enter a 6-digit hex color (e.g. #3b82f6)
                </p>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 5. Interface scale & shape */}
      <section className="space-y-2.5 border-t border-border/60 pt-3">
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-foreground">Font size</p>
          <SegmentedRadiogroup
            ariaLabel="Font size"
            value={appearance.fontSize}
            options={FONT_SIZE_SCALE_IDS.map((id) => ({
              id,
              label: FONT_SIZE_LABELS[id],
              title: `Root font size ${FONT_SIZE_SCALES[id]}`,
            }))}
            onChange={(fontSize) => onUpdateAppearance({ fontSize })}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-foreground">Corner radius</p>
          <SegmentedRadiogroup
            ariaLabel="Corner radius"
            value={appearance.cornerRadius}
            options={CORNER_RADIUS_IDS.map((id) => ({
              id,
              label: CORNER_RADIUS_LABELS[id],
              title: `Corner radius ${CORNER_RADIUS_PRESETS[id]}`,
            }))}
            onChange={(cornerRadius) => onUpdateAppearance({ cornerRadius })}
          />
        </div>
      </section>
    </div>
  );
}

interface PolarityPillSwitchProps {
  value: ThemePolarity;
  onChange: (value: ThemePolarity) => void;
}

/** Dark/Light preset filter shown in System mode (keeps cards to 5–6). */
function PolarityPillSwitch({ value, onChange }: PolarityPillSwitchProps) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const options: ThemePolarity[] = ["dark", "light"];
  const selectedIndex = options.indexOf(value);

  return (
    <div
      role="radiogroup"
      aria-label="Theme polarity"
      onKeyDown={(event) =>
        navigateRadioGroup(event, options.length, selectedIndex, (index) => {
          onChange(options[index]);
          buttonRefs.current[index]?.focus();
        })
      }
      className="inline-flex items-center gap-0.5 rounded-full border border-border bg-muted/40 p-0.5"
    >
      {options.map((polarity, index) => {
        const selected = polarity === value;
        return (
          <button
            key={polarity}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(polarity)}
            className={cn(
              "h-6 cursor-pointer rounded-full border px-2.5 text-[11px] font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "border-primary bg-primary/10 text-primary"
                : "border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground",
            )}
          >
            {polarity === "dark" ? "Dark theme" : "Light theme"}
          </button>
        );
      })}
    </div>
  );
}