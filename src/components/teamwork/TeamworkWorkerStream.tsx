import { useEffect, useRef, useState } from "react";
import {
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Database,
  ExternalLink,
  Eye,
  FileCode2,
  FileDiff,
  Loader2,
  RotateCcw,
  Terminal,
  Wrench,
  XCircle,
} from "lucide-react";
import type {
  FileChangeEntry,
  Message,
  PlanEntry,
  TeamworkTask,
  TeamworkTaskStats,
  ToolCallState,
} from "../../types";
import { listMessagesForSession } from "../../api";
import { cn } from "../../lib/utils";
import { formatElapsedDuration } from "../../lib/duration";
import {
  formatCompactTokens,
  formatStatDuration,
} from "../../utils/sessionStats";
import { formatRoleLabel } from "../../utils/roleLabels";
import MarkdownMessage from "../MarkdownMessage";
import PlanChecklistCard from "../PlanChecklistCard";
import { Button } from "../ui/button";
import { getRoleVisualMeta } from "./TeamworkSetupPanel";
import { isTaskRunning } from "./TeamworkTaskModal";
import {
  clearWorkerLiveStreaming,
  getWorkerLiveSnapshot,
  isFileToolCall,
  subscribeWorkerStreamStore,
} from "./workerStreamStore";

interface TeamworkWorkerStreamProps {
  task: TeamworkTask;
  taskStats?: TeamworkTaskStats | null;
  workspaceDir?: string | null;
  onRetryTask?: (taskId: string) => void;
  onOpenWorkerSession?: (sessionId: string) => void;
  onOpenWorkspaceFile?: (path: string) => void;
}

function parseToolMessage(content: string): ToolCallState | null {
  try {
    const parsed = JSON.parse(content);
    if (parsed && typeof parsed === "object" && "toolCallId" in parsed) {
      return parsed as ToolCallState;
    }
  } catch {
    // ignore non-JSON
  }
  return null;
}

function WorkerChangesCard({ entries }: { entries: FileChangeEntry[] }) {
  const [openPaths, setOpenPaths] = useState<Record<string, boolean>>({});
  const totalAdded = entries.reduce((acc, e) => acc + (e.added ?? 0), 0);
  const totalRemoved = entries.reduce((acc, e) => acc + (e.removed ?? 0), 0);

  return (
    <div className="rounded-lg border border-border/80 bg-card/60 text-[11px] overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-muted/30 border-b border-border/60">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <FileDiff className="h-3.5 w-3.5 text-primary" />
          <span>
            {entries.length} {entries.length === 1 ? "file" : "files"} changed
          </span>
        </span>
        <span className="flex items-center gap-1.5 font-mono text-[10px]">
          <span className="text-emerald-500">+{totalAdded}</span>
          <span className="text-rose-500">-{totalRemoved}</span>
        </span>
      </div>
      <div className="divide-y divide-border/50">
        {entries.map((entry) => {
          const isOpen = Boolean(openPaths[entry.path]);
          return (
            <div key={entry.path}>
              <button
                type="button"
                onClick={() =>
                  setOpenPaths((prev) => ({
                    ...prev,
                    [entry.path]: !prev[entry.path],
                  }))
                }
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-muted/30 transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/60"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  {isOpen ? (
                    <ChevronDown className="h-3 w-3 text-muted-foreground shrink-0" />
                  ) : (
                    <ChevronRight className="h-3 w-3 text-muted-foreground shrink-0" />
                  )}
                  <FileCode2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  <span className="font-mono text-foreground truncate">
                    {entry.path}
                  </span>
                  <span className="px-1.5 py-0 rounded bg-muted text-[9px] uppercase text-muted-foreground shrink-0">
                    {entry.status}
                  </span>
                </span>
                <span className="flex items-center gap-1.5 font-mono text-[10px] shrink-0">
                  <span className="text-emerald-500">+{entry.added}</span>
                  <span className="text-rose-500">-{entry.removed}</span>
                </span>
              </button>
              {isOpen && entry.diff && (
                <pre className="border-t border-border/50 bg-[hsl(var(--code-bg))] p-2 font-mono text-[10px] max-h-60 overflow-auto leading-relaxed">
                  {entry.diff.split("\n").map((line, i) => (
                    <div
                      key={i}
                      className={cn(
                        line.startsWith("+") && !line.startsWith("+++")
                          ? "text-emerald-400 bg-emerald-500/10"
                          : line.startsWith("-") && !line.startsWith("---")
                            ? "text-rose-400 bg-rose-500/10"
                            : line.startsWith("@@")
                              ? "text-sky-400"
                              : "text-foreground/80",
                      )}
                    >
                      {line}
                    </div>
                  ))}
                </pre>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function normalizeFilePathString(raw: string): string {
  let clean = raw.trim().replace(/^['"]|['"]$/g, "");
  if (/^\/[a-zA-Z]:[\\/]/.test(clean)) {
    clean = clean.slice(1);
  }
  return clean;
}

export function extractFileToolMeta(
  tc: ToolCallState,
  workspaceDir?: string | null,
): {
  fullPath: string;
  displayPath: string;
  opLabel: "Read" | "Write" | "Edit";
} | null {
  if (!isFileToolCall(tc.name, tc.title, tc.kind)) {
    return null;
  }

  let candidate = "";
  if (tc.title && tc.title.startsWith("File ")) {
    candidate = tc.title.slice("File ".length).trim();
  }
  if (!candidate && tc.command) {
    try {
      const parsed = JSON.parse(tc.command) as Record<string, unknown>;
      const p =
        parsed.Path ??
        parsed.path ??
        parsed.TargetFile ??
        parsed.target_file ??
        parsed.filePath;
      if (typeof p === "string") candidate = p;
    } catch {
      // ignore non-JSON command
    }
  }
  if (!candidate) return null;

  const fullPath = normalizeFilePathString(candidate);
  const fullPosix = fullPath.replace(/\\/g, "/");
  let displayPath = fullPosix;
  if (workspaceDir) {
    const rootPosix = normalizeFilePathString(workspaceDir)
      .replace(/\\/g, "/")
      .replace(/\/+$/, "");
    if (fullPosix.toLowerCase().startsWith(`${rootPosix.toLowerCase()}/`)) {
      displayPath = fullPosix.slice(rootPosix.length + 1);
    }
  }

  const nameLower = (tc.name || "").toLowerCase();
  const kindLower = (tc.kind || "").toLowerCase();
  const opLabel: "Read" | "Write" | "Edit" =
    nameLower.includes("write") ||
    nameLower.includes("create") ||
    kindLower === "write"
      ? "Write"
      : nameLower.includes("edit") ||
          nameLower.includes("replace") ||
          kindLower === "edit"
        ? "Edit"
        : "Read";

  return { fullPath, displayPath, opLabel };
}

function ToolCallItem({
  tc,
  taskStatus,
  workspaceDir,
  onOpenWorkspaceFile,
}: {
  tc: ToolCallState;
  taskStatus?: string;
  workspaceDir?: string | null;
  onOpenWorkspaceFile?: (path: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const status = (tc.status || "pending").toLowerCase();
  const isDone = status === "completed" || status === "done";
  const isFailed =
    status === "failed" || status === "error" || status === "cancelled";

  const fileMeta = extractFileToolMeta(tc, workspaceDir);
  if (fileMeta) {
    return (
      <div className="rounded-lg border border-border/80 bg-card/50 text-[11px] overflow-hidden">
        <button
          type="button"
          title={`Open in Files viewer — ${fileMeta.fullPath}`}
          onClick={() => onOpenWorkspaceFile?.(fileMeta.fullPath)}
          disabled={!onOpenWorkspaceFile}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-muted/40 transition-colors text-left disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/60"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {isDone ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            ) : isFailed ? (
              <XCircle className="h-3.5 w-3.5 text-destructive shrink-0" />
            ) : taskStatus === "in_progress" ? (
              <Loader2 className="h-3.5 w-3.5 text-primary animate-spin shrink-0" />
            ) : taskStatus === "completed" ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500/70 shrink-0" />
            ) : (
              <Clock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            )}
            <FileCode2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <span className="font-mono text-foreground truncate">
              {fileMeta.displayPath}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={cn(
                "px-1.5 py-0 rounded text-[9px] uppercase font-medium",
                fileMeta.opLabel === "Write"
                  ? "bg-emerald-500/15 text-emerald-400"
                  : fileMeta.opLabel === "Edit"
                    ? "bg-amber-500/15 text-amber-400"
                    : "bg-muted text-muted-foreground",
              )}
            >
              {fileMeta.opLabel}
            </span>
            {onOpenWorkspaceFile && (
              <Eye className="h-3.5 w-3.5 text-muted-foreground" />
            )}
          </div>
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border/80 bg-card/50 text-[11px] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-muted/40 transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/60"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {isDone ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
          ) : isFailed ? (
            <XCircle className="h-3.5 w-3.5 text-destructive shrink-0" />
          ) : taskStatus === "in_progress" ? (
            <Loader2 className="h-3.5 w-3.5 text-primary animate-spin shrink-0" />
          ) : taskStatus === "completed" ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500/70 shrink-0" />
          ) : (
            <Clock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          )}
          <Wrench className="h-3 w-3 text-muted-foreground shrink-0" />
          <span className="font-medium text-foreground truncate">
            {tc.title || tc.name || "Tool call"}
          </span>
        </div>
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-border/60 p-2 space-y-1.5 bg-background/60">
          {tc.command && (
            <pre className="p-1.5 rounded bg-muted/50 font-mono text-[10px] overflow-x-auto whitespace-pre-wrap break-all">
              {tc.command}
            </pre>
          )}
          {tc.output && (
            <pre className="p-1.5 rounded bg-muted/50 font-mono text-[10px] max-h-48 overflow-auto whitespace-pre-wrap break-words">
              {tc.output}
            </pre>
          )}
          {!tc.command && !tc.output && (
            <span className="text-muted-foreground text-[10px]">
              No command/output details recorded.
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export default function TeamworkWorkerStream({
  task,
  taskStats,
  workspaceDir,
  onRetryTask,
  onOpenWorkerSession,
  onOpenWorkspaceFile,
}: TeamworkWorkerStreamProps) {
  const workerSessionId = task.worker_session_id;
  const [messages, setMessages] = useState<Message[]>([]);
  const [liveSnap, setLiveSnap] = useState(() =>
    getWorkerLiveSnapshot(workerSessionId),
  );
  const { streamingText, streamingThought, liveToolCalls, consoleEntries } =
    liveSnap;
  const [showThought, setShowThought] = useState(false);
  const [showConsole, setShowConsole] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isTaskRunning(task.status)) {
      setElapsedMs(0);
      return;
    }
    const startMs = Date.parse(task.updated_at) || Date.now();
    const update = () => setElapsedMs(Math.max(0, Date.now() - startMs));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [task.status, task.updated_at]);

  useEffect(() => {
    setLiveSnap(getWorkerLiveSnapshot(workerSessionId));
    if (!workerSessionId) return;
    return subscribeWorkerStreamStore(() => {
      setLiveSnap(getWorkerLiveSnapshot(workerSessionId));
    });
  }, [workerSessionId]);

  useEffect(() => {
    setMessages([]);
    if (!workerSessionId) return;
    let active = true;
    listMessagesForSession(workerSessionId)
      .then((msgs) => {
        if (active && Array.isArray(msgs)) setMessages(msgs);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [workerSessionId, liveSnap.doneVersion]);

  useEffect(() => {
    if (!workerSessionId) return;
    if (
      task.status === "completed" ||
      task.status === "failed" ||
      task.status === "blocked" ||
      task.status === "needs_rework" ||
      task.status === "skipped"
    ) {
      let active = true;
      clearWorkerLiveStreaming(workerSessionId);
      listMessagesForSession(workerSessionId)
        .then((msgs) => {
          if (active && Array.isArray(msgs)) setMessages(msgs);
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }
  }, [workerSessionId, task.status]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: "smooth" });
  }, [messages.length, streamingText, liveToolCalls.length]);

  const roleMeta = getRoleVisualMeta(task.assigned_role);
  const isRunning = isTaskRunning(task.status);

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden">
      {/* Header (2-row layout so badges never clip in narrow drawers) */}
      <div className="shrink-0 px-3 py-2 border-b border-border bg-card/60 space-y-1.5">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span
              aria-hidden="true"
              className={cn(
                "h-2 w-2 rounded-full shrink-0",
                roleMeta.dotColorClass,
              )}
            />
            <span className="font-mono text-[11px] font-semibold text-primary shrink-0">
              {task.task_key}
            </span>
            <span
              title={task.title}
              className="text-xs font-semibold text-foreground truncate"
            >
              {task.title}
            </span>
          </div>
          {isRunning && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-300 text-[10px] font-medium shrink-0 tabular-nums">
              <Loader2 className="h-2.5 w-2.5 animate-spin" />
              Live {elapsedMs > 0 ? `· ${formatElapsedDuration(elapsedMs)}` : ""}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "px-2 py-0.5 rounded-full border text-[10px] font-medium shrink-0",
                roleMeta.activePillClass,
              )}
            >
              {formatRoleLabel(task.assigned_role)}
            </span>
            {taskStats &&
              (taskStats.totalTokens > 0 ||
                taskStats.llmMs + taskStats.toolMs > 0) && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-muted/60 text-[10px] font-mono text-muted-foreground tabular-nums">
                  {taskStats.totalTokens > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <Database className="h-2.5 w-2.5 opacity-70" />
                      {formatCompactTokens(taskStats.totalTokens)} tok
                    </span>
                  )}
                  {taskStats.llmMs + taskStats.toolMs > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-2.5 w-2.5 opacity-70" />
                      {formatStatDuration(taskStats.llmMs + taskStats.toolMs)}
                    </span>
                  )}
                </span>
              )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(task.status === "failed" || task.status === "blocked") &&
              onRetryTask && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-6 px-2 text-[10px]"
                  onClick={() => onRetryTask(task.id)}
                >
                  <RotateCcw className="h-3 w-3 mr-1" />
                  Retry
                </Button>
              )}
            <Button
              type="button"
              size="sm"
              variant={showConsole ? "secondary" : "outline"}
              className="h-6 px-2 text-[10px]"
              onClick={() => setShowConsole((v) => !v)}
            >
              <Terminal className="h-3 w-3 mr-1" />
              Console ({consoleEntries.length})
            </Button>
            {workerSessionId && onOpenWorkerSession && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-6 px-2 text-[10px]"
                onClick={() => onOpenWorkerSession(workerSessionId)}
              >
                <ExternalLink className="h-3 w-3 mr-1" />
                Open in Chat
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Transcript + Live Stream */}
      <div className="flex-1 overflow-y-auto pt-3.5 px-3 pb-3 space-y-2.5 text-xs">
        {!workerSessionId ? (
          <div className="text-center text-muted-foreground py-8">
            Worker session has not started yet.
          </div>
        ) : (
          <>
            {messages.map((m) => {
              if (m.role === "user") {
                return (
                  <details
                    key={m.id}
                    className="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-1.5 text-[11px]"
                  >
                    <summary className="cursor-pointer font-medium text-muted-foreground select-none">
                      Task assignment prompt
                    </summary>
                    <pre className="mt-1.5 whitespace-pre-wrap break-words text-[11px] text-muted-foreground font-sans">
                      {m.content}
                    </pre>
                  </details>
                );
              }
              if (m.role === "tool") {
                const tc = parseToolMessage(m.content);
                if (!tc) return null;
                return (
                  <ToolCallItem
                    key={m.id}
                    tc={tc}
                    taskStatus={task.status}
                    workspaceDir={workspaceDir}
                    onOpenWorkspaceFile={onOpenWorkspaceFile}
                  />
                );
              }
              if (m.role === "changes") {
                try {
                  const parsed = JSON.parse(m.content);
                  if (Array.isArray(parsed) && parsed.length > 0) {
                    return (
                      <WorkerChangesCard
                        key={m.id}
                        entries={parsed as FileChangeEntry[]}
                      />
                    );
                  }
                } catch {
                  // fall through
                }
                return null;
              }
              if (m.role === "plan") {
                try {
                  const parsed = JSON.parse(m.content);
                  if (Array.isArray(parsed) && parsed.length > 0) {
                    return (
                      <PlanChecklistCard
                        key={m.id}
                        entries={parsed as PlanEntry[]}
                      />
                    );
                  }
                } catch {
                  // fall through
                }
                return null;
              }
              if (m.role === "error") {
                return (
                  <div
                    key={m.id}
                    className="rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-destructive text-[11px]"
                  >
                    {m.content}
                  </div>
                );
              }
              return (
                <div
                  key={m.id}
                  className="rounded-lg border border-border/70 bg-background/70 p-2.5"
                >
                  <MarkdownMessage content={m.content} />
                </div>
              );
            })}

            {streamingThought && (
              <div className="rounded-lg border border-border/70 bg-muted/30 p-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setShowThought((v) => !v)}
                  className="flex items-center gap-1.5 w-full text-left font-medium text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/60"
                >
                  <Brain className="h-3.5 w-3.5 text-primary" />
                  <span>{isRunning ? "Thinking…" : "Thought"}</span>
                  {showThought ? (
                    <ChevronDown className="h-3.5 w-3.5 ml-auto" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 ml-auto" />
                  )}
                </button>
                {showThought && (
                  <pre className="mt-1.5 whitespace-pre-wrap font-mono text-[10px] text-muted-foreground border-t border-border/60 pt-1.5 max-h-48 overflow-auto">
                    {streamingThought}
                  </pre>
                )}
              </div>
            )}

            {liveToolCalls.length > 0 && (
              <div className="space-y-1.5">
                {liveToolCalls.map((tc) => (
                  <ToolCallItem
                    key={tc.toolCallId}
                    tc={tc}
                    taskStatus={task.status}
                    workspaceDir={workspaceDir}
                    onOpenWorkspaceFile={onOpenWorkspaceFile}
                  />
                ))}
              </div>
            )}

            {streamingText && (
              <div className="rounded-lg border border-primary/30 bg-background/80 p-2.5">
                <MarkdownMessage content={streamingText} />
                {isRunning && (
                  <span className="inline-block w-1.5 h-3.5 bg-primary animate-pulse ml-0.5 align-middle" />
                )}
              </div>
            )}

            {messages.length === 0 &&
              !streamingText &&
              !streamingThought &&
              liveToolCalls.length === 0 && (
                <div className="flex items-center justify-center gap-2 text-muted-foreground py-8">
                  {isRunning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-primary" />
                      <span>Waiting for worker output…</span>
                    </>
                  ) : (
                    <span>No transcript recorded for this worker.</span>
                  )}
                </div>
              )}
          </>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Collapsible Console Log */}
      {showConsole && (
        <div className="shrink-0 h-40 border-t border-border bg-[hsl(var(--code-bg))] text-foreground/90 overflow-auto p-2.5 font-mono text-[11px] space-y-1">
          {consoleEntries.length === 0 ? (
            <div className="text-muted-foreground">No console output yet.</div>
          ) : (
            consoleEntries.map((entry, idx) => (
              <div
                key={`${entry.timestamp}-${idx}`}
                className="border-b border-border/60 pb-1 last:border-b-0"
              >
                <span className="text-muted-foreground mr-2">
                  {entry.timestamp.slice(11, 19)}
                </span>
                <span
                  className={cn(
                    "mr-2",
                    entry.source === "stderr"
                      ? "text-amber-400"
                      : entry.source === "command"
                        ? "text-cyan-400"
                        : entry.source === "thought"
                          ? "text-purple-400"
                          : entry.source === "info"
                            ? "text-sky-400"
                            : "text-emerald-400",
                  )}
                >
                  [{entry.source}]
                </span>
                {entry.title && (
                  <span className="text-sky-400 mr-2">[{entry.title}]</span>
                )}
                <span className="whitespace-pre-wrap break-words">
                  {entry.text}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
