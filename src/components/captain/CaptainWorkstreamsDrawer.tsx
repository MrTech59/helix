import {
  ArrowUpRight,
  CheckCircle2,
  FolderGit2,
  GitBranch,
  GitFork,
  HelpCircle,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Square,
  X,
} from "lucide-react";
import type { CaptainWorkstreamSummary } from "../../types";
import { cn } from "../../lib/utils";
import { stripMarkdown } from "../../utils/stripMarkdown";

interface CaptainWorkstreamsDrawerProps {
  workstreams: CaptainWorkstreamSummary[];
  loading?: boolean;
  onOpenSession: (sessionId: string) => void;
  onCancelWorkstream?: (sessionId: string) => void;
  onRefresh?: () => void;
  onClose?: () => void;
}

function getWorkstreamStatusMeta(ws: CaptainWorkstreamSummary): {
  label: string;
  className: string;
  Icon: typeof Loader2;
  spin?: boolean;
} {
  if (ws.hasPendingPermission) {
    return {
      label: "Needs Approval",
      className:
        "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
      Icon: ShieldAlert,
    };
  }
  if (ws.hasPendingQuestion) {
    return {
      label: "Needs Answer",
      className:
        "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30",
      Icon: HelpCircle,
    };
  }
  if (ws.isRunning) {
    return {
      label: "Running",
      className: "bg-primary/15 text-primary border-primary/30",
      Icon: Loader2,
      spin: true,
    };
  }
  return {
    label: "Idle",
    className: "bg-muted text-muted-foreground border-border/70",
    Icon: CheckCircle2,
  };
}

export default function CaptainWorkstreamsDrawer({
  workstreams,
  loading = false,
  onOpenSession,
  onCancelWorkstream,
  onRefresh,
  onClose,
}: CaptainWorkstreamsDrawerProps) {
  const runningCount = workstreams.filter((w) => w.isRunning).length;
  const attentionCount = workstreams.filter(
    (w) => w.hasPendingPermission || w.hasPendingQuestion,
  ).length;

  return (
    <section
      aria-label="Active Workstreams"
      data-testid="captain-workstreams-drawer"
      className="border-b border-border bg-card/70 backdrop-blur-sm"
    >
      <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-border/60">
        <div className="flex items-center gap-2 min-w-0">
          <GitFork className="h-3.5 w-3.5 text-primary shrink-0" />
          <h3 className="text-xs font-semibold text-foreground">
            Active Workstreams
          </h3>
          <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground tabular-nums">
            {workstreams.length}
          </span>
          {runningCount > 0 && (
            <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-primary/15 text-primary font-medium tabular-nums">
              {runningCount} running
            </span>
          )}
          {attentionCount > 0 && (
            <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-medium tabular-nums">
              {attentionCount} waiting
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refresh workstreams"
              title="Refresh workstreams"
              disabled={loading}
              className="p-1 rounded-md hover:bg-accent text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", loading && "animate-spin")}
              />
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close workstreams drawer"
              title="Close workstreams drawer"
              className="p-1 rounded-md hover:bg-accent text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="max-h-64 overflow-y-auto px-4 py-2.5">
        {workstreams.length === 0 ? (
          <p className="text-xs text-muted-foreground py-2">
            No active workstreams yet. Ask Captain to tackle a task and it will
            delegate here.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {workstreams.map((ws) => {
              const status = getWorkstreamStatusMeta(ws);
              const StatusIcon = status.Icon;
              return (
                <div
                  key={ws.sessionId}
                  data-testid={`captain-workstream-${ws.sessionId}`}
                  className="rounded-lg border border-border/80 bg-background/80 p-2.5 space-y-1.5 hover:border-primary/40 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenSession(ws.sessionId);
                        }}
                        className="text-xs font-semibold text-foreground hover:text-primary text-left truncate block w-full cursor-pointer"
                        title={ws.title}
                      >
                        {ws.title}
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-medium",
                            status.className,
                          )}
                        >
                          <StatusIcon
                            className={cn(
                              "h-2.5 w-2.5 shrink-0",
                              status.spin && "animate-spin",
                            )}
                          />
                          {status.label}
                        </span>
                        {ws.projectName && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-muted/70 text-[10px] text-muted-foreground max-w-[130px] truncate">
                            <FolderGit2 className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate">{ws.projectName}</span>
                          </span>
                        )}
                        {ws.worktreeBranch && (
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-muted/70 font-mono text-[10px] text-muted-foreground max-w-[150px] truncate"
                            title={ws.worktreeBranch}
                          >
                            <GitBranch className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate">{ws.worktreeBranch}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {ws.isRunning && onCancelWorkstream && (
                        <button
                          type="button"
                          onClick={() => onCancelWorkstream(ws.sessionId)}
                          aria-label={`Cancel workstream ${ws.title}`}
                          title="Stop workstream"
                          className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md border border-destructive/30 bg-destructive/10 hover:bg-destructive/20 text-destructive text-[11px] font-medium transition-colors cursor-pointer"
                        >
                          <Square className="h-2.5 w-2.5 fill-current" />
                          <span>Stop</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenSession(ws.sessionId);
                        }}
                        aria-label={`Open workstream ${ws.title}`}
                        title="Open workstream session"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border/80 bg-muted/50 hover:bg-accent text-foreground text-[11px] font-medium transition-colors cursor-pointer"
                      >
                        <span>Open</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {(() => {
                    const previewText = ws.lastMessagePreview
                      ? stripMarkdown(ws.lastMessagePreview)
                      : "";
                    return previewText ? (
                      <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">
                        {previewText}
                      </p>
                    ) : null;
                  })()}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
