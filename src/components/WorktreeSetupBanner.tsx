import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCheck2,
  Loader2,
  Play,
  ShieldAlert,
  Terminal,
  X,
  XCircle,
} from "lucide-react";
import type { WorktreeBlockedPath, WorktreeHookLogLine } from "../types";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { cn } from "../lib/utils";

export interface WorktreeSetupState {
  status:
    | "idle"
    | "running"
    | "completed"
    | "failed"
    | "awaiting_trust";
  phase?: string;
  copiedFiles: string[];
  blockedPaths: WorktreeBlockedPath[];
  logs: WorktreeHookLogLine[];
  exitCode?: number | null;
  error?: string | null;
  hooksHash?: string;
  setupCommands?: string[];
  teardownCommands?: string[];
  repoRoot?: string;
}

interface WorktreeSetupBannerProps {
  state: WorktreeSetupState;
  canRunSetup?: boolean;
  isRunningSetup?: boolean;
  onReviewTrust?: () => void;
  onRerunSetup?: () => void;
  onDismiss?: () => void;
}

export default function WorktreeSetupBanner({
  state,
  canRunSetup = false,
  isRunningSetup = false,
  onReviewTrust,
  onRerunSetup,
  onDismiss,
}: WorktreeSetupBannerProps) {
  const [expanded, setExpanded] = useState(
    state.status === "failed" || state.status === "running",
  );

  const hasContent =
    state.status !== "idle" ||
    state.copiedFiles.length > 0 ||
    state.blockedPaths.length > 0 ||
    state.logs.length > 0;

  if (!hasContent) return null;

  const isRunning = state.status === "running" || isRunningSetup;
  const isAwaitingTrust = state.status === "awaiting_trust";
  const isFailed = state.status === "failed";
  const isCompleted = state.status === "completed";

  const statusText = isRunning
    ? "Running worktree setup hooks…"
    : isAwaitingTrust
      ? "Worktree setup hooks require repo trust approval"
      : isFailed
        ? `Worktree setup failed${state.exitCode != null ? ` (exit ${state.exitCode})` : ""}`
        : isCompleted
          ? "Worktree ready"
          : "Worktree initialized";

  return (
    <div
      data-testid="worktree-setup-banner"
      className={cn(
        "mx-3 mt-2 rounded-lg border text-xs transition-colors",
        isAwaitingTrust
          ? "border-amber-500/40 bg-amber-500/10"
          : isFailed
            ? "border-destructive/40 bg-destructive/10"
            : isRunning
              ? "border-primary/40 bg-primary/5"
              : "border-border/80 bg-card/60",
      )}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          {isRunning ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
          ) : isAwaitingTrust ? (
            <ShieldAlert className="h-3.5 w-3.5 text-amber-500 shrink-0" />
          ) : isFailed ? (
            <XCircle className="h-3.5 w-3.5 text-destructive shrink-0" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
          )}
          <span className="font-medium text-foreground truncate">
            {statusText}
          </span>
          {state.copiedFiles.length > 0 && (
            <Badge
              variant="secondary"
              className="text-[10px] font-mono gap-1 py-0"
              data-testid="worktree-copied-files-badge"
            >
              <FileCheck2 className="h-2.5 w-2.5" />
              {state.copiedFiles.length}{" "}
              {state.copiedFiles.length === 1 ? "file copied" : "files copied"}
            </Badge>
          )}
          {state.blockedPaths.length > 0 && (
            <Badge
              variant="outline"
              className="text-[10px] border-amber-500/40 text-amber-600 dark:text-amber-400 gap-1 py-0"
            >
              <AlertTriangle className="h-2.5 w-2.5" />
              {state.blockedPaths.length} blocked
            </Badge>
          )}
          {state.logs.length > 0 && (
            <Badge variant="outline" className="text-[10px] font-mono py-0">
              {state.logs.length} log{" "}
              {state.logs.length === 1 ? "line" : "lines"}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isAwaitingTrust && onReviewTrust && (
            <Button
              type="button"
              size="xs"
              variant="default"
              onClick={onReviewTrust}
              data-testid="worktree-review-trust-btn"
            >
              <ShieldAlert className="h-3 w-3 mr-1" />
              Review & Trust
            </Button>
          )}
          {!isAwaitingTrust && canRunSetup && onRerunSetup && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={isRunning}
              onClick={onRerunSetup}
              title="Run worktree setup hooks again"
            >
              <Play className="h-3 w-3 mr-1" />
              Run Setup
            </Button>
          )}
          {(state.copiedFiles.length > 0 ||
            state.blockedPaths.length > 0 ||
            state.logs.length > 0 ||
            state.error) && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              data-testid="worktree-setup-details-toggle"
            >
              {expanded ? (
                <ChevronDown className="h-3 w-3 mr-1" />
              ) : (
                <ChevronRight className="h-3 w-3 mr-1" />
              )}
              Details
            </Button>
          )}
          {!isRunning && onDismiss && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Dismiss worktree setup status"
              onClick={onDismiss}
              className="h-6 w-6 text-muted-foreground"
            >
              <X className="h-3 w-3" />
            </Button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="px-3 pb-2.5 pt-1 border-t border-border/50 space-y-2.5">
          {state.copiedFiles.length > 0 && (
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">
                Copied via .worktreeinclude / worktree.include
              </div>
              <div className="flex flex-wrap gap-1">
                {state.copiedFiles.map((file) => (
                  <span
                    key={file}
                    className="inline-flex items-center rounded border border-border/70 bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] text-foreground"
                  >
                    {file}
                  </span>
                ))}
              </div>
            </div>
          )}

          {state.blockedPaths.length > 0 && (
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                Blocked Unsafe Paths
              </div>
              <div className="space-y-1">
                {state.blockedPaths.map((bp, i) => (
                  <div
                    key={`${bp.path}-${i}`}
                    className="rounded border border-amber-500/30 bg-amber-500/5 px-2 py-1 font-mono text-[11px] flex items-center justify-between gap-2"
                  >
                    <span className="truncate">{bp.path}</span>
                    <span className="text-muted-foreground shrink-0">
                      {bp.reason}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {state.logs.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                <Terminal className="h-3 w-3" />
                <span>Hook Output</span>
              </div>
              <div
                data-testid="worktree-hook-logs"
                className="max-h-40 overflow-auto rounded-md border border-border/70 bg-zinc-950/90 text-zinc-100 p-2 font-mono text-[11px] space-y-0.5"
              >
                {state.logs.map((entry, idx) => (
                  <div
                    key={`${entry.timestamp}-${idx}`}
                    className={cn(
                      "whitespace-pre-wrap break-all leading-relaxed",
                      entry.stream === "stderr"
                        ? "text-amber-300"
                        : entry.stream === "command"
                          ? "text-cyan-300 font-semibold"
                          : "text-zinc-200",
                    )}
                  >
                    {entry.stream === "command" ? `$ ${entry.line}` : entry.line}
                  </div>
                ))}
              </div>
            </div>
          )}

          {state.error && (
            <div className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
              {state.error}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
