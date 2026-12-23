import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  CircleDot,
  FileDiff,
  FolderKanban,
  FolderPlus,
  GitBranch,
  GitMerge,
  GitPullRequest,
  LayoutGrid,
  List,
  ListTodo,
  Loader2,
  MessageSquarePlus,
  Pause,
  PauseCircle,
  Pin,
  PinOff,
  Play,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Table2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  approveQueuedTask,
  cancelQueuedTask,
  createQueuedTask,
  getGlobalTaskQueueState,
  getProjectActivityRollup,
  getQueuedTaskDiff,
  listAllQueuedTasks,
  onGlobalTaskQueueStateUpdated,
  onProjectActivityUpdated,
  pauseAllTaskQueues,
  processTaskQueueNow,
  respondPermission,
  resumeAllTaskQueues,
  retryQueuedTask,
  updateProjectTaskQueueConfig,
} from "../api";
import { backendListen } from "../backend";
import type {
  AgentConnection,
  CrossProjectQueuedTask,
  PermissionRequestEvent,
  Project,
  ProjectActivityPermissionRef,
  ProjectActivitySummary,
  ProjectHealthState,
  ProjectLifecycleStatus,
  TaskDiffDetail,
} from "../types";
import { cn } from "../lib/utils";
import { formatRelativeTime, projectMonogram } from "./ProjectSidebar";
import SearchableConfigSelect from "./SearchableConfigSelect";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { OverlayScrollArea } from "./OverlayScrollArea";

export type MissionControlTab = "projects" | "task_queue";
export type MissionControlViewMode = "cards" | "table";

export interface MissionControlViewProps {
  projects: Project[];
  projectActivityById?: Record<string, ProjectActivitySummary>;
  onActivityRollupChange?: (summaries: ProjectActivitySummary[]) => void;
  agentConnections?: AgentConnection[];
  activeBackendLabel?: string;
  isCreatingSession?: boolean;
  onOpenProject: (projectId: string) => void;
  onOpenSession: (sessionId: string, projectId?: string | null) => void;
  onCreateSession: (projectId: string) => void;
  onCreateStandaloneSession?: () => void;
  onStartTeamworkSession?: () => void;
  onOpenCreateProject?: () => void;
  onOpenCommandPalette?: () => void;
  onOpenAgents?: () => void;
  onOpenBackends?: () => void;
  onOpenPullRequests?: () => void;
  onOpenProjectIssues?: (projectId: string) => void;
  onTogglePinProject?: (project: Project) => Promise<void> | void;
  onSetProjectLifecycle?: (
    project: Project,
    status: ProjectLifecycleStatus,
  ) => Promise<void> | void;
}

const VIEW_MODE_STORAGE_KEY = "helix_mc_view_mode";

const HEALTH_PILL_STYLES: Record<
  ProjectHealthState,
  { label: string; className: string; dotClass: string }
> = {
  needs_you: {
    label: "Needs You",
    className: "border-amber-500/40 bg-amber-500/15 text-amber-500",
    dotClass: "bg-amber-500 animate-pulse",
  },
  busy: {
    label: "Busy",
    className: "border-primary/40 bg-primary/15 text-primary",
    dotClass: "bg-primary animate-pulse",
  },
  queued_paused: {
    label: "Queued (Paused)",
    className: "border-border bg-muted/60 text-muted-foreground",
    dotClass: "bg-muted-foreground",
  },
  idle: {
    label: "Idle",
    className: "border-emerald-500/35 bg-emerald-500/10 text-emerald-500",
    dotClass: "bg-emerald-500",
  },
  paused: {
    label: "Paused",
    className: "border-border bg-muted/50 text-muted-foreground",
    dotClass: "bg-muted-foreground/60",
  },
  archived: {
    label: "Archived",
    className: "border-border bg-muted/40 text-muted-foreground/80",
    dotClass: "bg-muted-foreground/40",
  },
};

function resolveAllowOptionId(
  perm: ProjectActivityPermissionRef,
): string | null {
  const payload = perm.eventPayload as Partial<PermissionRequestEvent> | null;
  const options = Array.isArray(payload?.options) ? payload.options : [];
  const allowOpt =
    options.find((o) => o.kind?.toLowerCase().startsWith("allow")) ??
    options.find(
      (o) =>
        o.optionId?.toLowerCase().includes("allow") ||
        o.name?.toLowerCase().includes("allow"),
    ) ??
    options[0];
  return allowOpt?.optionId ?? "allow_once";
}

function buildFallbackSummary(project: Project): ProjectActivitySummary {
  const lifecycle = project.lifecycle_status ?? "active";
  const healthState: ProjectHealthState =
    lifecycle === "archived"
      ? "archived"
      : lifecycle === "paused"
        ? "paused"
        : "idle";
  return {
    projectId: project.id,
    lifecycleStatus: lifecycle,
    pinned: Boolean(project.pinned),
    groupName: project.group_name ?? null,
    sortOrder: project.sort_order ?? 0,
    accentColor: project.accent_color ?? null,
    runningSessionsCount: 0,
    runningTasksCount: 0,
    queuedTasksCount: 0,
    needsReviewTasksCount: 0,
    pendingPermissionsCount: 0,
    needsAttentionCount: 0,
    lastActivityAt: project.updated_at,
    autoStart: true,
    maxConcurrency: 1,
    healthState,
    activeSessions: [],
    runningTasks: [],
    needsReviewTasks: [],
    pendingPermissions: [],
  };
}

function deriveQuickTaskTitle(prompt: string): string {
  const firstLine = prompt.trim().split(/\r?\n/)[0] ?? "";
  if (firstLine.length <= 72) return firstLine;
  return `${firstLine.slice(0, 69).trimEnd()}…`;
}

export default function MissionControlView({
  projects,
  projectActivityById: externalActivityById,
  onActivityRollupChange,
  agentConnections = [],
  activeBackendLabel = "Local",
  isCreatingSession = false,
  onOpenProject,
  onOpenSession,
  onCreateSession,
  onCreateStandaloneSession,
  onStartTeamworkSession,
  onOpenCreateProject,
  onOpenCommandPalette,
  onOpenAgents,
  onOpenBackends,
  onOpenPullRequests,
  onOpenProjectIssues,
  onTogglePinProject,
  onSetProjectLifecycle,
}: MissionControlViewProps) {
  const [activeTab, setActiveTab] = useState<MissionControlTab>("projects");
  const [viewMode, setViewMode] = useState<MissionControlViewMode>(() => {
    if (typeof window === "undefined") return "cards";
    return localStorage.getItem(VIEW_MODE_STORAGE_KEY) === "table"
      ? "table"
      : "cards";
  });
  const [groupFilter, setGroupFilter] = useState<string>("__all__");
  const [searchQuery, setSearchQuery] = useState("");
  const [localActivityById, setLocalActivityById] = useState<
    Record<string, ProjectActivitySummary>
  >({});
  const [allTasks, setAllTasks] = useState<CrossProjectQueuedTask[]>([]);
  const [globalPaused, setGlobalPaused] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [quickPrompts, setQuickPrompts] = useState<Record<string, string>>({});
  const [taskStatusFilter, setTaskStatusFilter] = useState<
    "active" | "needs_review" | "running" | "queued" | "all"
  >("active");
  const [taskProjectFilter, setTaskProjectFilter] = useState<string>("__all__");
  const [expandedDiffTaskId, setExpandedDiffTaskId] = useState<string | null>(
    null,
  );
  const [diffByTaskId, setDiffByTaskId] = useState<
    Record<string, TaskDiffDetail>
  >({});
  const [loadingDiffTaskId, setLoadingDiffTaskId] = useState<string | null>(
    null,
  );
  const [pausedArchivedExpanded, setPausedArchivedExpanded] = useState(true);
  const onActivityRollupChangeRef = useRef(onActivityRollupChange);
  onActivityRollupChangeRef.current = onActivityRollupChange;

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // ignore storage errors
    }
  }, [viewMode]);

  const activityById = useMemo(() => {
    const merged: Record<string, ProjectActivitySummary> = {
      ...(externalActivityById ?? {}),
      ...localActivityById,
    };
    return merged;
  }, [externalActivityById, localActivityById]);

  const projectById = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const [rollup, tasks, globalState] = await Promise.all([
        typeof getProjectActivityRollup === "function"
          ? getProjectActivityRollup().catch(() => [] as ProjectActivitySummary[])
          : Promise.resolve([] as ProjectActivitySummary[]),
        typeof listAllQueuedTasks === "function"
          ? listAllQueuedTasks().catch(() => [] as CrossProjectQueuedTask[])
          : Promise.resolve([] as CrossProjectQueuedTask[]),
        typeof getGlobalTaskQueueState === "function"
          ? getGlobalTaskQueueState().catch(() => ({ globalPaused: false }))
          : Promise.resolve({ globalPaused: false }),
      ]);
      if (Array.isArray(rollup)) {
        const nextMap: Record<string, ProjectActivitySummary> = {};
        for (const item of rollup) {
          nextMap[item.projectId] = item;
        }
        setLocalActivityById(nextMap);
        onActivityRollupChangeRef.current?.(rollup);
      }
      if (Array.isArray(tasks)) {
        setAllTasks(tasks);
      }
      if (globalState && typeof globalState.globalPaused === "boolean") {
        setGlobalPaused(globalState.globalPaused);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, projects.length]);

  useEffect(() => {
    let active = true;
    const unlisteners: Array<() => void> = [];

    if (typeof onProjectActivityUpdated === "function") {
      void onProjectActivityUpdated((summary) => {
        if (!active || !summary?.projectId) return;
        setLocalActivityById((prev) => ({
          ...prev,
          [summary.projectId]: summary,
        }));
      })
        .then((fn) => {
          if (active) unlisteners.push(fn);
          else fn();
        })
        .catch(() => {});
    }

    if (typeof onGlobalTaskQueueStateUpdated === "function") {
      void onGlobalTaskQueueStateUpdated((state) => {
        if (!active || !state) return;
        setGlobalPaused(Boolean(state.globalPaused));
      })
        .then((fn) => {
          if (active) unlisteners.push(fn);
          else fn();
        })
        .catch(() => {});
    }

    if (typeof backendListen === "function") {
      void backendListen("task-queue-updated", () => {
        if (!active) return;
        if (typeof listAllQueuedTasks === "function") {
          void listAllQueuedTasks()
            .then((tasks) => {
              if (active && Array.isArray(tasks)) setAllTasks(tasks);
            })
            .catch(() => {});
        }
      })
        .then((fn) => {
          if (active) unlisteners.push(fn);
          else fn();
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      for (const fn of unlisteners) {
        try {
          fn();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const enrichedProjects = useMemo(() => {
    return projects.map((project) => {
      const summary =
        activityById[project.id] ?? buildFallbackSummary(project);
      return { project, summary };
    });
  }, [projects, activityById]);

  // Needs You items across all projects
  const needsYouItems = useMemo(() => {
    const permissions: Array<{
      project: Project;
      perm: ProjectActivityPermissionRef;
    }> = [];
    const reviews: Array<{
      project: Project;
      taskId: string;
      title: string;
      sessionId: string | null;
      worktreeBranch: string | null;
    }> = [];

    for (const { project, summary } of enrichedProjects) {
      for (const perm of summary.pendingPermissions) {
        permissions.push({ project, perm });
      }
      for (const task of summary.needsReviewTasks) {
        reviews.push({
          project,
          taskId: task.taskId,
          title: task.title,
          sessionId: task.sessionId,
          worktreeBranch: task.worktreeBranch,
        });
      }
    }
    return {
      permissions,
      reviews,
      total: permissions.length + reviews.length,
    };
  }, [enrichedProjects]);

  const groupChoices = useMemo(() => {
    const groups = new Set<string>();
    let hasUngrouped = false;
    for (const p of projects) {
      const g = p.group_name?.trim();
      if (g) groups.add(g);
      else hasUngrouped = true;
    }
    const choices = [{ value: "__all__", name: "All Groups" }];
    for (const g of Array.from(groups).sort((a, b) => a.localeCompare(b))) {
      choices.push({ value: g, name: g });
    }
    if (groups.size > 0 && hasUngrouped) {
      choices.push({ value: "__ungrouped__", name: "Ungrouped" });
    }
    return choices;
  }, [projects]);

  const taskProjectChoices = useMemo(() => {
    const choices = [{ value: "__all__", name: "All Projects" }];
    for (const p of projects) {
      choices.push({ value: p.id, name: p.name });
    }
    return choices;
  }, [projects]);

  const filteredProjectSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = enrichedProjects.filter(({ project, summary }) => {
      if (groupFilter !== "__all__") {
        const g = project.group_name?.trim() ?? "";
        if (groupFilter === "__ungrouped__" && g.length > 0) return false;
        if (groupFilter !== "__ungrouped__" && g !== groupFilter) return false;
      }
      if (q) {
        const haystack = [
          project.name,
          project.description,
          project.group_name ?? "",
          ...summary.activeSessions.map((s) => s.title),
          ...summary.runningTasks.map((t) => t.title),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const needsAttention: typeof filtered = [];
    const busy: typeof filtered = [];
    const idle: typeof filtered = [];
    const pausedOrArchived: typeof filtered = [];

    for (const item of filtered) {
      const hs = item.summary.healthState;
      if (hs === "needs_you") {
        needsAttention.push(item);
      } else if (hs === "busy") {
        busy.push(item);
      } else if (hs === "paused" || hs === "archived") {
        pausedOrArchived.push(item);
      } else {
        idle.push(item);
      }
    }

    return {
      needsAttention,
      busy,
      idle,
      pausedOrArchived,
      totalFiltered: filtered.length,
    };
  }, [enrichedProjects, groupFilter, searchQuery]);

  const activeTasksCount = useMemo(
    () =>
      allTasks.filter(
        (t) =>
          t.status === "queued" ||
          t.status === "running" ||
          t.status === "needs_review",
      ).length,
    [allTasks],
  );

  const filteredTasks = useMemo(() => {
    return allTasks.filter((t) => {
      if (taskProjectFilter !== "__all__" && t.projectId !== taskProjectFilter) {
        return false;
      }
      if (taskStatusFilter === "active") {
        return (
          t.status === "needs_review" ||
          t.status === "running" ||
          t.status === "queued"
        );
      }
      if (taskStatusFilter === "all") return true;
      return t.status === taskStatusFilter;
    });
  }, [allTasks, taskProjectFilter, taskStatusFilter]);

  const setItemBusy = (key: string, value: boolean) => {
    setBusyIds((prev) => ({ ...prev, [key]: value }));
  };

  const handleQuickApprovePermission = async (
    perm: ProjectActivityPermissionRef,
  ) => {
    const key = `perm:${perm.requestId}`;
    setItemBusy(key, true);
    try {
      await respondPermission(
        perm.requestId,
        resolveAllowOptionId(perm),
        "once",
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setItemBusy(key, false);
    }
  };

  const handleQuickDenyPermission = async (
    perm: ProjectActivityPermissionRef,
  ) => {
    const key = `perm:${perm.requestId}`;
    setItemBusy(key, true);
    try {
      await respondPermission(perm.requestId, null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setItemBusy(key, false);
    }
  };

  const handleApproveTask = async (taskId: string, mergeWorktree = false) => {
    const key = `task:${taskId}`;
    setItemBusy(key, true);
    try {
      await approveQueuedTask(taskId, mergeWorktree);
      if (expandedDiffTaskId === taskId) {
        setExpandedDiffTaskId(null);
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setItemBusy(key, false);
    }
  };

  const handleCancelTask = async (taskId: string) => {
    const key = `task:${taskId}`;
    setItemBusy(key, true);
    try {
      await cancelQueuedTask(taskId);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setItemBusy(key, false);
    }
  };

  const handleRetryTask = async (taskId: string) => {
    const key = `task:${taskId}`;
    setItemBusy(key, true);
    try {
      await retryQueuedTask(taskId);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setItemBusy(key, false);
    }
  };

  const handleToggleDiff = async (taskId: string) => {
    if (expandedDiffTaskId === taskId) {
      setExpandedDiffTaskId(null);
      return;
    }
    setExpandedDiffTaskId(taskId);
    if (!diffByTaskId[taskId]) {
      setLoadingDiffTaskId(taskId);
      try {
        const diff = await getQueuedTaskDiff(taskId);
        setDiffByTaskId((prev) => ({ ...prev, [taskId]: diff }));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingDiffTaskId(null);
      }
    }
  };

  const handleToggleAutoRun = async (
    projectId: string,
    currentAutoStart: boolean,
  ) => {
    const key = `autorun:${projectId}`;
    setItemBusy(key, true);
    try {
      await updateProjectTaskQueueConfig(projectId, {
        autoStart: !currentAutoStart,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setItemBusy(key, false);
    }
  };

  const handleStartQueue = async (projectId: string) => {
    const key = `startqueue:${projectId}`;
    setItemBusy(key, true);
    try {
      await processTaskQueueNow(projectId);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setItemBusy(key, false);
    }
  };

  const handleQuickEnqueue = async (projectId: string) => {
    const promptText = (quickPrompts[projectId] ?? "").trim();
    if (!promptText) return;
    const key = `enqueue:${projectId}`;
    setItemBusy(key, true);
    try {
      await createQueuedTask({
        projectId,
        title: deriveQuickTaskTitle(promptText),
        prompt: promptText,
      });
      setQuickPrompts((prev) => ({ ...prev, [projectId]: "" }));
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setItemBusy(key, false);
    }
  };

  const handleToggleGlobalPause = async () => {
    setItemBusy("global-pause", true);
    try {
      const next = globalPaused
        ? await resumeAllTaskQueues()
        : await pauseAllTaskQueues();
      setGlobalPaused(Boolean(next.globalPaused));
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setItemBusy("global-pause", false);
    }
  };

  const defaultAgent = useMemo(
    () =>
      agentConnections.find((a) => a.is_default) ?? agentConnections[0] ?? null,
    [agentConnections],
  );

  const renderProjectCard = ({
    project,
    summary,
  }: {
    project: Project;
    summary: ProjectActivitySummary;
  }) => {
    const badge = projectMonogram(project.name);
    const pill = HEALTH_PILL_STYLES[summary.healthState] ?? HEALTH_PILL_STYLES.idle;
    const isPaused = summary.lifecycleStatus === "paused";
    const isArchived = summary.lifecycleStatus === "archived";
    const isActiveLifecycle = summary.lifecycleStatus === "active";
    const quickPromptVal = quickPrompts[project.id] ?? "";
    const enqueuing = Boolean(busyIds[`enqueue:${project.id}`]);
    const startingQueue = Boolean(busyIds[`startqueue:${project.id}`]);
    const togglingAutoRun = Boolean(busyIds[`autorun:${project.id}`]);

    return (
      <div
        key={project.id}
        data-testid={`mc-project-card-${project.id}`}
        className={cn(
          "rounded-xl border border-border/80 bg-card/70 hover:border-border p-3.5 flex flex-col gap-3 transition-colors",
          summary.healthState === "needs_you" && "border-amber-500/45",
          (isPaused || isArchived) && "opacity-70",
        )}
      >
        {/* Top Row: Identity + Status Pill */}
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => onOpenProject(project.id)}
            className="flex items-center gap-2 min-w-0 text-left group cursor-pointer"
          >
            <span
              className={cn(
                "h-7 w-7 rounded-md border inline-flex items-center justify-center text-xs font-bold shrink-0",
                badge.colorClass,
              )}
              style={
                project.accent_color
                  ? {
                      borderColor: project.accent_color,
                      backgroundColor: `${project.accent_color}22`,
                      color: project.accent_color,
                    }
                  : undefined
              }
            >
              {badge.initials}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-semibold text-foreground group-hover:text-primary truncate transition-colors">
                  {project.name}
                </span>
                {project.pinned && (
                  <Pin className="h-3 w-3 text-primary fill-current shrink-0" />
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                {project.group_name && (
                  <span className="px-1.5 py-0 rounded bg-muted/70 text-[10px]">
                    {project.group_name}
                  </span>
                )}
                <span>{formatRelativeTime(summary.lastActivityAt)}</span>
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <span
              data-testid={`mc-status-pill-${project.id}`}
              className={cn(
                "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-semibold",
                pill.className,
              )}
            >
              <span className={cn("h-1.5 w-1.5 rounded-full", pill.dotClass)} />
              {pill.label}
            </span>
          </div>
        </div>

        {/* Active Sessions & Tasks */}
        {(summary.activeSessions.length > 0 ||
          summary.runningTasks.length > 0 ||
          summary.needsReviewTasks.length > 0) && (
          <div className="space-y-1">
            {summary.activeSessions.slice(0, 2).map((sess) => (
              <button
                key={sess.sessionId}
                type="button"
                onClick={() => onOpenSession(sess.sessionId, project.id)}
                className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md bg-muted/40 hover:bg-accent/70 text-xs text-left transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  {sess.hasPendingPermission ? (
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                  ) : sess.isTeamwork ? (
                    <Users className="h-3.5 w-3.5 text-violet-400 shrink-0" />
                  ) : (
                    <Loader2 className="h-3.5 w-3.5 text-primary animate-spin shrink-0" />
                  )}
                  <span className="truncate font-medium text-foreground">
                    {sess.title}
                  </span>
                </span>
                <ArrowUpRight className="h-3 w-3 text-muted-foreground shrink-0" />
              </button>
            ))}
            {summary.runningTasks.slice(0, 2).map((task) => (
              <button
                key={task.taskId}
                type="button"
                onClick={() =>
                  task.sessionId
                    ? onOpenSession(task.sessionId, project.id)
                    : onOpenProject(project.id)
                }
                className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md bg-primary/5 hover:bg-primary/10 text-xs text-left transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <Loader2 className="h-3 w-3 text-primary animate-spin shrink-0" />
                  <span className="truncate text-foreground">{task.title}</span>
                </span>
                <span className="text-[10px] text-primary font-medium shrink-0">
                  Running
                </span>
              </button>
            ))}
            {summary.needsReviewTasks.slice(0, 2).map((task) => (
              <button
                key={task.taskId}
                type="button"
                onClick={() => {
                  setActiveTab("task_queue");
                  setTaskStatusFilter("needs_review");
                  setTaskProjectFilter(project.id);
                }}
                className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md bg-amber-500/10 hover:bg-amber-500/15 text-xs text-left transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <FileDiff className="h-3 w-3 text-amber-500 shrink-0" />
                  <span className="truncate text-foreground">{task.title}</span>
                </span>
                <span className="text-[10px] text-amber-500 font-semibold shrink-0">
                  Review
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Queue Depth + Auto-run Toggle + Concurrency */}
        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground border-t border-border/50 pt-2">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1 tabular-nums">
              <ListTodo className="h-3.5 w-3.5" />
              <span>{summary.queuedTasksCount} queued</span>
            </span>
            <span className="text-muted-foreground/60">·</span>
            <span className="tabular-nums">
              Max {summary.maxConcurrency}x
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={summary.autoStart}
            aria-label={`Auto-run queue for ${project.name}`}
            disabled={togglingAutoRun}
            onClick={() =>
              void handleToggleAutoRun(project.id, summary.autoStart)
            }
            className={cn(
              "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-medium transition-colors cursor-pointer disabled:opacity-50",
              summary.autoStart
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-500"
                : "border-border bg-muted/50 text-muted-foreground",
            )}
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                summary.autoStart ? "bg-emerald-500" : "bg-muted-foreground/60",
              )}
            />
            Auto-run {summary.autoStart ? "On" : "Off"}
          </button>
        </div>

        {/* Quick Enqueue Inline Prompt */}
        {isActiveLifecycle && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleQuickEnqueue(project.id);
            }}
            className="flex items-center gap-1.5"
          >
            <Input
              value={quickPromptVal}
              onChange={(e) =>
                setQuickPrompts((prev) => ({
                  ...prev,
                  [project.id]: e.target.value,
                }))
              }
              placeholder="Quick enqueue task prompt..."
              aria-label={`Quick enqueue for ${project.name}`}
              className="h-7 text-xs flex-1"
            />
            <Button
              type="submit"
              size="xs"
              variant="secondary"
              disabled={enqueuing || !quickPromptVal.trim()}
              aria-label={`Enqueue task in ${project.name}`}
            >
              {enqueuing ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Send className="h-3 w-3" />
              )}
            </Button>
          </form>
        )}

        {/* Quick Actions Footer */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
          <div className="flex flex-wrap items-center gap-1">
            {isActiveLifecycle && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={startingQueue}
                onClick={() => void handleStartQueue(project.id)}
                title="Start processing queued tasks now"
              >
                {startingQueue ? (
                  <Loader2 className="h-3 w-3 animate-spin mr-1" />
                ) : (
                  <Play className="h-3 w-3 mr-1" />
                )}
                Start Queue
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={isCreatingSession}
              onClick={() => onCreateSession(project.id)}
            >
              <MessageSquarePlus className="h-3 w-3 mr-1" />
              New Chat
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() =>
                onOpenProjectIssues
                  ? onOpenProjectIssues(project.id)
                  : onOpenProject(project.id)
              }
            >
              <CircleDot className="h-3 w-3 mr-1" />
              Issues / PRs
            </Button>
          </div>

          <div className="flex items-center gap-0.5">
            {onTogglePinProject && (
              <button
                type="button"
                aria-label={
                  project.pinned
                    ? `Unpin ${project.name}`
                    : `Pin ${project.name}`
                }
                title={project.pinned ? "Unpin project" : "Pin project"}
                onClick={() => void onTogglePinProject(project)}
                className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {project.pinned ? (
                  <PinOff className="h-3.5 w-3.5" />
                ) : (
                  <Pin className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            {onSetProjectLifecycle && !isArchived && (
              <button
                type="button"
                aria-label={
                  isPaused
                    ? `Resume ${project.name}`
                    : `Pause ${project.name}`
                }
                title={isPaused ? "Resume project" : "Pause project"}
                onClick={() =>
                  void onSetProjectLifecycle(
                    project,
                    isPaused ? "active" : "paused",
                  )
                }
                className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {isPaused ? (
                  <PlayCircle className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <PauseCircle className="h-3.5 w-3.5 text-amber-500" />
                )}
              </button>
            )}
            {onSetProjectLifecycle && (
              <button
                type="button"
                aria-label={
                  isArchived
                    ? `Restore ${project.name}`
                    : `Archive ${project.name}`
                }
                title={isArchived ? "Restore project" : "Archive project"}
                onClick={() =>
                  void onSetProjectLifecycle(
                    project,
                    isArchived ? "active" : "archived",
                  )
                }
                className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {isArchived ? (
                  <ArchiveRestore className="h-3.5 w-3.5 text-primary" />
                ) : (
                  <Archive className="h-3.5 w-3.5" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderProjectTableRow = ({
    project,
    summary,
  }: {
    project: Project;
    summary: ProjectActivitySummary;
  }) => {
    const pill = HEALTH_PILL_STYLES[summary.healthState] ?? HEALTH_PILL_STYLES.idle;
    const isPaused = summary.lifecycleStatus === "paused";
    const isArchived = summary.lifecycleStatus === "archived";
    const runningCount = summary.runningSessionsCount + summary.runningTasksCount;

    return (
      <tr
        key={project.id}
        data-testid={`mc-project-row-${project.id}`}
        className={cn(
          "border-b border-border/50 hover:bg-accent/30 transition-colors",
          (isPaused || isArchived) && "opacity-70",
        )}
      >
        <td className="py-2 px-3">
          <button
            type="button"
            onClick={() => onOpenProject(project.id)}
            className="inline-flex items-center gap-2 text-left font-medium text-xs text-foreground hover:text-primary cursor-pointer"
          >
            <span>{project.name}</span>
            {project.pinned && (
              <Pin className="h-3 w-3 text-primary fill-current shrink-0" />
            )}
            {project.group_name && (
              <span className="px-1.5 py-0 rounded bg-muted text-[10px] text-muted-foreground font-normal">
                {project.group_name}
              </span>
            )}
          </button>
        </td>
        <td className="py-2 px-2">
          <span
            className={cn(
              "inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold",
              pill.className,
            )}
          >
            <span className={cn("h-1.5 w-1.5 rounded-full", pill.dotClass)} />
            {pill.label}
          </span>
        </td>
        <td className="py-2 px-2 text-xs tabular-nums text-muted-foreground">
          {runningCount > 0 ? `${runningCount} running` : "—"}
        </td>
        <td className="py-2 px-2 text-xs tabular-nums text-muted-foreground">
          {summary.queuedTasksCount} queued · {summary.maxConcurrency}x
        </td>
        <td className="py-2 px-2">
          <button
            type="button"
            role="switch"
            aria-checked={summary.autoStart}
            aria-label={`Auto-run queue for ${project.name}`}
            onClick={() =>
              void handleToggleAutoRun(project.id, summary.autoStart)
            }
            className={cn(
              "px-2 py-0.5 rounded-full border text-[10px] font-medium cursor-pointer",
              summary.autoStart
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-500"
                : "border-border bg-muted/50 text-muted-foreground",
            )}
          >
            {summary.autoStart ? "Auto On" : "Auto Off"}
          </button>
        </td>
        <td className="py-2 px-3 text-right">
          <div className="inline-flex items-center gap-1">
            {summary.lifecycleStatus === "active" && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => void handleStartQueue(project.id)}
              >
                <Play className="h-3 w-3 mr-1" />
                Start
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => onCreateSession(project.id)}
            >
              New Chat
            </Button>
          </div>
        </td>
      </tr>
    );
  };

  const renderProjectSection = (
    id: string,
    title: string,
    items: Array<{ project: Project; summary: ProjectActivitySummary }>,
    accentClass?: string,
    collapsible = false,
  ) => {
    if (items.length === 0) return null;
    const isOpen = collapsible ? pausedArchivedExpanded : true;

    return (
      <section
        key={id}
        data-testid={`mc-section-${id}`}
        className="space-y-2.5"
      >
        <div className="flex items-center gap-2">
          {collapsible ? (
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setPausedArchivedExpanded((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <span>{title}</span>
              <span className="text-[11px] tabular-nums opacity-75">
                ({items.length})
              </span>
            </button>
          ) : (
            <h2
              className={cn(
                "text-xs font-semibold uppercase tracking-wider flex items-center gap-2",
                accentClass ?? "text-muted-foreground",
              )}
            >
              <span>{title}</span>
              <span className="text-[11px] tabular-nums opacity-75">
                {items.length}
              </span>
            </h2>
          )}
        </div>

        {isOpen &&
          (viewMode === "cards" ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3">
              {items.map(renderProjectCard)}
            </div>
          ) : (
            <div className="rounded-xl border border-border/80 bg-card/60 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border/70 text-[11px] text-muted-foreground">
                    <th className="py-2 px-3 font-medium">Project</th>
                    <th className="py-2 px-2 font-medium">Status</th>
                    <th className="py-2 px-2 font-medium">Active</th>
                    <th className="py-2 px-2 font-medium">Queue</th>
                    <th className="py-2 px-2 font-medium">Auto-run</th>
                    <th className="py-2 px-3 font-medium text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>{items.map(renderProjectTableRow)}</tbody>
              </table>
            </div>
          ))}
      </section>
    );
  };

  return (
    <div
      data-testid="mission-control-view"
      className="h-full flex flex-col bg-background overflow-hidden"
    >
      {/* Top Header Bar */}
      <header className="px-5 py-3 border-b border-border/80 bg-card/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-base font-semibold text-foreground tracking-tight">
            Mission Control
          </h1>
          <div className="inline-flex items-center rounded-lg border border-border/80 bg-muted/40 p-0.5">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "projects"}
              onClick={() => setActiveTab("projects")}
              className={cn(
                "px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                activeTab === "projects"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Projects ({projects.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "task_queue"}
              onClick={() => setActiveTab("task_queue")}
              className={cn(
                "px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer",
                activeTab === "task_queue"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span>Task Queue</span>
              {activeTasksCount > 0 && (
                <span className="px-1.5 py-0 rounded-full bg-primary/15 text-primary text-[10px] font-semibold tabular-nums">
                  {activeTasksCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {globalPaused && (
            <span
              data-testid="mc-global-paused-badge"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-500 text-[11px] font-medium"
            >
              <Pause className="h-3 w-3" />
              Queues Paused
            </span>
          )}
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={loading}
            onClick={() => void loadData()}
            aria-label="Refresh Mission Control"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5 mr-1", loading && "animate-spin")}
            />
            Refresh
          </Button>
          {onOpenCreateProject && (
            <Button
              type="button"
              size="xs"
              onClick={onOpenCreateProject}
            >
              <FolderPlus className="h-3.5 w-3.5 mr-1" />
              New Project
            </Button>
          )}
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="mx-5 mt-3 px-3 py-2 rounded-lg border border-destructive/40 bg-destructive/10 text-destructive text-xs flex items-center justify-between gap-2 shrink-0"
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setError(null)}
            className="p-0.5 rounded hover:bg-destructive/20 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <OverlayScrollArea
        className="flex-1 min-h-0"
        contentClassName="p-5 space-y-5 max-w-7xl mx-auto w-full"
      >
        {/* Top Needs You Strip */}
        {needsYouItems.total > 0 && (
          <section
            data-testid="mc-needs-you-strip"
            aria-label="Needs You"
            className="rounded-xl border border-amber-500/40 bg-amber-500/8 p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-amber-500">
                  Needs You ({needsYouItems.total})
                </h2>
              </div>
              <span className="text-[11px] text-muted-foreground">
                Pending permissions &amp; tasks awaiting review
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {needsYouItems.permissions.map(({ project, perm }) => {
                const isBusy = Boolean(busyIds[`perm:${perm.requestId}`]);
                return (
                  <div
                    key={perm.requestId}
                    data-testid={`mc-needs-you-perm-${perm.requestId}`}
                    className="rounded-lg border border-amber-500/30 bg-card/90 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                        <ShieldAlert className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                        <span className="truncate">{perm.toolName}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {project.name} · Tool permission requested
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => onOpenSession(perm.sessionId, project.id)}
                      >
                        Jump
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        disabled={isBusy}
                        onClick={() => void handleQuickApprovePermission(perm)}
                      >
                        <Check className="h-3 w-3 mr-1" />
                        Quick Approve
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={isBusy}
                        aria-label={`Deny ${perm.toolName}`}
                        onClick={() => void handleQuickDenyPermission(perm)}
                      >
                        <X className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>
                );
              })}

              {needsYouItems.reviews.map((rev) => {
                const isBusy = Boolean(busyIds[`task:${rev.taskId}`]);
                return (
                  <div
                    key={rev.taskId}
                    data-testid={`mc-needs-you-review-${rev.taskId}`}
                    className="rounded-lg border border-amber-500/30 bg-card/90 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                        <FileDiff className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                        <span className="truncate">{rev.title}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {rev.project.name}
                        {rev.worktreeBranch ? ` · ${rev.worktreeBranch}` : ""} ·
                        Needs review
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          if (rev.sessionId) {
                            onOpenSession(rev.sessionId, rev.project.id);
                          } else {
                            setActiveTab("task_queue");
                            setTaskStatusFilter("needs_review");
                            setTaskProjectFilter(rev.project.id);
                          }
                        }}
                      >
                        Jump
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        disabled={isBusy}
                        onClick={() => void handleApproveTask(rev.taskId, false)}
                      >
                        <Check className="h-3 w-3 mr-1" />
                        Quick Approve
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {activeTab === "projects" ? (
          projects.length === 0 ? (
            /* Clean First-Run Empty State with Quick Launch Cards */
            <div className="py-8 flex flex-col items-center justify-center space-y-6">
              <div className="text-center space-y-1.5 max-w-md">
                <h2 className="text-lg font-semibold text-foreground">
                  Welcome to Helix Mission Control
                </h2>
                <p className="text-xs text-muted-foreground">
                  Create a project to monitor active agents, task queues, and
                  reviews from one place, or jump right into a chat.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-3xl">
                <button
                  type="button"
                  disabled={isCreatingSession}
                  onClick={onCreateStandaloneSession}
                  className="group text-left items-stretch rounded-xl border border-border/80 bg-card/40 hover:bg-card/80 hover:border-primary/40 p-4 transition-all flex flex-col gap-3 cursor-pointer disabled:opacity-60 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                >
                  <div className="w-full flex items-center justify-between gap-2">
                    <div className="h-8 w-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
                      <MessageSquarePlus className="h-4 w-4" />
                    </div>
                    <kbd className="hidden sm:inline-block text-[10px] font-mono text-muted-foreground/80 px-1.5 py-0.5 rounded bg-muted/60 shrink-0">
                      Ctrl+N
                    </kbd>
                  </div>
                  <div className="w-full text-left">
                    <div className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
                      New Quick Chat
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                      Chat one-on-one with{" "}
                      {defaultAgent?.name ?? "your default agent"} in a focused
                      single pane.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={isCreatingSession}
                  onClick={onStartTeamworkSession}
                  className="group text-left items-stretch rounded-xl border border-border/80 bg-card/40 hover:bg-card/80 hover:border-violet-500/40 p-4 transition-all flex flex-col gap-3 cursor-pointer disabled:opacity-60 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/60"
                >
                  <div className="w-full flex items-center justify-between gap-2">
                    <div className="h-8 w-8 rounded-lg bg-violet-500/15 text-violet-400 flex items-center justify-center shrink-0">
                      <Users className="h-4 w-4" />
                    </div>
                    <kbd className="hidden sm:inline-block text-[10px] font-mono text-muted-foreground/80 px-1.5 py-0.5 rounded bg-muted/60 shrink-0">
                      Ctrl+Shift+N
                    </kbd>
                  </div>
                  <div className="w-full text-left">
                    <div className="text-sm font-semibold text-foreground group-hover:text-violet-400 transition-colors">
                      Orchestrate a Team
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                      Break work into tasks and run a multi-agent team in
                      parallel.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={onOpenCommandPalette}
                  className="group text-left items-stretch rounded-xl border border-border/80 bg-card/40 hover:bg-card/80 hover:border-emerald-500/40 p-4 transition-all flex flex-col gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
                >
                  <div className="w-full flex items-center justify-between gap-2">
                    <div className="h-8 w-8 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                      <FolderKanban className="h-4 w-4" />
                    </div>
                    <kbd className="hidden sm:inline-block text-[10px] font-mono text-muted-foreground/80 px-1.5 py-0.5 rounded bg-muted/60 shrink-0">
                      Ctrl+K
                    </kbd>
                  </div>
                  <div className="w-full text-left">
                    <div className="text-sm font-semibold text-foreground group-hover:text-emerald-400 transition-colors">
                      Workspace &amp; Projects
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                      Jump to a project, switch chats, or run commands from
                      anywhere.
                    </p>
                  </div>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
                {onOpenAgents && (
                  <button
                    type="button"
                    onClick={onOpenAgents}
                    className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-border/70 bg-card/40 hover:bg-accent/60 hover:text-foreground transition-colors cursor-pointer"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    <span>
                      {defaultAgent?.name ?? "Agent"} ready ·{" "}
                      {agentConnections.length}{" "}
                      {agentConnections.length === 1 ? "agent" : "agents"}{" "}
                      configured · {activeBackendLabel}
                    </span>
                  </button>
                )}
                {onOpenBackends && (
                  <button
                    type="button"
                    onClick={onOpenBackends}
                    className="hover:text-foreground transition-colors cursor-pointer"
                  >
                    Manage servers
                  </button>
                )}
                {onOpenPullRequests && (
                  <button
                    type="button"
                    onClick={onOpenPullRequests}
                    className="inline-flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer"
                  >
                    <GitPullRequest className="h-3.5 w-3.5" />
                    Pull Requests
                  </button>
                )}
              </div>
            </div>
          ) : (
            /* Projects Sub-Tab */
            <div className="space-y-5">
              {/* Filter & View Mode Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter projects..."
                    aria-label="Filter projects"
                    className="h-7 w-48 text-xs"
                  />
                  <div className="w-40">
                    <SearchableConfigSelect
                      ariaLabel="Filter by group"
                      optionName="Group"
                      choices={groupChoices}
                      value={groupFilter}
                      onChange={setGroupFilter}
                      variant="compact"
                    />
                  </div>
                </div>

                <div className="inline-flex items-center rounded-md border border-border/80 bg-muted/40 p-0.5">
                  <button
                    type="button"
                    aria-label="Cards view"
                    aria-pressed={viewMode === "cards"}
                    onClick={() => setViewMode("cards")}
                    className={cn(
                      "px-2 py-1 rounded text-xs inline-flex items-center gap-1 transition-colors cursor-pointer",
                      viewMode === "cards"
                        ? "bg-background text-foreground shadow-xs font-medium"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    Cards
                  </button>
                  <button
                    type="button"
                    aria-label="Table view"
                    aria-pressed={viewMode === "table"}
                    onClick={() => setViewMode("table")}
                    className={cn(
                      "px-2 py-1 rounded text-xs inline-flex items-center gap-1 transition-colors cursor-pointer",
                      viewMode === "table"
                        ? "bg-background text-foreground shadow-xs font-medium"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Table2 className="h-3.5 w-3.5" />
                    Table
                  </button>
                </div>
              </div>

              {filteredProjectSections.totalFiltered === 0 ? (
                <div className="py-12 text-center text-xs text-muted-foreground">
                  No projects match the current filter.
                </div>
              ) : (
                <div className="space-y-6">
                  {renderProjectSection(
                    "needs-attention",
                    "Needs Attention",
                    filteredProjectSections.needsAttention,
                    "text-amber-500",
                  )}
                  {renderProjectSection(
                    "busy",
                    "Busy",
                    filteredProjectSections.busy,
                    "text-primary",
                  )}
                  {renderProjectSection(
                    "idle",
                    "Idle",
                    filteredProjectSections.idle,
                    "text-emerald-500",
                  )}
                  {renderProjectSection(
                    "paused-archived",
                    "Paused / Archived",
                    filteredProjectSections.pausedOrArchived,
                    "text-muted-foreground",
                    true,
                  )}
                </div>
              )}
            </div>
          )
        ) : (
          /* Sub-Tab 2: Cross-Project Task Queue */
          <div data-testid="mc-task-queue-tab" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "active", label: "Active" },
                    { id: "needs_review", label: "Needs Review" },
                    { id: "running", label: "Running" },
                    { id: "queued", label: "Queued" },
                    { id: "all", label: "All" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={taskStatusFilter === opt.id}
                    onClick={() => setTaskStatusFilter(opt.id)}
                    className={cn(
                      "px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                      taskStatusFilter === opt.id
                        ? "bg-primary/15 text-primary"
                        : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
                <div className="w-44 ml-1">
                  <SearchableConfigSelect
                    ariaLabel="Filter tasks by project"
                    optionName="Project"
                    choices={taskProjectChoices}
                    value={taskProjectFilter}
                    onChange={setTaskProjectFilter}
                    variant="compact"
                  />
                </div>
              </div>

              <Button
                type="button"
                size="xs"
                variant={globalPaused ? "default" : "outline"}
                disabled={Boolean(busyIds["global-pause"])}
                onClick={() => void handleToggleGlobalPause()}
              >
                {globalPaused ? (
                  <>
                    <Play className="h-3.5 w-3.5 mr-1" />
                    Resume All Queues
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5 mr-1" />
                    Pause All Queues
                  </>
                )}
              </Button>
            </div>

            {filteredTasks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border/80 p-10 text-center space-y-1.5">
                <List className="h-6 w-6 text-muted-foreground mx-auto opacity-60" />
                <p className="text-xs font-medium text-foreground">
                  No tasks in this view
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Use Quick Enqueue on any project card to add background tasks.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredTasks.map((task) => {
                  const isBusy = Boolean(busyIds[`task:${task.id}`]);
                  const isDiffOpen = expandedDiffTaskId === task.id;
                  const diffDetail = diffByTaskId[task.id];
                  const isLoadingDiff = loadingDiffTaskId === task.id;
                  const proj = projectById.get(task.projectId);

                  return (
                    <div
                      key={task.id}
                      data-testid={`mc-task-item-${task.id}`}
                      className="rounded-xl border border-border/80 bg-card/70 p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                "px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide",
                                task.status === "needs_review"
                                  ? "bg-amber-500/15 text-amber-500"
                                  : task.status === "running"
                                    ? "bg-primary/15 text-primary"
                                    : task.status === "queued"
                                      ? "bg-muted text-muted-foreground"
                                      : task.status === "done"
                                        ? "bg-emerald-500/15 text-emerald-500"
                                        : "bg-destructive/15 text-destructive",
                              )}
                            >
                              {task.status.replace("_", " ")}
                            </span>
                            <button
                              type="button"
                              onClick={() => onOpenProject(task.projectId)}
                              className="px-1.5 py-0.5 rounded bg-muted/60 hover:bg-accent text-[10px] font-medium text-foreground cursor-pointer"
                            >
                              {task.projectName || proj?.name || task.projectId}
                            </button>
                            <span className="text-xs font-semibold text-foreground truncate">
                              {task.title}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                            {task.worktreeBranch && (
                              <span className="inline-flex items-center gap-1 font-mono text-[10px]">
                                <GitBranch className="h-3 w-3" />
                                {task.worktreeBranch}
                              </span>
                            )}
                            {task.executionMode === "teamwork" && (
                              <span className="inline-flex items-center gap-1 text-violet-400">
                                <Users className="h-3 w-3" />
                                Teamwork
                              </span>
                            )}
                            {task.error && (
                              <span className="text-destructive truncate max-w-md">
                                {task.error}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {task.sessionId && (
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              onClick={() =>
                                onOpenSession(task.sessionId!, task.projectId)
                              }
                            >
                              <Bot className="h-3 w-3 mr-1" />
                              Session
                            </Button>
                          )}
                          {task.status === "needs_review" && (
                            <>
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                onClick={() => void handleToggleDiff(task.id)}
                              >
                                <FileDiff className="h-3 w-3 mr-1" />
                                {isDiffOpen ? "Hide Diff" : "Review Diff"}
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleApproveTask(task.id, false)
                                }
                              >
                                <CheckCircle2 className="h-3 w-3 mr-1" />
                                Approve
                              </Button>
                              {task.worktreeBranch && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="secondary"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleApproveTask(task.id, true)
                                  }
                                >
                                  <GitMerge className="h-3 w-3 mr-1" />
                                  Approve &amp; Merge
                                </Button>
                              )}
                            </>
                          )}
                          {(task.status === "queued" ||
                            task.status === "running") && (
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              disabled={isBusy}
                              onClick={() => void handleCancelTask(task.id)}
                            >
                              <XCircle className="h-3.5 w-3.5 text-muted-foreground" />
                            </Button>
                          )}
                          {(task.status === "failed" ||
                            task.status === "cancelled") && (
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => void handleRetryTask(task.id)}
                            >
                              <RotateCcw className="h-3 w-3 mr-1" />
                              Retry
                            </Button>
                          )}
                        </div>
                      </div>

                      {/* Inline Needs Review Diff Viewer */}
                      {isDiffOpen && (
                        <div
                          data-testid={`mc-task-diff-${task.id}`}
                          className="mt-2 rounded-lg border border-border bg-background/80 p-3 space-y-2 text-xs"
                        >
                          {isLoadingDiff ? (
                            <div className="flex items-center gap-2 text-muted-foreground py-2">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              <span>Loading diff…</span>
                            </div>
                          ) : diffDetail ? (
                            <>
                              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                                <span>
                                  {diffDetail.summary.filesChanged} files
                                  changed (
                                  <span className="text-emerald-500">
                                    +{diffDetail.summary.insertions}
                                  </span>{" "}
                                  /{" "}
                                  <span className="text-destructive">
                                    -{diffDetail.summary.deletions}
                                  </span>
                                  )
                                </span>
                                {diffDetail.branch && (
                                  <span className="font-mono">
                                    {diffDetail.branch}
                                  </span>
                                )}
                              </div>
                              {diffDetail.files.length === 0 ? (
                                <p className="text-[11px] text-muted-foreground">
                                  No file changes recorded.
                                </p>
                              ) : (
                                <div className="space-y-2 max-h-72 overflow-y-auto">
                                  {diffDetail.files.map((f) => (
                                    <div
                                      key={f.path}
                                      className="rounded border border-border/70 overflow-hidden"
                                    >
                                      <div className="px-2.5 py-1 bg-muted/50 flex items-center justify-between text-[11px] font-mono">
                                        <span className="truncate">
                                          {f.path}
                                        </span>
                                        <span className="shrink-0">
                                          <span className="text-emerald-500">
                                            +{f.insertions}
                                          </span>{" "}
                                          <span className="text-destructive">
                                            -{f.deletions}
                                          </span>
                                        </span>
                                      </div>
                                      {f.patch && (
                                        <pre className="p-2 text-[11px] font-mono overflow-x-auto bg-background text-foreground/90 whitespace-pre">
                                          {f.patch}
                                        </pre>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </>
                          ) : (
                            <p className="text-[11px] text-muted-foreground">
                              Unable to load diff.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </OverlayScrollArea>
    </div>
  );
}
