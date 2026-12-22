import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, BarChart3, Clock, RefreshCw } from "lucide-react";
import { getAgentProviderQuota } from "../api";
import type { ProviderQuotaSnapshot } from "../types";
import { cn } from "../lib/utils";
import { formatQuotaCountdown, getQuotaStatusTone } from "../utils/quotaFormat";

interface ProviderQuotaBadgeProps {
  agentConnectionId?: string | null;
  onOpenUsageReport?: () => void;
  pollIntervalMs?: number;
}

const DEFAULT_POLL_INTERVAL_MS = 180_000; // 3 minutes (non-intrusive, backed by 120s server cache)

export default function ProviderQuotaBadge({
  agentConnectionId,
  onOpenUsageReport,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
}: ProviderQuotaBadgeProps) {
  const [snapshot, setSnapshot] = useState<ProviderQuotaSnapshot | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const loadQuota = useCallback(
    async (forceRefresh = false) => {
      if (!agentConnectionId) {
        setSnapshot(null);
        return;
      }
      if (forceRefresh) setIsRefreshing(true);
      try {
        const res = await getAgentProviderQuota(agentConnectionId, forceRefresh);
        setSnapshot(res);
      } catch {
        // Silently stay subtle on transient transport errors.
      } finally {
        if (forceRefresh) setIsRefreshing(false);
      }
    },
    [agentConnectionId],
  );

  useEffect(() => {
    setSnapshot(null);
    setIsOpen(false);
    if (!agentConnectionId) return;
    let cancelled = false;

    const run = async () => {
      try {
        const res = await getAgentProviderQuota(agentConnectionId, false);
        if (!cancelled) setSnapshot(res);
      } catch {
        // Ignore transient fetch errors.
      }
    };

    void run();
    if (pollIntervalMs <= 0) {
      return () => {
        cancelled = true;
      };
    }

    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      void run();
    }, pollIntervalMs);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [agentConnectionId, pollIntervalMs]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [isOpen]);

  // Only surface the subtle indicator when quota data or an active rate-limit is present.
  if (
    !snapshot ||
    (snapshot.windows.length === 0 && snapshot.status !== "rate_limited")
  ) {
    return null;
  }

  const tone = getQuotaStatusTone(snapshot.status, snapshot.primaryUsedPercent);
  const remainingPct =
    typeof snapshot.primaryRemainingPercent === "number"
      ? Math.round(snapshot.primaryRemainingPercent)
      : null;
  const primaryWindow = snapshot.windows[0];
  const countdown = formatQuotaCountdown(
    primaryWindow?.resetInSeconds,
    snapshot.primaryResetsAt ?? primaryWindow?.resetsAt ?? snapshot.backoffUntil,
  );

  return (
    <div ref={containerRef} className="relative" data-testid="provider-quota-indicator">
      <button
        type="button"
        aria-label={`${snapshot.label} quota status`}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
        className="inline-flex items-center gap-1.5 px-1.5 py-0.5 sm:px-2 rounded-full bg-muted/60 hover:bg-accent text-foreground/90 transition-colors"
        title={
          snapshot.status === "rate_limited"
            ? `${snapshot.label} rate limited${countdown ? ` · resets in ${countdown}` : ""}`
            : `${snapshot.label} quota: ${remainingPct ?? "—"}% remaining${countdown ? ` · resets in ${countdown}` : ""}`
        }
      >
        <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", tone.dotClass)} />
        <span className="font-medium">{snapshot.label}</span>
        {snapshot.status === "rate_limited" ? (
          <span className={cn("font-mono", tone.textClass)}>Rate limited</span>
        ) : remainingPct !== null ? (
          <span className="font-mono tabular-nums">{remainingPct}% left</span>
        ) : null}
        {countdown && (
          <span className="hidden sm:inline-flex items-center gap-0.5 font-mono text-muted-foreground">
            <Clock className="h-2.5 w-2.5 opacity-75" />
            {countdown}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          className="absolute bottom-full right-0 sm:left-0 sm:right-auto mb-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-card text-card-foreground shadow-xl p-3 z-50 space-y-2.5 text-xs"
          role="region"
          aria-label={`${snapshot.label} quota details`}
        >
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-border/70">
            <div className="flex items-center gap-1.5 min-w-0">
              <Activity className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              <span className="font-semibold truncate">{snapshot.label} Quota</span>
              {snapshot.plan && (
                <span className="px-1.5 py-0.5 rounded bg-muted text-[10px] font-medium text-muted-foreground uppercase">
                  {snapshot.plan}
                </span>
              )}
            </div>
            <button
              type="button"
              aria-label="Refresh provider quota"
              onClick={() => void loadQuota(true)}
              disabled={isRefreshing}
              className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent transition-colors disabled:opacity-50"
              title="Refresh quota"
            >
              <RefreshCw className={cn("h-3 w-3", isRefreshing && "animate-spin")} />
            </button>
          </div>

          {snapshot.windows.length > 0 ? (
            <div className="space-y-2">
              {snapshot.windows.map((w) => {
                const wTone = getQuotaStatusTone(snapshot.status, w.usedPercent);
                const wCountdown = formatQuotaCountdown(w.resetInSeconds, w.resetsAt);
                return (
                  <div key={w.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-muted-foreground truncate">{w.label}</span>
                      <span className="font-mono tabular-nums shrink-0">
                        {Math.round(w.remainingPercent)}% left
                        {wCountdown ? ` · ${wCountdown}` : ""}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className={cn("h-full rounded-full transition-all", wTone.barClass)}
                        style={{ width: `${Math.min(100, Math.max(0, w.usedPercent))}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              {snapshot.error ?? "Rate limit active; waiting for reset window."}
            </p>
          )}

          {snapshot.backoffUntil && (
            <div className="text-[10px] text-amber-600 dark:text-amber-400">
              Polling paused until backoff expires
              {formatQuotaCountdown(null, snapshot.backoffUntil)
                ? ` (${formatQuotaCountdown(null, snapshot.backoffUntil)})`
                : ""}
              .
            </div>
          )}

          {onOpenUsageReport && (
            <div className="pt-1.5 border-t border-border/60">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onOpenUsageReport();
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium text-primary hover:bg-accent transition-colors"
              >
                <BarChart3 className="h-3 w-3" />
                Open Usage &amp; Quota Breakdown
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
