import { useEffect, useState } from "react";
import { Columns2, FolderOpen } from "lucide-react";
import type {
  AgentConnection,
  ConfigOptionChoice,
  McpServer,
  PermissionPolicy,
  PermissionRule,
  Project,
  Session,
  SessionConfigOption,
  Skill,
} from "../types";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import {
  createSession,
  createSkill,
  deletePermissionRule,
  deleteProject,
  deleteSession,
  deleteSkill,
  listAgentConnections,
  listMcpServers,
  listPermissionRules,
  listSessionsForProject,
  listSkillsForProject,
  pickDirectory,
  probeAgentConfigOptions,
  updateProject,
  updateProjectMcpServers,
  updateProjectMemory,
  updateSkill,
} from "../api";

function parseMcpServerIds(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === "string");
    }
  } catch {
    // ignore invalid JSON
  }
  return [];
}

function parseDefaultConfigOptions(raw: string): Record<string, string> {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const result: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "string" && v.trim()) {
          result[k] = v;
        }
      }
      return result;
    }
  } catch {
    // ignore invalid JSON
  }
  return {};
}

function groupConfigChoices(
  choices: ConfigOptionChoice[],
): Array<{ label: string | null; items: ConfigOptionChoice[] }> {
  const groups: Array<{ label: string | null; items: ConfigOptionChoice[] }> =
    [];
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

interface ProjectDetailProps {
  project: Project;
  onProjectUpdated: (p: Project) => void;
  onProjectDeleted: (id: string) => void;
  onSessionSelected: (id: string) => void;
  onSessionTiled?: (session: Session) => void;
  onSessionDeleted?: (id: string) => void;
  onOpenMemory?: (projectId: string) => void;
}

export default function ProjectDetail({
  project,
  onProjectUpdated,
  onProjectDeleted,
  onSessionSelected,
  onSessionTiled,
  onSessionDeleted,
  onOpenMemory,
}: ProjectDetailProps) {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [instructions, setInstructions] = useState(project.instructions);
  const [workingDir, setWorkingDir] = useState(project.working_dir);
  const [defaultAgentId, setDefaultAgentId] = useState<string | null>(
    project.default_agent_connection_id,
  );
  const [defaultConfigOptions, setDefaultConfigOptions] = useState<
    Record<string, string>
  >(() => parseDefaultConfigOptions(project.default_config_options));
  const [permissionPolicy, setPermissionPolicy] = useState<PermissionPolicy>(
    project.permission_policy,
  );
  const [permissionRules, setPermissionRules] = useState<PermissionRule[]>([]);
  const [mcpServers, setMcpServers] = useState<McpServer[]>([]);
  const [enabledMcpIds, setEnabledMcpIds] = useState<string[]>(() =>
    parseMcpServerIds(project.enabled_mcp_server_ids),
  );
  const [memoryProvider, setMemoryProvider] = useState<string>(
    project.memory_provider ?? "",
  );
  const [memoryBankId, setMemoryBankId] = useState<string>(
    project.memory_bank_id ?? "",
  );
  const [agentConnections, setAgentConnections] = useState<AgentConnection[]>([]);
  const [agentConfigOptions, setAgentConfigOptions] = useState<
    SessionConfigOption[]
  >([]);
  const [isProbingAgent, setIsProbingAgent] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [isEditingProject, setIsEditingProject] = useState(false);
  const [projectError, setProjectError] = useState<string | null>(null);

  // Skill form
  const [skillName, setSkillName] = useState("");
  const [skillContent, setSkillContent] = useState("");
  const [editingSkill, setEditingSkill] = useState<Skill | null>(null);

  useEffect(() => {
    setName(project.name);
    setDescription(project.description);
    setInstructions(project.instructions);
    setWorkingDir(project.working_dir);
    setDefaultAgentId(project.default_agent_connection_id);
    setDefaultConfigOptions(
      parseDefaultConfigOptions(project.default_config_options),
    );
    setPermissionPolicy(project.permission_policy);
    setEnabledMcpIds(parseMcpServerIds(project.enabled_mcp_server_ids));
    setMemoryProvider(project.memory_provider ?? "");
    setMemoryBankId(project.memory_bank_id ?? "");
    setIsEditingProject(false);
    setProjectError(null);
    loadSkills();
    loadSessions();
    loadAgents();
    loadPermissionRules();
    listMcpServers()
      .then(setMcpServers)
      .catch(() => setMcpServers([]));
  }, [project.id]);

  useEffect(() => {
    let active = true;
    if (!isEditingProject || !defaultAgentId) {
      setAgentConfigOptions([]);
      setIsProbingAgent(false);
      setProbeError(null);
      return;
    }

    setIsProbingAgent(true);
    setProbeError(null);
    probeAgentConfigOptions(defaultAgentId, workingDir.trim() || undefined)
      .then((opts) => {
        if (active) setAgentConfigOptions(opts);
      })
      .catch((err) => {
        if (active) {
          setAgentConfigOptions([]);
          setProbeError(String(err));
        }
      })
      .finally(() => {
        if (active) setIsProbingAgent(false);
      });

    return () => {
      active = false;
    };
  }, [isEditingProject, defaultAgentId]);

  const loadAgents = async () => {
    const data = await listAgentConnections();
    setAgentConnections(data);
  };

  const loadPermissionRules = async () => {
    const data = await listPermissionRules(project.id);
    setPermissionRules(data);
  };

  const removePermissionRule = async (id: string) => {
    await deletePermissionRule(id);
    await loadPermissionRules();
  };

  const loadSkills = async () => {
    const data = await listSkillsForProject(project.id);
    setSkills(data);
  };

  const loadSessions = async () => {
    const data = await listSessionsForProject(project.id);
    setSessions(data);
  };

  const saveProject = async () => {
    if (!name.trim()) {
      setProjectError("Project name cannot be empty.");
      return;
    }
    setProjectError(null);
    try {
      let updated = await updateProject(
        project.id,
        name.trim(),
        description.trim(),
        instructions,
        workingDir.trim(),
        defaultAgentId,
        JSON.stringify(defaultConfigOptions),
        permissionPolicy,
      );
      const prevIds = parseMcpServerIds(project.enabled_mcp_server_ids);
      if (
        prevIds.length !== enabledMcpIds.length ||
        prevIds.some((id, idx) => id !== enabledMcpIds[idx])
      ) {
        updated = await updateProjectMcpServers(project.id, enabledMcpIds);
      }
      const prevProvider = project.memory_provider ?? "";
      const prevBank = project.memory_bank_id ?? "";
      if (
        memoryProvider.trim() !== prevProvider ||
        memoryBankId.trim() !== prevBank
      ) {
        updated = await updateProjectMemory(
          project.id,
          memoryProvider.trim() || null,
          memoryBankId.trim() || null,
        );
      }
      onProjectUpdated(updated);
      setIsEditingProject(false);
    } catch (err) {
      setProjectError(String(err));
    }
  };

  const cancelEditProject = () => {
    setName(project.name);
    setDescription(project.description);
    setInstructions(project.instructions);
    setWorkingDir(project.working_dir);
    setDefaultAgentId(project.default_agent_connection_id);
    setDefaultConfigOptions(
      parseDefaultConfigOptions(project.default_config_options),
    );
    setPermissionPolicy(project.permission_policy);
    setEnabledMcpIds(parseMcpServerIds(project.enabled_mcp_server_ids));
    setMemoryProvider(project.memory_provider ?? "");
    setMemoryBankId(project.memory_bank_id ?? "");
    setProjectError(null);
    setIsEditingProject(false);
  };

  const saveSkill = async () => {
    if (!skillName.trim() || !skillContent.trim()) return;
    if (editingSkill) {
      await updateSkill(editingSkill.id, skillName, skillContent);
    } else {
      await createSkill(project.id, skillName, skillContent);
    }
    setSkillName("");
    setSkillContent("");
    setEditingSkill(null);
    await loadSkills();
  };

  const removeSkill = async (id: string) => {
    await deleteSkill(id);
    await loadSkills();
  };

  const startNewSession = async () => {
    try {
      const session = await createSession(
        project.id,
        "New chat",
        project.default_agent_connection_id ?? undefined,
      );
      await loadSessions();
      onSessionSelected(session.id);
    } catch (err) {
      console.error("Failed to create session:", err);
      alert("Failed to create session: " + String(err));
    }
  };

  const removeSession = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    await deleteSession(id);
    await loadSessions();
    onSessionDeleted?.(id);
  };

  const removeProject = async () => {
    if (!confirm("Delete this project and all its sessions?")) return;
    await deleteProject(project.id);
    onProjectDeleted(project.id);
  };

  return (
    <div className="flex-1 h-full overflow-auto p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        {isEditingProject ? (
          <div className="p-4 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Edit project</h2>
            </div>
            {projectError && (
              <div className="p-2 text-sm rounded bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-100">
                {projectError}
              </div>
            )}
            <div>
              <label className="block text-sm font-medium mb-1">
                Project name
              </label>
              <input
                className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Project name"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">
                Description
              </label>
              <input
                className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Project description"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">
                Working directory
              </label>
              <div className="flex gap-2 items-center">
                <input
                  className="flex-1 px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 font-mono text-sm"
                  value={workingDir}
                  onChange={(e) => setWorkingDir(e.target.value)}
                  placeholder="C:\path\to\workspace"
                />
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="Browse working directory"
                  title="Browse folder"
                  onClick={async () => {
                    try {
                      const picked = await pickDirectory(workingDir);
                      if (picked) {
                        setWorkingDir(picked);
                      }
                    } catch {
                      // Ignore on web/remote backends where native folder dialog is unavailable
                    }
                  }}
                >
                  <FolderOpen className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">
                Default ACP agent
              </label>
              <select
                aria-label="Default ACP agent"
                className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-sm"
                value={defaultAgentId ?? ""}
                onChange={(e) => {
                  const next = e.target.value || null;
                  setDefaultAgentId(next);
                  if (next !== project.default_agent_connection_id) {
                    setDefaultConfigOptions({});
                  }
                }}
              >
                <option value="">None (Local only)</option>
                {agentConnections.map((conn) => (
                  <option key={conn.id} value={conn.id}>
                    {conn.name} ({conn.transport})
                  </option>
                ))}
              </select>
            </div>
            {defaultAgentId && (
              <div className="space-y-2 pl-3 border-l-2 border-neutral-200 dark:border-neutral-700">
                <div className="text-xs font-medium text-neutral-500">
                  Default agent options
                </div>
                {isProbingAgent && (
                  <p className="text-xs text-neutral-500">
                    Loading agent options…
                  </p>
                )}
                {probeError && (
                  <p className="text-xs text-red-600">{probeError}</p>
                )}
                {!isProbingAgent &&
                  agentConfigOptions.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {agentConfigOptions.map((opt) => (
                        <div key={opt.id}>
                          <label className="block text-xs text-neutral-500 mb-1">
                            {opt.name}
                          </label>
                          <select
                            aria-label={`Default ${opt.name}`}
                            className="w-full px-2 py-1.5 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-xs"
                            value={defaultConfigOptions[opt.id] ?? ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDefaultConfigOptions((prev) => {
                                const next = { ...prev };
                                if (val) {
                                  next[opt.id] = val;
                                } else {
                                  delete next[opt.id];
                                }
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
                                    <option
                                      key={choice.value}
                                      value={choice.value}
                                      title={choice.description}
                                    >
                                      {choice.name}
                                    </option>
                                  ))}
                                </optgroup>
                              ) : (
                                grp.items.map((choice) => (
                                  <option
                                    key={choice.value}
                                    value={choice.value}
                                    title={choice.description}
                                  >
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
              </div>
            )}
            <div>
              <label className="block text-sm font-medium mb-1">
                Tool permissions
              </label>
              <select
                aria-label="Tool permissions"
                className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-sm"
                value={permissionPolicy}
                onChange={(e) =>
                  setPermissionPolicy(e.target.value as PermissionPolicy)
                }
              >
                <option value="ask">Ask every time</option>
                <option value="allow_all">Allow all tool calls</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">
                Project MCP Servers
              </label>
              {mcpServers.length === 0 ? (
                <p className="text-xs text-neutral-500">
                  No global MCP servers configured. Use the MCP Servers button in the sidebar to add some.
                </p>
              ) : (
                <div className="space-y-1.5 rounded border border-neutral-300 dark:border-neutral-700 p-2.5 bg-white dark:bg-neutral-800">
                  {mcpServers.map((srv) => {
                    const checked = enabledMcpIds.includes(srv.id);
                    return (
                      <label
                        key={srv.id}
                        className="flex items-center gap-2 text-xs cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setEnabledMcpIds((prev) =>
                              prev.includes(srv.id)
                                ? prev.filter((id) => id !== srv.id)
                                : [...prev, srv.id],
                            )
                          }
                        />
                        <span className="font-medium">{srv.name}</span>
                        <span className="text-neutral-500">({srv.transport})</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">
                Project Memory Override
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  aria-label="Project memory provider"
                  className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-sm"
                  value={memoryProvider}
                  onChange={(e) => setMemoryProvider(e.target.value)}
                >
                  <option value="">Global default</option>
                  <option value="local">Local SQLite</option>
                  <option value="hindsight">Hindsight</option>
                  <option value="disabled">Disabled</option>
                </select>
                <input
                  type="text"
                  aria-label="Project memory bank ID"
                  className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-sm"
                  value={memoryBankId}
                  onChange={(e) => setMemoryBankId(e.target.value)}
                  placeholder="Optional Hindsight bank ID"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">
                Instructions
              </label>
              <textarea
                className="w-full h-32 px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Instructions applied to every chat in this project..."
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={saveProject}
                className="px-4 py-1.5 rounded bg-blue-600 text-white hover:bg-blue-700"
              >
                Save
              </button>
              <button
                onClick={cancelEditProject}
                className="px-4 py-1.5 rounded bg-neutral-300 dark:bg-neutral-700"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1 space-y-1">
                <h1 className="text-2xl font-bold">{project.name}</h1>
                {project.description && (
                  <p className="text-sm text-neutral-500">
                    {project.description}
                  </p>
                )}
                <p className="text-xs text-neutral-500">
                  Working directory:{" "}
                  {project.working_dir ? (
                    <span className="font-mono text-neutral-700 dark:text-neutral-300">
                      {project.working_dir}
                    </span>
                  ) : (
                    <span>Not set (defaults to app directory)</span>
                  )}
                </p>
                <p className="text-xs text-neutral-500">
                  Default agent:{" "}
                  {(() => {
                    const matched = agentConnections.find(
                      (a) => a.id === project.default_agent_connection_id,
                    );
                    if (matched) {
                      return (
                        <span className="font-medium text-neutral-700 dark:text-neutral-300">
                          {matched.name} ({matched.transport})
                        </span>
                      );
                    }
                    return <span>None (Local only)</span>;
                  })()}
                </p>
                {(() => {
                  const entries = Object.entries(
                    parseDefaultConfigOptions(project.default_config_options),
                  );
                  if (entries.length === 0) return null;
                  return (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {entries.map(([k, v]) => (
                        <span
                          key={k}
                          className="text-xs px-2 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 font-mono"
                        >
                          {k}: {v}
                        </span>
                      ))}
                    </div>
                  );
                })()}
                <p className="text-xs text-neutral-500">
                  Permissions:{" "}
                  <span className="font-medium text-neutral-700 dark:text-neutral-300">
                    {project.permission_policy === "allow_all"
                      ? "Allow all tool calls"
                      : "Ask every time"}
                  </span>
                </p>
                {permissionRules.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {permissionRules.map((rule) => (
                      <span
                        key={rule.id}
                        className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-100 font-mono"
                      >
                        {rule.tool_name} ({rule.scope})
                        <button
                          type="button"
                          aria-label={`Remove rule ${rule.tool_name}`}
                          onClick={() => removePermissionRule(rule.id)}
                          className="text-amber-700 dark:text-amber-300 hover:text-red-600 ml-0.5"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                {(() => {
                  const projIds = parseMcpServerIds(project.enabled_mcp_server_ids);
                  const activeServers = mcpServers.filter((s) =>
                    projIds.includes(s.id),
                  );
                  if (activeServers.length === 0) return null;
                  return (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-xs text-neutral-500">MCP:</span>
                      {activeServers.map((srv) => (
                        <Badge key={srv.id} variant="outline" className="text-xs">
                          {srv.name}
                        </Badge>
                      ))}
                    </div>
                  );
                })()}
                {(project.memory_provider || project.memory_bank_id) && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-xs text-neutral-500">Memory:</span>
                    <Badge variant="outline" className="text-xs">
                      {project.memory_provider || "global"}
                      {project.memory_bank_id
                        ? ` (${project.memory_bank_id})`
                        : ""}
                    </Badge>
                  </div>
                )}
              </div>
              <div className="flex gap-2">
                {onOpenMemory && (
                  <button
                    type="button"
                    onClick={() => onOpenMemory(project.id)}
                    className="px-3 py-1 text-sm rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  >
                    View Project Memory
                  </button>
                )}
                <button
                  onClick={() => setIsEditingProject(true)}
                  className="px-3 py-1 text-sm rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  Edit
                </button>
                <button
                  onClick={removeProject}
                  className="px-3 py-1 text-sm rounded bg-red-100 text-red-700 hover:bg-red-200 dark:bg-red-900 dark:text-red-100"
                >
                  Delete
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-sm font-medium">
                  Instructions
                </label>
                <button
                  onClick={() => setIsEditingProject(true)}
                  className="text-xs text-blue-600 hover:underline"
                >
                  Edit
                </button>
              </div>
              <div className="p-3 rounded border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 text-sm whitespace-pre-wrap">
                {project.instructions ? (
                  project.instructions
                ) : (
                  <span className="text-neutral-500">No instructions set.</span>
                )}
              </div>
            </div>
          </>
        )}

        <div>
          <h3 className="font-semibold mb-2">Skills</h3>
          <div className="space-y-2 mb-4">
            {skills.map((skill) => (
              <div
                key={skill.id}
                className="p-3 rounded border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium">{skill.name}</span>
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        setEditingSkill(skill);
                        setSkillName(skill.name);
                        setSkillContent(skill.content);
                      }}
                      className="text-xs text-blue-600 hover:underline"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => removeSkill(skill.id)}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                </div>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 whitespace-pre-wrap">
                  {skill.content}
                </p>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <input
              className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
              placeholder={editingSkill ? "Edit skill name" : "New skill name"}
              value={skillName}
              onChange={(e) => setSkillName(e.target.value)}
            />
            <textarea
              className="w-full h-24 px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
              placeholder="Skill content / prompt fragment"
              value={skillContent}
              onChange={(e) => setSkillContent(e.target.value)}
            />
            <div className="flex gap-2">
              <button
                onClick={saveSkill}
                className="px-3 py-1 rounded bg-blue-600 text-white hover:bg-blue-700"
              >
                {editingSkill ? "Update skill" : "Add skill"}
              </button>
              {editingSkill && (
                <button
                  onClick={() => {
                    setEditingSkill(null);
                    setSkillName("");
                    setSkillContent("");
                  }}
                  className="px-3 py-1 rounded bg-neutral-300 dark:bg-neutral-700"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-semibold">Sessions</h3>
            <button
              onClick={startNewSession}
              className="px-3 py-1 rounded bg-green-600 text-white hover:bg-green-700"
            >
              + New chat
            </button>
          </div>
          {sessions.length === 0 && (
            <p className="text-sm text-neutral-500">No chats yet.</p>
          )}
          <div className="space-y-2">
            {sessions.map((session) => (
              <div
                key={session.id}
                className="w-full flex items-center justify-between p-3 rounded-lg border border-border bg-card hover:bg-accent/50 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onSessionSelected(session.id)}
                  className="flex-1 text-left font-medium"
                >
                  {session.title}
                </button>
                <div className="flex items-center gap-2">
                  {session.agent_connection_id && (
                    <Badge variant="secondary">ACP</Badge>
                  )}
                  {onSessionTiled && (
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={`Tile ${session.title}`}
                      onClick={() => onSessionTiled(session)}
                    >
                      <Columns2 className="h-3.5 w-3.5" />
                      Tile
                    </Button>
                  )}
                  <button
                    onClick={(e) => removeSession(e, session.id)}
                    className="text-xs text-destructive hover:underline px-1"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
