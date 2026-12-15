import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  MoreVertical,
  Quote,
  RefreshCw,
  Search,
  Table2,
  X,
} from "lucide-react";
import {
  downloadSessionWorkspaceFile,
  listSessionWorkspaceFiles,
  openFileInDefaultApp,
  openFileLink,
  readSessionWorkspaceFile,
  readSessionWorkspaceFileForDownload,
  revealSessionWorkspaceFile,
} from "../api";
import { isLocalBackend } from "../backend";
import type { WorkspaceFileContent } from "../types";
import { cn } from "../lib/utils";
import { highlightCodeToLines } from "../utils/highlightCode";
import MarkdownMessage from "./MarkdownMessage";
import { subscribeWorkerStreamStore } from "./teamwork/workerStreamStore";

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

type PreviewKind = "markdown" | "svg" | "html" | "json" | "csv" | null;

function getPreviewKind(path: string, language?: string): PreviewKind {
  const lower = path.toLowerCase();
  if (language === "markdown" || /\.(md|markdown|mdx)$/.test(lower)) {
    return "markdown";
  }
  if (lower.endsWith(".svg")) return "svg";
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "html";
  if (language === "json" || lower.endsWith(".json")) return "json";
  if (lower.endsWith(".csv")) return "csv";
  return null;
}

function getFileIconMeta(name: string): {
  Icon: typeof FileCode2;
  colorClass: string;
} {
  const lower = name.toLowerCase();
  if (/\.(ts|tsx|mts|cts)$/.test(lower)) {
    return { Icon: FileCode2, colorClass: "text-sky-400" };
  }
  if (/\.(js|jsx|mjs|cjs)$/.test(lower)) {
    return { Icon: FileCode2, colorClass: "text-amber-300" };
  }
  if (/\.(json|jsonc|toml|yml|yaml)$/.test(lower)) {
    return { Icon: FileJson, colorClass: "text-amber-400" };
  }
  if (/\.(md|markdown|mdx)$/.test(lower)) {
    return { Icon: FileText, colorClass: "text-violet-400" };
  }
  if (/\.(css|scss)$/.test(lower)) {
    return { Icon: FileCode2, colorClass: "text-pink-400" };
  }
  if (/\.(html|htm)$/.test(lower)) {
    return { Icon: FileCode2, colorClass: "text-orange-400" };
  }
  if (lower.endsWith(".rs")) {
    return { Icon: FileCode2, colorClass: "text-orange-300" };
  }
  if (lower.endsWith(".py")) {
    return { Icon: FileCode2, colorClass: "text-emerald-400" };
  }
  if (lower.endsWith(".svg")) {
    return { Icon: ImageIcon, colorClass: "text-cyan-400" };
  }
  if (lower.endsWith(".csv")) {
    return { Icon: FileSpreadsheet, colorClass: "text-emerald-400" };
  }
  return { Icon: FileCode2, colorClass: "text-muted-foreground" };
}

function parseCsvRows(text: string): string[][] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0)
    .slice(0, 200);
  return lines.map((line) => {
    const cells: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        cells.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  });
}

interface OpenFileTab {
  key: string;
  label: string;
  loading: boolean;
  error: string | null;
  data: WorkspaceFileContent | null;
  viewMode: "preview" | "code";
  highlightRange?: {
    startLine: number;
    endLine: number;
    nonce: number;
  } | null;
}

export interface ModifiedFileBadge {
  taskKey: string;
  op: string;
}

interface WorkspaceFilesViewProps {
  sessionId: string;
  workspaceDir?: string | null;
  requestedFile?: {
    path: string;
    startLine?: number;
    endLine?: number;
    nonce: number;
  } | null;
  isVisible?: boolean;
  modifiedFiles?: Record<string, ModifiedFileBadge>;
  onConsumeRequestedFile?: () => void;
  onClose?: () => void;
  onQuoteSelection?: (selection: {
    text: string;
    filePath: string;
    fileLabel: string;
  }) => void;
}

function fileBasename(p: string): string {
  const norm = p.replace(/\\/g, "/");
  const idx = norm.lastIndexOf("/");
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

function formatDownloadBytes(bytes?: number): string {
  if (bytes === undefined || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface DownloadToastItem {
  id: string;
  fileName: string;
  status: "downloading" | "completed" | "error";
  progress: number;
  sizeBytes?: number;
  savedPath?: string;
  error?: string;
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

function renderHighlightedSearchLine(
  line: string,
  query: string,
  activeOccurrenceIndex: number | null,
): React.ReactNode {
  const lowerLine = line.toLowerCase();
  const lowerQuery = query.toLowerCase();
  if (!lowerQuery) return line || " ";

  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let occurrence = 0;
  while (cursor <= lowerLine.length) {
    const idx = lowerLine.indexOf(lowerQuery, cursor);
    if (idx === -1) {
      if (cursor < line.length) {
        parts.push(line.slice(cursor));
      }
      break;
    }
    if (idx > cursor) {
      parts.push(line.slice(cursor, idx));
    }
    const isActive = activeOccurrenceIndex === occurrence;
    parts.push(
      <mark
        key={`${idx}-${occurrence}`}
        data-active-match={isActive ? "true" : "false"}
        className={cn(
          "rounded-xs px-0.5 text-foreground",
          isActive
            ? "bg-amber-400/80 dark:bg-amber-400/70 text-neutral-950 font-medium"
            : "bg-yellow-300/45 dark:bg-yellow-500/35",
        )}
      >
        {line.slice(idx, idx + query.length)}
      </mark>,
    );
    occurrence += 1;
    cursor = idx + query.length;
  }
  return parts.length > 0 ? parts : " ";
}

function ShikiCodeBlock({
  code,
  language,
  highlightRange,
  searchQuery,
  activeMatch,
}: {
  code: string;
  language: string;
  highlightRange?: { startLine: number; endLine: number } | null;
  searchQuery?: string;
  activeMatch?: { line: number; occurrenceInLine: number } | null;
}) {
  const [shikiLines, setShikiLines] = useState<string[] | null>(null);

  useEffect(() => {
    let active = true;
    setShikiLines(null);
    highlightCodeToLines(code, language).then((res) => {
      if (active) setShikiLines(res);
    });
    return () => {
      active = false;
    };
  }, [code, language]);

  const rawLines = useMemo(() => code.split(/\r?\n/), [code]);
  const trimmedSearch = searchQuery?.trim() ?? "";

  return (
    <pre className="font-mono text-xs leading-relaxed text-foreground/95 overflow-x-auto">
      {rawLines.map((line, i) => {
        const lineNum = i + 1;
        const isRangeHighlighted = Boolean(
          highlightRange &&
            lineNum >= highlightRange.startLine &&
            lineNum <= highlightRange.endLine,
        );
        const activeOcc =
          activeMatch && activeMatch.line === lineNum
            ? activeMatch.occurrenceInLine
            : null;
        const shikiLineHtml = !trimmedSearch ? shikiLines?.[i] : undefined;

        return (
          <div
            key={lineNum}
            data-line={lineNum}
            data-highlighted={isRangeHighlighted ? "true" : "false"}
            className={cn(
              "flex border-l-2 transition-colors duration-700",
              isRangeHighlighted
                ? "bg-amber-500/20 border-l-amber-400"
                : "border-l-transparent hover:bg-muted/30",
            )}
          >
            <span className="select-none w-11 shrink-0 pr-3 text-right text-muted-foreground/50 tabular-nums">
              {lineNum}
            </span>
            {shikiLineHtml !== undefined ? (
              <span
                className="flex-1 whitespace-pre"
                // Shiki escapes code tokens safely
                dangerouslySetInnerHTML={{ __html: shikiLineHtml || " " }}
              />
            ) : trimmedSearch ? (
              <span className="flex-1 whitespace-pre">
                {renderHighlightedSearchLine(line, trimmedSearch, activeOcc)}
              </span>
            ) : (
              <span className="flex-1 whitespace-pre">{line || " "}</span>
            )}
          </div>
        );
      })}
    </pre>
  );
}

export default function WorkspaceFilesView({
  sessionId,
  workspaceDir,
  requestedFile,
  isVisible = true,
  modifiedFiles,
  onConsumeRequestedFile,
  onQuoteSelection,
}: WorkspaceFilesViewProps) {
  const [files, setFiles] = useState<string[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [openTabs, setOpenTabs] = useState<OpenFileTab[]>([]);
  const [activeTab, setActiveTab] = useState<string>("__files__");
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [justUpdatedKey, setJustUpdatedKey] = useState<string | null>(null);
  const [fileTabContextMenu, setFileTabContextMenu] = useState<{
    key: string;
    x: number;
    y: number;
  } | null>(null);
  const [fileContextMenu, setFileContextMenu] = useState<{
    path: string;
    isDir: boolean;
    inViewer: boolean;
    isBinary?: boolean;
    cachedContent?: string;
    x: number;
    y: number;
  } | null>(null);
  const [showHeaderActionsMenu, setShowHeaderActionsMenu] = useState(false);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const fileContextMenuRef = useRef<HTMLDivElement | null>(null);
  const headerActionsMenuRef = useRef<HTMLDivElement | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const downloadTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const [downloads, setDownloads] = useState<DownloadToastItem[]>([]);
  const fileBodyRef = useRef<HTMLDivElement | null>(null);
  const fileSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [showFileSearch, setShowFileSearch] = useState(false);
  const [fileSearchQuery, setFileSearchQuery] = useState("");
  const [fileSearchIndex, setFileSearchIndex] = useState(0);
  const [fileSelectionAction, setFileSelectionAction] = useState<{
    text: string;
    left: number;
    top: number;
    filePath: string;
    fileLabel: string;
  } | null>(null);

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
    async (
      rawPath: string,
      opts?: {
        background?: boolean;
        startLine?: number;
        endLine?: number;
        nonce?: number;
      },
    ) => {
      const key = normalizeForKey(rawPath, workspaceDir);
      if (!key) return;
      const label = fileBasename(key);
      const previewKind = getPreviewKind(label);
      const hasRange = typeof opts?.startLine === "number" && opts.startLine > 0;
      const highlightRange = hasRange
        ? {
            startLine: opts!.startLine!,
            endLine: Math.max(opts!.startLine!, opts!.endLine ?? opts!.startLine!),
            nonce: opts?.nonce ?? Date.now(),
          }
        : undefined;
      const defaultMode: "preview" | "code" =
        hasRange || (previewKind !== "markdown" && previewKind !== "svg")
          ? "code"
          : "preview";

      if (!opts?.background) {
        setActiveTab(key);
        setOpenTabs((prev) => {
          const exists = prev.some((t) => t.key === key);
          if (exists) {
            return prev.map((t) =>
              t.key === key
                ? {
                    ...t,
                    loading: true,
                    error: null,
                    ...(hasRange
                      ? { viewMode: "code" as const, highlightRange }
                      : {}),
                  }
                : t,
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
              viewMode: defaultMode,
              ...(highlightRange ? { highlightRange } : {}),
            },
          ];
        });
      }

      try {
        const data = await readSessionWorkspaceFile(sessionId, rawPath);
        setOpenTabs((prev) =>
          prev.map((t) => {
            if (t.key !== key) return t;
            const changed = t.data && t.data.content !== data.content;
            if (changed) {
              setJustUpdatedKey(key);
              setTimeout(() => setJustUpdatedKey(null), 1500);
            }
            return { ...t, loading: false, data, error: null };
          }),
        );
      } catch (err) {
        if (!opts?.background) {
          const msg =
            err instanceof Error
              ? err.message
              : String(err || "Failed to read file");
          setOpenTabs((prev) =>
            prev.map((t) =>
              t.key === key ? { ...t, loading: false, error: msg } : t,
            ),
          );
        }
      }
    },
    [sessionId, workspaceDir],
  );

  useEffect(() => {
    if (requestedFile?.path) {
      void openFile(requestedFile.path, {
        startLine: requestedFile.startLine,
        endLine: requestedFile.endLine,
        nonce: requestedFile.nonce,
      });
      onConsumeRequestedFile?.();
    }
  }, [
    requestedFile?.nonce,
    requestedFile?.path,
    requestedFile?.startLine,
    requestedFile?.endLine,
    openFile,
    onConsumeRequestedFile,
  ]);

  useEffect(() => {
    if (!fileTabContextMenu && !fileContextMenu && !showHeaderActionsMenu) return;
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        fileTabContextMenu &&
        contextMenuRef.current &&
        !contextMenuRef.current.contains(target)
      ) {
        setFileTabContextMenu(null);
      }
      if (
        fileContextMenu &&
        fileContextMenuRef.current &&
        !fileContextMenuRef.current.contains(target)
      ) {
        setFileContextMenu(null);
      }
      if (
        showHeaderActionsMenu &&
        headerActionsMenuRef.current &&
        !headerActionsMenuRef.current.contains(target)
      ) {
        setShowHeaderActionsMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFileTabContextMenu(null);
        setFileContextMenu(null);
        setShowHeaderActionsMenu(false);
      }
    };
    const handleScroll = () => {
      setFileTabContextMenu(null);
      setFileContextMenu(null);
    };
    window.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [fileTabContextMenu, fileContextMenu, showHeaderActionsMenu]);

  // Live follow: auto-refresh active file / explorer when worker stream updates
  useEffect(() => {
    if (openTabs.length === 0 && activeTab === "__files__") return;
    return subscribeWorkerStreamStore(() => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(() => {
        if (activeTab === "__files__") {
          void loadFiles();
        } else {
          void openFile(activeTab, { background: true });
        }
      }, 600);
    });
  }, [activeTab, openTabs.length, loadFiles, openFile]);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      for (const timer of downloadTimersRef.current) {
        clearTimeout(timer);
      }
      downloadTimersRef.current.clear();
    };
  }, []);

  const closeTabs = (keys: string[]) => {
    if (keys.length === 0) return;
    const keySet = new Set(keys);
    setOpenTabs((prev) => {
      const next = prev.filter((t) => !keySet.has(t.key));
      if (keySet.has(activeTab)) {
        setActiveTab(next.length > 0 ? next[next.length - 1].key : "__files__");
      }
      return next;
    });
  };

  const closeTab = (key: string) => {
    closeTabs([key]);
  };

  const handleCopyPath = useCallback((path: string) => {
    void navigator.clipboard?.writeText(path);
    setCopiedPath(path);
    setTimeout(() => setCopiedPath(null), 1500);
  }, []);

  const handleCopyContent = useCallback(
    async (path: string, cachedContent?: string) => {
      try {
        if (cachedContent !== undefined) {
          void navigator.clipboard?.writeText(cachedContent);
          setCopiedPath(path);
          setTimeout(() => setCopiedPath(null), 1500);
          return;
        }
        const data = await readSessionWorkspaceFile(sessionId, path);
        if (!data.isBinary) {
          void navigator.clipboard?.writeText(data.content);
          setCopiedPath(path);
          setTimeout(() => setCopiedPath(null), 1500);
        }
      } catch {
        // Ignore clipboard/read failures
      }
    },
    [sessionId],
  );

  const dismissDownload = useCallback((id: string) => {
    setDownloads((prev) => prev.filter((d) => d.id !== id));
  }, []);

  const handleDownloadFile = useCallback(
    async (path: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const initialName = fileBasename(path) || "download";
      setDownloads((prev) => [
        ...prev.slice(-2),
        {
          id,
          fileName: initialName,
          status: "downloading",
          progress: 20,
        },
      ]);

      const progressTimer = setInterval(() => {
        setDownloads((prev) =>
          prev.map((d) =>
            d.id === id && d.status === "downloading"
              ? { ...d, progress: Math.min(90, d.progress + 15) }
              : d,
          ),
        );
      }, 140);

      try {
        if (isLocalBackend()) {
          const saved = await downloadSessionWorkspaceFile(sessionId, path);
          setDownloads((prev) =>
            prev.map((d) =>
              d.id === id
                ? {
                    ...d,
                    fileName: saved.fileName || initialName,
                    status: "completed",
                    progress: 100,
                    sizeBytes: saved.sizeBytes,
                    savedPath: saved.savedPath,
                  }
                : d,
            ),
          );
        } else {
          const res = await readSessionWorkspaceFileForDownload(sessionId, path);
          const link = document.createElement("a");
          link.href = `data:${res.mimeType || "application/octet-stream"};base64,${res.base64Data}`;
          link.download = res.name || initialName;
          document.body.appendChild(link);
          link.click();
          link.remove();
          setDownloads((prev) =>
            prev.map((d) =>
              d.id === id
                ? {
                    ...d,
                    fileName: res.name || initialName,
                    status: "completed",
                    progress: 100,
                    sizeBytes: res.sizeBytes,
                  }
                : d,
            ),
          );
        }

        const dismissTimer = setTimeout(() => {
          downloadTimersRef.current.delete(dismissTimer);
          setDownloads((prev) => prev.filter((d) => d.id !== id));
        }, 12000);
        downloadTimersRef.current.add(dismissTimer);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : String(err || "Download failed");
        setDownloads((prev) =>
          prev.map((d) =>
            d.id === id
              ? { ...d, status: "error", progress: 100, error: msg }
              : d,
          ),
        );
      } finally {
        clearInterval(progressTimer);
      }
    },
    [sessionId],
  );

  const handleRevealInExplorer = useCallback(
    (path: string) => {
      void revealSessionWorkspaceFile(sessionId, path).catch(() => {});
    },
    [sessionId],
  );

  const openInFileSearch = useCallback(() => {
    setShowFileSearch(true);
    setTimeout(() => {
      fileSearchInputRef.current?.focus();
      fileSearchInputRef.current?.select();
    }, 0);
  }, []);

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

  const clearFileSelection = useCallback(() => {
    setFileSelectionAction(null);
    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // ignore in non-browser environments
    }
  }, []);

  const updateFileSelectionAction = useCallback(() => {
    const container = fileBodyRef.current;
    const sel = typeof window !== "undefined" ? window.getSelection() : null;
    if (
      !onQuoteSelection ||
      !activeFileTab?.data ||
      !container ||
      !sel ||
      sel.isCollapsed ||
      sel.rangeCount === 0
    ) {
      setFileSelectionAction(null);
      return;
    }
    const text = sel.toString().trim();
    if (!text) {
      setFileSelectionAction(null);
      return;
    }
    const range = sel.getRangeAt(0);
    const inside =
      container.contains(range.commonAncestorContainer) ||
      (Boolean(sel.anchorNode && container.contains(sel.anchorNode)) &&
        Boolean(sel.focusNode && container.contains(sel.focusNode)));
    if (!inside) {
      setFileSelectionAction(null);
      return;
    }
    const rect = range.getBoundingClientRect();
    const viewportWidth =
      typeof window !== "undefined" ? window.innerWidth : 0;
    const viewportHeight =
      typeof window !== "undefined" ? window.innerHeight : 0;
    const pillWidth = 150;
    const left =
      viewportWidth > 0
        ? Math.max(
            8,
            Math.min(
              Math.max(rect.left, rect.right - pillWidth),
              viewportWidth - pillWidth - 8,
            ),
          )
        : rect.left;
    const top =
      viewportHeight > 0 && rect.bottom + 44 > viewportHeight
        ? Math.max(8, rect.top - 40)
        : rect.bottom + 6;
    setFileSelectionAction({
      text,
      left,
      top,
      filePath: activeFileTab.data.relativePath || activeFileTab.data.path,
      fileLabel: activeFileTab.label,
    });
  }, [activeFileTab, onQuoteSelection]);

  useEffect(() => {
    setFileSelectionAction(null);
  }, [activeTab]);

  const activeTabHighlight = activeFileTab?.highlightRange ?? null;
  const activeTabHasData = Boolean(activeFileTab?.data);
  useEffect(() => {
    if (!activeTabHighlight || !activeTabHasData || !activeFileTab) return;
    const targetLine = activeTabHighlight.startLine;
    const container = fileBodyRef.current;
    const lineEl = container?.querySelector<HTMLElement>(
      `[data-line="${targetLine}"]`,
    );
    lineEl?.scrollIntoView?.({ block: "center", behavior: "smooth" });

    const tabKey = activeFileTab.key;
    const nonce = activeTabHighlight.nonce;
    const timer = setTimeout(() => {
      setOpenTabs((prev) =>
        prev.map((t) =>
          t.key === tabKey && t.highlightRange?.nonce === nonce
            ? { ...t, highlightRange: null }
            : t,
        ),
      );
    }, 2500);
    return () => clearTimeout(timer);
  }, [activeTabHighlight?.nonce, activeTabHasData, activeFileTab?.key]);

  const fileSearchMatches = useMemo(() => {
    const q = fileSearchQuery.trim().toLowerCase();
    const content = activeFileTab?.data?.content;
    if (!q || !content || activeFileTab?.data?.isBinary) return [];
    const lines = content.split(/\r?\n/);
    const matches: Array<{ line: number; occurrenceInLine: number }> = [];
    for (let i = 0; i < lines.length; i += 1) {
      const lowerLine = lines[i].toLowerCase();
      let cursor = 0;
      let occurrenceInLine = 0;
      while (cursor <= lowerLine.length) {
        const idx = lowerLine.indexOf(q, cursor);
        if (idx === -1) break;
        matches.push({ line: i + 1, occurrenceInLine });
        occurrenceInLine += 1;
        cursor = idx + q.length;
      }
    }
    return matches;
  }, [fileSearchQuery, activeFileTab?.data?.content, activeFileTab?.data?.isBinary]);

  const normalizedSearchIndex =
    fileSearchMatches.length > 0
      ? ((fileSearchIndex % fileSearchMatches.length) + fileSearchMatches.length) %
        fileSearchMatches.length
      : 0;
  const activeSearchMatch =
    fileSearchMatches.length > 0
      ? fileSearchMatches[normalizedSearchIndex]
      : null;

  useEffect(() => {
    setFileSearchIndex(0);
  }, [fileSearchQuery, activeTab]);

  useEffect(() => {
    if (!showFileSearch || !fileSearchQuery.trim() || !activeFileTab) return;
    if (activeFileTab.viewMode === "preview") {
      setOpenTabs((prev) =>
        prev.map((t) =>
          t.key === activeFileTab.key ? { ...t, viewMode: "code" } : t,
        ),
      );
    }
  }, [showFileSearch, fileSearchQuery, activeFileTab?.key, activeFileTab?.viewMode]);

  useEffect(() => {
    if (!activeSearchMatch || !fileBodyRef.current) return;
    const el = fileBodyRef.current.querySelector<HTMLElement>(
      `[data-line="${activeSearchMatch.line}"]`,
    );
    el?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, [activeSearchMatch?.line, normalizedSearchIndex]);

  useEffect(() => {
    if (!isVisible || !activeFileTab?.data || activeFileTab.data.isBinary) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        e.stopPropagation();
        setShowFileSearch(true);
        setTimeout(() => {
          fileSearchInputRef.current?.focus();
          fileSearchInputRef.current?.select();
        }, 0);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isVisible, activeFileTab?.key, activeFileTab?.data]);

  useEffect(() => {
    const onSelectionChange = () => {
      const container = fileBodyRef.current;
      const sel = window.getSelection();
      if (!container || !sel || sel.isCollapsed || sel.rangeCount === 0) {
        setFileSelectionAction(null);
        return;
      }
      const range = sel.getRangeAt(0);
      if (!container.contains(range.commonAncestorContainer)) {
        setFileSelectionAction(null);
      }
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () =>
      document.removeEventListener("selectionchange", onSelectionChange);
  }, []);

  useEffect(() => {
    if (!fileSelectionAction || !onQuoteSelection) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFileSelectionAction(null);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") {
        e.preventDefault();
        onQuoteSelection({
          text: fileSelectionAction.text,
          filePath: fileSelectionAction.filePath,
          fileLabel: fileSelectionAction.fileLabel,
        });
        clearFileSelection();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fileSelectionAction, onQuoteSelection, clearFileSelection]);

  const activePreviewKind = activeFileTab
    ? getPreviewKind(
        activeFileTab.label,
        activeFileTab.data?.language,
      )
    : null;

  const renderFileRowActions = (filePath: string) => {
    const norm = filePath.replace(/\\/g, "/");
    const mod = modifiedFiles?.[norm];
    return (
      <span className="ml-auto flex items-center gap-1.5 shrink-0">
        {mod && (
          <span className="px-1.5 py-0 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[10px] font-medium">
            {mod.taskKey} · {mod.op}
          </span>
        )}
        <button
          type="button"
          aria-label={`Copy path ${filePath}`}
          title="Copy relative path"
          onClick={(e) => {
            e.stopPropagation();
            void navigator.clipboard?.writeText(filePath);
            setCopiedPath(filePath);
            setTimeout(() => setCopiedPath(null), 1200);
          }}
          className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-opacity"
        >
          {copiedPath === filePath ? (
            <Check className="h-3 w-3 text-emerald-500" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
        </button>
      </span>
    );
  };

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
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setFileContextMenu({
                  path: node.path,
                  isDir: true,
                  inViewer: false,
                  x: Math.min(e.clientX, window.innerWidth - 210),
                  y: Math.min(e.clientY, window.innerHeight - 160),
                });
              }}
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
              <span className="truncate font-medium">{node.name}</span>
            </button>
            {isOpen && renderTreeNodes(node.children, depth + 1)}
          </div>
        );
      }

      const { Icon, colorClass } = getFileIconMeta(node.name);
      return (
        <div
          key={node.path}
          role="button"
          tabIndex={0}
          onClick={() => void openFile(node.path)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setFileContextMenu({
              path: node.path,
              isDir: false,
              inViewer: false,
              x: Math.min(e.clientX, window.innerWidth - 210),
              y: Math.min(e.clientY, window.innerHeight - 210),
            });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              void openFile(node.path);
            }
          }}
          style={{ paddingLeft: `${26 + depth * 14}px` }}
          className="group w-full flex items-center gap-1.5 py-1 pr-2 rounded hover:bg-accent/60 text-left text-xs text-foreground/90 cursor-pointer"
        >
          <Icon className={cn("h-3.5 w-3.5 shrink-0", colorClass)} />
          <span className="truncate">{node.name}</span>
          {renderFileRowActions(node.path)}
        </div>
      );
    });

  return (
    <div
      className="flex-1 flex flex-col min-w-0 min-h-0 bg-background"
      aria-label="Workspace files explorer"
    >
      {/* Tab Bar — hidden while no file tabs are open (SessionView already
          exposes the Chat/Files switch) */}
      {openTabs.length > 0 && (
      <div className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 border-b border-border bg-card/40 overflow-x-auto no-scrollbar text-xs">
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

        {openTabs.map((t) => {
          const { Icon, colorClass } = getFileIconMeta(t.label);
          return (
            <div
              key={t.key}
              onMouseDown={(e) => {
                if (e.button === 1) e.preventDefault();
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  closeTab(t.key);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setFileTabContextMenu({
                  key: t.key,
                  x: Math.min(e.clientX, window.innerWidth - 196),
                  y: Math.min(e.clientY, window.innerHeight - 160),
                });
              }}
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
                <Icon className={cn("h-3 w-3 shrink-0", colorClass)} />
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
          );
        })}
      </div>
      )}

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
            {modifiedFiles && Object.keys(modifiedFiles).length > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[10px] font-medium shrink-0 whitespace-nowrap">
                {Object.keys(modifiedFiles).length} modified by team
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
              ? filteredFiles.map((filePath) => {
                  const { Icon, colorClass } = getFileIconMeta(filePath);
                  return (
                    <div
                      key={filePath}
                      role="button"
                      tabIndex={0}
                      onClick={() => void openFile(filePath)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setFileContextMenu({
                          path: filePath,
                          isDir: false,
                          inViewer: false,
                          x: Math.min(e.clientX, window.innerWidth - 210),
                          y: Math.min(e.clientY, window.innerHeight - 210),
                        });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          void openFile(filePath);
                        }
                      }}
                      className="group w-full flex items-center gap-2 px-2.5 py-1 rounded hover:bg-accent/60 text-left text-xs font-mono text-foreground/90 cursor-pointer"
                    >
                      <Icon className={cn("h-3.5 w-3.5 shrink-0", colorClass)} />
                      <span className="truncate">{filePath}</span>
                      {renderFileRowActions(filePath)}
                    </div>
                  );
                })
              : renderTreeNodes(tree)}
          </div>
        </div>
      ) : activeFileTab ? (
        <div className="flex-1 flex flex-col min-h-0">
          {/* File Viewer Sub-header */}
          <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-1.5 border-b border-border/60 bg-card/20 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span
                title={activeFileTab.data?.path ?? activeFileTab.key}
                className="font-mono text-[11px] text-muted-foreground truncate"
              >
                {activeFileTab.data?.relativePath ?? activeFileTab.key}
              </span>
              {activeFileTab.data && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-[10px] font-medium shrink-0">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  {justUpdatedKey === activeFileTab.key ? "Updated" : "Synced"}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {activeFileTab.data?.language && (
                <span className="px-1.5 py-0.5 rounded bg-muted text-[10px] text-muted-foreground capitalize">
                  {activeFileTab.data.language}
                </span>
              )}
              {activePreviewKind && (
                <div className="inline-flex rounded-md border border-border/80 overflow-hidden">
                  <button
                    type="button"
                    aria-pressed={activeFileTab.viewMode === "preview"}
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
                      "inline-flex items-center gap-1 px-2 py-0.5 text-[10px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
                      activeFileTab.viewMode === "preview"
                        ? "bg-primary/15 text-primary font-medium"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {activePreviewKind === "csv" ? (
                      <Table2 className="h-3 w-3" />
                    ) : (
                      <Eye className="h-3 w-3" />
                    )}
                    {activePreviewKind === "json"
                      ? "Formatted"
                      : activePreviewKind === "csv"
                        ? "Table"
                        : "Preview"}
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeFileTab.viewMode === "code"}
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
                      "inline-flex items-center gap-1 px-2 py-0.5 text-[10px] border-l border-border/80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
                      activeFileTab.viewMode === "code"
                        ? "bg-primary/15 text-primary font-medium"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Code2 className="h-3 w-3" />
                    {activePreviewKind === "markdown" ? "Raw" : "Code"}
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
                <>
                  <button
                    type="button"
                    aria-label="Find in file"
                    title="Find in file (Ctrl+F)"
                    onClick={() => {
                      setShowFileSearch((v) => {
                        const next = !v;
                        if (next) {
                          setTimeout(() => {
                            fileSearchInputRef.current?.focus();
                            fileSearchInputRef.current?.select();
                          }, 0);
                        }
                        return next;
                      });
                    }}
                    className={cn(
                      "p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground",
                      showFileSearch && "bg-primary/15 text-primary",
                    )}
                  >
                    <Search className="h-3.5 w-3.5" />
                  </button>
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
                </>
              )}
              <div ref={headerActionsMenuRef} className="relative">
                <button
                  type="button"
                  aria-label="File actions"
                  aria-haspopup="menu"
                  aria-expanded={showHeaderActionsMenu}
                  onClick={() => setShowHeaderActionsMenu((v) => !v)}
                  className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground"
                >
                  <MoreVertical className="h-3.5 w-3.5" />
                </button>
                {showHeaderActionsMenu && (
                  <div
                    role="menu"
                    aria-label="File actions menu"
                    className="absolute right-0 top-full mt-1 z-50 min-w-[190px] rounded-xl border border-border bg-card text-card-foreground shadow-xl py-1.5 text-xs"
                  >
                    {activeFileTab.data && !activeFileTab.data.isBinary && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShowHeaderActionsMenu(false);
                          void handleCopyContent(
                            activeFileTab.key,
                            activeFileTab.data?.content ?? "",
                          );
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors text-left"
                      >
                        <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                        <span>Copy Content</span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowHeaderActionsMenu(false);
                        void handleDownloadFile(activeFileTab.key);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors text-left"
                    >
                      <Download className="h-3.5 w-3.5 text-muted-foreground" />
                      <span>Download File</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowHeaderActionsMenu(false);
                        handleCopyPath(
                          activeFileTab.data?.path ?? activeFileTab.key,
                        );
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors text-left"
                    >
                      <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                      <span>Copy Path</span>
                    </button>
                    {activeFileTab.data && !activeFileTab.data.isBinary && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShowHeaderActionsMenu(false);
                          openInFileSearch();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors text-left"
                      >
                        <Search className="h-3.5 w-3.5 text-muted-foreground" />
                        <span>Search</span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowHeaderActionsMenu(false);
                        handleRevealInExplorer(activeFileTab.key);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors text-left"
                    >
                      <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                      <span>Show in File Explorer</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {showFileSearch &&
            activeFileTab.data &&
            !activeFileTab.data.isBinary && (
              <div className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 border-b border-border/60 bg-muted/30 text-xs">
                <Search className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <input
                  ref={fileSearchInputRef}
                  type="text"
                  aria-label="Find in file"
                  placeholder="Find in file..."
                  value={fileSearchQuery}
                  onChange={(e) => setFileSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setShowFileSearch(false);
                    } else if (e.key === "Enter" && fileSearchMatches.length > 0) {
                      e.preventDefault();
                      setFileSearchIndex((prev) =>
                        e.shiftKey ? prev - 1 : prev + 1,
                      );
                    }
                  }}
                  className="flex-1 min-w-0 h-6 px-2 rounded border border-input bg-background text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                />
                <span className="text-[11px] text-muted-foreground tabular-nums shrink-0 min-w-[54px] text-right">
                  {fileSearchQuery.trim()
                    ? fileSearchMatches.length > 0
                      ? `${normalizedSearchIndex + 1} of ${fileSearchMatches.length}`
                      : "No results"
                    : ""}
                </span>
                <button
                  type="button"
                  aria-label="Previous match"
                  disabled={fileSearchMatches.length === 0}
                  onClick={() => setFileSearchIndex((prev) => prev - 1)}
                  className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground disabled:opacity-40"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Next match"
                  disabled={fileSearchMatches.length === 0}
                  onClick={() => setFileSearchIndex((prev) => prev + 1)}
                  className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground disabled:opacity-40"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Close file search"
                  onClick={() => setShowFileSearch(false)}
                  className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

          {/* File Body */}
          <div
            ref={fileBodyRef}
            onMouseUp={updateFileSelectionAction}
            onKeyUp={updateFileSelectionAction}
            onScroll={() => setFileSelectionAction(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setFileContextMenu({
                path: activeFileTab.key,
                isDir: false,
                inViewer: true,
                isBinary: activeFileTab.data?.isBinary ?? false,
                cachedContent: activeFileTab.data?.isBinary
                  ? undefined
                  : activeFileTab.data?.content,
                x: Math.min(e.clientX, window.innerWidth - 210),
                y: Math.min(e.clientY, window.innerHeight - 230),
              });
            }}
            className="flex-1 overflow-auto p-3"
          >
            {activeFileTab.loading && !activeFileTab.data ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                <span>Reading file…</span>
              </div>
            ) : activeFileTab.error ? (
              <div className="p-3 rounded-lg border border-destructive/40 bg-destructive/10 text-destructive text-xs">
                {activeFileTab.error}
              </div>
            ) : activeFileTab.data?.imageDataUrl ? (
              <div className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border border-border/70 bg-card/40">
                <img
                  src={activeFileTab.data.imageDataUrl}
                  alt={activeFileTab.label}
                  className="max-w-full max-h-[75vh] object-contain rounded-lg border border-border/60"
                />
                <span className="text-[11px] text-muted-foreground font-mono">
                  {activeFileTab.data.relativePath} ·{" "}
                  {(activeFileTab.data.sizeBytes / 1024).toFixed(1)} KB
                </span>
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
                {activeFileTab.viewMode === "preview" &&
                activePreviewKind === "markdown" ? (
                  <div className="max-w-4xl mx-auto text-sm">
                    <MarkdownMessage content={activeFileTab.data.content} />
                  </div>
                ) : activeFileTab.viewMode === "preview" &&
                  activePreviewKind === "svg" ? (
                  <div className="flex items-center justify-center p-6 rounded-xl border border-border/70 bg-card/40">
                    <img
                      src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(activeFileTab.data.content)}`}
                      alt={activeFileTab.label}
                      className="max-w-full max-h-[70vh] object-contain"
                    />
                  </div>
                ) : activeFileTab.viewMode === "preview" &&
                  activePreviewKind === "html" ? (
                  <iframe
                    sandbox=""
                    srcDoc={activeFileTab.data.content}
                    title={activeFileTab.label}
                    className="w-full h-[70vh] rounded-lg border border-border bg-white"
                  />
                ) : activeFileTab.viewMode === "preview" &&
                  activePreviewKind === "json" ? (
                  <ShikiCodeBlock
                    code={(() => {
                      try {
                        return JSON.stringify(
                          JSON.parse(activeFileTab.data.content),
                          null,
                          2,
                        );
                      } catch {
                        return activeFileTab.data.content;
                      }
                    })()}
                    language="json"
                  />
                ) : activeFileTab.viewMode === "preview" &&
                  activePreviewKind === "csv" ? (
                  <div className="overflow-auto rounded-lg border border-border">
                    <table className="w-full text-xs text-left border-collapse">
                      <tbody>
                        {parseCsvRows(activeFileTab.data.content).map(
                          (row, rIdx) => (
                            <tr
                              key={rIdx}
                              className={cn(
                                "border-b border-border/50",
                                rIdx === 0 &&
                                  "bg-muted/50 font-semibold text-foreground",
                              )}
                            >
                              {row.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="px-2.5 py-1.5 border-r border-border/40 last:border-r-0 font-mono"
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ),
                        )}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <ShikiCodeBlock
                    code={activeFileTab.data.content}
                    language={activeFileTab.data.language}
                    highlightRange={activeFileTab.highlightRange}
                    searchQuery={showFileSearch ? fileSearchQuery : undefined}
                    activeMatch={showFileSearch ? activeSearchMatch : null}
                  />
                )}
              </>
            ) : null}
          </div>
        </div>
      ) : null}

      {fileTabContextMenu &&
        (() => {
          const targetIdx = openTabs.findIndex(
            (t) => t.key === fileTabContextMenu.key,
          );
          if (targetIdx === -1) return null;
          const otherKeys = openTabs
            .filter((t) => t.key !== fileTabContextMenu.key)
            .map((t) => t.key);
          const rightKeys = openTabs.slice(targetIdx + 1).map((t) => t.key);
          const allKeys = openTabs.map((t) => t.key);

          return (
            <div
              ref={contextMenuRef}
              role="menu"
              aria-label="File tab actions"
              style={{ left: fileTabContextMenu.x, top: fileTabContextMenu.y }}
              className="fixed z-50 min-w-[180px] rounded-lg border border-border bg-card text-card-foreground shadow-xl py-1 text-xs"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const key = fileTabContextMenu.key;
                  setFileTabContextMenu(null);
                  void handleDownloadFile(key);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors text-left"
              >
                <Download className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Download File</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const key = fileTabContextMenu.key;
                  setFileTabContextMenu(null);
                  handleCopyPath(key);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors text-left"
              >
                <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Copy Path</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const key = fileTabContextMenu.key;
                  setFileTabContextMenu(null);
                  handleRevealInExplorer(key);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors text-left"
              >
                <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                <span>Show in File Explorer</span>
              </button>
              <div className="my-1 border-t border-border" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const key = fileTabContextMenu.key;
                  setFileTabContextMenu(null);
                  closeTab(key);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors"
              >
                Close
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={otherKeys.length === 0}
                onClick={() => {
                  setFileTabContextMenu(null);
                  closeTabs(otherKeys);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors disabled:opacity-40 disabled:pointer-events-none"
              >
                Close other tabs
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={rightKeys.length === 0}
                onClick={() => {
                  setFileTabContextMenu(null);
                  closeTabs(rightKeys);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors disabled:opacity-40 disabled:pointer-events-none"
              >
                Close tabs to the right
              </button>
              <div className="my-1 border-t border-border" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setFileTabContextMenu(null);
                  closeTabs(allKeys);
                }}
                className="w-full text-left px-3 py-1.5 text-destructive hover:bg-destructive/10 transition-colors"
              >
                Close all tabs
              </button>
            </div>
          );
        })()}

      {fileContextMenu && (
        <div
          ref={fileContextMenuRef}
          role="menu"
          aria-label="Workspace file actions"
          style={{ left: fileContextMenu.x, top: fileContextMenu.y }}
          className="fixed z-50 min-w-[195px] rounded-xl border border-border bg-card text-card-foreground shadow-xl py-1.5 text-xs"
        >
          {!fileContextMenu.isDir && !fileContextMenu.inViewer && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = fileContextMenu.path;
                setFileContextMenu(null);
                void openFile(target);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors text-left"
            >
              <Eye className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Open</span>
            </button>
          )}
          {!fileContextMenu.isDir && !fileContextMenu.isBinary && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = fileContextMenu.path;
                const cached = fileContextMenu.cachedContent;
                setFileContextMenu(null);
                void handleCopyContent(target, cached);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors text-left"
            >
              <Copy className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Copy Content</span>
            </button>
          )}
          {!fileContextMenu.isDir && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = fileContextMenu.path;
                setFileContextMenu(null);
                void handleDownloadFile(target);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors text-left"
            >
              <Download className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Download File</span>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = fileContextMenu.path;
              setFileContextMenu(null);
              handleCopyPath(target);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors text-left"
          >
            <Copy className="h-3.5 w-3.5 text-muted-foreground" />
            <span>Copy Path</span>
          </button>
          {fileContextMenu.inViewer && !fileContextMenu.isBinary && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setFileContextMenu(null);
                openInFileSearch();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors text-left"
            >
              <Search className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Search</span>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = fileContextMenu.path;
              setFileContextMenu(null);
              handleRevealInExplorer(target);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors text-left"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
            <span>Show in File Explorer</span>
          </button>
        </div>
      )}

      {downloads.length > 0 && (
        <div
          role="status"
          aria-label="File downloads"
          className="fixed bottom-4 right-4 z-50 w-80 space-y-2"
        >
          {downloads.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-border bg-card/95 backdrop-blur-sm text-card-foreground shadow-2xl p-3 text-xs space-y-2"
            >
              <div className="flex items-start gap-2.5">
                {item.status === "downloading" ? (
                  <Loader2 className="h-4 w-4 text-primary animate-spin shrink-0 mt-0.5" />
                ) : item.status === "completed" ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
                )}
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate text-foreground">
                    {item.fileName}
                  </div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    {item.status === "downloading"
                      ? `Downloading… ${item.progress}%`
                      : item.status === "completed"
                        ? item.savedPath
                          ? `Saved to Downloads${item.sizeBytes !== undefined ? ` · ${formatDownloadBytes(item.sizeBytes)}` : ""}`
                          : `Downloaded${item.sizeBytes !== undefined ? ` · ${formatDownloadBytes(item.sizeBytes)}` : ""}`
                        : item.error || "Download failed"}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss download"
                  onClick={() => dismissDownload(item.id)}
                  className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden">
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={item.progress}
                  className={cn(
                    "h-full transition-all duration-150",
                    item.status === "error"
                      ? "bg-destructive"
                      : item.status === "completed"
                        ? "bg-emerald-500"
                        : "bg-primary",
                  )}
                  style={{ width: `${item.progress}%` }}
                />
              </div>

              {item.status === "completed" && item.savedPath && (
                <div className="flex items-center gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (item.savedPath) {
                        void openFileInDefaultApp(item.savedPath).catch(() => {});
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border bg-background hover:bg-accent text-foreground text-[11px] font-medium transition-colors"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>Open file</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (item.savedPath) {
                        void openFileLink(item.savedPath).catch(() => {});
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border bg-background hover:bg-accent text-foreground text-[11px] font-medium transition-colors"
                  >
                    <FolderOpen className="h-3 w-3 text-amber-400" />
                    <span>Show in folder</span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {fileSelectionAction && onQuoteSelection && (
        <div
          role="toolbar"
          aria-label="File selection actions"
          style={{ left: fileSelectionAction.left, top: fileSelectionAction.top }}
          className="fixed z-50 rounded-full border border-border bg-card/95 backdrop-blur-sm shadow-lg overflow-hidden text-xs flex items-center"
        >
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onQuoteSelection({
                text: fileSelectionAction.text,
                filePath: fileSelectionAction.filePath,
                fileLabel: fileSelectionAction.fileLabel,
              });
              clearFileSelection();
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 hover:bg-accent text-foreground transition-colors"
          >
            <Quote className="h-3.5 w-3.5 text-primary" />
            <span>Quote</span>
            <kbd className="text-[10px] text-muted-foreground font-mono">
              Ctrl+L
            </kbd>
          </button>
        </div>
      )}
    </div>
  );
}
