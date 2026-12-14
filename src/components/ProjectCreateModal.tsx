import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, FolderOpen, FolderPlus, X } from "lucide-react";
import type {
  AgentConnection,
  ConfigOptionChoice,
  McpServer,
  PermissionPolicy,
  SessionConfigOption,
} from "../types";
import {
  listAgentConnections,
  listMcpServers,
  pickDirectory,
  probeAgentConfigOptions,
} from "../api";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export interface ProjectCreatePayload {
  name: string;
  description: string;
  instructions: string;
  workingDir: string;
  defaultAgentConnectionId: string | null;
  defaultConfigOptions: Record<string, string>;
  permissionPolicy: PermissionPolicy;
  enabledMcpServerIds: string[];
  memoryProvider: string | null;
  memoryBankId: string | null;
}

interface ProjectCreateModalProps {
  onCreate: (payload: ProjectCreatePayload) => Promise<void>;
  onClose: () => void;
}

function folderBasename(dirPath: string): string {
  const trimmed = dirPath.replace(/[\\/]+$/, "");
  const parts = trimmed.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? "";
}

function groupConfigChoices(
  choices: ConfigOptionChoice[],
): Array<{ label: string | null; items: ConfigOptionChoice[] }> {
  const groups: Array<{ label: string | null; items: ConfigOptionChoice[] }> = [];
  for (const choice of choices) {
    const label = choice.group ?? null;
    const last = groups[groups.length - 1];
    if (last && last.label === label) {
      last.items.push(choice);
    } else {
      groups.push({ label, items: [choice] });
    }
  }
  return groups;
}

export default function ProjectCreateModal({
  onCreate,
  onClose,
}: ProjectCreateModalProps) {
  const [name, setName] = useState("");
  const [workingDir, setWorkingDir] = useState("");
  const [defaultAgentId, setDefaultAgentId] = useState<string | null>(null);
  const [defaultConfigOptions, setDefaultConfigOptions] = useState<
    Record<string, string>
  >({});
  const [permissionPolicy, setPermissionPolicy] =
    useState<PermissionPolicy>("ask");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [enabledMcpIds, setEnabledMcpIds] = useState<string[]>([]);
  const [memoryProvider, setMemoryProvider] = useState("");
  const [memoryBankId, setMemoryBankId] = useState("");

  const [agentConnections, setAgentConnections] = useState<AgentConnection[]>([]);
  const [agentConfigOptions, setAgentConfigOptions] = useState<
    SessionConfigOption[]
  >([]);
  const [isProbingAgent, setIsProbingAgent] = useState(false);
  const [mcpServers, setMcpServers] = useState<McpServer[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listAgentConnections()
      .then((list) => {
        setAgentConnections(list);
        const def = list.find((a) => a.is_default);
        if (def) setDefaultAgentId(def.id);
      })
      .catch(() => setAgentConnections([]));
    listMcpServers()
      .then(setMcpServers)
      .catch(() => setMcpServers([]));
  }, []);

  useEffect(() => {
    let active = true;
    if (!defaultAgentId) {
      setAgentConfigOptions([]);
      setIsProbingAgent(false);
      return;
    }
    setIsProbingAgent(true);
    probeAgentConfigOptions(defaultAgentId, workingDir.trim() || undefined)
      .then((opts) => {
        if (active) setAgentConfigOptions(opts);
      })
      .catch(() => {
        if (active) setAgentConfigOptions([]);
      })
      .finally(() => {
        if (active) setIsProbingAgent(false);
      });
    return () => {
      active = false;
    };
  }, [defaultAgentId]);

  const handleBrowse = async () => {
    try {
      const picked = await pickDirectory();
      if (picked) {
        setWorkingDir(picked);
        if (!name.trim()) {
          const base = folderBasename(picked);
          if (base) setName(base);
        }
      }
    } catch {
      // ignore cancelled/unsupported folder pick
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Project name is required.");
      return;
    }
    setError(null);
    setIsSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        description: description.trim(),
        instructions,
        workingDir: workingDir.trim(),
        defaultAgentConnectionId: defaultAgentId,
        defaultConfigOptions,
        permissionPolicy,
        enabledMcpServerIds: enabledMcpIds,
        memoryProvider: memoryProvider.trim() || null,
        memoryBankId: memoryBankId.trim() || null,
      });
    } catch (err) {
      setError(String(err));
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Create project"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl max-h-[88vh] rounded-xl border border-border bg-background shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-border bg-card/60 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0 mt-0.5">
              <FolderPlus className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">
                Create a Project
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                Projects give every chat and agent squad a shared working
                directory, persistent memory, custom instructions, and default
                model settings.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close create project"
            onClick={onClose}
            className="h-7 w-7 shrink-0"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="p-2.5 text-xs rounded-md bg-destructive/15 text-destructive border border-destructive/30">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-muted-foreground select-none">
              Working directory
            </label>
            <div className="flex gap-2">
              <Input
                className="font-mono text-xs flex-1"
                placeholder="C:\path\to\workspace"
                value={workingDir}
                onChange={(e) => setWorkingDir(e.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Browse working directory"
                onClick={handleBrowse}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Browse
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-muted-foreground select-none">
              Project name
            </label>
            <Input
              autoFocus
              placeholder="Project name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-muted-foreground select-none">
                Default ACP agent
              </label>
              <select
                aria-label="Default ACP agent"
                className="w-full h-9 px-2.5 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                value={defaultAgentId ?? ""}
                onChange={(e) => {
                  const next = e.target.value || null;
                  setDefaultAgentId(next);
                  setDefaultConfigOptions({});
                }}
              >
                <option value="">Use global default agent</option>
                {agentConnections.map((conn) => (
                  <option key={conn.id} value={conn.id}>
                    {conn.name} ({conn.transport})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-muted-foreground select-none">
                Tool permissions
              </label>
              <select
                aria-label="Tool permissions"
                className="w-full h-9 px-2.5 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                value={permissionPolicy}
                onChange={(e) =>
                  setPermissionPolicy(e.target.value as PermissionPolicy)
                }
              >
                <option value="ask">Ask every time</option>
                <option value="allow_all">Allow all tool calls</option>
              </select>
            </div>
          </div>

          {defaultAgentId && isProbingAgent && (
            <p className="text-[11px] text-muted-foreground">
              Loading agent model &amp; thinking options…
            </p>
          )}

          {agentConfigOptions.length > 0 && (
            <div
              className={`grid grid-cols-1 gap-3 ${
                agentConfigOptions.length === 3
                  ? "sm:grid-cols-3"
                  : "sm:grid-cols-2"
              }`}
            >
              {agentConfigOptions.map((opt) => (
                <div key={opt.id} className="space-y-1.5">
                  <label className="block text-xs font-medium text-muted-foreground select-none">
                    {opt.name}
                  </label>
                  <select
                    aria-label={`Default ${opt.name}`}
                    className="w-full h-9 px-2.5 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                    value={defaultConfigOptions[opt.id] ?? ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDefaultConfigOptions((prev) => {
                        const next = { ...prev };
                        if (val) next[opt.id] = val;
                        else delete next[opt.id];
                        return next;
                      });
                    }}
                  >
                    <option value="">Agent default</option>
                    {groupConfigChoices(opt.options).map((grp, idx) =>
                      grp.label ? (
                        <optgroup
                          key={`${grp.label}-${idx}`}
                          label={grp.label}
                        >
                          {grp.items.map((choice) => (
                            <option key={choice.value} value={choice.value}>
                              {choice.name}
                            </option>
                          ))}
                        </optgroup>
                      ) : (
                        grp.items.map((choice) => (
                          <option key={choice.value} value={choice.value}>
                            {choice.name}
                          </option>
                        ))
                      ),
                    )}
                  </select>
                </div>
              ))}
            </div>
          )}

          <div className="pt-1 border-t border-border/60">
            <button
              type="button"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              {showAdvanced ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              Advanced Defaults
            </button>

            {showAdvanced && (
              <div className="mt-3 space-y-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-muted-foreground select-none">
                    Description
                  </label>
                  <Input
                    placeholder="Short summary of this workspace"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-muted-foreground select-none">
                    System instructions
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Shared project rules, coding conventions, or context for every chat..."
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    className="w-full px-3 py-2 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>

                {mcpServers.length > 0 && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-muted-foreground select-none">
                      Project MCP Servers
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {mcpServers.map((srv) => {
                        const checked = enabledMcpIds.includes(srv.id);
                        return (
                          <label
                            key={srv.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-border bg-card/50 text-xs cursor-pointer select-none"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setEnabledMcpIds((prev) =>
                                  e.target.checked
                                    ? [...prev, srv.id]
                                    : prev.filter((id) => id !== srv.id),
                                );
                              }}
                            />
                            <span>{srv.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-muted-foreground select-none">
                      Memory provider override
                    </label>
                    <select
                      aria-label="Project memory provider"
                      className="w-full h-9 px-2.5 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                      value={memoryProvider}
                      onChange={(e) => setMemoryProvider(e.target.value)}
                    >
                      <option value="">Use global setting</option>
                      <option value="local">Local SQLite</option>
                      <option value="hindsight">Hindsight</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-muted-foreground select-none">
                      Hindsight Bank ID
                    </label>
                    <Input
                      aria-label="Project memory bank ID"
                      placeholder="Optional bank ID"
                      value={memoryBankId}
                      onChange={(e) => setMemoryBankId(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-border bg-card/40 shrink-0">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={isSubmitting}>
            {isSubmitting ? "Creating…" : "Create Project"}
          </Button>
        </div>
      </form>
    </div>
  );
}
