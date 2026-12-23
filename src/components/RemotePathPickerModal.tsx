import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUp,
  Eye,
  EyeOff,
  File,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Home,
  Loader2,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { createDirectory, listFilesystemEntries } from "../api";
import { getActiveRemoteBackend } from "../backend";
import { browseRemoteWorkerDirectory } from "../projectSyncApi";
import type { FilesystemEntry, FilesystemRoot } from "../types";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export interface RemotePathPickerModalProps {
  mode: "directory" | "file";
  initialPath?: string;
  title?: string;
  workerNodeId?: string;
  workerNodeName?: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}

export default function RemotePathPickerModal({
  mode,
  initialPath,
  title,
  workerNodeId,
  workerNodeName,
  onSelect,
  onClose,
}: RemotePathPickerModalProps) {
  const remoteBackend = getActiveRemoteBackend();
  const [currentPath, setCurrentPath] = useState("");
  const [pathInput, setPathInput] = useState(initialPath?.trim() ?? "");
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [roots, setRoots] = useState<FilesystemRoot[]>([]);
  const [entries, setEntries] = useState<FilesystemEntry[]>([]);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [isSubmittingFolder, setIsSubmittingFolder] = useState(false);

  const includeFiles = mode === "file";

  const loadDirectory = useCallback(
    async (targetPath?: string, hiddenOverride?: boolean) => {
      const hidden = hiddenOverride ?? showHidden;
      setIsLoading(true);
      setError(null);
      try {
        const res = workerNodeId
          ? await browseRemoteWorkerDirectory(workerNodeId, targetPath)
          : await listFilesystemEntries(targetPath, {
              includeFiles,
              showHidden: hidden,
            });
        setCurrentPath(res.currentPath);
        setPathInput(res.currentPath);
        setParentPath(res.parentPath);
        setRoots(res.roots);
        setEntries(res.entries);
        setSelectedFilePath(null);
        setFilterText("");
      } catch (err) {
        // If an invalid initialPath was passed on first load, fall back to server home
        if (targetPath && !currentPath) {
          try {
            const fallback = workerNodeId
              ? await browseRemoteWorkerDirectory(workerNodeId, undefined)
              : await listFilesystemEntries(undefined, {
                  includeFiles,
                  showHidden: hidden,
                });
            setCurrentPath(fallback.currentPath);
            setPathInput(fallback.currentPath);
            setParentPath(fallback.parentPath);
            setRoots(fallback.roots);
            setEntries(fallback.entries);
            setSelectedFilePath(null);
            setError(
              `Could not open "${targetPath}": ${String(err)}. Showing default folder instead.`,
            );
            return;
          } catch {
            // Fall through to report the original error
          }
        }
        setError(String(err));
      } finally {
        setIsLoading(false);
      }
    },
    [currentPath, includeFiles, showHidden, workerNodeId],
  );

  useEffect(() => {
    void loadDirectory(initialPath?.trim() || undefined, false);
    // Run only on initial mount (initialPath is the starting directory)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (isCreatingFolder) {
          setIsCreatingFolder(false);
          setNewFolderName("");
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isCreatingFolder, onClose]);

  const filteredEntries = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((entry) => entry.name.toLowerCase().includes(q));
  }, [entries, filterText]);

  const handlePathGo = (e: React.FormEvent) => {
    e.preventDefault();
    void loadDirectory(pathInput.trim() || undefined);
  };

  const handleToggleHidden = () => {
    const next = !showHidden;
    setShowHidden(next);
    void loadDirectory(currentPath || undefined, next);
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed || !currentPath) return;
    setIsSubmittingFolder(true);
    setError(null);
    try {
      const created = await createDirectory(currentPath, trimmed);
      setIsCreatingFolder(false);
      setNewFolderName("");
      await loadDirectory(created.path);
    } catch (err) {
      setError(String(err));
    } finally {
      setIsSubmittingFolder(false);
    }
  };

  const handleConfirm = () => {
    if (mode === "directory") {
      if (currentPath) onSelect(currentPath);
    } else if (selectedFilePath) {
      onSelect(selectedFilePath);
    }
  };

  const modalTitle =
    title ??
    (mode === "directory"
      ? "Browse Remote Folders"
      : "Browse Remote Files");

  const modalContent = (
    <div
      className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl h-[82dvh] max-h-[640px] rounded-xl border border-border bg-background shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-border bg-card/60 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0 mt-0.5">
              <FolderOpen className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">
                {modalTitle}
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5 truncate">
                {workerNodeId
                  ? `Browsing filesystem on ${workerNodeName || "remote worker"}`
                  : remoteBackend
                    ? `Browsing filesystem on ${remoteBackend.name}`
                    : "Browsing server filesystem"}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close remote path picker"
            onClick={onClose}
            className="h-8 w-8 shrink-0"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Navigation toolbar */}
        <div className="px-4 sm:px-5 py-3 border-b border-border/70 bg-card/30 space-y-2.5 shrink-0">
          <form onSubmit={handlePathGo} className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Go to parent folder"
              title="Up one folder"
              disabled={isLoading || !parentPath}
              onClick={() => {
                if (parentPath) void loadDirectory(parentPath);
              }}
              className="h-8 w-8 shrink-0"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
            <Input
              aria-label="Remote path"
              className="font-mono text-xs h-8 flex-1"
              placeholder="/path/on/remote/server"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
            />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={isLoading}
              className="h-8 px-3 text-xs shrink-0"
            >
              Go
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Refresh folder"
              title="Refresh"
              disabled={isLoading}
              onClick={() => void loadDirectory(currentPath || undefined)}
              className="h-8 w-8 shrink-0"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
              />
            </Button>
          </form>

          {/* Quick-jump roots + filter + actions */}
          <div className="flex flex-wrap items-center gap-1.5 justify-between">
            <div className="flex flex-wrap items-center gap-1">
              {roots.map((root) => {
                const isActive = currentPath === root.path;
                return (
                  <button
                    key={`${root.name}:${root.path}`}
                    type="button"
                    onClick={() => void loadDirectory(root.path)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                      isActive
                        ? "border-primary/50 bg-primary/15 text-primary"
                        : "border-border bg-background/70 text-muted-foreground hover:text-foreground hover:bg-accent/50"
                    }`}
                  >
                    {root.name === "Home" ? (
                      <Home className="h-3 w-3" />
                    ) : (
                      <HardDrive className="h-3 w-3" />
                    )}
                    <span>{root.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative">
                <Search className="h-3 w-3 text-muted-foreground absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  aria-label="Filter entries"
                  placeholder="Filter…"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  className="h-7 w-32 sm:w-40 pl-6.5 text-xs"
                />
              </div>
              {!workerNodeId && (
                <Button
                  type="button"
                  variant={showHidden ? "secondary" : "ghost"}
                  size="sm"
                  aria-label="Toggle hidden files"
                  title={showHidden ? "Hide dotfiles" : "Show dotfiles"}
                  onClick={handleToggleHidden}
                  className="h-7 px-2 text-xs gap-1"
                >
                  {showHidden ? (
                    <Eye className="h-3.5 w-3.5" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">Hidden</span>
                </Button>
              )}
              {mode === "directory" && !workerNodeId && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!currentPath || isLoading}
                  onClick={() => {
                    setIsCreatingFolder((v) => !v);
                    setNewFolderName("");
                  }}
                  className="h-7 px-2 text-xs gap-1"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">New Folder</span>
                </Button>
              )}
            </div>
          </div>

          {isCreatingFolder && (
            <form
              onSubmit={handleCreateFolder}
              className="flex items-center gap-2 pt-1"
            >
              <Input
                autoFocus
                aria-label="New folder name"
                placeholder="New folder name"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                className="h-7 text-xs flex-1"
              />
              <Button
                type="submit"
                size="sm"
                disabled={isSubmittingFolder || !newFolderName.trim()}
                className="h-7 px-2.5 text-xs"
              >
                {isSubmittingFolder ? "Creating…" : "Create"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setIsCreatingFolder(false);
                  setNewFolderName("");
                }}
                className="h-7 px-2 text-xs"
              >
                Cancel
              </Button>
            </form>
          )}
        </div>

        {/* Error banner */}
        {error && (
          <div className="mx-4 sm:mx-5 mt-3 p-2.5 text-xs rounded-md bg-destructive/15 text-destructive border border-destructive/30 shrink-0">
            {error}
          </div>
        )}

        {/* Directory listing */}
        <div className="flex-1 overflow-y-auto px-3 sm:px-4 py-2">
          {isLoading ? (
            <div className="h-full flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Loading remote directory…</span>
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 text-xs text-muted-foreground">
              <Folder className="h-7 w-7 mb-2 opacity-40" />
              <p>
                {filterText.trim()
                  ? "No matching items in this folder."
                  : mode === "directory"
                    ? "No subfolders in this directory."
                    : "This directory is empty."}
              </p>
              {mode === "directory" && !filterText.trim() && currentPath && (
                <p className="mt-1 text-[11px] opacity-80">
                  Click &ldquo;Select This Folder&rdquo; below to use{" "}
                  <span className="font-mono">{currentPath}</span>.
                </p>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-border/40" role="listbox" aria-label="Remote directory contents">
              {filteredEntries.map((entry) => {
                const isSelected = !entry.isDir && selectedFilePath === entry.path;
                return (
                  <li key={entry.path}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        if (entry.isDir) {
                          void loadDirectory(entry.path);
                        } else {
                          setSelectedFilePath(entry.path);
                        }
                      }}
                      onDoubleClick={() => {
                        if (!entry.isDir && mode === "file") {
                          onSelect(entry.path);
                        }
                      }}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-left text-xs transition-colors ${
                        isSelected
                          ? "bg-primary/15 text-primary font-medium"
                          : "text-foreground hover:bg-accent/60"
                      }`}
                    >
                      {entry.isDir ? (
                        <Folder className="h-4 w-4 text-primary/80 shrink-0" />
                      ) : (
                        <File className="h-4 w-4 text-muted-foreground shrink-0" />
                      )}
                      <span className="truncate flex-1">{entry.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 sm:px-5 py-3 border-t border-border bg-card/40 shrink-0">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] text-muted-foreground truncate font-mono">
              {mode === "directory"
                ? currentPath || "No folder selected"
                : selectedFilePath || "Select a file above"}
            </p>
          </div>
          <div className="flex items-center justify-end gap-2 shrink-0">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={
                mode === "directory"
                  ? !currentPath || isLoading
                  : !selectedFilePath || isLoading
              }
              onClick={handleConfirm}
            >
              {mode === "directory" ? "Select This Folder" : "Select File"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(modalContent, document.body)
    : modalContent;
}
