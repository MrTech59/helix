import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Clock, Gauge, Settings } from "lucide-react";
import type {
  RateLimitBudgetSnapshot,
  SourceControlProviderKind,
} from "../../types";
import { listSourceControlRateLimits } from "../../api";
import { cn } from "../../lib/utils";

export interface RateLimitIndicatorProps {
  provider?: SourceControlProviderKind | string | null;
  host?: string | null;
  refreshKey?: number;
  className?: string;
  onOpenSettings?: () => void;
}

const LOW_BUDGET_RATIO_THRESHOLD = 0.2;
const LOW_BUDGET_ABSOLUTE_THRESHOLD = 100;

export function formatProviderName(provider: string): string {
  if (provider === "azure_devops") return "Azure DevOps";
  if (provider === "gitlab") return "GitLab";
  if (provider === "github") return "GitHub";
  return provider;
}

export function formatCountdownSeconds(totalSecs: number): string {
  const secs = Math.max(0, Math.ceil(totalSecs));
  if (secs <= 0) return "now";
  if (secs >= 3600) {
    const hours = Math.floor(secs / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  if (secs >= 60) {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
  }
  return `${secs}s`;
}

export function computeSecondsUntilReset(
  snapshot: RateLimitBudgetSnapshot,
  nowMs: number,
): number | null {
  if (snapshot.resetAt) {
    const resetMs = Date.parse(snapshot.resetAt);
    if (!Number.isNaN(resetMs)) {
      return Math.max(0, Math.ceil((resetMs - nowMs) / 1000));
    }
  }
  if (snapshot.retryAfterSecs != null && snapshot.retryAfterSecs > 0) {
    const updatedMs = Date.parse(snapshot.updatedAt);
    if (!Number.isNaN(updatedMs)) {
      const targetMs = updatedMs + snapshot.retryAfterSecs * 1000;
      return Math.max(0, Math.ceil((targetMs - nowMs) / 1000));
    }
    return Math.ceil(snapshot.retryAfterSecs);
  }
  return null;
}

export function getRateLimitSeverity(
  snapshot: RateLimitBudgetSnapshot,
): "critical" | "warning" | "ok" {
  if (snapshot.isRateLimited) return "critical";
  if (snapshot.remaining != null && snapshot.remaining <= 0) return "critical";
  if (
    snapshot.remaining != null &&
    snapshot.limit != null &&
    snapshot.limit > 0 &&
    (snapshot.remaining / snapshot.limit <= LOW_BUDGET_RATIO_THRESHOLD ||
      snapshot.remaining <= LOW_BUDGET_ABSOLUTE_THRESHOLD)
  ) {
    return "warning";
  }
  return "ok";
}

export default function RateLimitIndicator({
  provider,
  host,
  refreshKey = 0,
  className,
  onOpenSettings,
}: RateLimitIndicatorProps) {
  const [snapshots, setSnapshots] = useState<RateLimitBudgetSnapshot[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = await listSourceControlRateLimits();
        if (!cancelled && Array.isArray(list)) {
          setSnapshots(list);
          setNowMs(Date.now());
        }
      } catch {
        // Ignore transient fetch errors so rate-limit telemetry never blocks PR/Issue views
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [provider, host, refreshKey]);

  const constrained = useMemo(() => {
    const normalizedHost = host?.trim().toLowerCase() || null;
    return snapshots
      .filter((s) => {
        if (provider && s.provider !== provider) return false;
        if (normalizedHost && s.host.toLowerCase() !== normalizedHost) return false;
        return getRateLimitSeverity(s) !== "ok";
      })
      .sort((a, b) => {
        const sevA = getRateLimitSeverity(a) === "critical" ? 0 : 1;
        const sevB = getRateLimitSeverity(b) === "critical" ? 0 : 1;
        if (sevA !== sevB) return sevA - sevB;
        const ratioA =
          a.remaining != null && a.limit && a.limit > 0
            ? a.remaining / a.limit
            : 0;
        const ratioB =
          b.remaining != null && b.limit && b.limit > 0
            ? b.remaining / b.limit
            : 0;
        return ratioA - ratioB;
      });
  }, [snapshots, provider, host]);

  const hasActiveCountdown = useMemo(
    () =>
      constrained.some((s) => {
        const secs = computeSecondsUntilReset(s, nowMs);
        return secs !== null && secs > 0;
      }),
    [constrained, nowMs],
  );

  useEffect(() => {
    if (!hasActiveCountdown) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveCountdown]);

  if (constrained.length === 0) {
    return null;
  }

  return (
    <div className={cn("space-y-1.5", className)}>
      {constrained.map((snap) => {
        const severity = getRateLimitSeverity(snap);
        const isCritical = severity === "critical";
        const secsLeft = computeSecondsUntilReset(snap, nowMs);
        const providerLabel = formatProviderName(String(snap.provider));
        const resourceSuffix =
          snap.resource && snap.resource !== "rest"
            ? ` (${snap.resource})`
            : "";
        const budgetText =
          snap.remaining != null && snap.limit != null
            ? `${snap.remaining.toLocaleString()}/${snap.limit.toLocaleString()} remaining`
            : snap.remaining != null
              ? `${snap.remaining.toLocaleString()} remaining`
              : null;
        const countdownLabel =
          secsLeft !== null
            ? snap.resetAt
              ? secsLeft > 0
                ? `resets in ${formatCountdownSeconds(secsLeft)}`
                : "reset window reached"
              : secsLeft > 0
                ? `retry in ${formatCountdownSeconds(secsLeft)}`
                : "ready to retry"
            : null;

        return (
          <div
            key={`${snap.provider}:${snap.host}:${snap.resource}`}
            role={isCritical ? "alert" : "status"}
            aria-live="polite"
            className={cn(
              "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs",
              isCritical
                ? "border-destructive/40 bg-destructive/10 text-destructive"
                : "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
            )}
          >
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              {isCritical ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Gauge className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="font-medium">
                {providerLabel}
                {resourceSuffix} {isCritical ? "rate limited" : "API budget low"}
              </span>
              {!host && snap.host && (
                <span className="font-mono text-[11px] opacity-80">
                  ({snap.host})
                </span>
              )}
              {budgetText && (
                <span className="font-mono text-[11px] tabular-nums">
                  • {budgetText}
                </span>
              )}
              {countdownLabel && (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums">
                  • <Clock className="h-3 w-3 shrink-0" />
                  {countdownLabel}
                </span>
              )}
            </div>
            {onOpenSettings && snap.provider === "github" && isCritical && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1 text-[11px] font-medium underline underline-offset-2 hover:opacity-80 shrink-0"
              >
                <Settings className="h-3 w-3" />
                Configure Auth
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
