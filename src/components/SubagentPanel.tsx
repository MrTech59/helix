import { useEffect, useState } from "react";
import {
  Bot,
  Brain,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Terminal,
  Wrench,
} from "lucide-react";
import type {
  Message,
  SubagentActivitySnapshot,
  ToolCallState,
} from "../types";
import { readSubagentActivity } from "../api";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

export interface SubagentRun {
  toolCallId: string;
  role: string;
  typeName: string;
  prompt: string;
  conversationId: string | null;
  status: string;
  output?: string;
}

function extractConversationId(output?: string): string | null {
  if (!output) return null;
  try {
    const parsed = JSON.parse(output);
    if (typeof parsed?.conversationId === "string" && parsed.conversationId) {
      return parsed.conversationId;
    }
  } catch {
    // fallback to UUID regex below
  }
  const uuidMatch = output.match(
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
  );
  return uuidMatch ? uuidMatch[0] : null;
}

function parseSubagentRunsFromToolCall(tc: ToolCallState): SubagentRun[] {
  const nameLower = (tc.name ?? "").toLowerCase();
  const titleLower = (tc.title ?? "").toLowerCase();
  const label = `${nameLower} ${titleLower}`;

  // 1. Oh My Pi (OMP) `wait` tool with `details.jobs`
  if (nameLower === "wait" || titleLower === "wait") {
    if (tc.output) {
      try {
        const parsed = JSON.parse(tc.output) as {
          details?: { jobs?: Array<Record<string, unknown>> };
        };
        const jobs = parsed?.details?.jobs;
        if (Array.isArray(jobs) && jobs.length > 0) {
          return jobs.map((job, idx) => {
            const agentUrlId =
              typeof job.agentUrlId === "string"
                ? job.agentUrlId
                : typeof job.id === "string"
                  ? job.id
                  : undefined;
            const role =
              agentUrlId ||
              (typeof job.name === "string" && job.name) ||
              `OMP Worker ${idx + 1}`;
            const prompt =
              typeof job.prompt === "string"
                ? job.prompt
                : typeof job.task === "string"
                  ? job.task
                  : "";
            const status =
              typeof job.status === "string"
                ? job.status
                : tc.status || "running";
            const output =
              typeof job.output === "string"
                ? job.output
                : typeof job.result === "string"
                  ? job.result
                  : JSON.stringify(job, null, 2);
            return {
              toolCallId: `omp-job-${agentUrlId || `${tc.toolCallId}-${idx}`}`,
              role,
              typeName: "omp",
              prompt,
              conversationId: extractConversationId(output),
              status,
              output,
            };
          });
        }
      } catch {
        // ignore invalid wait JSON
      }
    }
    return [];
  }

  // 2. Antigravity `invoke_subagent`, OMP `task`, Claude/Codex `Task`/`Agent`/`spawn_agent`
  const isSubagentTool =
    /invoke_subagent/i.test(label) ||
    nameLower === "task" ||
    titleLower === "task" ||
    nameLower === "agent" ||
    nameLower === "spawn_agent";
  if (!isSubagentTool) return [];

  let role = tc.title || "Subagent";
  let typeName = nameLower === "task" ? "omp" : "subagent";
  let prompt = "";
  if (tc.command) {
    try {
      const parsed = JSON.parse(tc.command) as Record<string, unknown>;
      const r =
        parsed.Role ?? parsed.role ?? parsed.description ?? parsed.name;
      if (typeof r === "string" && r.trim()) role = r.trim();
      const t =
        parsed.TypeName ?? parsed.typeName ?? parsed.subagent_type ?? parsed.agent;
      if (typeof t === "string" && t.trim()) typeName = t.trim();
      const p = parsed.Prompt ?? parsed.prompt ?? parsed.task;
      if (typeof p === "string") prompt = p;
    } catch {
      prompt = tc.command;
    }
  }

  return [
    {
      toolCallId: tc.toolCallId,
      role,
      typeName,
      prompt,
      conversationId: extractConversationId(tc.output),
      status: tc.status || "pending",
      output: tc.output,
    },
  ];
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function extractSubagentRuns(
  messages: Message[],
  liveToolCalls: ToolCallState[],
): SubagentRun[] {
  const byId = new Map<string, SubagentRun>();
  const assistantTexts: string[] = [];

  for (const msg of messages) {
    if (msg.role === "assistant" && msg.content) {
      assistantTexts.push(msg.content);
      continue;
    }
    if (msg.role !== "tool") continue;
    try {
      const tc = JSON.parse(msg.content) as ToolCallState;
      for (const run of parseSubagentRunsFromToolCall(tc)) {
        byId.set(run.toolCallId, run);
      }
    } catch {
      // ignore invalid tool JSON
    }
  }

  for (const tc of liveToolCalls) {
    for (const run of parseSubagentRunsFromToolCall(tc)) {
      byId.set(run.toolCallId, run);
    }
  }

  const runs = Array.from(byId.values());
  if (runs.some((r) => !r.conversationId) && assistantTexts.length > 0) {
    const combined = assistantTexts.join("\n");
    const uuidPattern =
      "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";
    const usedIds = new Set(
      runs.map((r) => r.conversationId).filter((v): v is string => Boolean(v)),
    );

    for (const run of runs) {
      if (run.conversationId) continue;
      const roleRegex = new RegExp(
        `${escapeRegExp(run.role)}[^\\n]{0,40}?${uuidPattern}`,
        "i",
      );
      const match = combined.match(roleRegex);
      if (match?.[1] && !usedIds.has(match[1])) {
        run.conversationId = match[1];
        usedIds.add(match[1]);
      }
    }

    const allUuids = Array.from(
      combined.matchAll(new RegExp(uuidPattern, "gi")),
      (m) => m[1],
    ).filter((id) => !usedIds.has(id));
    let fallbackIdx = 0;
    for (const run of runs) {
      if (!run.conversationId && fallbackIdx < allUuids.length) {
        run.conversationId = allUuids[fallbackIdx++];
      }
    }
  }

  return runs;
}

interface SubagentPanelProps {
  runs: SubagentRun[];
  selectedId: string | null;
  onSelect: (toolCallId: string) => void;
}

export function SubagentPanel({
  runs,
  selectedId,
  onSelect,
}: SubagentPanelProps) {
  const activeRun =
    runs.find((r) => r.toolCallId === selectedId) ?? runs[runs.length - 1] ?? null;

  const [snapshot, setSnapshot] = useState<SubagentActivitySnapshot | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const convId = activeRun?.conversationId;
    if (!convId) {
      setSnapshot(null);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      try {
        const next = await readSubagentActivity(convId);
        if (cancelled) return;
        setSnapshot(next);
        if (next.status === "running") {
          timer = setTimeout(poll, 2000);
        }
      } catch {
        if (!cancelled) {
          setSnapshot(null);
        }
      }
    };

    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [activeRun?.conversationId, refreshTick]);

  if (runs.length === 0 || !activeRun) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
        <Bot className="h-6 w-6 opacity-50" />
        <p>No subagents invoked in this session yet.</p>
      </div>
    );
  }

  const effectiveStatus = snapshot?.status ?? activeRun.status;
  const isRunning = ["running", "pending", "in_progress"].includes(
    effectiveStatus.toLowerCase(),
  );

  return (
    <div className="flex flex-col h-full min-h-0 text-xs">
      <div className="flex flex-wrap items-center gap-1 p-2 border-b border-neutral-800 bg-neutral-900/60">
        {runs.map((run) => {
          const isSelected = run.toolCallId === activeRun.toolCallId;
          return (
            <button
              key={run.toolCallId}
              type="button"
              onClick={() => onSelect(run.toolCallId)}
              className={cn(
                "px-2 py-1 rounded text-[11px] font-medium transition-colors truncate max-w-[160px] cursor-pointer",
                isSelected
                  ? "bg-primary/20 text-primary border border-primary/40"
                  : "bg-neutral-800/70 text-neutral-300 hover:bg-neutral-800",
              )}
            >
              {run.role}
            </button>
          );
        })}
      </div>

      <div className="p-3 border-b border-neutral-800 space-y-1.5 bg-neutral-950">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {isRunning ? (
              <Loader2 className="h-3.5 w-3.5 text-blue-400 animate-spin shrink-0" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            )}
            <span className="font-semibold text-neutral-100 truncate">
              {activeRun.role}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-neutral-800 text-neutral-300 font-mono text-[10px]">
              {activeRun.typeName}
            </span>
          </div>
          {activeRun.conversationId && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label="Refresh subagent output"
              onClick={() => setRefreshTick((t) => t + 1)}
              className="h-6 px-2 text-neutral-400 hover:text-white"
            >
              <RefreshCw className="h-3 w-3" />
            </Button>
          )}
        </div>
        {activeRun.prompt && (
          <p className="text-[11px] text-neutral-400 line-clamp-3">
            {activeRun.prompt}
          </p>
        )}
      </div>

      <div className="flex-1 overflow-auto p-3 space-y-2.5 font-mono text-[11px]">
        {snapshot && snapshot.entries.length > 0 ? (
          snapshot.entries.map((entry, idx) => (
            <div
              key={`${entry.stepIndex}-${entry.kind}-${idx}`}
              className="rounded-md border border-neutral-800 bg-neutral-900/70 p-2 space-y-1"
            >
              <div className="flex items-center justify-between gap-2 text-[10px] text-neutral-400">
                <span className="flex items-center gap-1 font-semibold uppercase tracking-wider">
                  {entry.kind === "thought" ? (
                    <Brain className="h-3 w-3 text-purple-400" />
                  ) : entry.kind === "tool" ? (
                    <Wrench className="h-3 w-3 text-sky-400" />
                  ) : (
                    <Terminal className="h-3 w-3 text-emerald-400" />
                  )}
                  {entry.title}
                </span>
                <span>{entry.status}</span>
              </div>
              <pre className="whitespace-pre-wrap break-words text-neutral-200 max-h-48 overflow-auto">
                {entry.text}
              </pre>
            </div>
          ))
        ) : activeRun.output ? (
          <pre className="whitespace-pre-wrap break-words text-neutral-300">
            {activeRun.output}
          </pre>
        ) : (
          <p className="text-neutral-500">
            Waiting for subagent transcript output…
          </p>
        )}
      </div>
    </div>
  );
}
