import { useMemo } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Compass,
  FileText,
  GitBranch,
  Info,
  PauseCircle,
} from "lucide-react";
import type {
  CaptainMessageKind,
  CaptainMessageMetadata,
  CaptainWorkstreamSummary,
  Message,
} from "../../types";
import { cn } from "../../lib/utils";
import MarkdownMessage from "../MarkdownMessage";

export function parseCaptainMessageMetadata(
  raw?: string | null,
): CaptainMessageMetadata | null {
  if (!raw || typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const kind =
      typeof parsed.captainMessageKind === "string"
        ? (parsed.captainMessageKind as CaptainMessageKind)
        : undefined;
    const title =
      typeof parsed.title === "string" && parsed.title.trim()
        ? parsed.title.trim()
        : null;
    const relatedSessionIds = Array.isArray(parsed.relatedSessionIds)
      ? parsed.relatedSessionIds.filter(
          (id): id is string => typeof id === "string" && id.trim().length > 0,
        )
      : undefined;
    const relatedSessionId =
      typeof parsed.relatedSessionId === "string" &&
      parsed.relatedSessionId.trim()
        ? parsed.relatedSessionId.trim()
        : null;
    const turnKind =
      parsed.turnKind === "user" ||
      parsed.turnKind === "wakeup" ||
      parsed.turnKind === "nudge"
        ? parsed.turnKind
        : undefined;
    return {
      captainMessageKind: kind,
      title,
      relatedSessionIds,
      relatedSessionId,
      turnKind,
    };
  } catch {
    return null;
  }
}

interface CaptainMessageCardProps {
  message: Message;
  sessionId: string;
  workstreams?: CaptainWorkstreamSummary[];
  onOpenSession?: (sessionId: string) => void;
  onOpenFile?: (path: string, range?: { startLine: number; endLine?: number }) => void;
  onDownloadFile?: (path: string) => void;
  onRevealFile?: (path: string) => void;
  knownFiles?: Array<{ name: string; path: string }>;
}

const KIND_STYLES: Record<
  CaptainMessageKind,
  {
    border: string;
    bg: string;
    badgeBg: string;
    badgeText: string;
    label: string;
    Icon: typeof Compass;
  }
> = {
  update: {
    border: "border-l-primary/70 border-border/70",
    bg: "bg-card/80",
    badgeBg: "bg-primary/10",
    badgeText: "text-primary",
    label: "Update",
    Icon: Compass,
  },
  milestone: {
    border: "border-l-emerald-500 border-emerald-500/25",
    bg: "bg-emerald-500/[0.04]",
    badgeBg: "bg-emerald-500/15",
    badgeText: "text-emerald-600 dark:text-emerald-400",
    label: "Milestone",
    Icon: CheckCircle2,
  },
  summary: {
    border: "border-l-indigo-500 border-indigo-500/25",
    bg: "bg-indigo-500/[0.04]",
    badgeBg: "bg-indigo-500/15",
    badgeText: "text-indigo-600 dark:text-indigo-400",
    label: "Summary",
    Icon: FileText,
  },
  alert: {
    border: "border-l-amber-500 border-amber-500/30",
    bg: "bg-amber-500/[0.05]",
    badgeBg: "bg-amber-500/15",
    badgeText: "text-amber-700 dark:text-amber-300",
    label: "Alert",
    Icon: AlertTriangle,
  },
  loop_guard: {
    border: "border-l-amber-500 border-amber-500/40",
    bg: "bg-amber-500/[0.08]",
    badgeBg: "bg-amber-500/20",
    badgeText: "text-amber-700 dark:text-amber-300",
    label: "Autonomous Updates Paused",
    Icon: PauseCircle,
  },
  fallback: {
    border: "border-l-muted-foreground/40 border-border/70",
    bg: "bg-muted/25",
    badgeBg: "bg-muted",
    badgeText: "text-muted-foreground",
    label: "Captain",
    Icon: Info,
  },
  question: {
    border: "border-l-sky-500 border-sky-500/25",
    bg: "bg-sky-500/[0.04]",
    badgeBg: "bg-sky-500/15",
    badgeText: "text-sky-600 dark:text-sky-400",
    label: "Question",
    Icon: Compass,
  },
};

export default function CaptainMessageCard({
  message,
  sessionId,
  workstreams = [],
  onOpenSession,
  onOpenFile,
  onDownloadFile,
  onRevealFile,
  knownFiles,
}: CaptainMessageCardProps) {
  const metadata = useMemo(
    () => parseCaptainMessageMetadata(message.metadata_json),
    [message.metadata_json],
  );

  const kind: CaptainMessageKind = metadata?.captainMessageKind ?? "update";
  const style = KIND_STYLES[kind] ?? KIND_STYLES.update;
  const KindIcon = style.Icon;

  const relatedIds = useMemo(() => {
    const ids = new Set<string>();
    if (metadata?.relatedSessionIds) {
      for (const id of metadata.relatedSessionIds) ids.add(id);
    }
    if (metadata?.relatedSessionId) {
      ids.add(metadata.relatedSessionId);
    }
    return Array.from(ids);
  }, [metadata]);

  const workstreamById = useMemo(() => {
    const map = new Map<string, CaptainWorkstreamSummary>();
    for (const ws of workstreams) {
      map.set(ws.sessionId, ws);
    }
    return map;
  }, [workstreams]);

  const showHeader =
    Boolean(metadata?.title) ||
    kind === "milestone" ||
    kind === "summary" ||
    kind === "alert" ||
    kind === "loop_guard";

  return (
    <div
      data-testid="captain-message-card"
      data-captain-kind={kind}
      className={cn(
        "rounded-xl border border-l-[3px] px-4 py-3 space-y-2 transition-colors",
        style.border,
        style.bg,
      )}
    >
      {showHeader && (
        <div className="flex items-center flex-wrap gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium",
              style.badgeBg,
              style.badgeText,
            )}
          >
            <KindIcon className="h-3 w-3 shrink-0" />
            {style.label}
          </span>
          {metadata?.title && (
            <h4 className="text-sm font-semibold text-foreground leading-snug">
              {metadata.title}
            </h4>
          )}
        </div>
      )}

      <div className="min-w-0">
        <MarkdownMessage
          content={message.content}
          sessionId={sessionId}
          onOpenFile={onOpenFile}
          onDownloadFile={onDownloadFile}
          onRevealFile={onRevealFile}
          knownFiles={knownFiles}
        />
      </div>

      {relatedIds.length > 0 && (
        <div
          data-testid="captain-related-workstreams"
          className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/50"
        >
          <span className="text-[11px] text-muted-foreground mr-0.5">
            Workstreams:
          </span>
          {relatedIds.map((wsId) => {
            const ws = workstreamById.get(wsId);
            const label = ws?.title || `Session ${wsId.slice(0, 8)}`;
            return (
              <button
                key={wsId}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSession?.(wsId);
                }}
                disabled={!onOpenSession}
                title={
                  ws?.worktreeBranch
                    ? `${label} (${ws.worktreeBranch})`
                    : label
                }
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border border-border/80 bg-background/80 hover:bg-accent hover:text-accent-foreground text-foreground transition-colors cursor-pointer disabled:cursor-default disabled:opacity-70"
              >
                {ws?.worktreeBranch && (
                  <GitBranch className="h-2.5 w-2.5 text-muted-foreground shrink-0" />
                )}
                <span className="max-w-[180px] truncate">{label}</span>
                {onOpenSession && (
                  <ArrowUpRight className="h-2.5 w-2.5 text-muted-foreground shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
