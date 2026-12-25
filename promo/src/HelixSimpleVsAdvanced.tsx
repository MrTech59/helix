import React from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  interpolate,
  staticFile,
  useCurrentFrame,
} from "remotion";
import { ChevronLeft, ChevronRight, Compass, Layers } from "lucide-react";
import { BRAND, PromoFormat, SIMPLE_VS_ADVANCED_CUES } from "./design/tokens";
import { FONTS } from "./design/fonts";
import {
  CinematicBackdrop,
  CinematicStage,
  EditorialCaption,
  SocialOutroCard,
  useLayoutMode,
  useSafeZone,
} from "./components/SharedMotion";
import { HelixLogo } from "./components/HelixLogo";
import {
  getRealUiSrc,
  getToggleTransformOrigin,
  REAL_UI_MANIFEST,
  RealHelixFrame,
  RealUiVariant,
} from "./components/RealHelixFrame";

export const SIMPLE_VS_ADVANCED_FRAMES =
  SIMPLE_VS_ADVANCED_CUES.durationFrames; // 720f / 24.0s

export interface HelixSimpleVsAdvancedProps {
  format?: PromoFormat;
  enableAudio?: boolean;
}

export const HelixSimpleVsAdvanced: React.FC<HelixSimpleVsAdvancedProps> = ({
  enableAudio = true,
}) => {
  const frame = useCurrentFrame();
  const layout = useLayoutMode();
  const safe = useSafeZone();
  const variant: RealUiVariant = layout.isVertical ? "vertical" : "landscape";

  const { cues } = SIMPLE_VS_ADVANCED_CUES;
  const CHAOS_END = cues.chaosEnd.frame; // 135
  const TOGGLE_CLICK = cues.toggleClick.frame; // 146
  const WORKSTREAMS_SHOW = cues.workstreamsShow.frame; // 234
  const SPLIT_START = cues.splitStart.frame; // 300
  const SYNC_DONE_3 = cues.syncDone3.frame; // 465
  const OUTRO_START = cues.outroStart.frame; // 555

  const isChaos = frame < TOGGLE_CLICK;
  const isSplitOrOutro = frame >= SPLIT_START;

  // Clean scale-out (100% -> 96%, opacity 1 -> 0 over 10 frames) BEFORE Outro appears
  const APP_EXIT_FRAMES = 10;
  const appExitProgress = interpolate(
    frame,
    [OUTRO_START, OUTRO_START + APP_EXIT_FRAMES],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.in(Easing.cubic),
    },
  );
  const appOpacity = 1 - appExitProgress;
  const appExitScale = 1 - 0.04 * appExitProgress;
  const showOutro = frame >= OUTRO_START + APP_EXIT_FRAMES + 2;

  // Smooth camera zoom into the REAL top-right Simple | Advanced button on click
  const toggleZoomIn = interpolate(
    frame,
    [cues.cursorStart.frame, TOGGLE_CLICK],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.inOut(Easing.cubic),
    },
  );
  const toggleZoomOut = interpolate(
    frame,
    [TOGGLE_CLICK, TOGGLE_CLICK + 26],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.cubic),
    },
  );
  const toggleFocus = Math.max(0, toggleZoomIn - toggleZoomOut);
  const stageScale =
    (1 + toggleFocus * (layout.isVertical ? 0.36 : 0.48)) * appExitScale;
  const stageRotateX = !isChaos ? 1.4 * (1 - toggleFocus) : 0;

  const clickDelta = frame - TOGGLE_CLICK;
  const pressScale =
    clickDelta >= 0 && clickDelta < 10
      ? interpolate(clickDelta, [0, 3, 7, 10], [1, 0.9, 1.04, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;

  const cursorT = interpolate(
    frame,
    [cues.cursorStart.frame, TOGGLE_CLICK - 2],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.inOut(Easing.cubic),
    },
  );
  const cursorOpacity = interpolate(
    frame,
    [
      cues.cursorStart.frame - 6,
      cues.cursorStart.frame + 6,
      TOGGLE_CLICK + 12,
      TOGGLE_CLICK + 22,
    ],
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  const ripple = interpolate(frame, [TOGGLE_CLICK, TOGGLE_CLICK + 30], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Purposeful split-screen wipe: sweep left -> right once (100% -> 18%), pause, then lock at 50/50!
  const splitSweepRight = interpolate(
    frame,
    [SPLIT_START, SPLIT_START + 42],
    [100, 18],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.inOut(Easing.cubic),
    },
  );
  const splitReturnCenter = interpolate(
    frame,
    [SPLIT_START + 58, SPLIT_START + 108],
    [18, 50],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.cubic),
    },
  );
  const splitPercent = isSplitOrOutro
    ? frame < SPLIT_START + 58
      ? splitSweepRight
      : splitReturnCenter
    : frame < TOGGLE_CLICK
      ? 0
      : 100;

  // Master copy aligned with the flagship 22s Captain Mode narrative
  let kicker = "ADVANCED MODE · 4 TILED PANES + ALERTS";
  let headline = "Too many panes, tabs & approval popups?";
  let kickerColor: string = BRAND.amber;
  let sectionStartFrame = 0;

  if (isSplitOrOutro) {
    kicker = "TWO MODES · ONE LIVE WORKSPACE";
    headline = "Simple Mode vs. 4-Pane Mission Control.";
    kickerColor = BRAND.electricCyan;
    sectionStartFrame = SPLIT_START;
  } else if (frame >= WORKSTREAMS_SHOW) {
    kicker = "FULL VISIBILITY · ZERO CLUTTER";
    headline = "One drawer to check every branch at a glance.";
    kickerColor = BRAND.electricCyan;
    sectionStartFrame = WORKSTREAMS_SHOW;
  } else if (!isChaos) {
    kicker = "INTRODUCING CAPTAIN MODE";
    headline = "1 coordinator chat spawns & tracks parallel agents.";
    kickerColor = BRAND.emerald;
    sectionStartFrame = TOGGLE_CLICK;
  } else if (frame >= CHAOS_END) {
    kicker = "ONE CLICK TO SIMPLE MODE";
    headline = "Exhale.";
    kickerColor = BRAND.electricCyan;
    sectionStartFrame = CHAOS_END;
  }

  const spec = REAL_UI_MANIFEST[variant];
  const aspectRatio = spec.width / spec.height;

  const simpleView =
    frame >= SYNC_DONE_3
      ? "simpleCaptainMemory"
      : frame >= WORKSTREAMS_SHOW
        ? "simpleCaptainWorkstreams"
        : "simpleCaptainActive";

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bgDeep }}>
      {enableAudio && (
        <Audio src={staticFile(SIMPLE_VS_ADVANCED_CUES.audioFile)} />
      )}

      <CinematicBackdrop
        primaryGlow={isChaos ? BRAND.amber : BRAND.electricCyan}
        secondaryGlow={isSplitOrOutro ? BRAND.violet : BRAND.emerald}
        gridOpacity={isChaos ? 0.12 : 0.05}
        pulseOnBeat={isChaos}
        calmness={isChaos ? 0 : 1}
      />

      {appOpacity > 0.005 && (
        <AbsoluteFill
          style={{
            paddingTop: safe.top,
            paddingBottom: safe.bottom,
            paddingLeft: safe.left,
            paddingRight: safe.right,
            display: "flex",
            flexDirection: "column",
            gap: 18,
            opacity: appOpacity,
          }}
        >
          <EditorialCaption
            kicker={kicker}
            headline={headline}
            kickerColor={kickerColor}
            sectionStartFrame={sectionStartFrame}
            compact={layout.isVertical}
          />

          <CinematicStage
            scale={stageScale}
            rotateX={stageRotateX}
            transformOrigin={
              isSplitOrOutro
                ? "50% 50%"
                : getToggleTransformOrigin(variant, "simple", !isChaos)
            }
          >
            {!isSplitOrOutro ? (
              <RealHelixFrame
                variant={variant}
                isSimpleMode={!isChaos}
                view={
                  isChaos
                    ? "advancedTiled"
                    : frame >= WORKSTREAMS_SHOW
                      ? "simpleCaptainWorkstreams"
                      : "simpleCaptainActive"
                }
                mood={isChaos ? "chaos" : "bliss"}
                highlightButton={
                  toggleFocus > 0.05 ||
                  (frame >= TOGGLE_CLICK && frame < TOGGLE_CLICK + 28)
                    ? "simple"
                    : null
                }
                highlightIntensity={Math.max(toggleFocus, 1 - ripple)}
                cursorOpacity={cursorOpacity}
                cursorProgress={cursorT}
                cursorTarget="simple"
                cursorPressScale={pressScale}
                rippleProgress={ripple}
                rippleOrigin="simple"
              />
            ) : (
              /* Pixel-aligned Split-Screen Wipe between REAL Simple Mode and REAL Advanced Mode */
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
                    borderRadius: layout.isVertical ? 22 : 18,
                    overflow: "hidden",
                    border: "1.5px solid rgba(56, 189, 248, 0.36)",
                    backgroundColor: "#060a13",
                    boxShadow:
                      "0 36px 115px rgba(0, 217, 255, 0.18), 0 0 0 1px rgba(255,255,255,0.05)",
                  }}
                >
                  {/* RIGHT SIDE (Base): REAL Helix Advanced Mode */}
                  <Img
                    src={getRealUiSrc(variant, "advancedTiled")}
                    style={{
                      position: "absolute",
                      inset: 0,
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      display: "block",
                    }}
                  />

                  {/* LEFT SIDE (Clipped): REAL Helix Simple Mode */}
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      clipPath: `inset(0 ${Math.max(0, 100 - splitPercent)}% 0 0)`,
                      backgroundColor: "#060a13",
                    }}
                  >
                    <Img
                      src={getRealUiSrc(variant, simpleView)}
                      style={{
                        position: "absolute",
                        inset: 0,
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        display: "block",
                      }}
                    />
                  </div>

                  {/* Luminous Split Divider Line + Glassmorphic Handle */}
                  <div
                    style={{
                      position: "absolute",
                      top: 0,
                      bottom: 0,
                      left: `${splitPercent}%`,
                      width: 2.5,
                      background:
                        "linear-gradient(180deg, #00D9FF 0%, #34D399 50%, #00D9FF 100%)",
                      boxShadow:
                        "0 0 22px rgba(0, 217, 255, 0.9), 0 0 44px rgba(16, 185, 129, 0.45)",
                      zIndex: 10,
                    }}
                  >
                    <div
                      style={{
                        position: "absolute",
                        top: "50%",
                        left: "50%",
                        transform: "translate(-50%, -50%)",
                        width: 44,
                        height: 44,
                        borderRadius: "50%",
                        backgroundColor: "rgba(7, 11, 20, 0.94)",
                        border: "1.5px solid rgba(0, 217, 255, 0.78)",
                        boxShadow:
                          "0 0 24px rgba(0, 217, 255, 0.48), 0 8px 24px rgba(0,0,0,0.65)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 1,
                      }}
                    >
                      <ChevronLeft size={14} color={BRAND.electricCyan} />
                      <ChevronRight size={14} color={BRAND.electricCyan} />
                    </div>
                  </div>

                  {/* Bottom Pill Badges */}
                  <div
                    style={{
                      position: "absolute",
                      bottom: 16,
                      left: 16,
                      padding: "6px 13px",
                      borderRadius: 999,
                      backgroundColor: "rgba(6, 12, 24, 0.92)",
                      border: "1px solid rgba(56, 189, 248, 0.48)",
                      boxShadow: "0 10px 28px rgba(0,0,0,0.6)",
                      fontFamily: FONTS.sans,
                      fontSize: 12,
                      fontWeight: 700,
                      color: "#e0f2fe",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      zIndex: 12,
                    }}
                  >
                    <Compass size={13} color={BRAND.electricCyan} />
                    <span>Simple · 1 thread</span>
                  </div>
                  <div
                    style={{
                      position: "absolute",
                      bottom: 16,
                      right: 16,
                      padding: "6px 13px",
                      borderRadius: 999,
                      backgroundColor: "rgba(12, 10, 28, 0.92)",
                      border: "1px solid rgba(139, 92, 246, 0.48)",
                      boxShadow: "0 10px 28px rgba(0,0,0,0.6)",
                      fontFamily: FONTS.sans,
                      fontSize: 12,
                      fontWeight: 700,
                      color: "#ede9fe",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      zIndex: 12,
                    }}
                  >
                    <Layers size={13} color={BRAND.violet} />
                    <span>
                      {layout.isVertical ? "Advanced · Mission Control" : "Advanced · 4 panes"}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </CinematicStage>
        </AbsoluteFill>
      )}

      {/* Clean Outro AFTER app window scales out */}
      {showOutro && (
        <SocialOutroCard
          outroStartFrame={OUTRO_START + APP_EXIT_FRAMES + 2}
          badgeText="CAPTAIN MODE · SIMPLE VIEW"
          heroVisual={<HelixLogo size={layout.isVertical ? 88 : 104} />}
          headline="Less juggling. More shipping."
          subheadline="1 coordinator chat spawns & tracks parallel branches — saving time and cognitive load."
        />
      )}
    </AbsoluteFill>
  );
};
