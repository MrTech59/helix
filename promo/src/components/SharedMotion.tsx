import React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  BRAND,
  FORMAT_SPECS,
  FRAMES_PER_BEAT,
  PromoFormat,
  getBeatImpulse,
  getBeatPhase,
} from "../design/tokens";
import { FONTS } from "../design/fonts";

// ---------------------------------------------------------------------------
// Responsive Layout & Rhythm Hooks
// ---------------------------------------------------------------------------

export interface LayoutMode {
  width: number;
  height: number;
  isVertical: boolean;
  isLandscape: boolean;
  format: PromoFormat;
  safeX: number;
  safeY: number;
}

export const useLayoutMode = (): LayoutMode => {
  const { width, height } = useVideoConfig();
  const isVertical = height > width;
  const format: PromoFormat = isVertical ? "vertical" : "landscape";
  const spec = FORMAT_SPECS[format];
  return {
    width,
    height,
    isVertical,
    isLandscape: !isVertical,
    format,
    safeX: spec.safePaddingX,
    safeY: spec.safePaddingY,
  };
};

export interface BeatState {
  beatIndex: number;
  beatPhase: number;
  impulse: number;
}

export const useBeatPulse = (decay = 5.5): BeatState => {
  const frame = useCurrentFrame();
  return {
    beatIndex: Math.floor(frame / FRAMES_PER_BEAT),
    beatPhase: getBeatPhase(frame),
    impulse: getBeatImpulse(frame, decay),
  };
};

// ---------------------------------------------------------------------------
// Ambient Grid & Scene Container
// ---------------------------------------------------------------------------

export interface AmbientGridProps {
  accentColor?: string;
  secondaryColor?: string;
  gridOpacity?: number;
  cellSize?: number;
  driftSpeed?: number;
  pulseOnBeat?: boolean;
}

export const AmbientGrid: React.FC<AmbientGridProps> = ({
  accentColor = BRAND.electricCyan,
  secondaryColor = BRAND.cobaltStrong,
  gridOpacity = 0.14,
  cellSize = 64,
  driftSpeed = 0.45,
  pulseOnBeat = true,
}) => {
  const frame = useCurrentFrame();
  const impulse = pulseOnBeat ? getBeatImpulse(frame, 6) : 0;
  const offsetY = (frame * driftSpeed) % cellSize;

  return (
    <AbsoluteFill style={{ pointerEvents: "none", overflow: "hidden" }}>
      {/* Radial ambient spotlights */}
      <div
        style={{
          position: "absolute",
          inset: -120,
          background: `radial-gradient(circle at 22% 18%, ${accentColor}24 0%, transparent 48%), radial-gradient(circle at 80% 78%, ${secondaryColor}22 0%, transparent 52%)`,
          opacity: 0.8 + impulse * 0.25,
        }}
      />
      {/* Orthogonal precision grid */}
      <div
        style={{
          position: "absolute",
          inset: -cellSize,
          backgroundImage: `linear-gradient(to right, ${accentColor}28 1px, transparent 1px), linear-gradient(to bottom, ${accentColor}28 1px, transparent 1px)`,
          backgroundSize: `${cellSize}px ${cellSize}px`,
          transform: `translateY(${offsetY}px)`,
          opacity: gridOpacity + impulse * 0.05,
        }}
      />
      {/* Subtle dark edge vignette */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(circle at 50% 50%, transparent 45%, rgba(2, 6, 14, 0.72) 100%)",
        }}
      />
    </AbsoluteFill>
  );
};

export interface SceneContainerProps {
  background?: string;
  accentColor?: string;
  secondaryColor?: string;
  showGrid?: boolean;
  gridOpacity?: number;
  children: React.ReactNode;
  style?: React.CSSProperties;
}

export const SceneContainer: React.FC<SceneContainerProps> = ({
  background = BRAND.bgDeep,
  accentColor = BRAND.electricCyan,
  secondaryColor = BRAND.cobaltStrong,
  showGrid = true,
  gridOpacity = 0.12,
  children,
  style,
}) => {
  return (
    <AbsoluteFill
      style={{
        backgroundColor: background,
        color: BRAND.textPrimary,
        fontFamily: FONTS.sans,
        overflow: "hidden",
        ...style,
      }}
    >
      {showGrid && (
        <AmbientGrid
          accentColor={accentColor}
          secondaryColor={secondaryColor}
          gridOpacity={gridOpacity}
        />
      )}
      {children}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Kinetic Typography & Eyebrow Pills
// ---------------------------------------------------------------------------

export interface BadgePillProps {
  label: string;
  accentColor?: string;
  delay?: number;
  showDot?: boolean;
  style?: React.CSSProperties;
}

export const BadgePill: React.FC<BadgePillProps> = ({
  label,
  accentColor = BRAND.cyan,
  delay = 0,
  showDot = true,
  style,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const progress = spring({
    frame: Math.max(0, frame - delay),
    fps,
    config: { damping: 16, stiffness: 200, mass: 0.7 },
  });

  const translateY = interpolate(progress, [0, 1], [16, 0]);
  const dotPulse = 0.65 + getBeatImpulse(frame, 5) * 0.35;

  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 10,
        padding: "10px 20px",
        borderRadius: 999,
        border: `1px solid ${accentColor}55`,
        backgroundColor: `${accentColor}16`,
        backdropFilter: "blur(12px)",
        opacity: progress,
        transform: `translateY(${translateY}px)`,
        ...style,
      }}
    >
      {showDot && (
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: 999,
            backgroundColor: accentColor,
            boxShadow: `0 0 12px ${accentColor}`,
            opacity: dotPulse,
          }}
        />
      )}
      <span
        style={{
          fontFamily: FONTS.mono,
          fontSize: 16,
          fontWeight: 600,
          letterSpacing: "0.14em",
          textTransform: "uppercase",
          color: accentColor,
          whiteSpace: "nowrap",
        }}
      >
        {label}
      </span>
    </div>
  );
};

export interface KineticHeadlineProps {
  lines: readonly string[];
  accentLineIndex?: number;
  accentGradient?: string;
  delay?: number;
  staggerFrames?: number;
  fontSize?: number;
  align?: "left" | "center" | "right";
  color?: string;
  style?: React.CSSProperties;
}

export const KineticHeadline: React.FC<KineticHeadlineProps> = ({
  lines,
  accentLineIndex,
  accentGradient = `linear-gradient(90deg, ${BRAND.electricCyan} 0%, ${BRAND.cobalt} 100%)`,
  delay = 0,
  staggerFrames = 5,
  fontSize,
  align = "center",
  color = BRAND.textPrimary,
  style,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { isVertical } = useLayoutMode();
  const resolvedSize = fontSize ?? (isVertical ? 64 : 76);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems:
          align === "center"
            ? "center"
            : align === "right"
              ? "flex-end"
              : "flex-start",
        gap: Math.round(resolvedSize * 0.1),
        textAlign: align,
        ...style,
      }}
    >
      {lines.map((line, index) => {
        const lineProgress = spring({
          frame: Math.max(0, frame - delay - index * staggerFrames),
          fps,
          config: { damping: 15, stiffness: 180, mass: 0.75 },
        });
        const y = interpolate(lineProgress, [0, 1], [34, 0]);
        const isAccent = accentLineIndex === index;
        const descenderPad = Math.max(8, Math.round(resolvedSize * 0.16));

        return (
          <div
            key={`${line}-${index}`}
            style={{
              fontFamily: FONTS.display,
              fontWeight: 800,
              fontSize: resolvedSize,
              lineHeight: 1.15,
              letterSpacing: "-0.035em",
              paddingBottom: descenderPad,
              marginBottom: -descenderPad,
              paddingInline: 2,
              opacity: lineProgress,
              transform: `translateY(${y}px)`,
              ...(isAccent
                ? {
                    backgroundImage: accentGradient,
                    backgroundClip: "text",
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                  }
                : { color }),
            }}
          >
            {line}
          </div>
        );
      })}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Glass Surface & Desktop Window Chrome
// ---------------------------------------------------------------------------

export interface GlassCardProps {
  children: React.ReactNode;
  accentColor?: string;
  background?: string;
  borderRadius?: number;
  blurPx?: number;
  padding?: number | string;
  style?: React.CSSProperties;
}

export const GlassCard: React.FC<GlassCardProps> = ({
  children,
  accentColor = BRAND.cyan,
  background = "rgba(13, 18, 32, 0.72)",
  borderRadius = 20,
  blurPx = 18,
  padding = 28,
  style,
}) => {
  return (
    <div
      style={{
        background,
        border: `1px solid ${accentColor}38`,
        borderRadius,
        backdropFilter: `blur(${blurPx}px)`,
        boxShadow: `0 20px 60px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.08)`,
        padding,
        ...style,
      }}
    >
      {children}
    </div>
  );
};

export interface WindowFrameProps {
  title?: string;
  badge?: string;
  accentColor?: string;
  background?: string;
  borderColor?: string;
  children: React.ReactNode;
  style?: React.CSSProperties;
}

export const WindowFrame: React.FC<WindowFrameProps> = ({
  title = "Helix — Unified ACP Harness",
  badge,
  accentColor = BRAND.cyan,
  background = "#0b111e",
  borderColor,
  children,
  style,
}) => {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        borderRadius: 18,
        overflow: "hidden",
        backgroundColor: background,
        border: `1px solid ${borderColor ?? `${accentColor}44`}`,
        boxShadow: `0 32px 90px rgba(0, 0, 0, 0.65), 0 0 40px ${accentColor}1c`,
        ...style,
      }}
    >
      <div
        style={{
          height: 44,
          padding: "0 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          backgroundColor: "rgba(255, 255, 255, 0.03)",
          borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
          flexShrink: 0,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span
            style={{
              width: 11,
              height: 11,
              borderRadius: 999,
              backgroundColor: "#f43f5e",
              opacity: 0.85,
            }}
          />
          <span
            style={{
              width: 11,
              height: 11,
              borderRadius: 999,
              backgroundColor: "#f59e0b",
              opacity: 0.85,
            }}
          />
          <span
            style={{
              width: 11,
              height: 11,
              borderRadius: 999,
              backgroundColor: "#10b981",
              opacity: 0.85,
            }}
          />
        </div>

        <span
          style={{
            fontFamily: FONTS.mono,
            fontSize: 13,
            fontWeight: 500,
            color: BRAND.textSecondary,
            letterSpacing: "0.02em",
          }}
        >
          {title}
        </span>

        <div style={{ minWidth: 64, display: "flex", justifyContent: "flex-end" }}>
          {badge && (
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 11,
                fontWeight: 600,
                padding: "3px 9px",
                borderRadius: 999,
                color: accentColor,
                backgroundColor: `${accentColor}1f`,
                border: `1px solid ${accentColor}44`,
              }}
            >
              {badge}
            </span>
          )}
        </div>
      </div>

      <div style={{ position: "relative", flex: 1, overflow: "hidden" }}>
        {children}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Transitions & Impact Flashes
// ---------------------------------------------------------------------------

export interface BeatFlashProps {
  /** Local frame at which the flash peaks. */
  triggerFrame: number;
  durationFrames?: number;
  color?: string;
  maxOpacity?: number;
}

export const BeatFlash: React.FC<BeatFlashProps> = ({
  triggerFrame,
  durationFrames = 14,
  color = BRAND.electricCyan,
  maxOpacity = 0.45,
}) => {
  const frame = useCurrentFrame();
  const delta = frame - triggerFrame;
  if (delta < 0 || delta > durationFrames) return null;

  const opacity = interpolate(delta, [0, durationFrames], [maxOpacity, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        pointerEvents: "none",
        background: `radial-gradient(circle at 50% 50%, ${color} 0%, transparent 72%)`,
        opacity,
        mixBlendMode: "screen",
      }}
    />
  );
};

export interface SceneFadeProps {
  durationInFrames: number;
  fadeInFrames?: number;
  fadeOutFrames?: number;
  children: React.ReactNode;
}

export const SceneFade: React.FC<SceneFadeProps> = ({
  durationInFrames,
  fadeInFrames = 8,
  fadeOutFrames = 8,
  children,
}) => {
  const frame = useCurrentFrame();
  const enterOpacity =
    fadeInFrames > 0
      ? interpolate(frame, [0, fadeInFrames], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;
  const exitOpacity =
    fadeOutFrames > 0
      ? interpolate(
          frame,
          [durationInFrames - fadeOutFrames, durationInFrames],
          [1, 0],
          {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          },
        )
      : 1;

  return (
    <AbsoluteFill style={{ opacity: Math.min(enterOpacity, exitOpacity) }}>
      {children}
    </AbsoluteFill>
  );
};
