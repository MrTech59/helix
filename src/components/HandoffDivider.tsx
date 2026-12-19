import { useState } from "react";
import {
  ArrowRight,
  ArrowRightLeft,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import type { ContextTransferMode, HandoffDividerPayload } from "../types";
import { formatCompactTokens } from "../utils/sessionStats";

interface HandoffDividerProps {
  item: HandoffDividerPayload;
}

const VALID_MODES = new Set<string>(["recent", "full", "compacted", "fresh"]);

export function parsePersistedHandoff(
  content: string,
): HandoffDividerPayload | null {
  try {
    const raw = JSON.parse(content);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const modeRaw = typeof raw.mode === "string" ? raw.mode.trim() : "";
    if (!VALID_MODES.has(modeRaw)) return null;

    const handoffId =
      typeof raw.handoffId === "string" && raw.handoffId.trim()
        ? raw.handoffId
        : "handoff";
    const fromAgentName =
      typeof raw.fromAgentName === "string" && raw.fromAgentName.trim()
        ? raw.fromAgentName.trim()
        : null;
    const toAgentName =
      typeof raw.toAgentName === "string" && raw.toAgentName.trim()
        ? raw.toAgentName.trim()
        : null;
    const fromModel =
      typeof raw.fromModel === "string" && raw.fromModel.trim()
        ? raw.fromModel.trim()
        : null;
    const toModel =
      typeof raw.toModel === "string" && raw.toModel.trim()
        ? raw.toModel.trim()
        : null;
    const messageCount =
      typeof raw.messageCount === "number" &&
      Number.isFinite(raw.messageCount) &&
      raw.messageCount >= 0
        ? Math.floor(raw.messageCount)
        : 0;
    const estimatedTokens =
      typeof raw.estimatedTokens === "number" &&
      Number.isFinite(raw.estimatedTokens) &&
      raw.estimatedTokens >= 0
        ? Math.floor(raw.estimatedTokens)
        : 0;
    const summary =
      typeof raw.summary === "string" && raw.summary.trim()
        ? raw.summary.trim()
        : null;

    return {
      handoffId,
      fromAgentName,
      toAgentName,
      fromModel,
      toModel,
      mode: modeRaw as ContextTransferMode,
      messageCount,
      estimatedTokens,
      summary,
    };
  } catch {
    return null;
  }
}

export function formatHandoffModeLabel(
  mode: ContextTransferMode,
  messageCount: number,
): string {
  switch (mode) {
    case "compacted":
      return "Compacted context";
    case "recent":
      return "Recent context";
    case "full":
      return messageCount > 0
        ? `Full context (${messageCount} ${messageCount === 1 ? "msg" : "msgs"})`
        : "Full context";
    case "fresh":
      return "Fresh start";
  }
}

export default function HandoffDivider({ item }: HandoffDividerProps) {
  const [expanded, setExpanded] = useState(false);

  const isModelSwitch =
    Boolean(item.toModel) &&
    (!item.fromAgentName ||
      !item.toAgentName ||
      item.fromAgentName === item.toAgentName);

  const targetLabel = isModelSwitch
    ? item.toModel
    : item.toAgentName || item.toModel || "new agent";

  const headline = `Switched to ${targetLabel}`;
  const modeLabel = formatHandoffModeLabel(item.mode, item.messageCount);
  const summaryText = item.summary?.trim() || null;

  const hasMetadata =
    Boolean(item.fromAgentName && item.toAgentName) ||
    Boolean(item.fromModel && item.toModel) ||
    item.messageCount > 0 ||
    item.estimatedTokens > 0;
  const isExpandable = Boolean(summaryText) || hasMetadata;

  const ariaLabel = `${headline} • ${modeLabel}`;

  return (
    <div role="separator" aria-label={ariaLabel} className="my-2 select-none">
      <div className="flex items-center gap-2.5">
        <div className="h-px flex-1 bg-border/60" />
        <div className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-2.5 py-0.5 text-[11px] text-muted-foreground">
          <ArrowRightLeft className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="font-medium text-foreground/90">{headline}</span>
          <span aria-hidden="true">•</span>
          <span>{modeLabel}</span>
          {isExpandable && (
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
              <span>{summaryText ? "Summary" : "Details"}</span>
            </button>
          )}
        </div>
        <div className="h-px flex-1 bg-border/60" />
      </div>

      {expanded && isExpandable && (
        <div className="mt-1.5 mx-auto max-w-2xl rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground space-y-1.5 select-text">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
            {(item.fromAgentName || item.toAgentName) && (
              <span className="inline-flex items-center gap-1 font-medium text-foreground/85">
                <span>{item.fromAgentName ?? "Previous agent"}</span>
                <ArrowRight className="h-2.5 w-2.5" aria-hidden="true" />
                <span>{item.toAgentName ?? "New agent"}</span>
              </span>
            )}
            {(item.fromModel || item.toModel) && (
              <span className="inline-flex items-center gap-1 font-mono text-[10px] opacity-85">
                <span>{item.fromModel ?? "default"}</span>
                <ArrowRight className="h-2.5 w-2.5" aria-hidden="true" />
                <span>{item.toModel ?? "default"}</span>
              </span>
            )}
            {(item.messageCount > 0 || item.estimatedTokens > 0) && (
              <span className="font-mono text-[10px] opacity-85">
                {item.messageCount}{" "}
                {item.messageCount === 1 ? "msg" : "msgs"}
                {item.estimatedTokens > 0
                  ? ` • ~${formatCompactTokens(item.estimatedTokens)} tok est.`
                  : ""}
              </span>
            )}
          </div>
          {summaryText && (
            <div className="whitespace-pre-wrap border-t border-border/50 pt-1.5">
              {summaryText}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
