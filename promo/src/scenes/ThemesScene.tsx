import React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  FolderGit2,
  Palette,
  Send,
  Sparkles,
  Terminal,
  Wand2,
} from "lucide-react";
import {
  ACT_TIMING,
  BRAND,
  HELIX_THEMES,
  PromoThemeId,
  PromoThemePreset,
  PromoThemeTokens,
  getBeatImpulse,
  hsl,
} from "../design/tokens";
import { FONTS } from "../design/fonts";
import { HelixLogo } from "../components/HelixLogo";
import {
  BadgePill,
  BeatFlash,
  KineticHeadline,
  SceneContainer,
  SceneFade,
  useBeatPulse,
  useLayoutMode,
} from "../components/SharedMotion";

export interface ThemesSceneProps {
  /** Optional override for scene duration (defaults to Act 5 = 360 frames). */
  durationInFrames?: number;
}

const BUILTIN_SEQUENCE: readonly PromoThemeId[] = [
  "helix-oled",
  "tokyo-night",
  "catppuccin-mocha",
  "nord",
  "helix-paper",
];

/** Frame at which each built-in theme begins (aligned to 15-frame beats). */
const THEME_STEP_FRAMES = 30; // 2 beats (1.0s) per built-in theme
const MODAL_OPEN_FRAME = 165; // Beat 11
const PROMPT_TYPE_START = 180; // Beat 12
const PROMPT_TYPE_END = 242;
const GENERATE_CLICK_FRAME = 248;
const SWEEP_START_FRAME = 255; // Beat 17
const SWEEP_END_FRAME = 272;
const MODAL_CLOSE_FRAME = 270; // Beat 18

const VIBE_PROMPT =
  "Cyberpunk neon glass — obsidian blur, electric magenta & cyan glow";

const VIBE_TAGS = [
  { label: "backdrop-blur: 20px", color: "#00f0ff" },
  { label: "magenta #f43ff0", color: "#f43ff0" },
  { label: "surface: 58% glass", color: "#a855f7" },
] as const;

interface HslParts {
  h: number;
  s: number;
  l: number;
}

const parseHsl = (triplet: string): HslParts => {
  const parts = triplet.trim().split(/\s+/);
  return {
    h: parseFloat(parts[0] ?? "0"),
    s: parseFloat((parts[1] ?? "0").replace("%", "")),
    l: parseFloat((parts[2] ?? "0").replace("%", "")),
  };
};

const lerpHslTriplet = (from: string, to: string, t: number): string => {
  if (t <= 0) return from;
  if (t >= 1) return to;
  const a = parseHsl(from);
  const b = parseHsl(to);
  // Shortest-path hue interpolation
  let dh = b.h - a.h;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  const h = (a.h + dh * t + 360) % 360;
  const s = a.s + (b.s - a.s) * t;
  const l = a.l + (b.l - a.l) * t;
  return `${h.toFixed(1)} ${s.toFixed(1)}% ${l.toFixed(1)}%`;
};

const interpolateThemeTokens = (
  from: PromoThemeTokens,
  to: PromoThemeTokens,
  t: number,
): PromoThemeTokens => {
  if (t <= 0) return from;
  if (t >= 1) return to;
  const out = {} as PromoThemeTokens;
  (Object.keys(from) as Array<keyof PromoThemeTokens>).forEach((key) => {
    out[key] = lerpHslTriplet(from[key], to[key], t);
  });
  return out;
};

interface ActiveThemeState {
  activePreset: PromoThemePreset;
  tokens: PromoThemeTokens;
  isGlassActive: boolean;
  glassAmount: number;
  activeIndex: number; // 0..4 built-in, 5 = cyberpunk-neon-glass
}

const resolveActiveTheme = (frame: number): ActiveThemeState => {
  const transitionLen = 8;

  if (frame >= SWEEP_START_FRAME) {
    const t = interpolate(
      frame,
      [SWEEP_START_FRAME, SWEEP_END_FRAME],
      [0, 1],
      { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
    );
    const fromPreset = HELIX_THEMES["helix-paper"];
    const toPreset = HELIX_THEMES["cyberpunk-neon-glass"];
    return {
      activePreset: t >= 0.45 ? toPreset : fromPreset,
      tokens: interpolateThemeTokens(fromPreset.tokens, toPreset.tokens, t),
      isGlassActive: t > 0.25,
      glassAmount: t,
      activeIndex: t >= 0.45 ? 5 : 4,
    };
  }

  const rawIndex = Math.min(
    BUILTIN_SEQUENCE.length - 1,
    Math.floor(frame / THEME_STEP_FRAMES),
  );
  const currentId = BUILTIN_SEQUENCE[rawIndex];
  const currentPreset = HELIX_THEMES[currentId];

  if (rawIndex === 0) {
    return {
      activePreset: currentPreset,
      tokens: currentPreset.tokens,
      isGlassActive: false,
      glassAmount: 0,
      activeIndex: 0,
    };
  }

  const stepStart = rawIndex * THEME_STEP_FRAMES;
  const prevPreset = HELIX_THEMES[BUILTIN_SEQUENCE[rawIndex - 1]];
  const t = interpolate(frame, [stepStart, stepStart + transitionLen], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return {
    activePreset: currentPreset,
    tokens: interpolateThemeTokens(prevPreset.tokens, currentPreset.tokens, t),
    isGlassActive: false,
    glassAmount: 0,
    activeIndex: rawIndex,
  };
};

const WORKSPACE_PROJECTS = [
  { name: "helix-acp", branch: "main", active: true },
  { name: "acp-transport", branch: "feat/mux", active: false },
  { name: "mobile-pwa", branch: "qr-auth", active: false },
] as const;

export const ThemesScene: React.FC<ThemesSceneProps> = ({
  durationInFrames = ACT_TIMING.act5.duration,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { isVertical, safeX, safeY } = useLayoutMode();
  const { impulse } = useBeatPulse(5.5);

  const { activePreset, tokens, isGlassActive, glassAmount, activeIndex } =
    resolveActiveTheme(frame);

  // Workspace entrance spring
  const workspaceEntrance = spring({
    frame: Math.max(0, frame - 6),
    fps,
    config: { damping: 16, stiffness: 165, mass: 0.85 },
  });

  // AI Modal entrance & exit
  const modalOpenProgress = spring({
    frame: Math.max(0, frame - MODAL_OPEN_FRAME),
    fps,
    config: { damping: 16, stiffness: 200, mass: 0.75 },
  });
  const modalCloseProgress =
    frame >= MODAL_CLOSE_FRAME
      ? interpolate(frame, [MODAL_CLOSE_FRAME, MODAL_CLOSE_FRAME + 14], [1, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;
  const modalVisibility =
    frame >= MODAL_OPEN_FRAME ? modalOpenProgress * modalCloseProgress : 0;

  // Typewriter prompt calculation
  const typedCount = Math.floor(
    interpolate(
      frame,
      [PROMPT_TYPE_START, PROMPT_TYPE_END],
      [0, VIBE_PROMPT.length],
      { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
    ),
  );
  const visiblePrompt = VIBE_PROMPT.slice(0, typedCount);
  const cursorVisible = Math.floor(frame / 7) % 2 === 0;

  // Generate button press micro-scale
  const buttonPressed =
    frame >= GENERATE_CLICK_FRAME && frame < GENERATE_CLICK_FRAME + 7;

  // Diagonal neon sweep wave (0 -> 1 across viewport)
  const sweepProgress = interpolate(
    frame,
    [SWEEP_START_FRAME, SWEEP_END_FRAME],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const showSweep = frame >= SWEEP_START_FRAME && frame <= SWEEP_END_FRAME + 4;

  // Floating AI Glass telemetry pill after sweep
  const glassBadgeSpring = spring({
    frame: Math.max(0, frame - (MODAL_CLOSE_FRAME + 10)),
    fps,
    config: { damping: 15, stiffness: 190, mass: 0.75 },
  });

  const accentHex = activePreset.accentHex;
  const secondaryHex = activePreset.secondaryGlowHex ?? BRAND.cobaltStrong;

  // Surface opacity transitions smoothly when glassmorphism turns on
  const surfaceBg = isGlassActive
    ? hsl(tokens.background, 1 - glassAmount * 0.36)
    : hsl(tokens.background);
  const cardBg = isGlassActive
    ? hsl(tokens.card, 1 - glassAmount * 0.42)
    : hsl(tokens.card);
  const codeBg = isGlassActive
    ? hsl(tokens["code-bg"], 1 - glassAmount * 0.32)
    : hsl(tokens["code-bg"]);

  const pillItems: readonly { id: PromoThemeId; label: string; dot: string }[] = [
    ...BUILTIN_SEQUENCE.map((id) => ({
      id,
      label: HELIX_THEMES[id].label,
      dot: HELIX_THEMES[id].accentHex,
    })),
    {
      id: "cyberpunk-neon-glass",
      label: "AI Neon Glass",
      dot: HELIX_THEMES["cyberpunk-neon-glass"].accentHex,
    },
  ];

  const outerBg =
    glassAmount > 0.05
      ? `linear-gradient(145deg, #090314 0%, #120624 50%, #051320 100%)`
      : BRAND.bgDeep;

  return (
    <SceneFade durationInFrames={durationInFrames} fadeInFrames={8} fadeOutFrames={8}>
      <SceneContainer
        background={BRAND.bgDeep}
        accentColor={accentHex}
        secondaryColor={secondaryHex}
        gridOpacity={0.11 + glassAmount * 0.08}
        style={{ background: outerBg }}
      >
        {/* Cyberpunk neon ambient glass orbs that bloom behind the workspace in Part B */}
        {glassAmount > 0.01 && (
          <AbsoluteFill style={{ pointerEvents: "none", opacity: glassAmount }}>
            <div
              style={{
                position: "absolute",
                top: isVertical ? "18%" : "14%",
                left: isVertical ? "-12%" : "8%",
                width: isVertical ? 540 : 620,
                height: isVertical ? 540 : 620,
                borderRadius: "50%",
                background:
                  "radial-gradient(circle, rgba(244, 63, 240, 0.42) 0%, rgba(244, 63, 240, 0) 68%)",
                filter: "blur(36px)",
                transform: `scale(${1 + impulse * 0.06})`,
              }}
            />
            <div
              style={{
                position: "absolute",
                bottom: isVertical ? "12%" : "8%",
                right: isVertical ? "-10%" : "6%",
                width: isVertical ? 560 : 640,
                height: isVertical ? 560 : 640,
                borderRadius: "50%",
                background:
                  "radial-gradient(circle, rgba(0, 240, 255, 0.38) 0%, rgba(0, 240, 255, 0) 68%)",
                filter: "blur(36px)",
                transform: `scale(${1 + impulse * 0.05})`,
              }}
            />
          </AbsoluteFill>
        )}

        <AbsoluteFill
          style={{
            padding: `${safeY}px ${safeX}px`,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            gap: isVertical ? 28 : 22,
          }}
        >
          {/* Top Header */}
          <div
            style={{
              display: "flex",
              flexDirection: isVertical ? "column" : "row",
              alignItems: isVertical ? "center" : "flex-end",
              justifyContent: "space-between",
              gap: isVertical ? 18 : 24,
              flexShrink: 0,
            }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: isVertical ? "center" : "flex-start",
                gap: 12,
              }}
            >
              <BadgePill
                label={
                  isGlassActive
                    ? "AI THEME BUILDER · GLASSMORPHISM"
                    : "12 BUILT-IN THEMES + AI BUILDER"
                }
                accentColor={accentHex}
              />
              <KineticHeadline
                lines={
                  isVertical
                    ? ["Make it yours.", "Instant themes & AI vibes."]
                    : ["Instant themes. AI-generated vibes."]
                }
                accentLineIndex={isVertical ? 1 : 0}
                accentGradient={
                  isGlassActive
                    ? "linear-gradient(90deg, #f43ff0 0%, #00f0ff 100%)"
                    : `linear-gradient(90deg, ${BRAND.textPrimary} 0%, ${accentHex} 100%)`
                }
                fontSize={isVertical ? 50 : 54}
                align={isVertical ? "center" : "left"}
              />
            </div>

            {/* Active Theme HUD Readout */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 14,
                padding: "12px 18px",
                borderRadius: 14,
                backgroundColor: "rgba(10, 14, 26, 0.78)",
                border: `1px solid ${accentHex}66`,
                backdropFilter: "blur(14px)",
                boxShadow: `0 0 28px ${accentHex}26`,
                flexShrink: 0,
              }}
            >
              <Palette size={20} color={accentHex} />
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 11,
                    letterSpacing: "0.12em",
                    textTransform: "uppercase",
                    color: BRAND.textSecondary,
                  }}
                >
                  ACTIVE PRESET · {activePreset.polarity.toUpperCase()}
                </span>
                <span
                  style={{
                    fontFamily: FONTS.display,
                    fontSize: 19,
                    fontWeight: 700,
                    color: BRAND.textPrimary,
                  }}
                >
                  {activePreset.label}
                </span>
              </div>
              <div style={{ display: "flex", gap: 6, marginLeft: 6 }}>
                {[
                  hsl(tokens.background),
                  hsl(tokens.card),
                  hsl(tokens.primary),
                  hsl(tokens.border),
                ].map((swatch, idx) => (
                  <span
                    key={idx}
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: 999,
                      backgroundColor: swatch,
                      border: "1px solid rgba(255,255,255,0.28)",
                    }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Theme Switcher Pill Strip */}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: isVertical ? "center" : "flex-start",
              gap: isVertical ? 10 : 12,
              flexShrink: 0,
            }}
          >
            {pillItems.map((item, idx) => {
              const isSelected = activeIndex === idx;
              return (
                <div
                  key={item.id}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    padding: isVertical ? "8px 14px" : "8px 16px",
                    borderRadius: 999,
                    backgroundColor: isSelected
                      ? `${item.dot}24`
                      : "rgba(15, 23, 42, 0.65)",
                    border: `1px solid ${
                      isSelected ? item.dot : "rgba(148, 163, 184, 0.2)"
                    }`,
                    boxShadow: isSelected ? `0 0 20px ${item.dot}44` : "none",
                    transform: isSelected
                      ? `scale(${1.03 + getBeatImpulse(frame, 6) * 0.02})`
                      : "scale(1)",
                  }}
                >
                  <span
                    style={{
                      width: 9,
                      height: 9,
                      borderRadius: 999,
                      backgroundColor: item.dot,
                      boxShadow: isSelected ? `0 0 10px ${item.dot}` : "none",
                    }}
                  />
                  <span
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: isVertical ? 13 : 14,
                      fontWeight: isSelected ? 700 : 500,
                      color: isSelected
                        ? BRAND.textPrimary
                        : BRAND.textSecondary,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Centerpiece: Live Theme-Morphing Helix Mini-Workspace */}
          <div
            style={{
              position: "relative",
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              transform: `translateY(${interpolate(workspaceEntrance, [0, 1], [32, 0])}px) scale(${interpolate(workspaceEntrance, [0, 1], [0.96, 1])})`,
              opacity: workspaceEntrance,
            }}
          >
            <div
              style={{
                flex: 1,
                minHeight: 0,
                display: "flex",
                flexDirection: "column",
                borderRadius: 22,
                overflow: "hidden",
                backgroundColor: surfaceBg,
                backdropFilter: isGlassActive
                  ? `blur(${Math.round(glassAmount * 20)}px)`
                  : undefined,
                border: `1.5px solid ${hsl(
                  tokens.border,
                  isGlassActive ? 0.65 : 1,
                )}`,
                boxShadow: isGlassActive
                  ? `0 30px 90px rgba(0,0,0,0.65), 0 0 60px rgba(244, 63, 240, 0.34), 0 0 40px rgba(0, 240, 255, 0.25)`
                  : `0 32px 90px rgba(0,0,0,0.6), 0 0 36px ${accentHex}22`,
              }}
            >
              {/* Workspace Window Top Bar */}
              <div
                style={{
                  height: 48,
                  padding: "0 20px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  backgroundColor: cardBg,
                  borderBottom: `1px solid ${hsl(tokens.border, isGlassActive ? 0.5 : 1)}`,
                  flexShrink: 0,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ display: "flex", gap: 7 }}>
                    <span
                      style={{
                        width: 11,
                        height: 11,
                        borderRadius: 999,
                        backgroundColor: "#f43f5e",
                      }}
                    />
                    <span
                      style={{
                        width: 11,
                        height: 11,
                        borderRadius: 999,
                        backgroundColor: "#f59e0b",
                      }}
                    />
                    <span
                      style={{
                        width: 11,
                        height: 11,
                        borderRadius: 999,
                        backgroundColor: "#10b981",
                      }}
                    />
                  </div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      marginLeft: 10,
                    }}
                  >
                    <HelixLogo
                      size={22}
                      showFrame={false}
                      strandAColor={hsl(tokens.primary)}
                      strandBColor={
                        isGlassActive ? "#00f0ff" : hsl(tokens.ring)
                      }
                    />
                    <span
                      style={{
                        fontFamily: FONTS.mono,
                        fontSize: 13,
                        fontWeight: 600,
                        color: hsl(tokens.foreground),
                      }}
                    >
                      helix-acp — Workspace
                    </span>
                  </div>
                </div>

                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "4px 12px",
                    borderRadius: 999,
                    backgroundColor: hsl(tokens.secondary),
                    border: `1px solid ${hsl(tokens.border)}`,
                  }}
                >
                  <Sparkles size={13} color={hsl(tokens.primary)} />
                  <span
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 12,
                      fontWeight: 600,
                      color: hsl(tokens["secondary-foreground"]),
                    }}
                  >
                    {activePreset.label}
                  </span>
                </div>
              </div>

              {/* Workspace Body: Sidebar + Main Chat/Code Pane */}
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: "flex",
                  flexDirection: isVertical ? "column" : "row",
                }}
              >
                {/* Sidebar (left column in landscape, compact top bar in vertical) */}
                <div
                  style={{
                    width: isVertical ? "100%" : 280,
                    padding: isVertical ? "14px 18px" : "20px 16px",
                    backgroundColor: cardBg,
                    borderRight: isVertical
                      ? "none"
                      : `1px solid ${hsl(tokens.border, isGlassActive ? 0.45 : 1)}`,
                    borderBottom: isVertical
                      ? `1px solid ${hsl(tokens.border, isGlassActive ? 0.45 : 1)}`
                      : "none",
                    display: "flex",
                    flexDirection: isVertical ? "row" : "column",
                    alignItems: isVertical ? "center" : "stretch",
                    justifyContent: isVertical ? "space-between" : "flex-start",
                    gap: isVertical ? 12 : 14,
                    flexShrink: 0,
                  }}
                >
                  <div
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 11,
                      fontWeight: 600,
                      letterSpacing: "0.12em",
                      textTransform: "uppercase",
                      color: hsl(tokens["muted-foreground"]),
                    }}
                  >
                    PROJECTS
                  </div>

                  <div
                    style={{
                      display: "flex",
                      flexDirection: isVertical ? "row" : "column",
                      gap: 8,
                      flex: isVertical ? 1 : undefined,
                      justifyContent: isVertical ? "flex-end" : "flex-start",
                    }}
                  >
                    {WORKSPACE_PROJECTS.map((proj) => (
                      <div
                        key={proj.name}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          padding: isVertical ? "8px 12px" : "10px 12px",
                          borderRadius: 10,
                          backgroundColor: proj.active
                            ? hsl(tokens.secondary)
                            : "transparent",
                          border: `1px solid ${
                            proj.active
                              ? hsl(tokens.primary, 0.55)
                              : "transparent"
                          }`,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                          }}
                        >
                          <FolderGit2
                            size={15}
                            color={
                              proj.active
                                ? hsl(tokens.primary)
                                : hsl(tokens["muted-foreground"])
                            }
                          />
                          <span
                            style={{
                              fontFamily: FONTS.sans,
                              fontSize: 14,
                              fontWeight: proj.active ? 600 : 500,
                              color: proj.active
                                ? hsl(tokens.foreground)
                                : hsl(tokens["muted-foreground"]),
                              whiteSpace: "nowrap",
                            }}
                          >
                            {proj.name}
                          </span>
                        </div>
                        {!isVertical && (
                          <span
                            style={{
                              fontFamily: FONTS.mono,
                              fontSize: 11,
                              color: hsl(tokens["muted-foreground"]),
                            }}
                          >
                            {proj.branch}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>

                  {!isVertical && (
                    <div
                      style={{
                        marginTop: "auto",
                        padding: "12px",
                        borderRadius: 12,
                        backgroundColor: hsl(tokens.muted, isGlassActive ? 0.55 : 1),
                        border: `1px solid ${hsl(tokens.border)}`,
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      <span
                        style={{
                          fontFamily: FONTS.mono,
                          fontSize: 11,
                          fontWeight: 600,
                          color: hsl(tokens.primary),
                        }}
                      >
                        THEME TOKENS
                      </span>
                      <span
                        style={{
                          fontFamily: FONTS.sans,
                          fontSize: 12,
                          lineHeight: 1.4,
                          color: hsl(tokens["muted-foreground"]),
                        }}
                      >
                        {activePreset.description}
                      </span>
                    </div>
                  )}
                </div>

                {/* Main Chat + Code Canvas */}
                <div
                  style={{
                    flex: 1,
                    minWidth: 0,
                    padding: isVertical ? "22px 22px" : "24px 32px",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    gap: isVertical ? 18 : 16,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: isVertical ? 18 : 16,
                    }}
                  >
                    {/* User Prompt Message */}
                    <div
                      style={{
                        alignSelf: "flex-end",
                        maxWidth: isVertical ? "90%" : "72%",
                        padding: "14px 18px",
                        borderRadius: "16px 16px 4px 16px",
                        backgroundColor: hsl(tokens.primary),
                        color: hsl(tokens["primary-foreground"]),
                        fontFamily: FONTS.sans,
                        fontSize: isVertical ? 17 : 16,
                        fontWeight: 600,
                        boxShadow: isGlassActive
                          ? "0 0 28px rgba(244, 63, 240, 0.42)"
                          : "none",
                      }}
                    >
                      Refactor ACP transport to stream multiplexed token deltas
                    </div>

                    {/* Agent Response Card */}
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 12,
                        padding: isVertical ? "18px 20px" : "18px 22px",
                        borderRadius: 16,
                        backgroundColor: cardBg,
                        border: `1px solid ${hsl(tokens.border, isGlassActive ? 0.65 : 1)}`,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 10,
                          }}
                        >
                          <span
                            style={{
                              width: 10,
                              height: 10,
                              borderRadius: 999,
                              backgroundColor: hsl(tokens.primary),
                              boxShadow: `0 0 12px ${hsl(tokens.primary)}`,
                            }}
                          />
                          <span
                            style={{
                              fontFamily: FONTS.sans,
                              fontSize: 15,
                              fontWeight: 700,
                              color: hsl(tokens.foreground),
                            }}
                          >
                            Claude Sonnet 4 · ACP Session
                          </span>
                        </div>
                        <span
                          style={{
                            fontFamily: FONTS.mono,
                            fontSize: 12,
                            color: hsl(tokens["muted-foreground"]),
                          }}
                        >
                          crates/helix-core/src/acp/client.rs
                        </span>
                      </div>

                      <div
                        style={{
                          fontFamily: FONTS.sans,
                          fontSize: isVertical ? 16 : 15,
                          lineHeight: 1.5,
                          color: hsl(tokens["muted-foreground"]),
                        }}
                      >
                        Updated <strong style={{ color: hsl(tokens.foreground) }}>AcpSessionManager</strong> to fan out
                        JSON-RPC <code style={{ fontFamily: FONTS.mono, color: hsl(tokens.primary) }}>session/update</code> notifications with zero-copy frames.
                      </div>

                      {/* Syntax-styled Code Block */}
                      <div
                        style={{
                          padding: isVertical ? "14px 16px" : "14px 18px",
                          borderRadius: 12,
                          backgroundColor: codeBg,
                          border: `1px solid ${hsl(tokens["code-border"])}`,
                          fontFamily: FONTS.mono,
                          fontSize: isVertical ? 14 : 13.5,
                          lineHeight: 1.6,
                          color: hsl(tokens.foreground),
                        }}
                      >
                        <div>
                          <span style={{ color: hsl(tokens.primary) }}>pub async fn</span>{" "}
                          <span>stream_update</span>
                          <span style={{ color: hsl(tokens["muted-foreground"]) }}>
                            (&amp;self, tx: Sender&lt;AcpEvent&gt;) -&gt; Result&lt;()&gt; {"{"}
                          </span>
                        </div>
                        <div style={{ paddingLeft: 20 }}>
                          <span style={{ color: hsl(tokens["muted-foreground"]) }}>
                            tx.send(AcpEvent::AgentChunk(delta)).await?;
                          </span>
                        </div>
                        <div style={{ paddingLeft: 20 }}>
                          <span style={{ color: isGlassActive ? "#00f0ff" : hsl(tokens.primary) }}>
                            Ok(())
                          </span>
                        </div>
                        <div style={{ color: hsl(tokens["muted-foreground"]) }}>{"}"}</div>
                      </div>
                    </div>
                  </div>

                  {/* Composer Bar */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "12px 16px",
                      borderRadius: 14,
                      backgroundColor: cardBg,
                      border: `1px solid ${hsl(tokens.input)}`,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        color: hsl(tokens["muted-foreground"]),
                        fontFamily: FONTS.sans,
                        fontSize: 14,
                      }}
                    >
                      <Terminal size={16} color={hsl(tokens.primary)} />
                      <span>Ask any ACP agent or press Alt+Space to speak…</span>
                    </div>
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        padding: "8px 14px",
                        borderRadius: 10,
                        backgroundColor: hsl(tokens.primary),
                        color: hsl(tokens["primary-foreground"]),
                        fontFamily: FONTS.sans,
                        fontSize: 13,
                        fontWeight: 700,
                      }}
                    >
                      <Send size={13} />
                      <span>Send</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Part B: AI Theme Builder Modal Overlay */}
            {modalVisibility > 0.01 && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: `rgba(4, 7, 16, ${0.52 * modalVisibility})`,
                  backdropFilter: `blur(${Math.round(8 * modalVisibility)}px)`,
                  borderRadius: 22,
                  padding: isVertical ? 24 : 36,
                }}
              >
                <div
                  style={{
                    width: isVertical ? "100%" : 680,
                    maxWidth: "100%",
                    borderRadius: 22,
                    padding: isVertical ? 26 : 30,
                    background:
                      "linear-gradient(155deg, rgba(16, 12, 32, 0.94) 0%, rgba(10, 14, 28, 0.96) 100%)",
                    border: "1.5px solid rgba(244, 63, 240, 0.55)",
                    boxShadow:
                      "0 28px 90px rgba(0, 0, 0, 0.72), 0 0 48px rgba(244, 63, 240, 0.28), 0 0 24px rgba(0, 240, 255, 0.18)",
                    opacity: modalVisibility,
                    transform: `scale(${interpolate(modalVisibility, [0, 1], [0.9, 1])}) translateY(${interpolate(modalVisibility, [0, 1], [24, 0])}px)`,
                    display: "flex",
                    flexDirection: "column",
                    gap: 18,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <div
                      style={{ display: "flex", alignItems: "center", gap: 12 }}
                    >
                      <div
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 12,
                          background:
                            "linear-gradient(135deg, #f43ff0 0%, #00f0ff 100%)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          boxShadow: "0 0 22px rgba(244, 63, 240, 0.5)",
                        }}
                      >
                        <Wand2 size={20} color="#090414" />
                      </div>
                      <div style={{ display: "flex", flexDirection: "column" }}>
                        <span
                          style={{
                            fontFamily: FONTS.display,
                            fontSize: 22,
                            fontWeight: 700,
                            color: BRAND.textPrimary,
                          }}
                        >
                          AI Theme Builder
                        </span>
                        <span
                          style={{
                            fontFamily: FONTS.sans,
                            fontSize: 13,
                            color: BRAND.textSecondary,
                          }}
                        >
                          Describe a vibe — compiles full HSL tokens + glassmorphism
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Vibe Prompt Input Box */}
                  <div
                    style={{
                      minHeight: isVertical ? 96 : 82,
                      padding: "16px 18px",
                      borderRadius: 14,
                      backgroundColor: "rgba(6, 9, 20, 0.9)",
                      border: "1px solid rgba(0, 240, 255, 0.45)",
                      fontFamily: FONTS.mono,
                      fontSize: isVertical ? 17 : 18,
                      lineHeight: 1.5,
                      color: BRAND.textPrimary,
                    }}
                  >
                    <span>{visiblePrompt}</span>
                    <span
                      style={{
                        display: "inline-block",
                        width: 10,
                        height: 20,
                        marginLeft: 3,
                        verticalAlign: "middle",
                        backgroundColor: "#f43ff0",
                        opacity: cursorVisible ? 1 : 0,
                        boxShadow: "0 0 12px #f43ff0",
                      }}
                    />
                  </div>

                  {/* Extracted Vibe Chips + Generate Button */}
                  <div
                    style={{
                      display: "flex",
                      flexDirection: isVertical ? "column" : "row",
                      alignItems: isVertical ? "stretch" : "center",
                      justifyContent: "space-between",
                      gap: 14,
                    }}
                  >
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      {VIBE_TAGS.map((tag, idx) => {
                        const tagReady = frame >= PROMPT_TYPE_START + 20 + idx * 14;
                        return (
                          <span
                            key={tag.label}
                            style={{
                              padding: "5px 10px",
                              borderRadius: 999,
                              fontFamily: FONTS.mono,
                              fontSize: 12,
                              fontWeight: 600,
                              color: tag.color,
                              backgroundColor: `${tag.color}18`,
                              border: `1px solid ${tag.color}48`,
                              opacity: tagReady ? 1 : 0.2,
                            }}
                          >
                            {tag.label}
                          </span>
                        );
                      })}
                    </div>

                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 8,
                        padding: "12px 22px",
                        borderRadius: 12,
                        background:
                          "linear-gradient(90deg, #f43ff0 0%, #00f0ff 100%)",
                        color: "#090414",
                        fontFamily: FONTS.display,
                        fontSize: 15,
                        fontWeight: 800,
                        boxShadow:
                          "0 0 28px rgba(244, 63, 240, 0.55), 0 0 16px rgba(0, 240, 255, 0.45)",
                        transform: buttonPressed ? "scale(0.94)" : "scale(1)",
                        flexShrink: 0,
                      }}
                    >
                      <Sparkles size={16} />
                      <span>Generate Theme</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Post-Sweep Glassmorphism Telemetry Chip */}
            {frame >= MODAL_CLOSE_FRAME + 10 && (
              <div
                style={{
                  position: "absolute",
                  bottom: isVertical ? 96 : 86,
                  right: isVertical ? 24 : 28,
                  padding: "10px 16px",
                  borderRadius: 14,
                  background: "rgba(18, 6, 36, 0.72)",
                  backdropFilter: "blur(18px)",
                  border: "1px solid rgba(244, 63, 240, 0.6)",
                  boxShadow:
                    "0 12px 40px rgba(0,0,0,0.5), 0 0 28px rgba(244, 63, 240, 0.35)",
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  opacity: glassBadgeSpring,
                  transform: `translateY(${interpolate(glassBadgeSpring, [0, 1], [16, 0])}px)`,
                }}
              >
                <Sparkles size={16} color="#f43ff0" />
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: "#fdf2ff",
                  }}
                >
                  AI GENERATED · BLUR 20PX · GLASS 58% · GLOW 82%
                </span>
              </div>
            )}
          </div>
        </AbsoluteFill>

        {/* Diagonal Glassmorphic Neon Sweep Beam */}
        {showSweep && (
          <AbsoluteFill style={{ pointerEvents: "none", overflow: "hidden" }}>
            <div
              style={{
                position: "absolute",
                top: "-25%",
                bottom: "-25%",
                width: isVertical ? 240 : 320,
                left: `${interpolate(sweepProgress, [0, 1], [-25, 118])}%`,
                transform: "skewX(-18deg)",
                background:
                  "linear-gradient(90deg, transparent 0%, rgba(244,63,240,0.82) 38%, rgba(255,255,255,0.95) 50%, rgba(0,240,255,0.85) 62%, transparent 100%)",
                filter: "blur(14px)",
                mixBlendMode: "screen",
              }}
            />
          </AbsoluteFill>
        )}

        {/* Beat-synced micro flashes on each theme morph & neon sweep */}
        <BeatFlash triggerFrame={30} color={HELIX_THEMES["tokyo-night"].accentHex} maxOpacity={0.22} durationFrames={10} />
        <BeatFlash triggerFrame={60} color={HELIX_THEMES["catppuccin-mocha"].accentHex} maxOpacity={0.22} durationFrames={10} />
        <BeatFlash triggerFrame={90} color={HELIX_THEMES["nord"].accentHex} maxOpacity={0.22} durationFrames={10} />
        <BeatFlash triggerFrame={120} color="#ffffff" maxOpacity={0.28} durationFrames={12} />
        <BeatFlash triggerFrame={SWEEP_START_FRAME} color="#f43ff0" maxOpacity={0.5} durationFrames={16} />
      </SceneContainer>
    </SceneFade>
  );
};

export default ThemesScene;
