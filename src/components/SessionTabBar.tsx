import { useEffect, useRef, useState } from "react";
import {
  Bot,
  Cpu,
  FolderOpen,
  GitBranch,
  Plus,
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
  onCloseManySessions?: (sessionIds: string[]) => void;
  onReorderSessions?: (fromIndex: number, toIndex: number) => void;
  onNewTab?: () => void;
}

interface HoveredTabState {
  sessionId: string;
  left: number;
  top: number;
}

interface TabContextMenuState {
  sessionId: string;
  x: number;
  y: number;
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
  onCloseManySessions,
  onReorderSessions,
  onNewTab,
}: SessionTabBarProps) {
  const [hoveredTab, setHoveredTab] = useState<HoveredTabState | null>(null);
  const [contextMenu, setContextMenu] = useState<TabContextMenuState | null>(
    null,
  );
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [dragGhost, setDragGhost] = useState<{
    x: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const dragOverIdxRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const lastPointerTypeRef = useRef<string>("mouse");
  const pendingDragRef = useRef<{
    index: number;
    startX: number;
    startY: number;
    offsetX: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    if (
      hoveredTab &&
      !openSessions.some((s) => s.id === hoveredTab.sessionId)
    ) {
      setHoveredTab(null);
    }
    if (
      contextMenu &&
      !openSessions.some((s) => s.id === contextMenu.sessionId)
    ) {
      setContextMenu(null);
    }
  }, [openSessions, hoveredTab, contextMenu]);

  useEffect(() => {
    if (!contextMenu) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (
        contextMenuRef.current &&
        !contextMenuRef.current.contains(e.target as Node)
      ) {
        setContextMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    const handleScroll = () => setContextMenu(null);
    window.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [contextMenu]);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const pending = pendingDragRef.current;
      let activeFromIdx = draggedIdx;

      if (pending && activeFromIdx === null) {
        const dx = e.clientX - pending.startX;
        const dy = e.clientY - pending.startY;
        if (Math.hypot(dx, dy) <= 4) return;
        activeFromIdx = pending.index;
        dragOverIdxRef.current = pending.index;
        suppressClickRef.current = true;
        setHoveredTab(null);
        setContextMenu(null);
        setDraggedIdx(pending.index);
        setDragOverIdx(pending.index);
        setDragGhost({
          x: e.clientX - pending.offsetX,
          top: pending.top,
          width: pending.width,
          height: pending.height,
        });
      } else if (activeFromIdx !== null && pending) {
        setDragGhost((prev) =>
          prev ? { ...prev, x: e.clientX - pending.offsetX } : prev,
        );
      }

      if (activeFromIdx === null) return;

      const container = headerRef.current;
      if (!container) return;
      const tabEls = Array.from(
        container.querySelectorAll<HTMLElement>("[data-tab-index]"),
      );
      let matchedIdx: number | null = null;
      for (const el of tabEls) {
        const idxAttr = el.getAttribute("data-tab-index");
        if (idxAttr === null) continue;
        const rect = el.getBoundingClientRect();
        if (e.clientX >= rect.left && e.clientX <= rect.right) {
          matchedIdx = Number(idxAttr);
          break;
        }
      }
      if (matchedIdx === null && tabEls.length > 0) {
        const firstRect = tabEls[0].getBoundingClientRect();
        const lastRect = tabEls[tabEls.length - 1].getBoundingClientRect();
        if (e.clientX < firstRect.left) {
          matchedIdx = 0;
        } else if (e.clientX > lastRect.right) {
          matchedIdx = tabEls.length - 1;
        }
      }
      if (matchedIdx !== null) {
        dragOverIdxRef.current = matchedIdx;
        setDragOverIdx(matchedIdx);
      }
    };

    const handlePointerEnd = () => {
      const pending = pendingDragRef.current;
      const fromIdx = draggedIdx ?? (suppressClickRef.current ? pending?.index ?? null : null);
      const targetIdx = dragOverIdxRef.current;
      if (
        fromIdx !== null &&
        targetIdx !== null &&
        targetIdx !== fromIdx &&
        onReorderSessions
      ) {
        onReorderSessions(fromIdx, targetIdx);
      }
      pendingDragRef.current = null;
      dragOverIdxRef.current = null;
      setDraggedIdx(null);
      setDragOverIdx(null);
      setDragGhost(null);
      if (suppressClickRef.current) {
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
    };
  }, [draggedIdx, onReorderSessions]);

  useEffect(() => {
    if (draggedIdx === null) return;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
    };
  }, [draggedIdx]);

  const closeBatch = (ids: string[]) => {
    if (ids.length === 0) return;
    if (onCloseManySessions) {
      onCloseManySessions(ids);
    } else {
      ids.forEach((id) => onCloseSession(id));
    }
  };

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
        ref={headerRef}
        onScroll={() => setHoveredTab(null)}
        className="h-10 md:h-9 bg-muted/25 flex items-stretch min-w-0 overflow-x-auto no-scrollbar shrink-0 select-none"
      >
        {openSessions.map((s, idx) => {
          const isFocused = focusedSessionId === s.id;
          const act = sessionActivity[s.id];
          const isHovered = hoveredTab?.sessionId === s.id;
          const isDraggingThis = draggedIdx === idx;
          const showDropBefore =
            draggedIdx !== null && dragOverIdx === idx && draggedIdx > idx;
          const showDropAfter =
            draggedIdx !== null && dragOverIdx === idx && draggedIdx < idx;

          return (
            <div
              key={s.id}
              data-tab-index={idx}
              onPointerEnter={(e) => {
                lastPointerTypeRef.current = e.pointerType || "mouse";
              }}
              onPointerDown={(e) => {
                lastPointerTypeRef.current = e.pointerType || "mouse";
                if (e.pointerType === "touch") {
                  setHoveredTab(null);
                  return;
                }
                if (e.button !== 0 || !onReorderSessions || openSessions.length <= 1) {
                  return;
                }
                const target = e.target as HTMLElement | null;
                if (target?.closest('button[aria-label^="Close tab"]')) {
                  return;
                }
                const rect = e.currentTarget.getBoundingClientRect();
                pendingDragRef.current = {
                  index: idx,
                  startX: e.clientX,
                  startY: e.clientY,
                  offsetX: e.clientX - rect.left,
                  top: rect.top,
                  width: rect.width,
                  height: rect.height,
                };
              }}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                }
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  e.stopPropagation();
                  setHoveredTab(null);
                  setContextMenu(null);
                  onCloseSession(s.id);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setHoveredTab(null);
                const vw = typeof window !== "undefined" ? window.innerWidth : 800;
                const vh = typeof window !== "undefined" ? window.innerHeight : 600;
                const x = Math.max(8, Math.min(e.clientX, vw - 200));
                const y = Math.max(8, Math.min(e.clientY, vh - 160));
                setContextMenu({ sessionId: s.id, x, y });
              }}
              onMouseEnter={(e) => {
                if (!contextMenu && lastPointerTypeRef.current !== "touch") {
                  showTooltipFor(s.id, e.currentTarget);
                }
              }}
              onMouseLeave={() =>
                setHoveredTab((prev) =>
                  prev?.sessionId === s.id ? null : prev,
                )
              }
              onFocus={(e) => {
                if (lastPointerTypeRef.current !== "touch") {
                  showTooltipFor(s.id, e.currentTarget);
                }
              }}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setHoveredTab((prev) =>
                    prev?.sessionId === s.id ? null : prev,
                  );
                }
              }}
              className={cn(
                "group relative flex items-center gap-2 pl-3 pr-2 h-full text-xs transition-colors shrink-0 min-w-[110px] max-w-[220px] border-r border-border/50 border-t-2 border-b",
                isFocused
                  ? "bg-background text-foreground font-medium border-t-blue-500 border-b-transparent z-10"
                  : "bg-transparent text-muted-foreground hover:text-foreground hover:bg-background/40 border-t-transparent border-b-border",
                isDraggingThis && "opacity-40",
              )}
            >
              {showDropBefore && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 top-0 bottom-0 w-0.5 bg-blue-500 z-20"
                />
              )}
              {showDropAfter && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-0 top-0 bottom-0 w-0.5 bg-blue-500 z-20"
                />
              )}
              {(act?.hasPendingPermission || act?.isLoading) && (
                <span
                  data-testid={`tab-status-dot-${s.id}`}
                  className={cn(
                    "h-1.5 w-1.5 rounded-full shrink-0 animate-pulse",
                    act?.hasPendingPermission
                      ? "bg-amber-500"
                      : "bg-blue-500",
                  )}
                />
              )}
              <button
                type="button"
                aria-describedby={
                  isHovered ? `tab-tooltip-${s.id}` : undefined
                }
                onClick={() => {
                  if (suppressClickRef.current) {
                    suppressClickRef.current = false;
                    return;
                  }
                  onSelectSession(s);
                }}
                className="truncate flex-1 text-left"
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
                className={cn(
                  "h-7 w-7 md:h-auto md:w-auto md:p-0.5 inline-flex items-center justify-center rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-opacity shrink-0",
                  isFocused
                    ? "opacity-80 md:opacity-70 hover:opacity-100"
                    : "opacity-70 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100",
                )}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}
        {onNewTab && (
          <button
            type="button"
            aria-label="New chat tab"
            title="New chat"
            onClick={onNewTab}
            className="h-full px-3 md:px-2.5 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-background/40 border-b border-border transition-colors shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        )}
        <div aria-hidden="true" className="flex-1 min-w-2 border-b border-border" />
      </header>

      {!contextMenu && hoveredTab && hoveredSession && hoveredMeta && (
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

      {contextMenu &&
        (() => {
          const targetIdx = openSessions.findIndex(
            (s) => s.id === contextMenu.sessionId,
          );
          if (targetIdx === -1) return null;
          const otherIds = openSessions
            .filter((s) => s.id !== contextMenu.sessionId)
            .map((s) => s.id);
          const rightIds = openSessions.slice(targetIdx + 1).map((s) => s.id);
          const allIds = openSessions.map((s) => s.id);

          return (
            <div
              ref={contextMenuRef}
              role="menu"
              aria-label="Tab actions"
              style={{ left: contextMenu.x, top: contextMenu.y }}
              className="fixed z-50 min-w-[180px] rounded-lg border border-border bg-card text-card-foreground shadow-xl py-1 text-xs"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const id = contextMenu.sessionId;
                  setContextMenu(null);
                  onCloseSession(id);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors"
              >
                Close
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={otherIds.length === 0}
                onClick={() => {
                  setContextMenu(null);
                  closeBatch(otherIds);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors disabled:opacity-40 disabled:pointer-events-none"
              >
                Close other tabs
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={rightIds.length === 0}
                onClick={() => {
                  setContextMenu(null);
                  closeBatch(rightIds);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors disabled:opacity-40 disabled:pointer-events-none"
              >
                Close tabs to the right
              </button>
              <div className="my-1 border-t border-border" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setContextMenu(null);
                  closeBatch(allIds);
                }}
                className="w-full text-left px-3 py-1.5 text-destructive hover:bg-destructive/10 transition-colors"
              >
                Close all tabs
              </button>
            </div>
          );
        })()}

      {draggedIdx !== null && dragGhost && openSessions[draggedIdx] && (
        <div
          aria-hidden="true"
          style={{
            left: dragGhost.x,
            top: dragGhost.top,
            width: dragGhost.width,
            height: dragGhost.height,
          }}
          className="fixed pointer-events-none z-50 bg-background/95 border border-blue-500/50 shadow-lg rounded-sm text-xs font-medium text-foreground flex items-center gap-2 pl-3 pr-2"
        >
          <span className="truncate flex-1 text-left">
            {openSessions[draggedIdx].title}
          </span>
        </div>
      )}
    </>
  );
}
