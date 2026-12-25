import { useEffect, useRef, useState } from "react";
import {
  Bell,
  Check,
  ChevronDown,
  Compass,
  Plus,
} from "lucide-react";
import type { Project, Session } from "../types";
import { cn } from "../lib/utils";

export interface SimpleModeBarProps {
  captainSessions: Session[];
  activeCaptainSessionId: string | null;
  projects: Project[];
  runningSessionIds?: ReadonlySet<string>;
  inboxBadgeCount: number;
  showingInbox: boolean;
  isCreatingSession?: boolean;
  onSelectCaptainSession: (session: Session) => void;
  onNewCaptainSession: () => void;
  onToggleInbox: () => void;
}

export default function SimpleModeBar({
  captainSessions,
  activeCaptainSessionId,
  projects,
  runningSessionIds,
  inboxBadgeCount,
  showingInbox,
  isCreatingSession = false,
  onSelectCaptainSession,
  onNewCaptainSession,
  onToggleInbox,
}: SimpleModeBarProps) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);

  const activeSession =
    captainSessions.find((s) => s.id === activeCaptainSessionId) ??
    captainSessions[0] ??
    null;

  const projectNameById = new Map(projects.map((p) => [p.id, p.name]));

  useEffect(() => {
    if (!switcherOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (
        switcherRef.current &&
        !switcherRef.current.contains(e.target as Node)
      ) {
        setSwitcherOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSwitcherOpen(false);
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [switcherOpen]);

  return (
    <div
      data-testid="simple-mode-bar"
      className="relative z-30 h-10 px-3 border-b border-border/60 bg-background/85 backdrop-blur-sm flex items-center justify-between gap-2 shrink-0"
    >
      <div className="flex items-center gap-2 min-w-0">
        <div ref={switcherRef} className="relative">
          <button
            type="button"
            data-testid="simple-captain-switcher"
            aria-haspopup="menu"
            aria-expanded={switcherOpen}
            onClick={() => setSwitcherOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-border/70 bg-muted/40 hover:bg-accent text-xs font-medium text-foreground transition-colors cursor-pointer max-w-[260px]"
          >
            <Compass className="h-3.5 w-3.5 text-primary shrink-0" />
            <span className="truncate">
              {activeSession?.title || "Workspace Captain"}
            </span>
            <ChevronDown
              className={cn(
                "h-3 w-3 text-muted-foreground shrink-0 transition-transform duration-150",
                switcherOpen && "rotate-180",
              )}
            />
          </button>

          {switcherOpen && (
            <div
              role="menu"
              aria-label="Captain threads"
              data-testid="simple-captain-switcher-menu"
              className="absolute left-0 top-full mt-1.5 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-border bg-popover text-popover-foreground shadow-xl py-1.5 z-50 text-xs"
            >
              <div className="px-3 py-1 flex items-center justify-between border-b border-border/60 mb-1">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Captain Threads
                </span>
                <button
                  type="button"
                  data-testid="simple-new-captain-btn"
                  disabled={isCreatingSession}
                  onClick={() => {
                    setSwitcherOpen(false);
                    onNewCaptainSession();
                  }}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium text-primary hover:bg-primary/10 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Plus className="h-3 w-3" />
                  <span>New Captain</span>
                </button>
              </div>
              {captainSessions.length === 0 ? (
                <div className="px-3 py-2 text-[11px] text-muted-foreground">
                  No Captain threads yet.
                </div>
              ) : (
                <div className="max-h-64 overflow-y-auto py-0.5">
                  {captainSessions.map((sess) => {
                    const isSelected = sess.id === activeCaptainSessionId;
                    const isRunning = runningSessionIds?.has(sess.id) ?? false;
                    const scopeLabel = sess.project_id
                      ? (projectNameById.get(sess.project_id) ?? "Project")
                      : "Workspace";
                    return (
                      <button
                        key={sess.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setSwitcherOpen(false);
                          onSelectCaptainSession(sess);
                        }}
                        className={cn(
                          "w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-accent hover:text-accent-foreground transition-colors cursor-pointer",
                          isSelected && "bg-accent/60 font-medium",
                        )}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Compass className="h-3.5 w-3.5 text-primary/80 shrink-0" />
                          <span className="min-w-0">
                            <span className="block truncate">{sess.title}</span>
                            <span className="block text-[10px] text-muted-foreground truncate">
                              {scopeLabel}
                            </span>
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 shrink-0">
                          {isRunning && (
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse"
                              aria-label="Running"
                            />
                          )}
                          {isSelected && (
                            <Check className="h-3.5 w-3.5 text-primary" />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          data-testid="simple-needs-attention-btn"
          aria-pressed={showingInbox}
          onClick={onToggleInbox}
          title={
            inboxBadgeCount > 0
              ? `${inboxBadgeCount} item${inboxBadgeCount === 1 ? "" : "s"} needing attention`
              : "Open Inbox"
          }
          className={cn(
            "inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border text-xs font-medium transition-colors cursor-pointer",
            showingInbox
              ? "border-primary/40 bg-primary/15 text-primary"
              : inboxBadgeCount > 0
                ? "border-amber-500/40 bg-amber-500/12 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20"
                : "border-border/70 bg-muted/30 text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
        >
          <Bell className="h-3.5 w-3.5 shrink-0" />
          <span>{inboxBadgeCount > 0 ? "Needs Attention" : "Inbox"}</span>
          {inboxBadgeCount > 0 && (
            <span
              data-testid="simple-needs-attention-count"
              className="tabular-nums text-[11px] px-1.5 py-0.25 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 font-semibold"
            >
              {inboxBadgeCount}
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
