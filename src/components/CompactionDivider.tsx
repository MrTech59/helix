import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Loader2,
  Minimize2,
} from "lucide-react";
import type { CompactionItem } from "../types";
import { formatCompactTokens } from "../utils/sessionStats";
import { cn } from "../lib/utils";

interface CompactionDividerProps {
  item: CompactionItem;
}

export function parsePersistedCompaction(
  content: string,
): CompactionItem | null {
  try {
    const raw = JSON.parse(content);
    if (!raw || typeof raw !== "object") return null;
    const compactionId =
      typeof raw.compactionId === "string" && raw.compactionId.trim()
        ? raw.compactionId
        : "compaction";
    const status =
      typeof raw.status === "string" && raw.status.trim()
        ? raw.status
        : "completed";
    const summary =
      typeof raw.summary === "string" && raw.summary.trim()
        ? raw.summary
        : null;
    const error =
      typeof raw.error === "string" && raw.error.trim() ? raw.error : null;
    const beforeTokens =
      typeof raw.beforeTokens === "number" && Number.isFinite(raw.beforeTokens)
        ? raw.beforeTokens
        : null;
    const afterTokens =
      typeof raw.afterTokens === "number" && Number.isFinite(raw.afterTokens)
        ? raw.afterTokens
        : null;
    return {
      compactionId,
      status,
      summary,
      error,
      beforeTokens,
      afterTokens,
    };
  } catch {
    return null;
  }
}

export default function CompactionDivider({ item }: CompactionDividerProps) {
  const [expanded, setExpanded] = useState(false);
  const status = item.status.toLowerCase();
  const isInProgress = status === "in_progress" || status === "running";
  const isFailed = status === "failed" || status === "error";
  const isCancelled = status === "cancelled" || status === "canceled";

  const hasTokenDelta =
    typeof item.beforeTokens === "number" &&
    typeof item.afterTokens === "number";
  const beforeLabel =
    typeof item.beforeTokens === "number"
      ? formatCompactTokens(item.beforeTokens)
      : null;
  const afterLabel =
    typeof item.afterTokens === "number"
      ? formatCompactTokens(item.afterTokens)
      : null;

  const baseLabel = isInProgress
    ? "Compacting context…"
    : isFailed
      ? "Context compaction failed"
      : isCancelled
        ? "Context compaction cancelled"
        : "Context compacted";

  const ariaLabel = hasTokenDelta
    ? `${baseLabel} ${beforeLabel} to ${afterLabel} tokens`
    : item.error
      ? `${baseLabel}: ${item.error}`
      : baseLabel;

  const summaryText = item.summary?.trim() || null;

  return (
    <div
      role="separator"
      aria-label={ariaLabel}
      className="my-2 select-none"
    >
      <div className="flex items-center gap-2.5">
        <div className="h-px flex-1 bg-border/60" />
        <div
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px]",
            isFailed
              ? "border-destructive/40 bg-destructive/5 text-destructive"
              : "border-border/60 bg-muted/40 text-muted-foreground",
          )}
        >
          {isInProgress ? (
            <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
          ) : isFailed ? (
            <AlertTriangle className="h-3 w-3 shrink-0" />
          ) : (
            <Minimize2 className="h-3 w-3 shrink-0" />
          )}
          <span className="font-medium">{baseLabel}</span>
          {hasTokenDelta && (
            <span className="inline-flex items-center gap-1 font-mono text-[10px] opacity-85">
              <span>{beforeLabel}</span>
              <ArrowRight className="h-2.5 w-2.5" aria-hidden="true" />
              <span>{afterLabel} tok</span>
            </span>
          )}
          {!hasTokenDelta && afterLabel && !isInProgress && !isFailed && (
            <span className="font-mono text-[10px] opacity-85">
              {afterLabel} tok
            </span>
          )}
          {item.error && (
            <span className="max-w-xs truncate opacity-85 select-text">
              · {item.error}
            </span>
          )}
          {summaryText && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="ml-0.5 inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] hover:bg-accent/60 hover:text-foreground transition-colors"
              aria-expanded={expanded}
            >
              {expanded ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
              <span>Summary</span>
            </button>
          )}
        </div>
        <div className="h-px flex-1 bg-border/60" />
      </div>

      {expanded && summaryText && (
        <div className="mt-1.5 mx-auto max-w-2xl rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground whitespace-pre-wrap select-text">
          {summaryText}
        </div>
      )}
    </div>
  );
}
