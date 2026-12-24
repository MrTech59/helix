import { memo } from "react";
import { Clock } from "lucide-react";
import type { TeamworkRun } from "../../types";
import { cn } from "../../lib/utils";
import {
  computeTeamworkRunDuration,
  useTeamworkDurationClock,
} from "../../utils/teamworkDuration";

interface TeamworkRunDurationBadgeProps {
  run: TeamworkRun;
  compact?: boolean;
  className?: string;
}

const TeamworkRunDurationBadge = memo(function TeamworkRunDurationBadge({
  run,
  compact = false,
  className,
}: TeamworkRunDurationBadgeProps) {
  const nowMs = useTeamworkDurationClock(run);
  const runDuration = computeTeamworkRunDuration(run, nowMs);

  if (!runDuration) {
    return null;
  }

  const statusLabel = run.status.replace("_", " ");
  const title = runDuration.isLive
    ? `Teamwork run elapsed time (${statusLabel})`
    : `Teamwork run total duration (${statusLabel})`;

  return (
    <div
      data-testid="session-teamwork-run-duration"
      data-live={runDuration.isLive ? "true" : "false"}
      title={title}
      aria-label={`Teamwork run duration ${runDuration.formatted}`}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-mono tabular-nums shrink-0 transition-colors",
        runDuration.isLive
          ? "border-violet-500/35 bg-violet-500/10 text-violet-400 font-medium"
          : run.status === "completed"
            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400 font-medium"
            : run.status === "failed"
              ? "border-red-500/35 bg-red-500/10 text-red-400 font-medium"
              : "border-border/80 bg-background/70 text-foreground/90 font-medium",
        className,
      )}
    >
      {runDuration.isLive && (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 rounded-full bg-violet-400 animate-pulse shrink-0"
        />
      )}
      <Clock className="h-3 w-3 shrink-0 opacity-80" aria-hidden="true" />
      {!compact && (
        <span className="font-sans text-[10px] uppercase tracking-wide opacity-80 hidden sm:inline">
          {runDuration.isLive ? "Elapsed" : statusLabel}
        </span>
      )}
      <span>{runDuration.formatted}</span>
    </div>
  );
});

export default TeamworkRunDurationBadge;
