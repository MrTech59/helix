import React from "react";
import {
  AbsoluteFill,
  Easing,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  AlertTriangle,
  Bell,
  Brain,
  CheckCircle2,
  Compass,
  FolderGit2,
  GitBranch,
  GitFork,
  GitPullRequest,
  Inbox,
  LayoutGrid,
  Loader2,
  MessageSquare,
  MousePointer2,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import { BRAND, HELIX_PROMO_CUES, PromoFormat } from "../design/tokens";
import { FONTS } from "../design/fonts";
import {
  CinematicBackdrop,
  CinematicStage,
  EditorialCaption,
  useLayoutMode,
  useSafeZone,
} from "../components/SharedMotion";
import { HelixLogo } from "../components/HelixLogo";

export interface WorkstreamCardData {
  title: string;
  project: string;
  branch: string;
  node?: string;
  status: "running" | "done";
  runningPreview: string;
  donePreview: string;
}

export const DEMO_WORKSTREAMS: readonly WorkstreamCardData[] = [
  {
    title: "Review PR #59",
    project: "helix-acp",
    branch: "fix/pr-59-review",
    status: "done",
    runningPreview: "Auditing diff across 14 files & running vitest suite…",
    donePreview: "Verdict: Ready to approve — all 137 test suites passing.",
  },
  {
    title: "Polish dark mode contrast",
    project: "helix-acp",
    branch: "feat/contrast-polish",
    status: "done",
    runningPreview: "Tuning border tokens & glass contrast in SessionView…",
    donePreview: "Updated border tokens across SessionView & workstreams.",
  },
  {
    title: "Linux integration QA",
    project: "cloud-workers",
    branch: "refactor/auth-v2",
    node: "proxmox-linux",
    status: "running",
    runningPreview: "Running cargo test --workspace on Linux remote worker…",
    donePreview: "All 64 Rust workspace integration tests green on Linux.",
  },
];

export const CAPTAIN_PROMPT_FULL =
  "Fix PR #59, polish dark mode contrast, and test on the Linux remote worker.";

/** Authentic Helix Simple | Advanced segmented pill toggle with tactile press bounce. */
export const ModeTogglePill: React.FC<{
  mode: "simple" | "advanced";
  highlightPulse?: number;
  scale?: number;
  pressScale?: number;
}> = ({ mode, highlightPulse = 0, scale = 1, pressScale = 1 }) => {
  const isSimple = mode === "simple";
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: 3,
        borderRadius: 999,
        backgroundColor: "rgba(11, 18, 34, 0.94)",
        border: `1px solid ${
          isSimple
            ? "rgba(56, 189, 248, 0.65)"
            : "rgba(148, 163, 184, 0.34)"
        }`,
        boxShadow:
          highlightPulse > 0.01
            ? `0 0 ${28 * highlightPulse}px rgba(0, 217, 255, ${0.72 * highlightPulse}), inset 0 1px 0 rgba(255, 255, 255, 0.14)`
            : "inset 0 1px 0 rgba(255, 255, 255, 0.08)",
        transform: `scale(${scale * pressScale})`,
        fontFamily: FONTS.sans,
      }}
    >
      <div
        style={{
          padding: "5px 14px",
          borderRadius: 999,
          fontSize: 13,
          fontWeight: 600,
          backgroundColor: isSimple ? "rgba(0, 217, 255, 0.24)" : "transparent",
          color: isSimple ? "#e0f7ff" : BRAND.textMuted,
          border: isSimple
            ? "1px solid rgba(0, 217, 255, 0.55)"
            : "1px solid transparent",
          boxShadow: isSimple ? "0 0 14px rgba(0, 217, 255, 0.28)" : "none",
        }}
      >
        Simple
      </div>
      <div
        style={{
          padding: "5px 14px",
          borderRadius: 999,
          fontSize: 13,
          fontWeight: 600,
          backgroundColor: !isSimple
            ? "rgba(139, 92, 246, 0.28)"
            : "transparent",
          color: !isSimple ? "#ede9fe" : BRAND.textMuted,
          border: !isSimple
            ? "1px solid rgba(139, 92, 246, 0.5)"
            : "1px solid transparent",
        }}
      >
        Advanced
      </div>
    </div>
  );
};

interface LogEntry {
  time: string;
  level: "INFO" | "WARN" | "ALERT" | "DIFF" | "PASS";
  msg: string;
}

const PANE_LOGS: readonly (readonly LogEntry[])[] = [
  [
    { time: "15:12:01", level: "INFO", msg: "checkout fix/pr-59-review (worktree #1)" },
    { time: "15:12:02", level: "DIFF", msg: "src/components/SessionView.tsx (+42 -11)" },
    { time: "15:12:03", level: "WARN", msg: "awaiting permission: npm test -- --run" },
    { time: "15:12:04", level: "ALERT", msg: "PR #59 CI check pending (ubuntu-latest)" },
    { time: "15:12:05", level: "INFO", msg: "vitest: 112/137 suites passed (18.4s)" },
    { time: "15:12:06", level: "DIFF", msg: "src/api.ts (+18 -4) rpc contract match" },
    { time: "15:12:07", level: "WARN", msg: "stale review thread on line 284" },
    { time: "15:12:08", level: "INFO", msg: "eslint: 0 errors, 1 warning suppressed" },
    { time: "15:12:09", level: "PASS", msg: "typecheck clean: tsc --noEmit (0.9s)" },
    { time: "15:12:10", level: "INFO", msg: "acp::tool_call read_file crates/core/db.rs" },
  ],
  [
    { time: "15:12:01", level: "INFO", msg: "ssh proxmox-linux -> /srv/helix-workers" },
    { time: "15:12:02", level: "INFO", msg: "compiling helix-core v0.1.105 (release)" },
    { time: "15:12:03", level: "WARN", msg: "awaiting permission: cargo test --workspace" },
    { time: "15:12:04", level: "INFO", msg: "proxmox-linux heartbeat ok (load 4.21)" },
    { time: "15:12:05", level: "INFO", msg: "running 64 tests in helix_core::acp_tests" },
    { time: "15:12:06", level: "ALERT", msg: "retry backoff on websocket_reconnect_test" },
    { time: "15:12:07", level: "INFO", msg: "worker_pool: 3/4 slots busy · 62% CPU" },
    { time: "15:12:08", level: "PASS", msg: "test acp::session_resume ... ok (142ms)" },
    { time: "15:12:09", level: "INFO", msg: "streaming stdout -> remote_sync_bridge" },
    { time: "15:12:10", level: "PASS", msg: "test db::worktree_isolation ... ok (88ms)" },
  ],
  [
    { time: "15:12:01", level: "DIFF", msg: "src/themes.ts: +14 border contrast tokens" },
    { time: "15:12:02", level: "WARN", msg: "worktree dirty: 14 files changed in src/" },
    { time: "15:12:03", level: "INFO", msg: "checking WCAG AA contrast >= 4.5:1" },
    { time: "15:12:04", level: "DIFF", msg: "CaptainWorkstreamsDrawer.tsx (+29 -12)" },
    { time: "15:12:05", level: "INFO", msg: "vite build: dist/assets/index.js 412 kB" },
    { time: "15:12:06", level: "ALERT", msg: "light-theme popover border below 3.2:1" },
    { time: "15:12:07", level: "DIFF", msg: "adjusted --border-subtle -> 0.22 alpha" },
    { time: "15:12:08", level: "PASS", msg: "screenshot diff: dark & light verified" },
    { time: "15:12:09", level: "INFO", msg: "git status: 4 staged, 0 untracked" },
    { time: "15:12:10", level: "PASS", msg: "contrast audit: 100% AA / AAA pass" },
  ],
  [
    { time: "15:12:01", level: "INFO", msg: "acp_client::stream 20 turns · 123 steps" },
    { time: "15:12:02", level: "ALERT", msg: "Inbox: 2 questions, 1 permission, 1 CI" },
    { time: "15:12:03", level: "INFO", msg: "prompt_cache_hit: 98.4% (6.6M tok)" },
    { time: "15:12:04", level: "WARN", msg: "rate-limit headroom 74% (anthropic-sonnet)" },
    { time: "15:12:05", level: "INFO", msg: "event_bus -> ui-preferences-updated" },
    { time: "15:12:06", level: "INFO", msg: "memory_index: 3 workspace rules loaded" },
    { time: "15:12:07", level: "WARN", msg: "4 concurrent sessions awaiting attention" },
    { time: "15:12:08", level: "INFO", msg: "captain::coordinator heartbeat synced" },
    { time: "15:12:09", level: "PASS", msg: "git worktree prune: 0 orphaned refs" },
    { time: "15:12:10", level: "INFO", msg: "telemetry flush ok · $0.42 session cost" },
  ],
];

const CHAOS_TOASTS = [
  { title: "Permission Required", detail: "ws-3 wants to run cargo test --workspace", color: BRAND.amber },
  { title: "PR #59 CI Pending", detail: "ubuntu-latest check queued (2m 14s)", color: BRAND.rose },
  { title: "Worktree Dirty", detail: "14 uncommitted files in feat/contrast-polish", color: BRAND.violet },
  { title: "4 Items Need Attention", detail: "2 questions · 1 permission · 1 build warning", color: BRAND.amber },
] as const;

const levelColor = (level: LogEntry["level"]): string => {
  switch (level) {
    case "WARN":
      return "#fbbf24";
    case "ALERT":
      return "#fb7185";
    case "DIFF":
      return "#c4b5fd";
    case "PASS":
      return "#34d399";
    default:
      return "#38bdf8";
  }
};

/**
 * Dense, high-energy Advanced Mode / Mission Control surface.
 * Supports both "chaos" mode (scrolling logs, pulsing alerts, escalating toasts)
 * and "synced" mode (organized live Mission Control mirroring Captain's 3 workstreams).
 */
export const AdvancedModeSurface: React.FC<{
  frame: number;
  chaosIntensity?: number;
  compact?: boolean;
  alertFrames?: readonly number[];
  liveMode?: "chaos" | "synced";
  workstreamsDoneCount?: number;
}> = ({
  frame,
  chaosIntensity = 1,
  compact = false,
  alertFrames = [24, 54, 84, 114],
  liveMode = "chaos",
  workstreamsDoneCount = 0,
}) => {
  const { fps } = useVideoConfig();
  const isSynced = liveMode === "synced";

  // Crisp micro-shake impulse on each alert hit frame in chaos mode
  let hitImpulse = 0;
  if (!isSynced && chaosIntensity > 0) {
    for (const af of alertFrames) {
      const d = frame - af;
      if (d >= 0 && d < 12) {
        hitImpulse = Math.max(hitImpulse, Math.exp(-d * 0.35));
      }
    }
  }

  const jitterX =
    !isSynced && chaosIntensity > 0
      ? (Math.sin(frame * 1.9) * 1.6 + Math.sin(frame * 4.7) * 3.8 * hitImpulse) *
        chaosIntensity
      : 0;
  const jitterY =
    !isSynced && chaosIntensity > 0
      ? (Math.cos(frame * 2.3) * 1.2 + Math.cos(frame * 5.1) * 2.6 * hitImpulse) *
        chaosIntensity
      : 0;

  const tabs = [
    "Mission Control",
    isSynced ? "Inbox (0)" : "Inbox (4)",
    "PR #59 · helix-acp",
    "auth-v2 · cloud-workers",
    "fix/contrast",
    "linux-qa-logs",
    "Terminal #3",
  ];

  // Live scrolling offset & incrementing counters
  const scrollPx = (frame * (isSynced ? 0.55 : 1.35)) % 140;
  const liveSteps = 123 + Math.floor(frame * 0.35);
  const liveTokens = (6.6 + frame * 0.004).toFixed(2);

  const panes = isSynced
    ? [
        {
          title: "PR #59 · Review",
          badge: workstreamsDoneCount >= 1 ? "DONE ✓" : "RUNNING",
          color: workstreamsDoneCount >= 1 ? BRAND.emerald : BRAND.electricCyan,
          progress: workstreamsDoneCount >= 1 ? 100 : 74 + Math.sin(frame * 0.12) * 8,
          done: workstreamsDoneCount >= 1,
        },
        {
          title: "contrast-polish",
          badge: workstreamsDoneCount >= 2 ? "DONE ✓" : "RUNNING",
          color: workstreamsDoneCount >= 2 ? BRAND.emerald : BRAND.violet,
          progress: workstreamsDoneCount >= 2 ? 100 : 62 + (frame % 45) * 0.65,
          done: workstreamsDoneCount >= 2,
        },
        {
          title: "Linux QA · proxmox-linux",
          badge: workstreamsDoneCount >= 3 ? "DONE ✓" : "RUNNING",
          color: workstreamsDoneCount >= 3 ? BRAND.emerald : BRAND.electricCyan,
          progress: workstreamsDoneCount >= 3 ? 100 : 54 + (frame % 60) * 0.58,
          done: workstreamsDoneCount >= 3,
        },
        {
          title: "Captain Coordinator · ACP",
          badge: "SYNCED",
          color: BRAND.emerald,
          progress: 100,
          done: true,
        },
      ]
    : [
        { title: "PR #59 · Review", badge: "WAITING", color: BRAND.amber, progress: 64, done: false },
        { title: "auth-v2 · proxmox-linux", badge: "RUNNING", color: BRAND.electricCyan, progress: 48, done: false },
        { title: "contrast-polish", badge: "14 DIFFS", color: BRAND.violet, progress: 82, done: false },
        { title: "Internal Log · ACP", badge: "STREAM", color: BRAND.rose, progress: 91, done: false },
      ];

  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        position: "relative",
        transform: `translate(${jitterX}px, ${jitterY}px)`,
      }}
    >
      {/* Crowded Tab Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "8px 14px",
          backgroundColor: "rgba(9, 13, 24, 0.96)",
          borderBottom: "1px solid rgba(148, 163, 184, 0.16)",
          overflow: "hidden",
          flexShrink: 0,
        }}
      >
        {tabs.slice(0, compact ? 4 : 7).map((tab, i) => (
          <div
            key={tab}
            style={{
              padding: "5px 10px",
              borderRadius: 6,
              fontSize: 11.5,
              fontFamily: FONTS.sans,
              fontWeight: i === 0 ? 600 : 500,
              whiteSpace: "nowrap",
              backgroundColor:
                i === 1 && !isSynced
                  ? "rgba(245, 158, 11, 0.2)"
                  : i === 0
                    ? isSynced
                      ? "rgba(0, 217, 255, 0.18)"
                      : "rgba(139, 92, 246, 0.24)"
                    : "rgba(30, 41, 59, 0.65)",
              color:
                i === 1 && !isSynced
                  ? "#fcd34d"
                  : i === 0
                    ? isSynced
                      ? "#e0f7ff"
                      : "#ede9fe"
                    : BRAND.textSecondary,
              border:
                i === 1 && !isSynced
                  ? "1px solid rgba(245, 158, 11, 0.48)"
                  : "1px solid rgba(148, 163, 184, 0.14)",
            }}
          >
            {tab}
          </div>
        ))}
      </div>

      {/* Dense Mission Control Body */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden", minHeight: 0 }}>
        {/* Left Sidebar */}
        {!compact && (
          <div
            style={{
              width: 224,
              padding: 12,
              backgroundColor: "rgba(8, 12, 22, 0.96)",
              borderRight: "1px solid rgba(148, 163, 184, 0.14)",
              display: "flex",
              flexDirection: "column",
              gap: 7,
              fontFamily: FONTS.sans,
              flexShrink: 0,
            }}
          >
            {[
              { label: "Mission Control", badge: isSynced ? "3" : "7", color: isSynced ? BRAND.electricCyan : BRAND.violet },
              { label: "Inbox", badge: isSynced ? "0" : "4", color: isSynced ? BRAND.emerald : BRAND.amber },
              { label: "Pull Requests", badge: "6", color: BRAND.cyan },
              { label: "Issues", badge: "12", color: BRAND.rose },
              { label: "Task Queue", badge: isSynced ? "3" : "5", color: BRAND.emerald },
            ].map((item) => (
              <div
                key={item.label}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "6px 10px",
                  borderRadius: 7,
                  backgroundColor: "rgba(30, 41, 59, 0.55)",
                  fontSize: 12,
                  color: BRAND.textPrimary,
                }}
              >
                <span>{item.label}</span>
                <span
                  style={{
                    padding: "1px 7px",
                    borderRadius: 999,
                    fontSize: 10.5,
                    fontWeight: 700,
                    backgroundColor: `${item.color}28`,
                    color: item.color,
                  }}
                >
                  {item.badge}
                </span>
              </div>
            ))}
            <div
              style={{
                marginTop: 8,
                fontSize: 10,
                fontWeight: 700,
                letterSpacing: "0.08em",
                color: BRAND.textMuted,
              }}
            >
              ACTIVE WORKTREES (4)
            </div>
            {[
              { name: "helix-acp · pr-59", status: isSynced && workstreamsDoneCount >= 1 ? BRAND.emerald : BRAND.amber },
              { name: "helix-acp · contrast", status: isSynced && workstreamsDoneCount >= 2 ? BRAND.emerald : BRAND.violet },
              { name: "cloud-workers · linux", status: isSynced && workstreamsDoneCount >= 3 ? BRAND.emerald : BRAND.electricCyan },
              { name: "docs-site · preview", status: BRAND.textMuted },
            ].map((p) => (
              <div
                key={p.name}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 7,
                  fontSize: 11.5,
                  color: BRAND.textSecondary,
                  padding: "5px 8px",
                  borderRadius: 6,
                  backgroundColor: "rgba(15, 23, 42, 0.65)",
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 999,
                    backgroundColor: p.status,
                    boxShadow: `0 0 8px ${p.status}`,
                    flexShrink: 0,
                  }}
                />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {p.name}
                </span>
              </div>
            ))}

            <div
              style={{
                marginTop: "auto",
                padding: "8px 10px",
                borderRadius: 8,
                backgroundColor: "rgba(15, 23, 42, 0.8)",
                border: "1px solid rgba(148, 163, 184, 0.14)",
                fontFamily: FONTS.mono,
                fontSize: 10.5,
                color: BRAND.textMuted,
                display: "flex",
                flexDirection: "column",
                gap: 4,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>proxmox-linux</span>
                <span style={{ color: BRAND.emerald }}>ONLINE</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Cache Hit</span>
                <span style={{ color: BRAND.electricCyan }}>98.4%</span>
              </div>
            </div>
          </div>
        )}

        {/* Center: Status Banner + Rich 2x2 Scrolling Panes + Telemetry */}
        <div
          style={{
            flex: 1,
            padding: compact ? 10 : 14,
            display: "flex",
            flexDirection: "column",
            gap: 10,
            backgroundColor: "rgba(6, 10, 20, 0.98)",
            minHeight: 0,
          }}
        >
          {/* Status Banner */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "9px 14px",
              borderRadius: 9,
              backgroundColor: isSynced
                ? "rgba(16, 185, 129, 0.12)"
                : `rgba(245, 158, 11, ${
                    0.13 + 0.09 * Math.abs(Math.sin(frame * 0.25)) * chaosIntensity
                  })`,
              border: isSynced
                ? "1px solid rgba(16, 185, 129, 0.42)"
                : "1px solid rgba(245, 158, 11, 0.48)",
              fontFamily: FONTS.sans,
              fontSize: compact ? 11.5 : 12.5,
              color: isSynced ? "#a7f3d0" : "#fde68a",
              flexShrink: 0,
            }}
          >
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {isSynced ? <ShieldCheck size={14} /> : <Bell size={14} />}
              {isSynced ? (
                <span>
                  <strong>CAPTAIN SYNCED:</strong> {workstreamsDoneCount}/3 workstreams complete · 0 blockers
                </span>
              ) : (
                <span>
                  <strong>NEEDS ATTENTION (4):</strong> 2 permission prompts · 1 failing CI check · 1 blocked worktree
                </span>
              )}
            </span>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 11,
                opacity: 0.9,
              }}
            >
              {liveTokens}M tok
            </span>
          </div>

          {/* 2x2 Rich Scrolling Pane Grid */}
          <div
            style={{
              flex: 1,
              display: "grid",
              gridTemplateColumns: compact ? "1fr" : "1fr 1fr",
              gridTemplateRows: compact ? "repeat(4, 1fr)" : "1fr 1fr",
              gap: 10,
              minHeight: 0,
            }}
          >
            {panes.map((pane, idx) => {
              const logs = PANE_LOGS[idx];
              const doubledLogs = [...logs, ...logs];
              return (
                <div
                  key={pane.title}
                  style={{
                    borderRadius: 10,
                    border: `1px solid ${pane.color}44`,
                    backgroundColor: "rgba(11, 17, 32, 0.92)",
                    padding: "10px 12px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 7,
                    overflow: "hidden",
                    minHeight: 0,
                    boxShadow: pane.done
                      ? `inset 0 0 24px ${BRAND.emerald}14`
                      : "none",
                  }}
                >
                  {/* Pane Header */}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontFamily: FONTS.sans,
                      fontSize: 12,
                      fontWeight: 600,
                      color: BRAND.textPrimary,
                      flexShrink: 0,
                    }}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <Terminal size={13} color={pane.color} />
                      {pane.title}
                    </span>
                    <span
                      style={{
                        fontSize: 10,
                        fontFamily: FONTS.mono,
                        fontWeight: 700,
                        padding: "2px 7px",
                        borderRadius: 4,
                        backgroundColor: `${pane.color}26`,
                        color: pane.color,
                        border: `1px solid ${pane.color}40`,
                      }}
                    >
                      {pane.badge}
                    </span>
                  </div>

                  {/* Mini Progress Bar */}
                  <div
                    style={{
                      height: 3,
                      borderRadius: 999,
                      backgroundColor: "rgba(148, 163, 184, 0.14)",
                      overflow: "hidden",
                      flexShrink: 0,
                    }}
                  >
                    <div
                      style={{
                        width: `${Math.min(100, Math.max(8, pane.progress))}%`,
                        height: "100%",
                        backgroundColor: pane.color,
                        boxShadow: `0 0 8px ${pane.color}`,
                      }}
                    />
                  </div>

                  {/* Scrolling Log Stream */}
                  <div
                    style={{
                      flex: 1,
                      overflow: "hidden",
                      position: "relative",
                      fontFamily: FONTS.mono,
                      fontSize: compact ? 10 : 10.5,
                      lineHeight: 1.65,
                    }}
                  >
                    <div
                      style={{
                        transform: `translateY(-${(scrollPx + idx * 28) % 160}px)`,
                      }}
                    >
                      {doubledLogs.map((entry, li) => (
                        <div
                          key={li}
                          style={{
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            display: "flex",
                            gap: 6,
                          }}
                        >
                          <span style={{ color: "rgba(100, 116, 139, 0.72)" }}>
                            [{entry.time}]
                          </span>
                          <span
                            style={{
                              color: isSynced && entry.level === "ALERT"
                                ? "#34d399"
                                : levelColor(entry.level),
                              fontWeight: 600,
                              minWidth: 36,
                            }}
                          >
                            {isSynced && entry.level === "ALERT" ? "PASS" : entry.level}
                          </span>
                          <span style={{ color: "#cbd5e1" }}>{entry.msg}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Live Telemetry Footer */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              padding: "6px 12px",
              borderRadius: 7,
              backgroundColor: "rgba(15, 23, 42, 0.92)",
              border: "1px solid rgba(148, 163, 184, 0.14)",
              fontFamily: FONTS.mono,
              fontSize: 11,
              color: BRAND.textMuted,
              flexShrink: 0,
            }}
          >
            <span>
              20 turns · {liveSteps} steps · {liveTokens}M tok · Cache 98.4% · $0.42
            </span>
            {!compact && (
              <span>branch: feat/auth-v2 · 4 worktrees · proxmox-linux</span>
            )}
          </div>
        </div>
      </div>

      {/* Escalating Chaos Floating Notification Toasts (timed to cues.json chaosAlert1..4) */}
      {!isSynced && chaosIntensity > 0 && (
        <div
          style={{
            position: "absolute",
            top: 52,
            right: 16,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            width: compact ? 290 : 340,
            pointerEvents: "none",
            zIndex: 8,
          }}
        >
          {alertFrames.slice(0, CHAOS_TOASTS.length).map((af, idx) => {
            if (frame < af) return null;
            const toast = CHAOS_TOASTS[idx];
            const enter = spring({
              frame: frame - af,
              fps,
              config: { damping: 15, stiffness: 220, mass: 0.7 },
            });
            const slideX = interpolate(enter, [0, 1], [60, 0]);
            return (
              <div
                key={toast.title}
                style={{
                  padding: "9px 12px",
                  borderRadius: 10,
                  backgroundColor: "rgba(10, 15, 28, 0.94)",
                  border: `1px solid ${toast.color}66`,
                  boxShadow: `0 12px 32px rgba(0, 0, 0, 0.65), 0 0 18px ${toast.color}24`,
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 9,
                  fontFamily: FONTS.sans,
                  opacity: enter,
                  transform: `translateX(${slideX}px) scale(${0.95 + 0.05 * enter})`,
                }}
              >
                <AlertTriangle
                  size={15}
                  color={toast.color}
                  style={{ marginTop: 2, flexShrink: 0 }}
                />
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      color: BRAND.textPrimary,
                    }}
                  >
                    {toast.title}
                  </div>
                  <div
                    style={{
                      fontSize: 11,
                      color: BRAND.textSecondary,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {toast.detail}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

/**
 * Serene, calm, Captain-first Simple Mode surface for the "Bliss" phase.
 * Features spring entrances, streaming Captain reply, spinning loaders, live
 * progress bars, emerald completion glow, balanced layout, and split-safe framing.
 */
export const SimpleCaptainSurface: React.FC<{
  frame: number;
  showConversation?: boolean;
  conversationStartFrame?: number;
  typedPromptChars?: number;
  showCaptainReply?: boolean;
  captainReplyFrame?: number;
  showWorkstreams?: boolean;
  workstreamsStartFrame?: number;
  workstreamsDoneCount?: number;
  workstreamDoneFrames?: readonly [number, number, number];
  showMemoryChip?: boolean;
  memorySavedFrame?: number;
  compact?: boolean;
  splitAlignLeft?: boolean;
}> = ({
  frame,
  showConversation = false,
  conversationStartFrame = 0,
  typedPromptChars = 0,
  showCaptainReply = false,
  captainReplyFrame = 0,
  showWorkstreams = false,
  workstreamsStartFrame = 0,
  workstreamsDoneCount = 0,
  workstreamDoneFrames = [495, 540, 585],
  showMemoryChip = false,
  memorySavedFrame = 609,
  compact = false,
  splitAlignLeft = false,
}) => {
  const { fps } = useVideoConfig();
  const typedText = CAPTAIN_PROMPT_FULL.slice(0, typedPromptChars);
  const breathe = 0.5 + 0.5 * Math.sin(frame * 0.06);

  const userMsgSpring = spring({
    frame: Math.max(0, frame - conversationStartFrame),
    fps,
    config: { damping: 18, stiffness: 170, mass: 0.75 },
  });
  const replySpring = spring({
    frame: Math.max(0, frame - captainReplyFrame),
    fps,
    config: { damping: 18, stiffness: 165, mass: 0.75 },
  });
  const memorySpring = spring({
    frame: Math.max(0, frame - memorySavedFrame),
    fps,
    config: { damping: 18, stiffness: 150, mass: 0.8 },
  });

  // Smooth streaming text for Captain reply
  const replyFull =
    "On it — I've dispatched 3 isolated workstreams across helix-acp and your proxmox-linux remote worker. I'll notify you the moment everything is green.";
  const replyProgress = interpolate(
    frame,
    [captainReplyFrame, captainReplyFrame + 24],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const streamedReply = replyFull.slice(
    0,
    Math.max(12, Math.floor(replyFull.length * replyProgress)),
  );
  const isReplyStreaming = replyProgress < 0.99;

  const allDone = workstreamsDoneCount >= 3;
  const spinDeg = (frame * 9) % 360;

  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        backgroundColor: "#060b14",
        backgroundImage:
          "radial-gradient(ellipse 70% 55% at 50% 22%, rgba(0, 217, 255, 0.11) 0%, rgba(16, 185, 129, 0.06) 38%, rgba(6, 11, 20, 1) 80%)",
        position: "relative",
        overflow: "hidden",
      }}
    >
      {/* Whisper-quiet Simple Mode Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: compact ? "10px 14px" : "11px 20px",
          borderBottom: "1px solid rgba(148, 163, 184, 0.12)",
          backgroundColor: "rgba(8, 14, 26, 0.65)",
          fontFamily: FONTS.sans,
          flexShrink: 0,
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            padding: "5px 12px",
            borderRadius: 9,
            backgroundColor: "rgba(15, 23, 42, 0.78)",
            border: "1px solid rgba(56, 189, 248, 0.32)",
            fontSize: 13,
            fontWeight: 600,
            color: BRAND.textPrimary,
          }}
        >
          <Compass size={14} color={BRAND.electricCyan} />
          <span>Workspace Captain</span>
        </div>

        {/* Centered nav pill (hidden in compact or splitAlignLeft to prevent divider clipping) */}
        {!compact && !splitAlignLeft && (
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: 3,
              borderRadius: 10,
              backgroundColor: "rgba(15, 23, 42, 0.7)",
              border: "1px solid rgba(148, 163, 184, 0.14)",
              fontSize: 12,
            }}
          >
            {[
              { label: "Chat", Icon: MessageSquare, active: true },
              { label: "Mission Control", Icon: LayoutGrid, active: false },
              { label: "Inbox", Icon: Inbox, active: false },
              { label: "PRs", Icon: GitPullRequest, active: false },
            ].map(({ label, Icon, active }) => (
              <div
                key={label}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "4px 10px",
                  borderRadius: 7,
                  backgroundColor: active
                    ? "rgba(56, 189, 248, 0.18)"
                    : "transparent",
                  color: active ? BRAND.textPrimary : BRAND.textMuted,
                  fontWeight: active ? 600 : 500,
                }}
              >
                <Icon size={12} />
                <span>{label}</span>
              </div>
            ))}
          </div>
        )}

        {/* Right: Workstreams Pill */}
        {!splitAlignLeft && (
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 7,
              padding: "5px 12px",
              borderRadius: 9,
              backgroundColor: showWorkstreams
                ? allDone
                  ? "rgba(16, 185, 129, 0.16)"
                  : "rgba(0, 217, 255, 0.15)"
                : "rgba(15, 23, 42, 0.7)",
              border: showWorkstreams
                ? allDone
                  ? "1px solid rgba(16, 185, 129, 0.45)"
                  : "1px solid rgba(0, 217, 255, 0.44)"
                : "1px solid rgba(148, 163, 184, 0.16)",
              fontSize: 12.5,
              fontWeight: 600,
              color: showWorkstreams
                ? allDone
                  ? "#a7f3d0"
                  : "#e0f7ff"
                : BRAND.textSecondary,
            }}
          >
            <GitFork
              size={13}
              color={allDone ? BRAND.emerald : BRAND.electricCyan}
            />
            <span>Workstreams</span>
            <span
              style={{
                padding: "1px 7px",
                borderRadius: 999,
                fontSize: 11,
                backgroundColor: allDone
                  ? "rgba(16, 185, 129, 0.24)"
                  : "rgba(0, 217, 255, 0.22)",
                color: allDone ? BRAND.emerald : BRAND.electricCyan,
              }}
            >
              {showWorkstreams ? (allDone ? "3/3" : "3") : "0"}
            </span>
          </div>
        )}
      </div>

      {/* Main Serene Canvas */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: splitAlignLeft ? "flex-start" : "center",
          justifyContent: showConversation ? "space-between" : "center",
          padding: splitAlignLeft
            ? "24px 28px 66px 28px"
            : compact
              ? "22px 20px"
              : "28px 56px",
          gap: compact ? 16 : 18,
          fontFamily: FONTS.sans,
          minHeight: 0,
        }}
      >
        {!showConversation ? (
          /* Purpose-built Calm Captain Empty State */
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: compact ? 18 : 22,
              maxWidth: compact ? 640 : 680,
              textAlign: "center",
            }}
          >
            <div
              style={{
                width: compact ? 60 : 64,
                height: compact ? 60 : 64,
                borderRadius: 18,
                background:
                  "linear-gradient(135deg, rgba(0, 217, 255, 0.18) 0%, rgba(16, 185, 129, 0.14) 100%)",
                border: "1px solid rgba(0, 217, 255, 0.42)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: `0 0 ${32 + breathe * 18}px rgba(0, 217, 255, 0.26)`,
              }}
            >
              <Compass size={30} color={BRAND.electricCyan} />
            </div>
            <div
              style={{
                fontSize: compact ? 21 : 25,
                fontWeight: 600,
                color: BRAND.textPrimary,
                lineHeight: 1.38,
                letterSpacing: "-0.015em",
              }}
            >
              Your workspace coordinator. Ask me to plan, split work across
              projects, and spin up parallel agents.
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 10,
                width: "100%",
                maxWidth: 560,
              }}
            >
              {[
                "Run parallel bugfixes",
                "Check what needs my attention",
                "Plan a feature & split into tasks",
                "Review open PRs & CI",
              ].map((pill) => (
                <div
                  key={pill}
                  style={{
                    padding: "11px 16px",
                    borderRadius: 12,
                    backgroundColor: "rgba(15, 23, 42, 0.72)",
                    border: "1px solid rgba(148, 163, 184, 0.22)",
                    fontSize: 13.5,
                    color: BRAND.textSecondary,
                  }}
                >
                  {pill}
                </div>
              ))}
            </div>
            <div
              style={{
                fontSize: 13,
                color: BRAND.textMuted,
              }}
            >
              Isolated git worktrees · Local &amp; remote workers · Automatic
              memory
            </div>
          </div>
        ) : (
          /* Active Calm Captain Thread + Active Workstreams Strip */
          <div
            style={{
              width: "100%",
              maxWidth: splitAlignLeft ? 740 : 940,
              display: "flex",
              flexDirection: "column",
              gap: compact ? 14 : 16,
            }}
          >
            {/* User Message Bubble */}
            <div
              style={{
                display: "flex",
                justifyContent: splitAlignLeft ? "flex-start" : "flex-end",
                opacity: userMsgSpring,
                transform: `translateY(${interpolate(userMsgSpring, [0, 1], [14, 0])}px)`,
              }}
            >
              <div
                style={{
                  maxWidth: splitAlignLeft ? "92%" : "78%",
                  padding: compact ? "13px 16px" : "14px 20px",
                  borderRadius: 16,
                  background:
                    "linear-gradient(135deg, rgba(30, 58, 138, 0.52) 0%, rgba(15, 42, 92, 0.48) 100%)",
                  border: "1px solid rgba(96, 165, 250, 0.42)",
                  boxShadow: "0 10px 30px rgba(0, 0, 0, 0.28)",
                  color: BRAND.textPrimary,
                  fontSize: compact ? 15.5 : 16,
                  fontWeight: 500,
                  lineHeight: 1.45,
                }}
              >
                {CAPTAIN_PROMPT_FULL}
              </div>
            </div>

            {/* Captain Reply */}
            {showCaptainReply && (
              <div
                style={{
                  padding: compact ? "15px 17px" : "16px 20px",
                  borderRadius: 16,
                  backgroundColor: "rgba(13, 21, 38, 0.82)",
                  border: "1px solid rgba(56, 189, 248, 0.28)",
                  boxShadow:
                    "0 14px 36px rgba(0, 0, 0, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.06)",
                  color: BRAND.textPrimary,
                  fontSize: compact ? 14.5 : 15.5,
                  lineHeight: 1.55,
                  opacity: replySpring,
                  transform: `translateY(${interpolate(replySpring, [0, 1], [16, 0])}px)`,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: 7,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      fontSize: 13,
                      fontWeight: 700,
                      color: BRAND.electricCyan,
                    }}
                  >
                    <Compass size={15} />
                    <span>Workspace Captain</span>
                  </div>
                  <span
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 11,
                      color: BRAND.textMuted,
                    }}
                  >
                    3 parallel worktrees
                  </span>
                </div>
                <span>
                  {streamedReply}
                  {isReplyStreaming && (
                    <span
                      style={{
                        display: "inline-block",
                        width: 7,
                        height: 15,
                        marginLeft: 3,
                        verticalAlign: "middle",
                        backgroundColor: BRAND.electricCyan,
                        opacity: frame % 8 < 4 ? 0.9 : 0.2,
                      }}
                    />
                  )}
                </span>
              </div>
            )}

            {/* Active Workstreams Strip */}
            {showWorkstreams && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    compact || splitAlignLeft ? "1fr" : "repeat(3, 1fr)",
                  gap: compact ? 11 : 13,
                }}
              >
                {DEMO_WORKSTREAMS.map((ws, i) => {
                  const isDone = i < workstreamsDoneCount;
                  const cardEnter = spring({
                    frame: Math.max(0, frame - workstreamsStartFrame - i * 5),
                    fps,
                    config: { damping: 16, stiffness: 185, mass: 0.72 },
                  });
                  const doneFrame = workstreamDoneFrames[i] ?? 500;
                  const donePop = isDone
                    ? spring({
                        frame: Math.max(0, frame - doneFrame),
                        fps,
                        config: { damping: 12, stiffness: 220, mass: 0.6 },
                      })
                    : 0;
                  const doneFlash = isDone
                    ? interpolate(frame - doneFrame, [0, 22], [1, 0], {
                        extrapolateLeft: "clamp",
                        extrapolateRight: "clamp",
                      })
                    : 0;
                  // Smooth animated progress bar filling up to doneFrame
                  const fillProgress = isDone
                    ? 100
                    : interpolate(
                        frame,
                        [workstreamsStartFrame + i * 5, doneFrame],
                        [18 + i * 6, 92],
                        { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
                      );

                  return (
                    <div
                      key={ws.title}
                      style={{
                        padding: compact ? "13px 15px" : "15px 16px",
                        borderRadius: 14,
                        backgroundColor: isDone
                          ? "rgba(11, 24, 34, 0.9)"
                          : "rgba(13, 20, 36, 0.88)",
                        border: isDone
                          ? `1px solid rgba(16, 185, 129, ${0.46 + doneFlash * 0.45})`
                          : "1px solid rgba(56, 189, 248, 0.34)",
                        boxShadow: isDone
                          ? `0 12px 28px rgba(0, 0, 0, 0.34), 0 0 ${24 + doneFlash * 26}px rgba(16, 185, 129, ${0.14 + doneFlash * 0.28})`
                          : "0 10px 24px rgba(0, 0, 0, 0.28)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                        opacity: cardEnter,
                        transform: `translateY(${interpolate(cardEnter, [0, 1], [18, 0])}px) scale(${0.96 + 0.04 * cardEnter})`,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <span
                          style={{
                            fontSize: compact ? 14 : 14.5,
                            fontWeight: 700,
                            color: BRAND.textPrimary,
                          }}
                        >
                          {ws.title}
                        </span>
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            fontSize: 11,
                            fontWeight: 700,
                            padding: "3px 9px",
                            borderRadius: 999,
                            backgroundColor: isDone
                              ? "rgba(16, 185, 129, 0.2)"
                              : "rgba(0, 217, 255, 0.16)",
                            color: isDone ? BRAND.emerald : BRAND.electricCyan,
                            transform: isDone
                              ? `scale(${0.85 + 0.15 * donePop})`
                              : "scale(1)",
                            flexShrink: 0,
                          }}
                        >
                          {isDone ? (
                            <CheckCircle2 size={12} />
                          ) : (
                            <Loader2
                              size={12}
                              style={{ transform: `rotate(${spinDeg}deg)` }}
                            />
                          )}
                          {isDone ? "Done" : "Running"}
                        </span>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          fontSize: 11.5,
                          fontFamily: FONTS.mono,
                          color: BRAND.textMuted,
                        }}
                      >
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                          }}
                        >
                          <FolderGit2 size={11.5} />
                          {ws.project}
                        </span>
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            color: ws.node ? "#a7f3d0" : BRAND.textMuted,
                          }}
                        >
                          {ws.node ? (
                            <Server size={11.5} color={BRAND.emerald} />
                          ) : (
                            <GitBranch size={11.5} />
                          )}
                          {ws.node ?? ws.branch}
                        </span>
                      </div>

                      {/* Live Progress Track */}
                      <div
                        style={{
                          height: 3.5,
                          borderRadius: 999,
                          backgroundColor: "rgba(148, 163, 184, 0.15)",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${fillProgress}%`,
                            height: "100%",
                            borderRadius: 999,
                            background: isDone
                              ? `linear-gradient(90deg, ${BRAND.emerald} 0%, #34d399 100%)`
                              : `linear-gradient(90deg, ${BRAND.electricCyan} 0%, ${BRAND.cobalt} 100%)`,
                            boxShadow: isDone
                              ? `0 0 10px ${BRAND.emerald}`
                              : `0 0 10px ${BRAND.electricCyan}`,
                          }}
                        />
                      </div>

                      <div
                        style={{
                          fontSize: 12,
                          color: isDone ? "#d1fae5" : BRAND.textSecondary,
                          lineHeight: 1.42,
                        }}
                      >
                        {isDone ? ws.donePreview : ws.runningPreview}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Balanced Live Summary / Memory Row (eliminates empty void) */}
            {showWorkstreams && (
              <div
                style={{
                  display: "flex",
                  flexDirection: compact ? "column" : "row",
                  alignItems: compact ? "flex-start" : "center",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: "12px 16px",
                  borderRadius: 12,
                  backgroundColor: allDone
                    ? "rgba(16, 185, 129, 0.09)"
                    : "rgba(15, 23, 42, 0.56)",
                  border: allDone
                    ? "1px solid rgba(16, 185, 129, 0.34)"
                    : "1px solid rgba(148, 163, 184, 0.14)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 9,
                    fontSize: 13,
                    color: allDone ? "#a7f3d0" : BRAND.textSecondary,
                    fontWeight: 500,
                  }}
                >
                  {allDone ? (
                    <CheckCircle2 size={15} color={BRAND.emerald} />
                  ) : (
                    <Sparkles size={14} color={BRAND.electricCyan} />
                  )}
                  <span>
                    {allDone
                      ? "All 3 workstreams green · PR #59 ready to merge · 0 conflicts"
                      : `${workstreamsDoneCount} of 3 complete · isolated branches synced across local & proxmox-linux`}
                  </span>
                </div>

                {showMemoryChip && (
                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 7,
                      padding: "4px 11px",
                      borderRadius: 999,
                      backgroundColor: "rgba(16, 185, 129, 0.14)",
                      border: "1px solid rgba(16, 185, 129, 0.36)",
                      fontSize: 12,
                      color: "#d1fae5",
                      opacity: memorySpring,
                      transform: `translateY(${interpolate(memorySpring, [0, 1], [8, 0])}px)`,
                      flexShrink: 0,
                    }}
                  >
                    <Brain size={13} color={BRAND.emerald} />
                    <span>
                      Saved to memory ·{" "}
                      <span style={{ textDecoration: "underline", opacity: 0.85 }}>
                        Undo
                      </span>
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Clean Centered Composer */}
        <div
          style={{
            width: "100%",
            maxWidth: splitAlignLeft ? 740 : 760,
            padding: compact ? "14px 16px" : "15px 20px",
            borderRadius: 16,
            backgroundColor: "rgba(12, 18, 34, 0.9)",
            border: "1px solid rgba(56, 189, 248, 0.36)",
            boxShadow:
              "0 14px 40px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.07)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexShrink: 0,
          }}
        >
          <span
            style={{
              fontSize: compact ? 14 : 15,
              color: typedText ? BRAND.textPrimary : BRAND.textMuted,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {typedText || "Ask Workspace Captain anything…"}
            {typedText && (
              <span
                style={{
                  display: "inline-block",
                  width: 2,
                  height: 16,
                  marginLeft: 2,
                  verticalAlign: "middle",
                  backgroundColor: BRAND.electricCyan,
                }}
              />
            )}
          </span>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              fontSize: 12,
              fontWeight: 600,
              color: BRAND.textSecondary,
              flexShrink: 0,
            }}
          >
            <Sparkles size={13} color={BRAND.electricCyan} />
            <span>Claude Sonnet 4.5</span>
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * Reusable Captain & Simple Mode Act for the main HelixPromo video (300 frames / 10.0s).
 * Synced directly to promo/src/design/cues.json (`helixPromo.cues.act7*`).
 */
export const CaptainScene: React.FC<{
  format?: PromoFormat;
  durationInFrames?: number;
}> = ({ durationInFrames = 300 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const layout = useLayoutMode();
  const safe = useSafeZone();

  const act7Start = HELIX_PROMO_CUES.cues.act7CaptainStart.frame; // 1740
  const toggleClickLocal = HELIX_PROMO_CUES.cues.act7ToggleClick.frame - act7Start; // 86
  const blissLocal = HELIX_PROMO_CUES.cues.act7BlissStart.frame - act7Start; // 90
  const done1Local = HELIX_PROMO_CUES.cues.act7WorkstreamDone1.frame - act7Start; // 180
  const done2Local = HELIX_PROMO_CUES.cues.act7WorkstreamDone2.frame - act7Start; // 216
  const done3Local = HELIX_PROMO_CUES.cues.act7WorkstreamDone3.frame - act7Start; // 252

  const isSimple = frame >= blissLocal;
  const blissProgress = spring({
    frame: Math.max(0, frame - blissLocal),
    fps,
    config: { damping: 20, stiffness: 88 },
  });

  // Smooth camera zoom into top-right Simple | Advanced toggle pill on click
  const zoomIn = interpolate(
    frame,
    [toggleClickLocal - 26, toggleClickLocal],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.inOut(Easing.cubic),
    },
  );
  const zoomOut = interpolate(
    frame,
    [blissLocal + 4, blissLocal + 34],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.cubic),
    },
  );
  const toggleFocus = Math.max(0, zoomIn - zoomOut);
  const stageScale = 1 + toggleFocus * (layout.isVertical ? 0.34 : 0.48);
  const stageRotateX = isSimple ? 1.8 * (1 - toggleFocus) : 0;

  // Tactile pill press bounce at toggleClickLocal
  const clickDelta = frame - toggleClickLocal;
  const pressScale =
    clickDelta >= 0 && clickDelta < 10
      ? interpolate(clickDelta, [0, 3, 7, 10], [1, 0.92, 1.04, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;

  const cursorProgress = interpolate(
    frame,
    [toggleClickLocal - 36, toggleClickLocal - 2],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.inOut(Easing.cubic),
    },
  );
  const cursorOpacity = interpolate(
    frame,
    [toggleClickLocal - 40, toggleClickLocal - 30, blissLocal + 6, blissLocal + 20],
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  const rippleProgress = interpolate(
    frame,
    [blissLocal, blissLocal + 38],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  const conversationStart = blissLocal + 36; // 126
  const captainReplyStart = blissLocal + 48; // 138
  const workstreamsStart = blissLocal + 62; // 152
  const memoryStart = done3Local + 12; // 264

  const doneCount =
    frame >= done3Local ? 3 : frame >= done2Local ? 2 : frame >= done1Local ? 1 : 0;

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bgDeep }}>
      <CinematicBackdrop
        primaryGlow={isSimple ? BRAND.emerald : BRAND.amber}
        secondaryGlow={isSimple ? BRAND.electricCyan : BRAND.rose}
        gridOpacity={isSimple ? 0.05 : 0.14}
        pulseOnBeat={!isSimple}
        calmness={isSimple ? 1 : 0}
      />

      <AbsoluteFill
        style={{
          paddingTop: layout.isVertical ? safe.top : safe.top,
          paddingBottom: layout.isVertical ? safe.bottom : safe.bottom,
          paddingLeft: safe.left,
          paddingRight: safe.right,
          display: "flex",
          flexDirection: "column",
          gap: 18,
          zIndex: 2,
        }}
      >
        {/* Editorial Kinetic Headline (NO duplicate toggle pill!) */}
        <EditorialCaption
          kicker={
            isSimple
              ? "SIMPLE MODE · CAPTAIN COORDINATOR"
              : "TOO MANY TABS & TERMINALS?"
          }
          headline={
            isSimple
              ? "One calm thread. A fleet behind it."
              : "One click from chaos to calm."
          }
          kickerColor={isSimple ? BRAND.emerald : BRAND.amber}
          sectionStartFrame={isSimple ? blissLocal : 0}
          compact={layout.isVertical}
        />

        {/* 3D Perspective Stage */}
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
                isSimple
                  ? "rgba(56, 189, 248, 0.36)"
                  : "rgba(245, 158, 11, 0.38)"
              }`,
              backgroundColor: "#070b14",
              boxShadow: isSimple
                ? "0 32px 100px rgba(0, 217, 255, 0.18), 0 0 0 1px rgba(255,255,255,0.04)"
                : "0 26px 80px rgba(0, 0, 0, 0.65)",
              display: "flex",
              flexDirection: "column",
              position: "relative",
            }}
          >
            {/* Window TitleBar (Single Hero Toggle Pill) */}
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
                highlightPulse={isSimple ? 1 - rippleProgress * 0.55 : 0.4 + toggleFocus * 0.6}
                scale={0.92}
                pressScale={pressScale}
              />
            </div>

            {/* Crossfade from Advanced Chaos -> Simple Captain Bliss */}
            <div style={{ flex: 1, position: "relative", display: "flex", minHeight: 0 }}>
              {!isSimple ? (
                <AdvancedModeSurface
                  frame={frame}
                  chaosIntensity={1}
                  compact={layout.isVertical}
                  alertFrames={[12, 34, 56]}
                />
              ) : (
                <div
                  style={{
                    flex: 1,
                    display: "flex",
                    opacity: 0.45 + 0.55 * blissProgress,
                    transform: `scale(${0.985 + 0.015 * blissProgress})`,
                  }}
                >
                  <SimpleCaptainSurface
                    frame={frame}
                    showConversation={frame >= conversationStart}
                    conversationStartFrame={conversationStart}
                    showCaptainReply={frame >= captainReplyStart}
                    captainReplyFrame={captainReplyStart}
                    showWorkstreams={frame >= workstreamsStart}
                    workstreamsStartFrame={workstreamsStart}
                    workstreamsDoneCount={doneCount}
                    workstreamDoneFrames={[done1Local, done2Local, done3Local]}
                    showMemoryChip={frame >= memoryStart}
                    memorySavedFrame={memoryStart}
                    compact={layout.isVertical}
                  />
                </div>
              )}

              {/* Luminous Bliss Ripple on Toggle */}
              {rippleProgress > 0 && rippleProgress < 1 && (
                <div
                  style={{
                    position: "absolute",
                    top: -36,
                    right: 76,
                    width: 120 + rippleProgress * 2400,
                    height: 120 + rippleProgress * 2400,
                    borderRadius: "50%",
                    transform: "translate(50%, -50%)",
                    border: "2px solid rgba(0, 217, 255, 0.72)",
                    background:
                      "radial-gradient(circle, rgba(0, 217, 255, 0.3) 0%, rgba(16, 185, 129, 0.14) 45%, transparent 72%)",
                    opacity: 1 - rippleProgress,
                    pointerEvents: "none",
                  }}
                />
              )}
            </div>

            {/* Animated Cursor clicking the Simple toggle */}
            {cursorOpacity > 0.01 && (
              <div
                style={{
                  position: "absolute",
                  right: interpolate(cursorProgress, [0, 1], [340, 108]),
                  top: interpolate(cursorProgress, [0, 1], [240, 20]),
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

      {/* Duration-safe exit fade */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: BRAND.bgDeep,
          opacity: interpolate(
            frame,
            [durationInFrames - 12, durationInFrames],
            [0, 1],
            { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
          ),
          pointerEvents: "none",
          zIndex: 20,
        }}
      />
    </AbsoluteFill>
  );
};
