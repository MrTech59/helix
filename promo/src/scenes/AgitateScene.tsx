import React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  AlertTriangle,
  CloudOff,
  Copy,
  KeyRound,
  Layers,
  Lock,
  Palette,
  Terminal,
} from "lucide-react";
import {
  ACT_TIMING,
  BRAND,
  FRAMES_PER_BEAT,
  PromoFormat,
  getBeatImpulse,
} from "../design/tokens";
import { FONTS } from "../design/fonts";
import {
  BeatFlash,
  SceneContainer,
  useLayoutMode,
} from "../components/SharedMotion";

export interface AgitateSceneProps {
  format?: PromoFormat;
}

interface ProblemCardSpec {
  id: string;
  start: number;
  end: number;
  tag: string;
  headline: string;
  detail: string;
  accent: string;
  code: string;
  icon: "terminal" | "copy" | "key" | "lock" | "cloud" | "palette" | "layers" | "alert";
}

/**
 * 8 accelerating problem cards across frames 0..322 (10.73s).
 * Cadence tightens progressively from 52f down to 32f before the 0.25s strobe words.
 */
const PROBLEM_CARDS: readonly ProblemCardSpec[] = [
  {
    id: "cli-windows",
    start: 0,
    end: 52,
    tag: "FRAGMENTED WORKFLOW",
    headline: "5 CLI Windows. Zero Context.",
    detail: "Claude in tab 1. Codex in tab 2. Gemini in tab 3. Nothing talks.",
    accent: BRAND.rose,
    code: "ERR_SPLIT_TERMINALS",
    icon: "terminal",
  },
  {
    id: "copy-paste",
    start: 52,
    end: 100,
    tag: "CONTEXT LOSS",
    headline: "Copy-Pasting Diffs Between Tabs",
    detail: "Burning minutes re-explaining your repo to every new session.",
    accent: BRAND.amber,
    code: "ERR_STALE_CONTEXT",
    icon: "copy",
  },
  {
    id: "config-drift",
    start: 100,
    end: 144,
    tag: "CONFIG DRIFT",
    headline: "Different Auth. Different Flags.",
    detail: "Env vars, API keys, and CLI switches scattered across dotfiles.",
    accent: BRAND.rose,
    code: "ERR_ENV_MISMATCH",
    icon: "key",
  },
  {
    id: "vendor-lock",
    start: 144,
    end: 184,
    tag: "VENDOR LOCK-IN",
    headline: "Trapped in One Model Vendor",
    detail: "Great at planning, weak at debugging — yet stuck in one UI.",
    accent: BRAND.tangerine,
    code: "ERR_SINGLE_VENDOR",
    icon: "lock",
  },
  {
    id: "cloud-voice",
    start: 184,
    end: 222,
    tag: "PRIVACY LEAK",
    headline: "Voice Prompts Sent to the Cloud",
    detail: "Proprietary architecture dictated through third-party servers.",
    accent: BRAND.rose,
    code: "WARN_AUDIO_EGRESS",
    icon: "cloud",
  },
  {
    id: "rigid-ui",
    start: 222,
    end: 258,
    tag: "ZERO PERSONALITY",
    headline: "Rigid, Generic Chat Chrome",
    detail: "Stuck with one flat grey box for 10 hours a day.",
    accent: BRAND.amber,
    code: "ERR_STATIC_THEME",
    icon: "palette",
  },
  {
    id: "silos",
    start: 258,
    end: 290,
    tag: "NO ORCHESTRATION",
    headline: "Agents Working in Blind Silos",
    detail: "No task DAG, no handoffs, no shared board across models.",
    accent: BRAND.rose,
    code: "ERR_ORPHAN_AGENT",
    icon: "layers",
  },
  {
    id: "chaos",
    start: 290,
    end: 322,
    tag: "COGNITIVE OVERLOAD",
    headline: "Terminal Chaos at 2 A.M.",
    detail: "You wanted to ship code — not babysit six disconnected CLIs.",
    accent: BRAND.tangerine,
    code: "FATAL_CONTEXT_SWITCH",
    icon: "alert",
  },
];

interface StrobeWordSpec {
  word: string;
  start: number;
  end: number;
  accent: string;
}

/** Three 0.25s strobe words (frames 322..345) immediately before the 0.5s dead-stop silence. */
const STROBE_WORDS: readonly StrobeWordSpec[] = [
  { word: "STOP.", start: 322, end: 330, accent: BRAND.rose },
  { word: "SWITCHING.", start: 330, end: 337, accent: BRAND.amber },
  { word: "TOOLS.", start: 337, end: 345, accent: BRAND.rose },
];

const BACKGROUND_NOISE_LINES = [
  "[stderr] session detached: claude-code (exit 137)",
  "[warn]   ANTHROPIC_API_KEY missing in pane #4",
  "[error]  codex-cli: context window truncated (48k dropped)",
  "[warn]   gemini-cli: auth token expired — re-login required",
  "[stderr] voice-upload: 420ms roundtrip to remote endpoint",
  "[error]  merge conflict: agent-b overwrote src/service.rs",
  "[warn]   6 active terminals · 0 shared memory",
  "[fatal]  developer focus fragmented across 9 windows",
];

const ProblemIcon: React.FC<{
  kind: ProblemCardSpec["icon"];
  color: string;
  size: number;
}> = ({ kind, color, size }) => {
  const props = { size, color, strokeWidth: 2.2 };
  switch (kind) {
    case "terminal":
      return <Terminal {...props} />;
    case "copy":
      return <Copy {...props} />;
    case "key":
      return <KeyRound {...props} />;
    case "lock":
      return <Lock {...props} />;
    case "cloud":
      return <CloudOff {...props} />;
    case "palette":
      return <Palette {...props} />;
    case "layers":
      return <Layers {...props} />;
    case "alert":
      return <AlertTriangle {...props} />;
  }
};

export const AgitateScene: React.FC<AgitateSceneProps> = ({ format }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const layout = useLayoutMode();
  const isVertical = format ? format === "vertical" : layout.isVertical;
  const { safeX, safeY } = layout;

  const silenceStart = ACT_TIMING.act1.silenceStart; // 345 (11.5s)

  // Hard dead-stop silence (0:11.5–0:12.0, frames 345..360): pitch black, zero motion
  if (frame >= silenceStart) {
    return (
      <AbsoluteFill
        style={{
          backgroundColor: "#000000",
        }}
      />
    );
  }

  const activeStrobe = STROBE_WORDS.find(
    (item) => frame >= item.start && frame < item.end,
  );
  const activeCardIndex = PROBLEM_CARDS.findIndex(
    (card) => frame >= card.start && frame < card.end,
  );
  const activeCard =
    activeCardIndex >= 0 ? PROBLEM_CARDS[activeCardIndex] : PROBLEM_CARDS[0];

  const beatImpulse = getBeatImpulse(frame, 6.5);
  const escalation = interpolate(frame, [0, 322], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Compute deterministic impact shake on each card cut or strobe hit
  const hitStart = activeStrobe ? activeStrobe.start : activeCard.start;
  const framesSinceHit = Math.max(0, frame - hitStart);
  const shakeDecay = Math.exp(-framesSinceHit * 0.42);
  const shakeAmp = activeStrobe ? 22 : 10 + escalation * 10;
  const shakeX = Math.sin(frame * 2.9) * shakeAmp * shakeDecay;
  const shakeY = Math.cos(frame * 3.7) * shakeAmp * 0.65 * shakeDecay;

  // Chromatic aberration RGB split spikes on each cut and beat
  const chromaOffset =
    (activeStrobe ? 10 : 4 + escalation * 6) * shakeDecay + beatImpulse * 3.5;

  // Strobe phase (frames 322..345)
  if (activeStrobe) {
    const strobeFrame = frame - activeStrobe.start;
    const strobeScale = interpolate(strobeFrame, [0, 3, 7], [1.22, 1.0, 0.96], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    const invertBg = strobeFrame < 2;

    return (
      <AbsoluteFill
        style={{
          backgroundColor: invertBg ? activeStrobe.accent : "#060308",
          overflow: "hidden",
        }}
      >
        <AbsoluteFill
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transform: `translate(${shakeX}px, ${shakeY}px) scale(${strobeScale})`,
          }}
        >
          {/* Chromatic red ghost */}
          <div
            style={{
              position: "absolute",
              fontFamily: FONTS.display,
              fontWeight: 800,
              fontSize: isVertical ? 148 : 210,
              letterSpacing: "-0.05em",
              color: "#ff2a55",
              opacity: 0.72,
              transform: `translateX(${-chromaOffset * 1.4}px)`,
              mixBlendMode: "screen",
              whiteSpace: "nowrap",
            }}
          >
            {activeStrobe.word}
          </div>
          {/* Chromatic cyan ghost */}
          <div
            style={{
              position: "absolute",
              fontFamily: FONTS.display,
              fontWeight: 800,
              fontSize: isVertical ? 148 : 210,
              letterSpacing: "-0.05em",
              color: BRAND.electricCyan,
              opacity: 0.65,
              transform: `translateX(${chromaOffset * 1.4}px)`,
              mixBlendMode: "screen",
              whiteSpace: "nowrap",
            }}
          >
            {activeStrobe.word}
          </div>
          {/* Primary strobe word */}
          <div
            style={{
              fontFamily: FONTS.display,
              fontWeight: 800,
              fontSize: isVertical ? 148 : 210,
              letterSpacing: "-0.05em",
              color: invertBg ? "#060308" : BRAND.textPrimary,
              textShadow: invertBg
                ? "none"
                : `0 0 60px ${activeStrobe.accent}aa`,
              whiteSpace: "nowrap",
            }}
          >
            {activeStrobe.word}
          </div>
        </AbsoluteFill>
      </AbsoluteFill>
    );
  }

  // Card entrance spring
  const cardSpring = spring({
    frame: framesSinceHit,
    fps,
    config: { damping: 14, stiffness: 260, mass: 0.65 },
  });
  const cardScale = interpolate(cardSpring, [0, 1], [1.08, 1]);
  const cardY = interpolate(cardSpring, [0, 1], [28, 0]);
  const cardDuration = activeCard.end - activeCard.start;
  const exitOpacity = interpolate(
    framesSinceHit,
    [cardDuration - 4, cardDuration],
    [1, 0.25],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  const tensionPct = Math.round(escalation * 100);
  const beatCount = Math.floor(frame / FRAMES_PER_BEAT) + 1;

  return (
    <SceneContainer
      background="#08050a"
      accentColor={activeCard.accent}
      secondaryColor={BRAND.amber}
      gridOpacity={0.1 + escalation * 0.08}
    >
      {/* Subtle CRT scanlines for tension */}
      <AbsoluteFill
        style={{
          pointerEvents: "none",
          backgroundImage:
            "repeating-linear-gradient(to bottom, rgba(255,255,255,0.03) 0px, rgba(255,255,255,0.03) 1px, transparent 1px, transparent 4px)",
          opacity: 0.55,
        }}
      />

      {/* Background chaotic terminal log stream */}
      <AbsoluteFill
        style={{
          pointerEvents: "none",
          padding: `${safeY}px ${safeX}px`,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          opacity: 0.14 + escalation * 0.12,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            fontFamily: FONTS.mono,
            fontSize: isVertical ? 14 : 15,
            color: BRAND.rose,
          }}
        >
          {BACKGROUND_NOISE_LINES.slice(0, 4).map((line, i) => (
            <div
              key={line}
              style={{
                opacity: ((activeCardIndex + i) % 3 === 0 ? 1 : 0.45),
                transform: `translateX(${((frame * (i + 1)) % 18) - 9}px)`,
              }}
            >
              {line}
            </div>
          ))}
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            alignItems: "flex-end",
            fontFamily: FONTS.mono,
            fontSize: isVertical ? 14 : 15,
            color: BRAND.amber,
          }}
        >
          {BACKGROUND_NOISE_LINES.slice(4).map((line, i) => (
            <div
              key={line}
              style={{
                opacity: ((activeCardIndex + i) % 2 === 0 ? 0.9 : 0.4),
              }}
            >
              {line}
            </div>
          ))}
        </div>
      </AbsoluteFill>

      {/* Main camera shake wrapper */}
      <AbsoluteFill
        style={{
          padding: `${safeY}px ${safeX}px`,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          transform: `translate(${shakeX}px, ${shakeY}px)`,
        }}
      >
        {/* Top warning HUD bar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 16,
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 10,
              padding: "8px 16px",
              borderRadius: 999,
              border: `1px solid ${activeCard.accent}66`,
              backgroundColor: `${activeCard.accent}18`,
              fontFamily: FONTS.mono,
              fontSize: isVertical ? 14 : 15,
              fontWeight: 600,
              color: activeCard.accent,
              letterSpacing: "0.12em",
            }}
          >
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: 999,
                backgroundColor: activeCard.accent,
                boxShadow: `0 0 12px ${activeCard.accent}`,
                opacity: 0.55 + beatImpulse * 0.45,
              }}
            />
            FRICTION REPORT · {String(activeCardIndex + 1).padStart(2, "0")}/08
          </div>

          <div
            style={{
              fontFamily: FONTS.mono,
              fontSize: isVertical ? 14 : 15,
              color: BRAND.amber,
              letterSpacing: "0.08em",
            }}
          >
            BEAT {String(beatCount).padStart(2, "0")} · LOAD {tensionPct}%
          </div>
        </div>

        {/* Center Hero Problem Card with Chromatic Glitch */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flex: 1,
          }}
        >
          <div
            style={{
              position: "relative",
              width: "100%",
              maxWidth: isVertical ? 940 : 1220,
              borderRadius: 24,
              padding: isVertical ? "48px 40px" : "56px 64px",
              background:
                "linear-gradient(145deg, rgba(24, 10, 18, 0.92) 0%, rgba(12, 8, 16, 0.94) 100%)",
              border: `1.5px solid ${activeCard.accent}66`,
              boxShadow: `0 32px 96px rgba(0, 0, 0, 0.72), 0 0 ${48 + beatImpulse * 40}px ${activeCard.accent}28`,
              transform: `translateY(${cardY}px) scale(${cardScale})`,
              opacity: exitOpacity,
              overflow: "hidden",
            }}
          >
            {/* Top accent laser bar */}
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                height: 4,
                background: `linear-gradient(90deg, transparent 0%, ${activeCard.accent} 50%, transparent 100%)`,
              }}
            />

            {/* Header row inside card */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 16,
                marginBottom: isVertical ? 28 : 30,
              }}
            >
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 14,
                }}
              >
                <div
                  style={{
                    width: isVertical ? 54 : 58,
                    height: isVertical ? 54 : 58,
                    borderRadius: 14,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: `${activeCard.accent}1f`,
                    border: `1px solid ${activeCard.accent}66`,
                    boxShadow: `0 0 24px ${activeCard.accent}33`,
                  }}
                >
                  <ProblemIcon
                    kind={activeCard.icon}
                    color={activeCard.accent}
                    size={isVertical ? 28 : 30}
                  />
                </div>
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: isVertical ? 16 : 18,
                    fontWeight: 600,
                    letterSpacing: "0.16em",
                    color: activeCard.accent,
                    textTransform: "uppercase",
                  }}
                >
                  {activeCard.tag}
                </span>
              </div>

              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: isVertical ? 14 : 15,
                  fontWeight: 600,
                  color: BRAND.amber,
                  backgroundColor: `${BRAND.amber}16`,
                  border: `1px solid ${BRAND.amber}44`,
                  padding: "6px 14px",
                  borderRadius: 8,
                }}
              >
                {activeCard.code}
              </span>
            </div>

            {/* Glitching Headline */}
            <div style={{ position: "relative", marginBottom: 22 }}>
              {/* Red RGB split ghost */}
              <div
                aria-hidden="true"
                style={{
                  position: "absolute",
                  inset: 0,
                  fontFamily: FONTS.display,
                  fontWeight: 800,
                  fontSize: isVertical ? 60 : 76,
                  lineHeight: 1.08,
                  letterSpacing: "-0.035em",
                  color: "#ff2a55",
                  opacity: 0.55,
                  transform: `translateX(${-chromaOffset}px)`,
                  mixBlendMode: "screen",
                  pointerEvents: "none",
                }}
              >
                {activeCard.headline}
              </div>
              {/* Cyan RGB split ghost */}
              <div
                aria-hidden="true"
                style={{
                  position: "absolute",
                  inset: 0,
                  fontFamily: FONTS.display,
                  fontWeight: 800,
                  fontSize: isVertical ? 60 : 76,
                  lineHeight: 1.08,
                  letterSpacing: "-0.035em",
                  color: BRAND.electricCyan,
                  opacity: 0.45,
                  transform: `translateX(${chromaOffset}px)`,
                  mixBlendMode: "screen",
                  pointerEvents: "none",
                }}
              >
                {activeCard.headline}
              </div>
              {/* Primary crisp headline */}
              <div
                style={{
                  position: "relative",
                  fontFamily: FONTS.display,
                  fontWeight: 800,
                  fontSize: isVertical ? 60 : 76,
                  lineHeight: 1.08,
                  letterSpacing: "-0.035em",
                  color: BRAND.textPrimary,
                }}
              >
                {activeCard.headline}
              </div>
            </div>

            {/* Detail line */}
            <div
              style={{
                fontFamily: FONTS.sans,
                fontWeight: 500,
                fontSize: isVertical ? 26 : 30,
                lineHeight: 1.38,
                color: BRAND.textSecondary,
                maxWidth: isVertical ? 820 : 980,
              }}
            >
              {activeCard.detail}
            </div>
          </div>
        </div>

        {/* Bottom accelerating progress strip */}
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: `repeat(${PROBLEM_CARDS.length}, 1fr)`,
              gap: 10,
            }}
          >
            {PROBLEM_CARDS.map((card, idx) => {
              const isPast = idx < activeCardIndex;
              const isCurrent = idx === activeCardIndex;
              const fillRatio = isPast
                ? 1
                : isCurrent
                  ? Math.min(1, framesSinceHit / (card.end - card.start))
                  : 0;
              return (
                <div
                  key={card.id}
                  style={{
                    height: 6,
                    borderRadius: 999,
                    backgroundColor: "rgba(255, 255, 255, 0.1)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${Math.round(fillRatio * 100)}%`,
                      height: "100%",
                      backgroundColor: card.accent,
                      boxShadow: isCurrent ? `0 0 12px ${card.accent}` : "none",
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </AbsoluteFill>

      {/* Subtle impact flash on each card slam */}
      <BeatFlash
        triggerFrame={activeCard.start}
        durationFrames={8}
        color={activeCard.accent}
        maxOpacity={0.28}
      />
    </SceneContainer>
  );
};
