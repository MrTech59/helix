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
import { ChevronLeft, ChevronRight, Compass, GitBranch, Layers } from "lucide-react";
import { BRAND, CAPTAIN_BLISS_CUES, PromoFormat } from "./design/tokens";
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
  getInteractFrameSrc,
  getRealUiSrc,
  getToggleTransformOrigin,
  getWorkstreamsBtnRect,
  REAL_UI_MANIFEST,
  RealHelixFrame,
  RealUiVariant,
} from "./components/RealHelixFrame";

export const CAPTAIN_BLISS_FRAMES = CAPTAIN_BLISS_CUES.durationFrames; // 540f / 18.0s

export interface HelixCaptainBlissProps {
  format?: PromoFormat;
  enableAudio?: boolean;
}

export const HelixCaptainBliss: React.FC<HelixCaptainBlissProps> = ({
  enableAudio = true,
}) => {
  const frame = useCurrentFrame();
  const layout = useLayoutMode();
  const safe = useSafeZone();
  const variant: RealUiVariant = layout.isVertical ? "vertical" : "landscape";

  const { cues } = CAPTAIN_BLISS_CUES;
  const CURSOR_START = cues.cursorStart.frame; // 69 (2.3s)
  const CHAOS_END = cues.chaosEnd.frame; // 105 (3.5s)
  const TOGGLE_CLICK = cues.toggleClick.frame; // 116 (3.87s)
  const BLISS_FRAME = cues.blissBloom.frame; // 120 (4.0s)
  const TYPE_START = cues.promptTypeStart.frame; // 132 (4.4s)
  const PROMPT_SEND = cues.promptSend.frame; // 192 (6.4s)
  const DRAWER_CLICK = cues.drawerClick.frame; // 234 (7.8s)
  const WORKSTREAMS_SPAWN = cues.workstreamsSpawn.frame; // 240 (8.0s)
  const BADGE_PULSE = cues.badgePulse.frame; // 282 (9.4s)
  const SPLIT_START = cues.splitStart.frame; // 345 (11.5s)
  const SPLIT_LOCK = cues.splitLock.frame; // 390 (13.0s)
  const OUTRO_START = cues.outroStart.frame; // 450 (15.0s)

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

  // Hard snap into Simple Mode on TOGGLE_CLICK, snap drawer open on DRAWER_CLICK
  const isChaos = frame < TOGGLE_CLICK;
  const isWorkstreams = frame >= DRAWER_CLICK && frame < SPLIT_START;
  const isSplitOrOutro = frame >= SPLIT_START;

  // Fast camera zoom onto the REAL Simple | Advanced button, crisp pull-back after click
  const toggleZoomIn = interpolate(
    frame,
    [CURSOR_START, TOGGLE_CLICK],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.inOut(Easing.cubic),
    },
  );
  const toggleZoomOut = interpolate(
    frame,
    [TOGGLE_CLICK, TOGGLE_CLICK + 22],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.cubic),
    },
  );
  const toggleFocus = Math.max(0, toggleZoomIn - toggleZoomOut);

  // Subtle live motion during Simple Mode & Workstreams
  const blissLiveDrift = interpolate(
    frame,
    [BLISS_FRAME + 8, SPLIT_START],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const workstreamZoom = isWorkstreams
    ? interpolate(
        frame,
        [WORKSTREAMS_SPAWN, WORKSTREAMS_SPAWN + 18, SPLIT_START - 10, SPLIT_START],
        [0, 1, 1, 0],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
      ) * 0.032
    : 0;

  const stageScale =
    (1 +
      toggleFocus * (layout.isVertical ? 0.36 : 0.5) +
      (!isChaos && !isSplitOrOutro ? blissLiveDrift * 0.02 + workstreamZoom : 0)) *
    appExitScale;
  const stageRotateX = !isChaos ? 1.2 * (1 - toggleFocus) : 0;

  // Chaos micro-shake on alert hits
  const chaosAlertFrames = [cues.chaosAlert1.frame, cues.chaosAlert2.frame];
  let shakeX = 0;
  if (isChaos && frame < CHAOS_END) {
    for (const af of chaosAlertFrames) {
      const d = frame - af;
      if (d >= 0 && d < 7) {
        shakeX += Math.sin(d * 2.4) * (1 - d / 7) * 3.2;
      }
    }
  }

  // Click ripple starting right on TOGGLE_CLICK
  const ripple = interpolate(frame, [TOGGLE_CLICK, TOGGLE_CLICK + 26], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Tactile pill depression bounce on TOGGLE_CLICK or DRAWER_CLICK
  const activeClickFrame = frame >= PROMPT_SEND ? DRAWER_CLICK : TOGGLE_CLICK;
  const clickDelta = frame - activeClickFrame;
  const pressScale =
    clickDelta >= 0 && clickDelta < 9
      ? interpolate(clickDelta, [0, 2, 6, 9], [1, 0.89, 1.05, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;

  // Phase 1 Cursor: glides to Simple toggle (CURSOR_START .. TOGGLE_CLICK)
  // Phase 2 Cursor: glides to Workstreams 3 button (PROMPT_SEND + 10 .. DRAWER_CLICK)
  const isDrawerCursorPhase = frame >= PROMPT_SEND + 8 && frame < WORKSTREAMS_SPAWN + 14;
  const cursorT = isDrawerCursorPhase
    ? interpolate(frame, [PROMPT_SEND + 10, DRAWER_CLICK - 2], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.inOut(Easing.cubic),
      })
    : interpolate(frame, [CURSOR_START, TOGGLE_CLICK - 2], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.inOut(Easing.cubic),
      });

  const toggleCursorOpacity = interpolate(
    frame,
    [CURSOR_START - 4, CURSOR_START + 5, TOGGLE_CLICK + 10, TOGGLE_CLICK + 18],
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const drawerCursorOpacity = interpolate(
    frame,
    [PROMPT_SEND + 8, PROMPT_SEND + 16, DRAWER_CLICK + 8, DRAWER_CLICK + 16],
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const cursorOpacity = isDrawerCursorPhase
    ? drawerCursorOpacity
    : toggleCursorOpacity;

  // Real live typing frame index during TYPE_START .. PROMPT_SEND
  let liveCustomSrc: string | undefined;
  if (!isChaos && !isWorkstreams && !isSplitOrOutro && frame >= TYPE_START && frame < PROMPT_SEND) {
    const typingProgress = interpolate(frame, [TYPE_START, PROMPT_SEND - 8], [0, 15], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    liveCustomSrc = getInteractFrameSrc(variant, typingProgress);
  }

  // Purposeful split-screen wipe (11.5s..15.0s): sweep left -> right once, pause, then lock at 50/50 for ~2s!
  const splitSweepRight = interpolate(
    frame,
    [SPLIT_START, SPLIT_START + 22],
    [100, 22],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.inOut(Easing.cubic),
    },
  );
  const splitReturnCenter = interpolate(
    frame,
    [SPLIT_START + 30, SPLIT_LOCK],
    [22, 50],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.cubic),
    },
  );
  const splitPercent =
    frame < SPLIT_START + 30 ? splitSweepRight : splitReturnCenter;

  // Badge highlight pulse on "1 running · 1 waiting" when Workstreams drawer is open
  const badgePulseAlpha = isWorkstreams
    ? 0.55 + 0.45 * Math.sin((frame - BADGE_PULSE) * 0.25)
    : 0;

  // Editorial caption keyed by section
  let kicker = "ADVANCED MODE · 4 TILED PANES + ALERTS";
  let headline = "Too many panes, tabs & approval popups?";
  let kickerColor: string = BRAND.amber;
  let sectionStartFrame = 0;

  if (isSplitOrOutro) {
    kicker = "TWO MODES · ONE LIVE WORKSPACE";
    headline = "Simple Mode vs. 4-Pane Mission Control.";
    kickerColor = BRAND.electricCyan;
    sectionStartFrame = SPLIT_START;
  } else if (isWorkstreams) {
    kicker = "FULL VISIBILITY · ZERO CLUTTER";
    headline = "One drawer to check every branch at a glance.";
    kickerColor = BRAND.electricCyan;
    sectionStartFrame = DRAWER_CLICK;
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
  const highlightButton =
    toggleFocus > 0.05 || (frame >= TOGGLE_CLICK && frame < TOGGLE_CLICK + 24)
      ? "simple"
      : null;

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bgDeep }}>
      {enableAudio && (
        <Audio src={staticFile(CAPTAIN_BLISS_CUES.audioFile)} />
      )}

      <CinematicBackdrop
        primaryGlow={isChaos ? BRAND.amber : BRAND.emerald}
        secondaryGlow={isChaos ? BRAND.rose : BRAND.electricCyan}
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
            translateX={shakeX}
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
                customSrc={liveCustomSrc}
                cursorOverrideRect={
                  isDrawerCursorPhase ? getWorkstreamsBtnRect(variant) : null
                }
                view={
                  isChaos
                    ? "advancedTiled"
                    : isWorkstreams
                      ? "simpleCaptainWorkstreams"
                      : "simpleCaptainActive"
                }
                mood={isChaos ? "chaos" : "bliss"}
                highlightButton={highlightButton}
                highlightIntensity={Math.max(toggleFocus, 1 - ripple)}
                cursorOpacity={cursorOpacity}
                cursorProgress={cursorT}
                cursorTarget="simple"
                cursorPressScale={pressScale}
                rippleProgress={ripple}
                rippleOrigin="simple"
              >
                {/* Live pulsing indicator on Simple Mode Captain chat */}
                {!isChaos && !isWorkstreams && (
                  <div
                    style={{
                      position: "absolute",
                      bottom: layout.isVertical ? 18 : 22,
                      left: layout.isVertical ? 16 : 22,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "7px 14px",
                      borderRadius: 999,
                      backgroundColor: "rgba(6, 18, 28, 0.92)",
                      border: "1px solid rgba(52, 211, 153, 0.52)",
                      boxShadow: "0 12px 32px rgba(0, 0, 0, 0.6)",
                      zIndex: 12,
                    }}
                  >
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: "50%",
                        backgroundColor: BRAND.emerald,
                        boxShadow: `0 0 ${6 + 6 * Math.sin(frame * 0.25)}px ${BRAND.emerald}`,
                      }}
                    />
                    <span
                      style={{
                        fontFamily: FONTS.sans,
                        fontSize: 12,
                        fontWeight: 600,
                        color: "#d1fae5",
                      }}
                    >
                      1 coordinator chat → 3 agents on isolated branches
                    </span>
                  </div>
                )}

                {/* Highlight & pulse callout on "1 running · 1 waiting" Workstreams badges */}
                {isWorkstreams && (
                  <div
                    style={{
                      position: "absolute",
                      top: layout.isVertical ? "14.2%" : "13.2%",
                      left: layout.isVertical ? "26%" : "12.5%",
                      padding: "5px 12px",
                      borderRadius: 999,
                      border: `1.5px solid rgba(56, 189, 248, ${0.45 + 0.5 * badgePulseAlpha})`,
                      backgroundColor: "rgba(6, 20, 32, 0.88)",
                      boxShadow: `0 0 ${14 + 14 * badgePulseAlpha}px rgba(0, 217, 255, ${0.35 * badgePulseAlpha})`,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      zIndex: 12,
                    }}
                  >
                    <GitBranch size={12} color={BRAND.electricCyan} />
                    <span
                      style={{
                        fontFamily: FONTS.mono,
                        fontSize: 11,
                        fontWeight: 700,
                        color: "#e0f2fe",
                      }}
                    >
                      1 running · 1 waiting — zero lost visibility
                    </span>
                  </div>
                )}
              </RealHelixFrame>
            ) : (
              /* Purposeful Split-Screen Wipe: Simple Mode (Left) vs 4-Pane Advanced Mode (Right) */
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

                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      clipPath: `inset(0 ${Math.max(0, 100 - splitPercent)}% 0 0)`,
                      backgroundColor: "#060a13",
                    }}
                  >
                    <Img
                      src={getRealUiSrc(variant, "simpleCaptainWorkstreams")}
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
                        width: 42,
                        height: 42,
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

                  <div
                    style={{
                      position: "absolute",
                      bottom: 16,
                      left: 16,
                      padding: "6px 13px",
                      borderRadius: 999,
                      backgroundColor: "rgba(6, 12, 24, 0.92)",
                      border: "1px solid rgba(56, 189, 248, 0.48)",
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
