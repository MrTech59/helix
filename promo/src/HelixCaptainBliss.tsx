import React from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Compass, MousePointer2, Search } from "lucide-react";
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
  AdvancedModeSurface,
  CAPTAIN_PROMPT_FULL,
  ModeTogglePill,
  SimpleCaptainSurface,
} from "./scenes/CaptainScene";

export const CAPTAIN_BLISS_FRAMES = CAPTAIN_BLISS_CUES.durationFrames; // 900f / 30.0s

export interface HelixCaptainBlissProps {
  format?: PromoFormat;
  enableAudio?: boolean;
}

export const HelixCaptainBliss: React.FC<HelixCaptainBlissProps> = ({
  enableAudio = true,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const layout = useLayoutMode();
  const safe = useSafeZone();

  const { cues } = CAPTAIN_BLISS_CUES;
  const CHAOS_END = cues.chaosEnd.frame; // 165
  const TOGGLE_CLICK = cues.toggleClick.frame; // 176
  const BLISS_FRAME = cues.blissBloom.frame; // 180
  const ORCHESTRATE_START = 330; // section start from cues.json
  const PROMPT_TYPE_START = cues.promptTypeStart.frame; // 336
  const PROMPT_SEND = cues.promptSend.frame; // 390
  const CAPTAIN_REPLY = cues.captainReply.frame; // 408
  const WORKSTREAMS_SPAWN = cues.workstreamsSpawn.frame; // 435
  const DONE_1 = cues.workstreamDone1.frame; // 495
  const DONE_2 = cues.workstreamDone2.frame; // 540
  const DONE_3 = cues.workstreamDone3.frame; // 585
  const MEMORY_SAVED = cues.memorySaved.frame; // 609
  const PEEK_START = cues.peekStart.frame; // 645
  const PEEK_END = cues.peekEnd.frame; // 744
  const OUTRO_START = cues.outroStart.frame; // 765

  const isOutro = frame >= OUTRO_START;
  const isAdvancedPeek = frame >= PEEK_START && frame < PEEK_END;
  const isSimple = frame >= BLISS_FRAME && !isAdvancedPeek;
  const isChaos = frame < BLISS_FRAME;

  const blissBloom = spring({
    frame: Math.max(0, frame - BLISS_FRAME),
    fps,
    config: { damping: 22, stiffness: 85 },
  });

  const ripple = interpolate(frame, [BLISS_FRAME, BLISS_FRAME + 40], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Cinematic 3D camera choreography:
  // 1. Subtle tense push-in during Chaos hook (0..126f)
  // 2. Smooth zoom into the top-right Simple | Advanced toggle pill on click (126..176f -> pull-back 184..220f)
  // 3. Serene floating hero perspective in Bliss (subtle breathing drift)
  const chaosPush = interpolate(frame, [0, cues.cursorStart.frame], [0, 0.032], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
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
    [BLISS_FRAME + 4, BLISS_FRAME + 40],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.cubic),
    },
  );
  const toggleFocus = Math.max(0, toggleZoomIn - toggleZoomOut);
  const floatDriftY =
    !isChaos && !isOutro ? Math.sin((frame - BLISS_FRAME) * 0.035) * 3 : 0;

  const stageScale =
    1 +
    (isChaos ? chaosPush * (1 - toggleFocus) : 0) +
    toggleFocus * (layout.isVertical ? 0.34 : 0.54);
  const stageRotateX =
    !isChaos && !isAdvancedPeek ? 2.0 * (1 - toggleFocus) : isAdvancedPeek ? 1.2 : 0;
  const stageRotateY =
    !isChaos && !isAdvancedPeek
      ? Math.sin((frame - BLISS_FRAME) * 0.025) * 0.8 * (1 - toggleFocus)
      : 0;

  // Tactile pill depression bounce on click (both main toggle and peek clicks)
  const computePressScale = (clickFrame: number): number => {
    const d = frame - clickFrame;
    if (d < 0 || d >= 10) return 1;
    return interpolate(d, [0, 3, 7, 10], [1, 0.91, 1.04, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  };
  const pressScale =
    computePressScale(TOGGLE_CLICK) *
    computePressScale(PEEK_START) *
    computePressScale(PEEK_END);

  // Bezier-eased cursor gliding to the TitleBar Simple toggle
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

  // Prompt typing -> Send -> Captain reply -> Workstreams -> Completions -> Memory
  const typedChars =
    frame >= PROMPT_TYPE_START && frame < PROMPT_SEND
      ? Math.floor(
          interpolate(
            frame,
            [PROMPT_TYPE_START, PROMPT_SEND - 4],
            [0, CAPTAIN_PROMPT_FULL.length],
            { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
          ),
        )
      : 0;
  const showConversation = frame >= PROMPT_SEND;
  const showCaptainReply = frame >= CAPTAIN_REPLY;
  const showWorkstreams = frame >= WORKSTREAMS_SPAWN;
  const workstreamsDoneCount =
    frame >= DONE_3 ? 3 : frame >= DONE_2 ? 2 : frame >= DONE_1 ? 1 : 0;
  const showMemoryChip = frame >= MEMORY_SAVED;

  // Editorial caption keyed by section (ZERO snap-back on outro!)
  let kicker = "TOO MANY TABS, TERMINALS & ALERTS";
  let headline = "AI coding shouldn't feel like air traffic control.";
  let kickerColor: string = BRAND.amber;
  let sectionStartFrame = 0;

  if (frame >= PEEK_END) {
    // Locked cleanly through outro fade-out (fixes T1 snap-back bug)
    kicker = "BACK TO BLISS";
    headline = "Calm by default. Power on demand.";
    kickerColor = BRAND.emerald;
    sectionStartFrame = PEEK_END;
  } else if (isAdvancedPeek) {
    kicker = "SAME LIVE WORKSPACE";
    headline = "Full Mission Control is always one click away.";
    kickerColor = BRAND.violet;
    sectionStartFrame = PEEK_START;
  } else if (frame >= ORCHESTRATE_START) {
    kicker = "PARALLEL POWER, ZERO CLUTTER";
    headline = "Ask once. Captain orchestrates local & remote workstreams.";
    kickerColor = BRAND.electricCyan;
    sectionStartFrame = ORCHESTRATE_START;
  } else if (frame >= BLISS_FRAME) {
    kicker = "SIMPLE MODE · CAPTAIN COORDINATOR";
    headline = "Instant calm. One thread to lead them all.";
    kickerColor = BRAND.emerald;
    sectionStartFrame = BLISS_FRAME;
  } else if (frame >= CHAOS_END) {
    kicker = "ONE CLICK";
    headline = "Exhale.";
    kickerColor = BRAND.electricCyan;
    sectionStartFrame = CHAOS_END;
  }

  const outroOpacity = interpolate(
    frame,
    [OUTRO_START, OUTRO_START + 20],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  const chaosAlertFrames = [
    cues.chaosAlert1.frame,
    cues.chaosAlert2.frame,
    cues.chaosAlert3.frame,
    cues.chaosAlert4.frame,
  ] as const;

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bgDeep }}>
      {enableAudio && (
        <Audio src={staticFile(CAPTAIN_BLISS_CUES.audioFile)} />
      )}

      <CinematicBackdrop
        primaryGlow={
          isChaos ? BRAND.amber : isAdvancedPeek ? BRAND.violet : BRAND.emerald
        }
        secondaryGlow={isChaos ? BRAND.rose : BRAND.electricCyan}
        gridOpacity={isChaos ? 0.14 : 0.05}
        pulseOnBeat={isChaos}
        calmness={isChaos ? 0 : 1}
      />

      {/* Main Showcase Layout (strictly respects cues.json safeZones; fades smoothly into Outro) */}
      <AbsoluteFill
        style={{
          paddingTop: safe.top,
          paddingBottom: safe.bottom,
          paddingLeft: safe.left,
          paddingRight: safe.right,
          display: "flex",
          flexDirection: "column",
          gap: layout.isVertical ? 18 : 20,
          opacity: 1 - outroOpacity,
        }}
      >
        {/* Editorial Kinetic Header (NO duplicate toggle pill!) */}
        <EditorialCaption
          kicker={kicker}
          headline={headline}
          kickerColor={kickerColor}
          sectionStartFrame={sectionStartFrame}
          compact={layout.isVertical}
        />

        {/* 3D Perspective Camera Stage */}
        <CinematicStage
          scale={stageScale}
          translateY={floatDriftY}
          rotateX={stageRotateX}
          rotateY={stageRotateY}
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
                  : isAdvancedPeek
                    ? "rgba(139, 92, 246, 0.45)"
                    : "rgba(56, 189, 248, 0.38)"
              }`,
              backgroundColor: "#070b14",
              boxShadow: isSimple
                ? "0 34px 110px rgba(0, 217, 255, 0.18), 0 0 0 1px rgba(255, 255, 255, 0.05)"
                : "0 26px 85px rgba(0, 0, 0, 0.65)",
              display: "flex",
              flexDirection: "column",
              position: "relative",
            }}
          >
            {/* App TitleBar — Single Unmistakable Hero Toggle Pill */}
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
              {!layout.isVertical && (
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
              )}
              <ModeTogglePill
                mode={isSimple ? "simple" : "advanced"}
                highlightPulse={
                  isSimple
                    ? 1 - ripple * 0.55
                    : 0.35 + toggleFocus * 0.65
                }
                scale={0.92}
                pressScale={pressScale}
              />
            </div>

            {/* Window Content */}
            <div style={{ flex: 1, display: "flex", position: "relative", minHeight: 0 }}>
              {!isSimple ? (
                <AdvancedModeSurface
                  frame={frame}
                  chaosIntensity={isChaos ? 1 : 0}
                  compact={layout.isVertical}
                  alertFrames={chaosAlertFrames}
                  liveMode={isAdvancedPeek ? "synced" : "chaos"}
                  workstreamsDoneCount={workstreamsDoneCount}
                />
              ) : (
                <div
                  style={{
                    flex: 1,
                    display: "flex",
                    opacity: 0.45 + 0.55 * blissBloom,
                    transform: `scale(${0.985 + 0.015 * blissBloom})`,
                  }}
                >
                  <SimpleCaptainSurface
                    frame={frame}
                    showConversation={showConversation}
                    conversationStartFrame={PROMPT_SEND}
                    typedPromptChars={typedChars}
                    showCaptainReply={showCaptainReply}
                    captainReplyFrame={CAPTAIN_REPLY}
                    showWorkstreams={showWorkstreams}
                    workstreamsStartFrame={WORKSTREAMS_SPAWN}
                    workstreamsDoneCount={workstreamsDoneCount}
                    workstreamDoneFrames={[DONE_1, DONE_2, DONE_3]}
                    showMemoryChip={showMemoryChip}
                    memorySavedFrame={MEMORY_SAVED}
                    compact={layout.isVertical}
                  />
                </div>
              )}

              {/* Luminous Bliss Ripple */}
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
                      "radial-gradient(circle, rgba(0, 217, 255, 0.32) 0%, rgba(16, 185, 129, 0.14) 45%, transparent 72%)",
                    opacity: 1 - ripple,
                    pointerEvents: "none",
                  }}
                />
              )}
            </div>

            {/* Bezier Cursor clicking Simple */}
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
          badgeText="Helix ACP Harness · Simple & Advanced Mode"
          headline="Meet Captain Mode."
          subheadline="One calm thread. A fleet of local & remote agents behind it."
          heroVisual={
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <HelixLogo size={layout.isVertical ? 64 : 72} />
              <div
                style={{
                  width: layout.isVertical ? 54 : 60,
                  height: layout.isVertical ? 54 : 60,
                  borderRadius: 16,
                  background:
                    "linear-gradient(135deg, rgba(0, 217, 255, 0.2) 0%, rgba(16, 185, 129, 0.16) 100%)",
                  border: "1px solid rgba(0, 217, 255, 0.48)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  boxShadow: "0 0 42px rgba(0, 217, 255, 0.3)",
                }}
              >
                <Compass size={32} color={BRAND.electricCyan} />
              </div>
            </div>
          }
        />
      )}
    </AbsoluteFill>
  );
};
