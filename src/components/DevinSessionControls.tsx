import { useCallback, useEffect, useRef, useState } from "react";
import {
  Cloud,
  ExternalLink,
  GitPullRequest,
  Moon,
  Power,
  RefreshCw,
  Sun,
} from "lucide-react";
import type { DevinSessionInfo } from "../types";
import {
  archiveDevinSession,
  getDevinSessionStatus,
  syncDevinSessionMessages,
  terminateDevinSession,
  unarchiveDevinSession,
} from "../api";

interface DevinSessionControlsProps {
  sessionId: string;
  acpSessionId?: string | null;
  isLoading?: boolean;
  refreshTrigger?: number;
  compact?: boolean;
  onInfoChange?: (info: DevinSessionInfo | null) => void;
  onMessagesSynced?: () => void;
}

function buildFallbackDevinUrl(acpSessionId?: string | null): string | null {
  if (!acpSessionId) return null;
  const trimmed = acpSessionId.trim();
  if (!trimmed) return null;
  const clean = trimmed.startsWith("devin-") ? trimmed.slice(6) : trimmed;
  return `https://app.devin.ai/sessions/${clean}`;
}

function statusBadgeTone(status: string): string {
  const s = status.toLowerCase();
  if (s.includes("work") || s.includes("run") || s === "new") {
    return "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400";
  }
  if (s.includes("block") || s.includes("wait")) {
    return "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400";
  }
  if (s.includes("sleep") || s.includes("archiv")) {
    return "border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400";
  }
  if (s.includes("terminat") || s.includes("fail") || s.includes("error")) {
    return "border-destructive/40 bg-destructive/10 text-destructive";
  }
  return "border-border bg-muted/60 text-muted-foreground";
}

const MIN_AUTO_REFRESH_MS = 15_000;

export default function DevinSessionControls({
  sessionId,
  acpSessionId,
  isLoading = false,
  refreshTrigger = 0,
  compact = false,
  onInfoChange,
  onMessagesSynced,
}: DevinSessionControlsProps) {
  const [info, setInfo] = useState<DevinSessionInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const lastFetchedAtRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);
  const isLoadingRef = useRef<boolean>(isLoading);
  isLoadingRef.current = isLoading;
  const onInfoChangeRef = useRef(onInfoChange);
  const onMessagesSyncedRef = useRef(onMessagesSynced);
  onInfoChangeRef.current = onInfoChange;
  onMessagesSyncedRef.current = onMessagesSynced;

  const refresh = useCallback(
    async (force = false) => {
      if (inFlightRef.current) return;
      const now = Date.now();
      if (!force && now - lastFetchedAtRef.current < MIN_AUTO_REFRESH_MS) {
        return;
      }
      inFlightRef.current = true;
      setLoading(true);
      try {
        const next = await getDevinSessionStatus(sessionId);
        lastFetchedAtRef.current = Date.now();
        setInfo(next);
        onInfoChangeRef.current?.(next);
        // Never auto-sync REST /messages while Helix itself has an active turn
        // streaming (prevents racing with in-flight assistant messages).
        // Watermark check in backend skips /messages when updated_at is unchanged.
        if (!isLoadingRef.current) {
          try {
            const remoteUpdatedAt =
              next.updatedAt !== undefined && next.updatedAt !== null
                ? String(next.updatedAt)
                : null;
            const inserted = await syncDevinSessionMessages(
              sessionId,
              remoteUpdatedAt,
              false,
            );
            if (inserted > 0) {
              onMessagesSyncedRef.current?.();
            }
          } catch {
            // ignore best-effort message sync errors
          }
        }
      } catch {
        // Session may not have been started on Devin yet, or org_id not yet discovered.
      } finally {
        inFlightRef.current = false;
        setLoading(false);
      }
    },
    [sessionId],
  );

  useEffect(() => {
    setInfo(null);
    onInfoChangeRef.current?.(null);
    lastFetchedAtRef.current = 0;
    void refresh(true);
  }, [sessionId, acpSessionId, refresh]);

  useEffect(() => {
    if (refreshTrigger > 0) {
      void refresh(false);
    }
  }, [refreshTrigger, refresh]);

  // Auto-check for external updates (e.g. messages sent in app.devin.ai) when
  // returning focus to Helix, throttled by the 15s cooldown + updated_at watermark.
  useEffect(() => {
    const onFocusOrVisible = () => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }
      void refresh(false);
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [refresh]);

  const webUrl = info?.url || buildFallbackDevinUrl(acpSessionId);
  if (!webUrl) return null;

  const normalizedStatus = (info?.status || "").toLowerCase();
  const isArchivedOrSleeping =
    normalizedStatus.includes("sleep") || normalizedStatus.includes("archiv");
  const isTerminated = normalizedStatus.includes("terminat");

  const handleToggleArchive = async () => {
    setBusyAction("archive");
    try {
      if (isArchivedOrSleeping) {
        await unarchiveDevinSession(sessionId);
      } else {
        await archiveDevinSession(sessionId);
      }
      await refresh(true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSync = async () => {
    setBusyAction("sync");
    try {
      const remoteUpdatedAt =
        info?.updatedAt !== undefined && info?.updatedAt !== null
          ? String(info.updatedAt)
          : null;
      const inserted = await syncDevinSessionMessages(
        sessionId,
        remoteUpdatedAt,
        true,
      );
      if (inserted > 0) {
        onMessagesSynced?.();
      }
      await refresh(true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleTerminate = async () => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(
        "Permanently terminate this Devin Cloud session? Terminated sessions cannot be resumed.",
      )
    ) {
      return;
    }
    setBusyAction("terminate");
    try {
      await terminateDevinSession(sessionId);
      await refresh(true);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      data-compact={compact ? "true" : "false"}
      className={
        compact
          ? "inline-flex items-center gap-1 flex-nowrap shrink-0"
          : "inline-flex items-center gap-1.5 flex-wrap"
      }
    >
      {info?.status && (
        <span
          className={`inline-flex items-center gap-1 ${compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]"} rounded-md border font-medium ${statusBadgeTone(info.status)}`}
          title={
            typeof info?.acusConsumed === "number"
              ? `${info.statusDetail || `Devin status: ${info.status}`} · ${info.acusConsumed.toFixed(2)} ACU`
              : info.statusDetail || `Devin status: ${info.status}`
          }
        >
          <Cloud className="h-3 w-3 shrink-0" />
          <span>{info.status}</span>
        </span>
      )}

      {!compact && typeof info?.acusConsumed === "number" && (
        <span
          className="inline-flex items-center px-1.5 py-0.5 rounded-md border border-border bg-muted/40 text-[11px] font-mono text-muted-foreground"
          title="Autonomous Compute Units consumed"
        >
          {info.acusConsumed.toFixed(2)} ACU
        </span>
      )}

      {info?.pullRequests?.slice(0, compact ? 1 : 2).map((pr) => (
        <a
          key={pr.prUrl}
          href={pr.prUrl}
          target="_blank"
          rel="noreferrer"
          title={`Devin PR (${pr.prState || "open"})`}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-primary/30 bg-primary/10 text-primary text-[11px] font-mono hover:bg-primary/20 transition-colors"
        >
          <GitPullRequest className="h-3 w-3 shrink-0" />
          <span>PR</span>
        </a>
      ))}

      <a
        href={webUrl}
        target="_blank"
        rel="noreferrer"
        aria-label="Open in Devin"
        title="Open live Devin Cloud session & VM in browser"
        className={
          compact
            ? "inline-flex items-center justify-center h-6 w-6 rounded-md border border-border bg-background hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
            : "inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-border bg-background hover:bg-accent text-foreground text-[11px] font-medium transition-colors"
        }
      >
        {!compact && <span>Open in Devin</span>}
        <ExternalLink className="h-3 w-3 shrink-0" />
      </a>

      <button
        type="button"
        onClick={handleSync}
        disabled={loading || busyAction !== null}
        title="Sync latest Devin Cloud messages & status"
        aria-label="Refresh Devin Cloud session"
        className={
          compact
            ? "inline-flex items-center justify-center h-6 w-6 rounded-md border border-border bg-background hover:bg-accent text-muted-foreground hover:text-foreground disabled:opacity-50 transition-colors"
            : "inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-border bg-background hover:bg-accent text-muted-foreground hover:text-foreground text-[11px] font-medium disabled:opacity-50 transition-colors"
        }
      >
        <RefreshCw
          className={`h-3 w-3 shrink-0 ${loading || busyAction === "sync" ? "animate-spin" : ""}`}
        />
        {!compact && <span>Sync</span>}
      </button>

      {!isTerminated && (
        <>
          <button
            type="button"
            onClick={handleToggleArchive}
            disabled={busyAction !== null}
            title={
              isArchivedOrSleeping
                ? "Wake / unarchive Devin session"
                : "Sleep / archive Devin session"
            }
            aria-label={
              isArchivedOrSleeping
                ? "Wake Devin session"
                : "Sleep Devin session"
            }
            className="inline-flex items-center justify-center h-6 w-6 rounded-md border border-border bg-background hover:bg-accent text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            {isArchivedOrSleeping ? (
              <Sun className="h-3 w-3" />
            ) : (
              <Moon className="h-3 w-3" />
            )}
          </button>
          <button
            type="button"
            onClick={handleTerminate}
            disabled={busyAction !== null}
            title="Terminate Devin Cloud session"
            aria-label="Terminate Devin session"
            className="inline-flex items-center justify-center h-6 w-6 rounded-md border border-border bg-background hover:bg-destructive/15 text-muted-foreground hover:text-destructive disabled:opacity-50"
          >
            <Power className="h-3 w-3" />
          </button>
        </>
      )}
    </div>
  );
}
