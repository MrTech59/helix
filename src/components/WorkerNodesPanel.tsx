import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  AlertTriangle,
  Check,
  Container,
  FolderGit2,
  Pencil,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import {
  createWorkerNode,
  deleteProjectNodeMapping,
  deleteWorkerNode,
  getCoordinatorAdvertiseUrl,
  listProjectNodeMappings,
  listProjects,
  listWorkerNodes,
  probeWorkerNode,
  setCoordinatorAdvertiseUrl,
  setWorkerNodePropagateSkills,
  syncSettingsToWorkerNode,
  updateWorkerNode,
  upsertProjectNodeMapping,
} from "../api";
import type {
  ContainerProfileConfig,
  ContainerRuntimeKind,
  Project,
  ProjectNodeMapping,
  SshWorkerConfig,
  WorkerNode,
  WorkerNodeKind,
  WorkerNodeProbeResult,
  WorkerSettingsSyncOptions,
  WorkerSettingsSyncResult,
} from "../types";
import {
  getDeviceId,
  isValidServerUrl,
  listRemoteBackends,
  validateServerUrl,
  type RemoteBackend,
} from "../backend";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import SearchableConfigSelect, {
  type SelectChoice,
} from "./SearchableConfigSelect";

const WORKER_NODE_KIND_CHOICES: SelectChoice[] = [
  {
    value: "remote_helix",
    name: "Remote Helix Server (Windows / macOS / Linux)",
  },
  {
    value: "ssh_remote",
    name: "SSH Remote Tunnel (Auto-Tunnel)",
  },
  {
    value: "container_profile",
    name: "Ephemeral Container Profile (Docker / Podman)",
  },
];

const CONTAINER_RUNTIME_CHOICES: SelectChoice[] = [
  { value: "docker", name: "Docker" },
  { value: "podman", name: "Podman" },
];

const SYNC_STRATEGY_CHOICES: SelectChoice[] = [
  { value: "git_remote", name: "Git Remote Branch" },
  { value: "git_bundle", name: "Coordinator Git Bundle" },
  { value: "none", name: "None (Shared FS)" },
];

function formatOsBadge(node: WorkerNode): string | null {
  if (!node.os) return null;
  return node.arch ? `${node.os} / ${node.arch}` : node.os;
}

function formatVersionBadge(version?: string | null): string | null {
  const trimmed = version?.trim();
  if (!trimmed) return null;
  return /^v/i.test(trimmed) ? trimmed : `v${trimmed}`;
}

function parseContainerProfileConfig(
  configJson?: string | null,
): ContainerProfileConfig {
  if (!configJson) {
    return { runtime: "docker", image: "", port: 7878 };
  }
  try {
    const parsed = JSON.parse(configJson) as Partial<ContainerProfileConfig>;
    return {
      runtime: parsed.runtime === "podman" ? "podman" : "docker",
      image: typeof parsed.image === "string" ? parsed.image : "",
      env:
        parsed.env && typeof parsed.env === "object"
          ? (parsed.env as Record<string, string>)
          : undefined,
      volumes: Array.isArray(parsed.volumes)
        ? parsed.volumes.filter((v): v is string => typeof v === "string")
        : undefined,
      network: typeof parsed.network === "string" ? parsed.network : undefined,
      port:
        typeof parsed.port === "number" && parsed.port > 0 ? parsed.port : 7878,
      extraArgs: Array.isArray(parsed.extraArgs)
        ? parsed.extraArgs.filter((v): v is string => typeof v === "string")
        : undefined,
      workingDir:
        typeof parsed.workingDir === "string" ? parsed.workingDir : undefined,
    };
  } catch {
    return { runtime: "docker", image: "", port: 7878 };
  }
}

function parseSshWorkerConfig(configJson?: string | null): SshWorkerConfig {
  if (!configJson) {
    return {
      destination: "",
      remotePort: 7878,
      autoStartServer: true,
    };
  }
  try {
    const parsed = JSON.parse(configJson) as Partial<SshWorkerConfig>;
    return {
      destination:
        typeof parsed.destination === "string" ? parsed.destination : "",
      port:
        typeof parsed.port === "number" && parsed.port > 0
          ? parsed.port
          : undefined,
      identityFile:
        typeof parsed.identityFile === "string"
          ? parsed.identityFile
          : undefined,
      remoteBinary:
        typeof parsed.remoteBinary === "string"
          ? parsed.remoteBinary
          : undefined,
      remotePort:
        typeof parsed.remotePort === "number" && parsed.remotePort > 0
          ? parsed.remotePort
          : 7878,
      remoteDbPath:
        typeof parsed.remoteDbPath === "string"
          ? parsed.remoteDbPath
          : undefined,
      workingDir:
        typeof parsed.workingDir === "string" ? parsed.workingDir : undefined,
      sshOptions: Array.isArray(parsed.sshOptions)
        ? parsed.sshOptions.filter((v): v is string => typeof v === "string")
        : undefined,
      autoStartServer:
        typeof parsed.autoStartServer === "boolean"
          ? parsed.autoStartServer
          : true,
    };
  } catch {
    return {
      destination: "",
      remotePort: 7878,
      autoStartServer: true,
    };
  }
}

function formatEnvLines(env?: Record<string, string>): string {
  if (!env) return "";
  return Object.entries(env)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
}

function parseEnvLines(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1);
    if (key) out[key] = val;
  }
  return out;
}

function parseMultilineList(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export default function WorkerNodesPanel() {
  const [nodes, setNodes] = useState<WorkerNode[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [mappingsByNode, setMappingsByNode] = useState<
    Record<string, ProjectNodeMapping[]>
  >({});
  const [probeResults, setProbeResults] = useState<
    Record<string, WorkerNodeProbeResult>
  >({});
  const [probingId, setProbingId] = useState<string | null>(null);
  const [togglingSkillsId, setTogglingSkillsId] = useState<string | null>(null);
  const [syncResults, setSyncResults] = useState<
    Record<string, WorkerSettingsSyncResult & { error?: string | null }>
  >({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [coordinatorUrl, setCoordinatorUrl] = useState("");
  const [savedCoordinatorUrl, setSavedCoordinatorUrl] = useState<string | null>(
    null,
  );
  const [isSavingCoordinatorUrl, setIsSavingCoordinatorUrl] = useState(false);
  const [coordinatorUrlSavedNotice, setCoordinatorUrlSavedNotice] =
    useState(false);

  // Add / Edit Node modal state
  const [isNodeModalOpen, setIsNodeModalOpen] = useState(false);
  const [editingNode, setEditingNode] = useState<WorkerNode | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<WorkerNodeKind>("remote_helix");
  const [url, setUrl] = useState("");
  const [authMode, setAuthMode] = useState<"pairing" | "token">("pairing");
  const [pairingCode, setPairingCode] = useState("");
  const [authToken, setAuthToken] = useState("");
  const [importedDeviceId, setImportedDeviceId] = useState<string | null>(null);
  const [pairedBackends, setPairedBackends] = useState<RemoteBackend[]>([]);
  const [containerRuntime, setContainerRuntime] =
    useState<ContainerRuntimeKind>("docker");
  const [containerImage, setContainerImage] = useState("");
  const [containerNetwork, setContainerNetwork] = useState("");
  const [containerPort, setContainerPort] = useState("7878");
  const [containerEnvInput, setContainerEnvInput] = useState("");
  const [containerVolumesInput, setContainerVolumesInput] = useState("");
  const [containerExtraArgsInput, setContainerExtraArgsInput] = useState("");
  const [sshDestination, setSshDestination] = useState("");
  const [sshPort, setSshPort] = useState("");
  const [sshIdentityFile, setSshIdentityFile] = useState("");
  const [sshRemoteBinary, setSshRemoteBinary] = useState("");
  const [sshRemotePort, setSshRemotePort] = useState("7878");
  const [sshWorkingDir, setSshWorkingDir] = useState("");
  const [sshAutoStartServer, setSshAutoStartServer] = useState(true);
  const [labelsInput, setLabelsInput] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [propagateSkills, setPropagateSkills] = useState(false);
  const [syncSettingsAfterAdd, setSyncSettingsAfterAdd] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Sync Settings modal state
  const [syncNode, setSyncNode] = useState<WorkerNode | null>(null);
  const [syncOptions, setSyncOptions] = useState<
    Required<WorkerSettingsSyncOptions>
  >({
    includeUiSettings: true,
    includeAppearance: true,
    includeCustomThemes: true,
    includeFeatureFlags: true,
    includeDefaultAgentPreferences: true,
  });
  const [isSyncingSettings, setIsSyncingSettings] = useState(false);
  const [syncModalError, setSyncModalError] = useState<string | null>(null);
  const [syncModalResult, setSyncModalResult] =
    useState<WorkerSettingsSyncResult | null>(null);

  // Project Mappings modal state
  const [mappingNode, setMappingNode] = useState<WorkerNode | null>(null);
  const [mapProjectId, setMapProjectId] = useState("");
  const [mapWorkingDir, setMapWorkingDir] = useState("");
  const [mapSyncStrategy, setMapSyncStrategy] = useState<
    "git_remote" | "git_bundle" | "none"
  >("git_remote");
  const [isSavingMapping, setIsSavingMapping] = useState(false);

  const load = useCallback(async () => {
    try {
      const [nodeList, projectList, mappingList, advUrl] = await Promise.all([
        listWorkerNodes(),
        listProjects().catch(() => [] as Project[]),
        listProjectNodeMappings().catch(() => [] as ProjectNodeMapping[]),
        Promise.resolve(getCoordinatorAdvertiseUrl?.()).catch(() => null),
      ]);
      setNodes(nodeList);
      setProjects(projectList);
      setCoordinatorUrl(advUrl ?? "");
      setSavedCoordinatorUrl(advUrl ?? null);
      const grouped: Record<string, ProjectNodeMapping[]> = {};
      for (const m of mappingList) {
        if (!grouped[m.nodeId]) grouped[m.nodeId] = [];
        grouped[m.nodeId].push(m);
      }
      setMappingsByNode(grouped);
    } catch (err) {
      setError(String(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const closeNodeModal = useCallback(() => {
    setIsNodeModalOpen(false);
    setEditingNode(null);
    setName("");
    setKind("remote_helix");
    setUrl("");
    setAuthMode("pairing");
    setPairingCode("");
    setAuthToken("");
    setImportedDeviceId(null);
    setPairedBackends(
      listRemoteBackends().filter((b) => isValidServerUrl(b.url)),
    );
    setContainerRuntime("docker");
    setContainerImage("");
    setContainerNetwork("");
    setContainerPort("7878");
    setContainerEnvInput("");
    setContainerVolumesInput("");
    setContainerExtraArgsInput("");
    setSshDestination("");
    setSshPort("");
    setSshIdentityFile("");
    setSshRemoteBinary("");
    setSshRemotePort("7878");
    setSshWorkingDir("");
    setSshAutoStartServer(true);
    setLabelsInput("");
    setEnabled(true);
    setPropagateSkills(false);
    setSyncSettingsAfterAdd(false);
    setError(null);
  }, []);

  const openAddModal = () => {
    closeNodeModal();
    setIsNodeModalOpen(true);
  };

  const openEditModal = (node: WorkerNode) => {
    setEditingNode(node);
    setName(node.name);
    const resolvedKind: WorkerNodeKind =
      node.kind === "container_profile"
        ? "container_profile"
        : node.kind === "ssh_remote"
          ? "ssh_remote"
          : "remote_helix";
    setKind(resolvedKind);
    setUrl(node.url);
    setAuthMode("pairing");
    setPairingCode("");
    setAuthToken("");
    setImportedDeviceId(null);
    setPairedBackends(
      listRemoteBackends().filter((b) => isValidServerUrl(b.url)),
    );
    if (resolvedKind === "container_profile") {
      const cfg = parseContainerProfileConfig(node.configJson);
      setContainerRuntime(cfg.runtime);
      setContainerImage(cfg.image);
      setContainerNetwork(cfg.network ?? "");
      setContainerPort(String(cfg.port ?? 7878));
      setContainerEnvInput(formatEnvLines(cfg.env));
      setContainerVolumesInput((cfg.volumes ?? []).join("\n"));
      setContainerExtraArgsInput((cfg.extraArgs ?? []).join(" "));
      setSshDestination("");
      setSshPort("");
      setSshIdentityFile("");
      setSshRemoteBinary("");
      setSshRemotePort("7878");
      setSshWorkingDir("");
      setSshAutoStartServer(true);
    } else if (resolvedKind === "ssh_remote") {
      const cfg = parseSshWorkerConfig(node.configJson);
      setSshDestination(cfg.destination);
      setSshPort(cfg.port ? String(cfg.port) : "");
      setSshIdentityFile(cfg.identityFile ?? "");
      setSshRemoteBinary(cfg.remoteBinary ?? "");
      setSshRemotePort(String(cfg.remotePort ?? 7878));
      setSshWorkingDir(cfg.workingDir ?? "");
      setSshAutoStartServer(cfg.autoStartServer ?? true);
      setContainerRuntime("docker");
      setContainerImage("");
      setContainerNetwork("");
      setContainerPort("7878");
      setContainerEnvInput("");
      setContainerVolumesInput("");
      setContainerExtraArgsInput("");
    } else {
      setContainerRuntime("docker");
      setContainerImage("");
      setContainerNetwork("");
      setContainerPort("7878");
      setContainerEnvInput("");
      setContainerVolumesInput("");
      setContainerExtraArgsInput("");
      setSshDestination("");
      setSshPort("");
      setSshIdentityFile("");
      setSshRemoteBinary("");
      setSshRemotePort("7878");
      setSshWorkingDir("");
      setSshAutoStartServer(true);
    }
    setLabelsInput(node.labels.join(", "));
    setEnabled(node.enabled);
    setPropagateSkills(Boolean(node.propagateSkills));
    setSyncSettingsAfterAdd(false);
    setError(null);
    setIsNodeModalOpen(true);
  };

  const openSyncModal = (node: WorkerNode) => {
    setSyncNode(node);
    setSyncOptions({
      includeUiSettings: true,
      includeAppearance: true,
      includeCustomThemes: true,
      includeFeatureFlags: true,
      includeDefaultAgentPreferences: true,
    });
    setSyncModalError(null);
    setSyncModalResult(null);
  };

  const closeSyncModal = useCallback(() => {
    setSyncNode(null);
    setSyncModalError(null);
    setSyncModalResult(null);
  }, []);

  const openMappingsModal = (node: WorkerNode) => {
    setMappingNode(node);
    setMapProjectId(projects[0]?.id ?? "");
    setMapWorkingDir("");
    setMapSyncStrategy("git_remote");
    setError(null);
  };

  useEffect(() => {
    if (!isNodeModalOpen && !mappingNode && !syncNode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        if (document.querySelector('[data-searchable-select-popover="true"]')) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (syncNode) closeSyncModal();
        else if (mappingNode) setMappingNode(null);
        else closeNodeModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isNodeModalOpen, mappingNode, syncNode, closeNodeModal, closeSyncModal]);

  const handleSaveNode = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Worker node name is required.");
      return;
    }
    if (kind === "remote_helix") {
      if (!url.trim()) {
        setError("Server URL is required for Remote Helix nodes.");
        return;
      }
      const urlCheck = validateServerUrl(url);
      if (!urlCheck.ok) {
        setError(urlCheck.error);
        return;
      }
    }
    if (kind === "container_profile" && !containerImage.trim()) {
      setError("Container image is required for container profiles.");
      return;
    }
    if (kind === "ssh_remote" && !sshDestination.trim()) {
      setError("SSH destination is required for SSH remote worker nodes.");
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const labels = labelsInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      let configJson: string | undefined;
      if (kind === "container_profile") {
        const parsedPort = Number.parseInt(containerPort.trim(), 10);
        const env = parseEnvLines(containerEnvInput);
        const volumes = parseMultilineList(containerVolumesInput);
        const extraArgs = containerExtraArgsInput
          .trim()
          .split(/\s+/)
          .filter(Boolean);
        const profileConfig: ContainerProfileConfig = {
          runtime: containerRuntime,
          image: containerImage.trim(),
          port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 7878,
          ...(Object.keys(env).length > 0 ? { env } : {}),
          ...(volumes.length > 0 ? { volumes } : {}),
          ...(containerNetwork.trim()
            ? { network: containerNetwork.trim() }
            : {}),
          ...(extraArgs.length > 0 ? { extraArgs } : {}),
        };
        configJson = JSON.stringify(profileConfig);
      } else if (kind === "ssh_remote") {
        const parsedSshPort = sshPort.trim()
          ? Number.parseInt(sshPort.trim(), 10)
          : undefined;
        const parsedRemotePort = Number.parseInt(sshRemotePort.trim(), 10);
        const sshConfig: SshWorkerConfig = {
          destination: sshDestination.trim(),
          ...(parsedSshPort && Number.isFinite(parsedSshPort) && parsedSshPort > 0
            ? { port: parsedSshPort }
            : {}),
          ...(sshIdentityFile.trim()
            ? { identityFile: sshIdentityFile.trim() }
            : {}),
          ...(sshRemoteBinary.trim()
            ? { remoteBinary: sshRemoteBinary.trim() }
            : {}),
          remotePort:
            Number.isFinite(parsedRemotePort) && parsedRemotePort > 0
              ? parsedRemotePort
              : 7878,
          ...(sshWorkingDir.trim()
            ? { workingDir: sshWorkingDir.trim() }
            : {}),
          autoStartServer: sshAutoStartServer,
        };
        configJson = JSON.stringify(sshConfig);
      }

      const input = {
        name: trimmedName,
        kind,
        url: kind === "remote_helix" ? url.trim() : "",
        pairingCode:
          kind === "remote_helix" &&
          authMode === "pairing" &&
          pairingCode.trim()
            ? pairingCode.trim()
            : null,
        authToken:
          ((kind === "remote_helix" && authMode === "token") ||
            kind === "ssh_remote") &&
          authToken.trim()
            ? authToken.trim()
            : null,
        ...(kind === "remote_helix" && authMode === "token" && importedDeviceId
          ? { deviceId: importedDeviceId }
          : {}),
        labels,
        ...(configJson !== undefined ? { configJson } : {}),
        enabled,
        propagateSkills,
      };
      if (editingNode) {
        await updateWorkerNode(editingNode.id, input);
      } else {
        const created = await createWorkerNode(input);
        if (
          syncSettingsAfterAdd &&
          kind !== "container_profile" &&
          created?.id &&
          typeof syncSettingsToWorkerNode === "function"
        ) {
          try {
            const syncRes = await syncSettingsToWorkerNode(created.id);
            setSyncResults((prev) => ({ ...prev, [created.id]: syncRes }));
          } catch (syncErr) {
            setSyncResults((prev) => ({
              ...prev,
              [created.id]: {
                ok: false,
                nodeId: created.id,
                nodeName: created.name,
                appliedDomains: [],
                warnings: [],
                syncedAt: new Date().toISOString(),
                error: String(syncErr),
              },
            }));
          }
        }
      }
      closeNodeModal();
      await load();
    } catch (err) {
      setError(String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleProbe = async (node: WorkerNode) => {
    setProbingId(node.id);
    setError(null);
    try {
      const result = await probeWorkerNode(node.id);
      setProbeResults((prev) => ({ ...prev, [node.id]: result }));
      await load();
    } catch (err) {
      setError(String(err));
    } finally {
      setProbingId(null);
    }
  };

  const handleTogglePropagateSkills = async (node: WorkerNode) => {
    setTogglingSkillsId(node.id);
    setError(null);
    try {
      const updated = await setWorkerNodePropagateSkills(
        node.id,
        !node.propagateSkills,
      );
      setNodes((prev) =>
        prev.map((n) => (n.id === updated.id ? updated : n)),
      );
    } catch (err) {
      setError(String(err));
    } finally {
      setTogglingSkillsId(null);
    }
  };

  const handlePushSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!syncNode) return;
    setIsSyncingSettings(true);
    setSyncModalError(null);
    setSyncModalResult(null);
    try {
      const result = await syncSettingsToWorkerNode(syncNode.id, syncOptions);
      setSyncModalResult(result);
      setSyncResults((prev) => ({ ...prev, [syncNode.id]: result }));
    } catch (err) {
      const msg = String(err);
      setSyncModalError(msg);
      setSyncResults((prev) => ({
        ...prev,
        [syncNode.id]: {
          ok: false,
          nodeId: syncNode.id,
          nodeName: syncNode.name,
          appliedDomains: [],
          warnings: [],
          syncedAt: new Date().toISOString(),
          error: msg,
        },
      }));
    } finally {
      setIsSyncingSettings(false);
    }
  };

  const handleDeleteNode = async (id: string) => {
    setError(null);
    try {
      await deleteWorkerNode(id);
      setConfirmDeleteId(null);
      await load();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleSaveCoordinatorUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingCoordinatorUrl(true);
    setCoordinatorUrlSavedNotice(false);
    setError(null);
    try {
      const trimmed = coordinatorUrl.trim();
      if (trimmed) {
        const urlCheck = validateServerUrl(trimmed);
        if (!urlCheck.ok) {
          setError(urlCheck.error);
          setIsSavingCoordinatorUrl(false);
          return;
        }
      }
      const updated = await setCoordinatorAdvertiseUrl(trimmed || null);
      setCoordinatorUrl(updated ?? "");
      setSavedCoordinatorUrl(updated ?? null);
      setCoordinatorUrlSavedNotice(true);
    } catch (err) {
      setError(String(err));
    } finally {
      setIsSavingCoordinatorUrl(false);
    }
  };

  const handleSaveMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mappingNode || !mapProjectId || !mapWorkingDir.trim()) {
      setError("Select a project and enter its remote working directory.");
      return;
    }
    setIsSavingMapping(true);
    setError(null);
    try {
      await upsertProjectNodeMapping({
        projectId: mapProjectId,
        nodeId: mappingNode.id,
        remoteWorkingDir: mapWorkingDir.trim(),
        syncStrategy: mapSyncStrategy,
      });
      setMapWorkingDir("");
      await load();
    } catch (err) {
      setError(String(err));
    } finally {
      setIsSavingMapping(false);
    }
  };

  const handleDeleteMapping = async (mappingId: string) => {
    try {
      await deleteProjectNodeMapping(mappingId);
      await load();
    } catch (err) {
      setError(String(err));
    }
  };

  const projectNameById = new Map(projects.map((p) => [p.id, p.name]));

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            Worker Nodes
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Connect peer <span className="font-mono">helix-server</span>{" "}
            machines (Windows, macOS, Linux) so Teamwork can dispatch parallel
            cross-platform verification and build tasks.
          </p>
        </div>
        <Button type="button" size="xs" onClick={openAddModal}>
          <Plus className="w-3.5 h-3.5 mr-1" />
          Add Node
        </Button>
      </div>

      {error && !isNodeModalOpen && !mappingNode && !syncNode && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span className="break-all">{error}</span>
        </div>
      )}

      <form
        onSubmit={handleSaveCoordinatorUrl}
        className="rounded-lg border border-border bg-card/40 p-3 space-y-2"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <label
              htmlFor="coordinator-advertise-url"
              className="text-xs font-medium text-foreground"
            >
              Coordinator Advertise URL
            </label>
            <p className="text-[11px] text-muted-foreground">
              Reachable HTTP(S) URL of this machine&apos;s{" "}
              <span className="font-mono">helix-server</span> so remote worker
              nodes can reach Teamwork MCP and Git Bundle endpoints.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Input
            id="coordinator-advertise-url"
            aria-label="Coordinator Advertise URL"
            type="text"
            value={coordinatorUrl}
            onChange={(e) => {
              setCoordinatorUrl(e.target.value);
              setCoordinatorUrlSavedNotice(false);
            }}
            placeholder="http://192.168.1.50:7420"
            className="h-7 text-xs font-mono flex-1"
          />
          <Button
            type="submit"
            size="xs"
            variant="outline"
            disabled={
              isSavingCoordinatorUrl ||
              coordinatorUrl.trim() === (savedCoordinatorUrl ?? "")
            }
          >
            {isSavingCoordinatorUrl ? "Saving…" : "Save"}
          </Button>
          {coordinatorUrlSavedNotice && (
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-500">
              <Check className="w-3 h-3" />
              Saved
            </span>
          )}
        </div>
      </form>

      {nodes.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-6 text-center space-y-2">
          <Server className="w-6 h-6 mx-auto text-muted-foreground/70" />
          <p className="text-xs font-medium text-foreground">
            No worker nodes configured
          </p>
          <p className="text-[11px] text-muted-foreground max-w-sm mx-auto">
            Add a peer machine running{" "}
            <span className="font-mono">helix-server</span> using its URL and
            pairing code to run Teamwork tasks across multiple operating
            systems.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {nodes.map((node) => {
            const probe = probeResults[node.id];
            const syncRes = syncResults[node.id];
            const osLabel = formatOsBadge(node);
            const versionLabel = formatVersionBadge(
              probe?.capabilities?.version ?? node.version,
            );
            const nodeMappings = mappingsByNode[node.id] ?? [];
            const isContainer = node.kind === "container_profile";
            const isSsh = node.kind === "ssh_remote";
            const containerCfg = isContainer
              ? parseContainerProfileConfig(node.configJson)
              : null;
            const sshCfg = isSsh
              ? parseSshWorkerConfig(node.configJson)
              : null;
            return (
              <div
                key={node.id}
                className="rounded-lg border border-border bg-card/50 p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      {isContainer ? (
                        <Container className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      ) : isSsh ? (
                        <Terminal className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      ) : (
                        <Server className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      )}
                      <span className="text-xs font-semibold text-foreground truncate">
                        {node.name}
                      </span>
                      {osLabel && (
                        <Badge variant="secondary" className="text-[10px]">
                          {osLabel}
                        </Badge>
                      )}
                      {versionLabel && (
                        <Badge
                          variant="secondary"
                          className="text-[10px] font-mono"
                          title={`Helix Server ${versionLabel}`}
                        >
                          {versionLabel}
                        </Badge>
                      )}
                      {isContainer ? (
                        <Badge variant="outline" className="text-[10px]">
                          {containerCfg?.runtime ?? "docker"}
                        </Badge>
                      ) : isSsh ? (
                        <Badge variant="outline" className="text-[10px]">
                          SSH Tunnel
                        </Badge>
                      ) : (
                        <Badge
                          variant={node.hasToken ? "outline" : "destructive"}
                          className="text-[10px]"
                        >
                          {node.hasToken ? "Paired" : "No token"}
                        </Badge>
                      )}
                      {node.propagateSkills && (
                        <Badge
                          variant="secondary"
                          className="text-[10px]"
                          title="Enabled coordinator skills are materialized on this worker during dispatch"
                        >
                          Skills sync
                        </Badge>
                      )}
                      {!node.enabled && (
                        <Badge variant="outline" className="text-[10px]">
                          Disabled
                        </Badge>
                      )}
                    </div>
                    {isContainer && containerCfg?.image ? (
                      <p className="text-[11px] font-mono text-muted-foreground truncate">
                        {containerCfg.image}
                        {containerCfg.network
                          ? ` • net:${containerCfg.network}`
                          : ""}
                      </p>
                    ) : isSsh && sshCfg?.destination ? (
                      <p className="text-[11px] font-mono text-muted-foreground truncate">
                        ssh://{sshCfg.destination}
                        {sshCfg.port ? `:${sshCfg.port}` : ""}
                        {` → 127.0.0.1:${sshCfg.remotePort ?? 7878}`}
                      </p>
                    ) : (
                      node.url && (
                        <p className="text-[11px] font-mono text-muted-foreground truncate">
                          {node.url}
                        </p>
                      )
                    )}
                    {(node.labels.length > 0 || nodeMappings.length > 0) && (
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        {node.labels.map((lbl) => (
                          <span
                            key={lbl}
                            className="px-1.5 py-0.5 rounded bg-muted text-[10px] text-muted-foreground font-mono"
                          >
                            {lbl}
                          </span>
                        ))}
                        {nodeMappings.length > 0 && (
                          <span className="text-[10px] text-muted-foreground">
                            • {nodeMappings.length} project{" "}
                            {nodeMappings.length === 1 ? "mapping" : "mappings"}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1 flex-wrap justify-end shrink-0">
                    {!isContainer && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={probingId === node.id}
                        onClick={() => void handleProbe(node)}
                        title="Test connection & discover capabilities"
                      >
                        <Activity className="w-3 h-3 mr-1" />
                        {probingId === node.id ? "Testing…" : "Test"}
                      </Button>
                    )}
                    {!isContainer && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => openSyncModal(node)}
                        aria-label={`Sync settings to ${node.name}`}
                        title="Push coordinator settings & defaults to this worker"
                      >
                        <RefreshCw className="w-3 h-3 mr-1" />
                        Sync Settings
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="xs"
                      variant={node.propagateSkills ? "secondary" : "outline"}
                      disabled={togglingSkillsId === node.id}
                      onClick={() => void handleTogglePropagateSkills(node)}
                      aria-label={`Propagate skills to ${node.name}`}
                      aria-pressed={Boolean(node.propagateSkills)}
                      title="Toggle propagating enabled coordinator skills during remote dispatch"
                    >
                      <Sparkles className="w-3 h-3 mr-1" />
                      {node.propagateSkills ? "Skills: On" : "Skills: Off"}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => openMappingsModal(node)}
                      title="Configure remote project paths"
                    >
                      <FolderGit2 className="w-3 h-3 mr-1" />
                      Paths
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => openEditModal(node)}
                      aria-label={`Edit ${node.name}`}
                    >
                      <Pencil className="w-3 h-3" />
                    </Button>
                    {confirmDeleteId === node.id ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="destructive"
                        onClick={() => void handleDeleteNode(node.id)}
                      >
                        Confirm
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => setConfirmDeleteId(node.id)}
                        aria-label={`Delete ${node.name}`}
                      >
                        <Trash2 className="w-3 h-3 text-destructive" />
                      </Button>
                    )}
                  </div>
                </div>

                {probe && (
                  <div
                    className={`rounded-md px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2 ${
                      probe.online
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                        : "bg-destructive/10 text-destructive border border-destructive/20"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      {probe.online ? (
                        <Check className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="truncate">
                        {probe.online
                          ? `Online${
                              probe.capabilities
                                ? ` • ${probe.capabilities.agents.length} agent(s) • git ${
                                    probe.capabilities.gitAvailable
                                      ? "ready"
                                      : "missing"
                                  }`
                                : ""
                            }`
                          : probe.error || "Unreachable"}
                      </span>
                    </span>
                  </div>
                )}
                {syncRes && (
                  <div
                    className={`rounded-md px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2 ${
                      syncRes.ok
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                        : "bg-destructive/10 text-destructive border border-destructive/20"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      {syncRes.ok ? (
                        <Check className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="truncate">
                        {syncRes.ok
                          ? `Settings synced${
                              syncRes.appliedDomains.length > 0
                                ? ` (${syncRes.appliedDomains.join(", ")})`
                                : ""
                            }${
                              syncRes.warnings.length > 0
                                ? ` • ${syncRes.warnings.length} warning(s)`
                                : ""
                            }`
                          : syncRes.error || "Settings sync failed"}
                      </span>
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {isNodeModalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label={editingNode ? "Edit Worker Node" : "Add Worker Node"}
          >
            <div className="w-full max-w-md max-h-[85vh] flex flex-col rounded-xl border border-border bg-background shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
                <h4 className="text-sm font-semibold">
                  {editingNode ? "Edit Worker Node" : "Add Worker Node"}
                </h4>
                <button
                  type="button"
                  onClick={closeNodeModal}
                  className="text-muted-foreground hover:text-foreground"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form
                onSubmit={handleSaveNode}
                className="p-4 space-y-3 overflow-y-auto"
              >
                {error && (
                  <div className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
                    {error}
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-xs font-medium" htmlFor="wn-name">
                    Name
                  </label>
                  <Input
                    id="wn-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Mac Mini, Ubuntu Runner"
                    autoFocus
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium" htmlFor="wn-kind">
                    Node Type
                  </label>
                  <SearchableConfigSelect
                    id="wn-kind"
                    ariaLabel="Node Type"
                    optionName="Node Type"
                    choices={WORKER_NODE_KIND_CHOICES}
                    value={kind}
                    variant="form"
                    onChange={(val) => setKind(val as WorkerNodeKind)}
                  />
                </div>

                {kind === "ssh_remote" && (
                  <>
                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium"
                        htmlFor="wn-ssh-destination"
                      >
                        SSH Destination
                      </label>
                      <Input
                        id="wn-ssh-destination"
                        value={sshDestination}
                        onChange={(e) => setSshDestination(e.target.value)}
                        placeholder="user@host or ~/.ssh/config alias"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label
                          className="text-xs font-medium"
                          htmlFor="wn-ssh-port"
                        >
                          SSH Port (optional)
                        </label>
                        <Input
                          id="wn-ssh-port"
                          type="number"
                          min={1}
                          max={65535}
                          value={sshPort}
                          onChange={(e) => setSshPort(e.target.value)}
                          placeholder="22"
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          className="text-xs font-medium"
                          htmlFor="wn-ssh-remote-port"
                        >
                          Remote Server Port
                        </label>
                        <Input
                          id="wn-ssh-remote-port"
                          type="number"
                          min={1}
                          max={65535}
                          value={sshRemotePort}
                          onChange={(e) => setSshRemotePort(e.target.value)}
                          placeholder="7878"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium"
                        htmlFor="wn-ssh-identity-file"
                      >
                        Identity File (optional)
                      </label>
                      <Input
                        id="wn-ssh-identity-file"
                        value={sshIdentityFile}
                        onChange={(e) => setSshIdentityFile(e.target.value)}
                        placeholder="~/.ssh/id_ed25519"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium"
                        htmlFor="wn-ssh-remote-binary"
                      >
                        Remote Binary Path (optional)
                      </label>
                      <Input
                        id="wn-ssh-remote-binary"
                        value={sshRemoteBinary}
                        onChange={(e) => setSshRemoteBinary(e.target.value)}
                        placeholder="helix-server"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium"
                        htmlFor="wn-ssh-working-dir"
                      >
                        Default Remote Working Dir (optional)
                      </label>
                      <Input
                        id="wn-ssh-working-dir"
                        value={sshWorkingDir}
                        onChange={(e) => setSshWorkingDir(e.target.value)}
                        placeholder="/home/user/workspace"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium"
                        htmlFor="wn-ssh-auth-token"
                      >
                        Auth Token (optional)
                      </label>
                      <Input
                        id="wn-ssh-auth-token"
                        type="password"
                        value={authToken}
                        onChange={(e) => setAuthToken(e.target.value)}
                        placeholder="Leave blank to auto-seed ephemeral token"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs">
                      <input
                        id="wn-ssh-auto-start"
                        type="checkbox"
                        checked={sshAutoStartServer}
                        onChange={(e) =>
                          setSshAutoStartServer(e.target.checked)
                        }
                      />
                      Auto-start remote helix-server if not running
                    </label>
                  </>
                )}

                {kind === "container_profile" && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label
                          className="text-xs font-medium"
                          htmlFor="wn-container-runtime"
                        >
                          Container Runtime
                        </label>
                        <SearchableConfigSelect
                          id="wn-container-runtime"
                          ariaLabel="Container Runtime"
                          optionName="Container Runtime"
                          choices={CONTAINER_RUNTIME_CHOICES}
                          value={containerRuntime}
                          variant="form"
                          onChange={(val) =>
                            setContainerRuntime(val as ContainerRuntimeKind)
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          className="text-xs font-medium"
                          htmlFor="wn-container-port"
                        >
                          Container Port
                        </label>
                        <Input
                          id="wn-container-port"
                          type="number"
                          min={1}
                          max={65535}
                          value={containerPort}
                          onChange={(e) => setContainerPort(e.target.value)}
                          placeholder="7878"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium"
                        htmlFor="wn-container-image"
                      >
                        Container Image
                      </label>
                      <Input
                        id="wn-container-image"
                        value={containerImage}
                        onChange={(e) => setContainerImage(e.target.value)}
                        placeholder="helix-worker:latest"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium"
                        htmlFor="wn-container-network"
                      >
                        Network (optional)
                      </label>
                      <Input
                        id="wn-container-network"
                        value={containerNetwork}
                        onChange={(e) => setContainerNetwork(e.target.value)}
                        placeholder="e.g. bridge, host, or custom network"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium"
                        htmlFor="wn-container-env"
                      >
                        Environment Variables (KEY=VALUE, one per line)
                      </label>
                      <textarea
                        id="wn-container-env"
                        rows={2}
                        value={containerEnvInput}
                        onChange={(e) => setContainerEnvInput(e.target.value)}
                        placeholder={"RUST_LOG=info\nANTHROPIC_API_KEY=..."}
                        className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium"
                        htmlFor="wn-container-volumes"
                      >
                        Volumes (one per line)
                      </label>
                      <textarea
                        id="wn-container-volumes"
                        rows={2}
                        value={containerVolumesInput}
                        onChange={(e) =>
                          setContainerVolumesInput(e.target.value)
                        }
                        placeholder="/host/cache:/root/.cargo"
                        className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium"
                        htmlFor="wn-container-extra-args"
                      >
                        Extra Args (optional)
                      </label>
                      <Input
                        id="wn-container-extra-args"
                        value={containerExtraArgsInput}
                        onChange={(e) =>
                          setContainerExtraArgsInput(e.target.value)
                        }
                        placeholder="e.g. --cpus=4 --memory=8g"
                      />
                    </div>
                  </>
                )}

                {kind === "remote_helix" && (
                  <>
                    {!editingNode && pairedBackends.length > 0 && (
                      <div className="rounded-lg border border-border/70 bg-muted/30 p-2.5 space-y-1.5">
                        <p className="text-[11px] font-medium text-foreground">
                          Import from Paired Backends
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Already paired this server under Backends &amp; Paired
                          Devices? Click to prefill URL &amp; credentials:
                        </p>
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {pairedBackends.map((b) => (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => {
                                if (!name.trim()) setName(b.name);
                                setUrl(b.url);
                                setAuthMode("token");
                                setAuthToken(b.token);
                                setImportedDeviceId(getDeviceId());
                              }}
                              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-border bg-background hover:bg-accent text-[11px] font-medium text-foreground cursor-pointer transition-colors"
                            >
                              <Server className="h-3 w-3 text-primary" />
                              <span>{b.name}</span>
                              <span className="text-[10px] text-muted-foreground font-mono">
                                {b.url}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="text-xs font-medium" htmlFor="wn-url">
                        Server URL
                      </label>
                      <Input
                        id="wn-url"
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        placeholder="http://100.x.y.z:7420"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium">
                          Authentication
                          {editingNode?.hasToken && (
                            <span className="text-[11px] font-normal text-muted-foreground ml-1.5">
                              (leave blank to keep existing token)
                            </span>
                          )}
                        </label>
                        <div className="flex items-center gap-1 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setAuthMode("pairing")}
                            className={`px-2 py-0.5 rounded ${
                              authMode === "pairing"
                                ? "bg-primary/15 text-primary font-medium"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            Pairing Code
                          </button>
                          <button
                            type="button"
                            onClick={() => setAuthMode("token")}
                            className={`px-2 py-0.5 rounded ${
                              authMode === "token"
                                ? "bg-primary/15 text-primary font-medium"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            Bearer Token
                          </button>
                        </div>
                      </div>
                      {authMode === "pairing" ? (
                        <Input
                          value={pairingCode}
                          onChange={(e) => setPairingCode(e.target.value)}
                          placeholder="6-digit pairing code from peer helix-server"
                        />
                      ) : (
                        <Input
                          type="password"
                          value={authToken}
                          onChange={(e) => setAuthToken(e.target.value)}
                          placeholder="Existing paired device token"
                        />
                      )}
                    </div>
                  </>
                )}

                <div className="space-y-1">
                  <label className="text-xs font-medium" htmlFor="wn-labels">
                    Labels (comma-separated)
                  </label>
                  <Input
                    id="wn-labels"
                    value={labelsInput}
                    onChange={(e) => setLabelsInput(e.target.value)}
                    placeholder="e.g. macos, arm64, xcode"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                  />
                  Enabled for Teamwork dispatch
                </label>

                <label className="flex items-start gap-2 text-xs">
                  <input
                    id="wn-propagate-skills"
                    type="checkbox"
                    className="mt-0.5"
                    checked={propagateSkills}
                    onChange={(e) => setPropagateSkills(e.target.checked)}
                  />
                  <span>
                    <span className="font-medium text-foreground">
                      Propagate local agent skills
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      Temporarily materialize enabled coordinator skills under{" "}
                      <span className="font-mono">.agents/skills/</span> during
                      remote dispatch.
                    </span>
                  </span>
                </label>

                {!editingNode && kind !== "container_profile" && (
                  <label className="flex items-start gap-2 text-xs">
                    <input
                      id="wn-sync-after-add"
                      type="checkbox"
                      className="mt-0.5"
                      checked={syncSettingsAfterAdd}
                      onChange={(e) =>
                        setSyncSettingsAfterAdd(e.target.checked)
                      }
                    />
                    <span>
                      <span className="font-medium text-foreground">
                        Push coordinator settings &amp; defaults after adding
                      </span>
                      <span className="block text-[11px] text-muted-foreground">
                        Sync UI settings, themes, and portable agent defaults
                        (secrets &amp; local paths excluded).
                      </span>
                    </span>
                  </label>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={closeNodeModal}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="xs" disabled={isSaving}>
                    {isSaving
                      ? "Saving…"
                      : editingNode
                        ? "Save Changes"
                        : "Add Worker Node"}
                  </Button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {mappingNode &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Project Paths for ${mappingNode.name}`}
          >
            <div className="w-full max-w-lg rounded-xl border border-border bg-background shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-border">
                <div>
                  <h4 className="text-sm font-semibold">
                    Project Paths — {mappingNode.name}
                  </h4>
                  <p className="text-[11px] text-muted-foreground">
                    Map local projects to their repository checkout path on this
                    node.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMappingNode(null)}
                  className="text-muted-foreground hover:text-foreground"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-4">
                {error && (
                  <div className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
                    {error}
                  </div>
                )}

                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {(mappingsByNode[mappingNode.id] ?? []).length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No project paths mapped for this node yet.
                    </p>
                  ) : (
                    (mappingsByNode[mappingNode.id] ?? []).map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-border px-2.5 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium truncate">
                            {projectNameById.get(m.projectId) ?? m.projectId}
                          </div>
                          <div className="text-[11px] font-mono text-muted-foreground truncate">
                            {m.remoteWorkingDir}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Badge variant="outline" className="text-[10px]">
                            {m.syncStrategy}
                          </Badge>
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() => void handleDeleteMapping(m.id)}
                            aria-label="Remove mapping"
                          >
                            <Trash2 className="w-3 h-3 text-destructive" />
                          </Button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <form
                  onSubmit={handleSaveMapping}
                  className="border-t border-border pt-3 space-y-2.5"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium"
                        htmlFor="pm-project"
                      >
                        Project
                      </label>
                      <SearchableConfigSelect
                        id="pm-project"
                        ariaLabel="Project"
                        optionName="Project"
                        choices={projects.map((p) => ({
                          value: p.id,
                          name: p.name,
                        }))}
                        value={mapProjectId}
                        placeholder="No projects available"
                        disabled={projects.length === 0}
                        variant="form"
                        onChange={setMapProjectId}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium" htmlFor="pm-sync">
                        Sync Strategy
                      </label>
                      <SearchableConfigSelect
                        id="pm-sync"
                        ariaLabel="Sync Strategy"
                        optionName="Sync Strategy"
                        choices={SYNC_STRATEGY_CHOICES}
                        value={mapSyncStrategy}
                        variant="form"
                        onChange={(val) =>
                          setMapSyncStrategy(
                            val as "git_remote" | "git_bundle" | "none",
                          )
                        }
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium" htmlFor="pm-dir">
                      Remote Repository Path
                    </label>
                    <Input
                      id="pm-dir"
                      value={mapWorkingDir}
                      onChange={(e) => setMapWorkingDir(e.target.value)}
                      placeholder="/Users/you/dev/my-repo or C:\dev\my-repo"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => setMappingNode(null)}
                    >
                      Close
                    </Button>
                    <Button
                      type="submit"
                      size="xs"
                      disabled={isSavingMapping || projects.length === 0}
                    >
                      {isSavingMapping ? "Saving…" : "Save Mapping"}
                    </Button>
                  </div>
                </form>
              </div>
            </div>
          </div>,
          document.body,
        )}
      {syncNode &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Sync Settings to ${syncNode.name}`}
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-background shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-border">
                <div>
                  <h4 className="text-sm font-semibold">
                    Sync Settings — {syncNode.name}
                  </h4>
                  <p className="text-[11px] text-muted-foreground">
                    Push coordinator settings &amp; portable defaults to this
                    worker node.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeSyncModal}
                  className="text-muted-foreground hover:text-foreground"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handlePushSettings} className="p-4 space-y-3">
                {syncModalError && (
                  <div className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
                    {syncModalError}
                  </div>
                )}

                {syncModalResult && (
                  <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-xs text-emerald-600 dark:text-emerald-400 space-y-1">
                    <div className="flex items-center gap-1.5 font-medium">
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Synced{" "}
                        {syncModalResult.appliedDomains.length > 0
                          ? syncModalResult.appliedDomains.join(", ")
                          : "settings"}{" "}
                        to {syncNode.name}
                      </span>
                    </div>
                    {syncModalResult.warnings.length > 0 && (
                      <ul className="list-disc pl-4 text-[11px] text-amber-600 dark:text-amber-400 space-y-0.5">
                        {syncModalResult.warnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-xs font-medium text-foreground">
                    Select settings to push
                  </p>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={syncOptions.includeUiSettings}
                      onChange={(e) =>
                        setSyncOptions((prev) => ({
                          ...prev,
                          includeUiSettings: e.target.checked,
                        }))
                      }
                    />
                    UI Settings (chat display, alerts, worktree defaults)
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={syncOptions.includeAppearance}
                      onChange={(e) =>
                        setSyncOptions((prev) => ({
                          ...prev,
                          includeAppearance: e.target.checked,
                        }))
                      }
                    />
                    Appearance (color mode, presets, accent, font size)
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={syncOptions.includeCustomThemes}
                      onChange={(e) =>
                        setSyncOptions((prev) => ({
                          ...prev,
                          includeCustomThemes: e.target.checked,
                        }))
                      }
                    />
                    Custom Themes
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={syncOptions.includeFeatureFlags}
                      onChange={(e) =>
                        setSyncOptions((prev) => ({
                          ...prev,
                          includeFeatureFlags: e.target.checked,
                        }))
                      }
                    />
                    Feature Flags (skills catalog injection)
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={syncOptions.includeDefaultAgentPreferences}
                      onChange={(e) =>
                        setSyncOptions((prev) => ({
                          ...prev,
                          includeDefaultAgentPreferences: e.target.checked,
                        }))
                      }
                    />
                    Default Agent Preferences (portable model/mode options)
                  </label>
                </div>

                <p className="text-[11px] text-muted-foreground rounded-md border border-border/70 bg-muted/30 px-2.5 py-2">
                  Secrets, auth tokens, paired devices, and local filesystem
                  paths are automatically excluded.
                </p>

                <div className="flex justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={closeSyncModal}
                  >
                    Close
                  </Button>
                  <Button
                    type="submit"
                    size="xs"
                    disabled={
                      isSyncingSettings ||
                      (!syncOptions.includeUiSettings &&
                        !syncOptions.includeAppearance &&
                        !syncOptions.includeCustomThemes &&
                        !syncOptions.includeFeatureFlags &&
                        !syncOptions.includeDefaultAgentPreferences)
                    }
                  >
                    {isSyncingSettings ? "Syncing…" : "Push Settings"}
                  </Button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
