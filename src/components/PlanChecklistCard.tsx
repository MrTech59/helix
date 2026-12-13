import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  ListTodo,
  Loader2,
  MinusCircle,
  XCircle,
} from "lucide-react";
import type { PlanEntry } from "../types";
import { cn } from "../lib/utils";

interface PlanChecklistCardProps {
  entries: PlanEntry[];
  isLive?: boolean;
  defaultExpanded?: boolean;
}

export default function PlanChecklistCard({
  entries,
  isLive = false,
  defaultExpanded = true,
}: PlanChecklistCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  if (entries.length === 0) return null;

  const total = entries.length;
  const completedCount = entries.filter((e) => {
    const s = e.status.toLowerCase();
    return s === "completed" || s === "done";
  }).length;
  const allDone = completedCount === total;
  const percent = Math.round((completedCount / total) * 100);

  return (
    <div
      className="max-w-3xl rounded-xl border border-border/80 bg-card/60 text-xs overflow-hidden"
      aria-label="Agent task plan"
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-3 px-3 py-2 hover:bg-muted/40 transition-colors text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          {allDone ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
          ) : (
            <ListTodo
              className={cn(
                "h-3.5 w-3.5 shrink-0",
                isLive ? "text-primary" : "text-muted-foreground",
              )}
            />
          )}
          <span className="font-medium text-foreground">Tasks</span>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {completedCount}/{total} completed
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="w-16 h-1.5 rounded-full bg-muted overflow-hidden">
            <div
              className={cn(
                "h-full transition-all duration-300",
                allDone ? "bg-emerald-500" : "bg-primary",
              )}
              style={{ width: `${percent}%` }}
            />
          </div>
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
          )}
        </div>
      </button>

      {expanded && (
        <ol className="border-t border-border/60 px-3 py-2 space-y-1.5">
          {entries.map((entry, idx) => {
            const status = entry.status.toLowerCase();
            const isCompleted = status === "completed" || status === "done";
            const isInProgress =
              status === "in_progress" || status === "running";
            const isFailed = status === "failed" || status === "cancelled";
            const isSkipped = status === "skipped";

            return (
              <li
                key={`${idx}-${entry.content.slice(0, 24)}`}
                className="flex items-start gap-2 leading-relaxed"
              >
                <span className="mt-0.5 shrink-0">
                  {isCompleted ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                  ) : isInProgress ? (
                    <Loader2 className="h-3.5 w-3.5 text-primary animate-spin" />
                  ) : isFailed ? (
                    <XCircle className="h-3.5 w-3.5 text-destructive" />
                  ) : isSkipped ? (
                    <MinusCircle className="h-3.5 w-3.5 text-muted-foreground/60" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 text-muted-foreground/50" />
                  )}
                </span>
                <span
                  className={cn(
                    "min-w-0 flex-1 break-words",
                    isCompleted && "text-muted-foreground",
                    isInProgress && "font-medium text-foreground",
                    isFailed && "text-destructive/90",
                    isSkipped && "text-muted-foreground line-through",
                    !isCompleted &&
                      !isInProgress &&
                      !isFailed &&
                      !isSkipped &&
                      "text-foreground/90",
                  )}
                >
                  {entry.content}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
