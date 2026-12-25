import React from "react";
import { Img, interpolate, staticFile } from "remotion";
import { MousePointer2 } from "lucide-react";
import realUiManifest from "../../public/media/real-ui/manifest.json";

export type RealUiVariant = "landscape" | "vertical";
export type RealUiViewKey =
  | "advancedTiled"
  | "advancedMissionControl"
  | "advancedChat"
  | "simpleCaptainActive"
  | "simpleCaptainWorkstreams"
  | "simpleCaptainMemory";

export interface ToggleRect {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

export const REAL_UI_MANIFEST = realUiManifest;

export function getRealUiSrc(variant: RealUiVariant, view: RealUiViewKey): string {
  const file = REAL_UI_MANIFEST[variant].captures[view];
  return staticFile(`media/real-ui/${file}`);
}

export function getInteractFrameSrc(variant: RealUiVariant, index: number): string {
  const frames = REAL_UI_MANIFEST[variant].interactFrames;
  const clamped = Math.max(0, Math.min(frames.length - 1, Math.round(index)));
  return staticFile(`media/real-ui/${frames[clamped]}`);
}

export function getWorkstreamsBtnRect(variant: RealUiVariant): ToggleRect | null {
  return REAL_UI_MANIFEST[variant].workstreamsBtnRect ?? null;
}

export function getToggleRect(
  variant: RealUiVariant,
  button: "simple" | "advanced",
  isSimpleMode = false,
): ToggleRect {
  const spec = REAL_UI_MANIFEST[variant];
  if (isSimpleMode && "simpleModeToggleRects" in spec && spec.simpleModeToggleRects) {
    return spec.simpleModeToggleRects[button];
  }
  return spec.toggleRects[button];
}

export function getToggleTransformOrigin(
  variant: RealUiVariant,
  button: "simple" | "advanced" = "simple",
  isSimpleMode = false,
): string {
  const rect = getToggleRect(variant, button, isSimpleMode);
  return `${(rect.cx * 100).toFixed(2)}% ${(rect.cy * 100).toFixed(2)}%`;
}

export interface RealHelixFrameProps {
  variant: RealUiVariant;
  /** Primary real Helix UI screenshot to display. */
  view: RealUiViewKey;
  /** Optional override image src (e.g., live typing interaction frame). */
  customSrc?: string;
  /** Optional second view crossfaded smoothly on top (0..1). */
  overlayView?: RealUiViewKey;
  overlayOpacity?: number;
  /** Whether the currently visible screenshot is in Simple Mode (layout buttons hidden). */
  isSimpleMode?: boolean;
  /** Optional custom target rect for the animated cursor (e.g. Workstreams button). */
  cursorOverrideRect?: ToggleRect | null;
  /** Accent border mood (chaos amber, bliss cyan/emerald, peek violet). */
  mood?: "chaos" | "bliss" | "peek";
  /** Highlight glow around the real Simple or Advanced button in the TitleBar. */
  highlightButton?: "simple" | "advanced" | null;
  highlightIntensity?: number;
  /** Animated cursor gliding to the real toggle button. */
  cursorOpacity?: number;
  cursorProgress?: number;
  cursorTarget?: "simple" | "advanced";
  cursorPressScale?: number;
  /** Luminous ripple expanding from the exact real toggle button coordinates. */
  rippleProgress?: number;
  rippleOrigin?: "simple" | "advanced";
  /** Optional extra overlay children positioned inside the exact UI frame. */
  children?: React.ReactNode;
}

/**
 * Renders 2x Retina screenshots captured directly from the live Helix app
 * inside an exact aspect-ratio frame so every normalized button coordinate
 * in manifest.json aligns pixel-for-pixel with the real Helix TitleBar.
 */
export const RealHelixFrame: React.FC<RealHelixFrameProps> = ({
  variant,
  view,
  customSrc,
  overlayView,
  overlayOpacity = 0,
  isSimpleMode = false,
  cursorOverrideRect = null,
  mood = "bliss",
  highlightButton = null,
  highlightIntensity = 0,
  cursorOpacity = 0,
  cursorProgress = 0,
  cursorTarget = "simple",
  cursorPressScale = 1,
  rippleProgress = 0,
  rippleOrigin = "simple",
  children,
}) => {
  const spec = REAL_UI_MANIFEST[variant];
  const aspectRatio = spec.width / spec.height;
  const targetRect =
    cursorOverrideRect ?? getToggleRect(variant, cursorTarget, isSimpleMode);
  const highlightRect = highlightButton
    ? getToggleRect(variant, highlightButton, isSimpleMode)
    : null;
  const rippleRect = getToggleRect(variant, rippleOrigin, isSimpleMode);

  const borderColor =
    mood === "chaos"
      ? "rgba(245, 158, 11, 0.44)"
      : mood === "peek"
        ? "rgba(139, 92, 246, 0.45)"
        : "rgba(56, 189, 248, 0.36)";

  const shadow =
    mood === "chaos"
      ? "0 28px 90px rgba(0, 0, 0, 0.72), 0 0 36px rgba(245, 158, 11, 0.14)"
      : mood === "peek"
        ? "0 32px 100px rgba(139, 92, 246, 0.24), 0 0 0 1px rgba(255,255,255,0.05)"
        : "0 36px 115px rgba(0, 217, 255, 0.18), 0 0 0 1px rgba(255,255,255,0.05)";

  const cursorX = interpolate(cursorProgress, [0, 1], [0.62, targetRect.cx], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const cursorY = interpolate(cursorProgress, [0, 1], [0.34, targetRect.cy], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div
      style={{
        flex: 1,
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: 0,
      }}
    >
      <div
        style={{
          position: "relative",
          aspectRatio: `${aspectRatio}`,
          height: "100%",
          width: "auto",
          maxWidth: "100%",
          maxHeight: "100%",
          borderRadius: variant === "vertical" ? 22 : 18,
          overflow: "hidden",
          border: `1.5px solid ${borderColor}`,
          backgroundColor: "#060a13",
          boxShadow: shadow,
        }}
      >
        {/* Base Real Helix Screenshot */}
        <Img
          src={customSrc ?? getRealUiSrc(variant, view)}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            display: "block",
          }}
        />

        {/* Smooth Crossfade Overlay Screenshot */}
        {overlayView && overlayOpacity > 0.005 && (
          <Img
            src={getRealUiSrc(variant, overlayView)}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              display: "block",
              opacity: overlayOpacity,
            }}
          />
        )}

        {/* Luminous Focus Ring over the REAL Simple | Advanced Button */}
        {highlightRect && highlightIntensity > 0.02 && (
          <div
            style={{
              position: "absolute",
              left: `${(highlightRect.x - 0.004) * 100}%`,
              top: `${(highlightRect.y - 0.005) * 100}%`,
              width: `${(highlightRect.w + 0.008) * 100}%`,
              height: `${(highlightRect.h + 0.01) * 100}%`,
              borderRadius: 999,
              border: "2px solid rgba(56, 189, 248, 0.92)",
              boxShadow: `0 0 ${14 + highlightIntensity * 18}px rgba(0, 217, 255, ${0.45 * highlightIntensity}), inset 0 0 10px rgba(0, 217, 255, ${0.25 * highlightIntensity})`,
              opacity: highlightIntensity,
              transform: `scale(${cursorPressScale})`,
              pointerEvents: "none",
              zIndex: 8,
            }}
          />
        )}

        {/* Luminous Bliss Ripple expanding from the exact real toggle click */}
        {rippleProgress > 0 && rippleProgress < 1 && (
          <div
            style={{
              position: "absolute",
              left: `${rippleRect.cx * 100}%`,
              top: `${rippleRect.cy * 100}%`,
              width: 90 + rippleProgress * 2400,
              height: 90 + rippleProgress * 2400,
              borderRadius: "50%",
              transform: "translate(-50%, -50%)",
              border: "2px solid rgba(0, 217, 255, 0.78)",
              background:
                "radial-gradient(circle, rgba(0, 217, 255, 0.28) 0%, rgba(16, 185, 129, 0.12) 44%, transparent 72%)",
              opacity: 1 - rippleProgress,
              pointerEvents: "none",
              zIndex: 10,
            }}
          />
        )}

        {/* Animated Cursor gliding to the exact real toggle button */}
        {cursorOpacity > 0.01 && (
          <div
            style={{
              position: "absolute",
              left: `${cursorX * 100}%`,
              top: `${cursorY * 100}%`,
              opacity: cursorOpacity,
              transform: `translate(-4px, -3px) scale(${cursorPressScale})`,
              pointerEvents: "none",
              filter: "drop-shadow(0 8px 18px rgba(0,0,0,0.85))",
              zIndex: 14,
            }}
          >
            <MousePointer2
              size={variant === "vertical" ? 26 : 30}
              fill="#ffffff"
              color="#0f172a"
              strokeWidth={1.75}
            />
          </div>
        )}

        {children}
      </div>
    </div>
  );
};
