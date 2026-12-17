import { useEffect, useState } from "react";
import { Cloud, Loader2, RefreshCw, Save, Trash2 } from "lucide-react";
import type {
  AgentConnection,
  DevinOrgResources,
  ProjectDevinConfig,
} from "../types";
import {
  deleteProjectDevinConfig,
  getProjectDevinConfig,
  listDevinOrgResources,
  updateProjectDevinConfig,
} from "../api";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface DevinProjectConfigCardProps {
  projectId: string;
  agents: AgentConnection[];
}

export default function DevinProjectConfigCard({
  projectId,
  agents,
}: DevinProjectConfigCardProps) {
  const devinAgents = agents.filter((a) => a.transport === "devin-cloud");
  const [selectedAgentId, setSelectedAgentId] = useState<string>("");
  const [orgId, setOrgId] = useState("");
  const [reposText, setReposText] = useState("");
  const [playbookId, setPlaybookId] = useState("");
  const [playbookTitle, setPlaybookTitle] = useState("");
  const [snapshotId, setSnapshotId] = useState("");
  const [snapshotName, setSnapshotName] = useState("");
  const [maxAcuText, setMaxAcuText] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [hasSavedConfig, setHasSavedConfig] = useState(false);

  const [resources, setResources] = useState<DevinOrgResources | null>(null);
  const [isLoadingResources, setIsLoadingResources] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedAgentId && devinAgents.length > 0) {
      setSelectedAgentId(devinAgents[0].id);
    }
  }, [devinAgents, selectedAgentId]);

  useEffect(() => {
    let cancelled = false;
    setStatusMsg(null);
    setErrorMsg(null);
    setResources(null);
    Promise.resolve(
      typeof getProjectDevinConfig === "function"
        ? getProjectDevinConfig(projectId)
        : null,
    )
      .then((cfg) => {
        if (cancelled) return;
        if (cfg) {
          setHasSavedConfig(true);
          setOrgId(cfg.orgId || "");
          setReposText((cfg.repos || []).join(", "));
          setPlaybookId(cfg.playbookId || "");
          setPlaybookTitle(cfg.playbookTitle || "");
          setSnapshotId(cfg.snapshotId || "");
          setSnapshotName(cfg.snapshotName || "");
          setMaxAcuText(
            typeof cfg.maxAcuLimit === "number" ? String(cfg.maxAcuLimit) : "",
          );
          setTagsText((cfg.tags || []).join(", "));
        } else {
          setHasSavedConfig(false);
          setOrgId("");
          setReposText("");
          setPlaybookId("");
          setPlaybookTitle("");
          setSnapshotId("");
          setSnapshotName("");
          setMaxAcuText("");
          setTagsText("");
        }
      })
      .catch(() => {
        if (!cancelled) setHasSavedConfig(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  if (devinAgents.length === 0 && !hasSavedConfig) {
    return null;
  }

  const handleLoadResources = async () => {
    const agentId = selectedAgentId || devinAgents[0]?.id;
    if (!agentId) {
      setErrorMsg("Add a Devin Cloud agent in Settings first.");
      return;
    }
    setIsLoadingResources(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await listDevinOrgResources(agentId, orgId.trim() || null);
      setResources(res);
      setStatusMsg(
        `Loaded ${res.repositories.length} repos, ${res.playbooks.length} playbooks, ${res.blueprints.length} VM templates.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoadingResources(false);
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const repos = reposText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const tags = tagsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const parsedAcu = maxAcuText.trim() ? Number(maxAcuText.trim()) : null;
      const maxAcuLimit =
        parsedAcu !== null && Number.isFinite(parsedAcu) && parsedAcu > 0
          ? Math.floor(parsedAcu)
          : null;

      const payload: ProjectDevinConfig = {
        projectId,
        orgId: orgId.trim(),
        repos,
        playbookId: playbookId.trim(),
        playbookTitle: playbookTitle.trim(),
        snapshotId: snapshotId.trim(),
        snapshotName: snapshotName.trim(),
        maxAcuLimit,
        tags,
        updatedAt: new Date().toISOString(),
      };
      await updateProjectDevinConfig(payload);
      setHasSavedConfig(true);
      setStatusMsg("Saved Devin Cloud project defaults.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleClear = async () => {
    setIsSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await deleteProjectDevinConfig(projectId);
      setHasSavedConfig(false);
      setOrgId("");
      setReposText("");
      setPlaybookId("");
      setPlaybookTitle("");
      setSnapshotId("");
      setSnapshotName("");
      setMaxAcuText("");
      setTagsText("");
      setStatusMsg("Cleared Devin Cloud project defaults.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="py-4 first:pt-0">
    <div className="rounded-lg border border-border bg-card/60 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cloud className="h-4 w-4 text-primary" />
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Devin Cloud Defaults
            </h3>
            <p className="text-xs text-muted-foreground">
              Automatically applied when starting Devin Cloud sessions in this
              project.
            </p>
          </div>
        </div>
        {devinAgents.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleLoadResources}
            disabled={isLoadingResources}
            className="h-7 text-xs gap-1.5"
          >
            {isLoadingResources ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Load Org Resources
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">
            Organization ID (override)
          </label>
          <Input
            aria-label="Project Devin Organization ID"
            className="font-mono text-xs h-8"
            placeholder="Inherits from Devin Cloud agent if blank"
            value={orgId}
            onChange={(e) => setOrgId(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">
            Repositories (comma-separated)
          </label>
          <Input
            aria-label="Project Devin Repositories"
            className="font-mono text-xs h-8"
            placeholder="my-org/desktop-app"
            value={reposText}
            onChange={(e) => setReposText(e.target.value)}
          />
          {resources && resources.repositories.length > 0 && (
            <select
              aria-label="Add Devin repository"
              className="w-full h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground"
              value=""
              onChange={(e) => {
                const picked = e.target.value;
                if (!picked) return;
                const current = reposText
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean);
                if (!current.includes(picked)) {
                  setReposText([...current, picked].join(", "));
                }
              }}
            >
              <option value="">+ Add from org repositories…</option>
              {resources.repositories.map((r) => (
                <option key={r.fullName} value={r.fullName}>
                  {r.fullName}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">
            Default Playbook / Skill
          </label>
          {resources && resources.playbooks.length > 0 ? (
            <select
              aria-label="Project Devin Playbook"
              className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
              value={playbookId}
              onChange={(e) => {
                const id = e.target.value;
                setPlaybookId(id);
                const match = resources.playbooks.find(
                  (p) => p.playbookId === id,
                );
                setPlaybookTitle(match?.title || "");
              }}
            >
              <option value="">None (default)</option>
              {resources.playbooks.map((pb) => (
                <option key={pb.playbookId} value={pb.playbookId}>
                  {pb.title}
                </option>
              ))}
            </select>
          ) : (
            <Input
              aria-label="Project Devin Playbook ID"
              className="font-mono text-xs h-8"
              placeholder="playbook_..."
              value={playbookId}
              onChange={(e) => setPlaybookId(e.target.value)}
            />
          )}
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">
            Default VM Template / Snapshot
          </label>
          {resources && resources.blueprints.length > 0 ? (
            <select
              aria-label="Project Devin VM Template"
              className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
              value={snapshotId}
              onChange={(e) => {
                const id = e.target.value;
                setSnapshotId(id);
                const match = resources.blueprints.find((b) => b.id === id);
                setSnapshotName(match?.name || "");
              }}
            >
              <option value="">Default VM</option>
              {resources.blueprints.map((bp) => (
                <option key={bp.id} value={bp.id}>
                  {bp.name}
                </option>
              ))}
            </select>
          ) : (
            <Input
              aria-label="Project Devin Snapshot ID"
              className="font-mono text-xs h-8"
              placeholder="snapshot_..."
              value={snapshotId}
              onChange={(e) => setSnapshotId(e.target.value)}
            />
          )}
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">
            Max ACU Limit (optional)
          </label>
          <Input
            aria-label="Project Devin Max ACU Limit"
            type="number"
            min={1}
            className="font-mono text-xs h-8"
            placeholder="Unlimited"
            value={maxAcuText}
            onChange={(e) => setMaxAcuText(e.target.value)}
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">
            Default Tags (comma-separated)
          </label>
          <Input
            aria-label="Project Devin Tags"
            className="font-mono text-xs h-8"
            placeholder="desktop-app, mac-win-tests"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
          />
        </div>
      </div>

      {errorMsg && (
        <p className="text-xs text-destructive" role="alert">
          {errorMsg}
        </p>
      )}
      {statusMsg && (
        <p className="text-xs text-muted-foreground">{statusMsg}</p>
      )}

      <div className="flex items-center gap-2 pt-1">
        <Button
          type="button"
          size="sm"
          onClick={handleSave}
          disabled={isSaving}
          className="h-7 text-xs gap-1.5"
        >
          {isSaving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          Save Devin Defaults
        </Button>
        {hasSavedConfig && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleClear}
            disabled={isSaving}
            className="h-7 text-xs gap-1.5 text-muted-foreground hover:text-destructive"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </Button>
        )}
      </div>
    </div>
    </div>
  );
}
