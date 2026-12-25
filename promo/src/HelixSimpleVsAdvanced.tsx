import React from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  interpolate,
  staticFile,
  useCurrentFrame,
} from "remotion";
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Layers,
  MousePointer2,
  Search,
} from "lucide-react";
import { BRAND, SIMPLE_VS_ADVANCED_CUES } from "./design/tokens";
import { FONTS } from "./design/fonts";
import {
  CinematicBackdrop,
  CinematicStage,
  EditorialCaption,
  SocialOutroCard,
  useSafeZone,
} from "./components/SharedMotion";
import { HelixLogo } from "./components/HelixLogo";
import {
  AdvancedModeSurface,
  ModeTogglePill,
  SimpleCaptainSurface,
} from "./scenes/CaptainScene";

export const SIMPLE_VS_ADVANCED_FRAMES =
  SIMPLE_VS_ADVANCED_CUES.durationFrames; // 720f / 24.0s

export interface HelixSimpleVsAdvancedProps {
  enableAudio?: boolean;
}

export const HelixSimpleVsAdvanced: React.FC<HelixSimpleVsAdvancedProps> = ({
  enableAudio = true,
}) => {
  const frame = useCurrentFrame();
  const safe = useSafeZone();

  const { cues } = SIMPLE_VS_ADVANCED_CUES;
  const CHAOS_END = cues.chaosEnd.frame; // 135
  const TOGGLE_CLICK = cues.toggleClick.frame; // 146
  const BLISS_FRAME = cues.blissBloom.frame; // 150
  const CONV_SHOW = cues.conversationShow.frame; // 195
  const WORKSTREAMS_SHOW = cues.workstreamsShow.frame; // 234
  const SPLIT_START = cues.splitStart.frame; // 300
  const SYNC_DONE_2 = cues.syncDone2.frame; // 405
  const SYNC_DONE_3 = cues.syncDone3.frame; // 465
  const MEMORY_SAVED = cues.memorySaved.frame; // 495
  const OUTRO_START = cues.outroStart.frame; // 555

  const isChaos = frame < BLISS_FRAME;
  // Keep split state active through Outro fade-out so splitPercent NEVER snaps back!
  const isSplitOrOutro = frame >= SPLIT_START;
  const isOutro = frame >= OUTRO_START;

  // Smooth camera zoom into top-right toggle pill on click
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
    [BLISS_FRAME + 4, BLISS_FRAME + 36],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.cubic),
    },
  );
  const toggleFocus = Math.max(0, toggleZoomIn - toggleZoomOut);
  const stageScale = 1 + toggleFocus * 0.5;
  const stageRotateX = !isChaos ? 1.6 * (1 - toggleFocus) : 0;

  const clickDelta = frame - TOGGLE_CLICK;
  const pressScale =
    clickDelta >= 0 && clickDelta < 10
      ? interpolate(clickDelta, [0, 3, 7, 10], [1, 0.91, 1.04, 1], {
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
    [cues.cursorStart.frame - 6, cues.cursorStart.frame + 6, BLISS_FRAME + 8, BLISS_FRAME + 22],
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  const ripple = interpolate(frame, [BLISS_FRAME, BLISS_FRAME + 36], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Split divider glides smoothly across SPLIT_START..OUTRO_START and freezes cleanly during Outro fade
  const clampedSplitFrame = Math.min(frame, OUTRO_START);
  const splitPercent = isSplitOrOutro
    ? clampedSplitFrame < SPLIT_START + 42
      ? interpolate(
          clampedSplitFrame,
          [SPLIT_START, SPLIT_START + 42],
          [100, 50],
          {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.inOut(Easing.cubic),
          },
        )
      : 50 + Math.sin((clampedSplitFrame - (SPLIT_START + 42)) * 0.036) * 6.5
    : frame < BLISS_FRAME
      ? 0
      : 100;

  // Synchronized live workstream completion visibly mirrored on BOTH sides of the split!
  const workstreamsDoneCount =
    frame >= SYNC_DONE_3 ? 3 : frame >= SYNC_DONE_2 ? 2 : 1;

  const outroOpacity = interpolate(
    frame,
    [OUTRO_START, OUTRO_START + 20],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  // Editorial caption keyed cleanly to section (locked during outro fade-out)
  let kicker = "FULL MISSION CONTROL";
  let headline = "Power when you want every knob.";
  let kickerColor: string = BRAND.amber;
  let sectionStartFrame = 0;

  if (isSplitOrOutro) {
    kicker = "SIMPLE  |  ADVANCED";
    headline = "Same live state. Zero duplicated UI.";
    kickerColor = BRAND.electricCyan;
    sectionStartFrame = SPLIT_START;
  } else if (frame >= BLISS_FRAME) {
    kicker = "SIMPLE MODE";
    headline = "Pure calm when you just want to ship.";
    kickerColor = BRAND.emerald;
    sectionStartFrame = BLISS_FRAME;
  } else if (frame >= CHAOS_END) {
    kicker = "ONE CLICK";
    headline = "Switch views without losing context.";
    kickerColor = BRAND.electricCyan;
    sectionStartFrame = CHAOS_END;
  }

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bgDeep }}>
      {enableAudio && (
        <Audio src={staticFile(SIMPLE_VS_ADVANCED_CUES.audioFile)} />
      )}

      <CinematicBackdrop
        primaryGlow={isChaos ? BRAND.amber : BRAND.emerald}
        secondaryGlow={isChaos ? BRAND.rose : BRAND.electricCyan}
        gridOpacity={isChaos ? 0.14 : 0.06}
        pulseOnBeat={isChaos}
        calmness={isChaos ? 0 : 1}
      />

      <AbsoluteFill
        style={{
          paddingTop: safe.top,
          paddingBottom: safe.bottom,
          paddingLeft: safe.left,
          paddingRight: safe.right,
          display: "flex",
          flexDirection: "column",
          gap: 18,
          opacity: 1 - outroOpacity,
        }}
      >
        {/* Top Editorial Caption (NO duplicate toggle pill!) */}
        <EditorialCaption
          kicker={kicker}
          headline={headline}
          kickerColor={kickerColor}
          sectionStartFrame={sectionStartFrame}
        />

        {/* 3D Perspective Stage with Glassmorphic Split-Screen Wipe */}
        <CinematicStage
          scale={stageScale}
          rotateX={stageRotateX}
          transformOrigin="92% 4%"
        >
          <div
            style={{
              flex: 1,
              borderRadius: 20,
              overflow: "hidden",
              border: `1px solid ${
                isChaos
                  ? "rgba(245, 158, 11, 0.4)"
                  : "rgba(56, 189, 248, 0.38)"
              }`,
              backgroundColor: "#070b14",
              boxShadow: isChaos
                ? "0 26px 85px rgba(0, 0, 0, 0.65)"
                : "0 34px 110px rgba(0, 217, 255, 0.18), 0 0 0 1px rgba(255, 255, 255, 0.05)",
              display: "flex",
              flexDirection: "column",
              position: "relative",
            }}
          >
            {/* TitleBar — Single Hero Toggle Pill */}
            <div
              style={{
                height: 46,
                padding: "0 16px",
                backgroundColor: "rgba(10, 15, 28, 0.96)",
                borderBottom: "1px solid rgba(148, 163, 184, 0.14)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexShrink: 0,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <HelixLogo size={22} />
                <span
                  style={{
                    fontFamily: FONTS.display,
                    fontSize: 13.5,
                    fontWeight: 700,
                    color: BRAND.textPrimary,
                  }}
                >
                  Helix
                </span>
              </div>
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "4px 14px",
                  borderRadius: 8,
                  backgroundColor: "rgba(15, 23, 42, 0.85)",
                  border: "1px solid rgba(148, 163, 184, 0.16)",
                  fontSize: 12,
                  fontFamily: FONTS.sans,
                  color: BRAND.textMuted,
                }}
              >
                <Search size={12} />
                <span>Search projects, chats, or commands…</span>
              </div>
              <ModeTogglePill
                mode={isChaos ? "advanced" : "simple"}
                highlightPulse={
                  isChaos ? 0.35 + toggleFocus * 0.65 : 0.85 - ripple * 0.35
                }
                scale={0.92}
                pressScale={pressScale}
              />
            </div>

            {/* Layered Simple (left clip) + Advanced (right base — synced live!) */}
            <div style={{ flex: 1, position: "relative", overflow: "hidden", minHeight: 0 }}>
              <AbsoluteFill style={{ display: "flex" }}>
                <AdvancedModeSurface
                  frame={frame}
                  chaosIntensity={isChaos ? 1 : 0}
                  alertFrames={[cues.chaosAlert1.frame, cues.chaosAlert2.frame]}
                  liveMode={isSplitOrOutro ? "synced" : "chaos"}
                  workstreamsDoneCount={workstreamsDoneCount}
                />
              </AbsoluteFill>

              <AbsoluteFill
                style={{
                  display: "flex",
                  clipPath: `inset(0 ${100 - splitPercent}% 0 0)`,
                }}
              >
                <SimpleCaptainSurface
                  frame={frame}
                  showConversation={frame >= CONV_SHOW}
                  conversationStartFrame={CONV_SHOW}
                  showCaptainReply={frame >= CONV_SHOW + 16}
                  captainReplyFrame={CONV_SHOW + 16}
                  showWorkstreams={frame >= WORKSTREAMS_SHOW}
                  workstreamsStartFrame={WORKSTREAMS_SHOW}
                  workstreamsDoneCount={workstreamsDoneCount}
                  workstreamDoneFrames={[WORKSTREAMS_SHOW + 10, SYNC_DONE_2, SYNC_DONE_3]}
                  showMemoryChip={frame >= MEMORY_SAVED}
                  memorySavedFrame={MEMORY_SAVED}
                  splitAlignLeft={isSplitOrOutro}
                />
              </AbsoluteFill>

              {/* Luminous Split Divider Beam + Glassmorphic < | > Handle + Mode Badges */}
              {isSplitOrOutro && (
                <>
                  <div
                    style={{
                      position: "absolute",
                      top: 0,
                      bottom: 0,
                      left: `${splitPercent}%`,
                      width: 3,
                      transform: "translateX(-50%)",
                      background:
                        "linear-gradient(180deg, rgba(0,217,255,0.98) 0%, rgba(16,185,129,0.98) 100%)",
                      boxShadow:
                        "0 0 26px rgba(0, 217, 255, 0.85), 0 0 8px rgba(16, 185, 129, 0.8)",
                      zIndex: 6,
                    }}
                  />
                  {/* Glassmorphic Center Handle Pill */}
                  <div
                    style={{
                      position: "absolute",
                      top: "50%",
                      left: `${splitPercent}%`,
                      transform: "translate(-50%, -50%)",
                      width: 44,
                      height: 44,
                      borderRadius: 999,
                      backgroundColor: "rgba(8, 15, 30, 0.9)",
                      border: "1.5px solid rgba(56, 189, 248, 0.78)",
                      boxShadow:
                        "0 0 28px rgba(0, 217, 255, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.25)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 1,
                      color: "#e0f7ff",
                      zIndex: 7,
                    }}
                  >
                    <ChevronLeft size={15} strokeWidth={2.5} />
                    <ChevronRight size={15} strokeWidth={2.5} />
                  </div>

                  {/* Left Badge */}
                  <div
                    style={{
                      position: "absolute",
                      bottom: 16,
                      left: 24,
                      padding: "8px 14px",
                      borderRadius: 10,
                      backgroundColor: "rgba(6, 11, 20, 0.9)",
                      border: "1px solid rgba(0, 217, 255, 0.48)",
                      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.5)",
                      fontFamily: FONTS.sans,
                      fontSize: 13,
                      fontWeight: 700,
                      color: "#e0f7ff",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      zIndex: 7,
                    }}
                  >
                    <Compass size={15} color={BRAND.electricCyan} />
                    Simple Mode · Calm Captain Chat
                  </div>

                  {/* Right Badge */}
                  <div
                    style={{
                      position: "absolute",
                      bottom: 16,
                      right: 24,
                      padding: "8px 14px",
                      borderRadius: 10,
                      backgroundColor: "rgba(6, 11, 20, 0.9)",
                      border: "1px solid rgba(139, 92, 246, 0.5)",
                      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.5)",
                      fontFamily: FONTS.sans,
                      fontSize: 13,
                      fontWeight: 700,
                      color: "#ede9fe",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      zIndex: 7,
                    }}
                  >
                    <Layers size={15} color={BRAND.violet} />
                    Advanced Mode · Full Mission Control
                  </div>
                </>
              )}

              {/* Bliss Ripple */}
              {ripple > 0 && ripple < 1 && (
                <div
                  style={{
                    position: "absolute",
                    top: -36,
                    right: 76,
                    width: 120 + ripple * 2400,
                    height: 120 + ripple * 2400,
                    borderRadius: "50%",
                    transform: "translate(50%, -50%)",
                    border: "2px solid rgba(0, 217, 255, 0.72)",
                    background:
                      "radial-gradient(circle, rgba(0, 217, 255, 0.3) 0%, rgba(16, 185, 129, 0.14) 45%, transparent 72%)",
                    opacity: 1 - ripple,
                    pointerEvents: "none",
                  }}
                />
              )}
            </div>

            {cursorOpacity > 0.01 && (
              <div
                style={{
                  position: "absolute",
                  right: interpolate(cursorT, [0, 1], [380, 108]),
                  top: interpolate(cursorT, [0, 1], [290, 20]),
                  opacity: cursorOpacity,
                  transform: `scale(${pressScale})`,
                  pointerEvents: "none",
                  filter: "drop-shadow(0 6px 14px rgba(0,0,0,0.7))",
                  zIndex: 12,
                }}
              >
                <MousePointer2
                  size={28}
                  fill="#ffffff"
                  color="#0f172a"
                  strokeWidth={1.75}
                />
              </div>
            )}
          </div>
        </CinematicStage>
      </AbsoluteFill>

      {/* Hero Outro CTA */}
      {isOutro && (
        <SocialOutroCard
          outroStartFrame={OUTRO_START}
          badgeText="Helix ACP Harness · Instant Mode Switching"
          headline="Two views. One workspace."
          subheadline="Switch between Simple calm and Advanced Mission Control anytime."
          heroVisual={
            <ModeTogglePill mode="simple" highlightPulse={0.95} scale={1.55} />
          }
        />
      )}
    </AbsoluteFill>
  );
};
