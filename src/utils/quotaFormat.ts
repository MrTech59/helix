import type { QuotaStatus } from "../types";

export function formatQuotaCountdown(
  resetInSeconds?: number | null,
  resetsAt?: string | null,
  nowMs: number = Date.now(),
): string | null {
  let secs: number | null =
    typeof resetInSeconds === "number" && Number.isFinite(resetInSeconds)
      ? Math.max(0, Math.round(resetInSeconds))
      : null;

  if (secs === null && resetsAt) {
    const parsed = Date.parse(resetsAt);
    if (!Number.isNaN(parsed)) {
      secs = Math.max(0, Math.round((parsed - nowMs) / 1000));
    }
  }

  if (secs === null) return null;
  if (secs <= 30) return "now";

  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  const mins = Math.floor((secs % 3600) / 60);

  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  return `${Math.max(1, mins)}m`;
}

export function getQuotaStatusTone(status: QuotaStatus, usedPercent?: number | null): {
  dotClass: string;
  barClass: string;
  textClass: string;
  badgeClass: string;
} {
  const effectiveUsed = typeof usedPercent === "number" ? usedPercent : 0;
  if (status === "exhausted" || status === "rate_limited" || effectiveUsed >= 95) {
    return {
      dotClass: "bg-red-500",
      barClass: "bg-red-500",
      textClass: "text-red-500 dark:text-red-400",
      badgeClass: "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400",
    };
  }
  if (status === "warning" || effectiveUsed >= 80) {
    return {
      dotClass: "bg-amber-500",
      barClass: "bg-amber-500",
      textClass: "text-amber-600 dark:text-amber-400",
      badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
    };
  }
  if (status === "error" || status === "unavailable") {
    return {
      dotClass: "bg-muted-foreground/50",
      barClass: "bg-muted-foreground/50",
      textClass: "text-muted-foreground",
      badgeClass: "border-border bg-muted/40 text-muted-foreground",
    };
  }
  return {
    dotClass: "bg-emerald-500",
    barClass: "bg-emerald-500",
    textClass: "text-emerald-600 dark:text-emerald-400",
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  };
}
