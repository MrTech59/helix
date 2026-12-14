import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  CheckCircle2,
  Clock,
  Database,
  Eye,
  GitBranch,
  GitMerge,
  Loader2,
  Play,
  RotateCcw,
  SkipForward,
} from "lucide-react";
import type {
  AgentConnection,
  TeamworkNote,
  TeamworkRun,
  TeamworkRunStats,
  TeamworkTask,
} from "../../types";
import { cn } from "../../lib/utils";
import { resolveRoleLabel } from "../../utils/roleLabels";
import {
  formatCompactTokens,
  formatStatDuration,
} from "../../utils/sessionStats";
import SearchableConfigSelect from "../SearchableConfigSelect";
import { Button } from "../ui/button";
import { getRoleVisualMeta } from "./TeamworkSetupPanel";
import TeamworkTaskModal, { taskStatusPillClass } from "./TeamworkTaskModal";

interface TeamworkDagGraphProps {
  run: TeamworkRun;
  tasks: TeamworkTask[];
  notes?: TeamworkNote[];
  stats?: TeamworkRunStats | null;
  agents: AgentConnection[];
  onApprove: (runId: string) => void;
  onInspectWorker: (taskId: string) => void;
  onOpenWorkerSession?: (sessionId: string) => void;
  onOpenWorkspaceFile?: (path: string) => void;
  onRetryTask: (
    taskId: string,
    role?: string | null,
    agentId?: string | null,
  ) => void;
  onSkipTask: (taskId: string) => void;
  onMergeWorktree: (taskId: string) => void;
}

export function computeDagStages(tasks: TeamworkTask[]): TeamworkTask[][] {
  if (tasks.length === 0) return [];
  const byKey = new Map<string, TeamworkTask>();
  for (const t of tasks) byKey.set(t.task_key, t);

  const stageByKey = new Map<string, number>();
  const visiting = new Set<string>();

  const getStage = (key: string): number => {
    if (stageByKey.has(key)) return stageByKey.get(key)!;
    if (visiting.has(key)) return 0;
    visiting.add(key);
    const task = byKey.get(key);
    let stage = 0;
    if (task) {
      const deps: string[] = (() => {
        try {
          return JSON.parse(task.depends_on_json);
        } catch {
          return [];
        }
      })();
      for (const d of deps) {
        if (byKey.has(d)) {
          stage = Math.max(stage, getStage(d) + 1);
        }
      }
    }
    visiting.delete(key);
    stageByKey.set(key, stage);
    return stage;
  };

  for (const t of tasks) getStage(t.task_key);

  const maxStage = Math.max(0, ...Array.from(stageByKey.values()));
  const stages: TeamworkTask[][] = Array.from(
    { length: maxStage + 1 },
    () => [],
  );
  for (const t of tasks) {
    const s = stageByKey.get(t.task_key) ?? 0;
    stages[s].push(t);
  }
  return stages.filter((s) => s.length > 0);
}

export default function TeamworkDagGraph({
  run,
  tasks,
  notes = [],
  stats,
  agents,
  onApprove,
  onInspectWorker,
  onOpenWorkerSession,
  onOpenWorkspaceFile,
  onRetryTask,
  onSkipTask,
  onMergeWorktree,
}: TeamworkDagGraphProps) {
  const [inspectedTaskId, setInspectedTaskId] = useState<string | null>(null);
  const stages = useMemo(() => computeDagStages(tasks), [tasks]);
  const inspectedTask = tasks.find((t) => t.id === inspectedTaskId) ?? null;

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 bg-background">
      {/* Run summary bar */}
      <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/50 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-semibold text-foreground">
            Execution Graph (DAG)
          </span>
          <span className="text-muted-foreground">
            {stages.length} {stages.length === 1 ? "stage" : "stages"} ·{" "}
            {tasks.length} {tasks.length === 1 ? "task" : "tasks"}
          </span>
        </div>

        <div className="flex items-center gap-3">
          {stats &&
            (stats.totalTokens > 0 ||
              stats.totalLlmMs + stats.totalToolMs > 0) && (
              <div className="flex items-center gap-2.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                <span className="inline-flex items-center gap-1 text-foreground font-medium">
                  <Database className="h-3 w-3 text-primary" />
                  {formatCompactTokens(stats.totalTokens)} tok
                </span>
                {stats.plannerTokens > 0 && (
                  <span className="hidden md:inline">
                    (Planner {formatCompactTokens(stats.plannerTokens)} · Workers{" "}
                    {formatCompactTokens(
                      Math.max(0, stats.totalTokens - stats.plannerTokens),
                    )}
                    )
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3 opacity-70" />
                  {formatStatDuration(stats.totalLlmMs + stats.totalToolMs)}
                </span>
              </div>
            )}
          {run.status === "awaiting_approval" && (
            <Button
              type="button"
              size="sm"
              className="h-7 px-3 text-xs"
              onClick={() => onApprove(run.id)}
            >
              <Play className="h-3 w-3 mr-1" />
              Approve &amp; Run
            </Button>
          )}
        </div>
      </div>

      {run.status === "synthesizing" && (
        <div
          role="status"
          className="max-w-5xl mx-auto flex items-center gap-2 rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-2.5 text-xs text-violet-300"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-300 shrink-0" />
          <span className="font-medium">
            All stages complete — Planner is synthesizing the final report in
            the Chat tab…
          </span>
        </div>
      )}

      {/* Stages */}
      <div className="max-w-5xl mx-auto space-y-3">
        {stages.map((stageTasks, stageIdx) => (
          <div key={stageIdx} className="space-y-3">
            <div className="flex items-center gap-2 text-[11px] font-medium text-muted-foreground">
              <span className="px-2 py-0.5 rounded-full border border-border bg-card/70 text-foreground">
                Stage {stageIdx + 1}
              </span>
              {stageTasks.length > 1 && (
                <span className="text-sky-400">
                  {stageTasks.length} parallel tasks
                </span>
              )}
              <div className="flex-1 h-px bg-border/60" />
            </div>

            <div
              className={cn(
                "grid gap-3",
                stageTasks.length === 1
                  ? "grid-cols-1 max-w-2xl"
                  : stageTasks.length === 2
                    ? "grid-cols-1 md:grid-cols-2"
                    : "grid-cols-1 md:grid-cols-2 lg:grid-cols-3",
              )}
            >
              {stageTasks.map((task) => {
                const roleMeta = getRoleVisualMeta(task.assigned_role);
                const RoleIcon = roleMeta.Icon;
                const isBlockedOrFailed =
                  task.status === "blocked" || task.status === "failed";
                const deps: string[] = (() => {
                  try {
                    return JSON.parse(task.depends_on_json);
                  } catch {
                    return [];
                  }
                })();
                const tStats = stats?.byTask?.[task.id];
                const tMs = (tStats?.llmMs ?? 0) + (tStats?.toolMs ?? 0);

                return (
                  <div
                    key={task.id}
                    data-stage={stageIdx + 1}
                    role="button"
                    tabIndex={0}
                    onClick={() => setInspectedTaskId(task.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setInspectedTaskId(task.id);
                      }
                    }}
                    className={cn(
                      "rounded-xl border bg-card/60 p-3 text-xs space-y-2 cursor-pointer hover:border-border/90 dark:hover:border-white/15 hover:bg-card/80 dark:hover:bg-zinc-900/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/60",
                      task.status === "in_progress"
                        ? roleMeta.activeCardClass
                        : "border-border/80",
                    )}
                  >
                    {/* Top row */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={cn(
                            "h-6 w-6 rounded-md border flex items-center justify-center shrink-0",
                            roleMeta.iconBgClass,
                          )}
                        >
                          <RoleIcon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold text-primary">
                              {task.task_key}
                            </span>
                            <span className="font-semibold text-foreground truncate">
                              {task.title}
                            </span>
                          </div>
                        </div>
                      </div>

                      <span
                        className={cn(
                          "shrink-0 inline-flex items-center gap-1 text-[10px] uppercase font-medium px-1.5 py-0.5 rounded border",
                          taskStatusPillClass(task.status),
                        )}
                      >
                        {task.status === "in_progress" && (
                          <Loader2 className="h-2.5 w-2.5 animate-spin text-violet-400" />
                        )}
                        {task.status === "completed" && (
                          <CheckCircle2 className="h-2.5 w-2.5 text-emerald-500" />
                        )}
                        {isBlockedOrFailed && (
                          <AlertTriangle className="h-2.5 w-2.5 text-destructive" />
                        )}
                        {task.status.replace("_", " ")}
                      </span>
                    </div>

                    {/* Description (2-line clamp; click card to open Task Inspector Modal) */}
                    {task.description && (
                      <p className="text-[11px] text-muted-foreground dark:text-zinc-400 line-clamp-2 leading-relaxed">
                        {task.description}
                      </p>
                    )}

                    {/* Badges row */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-full border font-medium",
                          roleMeta.activePillClass,
                        )}
                      >
                        {resolveRoleLabel(task.assigned_role, run.config_json)}
                      </span>
                      {task.retry_count > 0 && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30 font-medium">
                          <RotateCcw className="h-2.5 w-2.5" />
                          {task.status === "completed" ||
                          task.status === "skipped"
                            ? `Reworked ×${task.retry_count}`
                            : `Retry ${task.retry_count}/${task.max_retries}`}
                        </span>
                      )}
                      {deps.map((d) => (
                        <span
                          key={d}
                          className="px-1.5 py-0.5 rounded border border-border text-muted-foreground"
                        >
                          after {d}
                        </span>
                      ))}
                    </div>

                    {/* Telemetry footer row (Watch/View action aligned opposite telemetry) */}
                    {((tStats && (tStats.totalTokens > 0 || tMs > 0)) ||
                      task.worker_session_id) && (
                      <div className="flex items-center justify-between gap-1.5 text-[10px]">
                        {tStats && (tStats.totalTokens > 0 || tMs > 0) ? (
                          <span className="px-1.5 py-0.5 rounded bg-muted/60 text-muted-foreground font-mono tabular-nums">
                            {tStats.totalTokens > 0
                              ? `${formatCompactTokens(tStats.totalTokens)} tok`
                              : ""}
                            {tStats.totalTokens > 0 && tMs > 0 ? " · " : ""}
                            {tMs > 0 ? formatStatDuration(tMs) : ""}
                          </span>
                        ) : (
                          <span aria-hidden="true" />
                        )}
                        {task.worker_session_id && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onInspectWorker(task.id);
                            }}
                            className={cn(
                              "inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-medium transition-colors",
                              task.status === "in_progress"
                                ? "border-violet-500/35 bg-violet-500/10 text-violet-300 hover:bg-violet-500/20"
                                : "border-border/70 text-muted-foreground hover:text-foreground hover:bg-accent",
                            )}
                          >
                            <Eye className="h-2.5 w-2.5" />
                            <span>
                              {task.status === "in_progress"
                                ? "Watch Live"
                                : "View Output"}
                            </span>
                          </button>
                        )}
                      </div>
                    )}

                    {task.worktree_branch && (
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/50 text-[10px]">
                        <span className="inline-flex items-center gap-1 font-mono text-muted-foreground truncate">
                          <GitBranch className="h-3 w-3 shrink-0" />
                          {task.worktree_branch}
                        </span>
                        {task.worktree_merged ? (
                          <span className="text-emerald-500 font-medium">
                            Merged
                          </span>
                        ) : task.status === "completed" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="h-5 px-1.5 text-[10px]"
                            onClick={(e) => {
                              e.stopPropagation();
                              onMergeWorktree(task.id);
                            }}
                          >
                            <GitMerge className="h-2.5 w-2.5 mr-1" />
                            Merge
                          </Button>
                        ) : task.status === "in_progress" ? (
                          <span className="text-muted-foreground/80">
                            active branch
                          </span>
                        ) : null}
                      </div>
                    )}

                    {task.rework_feedback &&
                      task.status !== "completed" &&
                      task.status !== "skipped" && (
                        <div className="rounded bg-amber-500/10 border border-amber-500/20 px-2 py-1 text-[11px] text-amber-200 line-clamp-2">
                          {task.rework_feedback}
                        </div>
                      )}

                    {isBlockedOrFailed && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-1.5 pt-1"
                      >
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="h-6 px-2 text-[11px]"
                          onClick={() => onRetryTask(task.id)}
                        >
                          <RotateCcw className="h-3 w-3 mr-1" />
                          Retry
                        </Button>
                        {agents.length > 0 && (
                          <SearchableConfigSelect
                            ariaLabel={`Reassign ${task.task_key}`}
                            optionName="Reassign agent"
                            choices={agents.map((a) => ({
                              value: a.id,
                              name: a.name,
                            }))}
                            value=""
                            placeholder="Reassign…"
                            variant="compact"
                            triggerClassName="w-auto h-6 px-1.5 text-[11px]"
                            stopPropagation
                            onChange={(val) => {
                              if (val) {
                                onRetryTask(task.id, null, val);
                              }
                            }}
                          />
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-6 px-2 text-[11px]"
                          onClick={() => onSkipTask(task.id)}
                        >
                          <SkipForward className="h-3 w-3 mr-1" />
                          Skip
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {stageIdx < stages.length - 1 && (
              <div className="flex justify-center py-0.5">
                <ArrowDown className="h-4 w-4 text-muted-foreground/50" />
              </div>
            )}
          </div>
        ))}
      </div>
      {inspectedTask && (
        <TeamworkTaskModal
          task={inspectedTask}
          allTasks={tasks}
          notes={notes}
          taskStats={stats?.byTask?.[inspectedTask.id] ?? null}
          onClose={() => setInspectedTaskId(null)}
          onOpenWorkerSession={onOpenWorkerSession}
          onOpenWorkspaceFile={onOpenWorkspaceFile}
          onViewOutput={(taskId) => {
            onInspectWorker(taskId);
            setInspectedTaskId(null);
          }}
        />
      )}
    </div>
  );
}
