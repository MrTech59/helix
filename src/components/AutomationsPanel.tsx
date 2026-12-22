import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Bot,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  createAutomation,
  deleteAutomation,
  listAgentConnections,
  listAutomationRuns,
  listAutomations,
  listProjects,
  listTeamPresets,
  listWorkerNodes,
  previewCronSchedule,
  toggleAutomationEnabled,
  triggerAutomationNow,
  updateAutomation,
} from "../api";
import { backendListen } from "../backend";
import type {
  AgentConnection,
  Automation,
  AutomationExecutionMode,
  AutomationRun,
  CronPreviewResult,
  Project,
  TeamPreset,
  WorkerNode,
} from "../types";
import SearchableConfigSelect from "./SearchableConfigSelect";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { cn } from "../lib/utils";

type CronBuilderMode = "interval" | "hourly" | "daily" | "weekly" | "monthly" | "custom";

const COMMON_TIMEZONES = [
  "UTC",
  "Local",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Africa/Johannesburg",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

const WEEKDAYS = [
  { value: 0, label: "Sun" },
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
];

const TEMPLATE_VARIABLES = [
  { token: "{{date}}", label: "Date (YYYY-MM-DD)" },
  { token: "{{time}}", label: "Time (HH:MM)" },
  { token: "{{project}}", label: "Project Name" },
  { token: "{{automation}}", label: "Automation Name" },
];

function buildCronFromVisual(
  mode: CronBuilderMode,
  intervalMinutes: number,
  minute: number,
  hour: number,
  weekdays: number[],
  dayOfMonth: number,
  customCron: string,
): string {
  const m = Math.max(0, Math.min(59, minute));
  const h = Math.max(0, Math.min(23, hour));
  const dom = Math.max(1, Math.min(31, dayOfMonth));
  switch (mode) {
    case "interval":
      return `*/${Math.max(1, Math.min(59, intervalMinutes))} * * * *`;
    case "hourly":
      return `${m} * * * *`;
    case "daily":
      return `${m} ${h} * * *`;
    case "weekly": {
      const sorted = Array.from(new Set(weekdays)).sort((a, b) => a - b);
      const dow = sorted.length > 0 ? sorted.join(",") : "1";
      return `${m} ${h} * * ${dow}`;
    }
    case "monthly":
      return `${m} ${h} ${dom} * *`;
    case "custom":
      return customCron;
  }
}

function detectBuilderState(expr: string): {
  mode: CronBuilderMode;
  intervalMinutes: number;
  minute: number;
  hour: number;
  weekdays: number[];
  dayOfMonth: number;
} {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) {
    return {
      mode: "custom",
      intervalMinutes: 15,
      minute: 0,
      hour: 9,
      weekdays: [1, 2, 3, 4, 5],
      dayOfMonth: 1,
    };
  }
  const [minP, hrP, domP, monP, dowP] = parts;
  if (
    minP.startsWith("*/") &&
    hrP === "*" &&
    domP === "*" &&
    monP === "*" &&
    dowP === "*"
  ) {
    const step = Number.parseInt(minP.slice(2), 10);
    if (!Number.isNaN(step) && step >= 1 && step <= 59) {
      return {
        mode: "interval",
        intervalMinutes: step,
        minute: 0,
        hour: 9,
        weekdays: [1, 2, 3, 4, 5],
        dayOfMonth: 1,
      };
    }
  }
  const minVal = Number.parseInt(minP, 10);
  const hrVal = Number.parseInt(hrP, 10);
  if (
    !Number.isNaN(minVal) &&
    hrP === "*" &&
    domP === "*" &&
    monP === "*" &&
    dowP === "*"
  ) {
    return {
      mode: "hourly",
      intervalMinutes: 15,
      minute: minVal,
      hour: 9,
      weekdays: [1, 2, 3, 4, 5],
      dayOfMonth: 1,
    };
  }
  if (!Number.isNaN(minVal) && !Number.isNaN(hrVal) && monP === "*") {
    if (domP === "*" && dowP === "*") {
      return {
        mode: "daily",
        intervalMinutes: 15,
        minute: minVal,
        hour: hrVal,
        weekdays: [1, 2, 3, 4, 5],
        dayOfMonth: 1,
      };
    }
    if (domP === "*" && /^[0-6](,[0-6])*$/.test(dowP)) {
      return {
        mode: "weekly",
        intervalMinutes: 15,
        minute: minVal,
        hour: hrVal,
        weekdays: dowP.split(",").map((d) => Number.parseInt(d, 10)),
        dayOfMonth: 1,
      };
    }
    if (dowP === "*" && /^\d+$/.test(domP)) {
      return {
        mode: "monthly",
        intervalMinutes: 15,
        minute: minVal,
        hour: hrVal,
        weekdays: [1, 2, 3, 4, 5],
        dayOfMonth: Number.parseInt(domP, 10),
      };
    }
  }
  return {
    mode: "custom",
    intervalMinutes: 15,
    minute: 0,
    hour: 9,
    weekdays: [1, 2, 3, 4, 5],
    dayOfMonth: 1,
  };
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusBadgeClass(status?: string | null): string {
  switch (status) {
    case "completed":
      return "border-emerald-500/35 bg-emerald-500/10 text-emerald-500";
    case "running":
      return "border-sky-500/35 bg-sky-500/10 text-sky-500";
    case "failed":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    case "cancelled":
      return "border-muted-foreground/30 bg-muted text-muted-foreground";
    default:
      return "border-border bg-muted/40 text-muted-foreground";
  }
}

interface AutomationsPanelProps {
  projectId?: string | null;
  onOpenSession?: (sessionId: string) => void;
}

export default function AutomationsPanel({
  projectId = null,
  onOpenSession,
}: AutomationsPanelProps) {
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [agents, setAgents] = useState<AgentConnection[]>([]);
  const [presets, setPresets] = useState<TeamPreset[]>([]);
  const [workerNodes, setWorkerNodes] = useState<WorkerNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [runningIds, setRunningIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Create / Edit modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState<string>(projectId ?? "");
  const [workingDir, setWorkingDir] = useState("");
  const [executionMode, setExecutionMode] = useState<AutomationExecutionMode>("prompt");
  const [agentConnectionId, setAgentConnectionId] = useState("");
  const [teamPresetId, setTeamPresetId] = useState("");
  const [targetNodeId, setTargetNodeId] = useState("");
  const [useWorktree, setUseWorktree] = useState(false);
  const [permissionPolicy, setPermissionPolicy] = useState("allow-all");
  const [promptTemplate, setPromptTemplate] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [enabled, setEnabled] = useState(true);
  const [notifyOnCompletion, setNotifyOnCompletion] = useState(true);
  const [notifyOnFailure, setNotifyOnFailure] = useState(true);

  // Visual Cron Builder state
  const [builderMode, setBuilderMode] = useState<CronBuilderMode>("daily");
  const [intervalMinutes, setIntervalMinutes] = useState(15);
  const [cronMinute, setCronMinute] = useState(0);
  const [cronHour, setCronHour] = useState(9);
  const [cronWeekdays, setCronWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [cronDom, setCronDom] = useState(1);
  const [customCron, setCustomCron] = useState("0 9 * * *");
  const [cronPreview, setCronPreview] = useState<CronPreviewResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Run History modal state
  const [historyAutomation, setHistoryAutomation] = useState<Automation | null>(null);
  const [runs, setRuns] = useState<AutomationRun[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(false);

  const effectiveCron = useMemo(
    () =>
      buildCronFromVisual(
        builderMode,
        intervalMinutes,
        cronMinute,
        cronHour,
        cronWeekdays,
        cronDom,
        customCron,
      ),
    [builderMode, intervalMinutes, cronMinute, cronHour, cronWeekdays, cronDom, customCron],
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [autos, projs, conns, teamPresets, nodes] = await Promise.all([
        listAutomations(projectId ?? null),
        listProjects().catch(() => [] as Project[]),
        listAgentConnections().catch(() => [] as AgentConnection[]),
        listTeamPresets(projectId ?? null).catch(() => [] as TeamPreset[]),
        listWorkerNodes().catch(() => [] as WorkerNode[]),
      ]);
      setAutomations(autos);
      setProjects(projs);
      setAgents(conns);
      setPresets(teamPresets);
      setWorkerNodes(nodes);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    backendListen("automation-run-updated", () => {
      void loadAll();
      if (historyAutomation) {
        void listAutomationRuns(historyAutomation.id, 50)
          .then(setRuns)
          .catch(() => {});
      }
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      if (unlisten) unlisten();
    };
  }, [loadAll, historyAutomation]);

  useEffect(() => {
    if (!isModalOpen) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      previewCronSchedule(effectiveCron, timezone, 3)
        .then((res) => {
          if (!cancelled) setCronPreview(res);
        })
        .catch(() => {
          if (!cancelled) setCronPreview(null);
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isModalOpen, effectiveCron, timezone]);

  const closeModal = useCallback(() => {
    setIsModalOpen(false);
    setEditingId(null);
    setModalError(null);
  }, []);

  useEffect(() => {
    if (!isModalOpen && !historyAutomation) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        if (historyAutomation) {
          setHistoryAutomation(null);
        } else {
          closeModal();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isModalOpen, historyAutomation, closeModal]);

  const openCreateModal = () => {
    setEditingId(null);
    setName("");
    setDescription("");
    setSelectedProjectId(projectId ?? "");
    setWorkingDir("");
    setExecutionMode("prompt");
    setAgentConnectionId("");
    setTeamPresetId("");
    setTargetNodeId("");
    setUseWorktree(false);
    setPermissionPolicy("allow-all");
    setPromptTemplate("");
    setTimezone("UTC");
    setEnabled(true);
    setNotifyOnCompletion(true);
    setNotifyOnFailure(true);
    setBuilderMode("daily");
    setIntervalMinutes(15);
    setCronMinute(0);
    setCronHour(9);
    setCronWeekdays([1, 2, 3, 4, 5]);
    setCronDom(1);
    setCustomCron("0 9 * * *");
    setModalError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (auto: Automation) => {
    setEditingId(auto.id);
    setName(auto.name);
    setDescription(auto.description || "");
    setSelectedProjectId(auto.projectId || "");
    setWorkingDir(auto.workingDir || "");
    setExecutionMode(auto.executionMode === "teamwork" ? "teamwork" : "prompt");
    setAgentConnectionId(auto.agentConnectionId || "");
    setTeamPresetId(auto.teamPresetId || "");
    setTargetNodeId(auto.targetNodeId || "");
    setUseWorktree(auto.useWorktree);
    setPermissionPolicy(auto.permissionPolicy || "allow-all");
    setPromptTemplate(auto.promptTemplate);
    setTimezone(auto.timezone || "UTC");
    setEnabled(auto.enabled);
    setNotifyOnCompletion(auto.notifyOnCompletion);
    setNotifyOnFailure(auto.notifyOnFailure);
    const detected = detectBuilderState(auto.cronExpression);
    setBuilderMode(detected.mode);
    setIntervalMinutes(detected.intervalMinutes);
    setCronMinute(detected.minute);
    setCronHour(detected.hour);
    setCronWeekdays(detected.weekdays);
    setCronDom(detected.dayOfMonth);
    setCustomCron(auto.cronExpression);
    setModalError(null);
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      setModalError("Please enter an automation name.");
      return;
    }
    if (!promptTemplate.trim()) {
      setModalError("Please enter a prompt template.");
      return;
    }
    if (cronPreview && !cronPreview.valid) {
      setModalError(cronPreview.error || "Invalid cron schedule.");
      return;
    }

    setSaving(true);
    setModalError(null);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        projectId: selectedProjectId || null,
        workingDir: workingDir.trim() || null,
        executionMode,
        agentConnectionId: agentConnectionId || null,
        teamPresetId: teamPresetId || null,
        promptTemplate: promptTemplate.trim(),
        cronExpression: effectiveCron.trim(),
        timezone,
        enabled,
        targetNodeId: targetNodeId || null,
        useWorktree,
        permissionPolicy,
        notifyOnCompletion,
        notifyOnFailure,
      };
      if (editingId) {
        await updateAutomation(editingId, payload);
      } else {
        await createAutomation(payload);
      }
      closeModal();
      await loadAll();
    } catch (err) {
      setModalError(String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (auto: Automation) => {
    try {
      const updated = await toggleAutomationEnabled(auto.id, !auto.enabled);
      setAutomations((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    } catch (err) {
      setError(String(err));
    }
  };

  const handleRunNow = async (auto: Automation) => {
    setRunningIds((prev) => ({ ...prev, [auto.id]: true }));
    setError(null);
    try {
      await triggerAutomationNow(auto.id);
      await loadAll();
    } catch (err) {
      setError(String(err));
    } finally {
      setRunningIds((prev) => ({ ...prev, [auto.id]: false }));
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteAutomation(id);
      setConfirmDeleteId(null);
      await loadAll();
    } catch (err) {
      setError(String(err));
    }
  };

  const openHistoryModal = async (auto: Automation) => {
    setHistoryAutomation(auto);
    setLoadingRuns(true);
    try {
      const list = await listAutomationRuns(auto.id, 50);
      setRuns(list);
    } catch (err) {
      setError(String(err));
      setRuns([]);
    } finally {
      setLoadingRuns(false);
    }
  };

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );
  const agentMap = useMemo(
    () => new Map(agents.map((a) => [a.id, a])),
    [agents],
  );
  const presetMap = useMemo(
    () => new Map(presets.map((p) => [p.id, p])),
    [presets],
  );
  const nodeMap = useMemo(
    () => new Map(workerNodes.map((n) => [n.id, n])),
    [workerNodes],
  );

  const hourOptions = useMemo(
    () =>
      Array.from({ length: 24 }, (_, h) => ({
        value: String(h),
        name: `${String(h).padStart(2, "0")}:00`,
      })),
    [],
  );

  const minuteOptions = useMemo(
    () =>
      Array.from({ length: 12 }, (_, idx) => {
        const m = idx * 5;
        return { value: String(m), name: `:${String(m).padStart(2, "0")}` };
      }),
    [],
  );

  const intervalOptions = [
    { value: "5", name: "Every 5 minutes" },
    { value: "10", name: "Every 10 minutes" },
    { value: "15", name: "Every 15 minutes" },
    { value: "30", name: "Every 30 minutes" },
  ];

  const domOptions = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => ({
        value: String(i + 1),
        name: `Day ${i + 1}`,
      })),
    [],
  );

  const timezoneOptions = useMemo(() => {
    const list = COMMON_TIMEZONES.includes(timezone)
      ? COMMON_TIMEZONES
      : [timezone, ...COMMON_TIMEZONES];
    return list.map((tz) => ({ value: tz, name: tz }));
  }, [timezone]);

  const projectOptions = useMemo(
    () => [
      { value: "", name: "Workspace / Global (no project)" },
      ...projects.map((p) => ({
        value: p.id,
        name: p.name,
        description: p.working_dir || undefined,
      })),
    ],
    [projects],
  );

  const agentOptions = useMemo(
    () => [
      { value: "", name: "Default Agent" },
      ...agents.map((a) => ({ value: a.id, name: a.name })),
    ],
    [agents],
  );

  const presetOptions = useMemo(
    () => [
      { value: "", name: "Auto-select Teamwork roles" },
      ...presets.map((p) => ({
        value: p.id,
        name: p.name,
        description: p.description || undefined,
      })),
    ],
    [presets],
  );

  const workerOptions = useMemo(
    () => [
      { value: "", name: "Local machine" },
      ...workerNodes
        .filter((n) => n.enabled)
        .map((n) => ({
          value: n.id,
          name: n.name,
          description: `${n.kind} · ${n.url || "local"}`,
        })),
    ],
    [workerNodes],
  );

  const permissionOptions = [
    { value: "allow-all", name: "Allow All (unattended)" },
    { value: "read-only", name: "Read-Only" },
    { value: "deny-all", name: "Deny All tools" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-primary" />
            Scheduled Automations
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Run recurring prompts or Teamwork presets on a cron schedule in the desktop app or headless{" "}
            <code className="text-[11px]">helix-server</code>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadAll()}
            disabled={loading}
          >
            <RefreshCw className={cn("h-3.5 w-3.5 mr-1.5", loading && "animate-spin")} />
            Refresh
          </Button>
          <Button type="button" size="sm" onClick={openCreateModal}>
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            Add Automation
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
        </div>
      )}

      {loading && automations.length === 0 ? (
        <div className="rounded-lg border border-border bg-card/50 p-6 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading automations…
        </div>
      ) : automations.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-8 text-center space-y-2">
          <CalendarClock className="h-8 w-8 text-muted-foreground/60 mx-auto" />
          <p className="text-sm font-medium text-foreground">No scheduled automations yet</p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Create a cron automation to run nightly test audits, dependency checks, PR summaries,
            or recurring Teamwork missions automatically.
          </p>
          <div className="pt-1">
            <Button type="button" size="sm" onClick={openCreateModal}>
              <Plus className="h-3.5 w-3.5 mr-1.5" />
              Create First Automation
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {automations.map((auto) => {
            const proj = auto.projectId ? projectMap.get(auto.projectId) : null;
            const agent = auto.agentConnectionId
              ? agentMap.get(auto.agentConnectionId)
              : null;
            const preset = auto.teamPresetId ? presetMap.get(auto.teamPresetId) : null;
            const node = auto.targetNodeId ? nodeMap.get(auto.targetNodeId) : null;
            const isTriggering = Boolean(runningIds[auto.id]);

            return (
              <div
                key={auto.id}
                className={cn(
                  "rounded-lg border border-border bg-card p-3.5 transition-colors",
                  !auto.enabled && "opacity-70",
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={auto.enabled}
                        aria-label={`Toggle ${auto.name}`}
                        onClick={() => void handleToggleEnabled(auto)}
                        className={cn(
                          "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors",
                          auto.enabled
                            ? "border-primary bg-primary"
                            : "border-border bg-muted",
                        )}
                      >
                        <span
                          className={cn(
                            "pointer-events-none block h-3.5 w-3.5 rounded-full bg-background shadow-sm transition-transform",
                            auto.enabled ? "translate-x-4" : "translate-x-0.5",
                          )}
                        />
                      </button>
                      <span className="text-sm font-medium text-foreground truncate">
                        {auto.name}
                      </span>
                      <Badge
                        variant="outline"
                        className="text-[10px] font-mono px-1.5 py-0"
                      >
                        <Clock className="h-3 w-3 mr-1" />
                        {auto.cronExpression} ({auto.timezone})
                      </Badge>
                      {auto.lastStatus && (
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-[10px] capitalize px-1.5 py-0",
                            statusBadgeClass(auto.lastStatus),
                          )}
                        >
                          {auto.lastStatus}
                        </Badge>
                      )}
                    </div>

                    {auto.description && (
                      <p className="text-xs text-muted-foreground">{auto.description}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      {proj && (
                        <span className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5">
                          Project: {proj.name}
                        </span>
                      )}
                      {auto.executionMode === "teamwork" ? (
                        <span className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5">
                          <Users className="h-3 w-3" />
                          Teamwork{preset ? `: ${preset.name}` : ""}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5">
                          <Bot className="h-3 w-3" />
                          {agent ? agent.name : "Default Agent"}
                        </span>
                      )}
                      {node && (
                        <span className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5">
                          <Server className="h-3 w-3" />
                          Worker: {node.name}
                        </span>
                      )}
                      <span>Next: {auto.enabled ? formatDateTime(auto.nextRunAt) : "Paused"}</span>
                      {auto.lastRunAt && <span>Last: {formatDateTime(auto.lastRunAt)}</span>}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isTriggering}
                      onClick={() => void handleRunNow(auto)}
                      title="Run now"
                    >
                      {isTriggering ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                      ) : (
                        <Play className="h-3.5 w-3.5 mr-1" />
                      )}
                      Run Now
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void openHistoryModal(auto)}
                      title="View run history"
                    >
                      <History className="h-3.5 w-3.5 mr-1" />
                      History
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={() => openEditModal(auto)}
                      aria-label={`Edit ${auto.name}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    {confirmDeleteId === auto.id ? (
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() => void handleDelete(auto.id)}
                        >
                          Delete
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        onClick={() => setConfirmDeleteId(auto.id)}
                        aria-label={`Delete ${auto.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Automation Modal (portaled at z-[60], below z-[100] SearchableConfigSelect) */}
      {isModalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) closeModal();
            }}
          >
            <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-border bg-background shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
                <div>
                  <h4 className="text-sm font-semibold text-foreground">
                    {editingId ? "Edit Automation" : "New Scheduled Automation"}
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Configure a cron schedule, execution target, and prompt template.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  onClick={closeModal}
                  aria-label="Close modal"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                {modalError && (
                  <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    {modalError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-foreground">Name *</label>
                    <Input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Nightly Test Suite Audit"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-foreground">Description</label>
                    <Input
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Optional summary"
                    />
                  </div>
                </div>

                {/* Visual Cron Schedule Builder */}
                <div className="rounded-lg border border-border bg-card/50 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-foreground">
                      Schedule Builder
                    </label>
                    <span className="text-[11px] font-mono text-muted-foreground">
                      {effectiveCron}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: "interval", label: "Every N min" },
                        { id: "hourly", label: "Hourly" },
                        { id: "daily", label: "Daily" },
                        { id: "weekly", label: "Weekly" },
                        { id: "monthly", label: "Monthly" },
                        { id: "custom", label: "Custom Cron" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setBuilderMode(m.id);
                          if (m.id === "custom") {
                            setCustomCron(effectiveCron);
                          }
                        }}
                        className={cn(
                          "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                          builderMode === m.id
                            ? "border-primary bg-primary/15 text-primary"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {builderMode === "interval" && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-muted-foreground">Interval</label>
                        <SearchableConfigSelect
                          value={String(intervalMinutes)}
                          choices={intervalOptions}
                          optionName="Interval"
                          onChange={(v) => setIntervalMinutes(Number.parseInt(v, 10) || 15)}
                          ariaLabel="Interval minutes"
                        />
                      </div>
                    )}

                    {(builderMode === "daily" ||
                      builderMode === "weekly" ||
                      builderMode === "monthly") && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-muted-foreground">Hour</label>
                        <SearchableConfigSelect
                          value={String(cronHour)}
                          choices={hourOptions}
                          optionName="Hour"
                          onChange={(v) => setCronHour(Number.parseInt(v, 10) || 0)}
                          ariaLabel="Schedule hour"
                        />
                      </div>
                    )}

                    {(builderMode === "hourly" ||
                      builderMode === "daily" ||
                      builderMode === "weekly" ||
                      builderMode === "monthly") && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-muted-foreground">Minute</label>
                        <SearchableConfigSelect
                          value={String(cronMinute)}
                          choices={minuteOptions}
                          optionName="Minute"
                          onChange={(v) => setCronMinute(Number.parseInt(v, 10) || 0)}
                          ariaLabel="Schedule minute"
                        />
                      </div>
                    )}

                    {builderMode === "monthly" && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-muted-foreground">Day of Month</label>
                        <SearchableConfigSelect
                          value={String(cronDom)}
                          choices={domOptions}
                          optionName="Day of Month"
                          onChange={(v) => setCronDom(Number.parseInt(v, 10) || 1)}
                          ariaLabel="Day of month"
                        />
                      </div>
                    )}

                    {builderMode === "custom" && (
                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-[11px] text-muted-foreground">
                          5-Field Cron Expression (min hour dom mon dow)
                        </label>
                        <Input
                          value={customCron}
                          onChange={(e) => setCustomCron(e.target.value)}
                          placeholder="0 9 * * 1-5"
                          className="font-mono text-xs"
                        />
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="text-[11px] text-muted-foreground">Timezone</label>
                      <SearchableConfigSelect
                        value={timezone}
                        choices={timezoneOptions}
                        optionName="Timezone"
                        onChange={setTimezone}
                        ariaLabel="Timezone"
                      />
                    </div>
                  </div>

                  {builderMode === "weekly" && (
                    <div className="space-y-1">
                      <label className="text-[11px] text-muted-foreground">Days of Week</label>
                      <div className="flex flex-wrap gap-1.5">
                        {WEEKDAYS.map((day) => {
                          const active = cronWeekdays.includes(day.value);
                          return (
                            <button
                              key={day.value}
                              type="button"
                              onClick={() =>
                                setCronWeekdays((prev) =>
                                  prev.includes(day.value)
                                    ? prev.length > 1
                                      ? prev.filter((d) => d !== day.value)
                                      : prev
                                    : [...prev, day.value],
                                )
                              }
                              className={cn(
                                "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                                active
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-background text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {day.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {cronPreview && (
                    <div
                      className={cn(
                        "rounded-md px-2.5 py-2 text-[11px]",
                        cronPreview.valid
                          ? "bg-muted/50 text-muted-foreground"
                          : "bg-destructive/10 text-destructive",
                      )}
                    >
                      {cronPreview.valid ? (
                        <div className="space-y-1">
                          <div className="font-medium text-foreground">
                            {cronPreview.description} ({timezone})
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {cronPreview.nextRuns.map((iso) => (
                              <span
                                key={iso}
                                className="rounded bg-background px-1.5 py-0.5 border border-border"
                              >
                                {formatDateTime(iso)}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <span>{cronPreview.error || "Invalid cron expression"}</span>
                      )}
                    </div>
                  )}
                </div>

                {/* Target Project & Execution Mode */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-foreground">Project</label>
                    <SearchableConfigSelect
                      value={selectedProjectId}
                      choices={projectOptions}
                      optionName="Project"
                      onChange={setSelectedProjectId}
                      ariaLabel="Target project"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-foreground">
                      Working Directory Override
                    </label>
                    <Input
                      value={workingDir}
                      onChange={(e) => setWorkingDir(e.target.value)}
                      placeholder="Optional (defaults to project directory)"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-foreground">Execution Mode</label>
                    <SearchableConfigSelect
                      value={executionMode}
                      choices={[
                        { value: "prompt", name: "Single Agent Prompt" },
                        { value: "teamwork", name: "Teamwork Mission Preset" },
                      ]}
                      optionName="Execution Mode"
                      onChange={(v) =>
                        setExecutionMode(v === "teamwork" ? "teamwork" : "prompt")
                      }
                      ariaLabel="Execution mode"
                    />
                  </div>

                  {executionMode === "prompt" ? (
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-foreground">Agent</label>
                      <SearchableConfigSelect
                        value={agentConnectionId}
                        choices={agentOptions}
                        optionName="Agent"
                        onChange={setAgentConnectionId}
                        ariaLabel="Agent"
                      />
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-foreground">
                        Teamwork Preset
                      </label>
                      <SearchableConfigSelect
                        value={teamPresetId}
                        choices={presetOptions}
                        optionName="Teamwork Preset"
                        onChange={setTeamPresetId}
                        ariaLabel="Teamwork preset"
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-foreground">
                      Remote Worker Target
                    </label>
                    <SearchableConfigSelect
                      value={targetNodeId}
                      choices={workerOptions}
                      optionName="Remote Worker"
                      onChange={setTargetNodeId}
                      ariaLabel="Remote worker target"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-foreground">
                      Permission Policy
                    </label>
                    <SearchableConfigSelect
                      value={permissionPolicy}
                      choices={permissionOptions}
                      optionName="Permission Policy"
                      onChange={setPermissionPolicy}
                      ariaLabel="Permission policy"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-medium text-foreground">
                      Prompt Template *
                    </label>
                    <div className="flex flex-wrap gap-1">
                      {TEMPLATE_VARIABLES.map((v) => (
                        <button
                          key={v.token}
                          type="button"
                          onClick={() =>
                            setPromptTemplate((prev) =>
                              prev ? `${prev} ${v.token}` : v.token,
                            )
                          }
                          className="rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground hover:text-foreground"
                          title={v.label}
                        >
                          {v.token}
                        </button>
                      ))}
                    </div>
                  </div>
                  <Textarea
                    rows={4}
                    value={promptTemplate}
                    onChange={(e) => setPromptTemplate(e.target.value)}
                    placeholder="Run tests for {{project}} on {{date}}, summarize any failures, and propose fixes."
                  />
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-foreground">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useWorktree}
                      onChange={(e) => setUseWorktree(e.target.checked)}
                    />
                    Run in isolated git worktree
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifyOnCompletion}
                      onChange={(e) => setNotifyOnCompletion(e.target.checked)}
                    />
                    Notify on completion
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifyOnFailure}
                      onChange={(e) => setNotifyOnFailure(e.target.checked)}
                    />
                    Notify on failure
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
                <Button type="button" variant="outline" size="sm" onClick={closeModal}>
                  Cancel
                </Button>
                <Button type="button" size="sm" onClick={() => void handleSave()} disabled={saving}>
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}
                  {editingId ? "Save Changes" : "Create Automation"}
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Run History Modal (portaled at z-[60]) */}
      {historyAutomation &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setHistoryAutomation(null);
            }}
          >
            <div className="w-full max-w-2xl max-h-[82vh] flex flex-col rounded-xl border border-border bg-background shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
                <div>
                  <h4 className="text-sm font-semibold text-foreground">
                    Run History — {historyAutomation.name}
                  </h4>
                  <p className="text-xs text-muted-foreground font-mono">
                    {historyAutomation.cronExpression} ({historyAutomation.timezone})
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setHistoryAutomation(null)}
                  aria-label="Close history modal"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
                {loadingRuns ? (
                  <div className="py-8 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading run history…
                  </div>
                ) : runs.length === 0 ? (
                  <div className="py-8 text-center text-xs text-muted-foreground">
                    No runs recorded yet. Click &ldquo;Run Now&rdquo; to trigger an immediate run.
                  </div>
                ) : (
                  runs.map((run) => (
                    <div
                      key={run.id}
                      className="rounded-lg border border-border bg-card p-3 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {run.status === "completed" ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                          ) : run.status === "failed" ? (
                            <XCircle className="h-3.5 w-3.5 text-destructive" />
                          ) : (
                            <Loader2 className="h-3.5 w-3.5 text-sky-500 animate-spin" />
                          )}
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-[10px] capitalize px-1.5 py-0",
                              statusBadgeClass(run.status),
                            )}
                          >
                            {run.status}
                          </Badge>
                          <Badge variant="outline" className="text-[10px] capitalize px-1.5 py-0">
                            {run.trigger}
                          </Badge>
                          <span className="text-[11px] text-muted-foreground">
                            {formatDateTime(run.startedAt)}
                          </span>
                        </div>
                        {run.sessionId && onOpenSession && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => {
                              setHistoryAutomation(null);
                              onOpenSession(run.sessionId!);
                            }}
                          >
                            <ExternalLink className="h-3 w-3 mr-1" />
                            Open Session
                          </Button>
                        )}
                      </div>
                      {run.outputSummary && (
                        <p className="text-xs text-foreground whitespace-pre-wrap">
                          {run.outputSummary}
                        </p>
                      )}
                      {run.error && (
                        <p className="text-xs text-destructive whitespace-pre-wrap">{run.error}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
