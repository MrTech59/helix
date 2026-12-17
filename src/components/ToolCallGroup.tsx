import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  Globe,
  Pencil,
  Search,
  Terminal,
  Wrench,
} from "lucide-react";
import { cn } from "../lib/utils";
import type { ToolCallState } from "../types";
import { useStabilizedLiveActive } from "../utils/stabilizeLiveStatus";

export interface ToolCallGroupItem {
  key: string;
  toolCall: ToolCallState;
}

export interface ToolCallGroupProps {
  items: ToolCallGroupItem[];
  groupKey: string;
  isGroupExpanded: boolean;
  onToggleGroup: (groupKey: string) => void;
  expandedItems: Record<string, boolean>;
  onToggleItem: (itemKey: string) => void;
  workingDir?: string | null;
  isLive?: boolean;
}

function getToolStatusMeta(status: string) {
  const statusLower = status.toLowerCase();
  const isSuccess = statusLower === "completed";
  const isFailure =
    statusLower === "failed" ||
    statusLower === "error" ||
    statusLower === "cancelled";
  const isActive =
    statusLower === "pending" ||
    statusLower === "in_progress" ||
    statusLower === "running";
  const badgeClass = isSuccess
    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
    : isFailure
      ? "bg-destructive/15 text-destructive border-destructive/30"
      : isActive
        ? "bg-primary/15 text-primary border-primary/30 animate-pulse"
        : "bg-muted text-muted-foreground border-border";
  return { isSuccess, isFailure, isActive, badgeClass };
}

function normalizePathForPrefix(raw: string): string {
  return raw
    .replace(/^\/(?=[A-Za-z]:[/\\])/, "")
    .replace(/\\/g, "/")
    .replace(/\/+$/, "");
}

export function shortenToolTitle(
  title: string,
  workingDir?: string | null,
): string {
  let cleaned = title;
  // Strip ACP "File /C:/..." or "File /home/..." prefix
  const filePrefixMatch = cleaned.match(/^File\s+((?:\/?[A-Za-z]:[/\\]|\/).+)$/);
  if (filePrefixMatch) {
    cleaned = filePrefixMatch[1].replace(/^\/(?=[A-Za-z]:[/\\])/, "");
  }

  if (workingDir && workingDir.trim()) {
    const normWd = normalizePathForPrefix(workingDir.trim());
    if (normWd.length > 0) {
      const normCleaned = cleaned
        .replace(/^\/(?=[A-Za-z]:[/\\])/, "")
        .replace(/\\/g, "/");
      const isWinPath = /^[A-Za-z]:\//.test(normWd);
      const cmpCleaned = isWinPath ? normCleaned.toLowerCase() : normCleaned;
      const cmpPrefix = (isWinPath ? normWd.toLowerCase() : normWd) + "/";
      if (cmpCleaned.startsWith(cmpPrefix)) {
        return normCleaned.slice(normWd.length + 1);
      }
    }
  }

  return cleaned;
}

export function formatToolCallLabel(
  tc: ToolCallState,
  workingDir?: string | null,
): string {
  const shortTitle = shortenToolTitle(tc.title, workingDir);
  return tc.name && tc.name !== tc.title
    ? `${tc.name}: ${shortTitle}`
    : shortTitle;
}

function isTerminalToolCall(tc: ToolCallState): boolean {
  const kind = tc.kind?.toLowerCase();
  const name = tc.name?.toLowerCase();
  return (
    kind === "execute" ||
    name === "terminal" ||
    name === "run_command" ||
    name === "bash" ||
    name === "shell"
  );
}

function ToolKindIcon({ tc }: { tc: ToolCallState }) {
  const kind = tc.kind?.toLowerCase();
  const name = tc.name?.toLowerCase() ?? "";
  const iconClass = "h-3.5 w-3.5 text-muted-foreground shrink-0";

  if (isTerminalToolCall(tc)) {
    return <Terminal className={iconClass} />;
  }
  if (kind === "read" || name.includes("read") || name.includes("view")) {
    return <FileText className={iconClass} />;
  }
  if (
    kind === "edit" ||
    kind === "write" ||
    name.includes("edit") ||
    name.includes("write")
  ) {
    return <Pencil className={iconClass} />;
  }
  if (
    kind === "search" ||
    name.includes("search") ||
    name.includes("grep") ||
    name.includes("glob") ||
    name.includes("find")
  ) {
    return <Search className={iconClass} />;
  }
  if (
    kind === "fetch" ||
    name.includes("web") ||
    name.includes("browser") ||
    name.includes("fetch")
  ) {
    return <Globe className={iconClass} />;
  }
  return <Wrench className={iconClass} />;
}

interface ToolCallRowProps {
  tc: ToolCallState;
  itemKey: string;
  isExpanded: boolean;
  onToggle: (itemKey: string) => void;
  nested?: boolean;
  workingDir?: string | null;
}

function ToolCallRow({
  tc,
  itemKey,
  isExpanded,
  onToggle,
  nested = false,
  workingDir,
}: ToolCallRowProps) {
  const { isSuccess, badgeClass } = getToolStatusMeta(tc.status);
  const isTerminal = isTerminalToolCall(tc);
  const label = formatToolCallLabel(tc, workingDir);

  return (
    <div>
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => onToggle(itemKey)}
        className={cn(
          "w-full flex items-center justify-between gap-2 py-1.5 hover:bg-accent/50 transition-colors text-left",
          nested ? "pl-6 pr-3" : "px-3",
        )}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          {isExpanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          )}
          <ToolKindIcon tc={tc} />
          <span className="font-mono truncate">{label}</span>
          {tc.kind && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
              {tc.kind}
            </span>
          )}
        </span>
        {nested && isSuccess ? (
          <span
            title={tc.status}
            aria-label={tc.status}
            className="inline-flex items-center justify-center text-emerald-600 dark:text-emerald-400/80 shrink-0 pr-1"
          >
            <Check className="h-3.5 w-3.5" />
          </span>
        ) : (
          <span
            className={cn(
              "px-2 py-0.5 rounded border text-[11px] font-medium shrink-0",
              badgeClass,
            )}
          >
            {tc.status}
          </span>
        )}
      </button>
      {isExpanded && (
        <div
          className={cn(
            "py-2 border-t border-border/60 bg-muted/20 space-y-2",
            nested ? "pl-6 pr-3" : "px-3",
          )}
        >
          {tc.command && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {isTerminal ? "Command" : "Input / Command"}
                </span>
                <button
                  type="button"
                  aria-label="Copy command"
                  title="Copy command"
                  onClick={() => {
                    if (tc.command) {
                      void navigator.clipboard?.writeText(tc.command);
                    }
                  }}
                  className="inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground"
                >
                  <Copy className="h-3 w-3" />
                  Copy
                </button>
              </div>
              <pre className="p-2 rounded bg-background border border-border font-mono text-[11px] overflow-x-auto whitespace-pre-wrap break-all">
                {isTerminal && (
                  <span className="select-none text-muted-foreground">$ </span>
                )}
                <span>{tc.command}</span>
              </pre>
            </div>
          )}
          {tc.output && (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Output
              </div>
              <pre className="p-2 rounded bg-background border border-border font-mono text-[11px] max-h-72 overflow-auto whitespace-pre-wrap break-words">
                {tc.output}
              </pre>
            </div>
          )}
          {!tc.command && !tc.output && (
            <p className="text-[11px] text-muted-foreground">
              No additional details recorded.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function ToolCallGroup({
  items,
  groupKey,
  isGroupExpanded,
  onToggleGroup,
  expandedItems,
  onToggleItem,
  workingDir,
  isLive = false,
}: ToolCallGroupProps) {
  let activeCount = 0;
  let failedCount = 0;
  let completedCount = 0;
  let currentItem = items[items.length - 1];

  for (const item of items) {
    const meta = getToolStatusMeta(item.toolCall.status);
    if (meta.isActive) {
      activeCount += 1;
      currentItem = item;
    } else if (meta.isFailure) {
      failedCount += 1;
    } else if (meta.isSuccess) {
      completedCount += 1;
    }
  }

  const effectiveActive = useStabilizedLiveActive(
    items.length > 1 && activeCount > 0,
    isLive && items.length > 1,
  );

  if (items.length === 0) return null;

  if (items.length === 1) {
    const only = items[0];
    return (
      <div className="rounded-lg border border-border bg-card/60 text-xs overflow-hidden">
        <ToolCallRow
          tc={only.toolCall}
          itemKey={only.key}
          isExpanded={!!expandedItems[only.key]}
          onToggle={onToggleItem}
          workingDir={workingDir}
        />
      </div>
    );
  }

  const currentTc = currentItem.toolCall;

  let summaryStatusText: string;
  let summaryBadgeClass: string;
  if (effectiveActive) {
    summaryStatusText = activeCount > 1 ? `${activeCount} running` : "running";
    summaryBadgeClass =
      "bg-primary/15 text-primary border-primary/30 animate-pulse";
  } else if (failedCount > 0) {
    summaryStatusText =
      failedCount === items.length ? "failed" : `${failedCount} failed`;
    summaryBadgeClass =
      "bg-destructive/15 text-destructive border-destructive/30";
  } else if (completedCount === items.length) {
    summaryStatusText = "completed";
    summaryBadgeClass =
      "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30";
  } else {
    summaryStatusText = currentTc.status;
    summaryBadgeClass = getToolStatusMeta(currentTc.status).badgeClass;
  }

  return (
    <div className="rounded-lg border border-border bg-card/60 text-xs overflow-hidden">
      <button
        type="button"
        aria-expanded={isGroupExpanded}
        onClick={() => onToggleGroup(groupKey)}
        className="w-full flex items-center justify-between gap-2 px-3 py-1.5 hover:bg-accent/50 transition-colors text-left"
      >
        <span className="flex items-center gap-1.5 min-w-0">
          {isGroupExpanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          )}
          <Wrench className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          {effectiveActive ? (
            <>
              <span className="font-medium text-foreground truncate">
                Executing tools
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium shrink-0 tabular-nums">
                {items.length} tools
              </span>
            </>
          ) : (
            <span className="font-medium text-muted-foreground truncate">
              Used {items.length} tools
            </span>
          )}
        </span>
        <span
          className={cn(
            "px-2 py-0.5 rounded border text-[11px] font-medium shrink-0",
            summaryBadgeClass,
          )}
        >
          {summaryStatusText}
        </span>
      </button>
      {isGroupExpanded && (
        <div className="border-t border-border/60 divide-y divide-border/50 bg-background/30">
          {items.map((item) => (
            <ToolCallRow
              key={item.key}
              tc={item.toolCall}
              itemKey={item.key}
              isExpanded={!!expandedItems[item.key]}
              onToggle={onToggleItem}
              nested
              workingDir={workingDir}
            />
          ))}
        </div>
      )}
    </div>
  );
}
