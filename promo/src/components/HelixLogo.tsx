import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { BRAND, getBeatImpulse } from "../design/tokens";
import { FONTS } from "../design/fonts";

export interface HelixLogoProps {
  /** Pixel width & height of the square emblem. */
  size?: number;
  /** 0..1 stroke draw-in progress for the intertwined helix strands. */
  drawProgress?: number;
  /** Enable subtle 120 BPM beat-synced glow & micro-scale pulse. */
  pulseOnBeat?: boolean;
  /** Override glow color (defaults to Helix cyan). */
  glowColor?: string;
  /** Primary strand colors (defaults match `website/public/favicon.svg`). */
  strandAColor?: string;
  strandBColor?: string;
  /** Show the dark rounded square container frame. */
  showFrame?: boolean;
  /** Render the HELIX display wordmark beside or below the emblem. */
  showWordmark?: boolean;
  /** Wordmark orientation when `showWordmark` is true. */
  layout?: "horizontal" | "vertical";
  /** Optional wordmark font size override. */
  wordmarkSize?: number;
  /** Optional subtitle below the wordmark. */
  subtitle?: string;
  style?: React.CSSProperties;
}

const STRAND_LENGTH = 72;

export const HelixLogo: React.FC<HelixLogoProps> = ({
  size = 120,
  drawProgress = 1,
  pulseOnBeat = false,
  glowColor = BRAND.cyan,
  strandAColor = BRAND.cobalt,
  strandBColor = BRAND.cyan,
  showFrame = true,
  showWordmark = false,
  layout = "horizontal",
  wordmarkSize,
  subtitle,
  style,
}) => {
  const frame = useCurrentFrame();
  const impulse = pulseOnBeat ? getBeatImpulse(frame, 6) : 0;

  const clampedDraw = Math.max(0, Math.min(1, drawProgress));
  const dashOffset = interpolate(clampedDraw, [0, 1], [STRAND_LENGTH, 0]);
  const nodeOpacity = interpolate(clampedDraw, [0.72, 1], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const nodeScale = interpolate(clampedDraw, [0.72, 1], [0.4, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const pulseScale = 1 + impulse * 0.035;
  const glowRadius = 18 + impulse * 22;
  const computedWordmarkSize = wordmarkSize ?? Math.round(size * 0.56);

  return (
    <div
      style={{
        display: "inline-flex",
        flexDirection: layout === "vertical" ? "column" : "row",
        alignItems: "center",
        justifyContent: "center",
        gap: layout === "vertical" ? Math.round(size * 0.18) : Math.round(size * 0.28),
        ...style,
      }}
    >
      <div
        style={{
          width: size,
          height: size,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          transform: `scale(${pulseScale})`,
          filter: `drop-shadow(0 0 ${glowRadius}px ${glowColor}55)`,
        }}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 64 64"
          width={size}
          height={size}
          fill="none"
        >
          {showFrame && (
            <>
              <rect width="64" height="64" rx="16" fill={BRAND.bgIcon} />
              <rect
                x="2"
                y="2"
                width="60"
                height="60"
                rx="14"
                stroke={BRAND.cobaltStrong}
                strokeOpacity={0.35 + impulse * 0.35}
                strokeWidth="2"
              />
            </>
          )}
          <path
            d="M20 16C20 26 44 26 44 36C44 46 20 46 20 50"
            stroke={strandAColor}
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={STRAND_LENGTH}
            strokeDashoffset={dashOffset}
          />
          <path
            d="M44 14C44 24 20 24 20 34C20 44 44 44 44 48"
            stroke={strandBColor}
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={STRAND_LENGTH}
            strokeDashoffset={dashOffset}
          />
          <circle
            cx="20"
            cy="16"
            r={3.5 * nodeScale}
            fill={BRAND.skyLight}
            opacity={nodeOpacity}
          />
          <circle
            cx="44"
            cy="48"
            r={3.5 * nodeScale}
            fill={strandBColor}
            opacity={nodeOpacity}
          />
        </svg>
      </div>

      {showWordmark && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: layout === "vertical" ? "center" : "flex-start",
            gap: 6,
          }}
        >
          <span
            style={{
              fontFamily: FONTS.display,
              fontWeight: 800,
              fontSize: computedWordmarkSize,
              lineHeight: 1,
              letterSpacing: "-0.03em",
              color: BRAND.textPrimary,
              textShadow: `0 0 ${16 + impulse * 16}px ${glowColor}44`,
            }}
          >
            HELIX
          </span>
          {subtitle && (
            <span
              style={{
                fontFamily: FONTS.mono,
                fontWeight: 500,
                fontSize: Math.max(14, Math.round(computedWordmarkSize * 0.24)),
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: BRAND.cyan,
              }}
            >
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
