import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Code2,
  Compass,
  Minus,
  Plus,
  Save,
  ScanSearch,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type {
  AgentConnection,
  ConfigOptionChoice,
  SessionConfigOption,
  TeamPreset,
  TeamPresetInput,
  TeamRoleConfig,
} from "../../types";
import { probeAgentConfigOptions } from "../../api";
import { resolveConfigOptionForCommand } from "../../utils/slashCommands";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import type { TeamworkDraftConfig } from "./TeamworkComposerControl";

const EMPTY_CONFIG_OPTIONS: SessionConfigOption[] = [];

const FALLBACK_THINKING_LEVELS: ConfigOptionChoice[] = [
  { value: "low", name: "Low" },
  { value: "medium", name: "Medium" },
  { value: "high", name: "High" },
];

interface RoleVisualMeta {
  Icon: typeof Compass;
  dotClass: string;
  dotColorClass: string;
  iconBgClass: string;
  activeCardClass: string;
  activePillClass: string;
}

export function getRoleVisualMeta(roleKey: string): RoleVisualMeta {
  switch (roleKey.toLowerCase()) {
    case "planner":
      return {
        Icon: Compass,
        dotClass: "bg-violet-500 ring-violet-500/25",
        dotColorClass: "bg-violet-500",
        iconBgClass: "bg-violet-500/15 text-violet-400 border-violet-500/30",
        activeCardClass: "border-violet-500/50 bg-violet-500/5",
        activePillClass: "border-violet-500/60 bg-violet-500/15 text-violet-300",
      };
    case "implementer":
      return {
        Icon: Code2,
        dotClass: "bg-sky-500 ring-sky-500/25",
        dotColorClass: "bg-sky-500",
        iconBgClass: "bg-sky-500/15 text-sky-400 border-sky-500/30",
        activeCardClass: "border-sky-500/50 bg-sky-500/5",
        activePillClass: "border-sky-500/60 bg-sky-500/15 text-sky-300",
      };
    case "tester":
      return {
        Icon: ShieldCheck,
        dotClass: "bg-emerald-500 ring-emerald-500/25",
        dotColorClass: "bg-emerald-500",
        iconBgClass: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
        activeCardClass: "border-emerald-500/50 bg-emerald-500/5",
        activePillClass: "border-emerald-500/60 bg-emerald-500/15 text-emerald-300",
      };
    case "reviewer":
      return {
        Icon: ScanSearch,
        dotClass: "bg-amber-500 ring-amber-500/25",
        dotColorClass: "bg-amber-500",
        iconBgClass: "bg-amber-500/15 text-amber-400 border-amber-500/30",
        activeCardClass: "border-amber-500/50 bg-amber-500/5",
        activePillClass: "border-amber-500/60 bg-amber-500/15 text-amber-300",
      };
    default:
      return {
        Icon: Bot,
        dotClass: "bg-primary ring-primary/25",
        dotColorClass: "bg-primary",
        iconBgClass: "bg-primary/15 text-primary border-primary/30",
        activeCardClass: "border-primary/50 bg-primary/5",
        activePillClass: "border-primary/60 bg-primary/15 text-primary",
      };
  }
}

interface TeamworkSetupPanelProps {
  config: TeamworkDraftConfig;
  onChangeConfig: (next: TeamworkDraftConfig) => void;
  presets: TeamPreset[];
  agents: AgentConnection[];
  projectId?: string | null;
  defaultAgentId?: string | null;
  defaultAgentConfigOptions?: SessionConfigOption[];
  expandedRoleIdx?: number | null;
  onExpandedRoleIdxChange?: (idx: number | null) => void;
  onSavePreset?: (
    input: TeamPresetInput,
    existingId?: string | null,
  ) => Promise<TeamPreset>;
  onDeletePreset?: (id: string) => Promise<void>;
  onClose: () => void;
}

export default function TeamworkSetupPanel({
  config,
  onChangeConfig,
  presets,
  agents,
  projectId,
  defaultAgentId = null,
  defaultAgentConfigOptions = EMPTY_CONFIG_OPTIONS,
  expandedRoleIdx: controlledExpandedIdx,
  onExpandedRoleIdxChange,
  onSavePreset,
  onDeletePreset,
  onClose,
}: TeamworkSetupPanelProps) {
  const [internalExpandedIdx, setInternalExpandedIdx] = useState<number | null>(
    0,
  );
  const expandedRoleIdx =
    controlledExpandedIdx !== undefined
      ? controlledExpandedIdx
      : internalExpandedIdx;
  const setExpandedRoleIdx = (idx: number | null) => {
    if (onExpandedRoleIdxChange) onExpandedRoleIdxChange(idx);
    else setInternalExpandedIdx(idx);
  };

  const [presetName, setPresetName] = useState("");
  const [showPresetSave, setShowPresetSave] = useState(false);
  const [savingPreset, setSavingPreset] = useState(false);
  const [probedByAgent, setProbedByAgent] = useState<
    Record<string, SessionConfigOption[]>
  >({});
  const [probingAgents, setProbingAgents] = useState<Record<string, boolean>>(
    {},
  );
  const inFlightProbesRef = useRef<Set<string>>(new Set());

  const activePreset = presets.find((p) => p.id === config.presetId) ?? null;

  const isPresetDirty = useMemo(() => {
    if (!activePreset) return true;
    try {
      const savedRoles = JSON.stringify(JSON.parse(activePreset.roles_json));
      const currRoles = JSON.stringify(config.roles);
      if (savedRoles !== currRoles) return true;
    } catch {
      return true;
    }
    return (
      activePreset.max_parallel_workers !== config.maxParallelWorkers ||
      activePreset.max_retries !== config.maxRetries ||
      activePreset.auto_run_plan !== config.autoRunPlan ||
      activePreset.auto_approve_workers !== config.autoApproveWorkers
    );
  }, [activePreset, config]);

  const sessionModelOpt = resolveConfigOptionForCommand(
    "model",
    defaultAgentConfigOptions,
  );
  const sessionModelName =
    sessionModelOpt?.options.find(
      (o) => o.value === sessionModelOpt.currentValue,
    )?.name ??
    sessionModelOpt?.currentValue ??
    null;

  const sessionThoughtOpt = resolveConfigOptionForCommand(
    "effort",
    defaultAgentConfigOptions,
  );
  const sessionThinkingName =
    sessionThoughtOpt?.options.find(
      (o) => o.value === sessionThoughtOpt.currentValue,
    )?.name ??
    sessionThoughtOpt?.currentValue ??
    null;

  useEffect(() => {
    let cancelled = false;

    if (
      defaultAgentId &&
      defaultAgentConfigOptions.length > 0 &&
      !probedByAgent[defaultAgentId]
    ) {
      setProbedByAgent((prev) => ({
        ...prev,
        [defaultAgentId]: defaultAgentConfigOptions,
      }));
    }

    const neededIds = Array.from(
      new Set(
        config.roles
          .map((r) => r.agentConnectionId || defaultAgentId)
          .filter((id): id is string => Boolean(id)),
      ),
    );

    for (const agentId of neededIds) {
      if (probedByAgent[agentId] || inFlightProbesRef.current.has(agentId)) {
        continue;
      }
      if (
        agentId === defaultAgentId &&
        defaultAgentConfigOptions.length > 0
      ) {
        continue;
      }
      inFlightProbesRef.current.add(agentId);
      setProbingAgents((prev) => ({ ...prev, [agentId]: true }));
      Promise.resolve(probeAgentConfigOptions?.(agentId))
        .then((opts) => {
          if (!cancelled && Array.isArray(opts)) {
            setProbedByAgent((prev) => ({ ...prev, [agentId]: opts }));
          }
        })
        .catch(() => {
          // ignore probe errors
        })
        .finally(() => {
          inFlightProbesRef.current.delete(agentId);
          if (!cancelled) {
            setProbingAgents((prev) => ({ ...prev, [agentId]: false }));
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [config.roles, defaultAgentId, defaultAgentConfigOptions]);

  const getOptionsForRole = (role: TeamRoleConfig) => {
    const effectiveAgentId = role.agentConnectionId || defaultAgentId;
    const opts =
      (effectiveAgentId ? probedByAgent[effectiveAgentId] : undefined) ??
      (effectiveAgentId && effectiveAgentId === defaultAgentId
        ? defaultAgentConfigOptions
        : undefined) ??
      EMPTY_CONFIG_OPTIONS;
    const modelOpt = resolveConfigOptionForCommand("model", opts);
    const thoughtOpt = resolveConfigOptionForCommand("effort", opts);
    const isProbing = Boolean(
      effectiveAgentId && probingAgents[effectiveAgentId],
    );
    return { modelOpt, thoughtOpt, isProbing };
  };

  const handleSelectPreset = (presetId: string) => {
    if (!presetId) {
      onChangeConfig({ ...config, presetId: null });
      return;
    }
    const found = presets.find((p) => p.id === presetId);
    if (!found) return;
    let parsedRoles: TeamRoleConfig[] = config.roles;
    try {
      const arr = JSON.parse(found.roles_json);
      if (Array.isArray(arr) && arr.length > 0) parsedRoles = arr;
    } catch {
      // keep existing
    }
    onChangeConfig({
      presetId: found.id,
      roles: parsedRoles,
      maxParallelWorkers: found.max_parallel_workers,
      maxRetries: found.max_retries,
      autoRunPlan: found.auto_run_plan,
      autoApproveWorkers: found.auto_approve_workers,
    });
  };

  const updateRole = (idx: number, patch: Partial<TeamRoleConfig>) => {
    const next = config.roles.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    onChangeConfig({ ...config, roles: next });
  };

  const addCustomRole = () => {
    const n = config.roles.length + 1;
    const nextIdx = config.roles.length;
    onChangeConfig({
      ...config,
      roles: [
        ...config.roles,
        {
          role: `specialist_${n}`,
          label: `Specialist ${n}`,
          agentConnectionId: defaultAgentId ?? agents[0]?.id ?? null,
          configOptions: {},
          instructions: "",
        },
      ],
    });
    setExpandedRoleIdx(nextIdx);
  };

  const removeRole = (idx: number) => {
    if (config.roles.length <= 2) return;
    onChangeConfig({
      ...config,
      roles: config.roles.filter((_, i) => i !== idx),
    });
    setExpandedRoleIdx(null);
  };

  const handleSavePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSavePreset || savingPreset) return;
    const name = (presetName.trim() || activePreset?.name || "My Team").trim();
    setSavingPreset(true);
    try {
      const saved = await onSavePreset(
        {
          name,
          description: "",
          projectId: projectId ?? null,
          roles: config.roles,
          maxParallelWorkers: config.maxParallelWorkers,
          maxRetries: config.maxRetries,
          autoRunPlan: config.autoRunPlan,
          autoApproveWorkers: config.autoApproveWorkers,
          isDefault: false,
        },
        activePreset?.id ?? null,
      );
      onChangeConfig({ ...config, presetId: saved.id });
      setPresetName("");
      setShowPresetSave(false);
    } finally {
      setSavingPreset(false);
    }
  };

  const minMult = config.roles.length;
  const maxMult = config.roles.length * (1 + Math.max(0, config.maxRetries));

  return (
    <aside
      aria-label="Team Setup & Guardrails"
      className="w-[370px] max-w-[44vw] shrink-0 border-r border-border bg-card/30 flex flex-col min-h-0"
    >
      {/* Panel Header (40px height to align with workspace tab bar) */}
      <div className="shrink-0 h-10 flex items-center justify-between px-3.5 border-b border-border bg-card/60">
        <div className="flex items-center gap-2 min-w-0">
          <Users className="h-4 w-4 text-primary shrink-0" />
          <span className="font-semibold text-xs truncate">
            Team Setup &amp; Guardrails
          </span>
        </div>
        <button
          type="button"
          aria-label="Close team setup"
          onClick={onClose}
          className="text-muted-foreground hover:text-foreground p-0.5 rounded"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Preset Bar */}
      <div className="shrink-0 px-3.5 py-2.5 border-b border-border/60 space-y-2">
        <div className="flex items-center gap-1.5">
          <select
            aria-label="Team preset"
            value={config.presetId ?? ""}
            onChange={(e) => handleSelectPreset(e.target.value)}
            className="flex-1 min-w-0 h-7 px-2 rounded-md border border-input bg-background text-xs"
          >
            <option value="">Preset: Custom Team Configuration</option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                Preset: {p.name}
              </option>
            ))}
          </select>
          {onSavePreset && (
            <Button
              type="button"
              size="sm"
              variant={isPresetDirty ? "default" : "ghost"}
              className="h-7 px-2 text-[11px] shrink-0"
              disabled={!isPresetDirty && Boolean(activePreset)}
              onClick={() => setShowPresetSave((v) => !v)}
            >
              <Plus className="h-3 w-3 mr-1" />
              {!isPresetDirty && activePreset ? "Saved" : "Save Preset"}
            </Button>
          )}
          {activePreset && onDeletePreset && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-7 w-7 text-destructive shrink-0"
              aria-label="Delete team preset"
              onClick={() => {
                onDeletePreset(activePreset.id);
                onChangeConfig({ ...config, presetId: null });
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>

        {showPresetSave && onSavePreset && (
          <form onSubmit={handleSavePreset} className="flex items-center gap-1.5">
            <input
              type="text"
              placeholder={activePreset ? "Rename preset..." : "Preset name..."}
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              className="flex-1 min-w-0 h-7 px-2 rounded-md border border-input bg-background text-xs"
            />
            <Button
              type="submit"
              size="sm"
              className="h-7 px-2.5 text-[11px]"
              disabled={savingPreset}
            >
              <Save className="h-3 w-3 mr-1" />
              Save
            </Button>
          </form>
        )}
      </div>

      {/* Connected Pipeline Role Roster */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-foreground">
            Role Roster
          </span>
          <button
            type="button"
            onClick={addCustomRole}
            className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline font-medium"
          >
            <Plus className="h-3 w-3" /> Add Role
          </button>
        </div>

        <div className="relative pl-4 space-y-2.5">
          {/* Vertical pipeline rail */}
          <div
            aria-hidden="true"
            className="absolute left-[5px] top-5 bottom-5 w-px bg-border"
          />

          {config.roles.map((role, idx) => {
            const { Icon, dotClass, iconBgClass, activeCardClass } =
              getRoleVisualMeta(role.role);
            const { modelOpt, thoughtOpt, isProbing } = getOptionsForRole(role);
            const modelKey = modelOpt?.id ?? "model";
            const thoughtKey = thoughtOpt?.id ?? "thought_level";
            const modelValue =
              role.configOptions?.[modelKey] ??
              role.configOptions?.model ??
              "";
            const thoughtValue =
              role.configOptions?.[thoughtKey] ??
              role.configOptions?.thought_level ??
              role.configOptions?.effort ??
              "";
            const thinkingChoices =
              thoughtOpt && thoughtOpt.options.length > 0
                ? thoughtOpt.options
                : FALLBACK_THINKING_LEVELS;

            const isExpanded = expandedRoleIdx === idx;
            const agentObj = agents.find(
              (a) => a.id === (role.agentConnectionId || defaultAgentId),
            );
            const agentName = agentObj?.name ?? "Default agent";
            const inheritModelLabel = sessionModelName
              ? `Inherits (${sessionModelName})`
              : "Inherits session model";
            const inheritThoughtLabel = sessionThinkingName
              ? `Inherits (${sessionThinkingName})`
              : "Inherits thinking";

            const modelLabel =
              modelOpt?.options.find((o) => o.value === modelValue)?.name ??
              (modelValue || inheritModelLabel);
            const thoughtLabel =
              thinkingChoices.find((o) => o.value === thoughtValue)?.name ??
              thoughtValue;

            const setConfigOpt = (key: string, val: string) => {
              const nextOpts = { ...role.configOptions };
              if (val.trim()) nextOpts[key] = val;
              else delete nextOpts[key];
              updateRole(idx, { configOptions: nextOpts });
            };

            return (
              <div key={`${role.role}-${idx}`} className="relative">
                {/* Pipeline node dot */}
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute -left-4 top-4 h-2.5 w-2.5 rounded-full ring-4",
                    dotClass,
                  )}
                />

                <div
                  className={cn(
                    "rounded-xl border border-border/80 bg-background/70 transition-colors overflow-hidden",
                    isExpanded && activeCardClass,
                  )}
                >
                  {/* Summary Header (click to expand/collapse editor) */}
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-label={`Configure ${role.label} role`}
                    onClick={() =>
                      setExpandedRoleIdx(isExpanded ? null : idx)
                    }
                    className="w-full text-left p-2.5 hover:bg-muted/30 transition-colors space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={cn(
                            "h-7 w-7 rounded-lg border flex items-center justify-center shrink-0",
                            iconBgClass,
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-foreground truncate">
                            {role.label}
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate">
                            {modelLabel}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <span className="px-2 py-0.5 rounded-full border border-border/80 bg-muted/60 text-[10px] text-muted-foreground font-medium">
                          {thoughtLabel
                            ? `Thinking: ${thoughtLabel}`
                            : inheritThoughtLabel}
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                        )}
                      </div>
                    </div>

                    {/* Show read-only preview & tags ONLY when collapsed */}
                    {!isExpanded && (
                      <>
                        {role.instructions && (
                          <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">
                            {role.instructions}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-[10px] font-medium">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                            Active
                          </span>
                          <span className="px-1.5 py-0.5 rounded-full border border-border/70 text-[10px] text-muted-foreground">
                            {agentName}
                          </span>
                          {modelValue && (
                            <span className="px-1.5 py-0.5 rounded-full border border-border/70 text-[10px] text-muted-foreground">
                              Custom
                            </span>
                          )}
                        </div>
                      </>
                    )}
                  </button>

                  {/* Expanded Inline Editor (replaces read-only body seamlessly) */}
                  {isExpanded && (
                    <div className="px-2.5 pb-2.5 pt-2 border-t border-border/60 space-y-2 bg-card/40">
                      <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)_auto] items-center gap-1.5">
                        <input
                          type="text"
                          aria-label={`Role name ${idx + 1}`}
                          value={role.label}
                          onChange={(e) =>
                            updateRole(idx, {
                              label: e.target.value,
                              role: e.target.value
                                .toLowerCase()
                                .replace(/[^a-z0-9_]+/g, "_"),
                            })
                          }
                          className="min-w-0 w-full h-7 px-2 rounded border border-input bg-background text-xs font-medium"
                        />
                        <select
                          aria-label={`Agent for ${role.label}`}
                          value={role.agentConnectionId ?? ""}
                          onChange={(e) =>
                            updateRole(idx, {
                              agentConnectionId: e.target.value || null,
                            })
                          }
                          className="min-w-0 w-full h-7 px-2 rounded border border-input bg-background text-xs"
                        >
                          <option value="">Session default agent</option>
                          {agents.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                        {config.roles.length > 2 && (
                          <button
                            type="button"
                            aria-label={`Remove ${role.label}`}
                            onClick={() => removeRole(idx)}
                            className="text-muted-foreground hover:text-destructive p-1 shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 items-center gap-1.5">
                        {modelOpt && modelOpt.options.length > 0 ? (
                          <select
                            aria-label={`Model for ${role.label}`}
                            value={modelValue}
                            onChange={(e) =>
                              setConfigOpt(modelKey, e.target.value)
                            }
                            className="min-w-0 w-full h-7 px-2 rounded border border-input bg-background text-[11px]"
                          >
                            <option value="">{inheritModelLabel}</option>
                            {modelOpt.options.map((choice) => (
                              <option key={choice.value} value={choice.value}>
                                {choice.group
                                  ? `${choice.group} · ${choice.name}`
                                  : choice.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            placeholder={
                              isProbing ? "Loading models…" : inheritModelLabel
                            }
                            aria-label={`Model for ${role.label}`}
                            value={modelValue}
                            onChange={(e) =>
                              setConfigOpt(modelKey, e.target.value)
                            }
                            className="min-w-0 w-full h-7 px-2 rounded border border-input bg-background text-[11px]"
                          />
                        )}

                        <select
                          aria-label={`Thinking level for ${role.label}`}
                          value={thoughtValue}
                          onChange={(e) =>
                            setConfigOpt(thoughtKey, e.target.value)
                          }
                          className="min-w-0 w-full h-7 px-2 rounded border border-input bg-background text-[11px]"
                        >
                          <option value="">{inheritThoughtLabel}</option>
                          {thinkingChoices.map((choice) => (
                            <option key={choice.value} value={choice.value}>
                              Thinking: {choice.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <textarea
                        rows={2}
                        placeholder="Role instructions..."
                        aria-label={`Instructions for ${role.label}`}
                        value={role.instructions}
                        onChange={(e) =>
                          updateRole(idx, { instructions: e.target.value })
                        }
                        className="w-full p-2 rounded border border-border/70 bg-background text-[11px] text-foreground resize-none focus:outline-none focus:ring-1 focus:ring-ring"
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Execution Guardrails Footer */}
      <div className="shrink-0 px-3.5 py-3 border-t border-border/60 bg-card/40 space-y-2.5 text-[11px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground whitespace-nowrap">
            Execution Guardrails
          </span>
          <span className="px-2 py-0.5 rounded-full border border-border/70 bg-muted/50 text-[10px] text-muted-foreground whitespace-nowrap tabular-nums">
            ~{minMult}x–{maxMult}x token usage · Max {config.maxRetries} retries
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-muted-foreground whitespace-nowrap">
              Max parallel
            </span>
            <div className="inline-flex items-center justify-between rounded-md border border-input bg-background">
              <button
                type="button"
                aria-label="Decrease max parallel workers"
                onClick={() =>
                  onChangeConfig({
                    ...config,
                    maxParallelWorkers: Math.max(1, config.maxParallelWorkers - 1),
                  })
                }
                className="h-6 w-7 flex items-center justify-center text-muted-foreground hover:text-foreground"
              >
                <Minus className="h-3 w-3" />
              </button>
              <span className="text-center font-mono text-xs tabular-nums">
                {config.maxParallelWorkers}
              </span>
              <button
                type="button"
                aria-label="Increase max parallel workers"
                onClick={() =>
                  onChangeConfig({
                    ...config,
                    maxParallelWorkers: Math.min(8, config.maxParallelWorkers + 1),
                  })
                }
                className="h-6 w-7 flex items-center justify-center text-muted-foreground hover:text-foreground"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-muted-foreground whitespace-nowrap">
              Max retries
            </span>
            <div className="inline-flex items-center justify-between rounded-md border border-input bg-background">
              <button
                type="button"
                aria-label="Decrease max rework retries"
                onClick={() =>
                  onChangeConfig({
                    ...config,
                    maxRetries: Math.max(0, config.maxRetries - 1),
                  })
                }
                className="h-6 w-7 flex items-center justify-center text-muted-foreground hover:text-foreground"
              >
                <Minus className="h-3 w-3" />
              </button>
              <span className="text-center font-mono text-xs tabular-nums">
                {config.maxRetries}
              </span>
              <button
                type="button"
                aria-label="Increase max rework retries"
                onClick={() =>
                  onChangeConfig({
                    ...config,
                    maxRetries: Math.min(10, config.maxRetries + 1),
                  })
                }
                className="h-6 w-7 flex items-center justify-center text-muted-foreground hover:text-foreground"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>

        <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
          <span className="text-muted-foreground">
            Pause for Plan Approval before starting workers
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={!config.autoRunPlan}
            aria-label="Pause for Plan Approval before starting workers"
            onClick={() =>
              onChangeConfig({ ...config, autoRunPlan: !config.autoRunPlan })
            }
            className={cn(
              "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors",
              !config.autoRunPlan ? "bg-primary" : "bg-muted-foreground/30",
            )}
          >
            <span
              className={cn(
                "inline-block h-3 w-3 transform rounded-full bg-white transition-transform",
                !config.autoRunPlan ? "translate-x-3.5" : "translate-x-0.5",
              )}
            />
          </button>
        </label>

        <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
          <span className="text-muted-foreground">
            Auto-approve worker tool calls after Plan Approval
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={config.autoApproveWorkers}
            aria-label="Auto-approve worker tool calls after Plan Approval"
            onClick={() =>
              onChangeConfig({
                ...config,
                autoApproveWorkers: !config.autoApproveWorkers,
              })
            }
            className={cn(
              "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors",
              config.autoApproveWorkers
                ? "bg-primary"
                : "bg-muted-foreground/30",
            )}
          >
            <span
              className={cn(
                "inline-block h-3 w-3 transform rounded-full bg-white transition-transform",
                config.autoApproveWorkers
                  ? "translate-x-3.5"
                  : "translate-x-0.5",
              )}
            />
          </button>
        </label>
      </div>
    </aside>
  );
}
