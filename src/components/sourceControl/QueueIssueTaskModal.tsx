import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, ListTodo, Loader2, X } from "lucide-react";
import {
  createQueuedTaskFromIssue,
  getProjectTaskQueueConfig,
  listAgentConnections,
  listTeamPresets,
  listWorkerNodes,
} from "../../api";
import type {
  AgentConnection,
  AutomationExecutionMode,
  QueuedTask,
  TeamPreset,
  WorkerNode,
} from "../../types";
import SearchableConfigSelect from "../SearchableConfigSelect";
import { Button } from "../ui/button";

const PRIORITY_OPTIONS = [
  { value: "0", name: "Low (0)" },
  { value: "1", name: "Normal (1)" },
  { value: "2", name: "High (2)" },
  { value: "3", name: "Urgent (3)" },
];

const WORKSPACE_OPTIONS = [
  { value: "worktree", name: "Isolated git worktree (new branch)" },
  { value: "current", name: "Current branch (working directory)" },
];

export interface QueueIssueTaskTarget {
  projectId: string;
  projectName?: string;
  issueKey: string;
  displayKey?: string;
  title?: string;
}

export interface QueueIssueTaskModalProps {
  target: QueueIssueTaskTarget | null;
  onClose: () => void;
  onQueued: (task: QueuedTask, projectId: string) => void;
}

export default function QueueIssueTaskModal({
  target,
  onClose,
  onQueued,
}: QueueIssueTaskModalProps) {
  const [executionMode, setExecutionMode] =
    useState<AutomationExecutionMode>("prompt");
  const [agentConnectionId, setAgentConnectionId] = useState("");
  const [teamPresetId, setTeamPresetId] = useState("");
  const [targetNodeId, setTargetNodeId] = useState("");
  const [priority, setPriority] = useState("1");
  const [useWorktree, setUseWorktree] = useState(true);
  const [extraInstructions, setExtraInstructions] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [agents, setAgents] = useState<AgentConnection[]>([]);
  const [presets, setPresets] = useState<TeamPreset[]>([]);
  const [workerNodes, setWorkerNodes] = useState<WorkerNode[]>([]);

  useEffect(() => {
    if (!target) return;
    let active = true;
    setExecutionMode("prompt");
    setPriority("1");
    setExtraInstructions("");
    setError(null);
    setSubmitting(false);

    const loadDefaults = async () => {
      const [cfgRes, agentsRes, presetsRes, nodesRes] = await Promise.all([
        typeof getProjectTaskQueueConfig === "function"
          ? getProjectTaskQueueConfig(target.projectId).catch(() => null)
          : Promise.resolve(null),
        typeof listAgentConnections === "function"
          ? listAgentConnections().catch(() => [])
          : Promise.resolve([]),
        typeof listTeamPresets === "function"
          ? listTeamPresets().catch(() => [])
          : Promise.resolve([]),
        typeof listWorkerNodes === "function"
          ? listWorkerNodes().catch(() => [])
          : Promise.resolve([]),
      ]);
      if (!active) return;
      if (Array.isArray(agentsRes)) setAgents(agentsRes);
      if (Array.isArray(presetsRes)) setPresets(presetsRes);
      if (Array.isArray(nodesRes)) setWorkerNodes(nodesRes);

      setAgentConnectionId(cfgRes?.defaultAgentConnectionId || "");
      setTeamPresetId(cfgRes?.defaultTeamPresetId || "");
      setTargetNodeId(cfgRes?.defaultTargetNodeId || "");
      setUseWorktree(cfgRes?.defaultUseWorktree ?? true);
    };

    void loadDefaults();
    return () => {
      active = false;
    };
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [target, submitting, onClose]);

  const agentOptions = useMemo(
    () => [
      { value: "", name: "Project / Default Agent" },
      ...agents.map((a) => ({ value: a.id, name: a.name })),
    ],
    [agents],
  );

  const presetOptions = useMemo(
    () => [
      { value: "", name: "Auto-Team (AI picks roles)" },
      ...presets.map((p) => ({ value: p.id, name: p.name })),
    ],
    [presets],
  );

  const workerOptions = useMemo(
    () => [
      { value: "", name: "Local (this machine)" },
      ...workerNodes.map((n) => ({
        value: n.id,
        name: `${n.name} (${n.os || "remote"})`,
      })),
    ],
    [workerNodes],
  );

  if (!target || typeof document === "undefined") return null;

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const task = await createQueuedTaskFromIssue({
        projectId: target.projectId,
        issueKey: target.issueKey,
        executionMode,
        agentConnectionId:
          executionMode === "prompt" ? agentConnectionId || null : null,
        teamPresetId:
          executionMode === "teamwork" ? teamPresetId || null : null,
        targetNodeId: targetNodeId || null,
        useWorktree,
        priority: Number.parseInt(priority, 10) || 1,
        extraInstructions: extraInstructions.trim() || null,
      });
      onQueued(task, target.projectId);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Queue Issue as Task"
    >
      <div className="w-full max-w-lg rounded-xl border border-border bg-card shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ListTodo className="h-4 w-4 text-primary shrink-0" />
              <h4 className="text-sm font-semibold text-foreground">
                Queue Issue as Task
              </h4>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 truncate">
              {target.displayKey || target.issueKey}
              {target.title ? ` — ${target.title}` : ""}
              {target.projectName ? ` (${target.projectName})` : ""}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close queue task modal"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="p-5 space-y-3.5 overflow-y-auto">
          {error && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="flex-1">{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground">
                Execution Mode
              </label>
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
                ariaLabel="Issue task execution mode"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground">
                Priority
              </label>
              <SearchableConfigSelect
                value={priority}
                choices={PRIORITY_OPTIONS}
                optionName="Priority"
                onChange={setPriority}
                ariaLabel="Issue task priority"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {executionMode === "prompt" ? (
              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground">
                  Agent
                </label>
                <SearchableConfigSelect
                  value={agentConnectionId}
                  choices={agentOptions}
                  optionName="Agent"
                  onChange={setAgentConnectionId}
                  ariaLabel="Issue task agent"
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
                  ariaLabel="Issue task teamwork preset"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground">
                Execution Target
              </label>
              <SearchableConfigSelect
                value={targetNodeId}
                choices={workerOptions}
                optionName="Execution Target"
                onChange={setTargetNodeId}
                ariaLabel="Issue task execution target"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-foreground">
              Workspace
            </label>
            <SearchableConfigSelect
              value={useWorktree ? "worktree" : "current"}
              choices={WORKSPACE_OPTIONS}
              optionName="Workspace"
              onChange={(v) => setUseWorktree(v !== "current")}
              ariaLabel="Issue task workspace"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="queue-issue-extra-instructions"
              className="text-xs font-medium text-foreground"
            >
              Extra Instructions (optional)
            </label>
            <textarea
              id="queue-issue-extra-instructions"
              rows={3}
              value={extraInstructions}
              onChange={(e) => setExtraInstructions(e.target.value)}
              placeholder="Add any extra guidance, constraints, or tests to run..."
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-y"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleSubmit()}
            disabled={submitting}
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
            ) : (
              <ListTodo className="h-3.5 w-3.5 mr-1.5" />
            )}
            Queue Task
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
