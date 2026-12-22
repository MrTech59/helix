import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowDownToLine,
  CheckCircle2,
  Eye,
  FolderOpen,
  Loader2,
  RefreshCw,
  Server,
  X,
} from "lucide-react";
import { listWorkerNodes, pickDirectory } from "../api";
import { isLocalBackend } from "../backend";
import type { WorkerNode } from "../types";
import {
  DEFAULT_MAX_FILE_SIZE_MB,
  formatBytes,
  listenProjectSyncProgress,
  listRemoteWorkerProjects,
  previewProjectSync,
  pullProjectFromWorker,
  type ProjectSyncOptions,
  type ProjectSyncPreview,
  type ProjectSyncProgressEvent,
  type ProjectSyncResult,
  type RemoteProjectSummary,
} from "../projectSyncApi";
import RemotePathPickerModal from "./RemotePathPickerModal";
import SearchableConfigSelect from "./SearchableConfigSelect";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export interface PullRemoteProjectModalProps {
  onClose: () => void;
  onPulled?: (result: ProjectSyncResult) => void;
}

export default function PullRemoteProjectModal({
  onClose,
  onPulled,
}: PullRemoteProjectModalProps) {
  const [nodes, setNodes] = useState<WorkerNode[]>([]);
  const [loadingNodes, setLoadingNodes] = useState(true);
  const [selectedNodeId, setSelectedNodeId] = useState("");

  const [remoteProjects, setRemoteProjects] = useState<RemoteProjectSummary[]>(
    [],
  );
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState("");

  const [localWorkingDir, setLocalWorkingDir] = useState("");
  const [showLocalPathPicker, setShowLocalPathPicker] = useState(false);

  const [preview, setPreview] = useState<ProjectSyncPreview | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isPulling, setIsPulling] = useState(false);
  const [progress, setProgress] = useState<ProjectSyncProgressEvent | null>(
    null,
  );
  const [result, setResult] = useState<ProjectSyncResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const eligibleNodes = useMemo(
    () =>
      nodes.filter(
        (n) =>
          n.enabled &&
          (n.kind === "remote_helix" || n.kind === "ssh_remote"),
      ),
    [nodes],
  );

  const workerChoices = useMemo(
    () =>
      eligibleNodes.map((n) => ({
        value: n.id,
        name: n.name,
        description: n.kind === "ssh_remote" ? "SSH Worker" : n.url,
      })),
    [eligibleNodes],
  );

  const selectedProject = useMemo(
    () => remoteProjects.find((p) => p.id === selectedProjectId) ?? null,
    [remoteProjects, selectedProjectId],
  );

  useEffect(() => {
    let cancelled = false;
    setLoadingNodes(true);
    listWorkerNodes()
      .then((loaded) => {
        if (cancelled) return;
        setNodes(loaded);
        const eligible = loaded.filter(
          (n) =>
            n.enabled &&
            (n.kind === "remote_helix" || n.kind === "ssh_remote"),
        );
        if (eligible.length > 0) {
          setSelectedNodeId(eligible[0].id);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingNodes(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedNodeId) return;
    let cancelled = false;
    setLoadingProjects(true);
    setError(null);
    setRemoteProjects([]);
    setSelectedProjectId("");
    setPreview(null);
    setResult(null);
    listRemoteWorkerProjects(selectedNodeId)
      .then((list) => {
        if (cancelled) return;
        setRemoteProjects(list);
        if (list.length > 0) {
          setSelectedProjectId(list[0].id);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingProjects(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedNodeId]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void listenProjectSyncProgress((ev) => {
      if (ev.projectId === selectedProjectId) {
        setProgress(ev);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [selectedProjectId]);

  const defaultOptions: ProjectSyncOptions = {
    deleteRemovedFiles: false,
    useDefaultExcludes: true,
    respectGitignore: true,
    customExcludes: [],
    maxFileSizeBytes: DEFAULT_MAX_FILE_SIZE_MB * 1024 * 1024,
  };

  const handleBrowseLocal = async () => {
    if (isLocalBackend()) {
      try {
        const picked = await pickDirectory();
        if (picked) {
          setLocalWorkingDir(picked);
          setPreview(null);
        }
      } catch {
        setShowLocalPathPicker(true);
      }
    } else {
      setShowLocalPathPicker(true);
    }
  };

  const handlePreview = async () => {
    if (!selectedNodeId || !selectedProject || !localWorkingDir.trim()) return;
    setIsPreviewing(true);
    setError(null);
    setPreview(null);
    try {
      const res = await previewProjectSync({
        projectId: selectedProject.id,
        nodeId: selectedNodeId,
        direction: "pull",
        remoteWorkingDir: selectedProject.workingDir,
        localWorkingDir: localWorkingDir.trim(),
        options: defaultOptions,
      });
      setPreview(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setIsPreviewing(false);
    }
  };

  const handlePull = async () => {
    if (!selectedNodeId || !selectedProject || !localWorkingDir.trim()) return;
    setIsPulling(true);
    setError(null);
    setProgress(null);
    try {
      const res = await pullProjectFromWorker({
        projectId: selectedProject.id,
        nodeId: selectedNodeId,
        direction: "pull",
        remoteWorkingDir: selectedProject.workingDir,
        localWorkingDir: localWorkingDir.trim(),
        options: defaultOptions,
      });
      setResult(res);
      setPreview(null);
      onPulled?.(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setIsPulling(false);
    }
  };

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Pull Project from Remote Worker"
        onClick={(e) => {
          if (e.target === e.currentTarget && !isPulling) onClose();
        }}
      >
        <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-border bg-card text-card-foreground shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-border/70">
            <div className="flex items-center gap-2 min-w-0">
              <ArrowDownToLine className="h-4 w-4 text-primary shrink-0" />
              <h2 className="text-sm font-semibold truncate">
                Pull Project from Remote Worker
              </h2>
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-500">
                Experimental
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isPulling}
              className="rounded-md p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted/60 disabled:opacity-50"
              aria-label="Close pull project dialog"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {loadingNodes ? (
              <div className="flex items-center justify-center py-8 text-xs text-muted-foreground gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading remote worker nodes...
              </div>
            ) : eligibleNodes.length === 0 ? (
              <div className="rounded-lg border border-border/70 bg-muted/30 p-4 text-xs text-muted-foreground space-y-1">
                <p className="font-medium text-foreground">
                  No eligible remote workers configured
                </p>
                <p>
                  Add and pair a Remote Helix or SSH Remote worker node in
                  Settings &rarr; Worker Nodes first.
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Remote Worker
                  </label>
                  <SearchableConfigSelect
                    ariaLabel="Select remote worker to pull from"
                    optionName="Remote Worker"
                    choices={workerChoices}
                    value={selectedNodeId}
                    onChange={(v) => setSelectedNodeId(v)}
                    variant="form"
                    disabled={isPulling}
                  />
                </div>

                {/* Remote projects list */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-foreground">
                      Remote Projects
                    </label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs"
                      disabled={loadingProjects || isPulling}
                      onClick={() => {
                        setLoadingProjects(true);
                        listRemoteWorkerProjects(selectedNodeId)
                          .then(setRemoteProjects)
                          .catch((err) => setError(String(err)))
                          .finally(() => setLoadingProjects(false));
                      }}
                    >
                      <RefreshCw
                        className={`h-3 w-3 mr-1 ${loadingProjects ? "animate-spin" : ""}`}
                      />
                      Refresh
                    </Button>
                  </div>

                  {loadingProjects ? (
                    <div className="flex items-center justify-center py-6 text-xs text-muted-foreground gap-2 rounded-lg border border-border/60">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Fetching projects from worker...
                    </div>
                  ) : remoteProjects.length === 0 ? (
                    <div className="rounded-lg border border-border/60 p-4 text-center text-xs text-muted-foreground">
                      No projects found on this worker.
                    </div>
                  ) : (
                    <div className="max-h-48 overflow-y-auto rounded-lg border border-border/70 divide-y divide-border/50">
                      {remoteProjects.map((proj) => {
                        const active = proj.id === selectedProjectId;
                        return (
                          <button
                            key={proj.id}
                            type="button"
                            disabled={isPulling}
                            onClick={() => {
                              setSelectedProjectId(proj.id);
                              setPreview(null);
                              setResult(null);
                            }}
                            className={`w-full text-left px-3 py-2.5 text-xs transition-colors ${
                              active
                                ? "bg-primary/10 text-foreground"
                                : "hover:bg-muted/40 text-muted-foreground"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-foreground flex items-center gap-1.5 truncate">
                                <Server className="h-3 w-3 text-primary shrink-0" />
                                {proj.name}
                              </span>
                              <span className="text-[11px] shrink-0">
                                {proj.sessionCount} session
                                {proj.sessionCount === 1 ? "" : "s"}
                              </span>
                            </div>
                            <div className="font-mono text-[11px] text-muted-foreground truncate mt-0.5">
                              {proj.workingDir}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Local destination directory */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="pull-remote-local-dir"
                    className="text-xs font-medium text-foreground"
                  >
                    Local Destination Folder
                  </label>
                  <div className="flex gap-2">
                    <Input
                      id="pull-remote-local-dir"
                      value={localWorkingDir}
                      disabled={isPulling}
                      onChange={(e) => {
                        setLocalWorkingDir(e.target.value);
                        setPreview(null);
                      }}
                      placeholder="Select or enter a local directory path..."
                      className="font-mono text-xs"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isPulling}
                      onClick={() => void handleBrowseLocal()}
                    >
                      <FolderOpen className="h-3.5 w-3.5 mr-1.5" />
                      Browse
                    </Button>
                  </div>
                </div>

                {error && (
                  <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span className="break-words">{error}</span>
                  </div>
                )}

                {isPulling && (
                  <div className="rounded-lg border border-primary/40 bg-primary/5 p-3 text-xs flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                    <span>
                      {progress?.message ?? "Pulling project from worker..."}
                    </span>
                  </div>
                )}

                {preview && !isPulling && (
                  <div className="rounded-lg border border-border/80 bg-muted/20 p-3 text-xs space-y-1.5">
                    <div className="flex items-center justify-between font-medium text-foreground">
                      <span>Preview: {preview.dbSummary.projectName}</span>
                      <span className="font-mono text-muted-foreground">
                        {formatBytes(preview.transferBytes)}
                      </span>
                    </div>
                    <div className="text-muted-foreground">
                      Files: +{preview.filesToAdd.length} new, ~
                      {preview.filesToUpdate.length} modified ·{" "}
                      {preview.dbSummary.sessionCount} sessions ·{" "}
                      {preview.dbSummary.messageCount} messages
                    </div>
                  </div>
                )}

                {result && !isPulling && (
                  <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs space-y-1">
                    <div className="flex items-center gap-1.5 font-semibold text-emerald-500">
                      <CheckCircle2 className="h-4 w-4" />
                      Pulled project from {result.nodeName}
                    </div>
                    <div className="text-muted-foreground">
                      {result.filesTransferred} files (
                      {formatBytes(result.bytesTransferred)}) · +
                      {result.dbApplied.sessionsInserted} sessions · +
                      {result.dbApplied.messagesInserted} messages
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-border/70 bg-muted/20">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              disabled={isPulling}
            >
              {result ? "Done" : "Cancel"}
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={
                  isPulling ||
                  isPreviewing ||
                  !selectedProject ||
                  !localWorkingDir.trim()
                }
                onClick={() => void handlePreview()}
              >
                {isPreviewing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5 mr-1.5" />
                )}
                Preview
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={
                  isPulling ||
                  isPreviewing ||
                  !selectedProject ||
                  !localWorkingDir.trim()
                }
                onClick={() => void handlePull()}
              >
                {isPulling ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                ) : (
                  <ArrowDownToLine className="h-3.5 w-3.5 mr-1.5" />
                )}
                Pull Project
              </Button>
            </div>
          </div>
        </div>
      </div>

      {showLocalPathPicker && (
        <RemotePathPickerModal
          mode="directory"
          initialPath={localWorkingDir || undefined}
          title="Select Local Destination Folder"
          onSelect={(picked) => {
            setLocalWorkingDir(picked);
            setShowLocalPathPicker(false);
            setPreview(null);
          }}
          onClose={() => setShowLocalPathPicker(false)}
        />
      )}
    </>,
    document.body,
  );
}
