import {
  DARK_THEME_PRESETS,
  LIGHT_THEME_PRESETS,
  getLastResolvedTheme,
  hslToHex,
  type ThemeTokens,
} from "../themes";

type MermaidApi = (typeof import("mermaid"))["default"];

let mermaidPromise: Promise<MermaidApi> | null = null;
let lastInitializedKey: string | null = null;
let renderCounter = 0;

const MAX_SVG_CACHE_ENTRIES = 60;
const renderedSvgCache = new Map<string, string>();

export interface MermaidThemeVars {
  darkMode: boolean;
  background: string;
  mainBkg: string;
  primaryColor: string;
  primaryTextColor: string;
  primaryBorderColor: string;
  secondaryColor: string;
  secondaryTextColor: string;
  secondaryBorderColor: string;
  tertiaryColor: string;
  tertiaryTextColor: string;
  tertiaryBorderColor: string;
  lineColor: string;
  textColor: string;
  nodeBorder: string;
  clusterBkg: string;
  clusterBorder: string;
  titleColor: string;
  edgeLabelBackground: string;
  actorBkg: string;
  actorBorder: string;
  actorTextColor: string;
  actorLineColor: string;
  signalColor: string;
  signalTextColor: string;
  labelBoxBkgColor: string;
  labelBoxBorderColor: string;
  labelTextColor: string;
  noteBkgColor: string;
  noteTextColor: string;
  noteBorderColor: string;
  fontFamily: string;
}

function tokenHex(tokens: ThemeTokens, key: keyof ThemeTokens, fallback: string): string {
  return hslToHex(tokens[key]) ?? fallback;
}

/**
 * Derive Mermaid `themeVariables` from Helix's active dark/light/custom theme
 * (including accent overrides). Uses hex colors so Mermaid's internal color
 * manipulation (darken/lighten) works reliably across all themes.
 */
export function buildMermaidThemeVariables(): MermaidThemeVars {
  const resolved = getLastResolvedTheme();
  const isDark = resolved
    ? resolved.polarity === "dark"
    : typeof document === "undefined" ||
      document.documentElement.classList.contains("dark");

  const preset =
    resolved?.preset ??
    (isDark
      ? DARK_THEME_PRESETS["tron-grid"]
      : LIGHT_THEME_PRESETS["helix-paper"]);
  const t = preset.tokens;

  const primaryHsl = resolved?.accent?.primary ?? t.primary;
  const primaryFgHsl = resolved?.accent?.primaryForeground ?? t["primary-foreground"];

  const bg = tokenHex(t, "card", isDark ? "#0f172a" : "#ffffff");
  const fg = tokenHex(t, "foreground", isDark ? "#e2e8f0" : "#0f172a");
  const muted = tokenHex(t, "muted", isDark ? "#1e293b" : "#f1f5f9");
  const mutedFg = tokenHex(t, "muted-foreground", isDark ? "#94a3b8" : "#64748b");
  const secondary = tokenHex(t, "secondary", isDark ? "#1e293b" : "#f1f5f9");
  const secondaryFg = tokenHex(t, "secondary-foreground", fg);
  const accent = tokenHex(t, "accent", secondary);
  const border = tokenHex(t, "border", isDark ? "#334155" : "#cbd5e1");
  const codeBg = tokenHex(t, "code-bg", bg);
  const primary = hslToHex(primaryHsl) ?? (isDark ? "#38bdf8" : "#2563eb");
  const primaryFg = hslToHex(primaryFgHsl) ?? (isDark ? "#090d16" : "#ffffff");

  return {
    darkMode: isDark,
    background: bg,
    mainBkg: secondary,
    primaryColor: secondary,
    primaryTextColor: fg,
    primaryBorderColor: primary,
    secondaryColor: muted,
    secondaryTextColor: secondaryFg,
    secondaryBorderColor: border,
    tertiaryColor: accent,
    tertiaryTextColor: fg,
    tertiaryBorderColor: border,
    lineColor: mutedFg,
    textColor: fg,
    nodeBorder: primary,
    clusterBkg: codeBg,
    clusterBorder: border,
    titleColor: fg,
    edgeLabelBackground: bg,
    actorBkg: secondary,
    actorBorder: primary,
    actorTextColor: fg,
    actorLineColor: mutedFg,
    signalColor: fg,
    signalTextColor: fg,
    labelBoxBkgColor: muted,
    labelBoxBorderColor: border,
    labelTextColor: fg,
    noteBkgColor: accent,
    noteTextColor: fg,
    noteBorderColor: primaryFg === bg ? border : primary,
    fontFamily:
      'Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  };
}

async function loadMermaid(): Promise<MermaidApi> {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid")
      .then((mod) => mod.default ?? (mod as unknown as MermaidApi))
      .catch((err) => {
        mermaidPromise = null;
        throw err;
      });
  }
  return mermaidPromise;
}

export function getCachedMermaidSvg(
  source: string,
  themeRevision: number,
): string | null {
  return renderedSvgCache.get(`${themeRevision}:${source.trim()}`) ?? null;
}

/**
 * Lazy-load Mermaid, sync with the active Helix theme, and render SVG output.
 * Cleans up any stray error elements Mermaid may attach to `document.body`.
 */
export async function renderMermaidDiagram(
  source: string,
  themeRevision: number,
): Promise<string> {
  const trimmed = source.trim();
  if (!trimmed) {
    throw new Error("Empty Mermaid diagram");
  }

  const cacheKey = `${themeRevision}:${trimmed}`;
  const cached = renderedSvgCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const mermaid = await loadMermaid();
  const themeVariables = buildMermaidThemeVariables();
  const initKey = `${themeRevision}:${JSON.stringify(themeVariables)}`;

  if (lastInitializedKey !== initKey) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      theme: "base",
      themeVariables,
    });
    lastInitializedKey = initKey;
  }

  const renderId = `helix-mermaid-${++renderCounter}`;
  try {
    const result = await mermaid.render(renderId, trimmed);
    const svg = typeof result === "string" ? result : result.svg;
    if (!svg || !svg.includes("<svg")) {
      throw new Error("Mermaid did not produce an SVG diagram");
    }

    if (renderedSvgCache.size >= MAX_SVG_CACHE_ENTRIES) {
      const oldestKey = renderedSvgCache.keys().next().value;
      if (oldestKey !== undefined) {
        renderedSvgCache.delete(oldestKey);
      }
    }
    renderedSvgCache.set(cacheKey, svg);
    return svg;
  } catch (err) {
    if (typeof document !== "undefined") {
      document.getElementById(renderId)?.remove();
      document.getElementById(`d${renderId}`)?.remove();
    }
    const message =
      err instanceof Error ? err.message : String(err ?? "Invalid Mermaid syntax");
    throw new Error(message.trim() || "Invalid Mermaid syntax");
  }
}

/**
 * If the markdown ends inside an unclosed ```mermaid (or ~~~mermaid) fenced
 * block (for example while a response is still streaming), return the trimmed
 * source of that incomplete block; otherwise return null.
 */
export function getUnclosedMermaidSource(markdown: string): string | null {
  const lines = markdown.split(/\r?\n/);
  let openFenceChar: string | null = null;
  let openFenceLen = 0;
  let openLang = "";
  let bodyLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!openFenceChar) {
      const openMatch = trimmed.match(/^(`{3,}|~{3,})\s*([^\s`~]*)/);
      if (openMatch) {
        openFenceChar = openMatch[1][0];
        openFenceLen = openMatch[1].length;
        openLang = (openMatch[2] ?? "").toLowerCase();
        bodyLines = [];
      }
    } else {
      const closeRe = new RegExp(`^${openFenceChar}{${openFenceLen},}$`);
      if (closeRe.test(trimmed)) {
        openFenceChar = null;
        openFenceLen = 0;
        openLang = "";
        bodyLines = [];
      } else {
        bodyLines.push(line);
      }
    }
  }

  if (openFenceChar && openLang === "mermaid") {
    return bodyLines.join("\n").trim();
  }
  return null;
}

export function clearMermaidCacheForTest(): void {
  renderedSvgCache.clear();
  lastInitializedKey = null;
  mermaidPromise = null;
}
