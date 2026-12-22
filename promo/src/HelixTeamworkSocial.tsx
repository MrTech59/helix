import React from "react";
import {
  AbsoluteFill,
  Audio,
  OffthreadVideo,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  CheckCircle2,
  Code2,
  Compass,
  FlaskConical,
  GitBranch,
  RotateCcw,
  Server,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { BRAND } from "./design/tokens";
import { FONTS } from "./design/fonts";
import { HelixLogo } from "./components/HelixLogo";

export const TEAMWORK_SOCIAL_FRAMES = 1440; // 48.0s @ 30 FPS

const INTRO_DURATION = 75; // 0.0s – 2.5s
const WALKTHROUGH_START = 75;
const WALKTHROUGH_DURATION = 1260; // 2.5s – 44.5s (42.0s)
const OUTRO_START = 1335; // 44.5s – 48.0s (3.5s)
const OUTRO_DURATION = 105;

interface CalloutStep {
  readonly num: string;
  readonly title: string;
  readonly subtitle: string;
  readonly accent: string;
  readonly startFrame: number; // global frame
  readonly endFrame: number; // global frame
}

const CALLOUT_STEPS: readonly CalloutStep[] = [
  {
    num: "01",
    title: "Multi-Model Team Plan",
    subtitle: "Decompose goals across Planner, Implementer, Tester & Reviewer roles",
    accent: BRAND.violet,
    startFrame: 78,
    endFrame: 245,
  },
  {
    num: "02",
    title: "Interactive Execution Graph (DAG)",
    subtitle: "Stage 1: Parallel Implementers running in isolated git worktrees",
    accent: BRAND.electricCyan,
    startFrame: 245,
    endFrame: 355,
  },
  {
    num: "03",
    title: "Cross-OS Remote Dispatch",
    subtitle: "Stage 2: Tester auto-dispatched to remote proxmox-linux worker node",
    accent: BRAND.emerald,
    startFrame: 355,
    endFrame: 445,
  },
  {
    num: "04",
    title: "Auto-Rework Loop on Failure",
    subtitle: "Bug caught on Linux → redirects back to Implementer until tests pass",
    accent: BRAND.amber,
    startFrame: 445,
    endFrame: 660,
  },
  {
    num: "05",
    title: "Verified & Security Audited",
    subtitle: "Re-tested 14/14 on Linux → Reviewer audits diffs before merge",
    accent: BRAND.emerald,
    startFrame: 660,
    endFrame: 810,
  },
  {
    num: "06",
    title: "Tasks & One-Click Worktree Merge",
    subtitle: "Inspect every task, isolated branch & merge cleanly into main",
    accent: BRAND.cyan,
    startFrame: 810,
    endFrame: 1005,
  },
  {
    num: "07",
    title: "Distributed Worker Transcripts",
    subtitle: "Live outputs from local Windows & remote Linux worker nodes",
    accent: BRAND.emerald,
    startFrame: 1005,
    endFrame: 1155,
  },
  {
    num: "08",
    title: "Shared Handoff & Rework Feed",
    subtitle: "Full audit trail: rework requests, fixes, test findings & sign-off",
    accent: BRAND.violet,
    startFrame: 1155,
    endFrame: 1332,
  },
];

const ROLE_PILLS = [
  { label: "Planner", model: "Gemini 3.5 Pro", color: BRAND.violet, Icon: Compass },
  { label: "Implementer", model: "Claude Sonnet 4.5", color: BRAND.electricCyan, Icon: Code2 },
  { label: "Tester", model: "Codex · proxmox-linux", color: BRAND.emerald, Icon: FlaskConical },
  { label: "Reviewer", model: "Claude Opus 4", color: BRAND.amber, Icon: ShieldCheck },
] as const;

const IntroCard: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({ frame, fps, config: { damping: 18, stiffness: 140 } });
  const exitOpacity = interpolate(frame, [INTRO_DURATION - 12, INTRO_DURATION], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(ellipse 80% 70% at 50% 42%, #0e1c36 0%, ${BRAND.bgDeep} 68%)`,
        opacity: exitOpacity,
        justifyContent: "center",
        alignItems: "center",
        fontFamily: FONTS.display,
      }}
    >
      {/* Subtle architectural grid */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage:
            "linear-gradient(rgba(56,189,248,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(56,189,248,0.06) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
          maskImage: "radial-gradient(ellipse at center, black 35%, transparent 80%)",
        }}
      />

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 26,
          transform: `translateY(${interpolate(enter, [0, 1], [28, 0])}px) scale(${interpolate(enter, [0, 1], [0.96, 1])})`,
          opacity: enter,
          zIndex: 2,
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
            padding: "8px 18px",
            borderRadius: 999,
            border: "1px solid rgba(56, 189, 248, 0.35)",
            background: "rgba(13, 25, 45, 0.75)",
            color: BRAND.electricCyan,
            fontSize: 15,
            fontWeight: 700,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            fontFamily: FONTS.mono,
          }}
        >
          <Sparkles size={16} />
          Helix ACP Harness
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <HelixLogo size={76} />
          <div
            style={{
              fontSize: 74,
              fontWeight: 800,
              letterSpacing: "-0.03em",
              color: BRAND.textPrimary,
              lineHeight: 1.05,
            }}
          >
            Multi-Model Agent Teamwork
          </div>
        </div>

        <div
          style={{
            fontSize: 26,
            color: BRAND.textSecondary,
            fontWeight: 500,
            maxWidth: 1020,
            textAlign: "center",
          }}
        >
          Execution Graph (DAG) · Auto-Rework Until Tests Pass · Isolated Worktrees · Remote Nodes
        </div>

        <div style={{ display: "flex", gap: 16, marginTop: 12 }}>
          {ROLE_PILLS.map((pill, idx) => {
            const pSpring = spring({
              frame: Math.max(0, frame - 10 - idx * 5),
              fps,
              config: { damping: 16, stiffness: 170 },
            });
            const Icon = pill.Icon;
            return (
              <div
                key={pill.label}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "12px 18px",
                  borderRadius: 14,
                  border: `1px solid ${pill.color}55`,
                  background: "rgba(11, 19, 34, 0.88)",
                  boxShadow: `0 0 24px ${pill.color}22`,
                  transform: `translateY(${interpolate(pSpring, [0, 1], [18, 0])}px)`,
                  opacity: pSpring,
                }}
              >
                <Icon size={18} color={pill.color} />
                <div style={{ display: "flex", flexDirection: "column" }}>
                  <span style={{ fontSize: 15, fontWeight: 700, color: BRAND.textPrimary }}>
                    {pill.label}
                  </span>
                  <span style={{ fontSize: 13, fontFamily: FONTS.mono, color: pill.color }}>
                    {pill.model}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const CalloutOverlay: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const active = CALLOUT_STEPS.find(
    (s) => frame >= s.startFrame && frame < s.endFrame,
  );
  if (!active) return null;

  const localFrame = frame - active.startFrame;
  const remaining = active.endFrame - frame;
  const enter = spring({
    frame: localFrame,
    fps,
    config: { damping: 20, stiffness: 200 },
  });
  const fadeOut = interpolate(remaining, [0, 10], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const progress =
    (frame - WALKTHROUGH_START) / Math.max(1, WALKTHROUGH_DURATION);

  return (
    <div
      style={{
        position: "absolute",
        left: 26,
        bottom: 24,
        zIndex: 40,
        display: "flex",
        flexDirection: "column",
        gap: 8,
        maxWidth: 430,
        opacity: enter * fadeOut,
        transform: `translateY(${interpolate(enter, [0, 1], [14, 0])}px)`,
        fontFamily: FONTS.sans,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 14,
          padding: "13px 18px",
          borderRadius: 16,
          background: "rgba(6, 12, 24, 0.90)",
          border: `1px solid ${active.accent}66`,
          boxShadow: `0 12px 34px rgba(0, 0, 0, 0.55), 0 0 24px ${active.accent}24`,
          backdropFilter: "blur(12px)",
        }}
      >
        <div
          style={{
            width: 36,
            height: 36,
            borderRadius: 10,
            background: `${active.accent}22`,
            border: `1px solid ${active.accent}77`,
            color: active.accent,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontFamily: FONTS.mono,
            fontWeight: 800,
            fontSize: 14,
            flexShrink: 0,
          }}
        >
          {active.num}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          <div
            style={{
              fontSize: 17,
              fontWeight: 700,
              color: BRAND.textPrimary,
              letterSpacing: "-0.01em",
              lineHeight: 1.2,
            }}
          >
            {active.title}
          </div>
          <div
            style={{
              fontSize: 13.5,
              color: BRAND.textSecondary,
              lineHeight: 1.35,
            }}
          >
            {active.subtitle}
          </div>
        </div>
      </div>

      {/* Subtle progress bar */}
      <div
        style={{
          height: 3,
          width: "100%",
          borderRadius: 999,
          background: "rgba(148, 163, 184, 0.16)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${Math.min(100, Math.max(0, progress * 100))}%`,
            background: `linear-gradient(90deg, ${BRAND.electricCyan}, ${BRAND.violet}, ${BRAND.emerald})`,
          }}
        />
      </div>
    </div>
  );
};

const OutroCard: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({ frame, fps, config: { damping: 18, stiffness: 150 } });
  const features = [
    { label: "Interactive Execution Graph (DAG)", color: BRAND.electricCyan, Icon: CheckCircle2 },
    { label: "Auto-Rework Loops Until Bugs Are Fixed", color: BRAND.amber, Icon: RotateCcw },
    { label: "Isolated Git Worktrees & Crash Resume", color: BRAND.cyan, Icon: GitBranch },
    { label: "Linux / macOS / Windows / Docker Nodes", color: BRAND.emerald, Icon: Server },
  ] as const;

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(ellipse 80% 70% at 50% 45%, #0f1d38 0%, ${BRAND.bgDeep} 70%)`,
        justifyContent: "center",
        alignItems: "center",
        fontFamily: FONTS.display,
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage:
            "linear-gradient(rgba(56,189,248,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(56,189,248,0.05) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
          maskImage: "radial-gradient(ellipse at center, black 35%, transparent 80%)",
        }}
      />

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 28,
          opacity: enter,
          transform: `scale(${interpolate(enter, [0, 1], [0.95, 1])})`,
          zIndex: 2,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <HelixLogo size={78} />
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span
              style={{
                fontSize: 66,
                fontWeight: 800,
                color: BRAND.textPrimary,
                letterSpacing: "-0.03em",
                lineHeight: 1,
              }}
            >
              Helix ACP Harness
            </span>
            <span
              style={{
                fontSize: 22,
                color: BRAND.electricCyan,
                fontFamily: FONTS.mono,
                marginTop: 6,
              }}
            >
              Multi-Model Agent Teamwork · Open Source
            </span>
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 14,
            marginTop: 8,
          }}
        >
          {features.map((feat, idx) => {
            const fSpring = spring({
              frame: Math.max(0, frame - 8 - idx * 4),
              fps,
              config: { damping: 18, stiffness: 180 },
            });
            const Icon = feat.Icon;
            return (
              <div
                key={feat.label}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "14px 20px",
                  borderRadius: 14,
                  background: "rgba(11, 19, 34, 0.88)",
                  border: `1px solid ${feat.color}44`,
                  opacity: fSpring,
                  transform: `translateY(${interpolate(fSpring, [0, 1], [12, 0])}px)`,
                }}
              >
                <Icon size={20} color={feat.color} />
                <span style={{ fontSize: 18, fontWeight: 600, color: BRAND.textPrimary }}>
                  {feat.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const HelixTeamworkSocial: React.FC = () => {
  const frame = useCurrentFrame();

  const videoFadeIn = interpolate(
    frame,
    [WALKTHROUGH_START, WALKTHROUGH_START + 12],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const videoFadeOut = interpolate(
    frame,
    [OUTRO_START - 12, OUTRO_START],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bgDeep }}>
      <Audio src={staticFile("audio/teamwork-social.wav")} />

      <Sequence from={0} durationInFrames={INTRO_DURATION}>
        <IntroCard />
      </Sequence>

      <Sequence from={WALKTHROUGH_START} durationInFrames={WALKTHROUGH_DURATION}>
        <AbsoluteFill
          style={{
            opacity: videoFadeIn * videoFadeOut,
            backgroundColor: BRAND.bgDeep,
          }}
        >
          <OffthreadVideo
            src={staticFile("media/raw-teamwork-1080p.mp4")}
            muted
            playbackRate={0.94}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
            }}
          />
        </AbsoluteFill>
      </Sequence>

      <CalloutOverlay />

      <Sequence from={OUTRO_START} durationInFrames={OUTRO_DURATION}>
        <OutroCard />
      </Sequence>
    </AbsoluteFill>
  );
};
