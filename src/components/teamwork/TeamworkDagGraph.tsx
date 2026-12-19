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
  Minus,
  Play,
  Plus,
  RotateCcw,
  Server,
  SkipForward,
  SlidersHorizontal,
} from "lucide-react";
import type {
  AgentConnection,
  SessionConfigOption,
  TeamworkNote,
  TeamworkRun,
  TeamworkRunStats,
  TeamworkTask,
  UpdateTeamworkTaskPatch,
  WorkerNode,
} from "../../types";
import { probeAgentConfigOptions } from "../../api";
import { cn } from "../../lib/utils";
import { resolveRoleLabel } from "../../utils/roleLabels";
import { resolveConfigOptionForCommand } from "../../utils/slashCommands";
import {
  formatCompactTokens,
  formatStatDuration,
} from "../../utils/sessionStats";
import {
  formatRetryDisplay,
  parseTeamworkRunConfig,
  resolveTaskExecutionMeta,
  resolveTaskExecutionTarget,
} from "../../utils/teamworkConfig";
import SearchableConfigSelect from "../SearchableConfigSelect";
import { Button } from "../ui/button";
import { getRoleVisualMeta } from "./TeamworkSetupPanel";
import TeamworkTaskModal, {
  isTaskRunning,
  taskStatusPillClass,
} from "./TeamworkTaskModal";

interface TeamworkDagGraphProps {
  run: TeamworkRun;
  tasks: TeamworkTask[];
  notes?: TeamworkNote[];
  stats?: TeamworkRunStats | null;
  agents: AgentConnection[];
  workerNodes?: WorkerNode[];
  onApprove: (runId: string) => void;
  onInspectWorker: (taskId: string) => void;
  onOpenWorkerSession?: (sessionId: string) => void;
  onOpenWorkspaceFile?: (path: string) => void;
  onRetryTask: (
    taskId: string,
    role?: string | null,
    agentId?: string | null,
    configOptions?: Record<string, string> | null,
  ) => void;
  onSkipTask: (taskId: string) => void;
  onMergeWorktree: (taskId: string) => void;
  onUpdateTask?: (taskId: string, patch: UpdateTeamworkTaskPatch) => void;
  onUpdateRunConfig?: (
    runId: string,
    patch: { maxRetries?: number; maxParallelWorkers?: number },
  ) => void;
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
  workerNodes = [],
  onApprove,
  onInspectWorker,
  onOpenWorkerSession,
  onOpenWorkspaceFile,
  onRetryTask,
  onSkipTask,
  onMergeWorktree,
  onUpdateTask,
  onUpdateRunConfig,
}: TeamworkDagGraphProps) {
  const [inspectedTaskId, setInspectedTaskId] = useState<string | null>(null);
  const [configuringTaskId, setConfiguringTaskId] = useState<string | null>(
    null,
  );
  const [draftAgentId, setDraftAgentId] = useState<string>("");
  const [draftModel, setDraftModel] = useState<string>("");
  const [draftTargetNodeId, setDraftTargetNodeId] = useState<string>("");
  const [probedByAgent, setProbedByAgent] = useState<
    Record<string, SessionConfigOption[]>
  >({});
  const [runSettingsOpen, setRunSettingsOpen] = useState(false);
  const parsedRunCfg = useMemo(
    () => parseTeamworkRunConfig(run.config_json),
    [run.config_json],
  );
  const [draftMaxRetries, setDraftMaxRetries] = useState<number>(
    parsedRunCfg.maxRetries,
  );
  const [draftMaxParallel, setDraftMaxParallel] = useState<number>(
    parsedRunCfg.maxParallelWorkers,
  );

  const stages = useMemo(() => computeDagStages(tasks), [tasks]);
  const inspectedTask = tasks.find((t) => t.id === inspectedTaskId) ?? null;

  const ensureAgentProbed = (agentId: string) => {
    if (!agentId || probedByAgent[agentId]) return;
    Promise.resolve(probeAgentConfigOptions?.(agentId))
      .then((opts) => {
        if (Array.isArray(opts)) {
          setProbedByAgent((prev) => ({ ...prev, [agentId]: opts }));
        }
      })
      .catch(() => {
        // ignore probe errors
      });
  };

  const openTaskConfigurator = (task: TeamworkTask) => {
    if (configuringTaskId === task.id) {
      setConfiguringTaskId(null);
      return;
    }
    const meta = resolveTaskExecutionMeta(task, run.config_json, agents);
    const targetMeta = resolveTaskExecutionTarget(
      task,
      run.config_json,
      workerNodes,
    );
    const initialAgent = meta.agentId ?? agents[0]?.id ?? "";
    setDraftAgentId(initialAgent);
    setDraftModel(meta.model ?? "");
    setDraftTargetNodeId(targetMeta.targetNodeId ?? "");
    setConfiguringTaskId(task.id);
    if (initialAgent) {
      ensureAgentProbed(initialAgent);
    }
  };

  const canEditRunSettings =
    Boolean(onUpdateRunConfig) &&
    (run.status === "running" ||
      run.status === "paused" ||
      run.status === "awaiting_approval" ||
      run.status === "failed");

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 bg-background">
      {/* Run summary bar */}
      <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3 text-xs">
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
          {canEditRunSettings && (
            <div className="relative">
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label="Run settings"
                className="h-7 px-2 text-xs gap-1"
                onClick={() => {
                  setDraftMaxRetries(parsedRunCfg.maxRetries);
                  setDraftMaxParallel(parsedRunCfg.maxParallelWorkers);
                  setRunSettingsOpen((v) => !v);
                }}
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span>Settings</span>
              </Button>
              {runSettingsOpen && (
                <div
                  role="dialog"
                  aria-label="Mid-run settings"
                  className="absolute right-0 top-full mt-1.5 z-30 w-64 rounded-xl border border-border bg-popover p-3 shadow-xl space-y-3 text-xs"
                >
                  <div className="font-semibold text-foreground">
                    Run Settings
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Max retries</span>
                      <button
                        type="button"
                        aria-pressed={draftMaxRetries < 0}
                        onClick={() =>
                          setDraftMaxRetries((prev) => (prev < 0 ? 10 : -1))
                        }
                        className={cn(
                          "px-1.5 py-0.5 rounded text-[10px] font-medium border",
                          draftMaxRetries < 0
                            ? "bg-primary/15 text-primary border-primary/40"
                            : "border-border text-muted-foreground hover:text-foreground",
                        )}
                      >
                        ∞ Unlimited
                      </button>
                    </div>
                    <div className="inline-flex w-full items-center justify-between rounded-md border border-input bg-background">
                      <button
                        type="button"
                        aria-label="Decrease run max retries"
                        disabled={draftMaxRetries < 0}
                        onClick={() =>
                          setDraftMaxRetries((v) => Math.max(0, v - 1))
                        }
                        className="h-6 w-8 flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="font-mono tabular-nums">
                        {draftMaxRetries < 0 ? "∞" : draftMaxRetries}
                      </span>
                      <button
                        type="button"
                        aria-label="Increase run max retries"
                        onClick={() =>
                          setDraftMaxRetries((v) =>
                            v < 0 ? 10 : Math.min(50, v + 1),
                          )
                        }
                        className="h-6 w-8 flex items-center justify-center text-muted-foreground hover:text-foreground"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="text-muted-foreground">
                      Max parallel workers
                    </span>
                    <div className="inline-flex w-full items-center justify-between rounded-md border border-input bg-background">
                      <button
                        type="button"
                        aria-label="Decrease max parallel workers"
                        onClick={() =>
                          setDraftMaxParallel((v) => Math.max(1, v - 1))
                        }
                        className="h-6 w-8 flex items-center justify-center text-muted-foreground hover:text-foreground"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="font-mono tabular-nums">
                        {draftMaxParallel}
                      </span>
                      <button
                        type="button"
                        aria-label="Increase max parallel workers"
                        onClick={() =>
                          setDraftMaxParallel((v) => Math.min(6, v + 1))
                        }
                        className="h-6 w-8 flex items-center justify-center text-muted-foreground hover:text-foreground"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div className="flex justify-end gap-1.5 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[11px]"
                      onClick={() => setRunSettingsOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="h-6 px-2.5 text-[11px]"
                      onClick={() => {
                        onUpdateRunConfig?.(run.id, {
                          maxRetries: draftMaxRetries,
                          maxParallelWorkers: draftMaxParallel,
                        });
                        setRunSettingsOpen(false);
                      }}
                    >
                      Apply
                    </Button>
                  </div>
                </div>
              )}
            </div>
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
                const execMeta = resolveTaskExecutionMeta(
                  task,
                  run.config_json,
                  agents,
                );
                const targetMeta = resolveTaskExecutionTarget(
                  task,
                  run.config_json,
                  workerNodes,
                );
                const isConfiguring = configuringTaskId === task.id;
                const isPending = task.status === "pending";
                const isDoneOrSkipped =
                  task.status === "completed" || task.status === "skipped";
                const canConfigureOrRestart = run.status !== "cancelled";
                const modelConfigOpt = resolveConfigOptionForCommand(
                  "model",
                  probedByAgent[draftAgentId] ?? [],
                );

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
                      "rounded-xl border bg-card/60 p-3 text-xs space-y-2 cursor-pointer hover:border-border/90 hover:bg-card/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/60",
                      isTaskRunning(task.status)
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
                        {isTaskRunning(task.status) && (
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
                      <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">
                        {task.description}
                      </p>
                    )}

                    {/* Badges row */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <div className="relative group/role inline-flex">
                        <span
                          tabIndex={0}
                          onClick={(e) => e.stopPropagation()}
                          className={cn(
                            "px-2 py-0.5 rounded-full border font-medium cursor-default",
                            roleMeta.activePillClass,
                          )}
                        >
                          {resolveRoleLabel(
                            task.assigned_role,
                            run.config_json,
                          )}
                        </span>
                        <div
                          role="tooltip"
                          className="pointer-events-none opacity-0 group-hover/role:opacity-100 group-focus-within/role:opacity-100 transition-opacity absolute left-0 bottom-full mb-1.5 z-30 w-max max-w-[220px] rounded-lg border border-border bg-popover px-2.5 py-1.5 shadow-lg text-[10px] text-popover-foreground space-y-0.5"
                        >
                          <div className="font-semibold text-foreground">
                            {execMeta.agentName}
                          </div>
                          <div className="text-muted-foreground font-mono truncate">
                            Model: {execMeta.model ?? "Default / Inherited"}
                          </div>
                          {execMeta.thinking && (
                            <div className="text-muted-foreground font-mono">
                              Thinking: {execMeta.thinking}
                            </div>
                          )}
                        </div>
                      </div>
                      {task.retry_count > 0 && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30 font-medium">
                          <RotateCcw className="h-2.5 w-2.5" />
                          {task.status === "completed" ||
                          task.status === "skipped"
                            ? `Reworked ×${task.retry_count}`
                            : `Retry ${formatRetryDisplay(task.retry_count, task.max_retries)}`}
                        </span>
                      )}
                      {(targetMeta.isRemote || targetMeta.osLabel) && (
                        <span
                          data-testid="task-target-badge"
                          className={cn(
                            "inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border font-medium",
                            targetMeta.isRemote
                              ? "border-sky-500/35 bg-sky-500/10 text-sky-400"
                              : "border-border/80 bg-muted/40 text-muted-foreground",
                          )}
                        >
                          <Server className="h-2.5 w-2.5 shrink-0" />
                          {targetMeta.nodeName
                            ? `${targetMeta.nodeName}${targetMeta.osLabel ? ` · ${targetMeta.osLabel}` : ""}`
                            : targetMeta.osLabel ?? "Remote"}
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
                      task.worker_session_id ||
                      canConfigureOrRestart) && (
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
                        <div className="flex items-center gap-1.5">
                          {canConfigureOrRestart && (
                            <button
                              type="button"
                              aria-label={`Configure ${task.task_key}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                openTaskConfigurator(task);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-border/70 text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                              title={
                                isTaskRunning(task.status)
                                  ? "Change agent/model & restart task"
                                  : isPending
                                    ? "Change agent/model before this step runs"
                                    : isDoneOrSkipped
                                      ? "Change agent/model (save or re-run)"
                                      : "Change agent/model & retry task"
                              }
                            >
                              <SlidersHorizontal className="h-2.5 w-2.5" />
                              <span>Switch</span>
                            </button>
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
                                isTaskRunning(task.status)
                                  ? "border-violet-500/35 bg-violet-500/10 text-violet-300 hover:bg-violet-500/20"
                                  : "border-border/70 text-muted-foreground hover:text-foreground hover:bg-accent",
                              )}
                            >
                              <Eye className="h-2.5 w-2.5" />
                              <span>
                                {isTaskRunning(task.status)
                                  ? "Watch Live"
                                  : "View Output"}
                              </span>
                            </button>
                          )}
                        </div>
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
                        ) : isTaskRunning(task.status) ? (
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

                    {isConfiguring && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="rounded-lg border border-border bg-background/90 p-2.5 space-y-2 text-[11px]"
                      >
                        <div className="font-medium text-foreground">
                          {isTaskRunning(task.status)
                            ? "Switch Agent / Model & Restart"
                            : isPending || isDoneOrSkipped
                              ? "Switch Agent / Model"
                              : "Configure Agent / Model & Retry"}
                        </div>
                        {agents.length > 0 && (
                          <SearchableConfigSelect
                            ariaLabel={`Select agent for ${task.task_key}`}
                            optionName="ACP Agent"
                            choices={agents.map((a) => ({
                              value: a.id,
                              name: a.name,
                            }))}
                            value={draftAgentId}
                            placeholder="Select agent…"
                            variant="compact"
                            stopPropagation
                            onChange={(val) => {
                              setDraftAgentId(val);
                              setDraftModel("");
                              ensureAgentProbed(val);
                            }}
                          />
                        )}
                        {modelConfigOpt && modelConfigOpt.options.length > 0 ? (
                          <SearchableConfigSelect
                            ariaLabel={`Select model for ${task.task_key}`}
                            optionName="Model"
                            choices={modelConfigOpt.options.map((o) => ({
                              value: o.value,
                              name: o.name,
                            }))}
                            value={draftModel}
                            placeholder="Select model…"
                            variant="compact"
                            stopPropagation
                            onChange={(val) => setDraftModel(val)}
                          />
                        ) : (
                          <input
                            type="text"
                            aria-label={`Model override for ${task.task_key}`}
                            value={draftModel}
                            onChange={(e) => setDraftModel(e.target.value)}
                            placeholder="Model ID (optional override)"
                            className="w-full h-7 rounded-md border border-input bg-background px-2 text-[11px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        )}
                        {workerNodes.length > 0 && (
                          <SearchableConfigSelect
                            ariaLabel={`Select execution target for ${task.task_key}`}
                            optionName="Execution Target"
                            choices={workerNodes
                              .filter((n) => n.enabled)
                              .map((n) => ({
                                value: n.id,
                                name: n.os
                                  ? `${n.name} (${n.os}${n.arch ? `/${n.arch}` : ""})`
                                  : n.name,
                              }))}
                            value={draftTargetNodeId}
                            emptyOptionLabel="Execution Target: Local"
                            variant="compact"
                            stopPropagation
                            onChange={(val) => setDraftTargetNodeId(val)}
                          />
                        )}
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-[11px]"
                            onClick={() => setConfiguringTaskId(null)}
                          >
                            Cancel
                          </Button>
                          {(() => {
                            const buildNextOpts = () => {
                              const nextOpts = { ...execMeta.configOptions };
                              if (draftModel.trim()) {
                                nextOpts.model = draftModel.trim();
                              } else {
                                delete nextOpts.model;
                              }
                              return nextOpts;
                            };
                            if (isPending) {
                              return (
                                <Button
                                  type="button"
                                  size="sm"
                                  className="h-6 px-2.5 text-[11px]"
                                  onClick={() => {
                                    onUpdateTask?.(task.id, {
                                      agentConnectionId: draftAgentId || null,
                                      configOptions: buildNextOpts(),
                                      ...(draftTargetNodeId !==
                                      (targetMeta.targetNodeId ?? "")
                                        ? {
                                            targetNodeId:
                                              draftTargetNodeId || null,
                                          }
                                        : {}),
                                    });
                                    setConfiguringTaskId(null);
                                  }}
                                >
                                  Save
                                </Button>
                              );
                            }
                            if (isDoneOrSkipped) {
                              return (
                                <>
                                  {onUpdateTask && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="secondary"
                                      className="h-6 px-2 text-[11px]"
                                      onClick={() => {
                                        onUpdateTask(task.id, {
                                          agentConnectionId:
                                            draftAgentId || null,
                                          configOptions: buildNextOpts(),
                                          ...(draftTargetNodeId !==
                                          (targetMeta.targetNodeId ?? "")
                                            ? {
                                                targetNodeId:
                                                  draftTargetNodeId || null,
                                              }
                                            : {}),
                                        });
                                        setConfiguringTaskId(null);
                                      }}
                                    >
                                      Save
                                    </Button>
                                  )}
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="h-6 px-2.5 text-[11px]"
                                    onClick={() => {
                                      if (
                                        onUpdateTask &&
                                        draftTargetNodeId !==
                                          (targetMeta.targetNodeId ?? "")
                                      ) {
                                        onUpdateTask(task.id, {
                                          targetNodeId:
                                            draftTargetNodeId || null,
                                        });
                                      }
                                      onRetryTask(
                                        task.id,
                                        null,
                                        draftAgentId || null,
                                        buildNextOpts(),
                                      );
                                      setConfiguringTaskId(null);
                                    }}
                                  >
                                    <RotateCcw className="h-3 w-3 mr-1" />
                                    Save &amp; Re-run
                                  </Button>
                                </>
                              );
                            }
                            return (
                              <Button
                                type="button"
                                size="sm"
                                className="h-6 px-2.5 text-[11px]"
                                onClick={() => {
                                  if (
                                    onUpdateTask &&
                                    draftTargetNodeId !==
                                      (targetMeta.targetNodeId ?? "")
                                  ) {
                                    onUpdateTask(task.id, {
                                      targetNodeId: draftTargetNodeId || null,
                                    });
                                  }
                                  onRetryTask(
                                    task.id,
                                    null,
                                    draftAgentId || null,
                                    buildNextOpts(),
                                  );
                                  setConfiguringTaskId(null);
                                }}
                              >
                                <RotateCcw className="h-3 w-3 mr-1" />
                                {isTaskRunning(task.status)
                                  ? "Restart & Run"
                                  : "Apply & Retry"}
                              </Button>
                            );
                          })()}
                        </div>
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
          runConfigJson={run.config_json}
          agents={agents}
          workerNodes={workerNodes}
          onClose={() => setInspectedTaskId(null)}
          onUpdateTask={onUpdateTask}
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
