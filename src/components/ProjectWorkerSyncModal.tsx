import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpFromLine,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  Folder,
  FolderOpen,
  Loader2,
  RefreshCw,
  Server,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { listProjectNodeMappings, listWorkerNodes } from "../api";
import type {
  FilesystemListResponse,
  Project,
  ProjectNodeMapping,
  WorkerNode,
} from "../types";
import {
  browseRemoteWorkerDirectory,
  DEFAULT_MAX_FILE_SIZE_MB,
  DEFAULT_PROJECT_SYNC_EXCLUDES,
  formatBytes,
  listenProjectSyncProgress,
  previewProjectSync,
  pullProjectFromWorker,
  pushProjectToWorker,
  suggestRemoteWorkingDir,
  type ProjectSyncDirection,
  type ProjectSyncOptions,
  type ProjectSyncPreview,
  type ProjectSyncProgressEvent,
  type ProjectSyncResult,
} from "../projectSyncApi";
import SearchableConfigSelect from "./SearchableConfigSelect";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export interface ProjectWorkerSyncModalProps {
  project: Project;
  onClose: () => void;
  onSynced?: (result: ProjectSyncResult) => void;
}

export default function ProjectWorkerSyncModal({
  project,
  onClose,
  onSynced,
}: ProjectWorkerSyncModalProps) {
  const [nodes, setNodes] = useState<WorkerNode[]>([]);
  const [mappings, setMappings] = useState<ProjectNodeMapping[]>([]);
  const [loadingNodes, setLoadingNodes] = useState(true);

  const [selectedNodeId, setSelectedNodeId] = useState("");
  const [direction, setDirection] = useState<ProjectSyncDirection>("push");
  const [remoteWorkingDir, setRemoteWorkingDir] = useState(() =>
    suggestRemoteWorkingDir(project.name),
  );

  // Sync options
  const [deleteRemovedFiles, setDeleteRemovedFiles] = useState(false);
  const [useDefaultExcludes, setUseDefaultExcludes] = useState(true);
  const [respectGitignore, setRespectGitignore] = useState(true);
  const [customExcludesText, setCustomExcludesText] = useState("");
  const [maxFileSizeMb, setMaxFileSizeMb] = useState(DEFAULT_MAX_FILE_SIZE_MB);
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);

  // Remote directory browser state
  const [showRemoteBrowser, setShowRemoteBrowser] = useState(false);
  const [remoteListing, setRemoteListing] =
    useState<FilesystemListResponse | null>(null);
  const [loadingBrowser, setLoadingBrowser] = useState(false);

  // Preview, execution & progress state
  const [preview, setPreview] = useState<ProjectSyncPreview | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [progress, setProgress] = useState<ProjectSyncProgressEvent | null>(
    null,
  );
  const [result, setResult] = useState<ProjectSyncResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showFileDiffList, setShowFileDiffList] = useState(false);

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
        description:
          n.kind === "ssh_remote"
            ? `SSH Worker${n.os ? ` · ${n.os}` : ""}`
            : `${n.url}${n.os ? ` · ${n.os}` : ""}`,
      })),
    [eligibleNodes],
  );

  useEffect(() => {
    let cancelled = false;
    setLoadingNodes(true);
    Promise.all([listWorkerNodes(), listProjectNodeMappings(project.id)])
      .then(([loadedNodes, loadedMappings]) => {
        if (cancelled) return;
        setNodes(loadedNodes);
        setMappings(loadedMappings);
        const eligible = loadedNodes.filter(
          (n) =>
            n.enabled &&
            (n.kind === "remote_helix" || n.kind === "ssh_remote"),
        );
        if (eligible.length > 0) {
          const mappedNode = eligible.find((n) =>
            loadedMappings.some((m) => m.nodeId === n.id),
          );
          const initialNode = mappedNode ?? eligible[0];
          setSelectedNodeId(initialNode.id);
          const existing = loadedMappings.find(
            (m) => m.nodeId === initialNode.id,
          );
          if (existing?.remoteWorkingDir) {
            setRemoteWorkingDir(existing.remoteWorkingDir);
          } else {
            setRemoteWorkingDir(suggestRemoteWorkingDir(project.name));
          }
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
  }, [project.id, project.name]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void listenProjectSyncProgress((ev) => {
      if (ev.projectId === project.id) {
        setProgress(ev);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [project.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSyncing) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isSyncing, onClose]);

  const handleSelectNode = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    setPreview(null);
    setResult(null);
    setError(null);
    setShowRemoteBrowser(false);
    setRemoteListing(null);
    const existing = mappings.find((m) => m.nodeId === nodeId);
    if (existing?.remoteWorkingDir) {
      setRemoteWorkingDir(existing.remoteWorkingDir);
    } else {
      setRemoteWorkingDir(suggestRemoteWorkingDir(project.name));
    }
  };

  const buildOptions = useCallback((): ProjectSyncOptions => {
    const customExcludes = customExcludesText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const safeMb = Number.isFinite(maxFileSizeMb)
      ? Math.max(0, Math.min(10240, maxFileSizeMb))
      : DEFAULT_MAX_FILE_SIZE_MB;
    return {
      deleteRemovedFiles,
      useDefaultExcludes,
      respectGitignore,
      customExcludes,
      maxFileSizeBytes: Math.round(safeMb * 1024 * 1024),
    };
  }, [
    customExcludesText,
    deleteRemovedFiles,
    maxFileSizeMb,
    respectGitignore,
    useDefaultExcludes,
  ]);

  const loadRemoteDir = async (targetPath?: string) => {
    if (!selectedNodeId) return;
    setLoadingBrowser(true);
    setError(null);
    try {
      const listing = await browseRemoteWorkerDirectory(
        selectedNodeId,
        targetPath,
      );
      setRemoteListing(listing);
      setShowRemoteBrowser(true);
    } catch (err) {
      // Fallback to worker home if the suggested folder doesn't exist yet
      if (targetPath) {
        try {
          const homeListing = await browseRemoteWorkerDirectory(
            selectedNodeId,
            undefined,
          );
          setRemoteListing(homeListing);
          setShowRemoteBrowser(true);
          return;
        } catch {
          // fall through
        }
      }
      setError(`Failed to browse remote worker: ${String(err)}`);
    } finally {
      setLoadingBrowser(false);
    }
  };

  const handlePreview = async () => {
    if (!selectedNodeId || !remoteWorkingDir.trim()) return;
    setIsPreviewing(true);
    setError(null);
    setResult(null);
    setPreview(null);
    try {
      const res = await previewProjectSync({
        projectId: project.id,
        nodeId: selectedNodeId,
        direction,
        remoteWorkingDir: remoteWorkingDir.trim(),
        localWorkingDir: project.working_dir,
        options: buildOptions(),
      });
      setPreview(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleExecuteSync = async () => {
    if (!selectedNodeId || !remoteWorkingDir.trim()) return;
    setIsSyncing(true);
    setError(null);
    setProgress(null);
    try {
      const req = {
        projectId: project.id,
        nodeId: selectedNodeId,
        direction,
        remoteWorkingDir: remoteWorkingDir.trim(),
        localWorkingDir: project.working_dir,
        options: buildOptions(),
      };
      const res =
        direction === "push"
          ? await pushProjectToWorker(req)
          : await pullProjectFromWorker(req);
      setResult(res);
      setPreview(null);
      onSynced?.(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setIsSyncing(false);
    }
  };

  const progressPct = useMemo(() => {
    if (!progress) return 0;
    if (progress.stage === "completed") return 100;
    if (progress.filesTotal > 0) {
      return Math.min(
        95,
        Math.round((progress.filesCompleted / progress.filesTotal) * 90),
      );
    }
    if (progress.stage === "syncing_db") return 92;
    return 15;
  }, [progress]);

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Sync Project with Remote Worker"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSyncing) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-border bg-card text-card-foreground shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-border/70">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-primary shrink-0" />
              <h2 className="text-sm font-semibold truncate">
                Sync Project with Remote Worker
              </h2>
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-500">
                Experimental
              </span>
            </div>
            <p className="text-xs text-muted-foreground truncate mt-0.5">
              {project.name} · {project.working_dir}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSyncing}
            className="rounded-md p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted/60 disabled:opacity-50"
            aria-label="Close sync dialog"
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
                Settings &rarr; Worker Nodes to sync projects.
              </p>
            </div>
          ) : (
            <>
              {/* Direction toggle */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => {
                    setDirection("push");
                    setPreview(null);
                    setResult(null);
                  }}
                  className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors ${
                    direction === "push"
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border/70 bg-background/40 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <ArrowUpFromLine className="h-3.5 w-3.5" />
                  Push to Worker
                </button>
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => {
                    setDirection("pull");
                    setPreview(null);
                    setResult(null);
                  }}
                  className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors ${
                    direction === "pull"
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border/70 bg-background/40 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <ArrowDownToLine className="h-3.5 w-3.5" />
                  Pull from Worker
                </button>
              </div>

              {/* Worker selector */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">
                  Remote Worker
                </label>
                <SearchableConfigSelect
                  ariaLabel="Select remote worker"
                  optionName="Remote Worker"
                  choices={workerChoices}
                  value={selectedNodeId}
                  onChange={handleSelectNode}
                  placeholder="Choose a remote worker..."
                  variant="form"
                  disabled={isSyncing}
                />
              </div>

              {/* Remote directory */}
              <div className="space-y-1.5">
                <label
                  htmlFor="project-sync-remote-dir"
                  className="text-xs font-medium text-foreground"
                >
                  Remote Project Directory
                </label>
                <div className="flex gap-2">
                  <Input
                    id="project-sync-remote-dir"
                    value={remoteWorkingDir}
                    disabled={isSyncing}
                    onChange={(e) => {
                      setRemoteWorkingDir(e.target.value);
                      setPreview(null);
                    }}
                    placeholder="~/helix-projects/my-project"
                    className="font-mono text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isSyncing || loadingBrowser || !selectedNodeId}
                    onClick={() =>
                      void loadRemoteDir(remoteWorkingDir.trim() || undefined)
                    }
                  >
                    {loadingBrowser ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FolderOpen className="h-3.5 w-3.5" />
                    )}
                    <span className="ml-1.5">Browse</span>
                  </Button>
                </div>

                {/* Inline remote directory browser */}
                {showRemoteBrowser && remoteListing && (
                  <div className="rounded-lg border border-border/80 bg-background/70 p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-muted-foreground truncate">
                        {remoteListing.currentPath}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {remoteListing.parentPath && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-xs"
                            onClick={() =>
                              void loadRemoteDir(
                                remoteListing.parentPath ?? undefined,
                              )
                            }
                          >
                            <ArrowUp className="h-3 w-3 mr-1" />
                            Up
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          className="h-6 px-2 text-xs"
                          onClick={() => {
                            setRemoteWorkingDir(remoteListing.currentPath);
                            setShowRemoteBrowser(false);
                            setPreview(null);
                          }}
                        >
                          Use This Folder
                        </Button>
                        <button
                          type="button"
                          onClick={() => setShowRemoteBrowser(false)}
                          className="p-1 text-muted-foreground hover:text-foreground"
                          aria-label="Close folder browser"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="max-h-36 overflow-y-auto divide-y divide-border/40">
                      {remoteListing.entries.filter((e) => e.isDir).length ===
                      0 ? (
                        <p className="py-2 text-center text-xs text-muted-foreground">
                          No subdirectories
                        </p>
                      ) : (
                        remoteListing.entries
                          .filter((e) => e.isDir)
                          .map((entry) => (
                            <button
                              key={entry.path}
                              type="button"
                              onClick={() => void loadRemoteDir(entry.path)}
                              className="w-full flex items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-muted/60 rounded"
                            >
                              <Folder className="h-3.5 w-3.5 text-primary/80 shrink-0" />
                              <span className="truncate">{entry.name}</span>
                            </button>
                          ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Mirror toggle */}
              <label className="flex items-start gap-2.5 rounded-lg border border-border/60 bg-muted/20 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteRemovedFiles}
                  disabled={isSyncing}
                  onChange={(e) => {
                    setDeleteRemovedFiles(e.target.checked);
                    setPreview(null);
                  }}
                  className="mt-0.5 rounded border-border"
                />
                <div className="text-xs">
                  <div className="font-medium text-foreground">
                    Delete files removed from source (mirror)
                  </div>
                  <div className="text-muted-foreground">
                    Off by default. When enabled, files on the destination that
                    do not exist on the source will be deleted (sessions and
                    chats are always merged non-destructively).
                  </div>
                </div>
              </label>

              {/* Advanced Exclusions & Limits */}
              <div className="rounded-lg border border-border/60">
                <button
                  type="button"
                  onClick={() => setShowAdvancedOptions((v) => !v)}
                  className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  <span className="flex items-center gap-1.5">
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    File Exclusions &amp; Size Limits
                  </span>
                  {showAdvancedOptions ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
                {showAdvancedOptions && (
                  <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-border/50 text-xs">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useDefaultExcludes}
                        disabled={isSyncing}
                        onChange={(e) => {
                          setUseDefaultExcludes(e.target.checked);
                          setPreview(null);
                        }}
                        className="mt-0.5"
                      />
                      <span>
                        <span className="font-medium text-foreground">
                          Exclude common build/dependency directories
                        </span>
                        <span className="block text-[11px] text-muted-foreground font-mono mt-0.5">
                          {DEFAULT_PROJECT_SYNC_EXCLUDES.join(", ")}
                        </span>
                      </span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={respectGitignore}
                        disabled={isSyncing}
                        onChange={(e) => {
                          setRespectGitignore(e.target.checked);
                          setPreview(null);
                        }}
                      />
                      <span className="font-medium text-foreground">
                        Respect .gitignore patterns if present
                      </span>
                    </label>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-muted-foreground">
                        Additional exclude patterns (comma or newline separated)
                      </label>
                      <Input
                        value={customExcludesText}
                        disabled={isSyncing}
                        onChange={(e) => {
                          setCustomExcludesText(e.target.value);
                          setPreview(null);
                        }}
                        placeholder="*.log, tmp/, secrets.local.json"
                        className="font-mono text-xs h-8"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] font-medium text-muted-foreground">
                        Max file size (MB, 0 = unlimited):
                      </label>
                      <Input
                        type="number"
                        min={0}
                        max={10240}
                        value={maxFileSizeMb}
                        disabled={isSyncing}
                        onChange={(e) => {
                          setMaxFileSizeMb(Number(e.target.value));
                          setPreview(null);
                        }}
                        className="w-24 text-xs h-7"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Error banner */}
              {error && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span className="break-words">{error}</span>
                </div>
              )}

              {/* Live progress */}
              {isSyncing && (
                <div className="rounded-lg border border-primary/40 bg-primary/5 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 font-medium text-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                      {progress?.message ??
                        (direction === "push"
                          ? "Pushing project to worker..."
                          : "Pulling project from worker...")}
                    </span>
                    <span className="text-muted-foreground font-mono">
                      {progressPct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full bg-primary transition-all duration-200"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Preview panel */}
              {preview && !isSyncing && (
                <div className="rounded-lg border border-border/80 bg-muted/20 p-3.5 space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-foreground">
                      {preview.direction === "push"
                        ? `Push Preview → ${preview.nodeName}`
                        : `Pull Preview ← ${preview.nodeName}`}
                    </span>
                    <span className="font-mono text-muted-foreground">
                      Transfer: {formatBytes(preview.transferBytes)}
                    </span>
                  </div>

                  {/* File counts */}
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="rounded border border-border/60 bg-background/60 p-2">
                      <div className="text-sm font-semibold text-emerald-500">
                        +{preview.filesToAdd.length}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Added
                      </div>
                    </div>
                    <div className="rounded border border-border/60 bg-background/60 p-2">
                      <div className="text-sm font-semibold text-amber-500">
                        ~{preview.filesToUpdate.length}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Modified
                      </div>
                    </div>
                    <div className="rounded border border-border/60 bg-background/60 p-2">
                      <div className="text-sm font-semibold text-rose-500">
                        -{preview.filesToDelete.length}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Deleted
                      </div>
                    </div>
                    <div className="rounded border border-border/60 bg-background/60 p-2">
                      <div className="text-sm font-semibold text-muted-foreground">
                        {preview.unchangedFileCount}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Unchanged
                      </div>
                    </div>
                  </div>

                  {/* DB summary */}
                  <div className="rounded border border-border/60 bg-background/50 p-2.5 space-y-1">
                    <div className="font-medium text-foreground">
                      Project Data to Merge (
                      {preview.dbSummary.projectExistsOnTarget
                        ? "updates existing project on target"
                        : "creates new project on target"}
                      )
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                      <span>{preview.dbSummary.sessionCount} sessions</span>
                      <span>{preview.dbSummary.messageCount} messages</span>
                      <span>
                        {preview.dbSummary.attachmentCount} attachments
                      </span>
                      <span>{preview.dbSummary.skillCount} skills</span>
                      <span>{preview.dbSummary.tagCount} tags</span>
                      <span>{preview.dbSummary.memoryCount} memories</span>
                      <span>
                        {preview.dbSummary.queuedTaskCount} queued tasks
                      </span>
                    </div>
                  </div>

                  {/* Skipped files warning */}
                  {preview.skippedFiles.length > 0 && (
                    <div className="rounded border border-amber-500/40 bg-amber-500/10 p-2 text-[11px] text-amber-500">
                      {preview.skippedFiles.length} file(s) will be skipped
                      (symlinks or over size limit):{" "}
                      {preview.skippedFiles
                        .slice(0, 3)
                        .map((s) => s.relPath)
                        .join(", ")}
                      {preview.skippedFiles.length > 3 ? "..." : ""}
                    </div>
                  )}

                  {/* Expandable file list */}
                  {(preview.filesToAdd.length > 0 ||
                    preview.filesToUpdate.length > 0 ||
                    preview.filesToDelete.length > 0) && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowFileDiffList((v) => !v)}
                        className="text-[11px] text-primary hover:underline flex items-center gap-1"
                      >
                        {showFileDiffList ? (
                          <ChevronDown className="h-3 w-3" />
                        ) : (
                          <ChevronRight className="h-3 w-3" />
                        )}
                        {showFileDiffList
                          ? "Hide file changes"
                          : "Show file changes"}
                      </button>
                      {showFileDiffList && (
                        <div className="mt-1.5 max-h-40 overflow-y-auto rounded border border-border/50 bg-background/70 p-2 font-mono text-[11px] space-y-0.5">
                          {preview.filesToAdd.map((f) => (
                            <div key={`add-${f.relPath}`} className="text-emerald-500">
                              + {f.relPath} ({formatBytes(f.size)})
                            </div>
                          ))}
                          {preview.filesToUpdate.map((f) => (
                            <div key={`upd-${f.relPath}`} className="text-amber-500">
                              ~ {f.relPath} ({formatBytes(f.size)})
                            </div>
                          ))}
                          {preview.filesToDelete.map((p) => (
                            <div key={`del-${p}`} className="text-rose-500">
                              - {p}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Completion result */}
              {result && !isSyncing && (
                <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-emerald-500">
                    <CheckCircle2 className="h-4 w-4" />
                    {result.direction === "push"
                      ? `Pushed to ${result.nodeName}`
                      : `Pulled from ${result.nodeName}`}
                  </div>
                  <div className="text-muted-foreground space-y-0.5">
                    <div>
                      Files transferred: {result.filesTransferred} (
                      {formatBytes(result.bytesTransferred)})
                      {result.filesDeleted > 0
                        ? ` · Deleted: ${result.filesDeleted}`
                        : ""}
                    </div>
                    <div>
                      Sessions merged: +{result.dbApplied.sessionsInserted} new,{" "}
                      {result.dbApplied.sessionsUpdated} updated · Messages: +
                      {result.dbApplied.messagesInserted} · Attachments: +
                      {result.dbApplied.attachmentsImported}
                    </div>
                    {result.warnings.length > 0 && (
                      <div className="text-amber-500">
                        Warnings: {result.warnings.join("; ")}
                      </div>
                    )}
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
            disabled={isSyncing}
          >
            {result ? "Done" : "Cancel"}
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={
                isSyncing ||
                isPreviewing ||
                !selectedNodeId ||
                !remoteWorkingDir.trim()
              }
              onClick={() => void handlePreview()}
            >
              {isPreviewing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
              ) : (
                <Eye className="h-3.5 w-3.5 mr-1.5" />
              )}
              Preview {direction === "push" ? "Push" : "Pull"}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={
                isSyncing ||
                isPreviewing ||
                !selectedNodeId ||
                !remoteWorkingDir.trim()
              }
              onClick={() => void handleExecuteSync()}
            >
              {isSyncing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
              ) : direction === "push" ? (
                <ArrowUpFromLine className="h-3.5 w-3.5 mr-1.5" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
              )}
              {direction === "push" ? "Push to Worker" : "Pull from Worker"}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
