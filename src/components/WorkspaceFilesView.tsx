import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Check,
  Eye,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  Loader2,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import {
  listSessionWorkspaceFiles,
  readSessionWorkspaceFile,
} from "../api";
import type { WorkspaceFileContent } from "../types";
import { cn } from "../lib/utils";
import MarkdownMessage from "./MarkdownMessage";

interface TreeNode {
  name: string;
  path: string;
  isDir: boolean;
  children: TreeNode[];
}

function buildFileTree(paths: string[]): TreeNode[] {
  const root: TreeNode[] = [];
  const dirMap = new Map<string, TreeNode>();

  for (const rawPath of paths) {
    const clean = rawPath.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!clean) continue;
    const parts = clean.split("/");
    let currentChildren = root;
    let accum = "";

    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      accum = accum ? `${accum}/${part}` : part;
      const isFile = i === parts.length - 1;

      if (isFile) {
        currentChildren.push({
          name: part,
          path: clean,
          isDir: false,
          children: [],
        });
      } else {
        let dirNode = dirMap.get(accum);
        if (!dirNode) {
          dirNode = {
            name: part,
            path: accum,
            isDir: true,
            children: [],
          };
          dirMap.set(accum, dirNode);
          currentChildren.push(dirNode);
        }
        currentChildren = dirNode.children;
      }
    }
  }

  const sortNodes = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (n.isDir) sortNodes(n.children);
    }
  };
  sortNodes(root);
  return root;
}

interface OpenFileTab {
  key: string;
  label: string;
  loading: boolean;
  error: string | null;
  data: WorkspaceFileContent | null;
  viewMode: "preview" | "code";
}

interface WorkspaceFilesViewProps {
  sessionId: string;
  workspaceDir?: string | null;
  requestedFile?: { path: string; nonce: number } | null;
  onClose?: () => void;
}

function fileBasename(p: string): string {
  const norm = p.replace(/\\/g, "/");
  const idx = norm.lastIndexOf("/");
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

function normalizeForKey(p: string, workspaceDir?: string | null): string {
  let clean = p.trim().replace(/\\/g, "/");
  if (/^\/[a-zA-Z]:\//.test(clean)) {
    clean = clean.slice(1);
  }
  if (workspaceDir) {
    const root = workspaceDir.trim().replace(/\\/g, "/").replace(/\/+$/, "");
    if (clean.toLowerCase().startsWith(`${root.toLowerCase()}/`)) {
      clean = clean.slice(root.length + 1);
    }
  }
  return clean;
}

export default function WorkspaceFilesView({
  sessionId,
  workspaceDir,
  requestedFile,
}: WorkspaceFilesViewProps) {
  const [files, setFiles] = useState<string[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [openTabs, setOpenTabs] = useState<OpenFileTab[]>([]);
  const [activeTab, setActiveTab] = useState<string>("__files__");
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const loadFiles = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const list = await listSessionWorkspaceFiles(sessionId);
      setFiles(Array.isArray(list) ? list : []);
    } catch (err) {
      setListError(
        err instanceof Error ? err.message : String(err || "Failed to list files"),
      );
    } finally {
      setLoadingList(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  const openFile = useCallback(
    async (rawPath: string) => {
      const key = normalizeForKey(rawPath, workspaceDir);
      if (!key) return;
      const label = fileBasename(key);
      const isMd = /\.(md|markdown|mdx)$/i.test(label);

      setActiveTab(key);
      setOpenTabs((prev) => {
        const exists = prev.some((t) => t.key === key);
        if (exists) {
          return prev.map((t) =>
            t.key === key ? { ...t, loading: true, error: null } : t,
          );
        }
        return [
          ...prev,
          {
            key,
            label,
            loading: true,
            error: null,
            data: null,
            viewMode: isMd ? "preview" : "code",
          },
        ];
      });

      try {
        const data = await readSessionWorkspaceFile(sessionId, rawPath);
        setOpenTabs((prev) =>
          prev.map((t) =>
            t.key === key ? { ...t, loading: false, data, error: null } : t,
          ),
        );
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : String(err || "Failed to read file");
        setOpenTabs((prev) =>
          prev.map((t) =>
            t.key === key ? { ...t, loading: false, error: msg } : t,
          ),
        );
      }
    },
    [sessionId, workspaceDir],
  );

  useEffect(() => {
    if (requestedFile?.path) {
      void openFile(requestedFile.path);
    }
  }, [requestedFile?.nonce, requestedFile?.path, openFile]);

  const closeTab = (key: string) => {
    setOpenTabs((prev) => {
      const next = prev.filter((t) => t.key !== key);
      if (activeTab === key) {
        setActiveTab(next.length > 0 ? next[next.length - 1].key : "__files__");
      }
      return next;
    });
  };

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return files;
    return files.filter((f) => f.toLowerCase().includes(q));
  }, [files, searchQuery]);

  const tree = useMemo(() => buildFileTree(filteredFiles), [filteredFiles]);

  const activeFileTab =
    activeTab !== "__files__"
      ? openTabs.find((t) => t.key === activeTab) ?? null
      : null;

  const renderTreeNodes = (nodes: TreeNode[], depth = 0) =>
    nodes.map((node) => {
      if (node.isDir) {
        const isOpen = Boolean(expandedDirs[node.path]);
        return (
          <div key={node.path}>
            <button
              type="button"
              onClick={() =>
                setExpandedDirs((prev) => ({
                  ...prev,
                  [node.path]: !prev[node.path],
                }))
              }
              style={{ paddingLeft: `${8 + depth * 14}px` }}
              className="w-full flex items-center gap-1.5 py-1 pr-2 rounded hover:bg-accent/60 text-left text-xs text-foreground"
            >
              {isOpen ? (
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              )}
              {isOpen ? (
                <FolderOpen className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              ) : (
                <Folder className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              )}
              <span className="truncate">{node.name}</span>
            </button>
            {isOpen && renderTreeNodes(node.children, depth + 1)}
          </div>
        );
      }

      const isMd = /\.(md|markdown|mdx)$/i.test(node.name);
      return (
        <button
          key={node.path}
          type="button"
          onClick={() => void openFile(node.path)}
          style={{ paddingLeft: `${26 + depth * 14}px` }}
          className="w-full flex items-center gap-1.5 py-1 pr-2 rounded hover:bg-accent/60 text-left text-xs text-foreground/90"
        >
          {isMd ? (
            <FileText className="h-3.5 w-3.5 text-sky-400 shrink-0" />
          ) : (
            <FileCode2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          )}
          <span className="truncate">{node.name}</span>
        </button>
      );
    });

  return (
    <div
      className="flex-1 flex flex-col min-w-0 min-h-0 bg-background"
      aria-label="Workspace files explorer"
    >
      {/* Tab Bar */}
      <div className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 border-b border-border bg-card/40 overflow-x-auto text-xs">
        <button
          type="button"
          onClick={() => setActiveTab("__files__")}
          className={cn(
            "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium shrink-0 transition-colors",
            activeTab === "__files__"
              ? "bg-card text-foreground shadow-xs border border-border/70"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
          <span>Files</span>
        </button>

        {openTabs.map((t) => (
          <div
            key={t.key}
            className={cn(
              "inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-md shrink-0 transition-colors",
              activeTab === t.key
                ? "bg-card text-foreground shadow-xs border border-border/70"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/40",
            )}
          >
            <button
              type="button"
              onClick={() => setActiveTab(t.key)}
              className="inline-flex items-center gap-1.5 max-w-[160px]"
              title={t.key}
            >
              <FileCode2 className="h-3 w-3 shrink-0" />
              <span className="truncate">{t.label}</span>
            </button>
            <button
              type="button"
              aria-label={`Close ${t.label}`}
              onClick={() => closeTab(t.key)}
              className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>

      {activeTab === "__files__" ? (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Explorer Toolbar */}
          <div className="shrink-0 flex items-center gap-2 px-3 py-2 border-b border-border/60 bg-card/20 text-xs">
            {workspaceDir && (
              <span
                title={workspaceDir}
                className="hidden sm:inline-block font-mono text-[11px] text-muted-foreground truncate max-w-[240px]"
              >
                {workspaceDir}
              </span>
            )}
            <div className="relative flex-1 min-w-0">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Filter workspace files"
                placeholder="Filter files by path..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-7 pl-7 pr-2 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
            <button
              type="button"
              aria-label="Refresh workspace files"
              onClick={() => void loadFiles()}
              disabled={loadingList}
              className="p-1.5 rounded-md border border-border/70 hover:bg-accent text-muted-foreground hover:text-foreground disabled:opacity-50"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", loadingList && "animate-spin")}
              />
            </button>
          </div>

          {/* File Tree / Filtered List */}
          <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
            {listError && (
              <div className="p-2 rounded border border-destructive/40 bg-destructive/10 text-destructive text-xs">
                {listError}
              </div>
            )}
            {!loadingList && filteredFiles.length === 0 && !listError && (
              <div className="text-center text-muted-foreground text-xs py-10">
                {searchQuery.trim()
                  ? "No matching workspace files."
                  : "No files found in this workspace."}
              </div>
            )}
            {searchQuery.trim()
              ? filteredFiles.map((filePath) => (
                  <button
                    key={filePath}
                    type="button"
                    onClick={() => void openFile(filePath)}
                    className="w-full flex items-center gap-2 px-2.5 py-1 rounded hover:bg-accent/60 text-left text-xs font-mono text-foreground/90"
                  >
                    <FileCode2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <span className="truncate">{filePath}</span>
                  </button>
                ))
              : renderTreeNodes(tree)}
          </div>
        </div>
      ) : activeFileTab ? (
        <div className="flex-1 flex flex-col min-h-0">
          {/* File Viewer Sub-header */}
          <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-1.5 border-b border-border/60 bg-card/20 text-xs">
            <span
              title={activeFileTab.data?.path ?? activeFileTab.key}
              className="font-mono text-[11px] text-muted-foreground truncate"
            >
              {activeFileTab.data?.relativePath ?? activeFileTab.key}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {activeFileTab.data?.language && (
                <span className="px-1.5 py-0.5 rounded bg-muted text-[10px] text-muted-foreground capitalize">
                  {activeFileTab.data.language}
                </span>
              )}
              {activeFileTab.data?.language === "markdown" && (
                <div className="inline-flex rounded-md border border-border/80 overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenTabs((prev) =>
                        prev.map((t) =>
                          t.key === activeFileTab.key
                            ? { ...t, viewMode: "preview" }
                            : t,
                        ),
                      )
                    }
                    className={cn(
                      "inline-flex items-center gap-1 px-2 py-0.5 text-[10px]",
                      activeFileTab.viewMode === "preview"
                        ? "bg-primary/15 text-primary font-medium"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Eye className="h-3 w-3" />
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setOpenTabs((prev) =>
                        prev.map((t) =>
                          t.key === activeFileTab.key
                            ? { ...t, viewMode: "code" }
                            : t,
                        ),
                      )
                    }
                    className={cn(
                      "inline-flex items-center gap-1 px-2 py-0.5 text-[10px] border-l border-border/80",
                      activeFileTab.viewMode === "code"
                        ? "bg-primary/15 text-primary font-medium"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Code2 className="h-3 w-3" />
                    Code
                  </button>
                </div>
              )}
              <button
                type="button"
                aria-label="Reload file from disk"
                onClick={() => void openFile(activeFileTab.key)}
                className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground"
              >
                <RefreshCw
                  className={cn(
                    "h-3.5 w-3.5",
                    activeFileTab.loading && "animate-spin",
                  )}
                />
              </button>
              {activeFileTab.data && !activeFileTab.data.isBinary && (
                <button
                  type="button"
                  aria-label="Copy file content"
                  onClick={() => {
                    void navigator.clipboard?.writeText(
                      activeFileTab.data?.content ?? "",
                    );
                    setCopiedPath(activeFileTab.key);
                    setTimeout(() => setCopiedPath(null), 1500);
                  }}
                  className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground"
                >
                  {copiedPath === activeFileTab.key ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              )}
            </div>
          </div>

          {/* File Body */}
          <div className="flex-1 overflow-auto p-3">
            {activeFileTab.loading && !activeFileTab.data ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                <span>Reading file…</span>
              </div>
            ) : activeFileTab.error ? (
              <div className="p-3 rounded-lg border border-destructive/40 bg-destructive/10 text-destructive text-xs">
                {activeFileTab.error}
              </div>
            ) : activeFileTab.data?.isBinary ? (
              <div className="text-center py-12 text-xs text-muted-foreground">
                Binary file ({activeFileTab.data.sizeBytes} bytes) — preview not
                available.
              </div>
            ) : activeFileTab.data ? (
              <>
                {activeFileTab.data.truncated && (
                  <div className="mb-2 px-2.5 py-1.5 rounded border border-amber-500/30 bg-amber-500/10 text-amber-300 text-[11px]">
                    File truncated to 512 KB (total {activeFileTab.data.sizeBytes}{" "}
                    bytes).
                  </div>
                )}
                {activeFileTab.data.language === "markdown" &&
                activeFileTab.viewMode === "preview" ? (
                  <div className="max-w-4xl mx-auto text-sm">
                    <MarkdownMessage content={activeFileTab.data.content} />
                  </div>
                ) : (
                  <pre className="font-mono text-xs leading-relaxed text-foreground/95 overflow-x-auto">
                    {activeFileTab.data.content.split("\n").map((line, i) => (
                      <div key={i} className="flex hover:bg-muted/30">
                        <span className="select-none w-11 shrink-0 pr-3 text-right text-muted-foreground/50 tabular-nums">
                          {i + 1}
                        </span>
                        <span className="whitespace-pre">{line}</span>
                      </div>
                    ))}
                  </pre>
                )}
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
