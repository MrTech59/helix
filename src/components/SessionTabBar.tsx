import { useEffect, useState } from "react";
import {
  Bot,
  Cpu,
  FolderOpen,
  GitBranch,
  Sparkles,
  X,
} from "lucide-react";
import type { AgentConnection, Project, Session } from "../types";
import type { SessionActivity } from "./ProjectSidebar";
import { cn } from "../lib/utils";

interface SessionTabBarProps {
  openSessions: Session[];
  focusedSessionId: string | null;
  projects: Project[];
  agentConnections: AgentConnection[];
  sessionActivity: Record<string, SessionActivity>;
  onSelectSession: (session: Session) => void;
  onCloseSession: (sessionId: string) => void;
}

interface HoveredTabState {
  sessionId: string;
  left: number;
  top: number;
}

function parseDefaultModel(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed?.model === "string" && parsed.model.trim()) {
      return parsed.model.trim();
    }
  } catch {
    // ignore malformed JSON
  }
  return null;
}

export default function SessionTabBar({
  openSessions,
  focusedSessionId,
  projects,
  agentConnections,
  sessionActivity,
  onSelectSession,
  onCloseSession,
}: SessionTabBarProps) {
  const [hoveredTab, setHoveredTab] = useState<HoveredTabState | null>(null);

  useEffect(() => {
    if (
      hoveredTab &&
      !openSessions.some((s) => s.id === hoveredTab.sessionId)
    ) {
      setHoveredTab(null);
    }
  }, [openSessions, hoveredTab]);

  if (openSessions.length === 0) {
    return null;
  }

  const defaultAgent = agentConnections.find((a) => a.is_default);

  const showTooltipFor = (sessionId: string, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const viewportWidth =
      typeof window !== "undefined" ? window.innerWidth : 0;
    const left =
      viewportWidth > 0
        ? Math.max(8, Math.min(rect.left, viewportWidth - 280))
        : rect.left;
    setHoveredTab({
      sessionId,
      left,
      top: rect.bottom + 6,
    });
  };

  const hoveredSession = hoveredTab
    ? openSessions.find((s) => s.id === hoveredTab.sessionId) ?? null
    : null;

  const resolveMeta = (session: Session) => {
    const project = session.project_id
      ? projects.find((p) => p.id === session.project_id)
      : undefined;
    const agentId =
      session.agent_connection_id ?? project?.default_agent_connection_id;
    const agent = agentId
      ? agentConnections.find((a) => a.id === agentId)
      : defaultAgent;
    const act = sessionActivity[session.id];
    const model =
      act?.model ||
      parseDefaultModel(project?.default_config_options) ||
      parseDefaultModel(agent?.default_config_options) ||
      null;
    const mode = act?.mode ?? null;
    const statusLabel = act?.hasPendingPermission
      ? "Needs approval"
      : act?.isLoading
        ? "Working…"
        : "Idle";
    const statusTone = act?.hasPendingPermission
      ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
      : act?.isLoading
        ? "bg-blue-500/15 text-blue-400 border-blue-500/30"
        : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30";
    const dotTone = act?.hasPendingPermission
      ? "bg-amber-500 animate-pulse"
      : act?.isLoading
        ? "bg-blue-500 animate-pulse"
        : "bg-emerald-500";

    return {
      project,
      agent,
      model,
      mode,
      statusLabel,
      statusTone,
      dotTone,
    };
  };

  const hoveredMeta = hoveredSession ? resolveMeta(hoveredSession) : null;

  return (
    <>
      <header
        onScroll={() => setHoveredTab(null)}
        className="h-9 px-3 border-b border-border bg-card/40 flex items-center gap-1.5 min-w-0 overflow-x-auto shrink-0"
      >
        {openSessions.map((s) => {
          const isFocused = focusedSessionId === s.id;
          const act = sessionActivity[s.id];
          const isHovered = hoveredTab?.sessionId === s.id;

          return (
            <div
              key={s.id}
              onMouseEnter={(e) => showTooltipFor(s.id, e.currentTarget)}
              onMouseLeave={() =>
                setHoveredTab((prev) =>
                  prev?.sessionId === s.id ? null : prev,
                )
              }
              onFocus={(e) => showTooltipFor(s.id, e.currentTarget)}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setHoveredTab((prev) =>
                    prev?.sessionId === s.id ? null : prev,
                  );
                }
              }}
              className={cn(
                "flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-md text-xs border transition-colors shrink-0 max-w-[180px]",
                isFocused
                  ? "bg-primary/10 border-primary/40 text-primary font-medium"
                  : "bg-background border-border text-muted-foreground hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full shrink-0",
                  act?.hasPendingPermission
                    ? "bg-amber-500 animate-pulse"
                    : act?.isLoading
                      ? "bg-blue-500 animate-pulse"
                      : "bg-emerald-500",
                )}
              />
              <button
                type="button"
                aria-describedby={
                  isHovered ? `tab-tooltip-${s.id}` : undefined
                }
                onClick={() => onSelectSession(s)}
                className="truncate"
              >
                {s.title}
              </button>
              <button
                type="button"
                aria-label={`Close tab ${s.title}`}
                onClick={() => {
                  setHoveredTab((prev) =>
                    prev?.sessionId === s.id ? null : prev,
                  );
                  onCloseSession(s.id);
                }}
                className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </header>

      {hoveredTab && hoveredSession && hoveredMeta && (
        <div
          id={`tab-tooltip-${hoveredSession.id}`}
          role="tooltip"
          style={{ left: hoveredTab.left, top: hoveredTab.top }}
          className="fixed pointer-events-none z-50 bg-card text-card-foreground border border-border rounded-lg shadow-lg px-3 py-2 text-xs max-w-[280px] space-y-1.5"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="font-medium text-foreground break-words leading-snug">
              {hoveredSession.title}
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium shrink-0",
                hoveredMeta.statusTone,
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full shrink-0",
                  hoveredMeta.dotTone,
                )}
              />
              {hoveredMeta.statusLabel}
            </span>
          </div>

          <div className="space-y-1 text-muted-foreground">
            <div className="flex items-center gap-1.5 min-w-0">
              {hoveredMeta.project ? (
                <>
                  <FolderOpen className="h-3 w-3 shrink-0" />
                  <span className="truncate text-foreground/90">
                    {hoveredMeta.project.name}
                  </span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3 w-3 shrink-0" />
                  <span className="truncate text-foreground/90">Quick chat</span>
                </>
              )}
            </div>

            {hoveredSession.worktree_branch && (
              <div className="flex items-center gap-1.5 min-w-0">
                <GitBranch className="h-3 w-3 shrink-0" />
                <span className="truncate font-mono text-[11px]">
                  {hoveredSession.worktree_branch}
                </span>
              </div>
            )}

            {hoveredMeta.agent && (
              <div className="flex items-center gap-1.5 min-w-0">
                <Bot className="h-3 w-3 shrink-0" />
                <span className="truncate">{hoveredMeta.agent.name}</span>
              </div>
            )}

            {(hoveredMeta.model || hoveredMeta.mode) && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {hoveredMeta.model && (
                  <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                    <Cpu className="h-3 w-3 shrink-0" />
                    <span className="truncate">{hoveredMeta.model}</span>
                  </span>
                )}
                {hoveredMeta.mode && (
                  <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground text-[10px] font-medium">
                    {hoveredMeta.mode}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
