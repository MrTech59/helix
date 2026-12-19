import React from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  ArrowUpRight,
  Brain,
  Globe,
  KeyRound,
  Lock,
  Plug,
  QrCode,
  Shield,
  Smartphone,
  Sparkles,
} from "lucide-react";
import {
  ACT_TIMING,
  BRAND,
  MEDIA_PATHS,
  getBeatImpulse,
} from "../design/tokens";
import { FONTS } from "../design/fonts";
import { HelixLogo } from "../components/HelixLogo";
import {
  BadgePill,
  BeatFlash,
  GlassCard,
  KineticHeadline,
  SceneContainer,
  SceneFade,
  useBeatPulse,
  useLayoutMode,
} from "../components/SharedMotion";

export interface OutroSceneProps {
  /** Optional override for scene duration (defaults to Act 7 = 300 frames). */
  durationInFrames?: number;
}

const BENTO_EXIT_START = 165; // Beat 11
const CTA_START = 180; // Beat 12

const MEMORY_ITEMS = [
  { label: "Architecture ADRs", tag: "RETAINED", color: BRAND.violet },
  { label: "Repo Test Conventions", tag: "INDEXED", color: BRAND.cyan },
  { label: "Prior Bug Fixes", tag: "RECALLED", color: BRAND.emerald },
] as const;

const MCP_TOOLS = [
  "GitHub",
  "Postgres",
  "Linear",
  "Filesystem",
  "Playwright",
] as const;

export const OutroScene: React.FC<OutroSceneProps> = ({
  durationInFrames = ACT_TIMING.act7.duration,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { isVertical, safeX, safeY } = useLayoutMode();
  const { impulse } = useBeatPulse(5.5);

  // Part A (Bento) exit
  const bentoExit = interpolate(
    frame,
    [BENTO_EXIT_START, CTA_START + 4],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  // Staggered tile springs
  const tile1Spring = spring({
    frame: Math.max(0, frame - 6),
    fps,
    config: { damping: 16, stiffness: 185, mass: 0.8 },
  });
  const tile2Spring = spring({
    frame: Math.max(0, frame - 16),
    fps,
    config: { damping: 16, stiffness: 185, mass: 0.8 },
  });
  const tile3Spring = spring({
    frame: Math.max(0, frame - 26),
    fps,
    config: { damping: 16, stiffness: 185, mass: 0.8 },
  });
  const tile4Spring = spring({
    frame: Math.max(0, frame - 36),
    fps,
    config: { damping: 16, stiffness: 185, mass: 0.8 },
  });

  // Part B (Hero CTA Lockup) springs
  const ctaContainerSpring = spring({
    frame: Math.max(0, frame - CTA_START),
    fps,
    config: { damping: 16, stiffness: 160, mass: 0.85 },
  });
  const logoDrawProgress = interpolate(frame, [CTA_START, CTA_START + 30], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const taglineSpring = spring({
    frame: Math.max(0, frame - (CTA_START + 18)),
    fps,
    config: { damping: 15, stiffness: 180, mass: 0.8 },
  });
  const githubPillSpring = spring({
    frame: Math.max(0, frame - (CTA_START + 30)),
    fps,
    config: { damping: 14, stiffness: 190, mass: 0.75 },
  });

  // Subtle mobile screenshot pan inside phone bezel
  const phonePanY = interpolate(frame, [0, BENTO_EXIT_START], [0, -14], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Animated DOM cursor inside Integrated Browser tile
  const cursorX = interpolate(frame, [30, 110, 160], [18, 66, 48], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const cursorY = interpolate(frame, [30, 110, 160], [32, 54, 42], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // --- Shared Bento Tile Renderers ---

  const renderRemotePwaTile = (style?: React.CSSProperties) => (
    <GlassCard
      accentColor={BRAND.electricCyan}
      background="rgba(10, 16, 32, 0.84)"
      padding={isVertical ? 24 : 26}
      style={{
        opacity: tile1Spring,
        transform: `translateY(${interpolate(tile1Spring, [0, 1], [30, 0])}px)`,
        display: "flex",
        flexDirection: isVertical ? "row" : "column",
        alignItems: isVertical ? "center" : "stretch",
        justifyContent: "space-between",
        gap: isVertical ? 24 : 18,
        overflow: "hidden",
        ...style,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 12,
          flex: isVertical ? 1 : undefined,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 11,
              backgroundColor: `${BRAND.electricCyan}1f`,
              border: `1px solid ${BRAND.electricCyan}55`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Smartphone size={20} color={BRAND.electricCyan} />
          </div>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 11.5,
              fontWeight: 700,
              letterSpacing: "0.1em",
              color: BRAND.electricCyan,
              textTransform: "uppercase",
            }}
          >
            HEADLESS SERVER + PWA
          </span>
        </div>

        <div
          style={{
            fontFamily: FONTS.display,
            fontSize: isVertical ? 28 : 26,
            fontWeight: 800,
            color: BRAND.textPrimary,
            lineHeight: 1.15,
          }}
        >
          Remote Server &amp; Mobile PWA
        </div>

        <p
          style={{
            margin: 0,
            fontFamily: FONTS.sans,
            fontSize: isVertical ? 15.5 : 15,
            lineHeight: 1.48,
            color: BRAND.textSecondary,
          }}
        >
          Pair over LAN or HTTPS via QR token and steer live desktop sessions from your phone.
        </p>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "5px 10px",
              borderRadius: 999,
              fontFamily: FONTS.mono,
              fontSize: 11.5,
              fontWeight: 600,
              color: BRAND.electricCyan,
              backgroundColor: `${BRAND.electricCyan}18`,
              border: `1px solid ${BRAND.electricCyan}44`,
            }}
          >
            <QrCode size={12} />
            QR PAIRING
          </span>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "5px 10px",
              borderRadius: 999,
              fontFamily: FONTS.mono,
              fontSize: 11.5,
              fontWeight: 600,
              color: BRAND.emerald,
              backgroundColor: `${BRAND.emerald}18`,
              border: `1px solid ${BRAND.emerald}44`,
            }}
          >
            ● LIVE STREAMING
          </span>
        </div>
      </div>

      {/* Real Mobile PWA Screenshot inside iPhone-style Bezel (780x1688) */}
      <div
        style={{
          flex: isVertical ? undefined : 1,
          minHeight: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            width: isVertical ? 228 : 246,
            height: isVertical ? 445 : 460,
            borderRadius: 34,
            padding: 8,
            backgroundColor: "#05070e",
            border: `2px solid ${BRAND.electricCyan}66`,
            boxShadow: `0 24px 60px rgba(0, 0, 0, 0.72), 0 0 ${24 + impulse * 18}px ${BRAND.electricCyan}33`,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            position: "relative",
          }}
        >
          {/* Subtle Dynamic Island pill */}
          <div
            style={{
              position: "absolute",
              top: 14,
              left: "50%",
              transform: "translateX(-50%)",
              width: 64,
              height: 14,
              borderRadius: 999,
              backgroundColor: "#02040a",
              zIndex: 2,
            }}
          />
          <div
            style={{
              flex: 1,
              borderRadius: 26,
              overflow: "hidden",
              backgroundColor: "#090a0d",
            }}
          >
            <Img
              src={staticFile(MEDIA_PATHS.shotMobilePwa)}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "top center",
                transform: `translateY(${phonePanY}px) scale(1.04)`,
              }}
            />
          </div>
        </div>
      </div>
    </GlassCard>
  );

  const renderMemoryTile = (style?: React.CSSProperties) => (
    <GlassCard
      accentColor={BRAND.violet}
      background="rgba(12, 16, 34, 0.84)"
      padding={isVertical ? 22 : 24}
      style={{
        opacity: tile2Spring,
        transform: `translateY(${interpolate(tile2Spring, [0, 1], [30, 0])}px)`,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: 14,
        ...style,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 11,
              backgroundColor: `${BRAND.violet}20`,
              border: `1px solid ${BRAND.violet}55`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Brain size={20} color={BRAND.violet} />
          </div>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 11,
              fontWeight: 700,
              color: BRAND.violet,
              padding: "4px 9px",
              borderRadius: 999,
              backgroundColor: `${BRAND.violet}1a`,
              border: `1px solid ${BRAND.violet}44`,
            }}
          >
            RECALL &lt; 40MS
          </span>
        </div>

        <div
          style={{
            fontFamily: FONTS.display,
            fontSize: isVertical ? 23 : 24,
            fontWeight: 800,
            color: BRAND.textPrimary,
          }}
        >
          Cross-Session Memory
        </div>

        <p
          style={{
            margin: 0,
            fontFamily: FONTS.sans,
            fontSize: 14.5,
            lineHeight: 1.45,
            color: BRAND.textSecondary,
          }}
        >
          Agents retain project decisions and recall context automatically across sessions.
        </p>
      </div>

      {/* Animated Memory Retention Rows */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {MEMORY_ITEMS.map((item, idx) => {
          const pulse = getBeatImpulse(frame - idx * 5, 6);
          return (
            <div
              key={item.label}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "8px 12px",
                borderRadius: 10,
                backgroundColor: "rgba(6, 10, 22, 0.72)",
                border: `1px solid ${item.color}${pulse > 0.35 ? "77" : "33"}`,
              }}
            >
              <span
                style={{
                  fontFamily: FONTS.sans,
                  fontSize: 13.5,
                  fontWeight: 600,
                  color: BRAND.textPrimary,
                }}
              >
                {item.label}
              </span>
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: item.color,
                }}
              >
                {item.tag}
              </span>
            </div>
          );
        })}
      </div>
    </GlassCard>
  );

  const renderMcpSecretsTile = (style?: React.CSSProperties) => (
    <GlassCard
      accentColor={BRAND.emerald}
      background="rgba(10, 20, 30, 0.84)"
      padding={isVertical ? 22 : 24}
      style={{
        opacity: tile3Spring,
        transform: `translateY(${interpolate(tile3Spring, [0, 1], [30, 0])}px)`,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: 14,
        ...style,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 11,
              backgroundColor: `${BRAND.emerald}20`,
              border: `1px solid ${BRAND.emerald}55`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <KeyRound size={20} color={BRAND.emerald} />
          </div>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontFamily: FONTS.mono,
              fontSize: 11,
              fontWeight: 700,
              color: BRAND.emerald,
              padding: "4px 9px",
              borderRadius: 999,
              backgroundColor: `${BRAND.emerald}1a`,
              border: `1px solid ${BRAND.emerald}44`,
            }}
          >
            <Lock size={11} />
            LOCAL VAULT
          </span>
        </div>

        <div
          style={{
            fontFamily: FONTS.display,
            fontSize: isVertical ? 23 : 24,
            fontWeight: 800,
            color: BRAND.textPrimary,
          }}
        >
          MCP Servers &amp; Secrets
        </div>

        <p
          style={{
            margin: 0,
            fontFamily: FONTS.sans,
            fontSize: 14.5,
            lineHeight: 1.45,
            color: BRAND.textSecondary,
          }}
        >
          Attach MCP tool servers with encrypted local credentials injected safely on launch.
        </p>
      </div>

      {/* Connected MCP Tool Pills */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {MCP_TOOLS.map((tool) => (
            <span
              key={tool}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "6px 11px",
                borderRadius: 9,
                backgroundColor: "rgba(6, 12, 22, 0.78)",
                border: `1px solid ${BRAND.emerald}44`,
                fontFamily: FONTS.mono,
                fontSize: 12,
                fontWeight: 600,
                color: BRAND.textPrimary,
              }}
            >
              <Plug size={11} color={BRAND.emerald} />
              {tool}
            </span>
          ))}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontFamily: FONTS.mono,
            fontSize: 11.5,
            color: BRAND.emerald,
          }}
        >
          <Shield size={13} />
          <span>ZERO PLAINTEXT KEYS IN PROMPTS</span>
        </div>
      </div>
    </GlassCard>
  );

  const renderBrowserTile = (style?: React.CSSProperties) => (
    <GlassCard
      accentColor={BRAND.amber}
      background="rgba(14, 17, 30, 0.84)"
      padding={isVertical ? 22 : 24}
      style={{
        opacity: tile4Spring,
        transform: `translateY(${interpolate(tile4Spring, [0, 1], [30, 0])}px)`,
        display: "flex",
        flexDirection: isVertical ? "column" : "row",
        alignItems: isVertical ? "stretch" : "center",
        justifyContent: "space-between",
        gap: isVertical ? 16 : 24,
        ...style,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 10,
          flex: isVertical ? undefined : "0 0 44%",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 11,
              backgroundColor: `${BRAND.amber}20`,
              border: `1px solid ${BRAND.amber}55`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Globe size={20} color={BRAND.amber} />
          </div>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 11.5,
              fontWeight: 700,
              letterSpacing: "0.1em",
              color: BRAND.amber,
            }}
          >
            VISUAL VERIFICATION
          </span>
        </div>

        <div
          style={{
            fontFamily: FONTS.display,
            fontSize: isVertical ? 24 : 25,
            fontWeight: 800,
            color: BRAND.textPrimary,
          }}
        >
          Integrated Browser
        </div>

        <p
          style={{
            margin: 0,
            fontFamily: FONTS.sans,
            fontSize: 14.5,
            lineHeight: 1.48,
            color: BRAND.textSecondary,
          }}
        >
          Agents click, inspect DOM trees, and capture visual diffs right inside Helix.
        </p>
      </div>

      {/* Mini Live Browser Preview Chrome */}
      <div
        style={{
          flex: 1,
          minHeight: isVertical ? 150 : 176,
          borderRadius: 14,
          overflow: "hidden",
          backgroundColor: "#060a14",
          border: `1px solid ${BRAND.amber}44`,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{
            height: 32,
            padding: "0 12px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            backgroundColor: "rgba(255,255,255,0.04)",
            borderBottom: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          <div style={{ display: "flex", gap: 5 }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: "#f43f5e" }} />
            <span style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: "#f59e0b" }} />
            <span style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: "#10b981" }} />
          </div>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 11,
              color: BRAND.textSecondary,
            }}
          >
            http://localhost:3000/dashboard
          </span>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 10,
              fontWeight: 700,
              color: BRAND.amber,
            }}
          >
            DOM LIVE
          </span>
        </div>

        {/* Simulated Viewport with DOM Inspector Highlight */}
        <div
          style={{
            position: "relative",
            flex: 1,
            padding: 14,
            display: "grid",
            gridTemplateColumns: "1fr 1.6fr",
            gap: 10,
          }}
        >
          <div
            style={{
              borderRadius: 8,
              backgroundColor: "rgba(56, 189, 248, 0.08)",
              border: "1px solid rgba(56, 189, 248, 0.25)",
            }}
          />
          <div
            style={{
              borderRadius: 8,
              backgroundColor: "rgba(245, 158, 11, 0.1)",
              border: `1.5px dashed ${BRAND.amber}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: FONTS.mono,
              fontSize: 11,
              color: BRAND.amber,
            }}
          >
            &lt;DeployButton /&gt; · verified ✓
          </div>

          {/* Animated Agent Cursor */}
          <div
            style={{
              position: "absolute",
              left: `${cursorX}%`,
              top: `${cursorY}%`,
              width: 14,
              height: 14,
              borderRadius: 999,
              backgroundColor: BRAND.amber,
              boxShadow: `0 0 18px ${BRAND.amber}`,
              border: "2px solid #ffffff",
            }}
          />
        </div>
      </div>
    </GlassCard>
  );

  return (
    <SceneFade durationInFrames={durationInFrames} fadeInFrames={8} fadeOutFrames={16}>
      <SceneContainer
        background={BRAND.bgDeep}
        accentColor={BRAND.electricCyan}
        secondaryColor={BRAND.cobaltStrong}
        gridOpacity={0.13}
      >
        {/* PART A: 4-Tile Power Bento Showcase */}
        {bentoExit > 0.01 && (
          <AbsoluteFill
            style={{
              padding: `${safeY}px ${safeX}px`,
              display: "flex",
              flexDirection: "column",
              gap: isVertical ? 22 : 20,
              opacity: bentoExit,
              transform: `scale(${interpolate(bentoExit, [0, 1], [0.94, 1])})`,
            }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: isVertical ? "column" : "row",
                alignItems: isVertical ? "center" : "flex-end",
                justifyContent: "space-between",
                gap: 14,
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: isVertical ? "center" : "flex-start",
                  gap: 10,
                }}
              >
                <BadgePill label="BUILT FOR REAL WORKFLOWS" accentColor={BRAND.electricCyan} />
                <KineticHeadline
                  lines={["Everything else, built in."]}
                  accentLineIndex={0}
                  accentGradient={`linear-gradient(90deg, ${BRAND.textPrimary} 0%, ${BRAND.electricCyan} 100%)`}
                  fontSize={isVertical ? 52 : 56}
                  align={isVertical ? "center" : "left"}
                />
              </div>
              {!isVertical && (
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 14,
                    color: BRAND.textSecondary,
                    letterSpacing: "0.06em",
                  }}
                >
                  DESKTOP · HEADLESS SERVER · MOBILE PWA
                </span>
              )}
            </div>

            {isVertical ? (
              /* 9:16 VERTICAL BENTO STACK */
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: "flex",
                  flexDirection: "column",
                  gap: 18,
                }}
              >
                {renderRemotePwaTile({ flex: "0 0 auto" })}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                    gap: 18,
                    flex: 1,
                    minHeight: 0,
                  }}
                >
                  {renderMemoryTile()}
                  {renderMcpSecretsTile()}
                </div>
                {renderBrowserTile({ flex: "0 0 auto" })}
              </div>
            ) : (
              /* 16:9 LANDSCAPE ASYMMETRIC BENTO GRID */
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: "flex",
                  gap: 20,
                }}
              >
                {/* Tall Left Hero Column for Mobile PWA Portrait Bezel */}
                {renderRemotePwaTile({ width: "36%", flexShrink: 0 })}

                {/* Right 2-Row Bento Area */}
                <div
                  style={{
                    flex: 1,
                    minWidth: 0,
                    display: "flex",
                    flexDirection: "column",
                    gap: 20,
                  }}
                >
                  <div
                    style={{
                      flex: 1.1,
                      minHeight: 0,
                      display: "grid",
                      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                      gap: 20,
                    }}
                  >
                    {renderMemoryTile()}
                    {renderMcpSecretsTile()}
                  </div>
                  {renderBrowserTile({ flex: 0.9, minHeight: 0 })}
                </div>
              </div>
            )}
          </AbsoluteFill>
        )}

        {/* PART B: Final Helix Logo + Wordmark + GitHub CTA Lockup */}
        {frame >= CTA_START && (
          <AbsoluteFill
            style={{
              padding: `${safeY}px ${safeX}px`,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: isVertical ? 38 : 30,
              opacity: ctaContainerSpring,
              transform: `scale(${interpolate(ctaContainerSpring, [0, 1], [0.92, 1])})`,
            }}
          >
            {/* Radiant Center Halo behind Helix Emblem */}
            <div
              style={{
                position: "absolute",
                width: isVertical ? 680 : 760,
                height: isVertical ? 680 : 760,
                borderRadius: "50%",
                background:
                  "radial-gradient(circle, rgba(0, 217, 255, 0.22) 0%, rgba(59, 130, 246, 0.14) 38%, transparent 70%)",
                filter: "blur(24px)",
                transform: `scale(${1 + impulse * 0.08})`,
                pointerEvents: "none",
              }}
            />

            <HelixLogo
              size={isVertical ? 168 : 148}
              drawProgress={logoDrawProgress}
              pulseOnBeat
              showWordmark
              layout="vertical"
              wordmarkSize={isVertical ? 104 : 96}
              subtitle="UNIFIED ACP HARNESS"
              glowColor={BRAND.electricCyan}
            />

            <div
              style={{
                fontFamily: FONTS.display,
                fontSize: isVertical ? 40 : 42,
                fontWeight: 700,
                letterSpacing: "-0.025em",
                color: BRAND.textPrimary,
                textAlign: "center",
                maxWidth: isVertical ? 780 : 960,
                opacity: taglineSpring,
                transform: `translateY(${interpolate(taglineSpring, [0, 1], [22, 0])}px)`,
              }}
            >
              Every agent. One native workspace.
            </div>

            {/* Primary GitHub CTA Pill */}
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 14,
                padding: isVertical ? "20px 34px" : "18px 36px",
                borderRadius: 999,
                background:
                  "linear-gradient(135deg, rgba(0, 217, 255, 0.2) 0%, rgba(59, 130, 246, 0.24) 100%)",
                border: `1.5px solid ${BRAND.electricCyan}99`,
                boxShadow: `0 20px 60px rgba(0, 0, 0, 0.55), 0 0 ${32 + impulse * 24}px ${BRAND.electricCyan}44`,
                backdropFilter: "blur(18px)",
                opacity: githubPillSpring,
                transform: `translateY(${interpolate(githubPillSpring, [0, 1], [24, 0])}px) scale(${1 + impulse * 0.015})`,
              }}
            >
              <Sparkles size={22} color={BRAND.electricCyan} />
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: isVertical ? 26 : 28,
                  fontWeight: 700,
                  letterSpacing: "-0.01em",
                  color: BRAND.textPrimary,
                }}
              >
                github.com/toolsmith-dev/helix
              </span>
              <ArrowUpRight size={24} color={BRAND.electricCyan} />
            </div>

            {/* Platform Metadata Footer */}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "center",
                gap: isVertical ? 14 : 22,
                fontFamily: FONTS.mono,
                fontSize: isVertical ? 15 : 15,
                fontWeight: 500,
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: BRAND.textSecondary,
                opacity: githubPillSpring,
              }}
            >
              <span>OPEN SOURCE</span>
              <span style={{ color: BRAND.electricCyan }}>·</span>
              <span>MACOS</span>
              <span style={{ color: BRAND.electricCyan }}>·</span>
              <span>WINDOWS</span>
              <span style={{ color: BRAND.electricCyan }}>·</span>
              <span>LINUX</span>
              <span style={{ color: BRAND.electricCyan }}>·</span>
              <span>MOBILE PWA</span>
            </div>
          </AbsoluteFill>
        )}

        {/* Beat-synced CTA drop flash */}
        <BeatFlash
          triggerFrame={CTA_START}
          color={BRAND.electricCyan}
          maxOpacity={0.48}
          durationFrames={18}
        />
      </SceneContainer>
    </SceneFade>
  );
};

export default OutroScene;
