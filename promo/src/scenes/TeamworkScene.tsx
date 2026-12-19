import React from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  CheckCircle2,
  Clock,
  Code2,
  Compass,
  FlaskConical,
  GitBranch,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import {
  ACT_TIMING,
  BRAND,
  MEDIA_PATHS,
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
  WindowFrame,
  useBeatPulse,
  useLayoutMode,
} from "../components/SharedMotion";

export interface TeamworkSceneProps {
  /** Optional override for scene duration (defaults to Act 6 = 300 frames). */
  durationInFrames?: number;
}

type TaskStatus = "queued" | "running" | "done";

interface RoleSpec {
  id: string;
  role: string;
  model: string;
  provider: string;
  focus: string;
  color: string;
  badge: string;
  icon: "planner" | "implementer" | "tester" | "reviewer";
}

const ROLES: readonly RoleSpec[] = [
  {
    id: "planner",
    role: "Planner",
    model: "Claude Opus 4",
    provider: "Anthropic",
    focus: "Decomposes goal into a dependency DAG & verifies handoffs",
    color: BRAND.violet,
    badge: "ARCHITECT",
    icon: "planner",
  },
  {
    id: "implementer",
    role: "Implementer",
    model: "Codex / GPT-5",
    provider: "OpenAI",
    focus: "Ships parallel features inside isolated git worktrees",
    color: BRAND.electricCyan,
    badge: "BUILDER",
    icon: "implementer",
  },
  {
    id: "tester",
    role: "Tester",
    model: "Gemini 2.5 Pro",
    provider: "Google",
    focus: "Writes unit & E2E checks and validates every build",
    color: BRAND.emerald,
    badge: "VERIFIER",
    icon: "tester",
  },
  {
    id: "reviewer",
    role: "Reviewer",
    model: "Claude Sonnet 4",
    provider: "Anthropic",
    focus: "Audits diffs, security boundaries, and merges cleanly",
    color: BRAND.amber,
    badge: "GUARDIAN",
    icon: "reviewer",
  },
];

interface DagTaskSpec {
  id: "T1" | "T2" | "T3" | "T4";
  title: string;
  role: string;
  model: string;
  color: string;
  worktree?: string;
  startRunFrame: number;
  doneFrame: number;
}

// Phase boundaries (local frames inside 300-frame Act 6)
const PHASE2_START = 96; // Roles -> DAG transition
const PHASE3_START = 212; // DAG -> Real shot-teamwork-drawer-dag.png

const DAG_TASKS: readonly DagTaskSpec[] = [
  {
    id: "T1",
    title: "Plan API & Task Graph",
    role: "Planner",
    model: "Claude Opus 4",
    color: BRAND.violet,
    startRunFrame: 102,
    doneFrame: 135, // Beat 9
  },
  {
    id: "T2",
    title: "Build Auth & Routes",
    role: "Implementer",
    model: "Codex / GPT-5",
    color: BRAND.electricCyan,
    worktree: "wt/t2-auth",
    startRunFrame: 135, // Beat 9 (parallel)
    doneFrame: 165, // Beat 11
  },
  {
    id: "T3",
    title: "Build UI & Test Suite",
    role: "Tester",
    model: "Gemini 2.5 Pro",
    color: BRAND.emerald,
    worktree: "wt/t3-ui",
    startRunFrame: 135, // Beat 9 (parallel)
    doneFrame: 180, // Beat 12
  },
  {
    id: "T4",
    title: "Review & Merge PR",
    role: "Reviewer",
    model: "Claude Sonnet 4",
    color: BRAND.amber,
    startRunFrame: 180, // Beat 12
    doneFrame: 204,
  },
];

const getTaskStatus = (frame: number, task: DagTaskSpec): TaskStatus => {
  if (frame >= task.doneFrame) return "done";
  if (frame >= task.startRunFrame) return "running";
  return "queued";
};

const RoleIcon: React.FC<{
  kind: RoleSpec["icon"];
  color: string;
  size?: number;
}> = ({ kind, color, size = 22 }) => {
  switch (kind) {
    case "planner":
      return <Compass size={size} color={color} />;
    case "implementer":
      return <Code2 size={size} color={color} />;
    case "tester":
      return <FlaskConical size={size} color={color} />;
    case "reviewer":
      return <ShieldCheck size={size} color={color} />;
  }
};

const StatusPill: React.FC<{ status: TaskStatus; accent: string; frame: number }> = ({
  status,
  accent,
  frame,
}) => {
  const spinDeg = (frame * 12) % 360;
  if (status === "done") {
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 5,
          padding: "4px 10px",
          borderRadius: 999,
          fontFamily: FONTS.mono,
          fontSize: 11,
          fontWeight: 700,
          color: BRAND.emerald,
          backgroundColor: `${BRAND.emerald}22`,
          border: `1px solid ${BRAND.emerald}66`,
        }}
      >
        <CheckCircle2 size={12} />
        DONE
      </span>
    );
  }
  if (status === "running") {
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 5,
          padding: "4px 10px",
          borderRadius: 999,
          fontFamily: FONTS.mono,
          fontSize: 11,
          fontWeight: 700,
          color: accent,
          backgroundColor: `${accent}24`,
          border: `1px solid ${accent}77`,
        }}
      >
        <span
          style={{
            display: "inline-flex",
            transform: `rotate(${spinDeg}deg)`,
          }}
        >
          <Loader2 size={12} />
        </span>
        RUNNING
      </span>
    );
  }
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
        padding: "4px 10px",
        borderRadius: 999,
        fontFamily: FONTS.mono,
        fontSize: 11,
        fontWeight: 600,
        color: BRAND.textMuted,
        backgroundColor: "rgba(100, 116, 139, 0.16)",
        border: "1px solid rgba(100, 116, 139, 0.3)",
      }}
    >
      <Clock size={12} />
      QUEUED
    </span>
  );
};

interface DagNodeCardProps {
  task: DagTaskSpec;
  frame: number;
  compact?: boolean;
  style?: React.CSSProperties;
}

const DagNodeCard: React.FC<DagNodeCardProps> = ({
  task,
  frame,
  compact = false,
  style,
}) => {
  const status = getTaskStatus(frame, task);
  const impulse = status === "running" ? getBeatImpulse(frame, 5) : 0;
  const borderColor =
    status === "done"
      ? `${BRAND.emerald}88`
      : status === "running"
        ? task.color
        : "rgba(148, 163, 184, 0.22)";

  const progress =
    status === "done"
      ? 1
      : status === "running"
        ? interpolate(
            frame,
            [task.startRunFrame, task.doneFrame],
            [0.12, 0.94],
            { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
          )
        : 0;

  return (
    <div
      style={{
        borderRadius: 18,
        padding: compact ? "14px 16px" : "18px 20px",
        backgroundColor:
          status === "running"
            ? "rgba(14, 22, 42, 0.92)"
            : "rgba(10, 15, 30, 0.86)",
        border: `1.5px solid ${borderColor}`,
        backdropFilter: "blur(16px)",
        boxShadow:
          status === "running"
            ? `0 18px 46px rgba(0,0,0,0.55), 0 0 ${26 + impulse * 18}px ${task.color}44`
            : status === "done"
              ? `0 14px 36px rgba(0,0,0,0.45), 0 0 22px ${BRAND.emerald}28`
              : "0 12px 32px rgba(0,0,0,0.35)",
        display: "flex",
        flexDirection: "column",
        gap: compact ? 8 : 10,
        transform:
          status === "running" ? `scale(${1 + impulse * 0.02})` : "scale(1)",
        ...style,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span
            style={{
              padding: "3px 8px",
              borderRadius: 7,
              fontFamily: FONTS.mono,
              fontSize: 12,
              fontWeight: 700,
              color: "#060b14",
              backgroundColor: status === "done" ? BRAND.emerald : task.color,
            }}
          >
            {task.id}
          </span>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 12,
              fontWeight: 600,
              color: task.color,
            }}
          >
            {task.role}
          </span>
        </div>
        <StatusPill status={status} accent={task.color} frame={frame} />
      </div>

      <div
        style={{
          fontFamily: FONTS.display,
          fontSize: compact ? 18 : 20,
          fontWeight: 700,
          color: BRAND.textPrimary,
          lineHeight: 1.2,
        }}
      >
        {task.title}
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          fontFamily: FONTS.mono,
          fontSize: 12,
          color: BRAND.textSecondary,
        }}
      >
        <span>{task.model}</span>
        {task.worktree && (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              color: BRAND.electricCyan,
            }}
          >
            <GitBranch size={12} />
            {task.worktree}
          </span>
        )}
      </div>

      {/* Live Progress Track */}
      <div
        style={{
          height: 4,
          borderRadius: 999,
          backgroundColor: "rgba(148, 163, 184, 0.16)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${Math.round(progress * 100)}%`,
            borderRadius: 999,
            backgroundColor: status === "done" ? BRAND.emerald : task.color,
            boxShadow: `0 0 12px ${status === "done" ? BRAND.emerald : task.color}`,
          }}
        />
      </div>
    </div>
  );
};

export const TeamworkScene: React.FC<TeamworkSceneProps> = ({
  durationInFrames = ACT_TIMING.act6.duration,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { isVertical, safeX, safeY } = useLayoutMode();
  const { impulse } = useBeatPulse(5.5);

  // Phase visibilities
  const phase1Exit = interpolate(frame, [PHASE2_START - 10, PHASE2_START + 6], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const phase2Enter = spring({
    frame: Math.max(0, frame - PHASE2_START),
    fps,
    config: { damping: 16, stiffness: 180, mass: 0.8 },
  });
  const phase2Exit = interpolate(
    frame,
    [PHASE3_START - 10, PHASE3_START + 6],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const phase2Opacity = frame >= PHASE2_START ? phase2Enter * phase2Exit : 0;

  const phase3Enter = spring({
    frame: Math.max(0, frame - PHASE3_START),
    fps,
    config: { damping: 16, stiffness: 170, mass: 0.85 },
  });
  const phase3Opacity = frame >= PHASE3_START ? phase3Enter : 0;

  // Edge activation progress for DAG
  const edgeT1Out = interpolate(frame, [130, 146], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const edgeT2Out = interpolate(frame, [162, 178], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const edgeT3Out = interpolate(frame, [176, 192], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const kenBurnsScale = interpolate(
    frame,
    [PHASE3_START, durationInFrames],
    [1.0, 1.045],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  // Traveling pulse offset along active SVG edges
  const pulseDashOffset = -((frame * 5) % 48);

  return (
    <SceneFade durationInFrames={durationInFrames} fadeInFrames={8} fadeOutFrames={8}>
      <SceneContainer
        background={BRAND.bgDeep}
        accentColor={BRAND.violet}
        secondaryColor={BRAND.electricCyan}
        gridOpacity={0.13}
      >
        <AbsoluteFill
          style={{
            padding: `${safeY}px ${safeX}px`,
            display: "flex",
            flexDirection: "column",
            gap: isVertical ? 26 : 22,
          }}
        >
          {/* Persistent Top Header */}
          <div
            style={{
              display: "flex",
              flexDirection: isVertical ? "column" : "row",
              alignItems: isVertical ? "center" : "flex-end",
              justifyContent: "space-between",
              gap: isVertical ? 16 : 24,
              flexShrink: 0,
            }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: isVertical ? "center" : "flex-start",
                gap: 12,
              }}
            >
              <BadgePill
                label="MULTI-MODEL AGENT TEAMWORK"
                accentColor={BRAND.violet}
              />
              <KineticHeadline
                lines={
                  isVertical
                    ? ["One goal.", "Four specialists."]
                    : ["One goal. Four specialists."]
                }
                accentLineIndex={isVertical ? 1 : 0}
                accentGradient={`linear-gradient(90deg, ${BRAND.violet} 0%, ${BRAND.electricCyan} 100%)`}
                fontSize={isVertical ? 54 : 58}
                align={isVertical ? "center" : "left"}
              />
            </div>

            {/* Isolated Git Worktrees Badge */}
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 10,
                padding: "11px 18px",
                borderRadius: 999,
                backgroundColor: "rgba(16, 185, 129, 0.14)",
                border: `1px solid ${BRAND.emerald}66`,
                boxShadow: `0 0 ${20 + impulse * 16}px ${BRAND.emerald}33`,
                flexShrink: 0,
              }}
            >
              <GitBranch size={18} color={BRAND.emerald} />
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: isVertical ? 13 : 14,
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  color: BRAND.emerald,
                  whiteSpace: "nowrap",
                }}
              >
                ISOLATED GIT WORKTREES
              </span>
            </div>
          </div>

          {/* Main Stage (layered phases for seamless transitions) */}
          <div style={{ position: "relative", flex: 1, minHeight: 0 }}>
            {/* PHASE 1: 4 Role-Routing Cards */}
            {phase1Exit > 0.01 && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "center",
                  gap: isVertical ? 28 : 26,
                  opacity: phase1Exit,
                  transform: `scale(${interpolate(phase1Exit, [0, 1], [0.95, 1])})`,
                }}
              >
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: isVertical
                      ? "repeat(2, minmax(0, 1fr))"
                      : "repeat(4, minmax(0, 1fr))",
                    gap: isVertical ? 20 : 22,
                  }}
                >
                  {ROLES.map((spec, idx) => {
                    const cardSpring = spring({
                      frame: Math.max(0, frame - (8 + idx * 10)),
                      fps,
                      config: { damping: 15, stiffness: 185, mass: 0.75 },
                    });
                    return (
                      <GlassCard
                        key={spec.id}
                        accentColor={spec.color}
                        background="rgba(12, 17, 34, 0.82)"
                        padding={isVertical ? 24 : 26}
                        style={{
                          opacity: cardSpring,
                          transform: `translateY(${interpolate(cardSpring, [0, 1], [34, 0])}px)`,
                          display: "flex",
                          flexDirection: "column",
                          gap: 16,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                          }}
                        >
                          <div
                            style={{
                              width: 48,
                              height: 48,
                              borderRadius: 14,
                              backgroundColor: `${spec.color}20`,
                              border: `1px solid ${spec.color}55`,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              boxShadow: `0 0 24px ${spec.color}30`,
                            }}
                          >
                            <RoleIcon kind={spec.icon} color={spec.color} size={24} />
                          </div>
                          <span
                            style={{
                              fontFamily: FONTS.mono,
                              fontSize: 11,
                              fontWeight: 700,
                              letterSpacing: "0.1em",
                              padding: "4px 9px",
                              borderRadius: 999,
                              color: spec.color,
                              backgroundColor: `${spec.color}1a`,
                              border: `1px solid ${spec.color}44`,
                            }}
                          >
                            {spec.badge}
                          </span>
                        </div>

                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          <span
                            style={{
                              fontFamily: FONTS.display,
                              fontSize: isVertical ? 26 : 28,
                              fontWeight: 800,
                              color: BRAND.textPrimary,
                            }}
                          >
                            {spec.role}
                          </span>
                          <span
                            style={{
                              fontFamily: FONTS.mono,
                              fontSize: 14,
                              fontWeight: 600,
                              color: spec.color,
                            }}
                          >
                            {spec.model}
                          </span>
                        </div>

                        <p
                          style={{
                            margin: 0,
                            fontFamily: FONTS.sans,
                            fontSize: isVertical ? 15 : 15,
                            lineHeight: 1.5,
                            color: BRAND.textSecondary,
                          }}
                        >
                          {spec.focus}
                        </p>

                        <div
                          style={{
                            marginTop: "auto",
                            paddingTop: 12,
                            borderTop: "1px solid rgba(148, 163, 184, 0.15)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            fontFamily: FONTS.mono,
                            fontSize: 12,
                            color: BRAND.textMuted,
                          }}
                        >
                          <span>ROUTE VIA ACP</span>
                          <span style={{ color: spec.color }}>● READY</span>
                        </div>
                      </GlassCard>
                    );
                  })}
                </div>

                {/* Role Routing Subtitle Strip */}
                <div
                  style={{
                    alignSelf: "center",
                    padding: "12px 24px",
                    borderRadius: 14,
                    backgroundColor: "rgba(15, 23, 42, 0.72)",
                    border: "1px solid rgba(148, 163, 184, 0.2)",
                    fontFamily: FONTS.mono,
                    fontSize: isVertical ? 14 : 15,
                    color: BRAND.textSecondary,
                    textAlign: "center",
                  }}
                >
                  Mix Claude, Codex &amp; Gemini per role — orchestrated in one live task graph
                </div>
              </div>
            )}

            {/* PHASE 2: Animated Teamwork DAG (T1 -> T2 & T3 parallel -> T4) */}
            {phase2Opacity > 0.01 && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: isVertical ? 20 : 18,
                  opacity: phase2Opacity,
                  transform: `scale(${interpolate(phase2Enter, [0, 1], [0.96, 1])})`,
                }}
              >
                {/* Compact Active Roster Bar */}
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: isVertical ? "center" : "space-between",
                    alignItems: "center",
                    gap: 12,
                    padding: "12px 18px",
                    borderRadius: 14,
                    backgroundColor: "rgba(11, 17, 32, 0.82)",
                    border: "1px solid rgba(148, 163, 184, 0.2)",
                    flexShrink: 0,
                  }}
                >
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
                    {ROLES.map((r) => (
                      <span
                        key={r.id}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 7,
                          fontFamily: FONTS.mono,
                          fontSize: 13,
                          color: BRAND.textPrimary,
                        }}
                      >
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: 999,
                            backgroundColor: r.color,
                            boxShadow: `0 0 10px ${r.color}`,
                          }}
                        />
                        <strong>{r.role}</strong>
                        <span style={{ color: BRAND.textMuted }}>· {r.model}</span>
                      </span>
                    ))}
                  </div>
                  <span
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 12,
                      fontWeight: 700,
                      color: BRAND.electricCyan,
                      letterSpacing: "0.08em",
                    }}
                  >
                    PARALLEL FAN-OUT ACTIVE
                  </span>
                </div>

                {/* DAG Graph Canvas */}
                <GlassCard
                  accentColor={BRAND.electricCyan}
                  background="rgba(8, 13, 26, 0.78)"
                  padding={isVertical ? 24 : 28}
                  style={{
                    position: "relative",
                    flex: 1,
                    minHeight: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                  }}
                >
                  {isVertical ? (
                    /* VERTICAL 9:16 TOP-TO-BOTTOM DAG */
                    <div
                      style={{
                        position: "relative",
                        width: "100%",
                        height: "100%",
                        maxWidth: 880,
                        maxHeight: 920,
                      }}
                    >
                      <svg
                        viewBox="0 0 880 920"
                        style={{
                          position: "absolute",
                          inset: 0,
                          width: "100%",
                          height: "100%",
                          pointerEvents: "none",
                        }}
                      >
                        {/* T1 -> T2 (left) */}
                        <path
                          d="M 440 200 C 440 290, 215 270, 215 355"
                          fill="none"
                          stroke="rgba(148,163,184,0.22)"
                          strokeWidth="3"
                        />
                        <path
                          d="M 440 200 C 440 290, 215 270, 215 355"
                          fill="none"
                          stroke={BRAND.electricCyan}
                          strokeWidth="3.5"
                          strokeDasharray="12 12"
                          strokeDashoffset={pulseDashOffset}
                          opacity={edgeT1Out}
                        />
                        {/* T1 -> T3 (right) */}
                        <path
                          d="M 440 200 C 440 290, 665 270, 665 355"
                          fill="none"
                          stroke="rgba(148,163,184,0.22)"
                          strokeWidth="3"
                        />
                        <path
                          d="M 440 200 C 440 290, 665 270, 665 355"
                          fill="none"
                          stroke={BRAND.emerald}
                          strokeWidth="3.5"
                          strokeDasharray="12 12"
                          strokeDashoffset={pulseDashOffset}
                          opacity={edgeT1Out}
                        />
                        {/* T2 -> T4 */}
                        <path
                          d="M 215 560 C 215 650, 440 630, 440 715"
                          fill="none"
                          stroke="rgba(148,163,184,0.22)"
                          strokeWidth="3"
                        />
                        <path
                          d="M 215 560 C 215 650, 440 630, 440 715"
                          fill="none"
                          stroke={BRAND.amber}
                          strokeWidth="3.5"
                          strokeDasharray="12 12"
                          strokeDashoffset={pulseDashOffset}
                          opacity={edgeT2Out}
                        />
                        {/* T3 -> T4 */}
                        <path
                          d="M 665 560 C 665 650, 440 630, 440 715"
                          fill="none"
                          stroke="rgba(148,163,184,0.22)"
                          strokeWidth="3"
                        />
                        <path
                          d="M 665 560 C 665 650, 440 630, 440 715"
                          fill="none"
                          stroke={BRAND.amber}
                          strokeWidth="3.5"
                          strokeDasharray="12 12"
                          strokeDashoffset={pulseDashOffset}
                          opacity={edgeT3Out}
                        />
                      </svg>

                      {/* T1 Top Center */}
                      <DagNodeCard
                        task={DAG_TASKS[0]}
                        frame={frame}
                        style={{
                          position: "absolute",
                          top: 18,
                          left: "50%",
                          transform: "translateX(-50%)",
                          width: 440,
                        }}
                      />
                      {/* T2 Mid Left */}
                      <DagNodeCard
                        task={DAG_TASKS[1]}
                        frame={frame}
                        compact
                        style={{
                          position: "absolute",
                          top: 360,
                          left: 12,
                          width: 410,
                        }}
                      />
                      {/* T3 Mid Right */}
                      <DagNodeCard
                        task={DAG_TASKS[2]}
                        frame={frame}
                        compact
                        style={{
                          position: "absolute",
                          top: 360,
                          right: 12,
                          width: 410,
                        }}
                      />
                      {/* T4 Bottom Center */}
                      <DagNodeCard
                        task={DAG_TASKS[3]}
                        frame={frame}
                        style={{
                          position: "absolute",
                          bottom: 18,
                          left: "50%",
                          transform: "translateX(-50%)",
                          width: 440,
                        }}
                      />
                    </div>
                  ) : (
                    /* LANDSCAPE 16:9 LEFT-TO-RIGHT DAG */
                    <div
                      style={{
                        position: "relative",
                        width: "100%",
                        height: "100%",
                        maxWidth: 1620,
                        maxHeight: 500,
                      }}
                    >
                      <svg
                        viewBox="0 0 1620 500"
                        style={{
                          position: "absolute",
                          inset: 0,
                          width: "100%",
                          height: "100%",
                          pointerEvents: "none",
                        }}
                      >
                        {/* T1 -> T2 (top) */}
                        <path
                          d="M 410 250 C 505 250, 505 125, 595 125"
                          fill="none"
                          stroke="rgba(148,163,184,0.22)"
                          strokeWidth="3.5"
                        />
                        <path
                          d="M 410 250 C 505 250, 505 125, 595 125"
                          fill="none"
                          stroke={BRAND.electricCyan}
                          strokeWidth="4"
                          strokeDasharray="12 12"
                          strokeDashoffset={pulseDashOffset}
                          opacity={edgeT1Out}
                        />
                        {/* T1 -> T3 (bottom) */}
                        <path
                          d="M 410 250 C 505 250, 505 375, 595 375"
                          fill="none"
                          stroke="rgba(148,163,184,0.22)"
                          strokeWidth="3.5"
                        />
                        <path
                          d="M 410 250 C 505 250, 505 375, 595 375"
                          fill="none"
                          stroke={BRAND.emerald}
                          strokeWidth="4"
                          strokeDasharray="12 12"
                          strokeDashoffset={pulseDashOffset}
                          opacity={edgeT1Out}
                        />
                        {/* T2 -> T4 */}
                        <path
                          d="M 1025 125 C 1115 125, 1115 250, 1210 250"
                          fill="none"
                          stroke="rgba(148,163,184,0.22)"
                          strokeWidth="3.5"
                        />
                        <path
                          d="M 1025 125 C 1115 125, 1115 250, 1210 250"
                          fill="none"
                          stroke={BRAND.amber}
                          strokeWidth="4"
                          strokeDasharray="12 12"
                          strokeDashoffset={pulseDashOffset}
                          opacity={edgeT2Out}
                        />
                        {/* T3 -> T4 */}
                        <path
                          d="M 1025 375 C 1115 375, 1115 250, 1210 250"
                          fill="none"
                          stroke="rgba(148,163,184,0.22)"
                          strokeWidth="3.5"
                        />
                        <path
                          d="M 1025 375 C 1115 375, 1115 250, 1210 250"
                          fill="none"
                          stroke={BRAND.amber}
                          strokeWidth="4"
                          strokeDasharray="12 12"
                          strokeDashoffset={pulseDashOffset}
                          opacity={edgeT3Out}
                        />
                      </svg>

                      {/* T1 Left Center */}
                      <DagNodeCard
                        task={DAG_TASKS[0]}
                        frame={frame}
                        style={{
                          position: "absolute",
                          left: 16,
                          top: "50%",
                          transform: "translateY(-50%)",
                          width: 390,
                        }}
                      />
                      {/* T2 Top Center */}
                      <DagNodeCard
                        task={DAG_TASKS[1]}
                        frame={frame}
                        style={{
                          position: "absolute",
                          left: "50%",
                          top: 26,
                          transform: "translateX(-50%)",
                          width: 425,
                        }}
                      />
                      {/* T3 Bottom Center */}
                      <DagNodeCard
                        task={DAG_TASKS[2]}
                        frame={frame}
                        style={{
                          position: "absolute",
                          left: "50%",
                          bottom: 26,
                          transform: "translateX(-50%)",
                          width: 425,
                        }}
                      />
                      {/* T4 Right Center */}
                      <DagNodeCard
                        task={DAG_TASKS[3]}
                        frame={frame}
                        style={{
                          position: "absolute",
                          right: 16,
                          top: "50%",
                          transform: "translateY(-50%)",
                          width: 390,
                        }}
                      />
                    </div>
                  )}
                </GlassCard>
              </div>
            )}

            {/* PHASE 3: Real Helix Teamwork Drawer Screenshot Proof */}
            {phase3Opacity > 0.01 && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: isVertical ? 28 : 18,
                  opacity: phase3Opacity,
                  transform: `translateY(${interpolate(phase3Enter, [0, 1], [28, 0])}px) scale(${interpolate(phase3Enter, [0, 1], [0.96, 1])})`,
                }}
              >
                {/* Completed Tasks Summary Strip (especially helpful to balance vertical 9:16) */}
                <div
                  style={{
                    width: "100%",
                    maxWidth: isVertical ? 940 : 1240,
                    display: "grid",
                    gridTemplateColumns: isVertical
                      ? "repeat(2, minmax(0, 1fr))"
                      : "repeat(4, minmax(0, 1fr))",
                    gap: 12,
                    flexShrink: 0,
                  }}
                >
                  {DAG_TASKS.map((t) => (
                    <div
                      key={t.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        padding: "10px 14px",
                        borderRadius: 12,
                        backgroundColor: "rgba(12, 18, 34, 0.86)",
                        border: `1px solid ${BRAND.emerald}55`,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                        <CheckCircle2 size={16} color={BRAND.emerald} />
                        <span
                          style={{
                            fontFamily: FONTS.mono,
                            fontSize: 13,
                            fontWeight: 700,
                            color: BRAND.textPrimary,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {t.id} · {t.role}
                        </span>
                      </div>
                      <span
                        style={{
                          fontFamily: FONTS.mono,
                          fontSize: 11,
                          color: BRAND.emerald,
                          flexShrink: 0,
                        }}
                      >
                        PASS
                      </span>
                    </div>
                  ))}
                </div>

                {/* Real Helix Teamwork Drawer DAG Screenshot (2560x1440 = 16:9) */}
                <WindowFrame
                  title="Helix Teamwork Drawer — Live DAG & Worktree Orchestration"
                  badge="4/4 TASKS COMPLETE"
                  accentColor={BRAND.electricCyan}
                  style={{
                    width: isVertical ? "100%" : 1220,
                    maxWidth: "100%",
                    aspectRatio: "16 / 9",
                    maxHeight: isVertical ? 600 : 660,
                  }}
                >
                  <div
                    style={{
                      width: "100%",
                      height: "100%",
                      overflow: "hidden",
                      backgroundColor: "#060b14",
                    }}
                  >
                    <Img
                      src={staticFile(MEDIA_PATHS.shotTeamworkDag)}
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        transform: `scale(${kenBurnsScale})`,
                      }}
                    />
                  </div>
                </WindowFrame>

                {isVertical && (
                  <GlassCard
                    accentColor={BRAND.emerald}
                    padding="18px 24px"
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 16,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <GitBranch size={22} color={BRAND.emerald} />
                      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <span
                          style={{
                            fontFamily: FONTS.display,
                            fontSize: 18,
                            fontWeight: 700,
                            color: BRAND.textPrimary,
                          }}
                        >
                          Zero Merge Conflicts
                        </span>
                        <span
                          style={{
                            fontFamily: FONTS.sans,
                            fontSize: 14,
                            color: BRAND.textSecondary,
                          }}
                        >
                          Every parallel worker runs in its own isolated git worktree
                        </span>
                      </div>
                    </div>
                  </GlassCard>
                )}
              </div>
            )}
          </div>
        </AbsoluteFill>

        {/* Beat-synced status-flip flashes */}
        <BeatFlash triggerFrame={135} color={BRAND.electricCyan} maxOpacity={0.28} durationFrames={12} />
        <BeatFlash triggerFrame={180} color={BRAND.emerald} maxOpacity={0.28} durationFrames={12} />
        <BeatFlash triggerFrame={PHASE3_START} color={BRAND.violet} maxOpacity={0.32} durationFrames={14} />
      </SceneContainer>
    </SceneFade>
  );
};

export default TeamworkScene;
