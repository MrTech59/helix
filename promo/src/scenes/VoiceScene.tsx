import React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { ArrowUp, Check, Cpu, Lock, Mic, ShieldCheck } from "lucide-react";
import {
  ACT_TIMING,
  BRAND,
  PromoFormat,
  getBeatImpulse,
} from "../design/tokens";
import { FONTS } from "../design/fonts";
import {
  BadgePill,
  BeatFlash,
  GlassCard,
  KineticHeadline,
  SceneContainer,
  SceneFade,
  useLayoutMode,
} from "../components/SharedMotion";

export interface VoiceSceneProps {
  format?: PromoFormat;
}

interface DictationWord {
  text: string;
  highlight?: boolean;
}

const DICTATION_WORDS: readonly DictationWord[] = [
  { text: "Refactor" },
  { text: "the" },
  { text: "ACP", highlight: true },
  { text: "session", highlight: true },
  { text: "manager", highlight: true },
  { text: "to" },
  { text: "stream" },
  { text: "tool", highlight: true },
  { text: "diffs,", highlight: true },
  { text: "add" },
  { text: "unit" },
  { text: "tests" },
  { text: "for" },
  { text: "reconnect", highlight: true },
  { text: "backoff,", highlight: true },
  { text: "and" },
  { text: "open" },
  { text: "a" },
  { text: "PR", highlight: true },
  { text: "when" },
  { text: "green." },
];

const FEATURE_PILLS = [
  { label: "On-Device Whisper", color: BRAND.electricCyan },
  { label: "Push-to-Talk & Hands-Free", color: BRAND.emerald },
  { label: "Zero Audio Uploads", color: BRAND.violet },
] as const;

/**
 * Deterministic speech + 120 BPM beat-synced waveform bar amplitude in [0, 1].
 * Mirrors the visual style of `src/components/VoiceWaveform.tsx` (inline variant).
 */
const computeWaveLevel = (
  barIdx: number,
  barCount: number,
  frame: number,
  recordingActive: boolean,
  beatImpulse: number,
): number => {
  if (!recordingActive) {
    return 0.05;
  }
  const pos = barIdx / barCount;
  // Scroll smoothly right-to-left like the real VoiceWaveform component
  const t = frame * 0.24 - barIdx * 0.32;
  const speechEnvelope =
    0.45 +
    0.35 * Math.sin(t * 0.9) +
    0.2 * Math.sin(t * 2.1 + 1.3) +
    0.15 * Math.cos(t * 3.4 - 0.6);
  // Syllable pauses
  const syllableGate = Math.max(0.18, 0.65 + 0.55 * Math.sin(t * 0.42));
  // Center emphasis
  const centerWeight = 0.65 + 0.35 * Math.sin(pos * Math.PI);
  const beatLift = beatImpulse * 0.24;
  return Math.max(
    0.06,
    Math.min(1, speechEnvelope * syllableGate * centerWeight + beatLift),
  );
};

export const VoiceScene: React.FC<VoiceSceneProps> = ({ format }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const layout = useLayoutMode();
  const isVertical = format ? format === "vertical" : layout.isVertical;
  const { safeX, safeY } = layout;

  const duration = ACT_TIMING.act4.duration; // 240 frames (8.0s)
  const beatImpulse = getBeatImpulse(frame, 5.5);

  // Recording starts at frame 16, finishes dictating at frame 198, dispatches at 208
  const isRecording = frame >= 16 && frame < 200;
  const isCompleted = frame >= 200;
  const isDispatched = frame >= 210;

  // Word-by-word reveal across frames 24..192 (~8 frames per word)
  const dictationStart = 24;
  const framesPerWord = 8;
  const visibleWordCount = Math.max(
    0,
    Math.min(
      DICTATION_WORDS.length,
      Math.floor((frame - dictationStart) / framesPerWord) + 1,
    ),
  );

  // Composer entrance & gentle zoom-in focus
  const composerEnter = spring({
    frame: Math.max(0, frame - 8),
    fps,
    config: { damping: 16, stiffness: 130, mass: 0.85 },
  });
  const composerScale = interpolate(composerEnter, [0, 1], [0.92, 1]);
  const composerY = interpolate(composerEnter, [0, 1], [44, 0]);

  // Recording elapsed timer (00:00 -> 00:06)
  const elapsedSeconds = isRecording
    ? Math.min(6, Math.floor((frame - 16) / 30))
    : isCompleted
      ? 6
      : 0;
  const timerLabel = `00:0${elapsedSeconds}`;

  // Concentric pulse rings around VoiceInputButton while recording
  const ring1Phase = ((frame - 16) % 30) / 30;
  const ring2Phase = ((frame - 16 + 15) % 30) / 30;

  const barCount = isVertical ? 46 : 72;
  const maxBarPx = isVertical ? 42 : 44;
  const minBarPx = 4;

  // Blinking caret
  const caretOpacity = isRecording
    ? frame % 16 < 10
      ? 1
      : 0.2
    : 0;

  const sendSpring = spring({
    frame: Math.max(0, frame - 208),
    fps,
    config: { damping: 12, stiffness: 240, mass: 0.6 },
  });

  return (
    <SceneFade durationInFrames={duration} fadeInFrames={8} fadeOutFrames={10}>
      <SceneContainer
        background={BRAND.bgDeep}
        accentColor={BRAND.emerald}
        secondaryColor={BRAND.electricCyan}
        gridOpacity={0.13}
      >
        {/* Ambient emerald/cyan voice aura */}
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: isVertical ? "56%" : "60%",
            width: isVertical ? 820 : 1120,
            height: isVertical ? 560 : 520,
            borderRadius: "50%",
            transform: `translate(-50%, -50%) scale(${1 + beatImpulse * 0.08})`,
            background: `radial-gradient(ellipse, ${
              isCompleted ? BRAND.emerald : BRAND.electricCyan
            }26 0%, transparent 68%)`,
            pointerEvents: "none",
          }}
        />

        <AbsoluteFill
          style={{
            padding: `${safeY}px ${safeX}px`,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "space-between",
            gap: isVertical ? 32 : 24,
          }}
        >
          {/* Header */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: isVertical ? 18 : 14,
            }}
          >
            <BadgePill
              label="LOCAL VOICE · 100% ON-DEVICE"
              accentColor={BRAND.emerald}
              delay={0}
            />
            <KineticHeadline
              lines={["Speak Your Prompt.", "Zero Cloud Latency."]}
              accentLineIndex={1}
              accentGradient={`linear-gradient(90deg, ${BRAND.emerald} 0%, ${BRAND.electricCyan} 100%)`}
              delay={4}
              staggerFrames={5}
              fontSize={isVertical ? 64 : 64}
            />
          </div>

          {/* Zoomed-in Helix Composer Centerpiece */}
          <div
            style={{
              width: "100%",
              maxWidth: isVertical ? 952 : 1280,
              transform: `translateY(${composerY}px) scale(${composerScale})`,
              opacity: composerEnter,
            }}
          >
            <GlassCard
              accentColor={isCompleted ? BRAND.emerald : BRAND.electricCyan}
              background="rgba(10, 15, 28, 0.9)"
              borderRadius={28}
              padding={isVertical ? 34 : 36}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: isVertical ? 28 : 26,
                boxShadow: `0 36px 100px rgba(0, 0, 0, 0.72), 0 0 ${
                  44 + beatImpulse * 36
                }px ${isCompleted ? BRAND.emerald : BRAND.electricCyan}2a`,
              }}
            >
              {/* Composer Top Telemetry Bar */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 12,
                  paddingBottom: 18,
                  borderBottom: "1px solid rgba(148, 163, 184, 0.14)",
                }}
              >
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "7px 14px",
                    borderRadius: 999,
                    backgroundColor: `${BRAND.electricCyan}18`,
                    border: `1px solid ${BRAND.electricCyan}44`,
                    fontFamily: FONTS.mono,
                    fontSize: isVertical ? 14 : 14,
                    fontWeight: 600,
                    color: BRAND.electricCyan,
                  }}
                >
                  <Cpu size={15} color={BRAND.electricCyan} />
                  <span>WHISPER.CPP · LOCAL GPU</span>
                </div>

                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 14,
                  }}
                >
                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 7,
                      padding: "7px 14px",
                      borderRadius: 999,
                      backgroundColor: `${BRAND.emerald}16`,
                      border: `1px solid ${BRAND.emerald}44`,
                      fontFamily: FONTS.mono,
                      fontSize: isVertical ? 14 : 14,
                      fontWeight: 600,
                      color: BRAND.emerald,
                    }}
                  >
                    <ShieldCheck size={15} color={BRAND.emerald} />
                    <span>0 BYTES CLOUD</span>
                  </div>

                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      fontFamily: FONTS.mono,
                      fontSize: isVertical ? 16 : 16,
                      fontWeight: 600,
                      color: isRecording
                        ? BRAND.rose
                        : isCompleted
                          ? BRAND.emerald
                          : BRAND.textSecondary,
                    }}
                  >
                    <span
                      style={{
                        width: 9,
                        height: 9,
                        borderRadius: 999,
                        backgroundColor: isRecording
                          ? BRAND.rose
                          : isCompleted
                            ? BRAND.emerald
                            : BRAND.textMuted,
                        boxShadow: isRecording
                          ? `0 0 12px ${BRAND.rose}`
                          : "none",
                        opacity: isRecording ? 0.55 + beatImpulse * 0.45 : 1,
                      }}
                    />
                    {timerLabel}
                  </div>
                </div>
              </div>

              {/* Live Word-by-Word Dictation Area */}
              <div
                style={{
                  minHeight: isVertical ? 270 : 184,
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "center",
                  padding: isVertical ? "12px 4px" : "8px 6px",
                }}
              >
                {visibleWordCount === 0 ? (
                  <div
                    style={{
                      fontFamily: FONTS.sans,
                      fontSize: isVertical ? 30 : 32,
                      color: BRAND.textMuted,
                      fontStyle: "italic",
                    }}
                  >
                    Listening locally...
                  </div>
                ) : (
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "baseline",
                      columnGap: isVertical ? 12 : 13,
                      rowGap: isVertical ? 12 : 10,
                    }}
                  >
                    {DICTATION_WORDS.slice(0, visibleWordCount).map(
                      (word, idx) => {
                        const wordStartFrame =
                          dictationStart + idx * framesPerWord;
                        const wordPop = spring({
                          frame: Math.max(0, frame - wordStartFrame),
                          fps,
                          config: { damping: 16, stiffness: 260, mass: 0.55 },
                        });
                        const wordY = interpolate(wordPop, [0, 1], [12, 0]);
                        return (
                          <span
                            key={`${word.text}-${idx}`}
                            style={{
                              display: "inline-block",
                              fontFamily: word.highlight
                                ? FONTS.mono
                                : FONTS.sans,
                              fontWeight: word.highlight ? 600 : 500,
                              fontSize: isVertical
                                ? word.highlight
                                  ? 33
                                  : 36
                                : word.highlight
                                  ? 35
                                  : 38,
                              lineHeight: 1.32,
                              color: word.highlight
                                ? BRAND.electricCyan
                                : BRAND.textPrimary,
                              backgroundColor: word.highlight
                                ? `${BRAND.electricCyan}14`
                                : "transparent",
                              padding: word.highlight ? "1px 8px" : "0",
                              borderRadius: word.highlight ? 8 : 0,
                              opacity: wordPop,
                              transform: `translateY(${wordY}px)`,
                            }}
                          >
                            {word.text}
                          </span>
                        );
                      },
                    )}
                    {/* Blinking live transcription cursor */}
                    {caretOpacity > 0 && (
                      <span
                        style={{
                          display: "inline-block",
                          width: 4,
                          height: isVertical ? 36 : 38,
                          borderRadius: 2,
                          backgroundColor: BRAND.electricCyan,
                          boxShadow: `0 0 14px ${BRAND.electricCyan}`,
                          opacity: caretOpacity,
                          verticalAlign: "middle",
                        }}
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Bottom Composer Control Bar: VoiceInputButton + Inline VoiceWaveform + Send */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: isVertical ? 18 : 22,
                  padding: isVertical ? "16px 18px" : "14px 20px",
                  borderRadius: 20,
                  backgroundColor: "rgba(5, 9, 18, 0.88)",
                  border: `1px solid ${
                    isRecording
                      ? `${BRAND.electricCyan}55`
                      : isCompleted
                        ? `${BRAND.emerald}55`
                        : "rgba(148, 163, 184, 0.16)"
                  }`,
                }}
              >
                {/* Glowing VoiceInputButton */}
                <div
                  style={{
                    position: "relative",
                    width: isVertical ? 66 : 68,
                    height: isVertical ? 66 : 68,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  {isRecording && (
                    <>
                      <div
                        style={{
                          position: "absolute",
                          inset: 0,
                          borderRadius: "50%",
                          border: `2px solid ${BRAND.electricCyan}`,
                          transform: `scale(${1 + ring1Phase * 0.72})`,
                          opacity: 1 - ring1Phase,
                        }}
                      />
                      <div
                        style={{
                          position: "absolute",
                          inset: 0,
                          borderRadius: "50%",
                          border: `2px solid ${BRAND.emerald}`,
                          transform: `scale(${1 + ring2Phase * 0.72})`,
                          opacity: 1 - ring2Phase,
                        }}
                      />
                    </>
                  )}
                  <div
                    style={{
                      width: isVertical ? 60 : 62,
                      height: isVertical ? 60 : 62,
                      borderRadius: "50%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      background: isCompleted
                        ? `linear-gradient(135deg, ${BRAND.emerald} 0%, ${BRAND.electricCyan} 100%)`
                        : isRecording
                          ? `linear-gradient(135deg, ${BRAND.electricCyan} 0%, ${BRAND.cobaltStrong} 100%)`
                          : "rgba(255, 255, 255, 0.08)",
                      boxShadow: isRecording
                        ? `0 0 ${24 + beatImpulse * 22}px ${BRAND.electricCyan}88`
                        : isCompleted
                          ? `0 0 28px ${BRAND.emerald}88`
                          : "none",
                      transform: `scale(${1 + (isRecording ? beatImpulse * 0.08 : 0)})`,
                    }}
                  >
                    {isCompleted ? (
                      <Check size={28} color="#060b14" strokeWidth={3} />
                    ) : (
                      <Mic size={26} color="#060b14" strokeWidth={2.5} />
                    )}
                  </div>
                </div>

                {/* Inline Beat-Synced VoiceWaveform (authentic Helix style) */}
                <div
                  style={{
                    flex: 1,
                    minWidth: 0,
                    height: 56,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: isVertical ? 5 : 6,
                    overflow: "hidden",
                    WebkitMaskImage:
                      "linear-gradient(to right, transparent 0%, black 10%, black 90%, transparent 100%)",
                    maskImage:
                      "linear-gradient(to right, transparent 0%, black 10%, black 90%, transparent 100%)",
                  }}
                >
                  {Array.from({ length: barCount }, (_, idx) => {
                    const level = computeWaveLevel(
                      idx,
                      barCount,
                      frame,
                      isRecording,
                      beatImpulse,
                    );
                    const heightPx = Math.round(
                      minBarPx + level * (maxBarPx - minBarPx),
                    );
                    const active = level > 0.16;
                    const barColor = isCompleted
                      ? BRAND.emerald
                      : active
                        ? idx % 3 === 0
                          ? BRAND.emerald
                          : BRAND.electricCyan
                        : "rgba(148, 163, 184, 0.28)";
                    return (
                      <span
                        key={idx}
                        style={{
                          width: isVertical ? 4 : 4.5,
                          height: heightPx,
                          borderRadius: 999,
                          backgroundColor: barColor,
                          boxShadow:
                            active && isRecording
                              ? `0 0 10px ${barColor}88`
                              : "none",
                          flexShrink: 0,
                        }}
                      />
                    );
                  })}
                </div>

                {/* Dispatch / Send Button */}
                <div
                  style={{
                    width: isVertical ? 58 : 60,
                    height: isVertical ? 58 : 60,
                    borderRadius: 16,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: isDispatched
                      ? BRAND.emerald
                      : isCompleted
                        ? BRAND.electricCyan
                        : "rgba(148, 163, 184, 0.12)",
                    boxShadow: isDispatched
                      ? `0 0 28px ${BRAND.emerald}99`
                      : isCompleted
                        ? `0 0 20px ${BRAND.electricCyan}66`
                        : "none",
                    transform: `scale(${
                      isDispatched
                        ? interpolate(sendSpring, [0, 0.5, 1], [1, 1.14, 1])
                        : 1
                    })`,
                    flexShrink: 0,
                  }}
                >
                  <ArrowUp
                    size={26}
                    color={isCompleted ? "#060b14" : BRAND.textMuted}
                    strokeWidth={2.6}
                  />
                </div>
              </div>
            </GlassCard>
          </div>

          {/* Bottom privacy & ergonomics pills */}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "center",
              gap: isVertical ? 14 : 18,
            }}
          >
            {FEATURE_PILLS.map((pill, idx) => {
              const pillSpring = spring({
                frame: Math.max(0, frame - 22 - idx * 8),
                fps,
                config: { damping: 16, stiffness: 190, mass: 0.7 },
              });
              return (
                <div
                  key={pill.label}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 10,
                    padding: isVertical ? "12px 20px" : "10px 18px",
                    borderRadius: 999,
                    backgroundColor: "rgba(11, 17, 30, 0.85)",
                    border: `1px solid ${pill.color}55`,
                    fontFamily: FONTS.mono,
                    fontSize: isVertical ? 16 : 14,
                    fontWeight: 600,
                    color: BRAND.textPrimary,
                    opacity: pillSpring,
                    transform: `translateY(${interpolate(pillSpring, [0, 1], [14, 0])}px)`,
                  }}
                >
                  <Lock size={14} color={pill.color} />
                  <span>{pill.label}</span>
                </div>
              );
            })}
          </div>
        </AbsoluteFill>

        {/* Crisp emerald confirmation flash when dictation dispatches */}
        <BeatFlash
          triggerFrame={208}
          durationFrames={14}
          color={BRAND.emerald}
          maxOpacity={0.38}
        />
      </SceneContainer>
    </SceneFade>
  );
};
