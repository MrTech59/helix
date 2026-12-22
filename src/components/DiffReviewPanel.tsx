import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileDiff,
  FilePlus2,
  FileX2,
  FoldVertical,
  GitCommitHorizontal,
  GitPullRequest,
  ListTree,
  Loader2,
  Lock,
  MessageSquare,
  Scissors,
  Search,
  Sparkles,
  UnfoldVertical,
  X,
} from "lucide-react";
import type { FileChangeEntry } from "../types";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { cn } from "../lib/utils";

export type DiffOmissionReason =
  | "pruned"
  | "lockfile"
  | "truncated"
  | "binary"
  | "too_large"
  | "too_many_files"
  | "omitted";

const DIFF_TRUNCATED_MARKER = "... [diff truncated]";
const LARGE_PR_FILE_THRESHOLD = 8;
const LARGE_DIFF_LINE_THRESHOLD = 300;

export function getDiffOmissionReason(
  entry: FileChangeEntry,
): DiffOmissionReason | null {
  const raw = entry.diffOmittedReason?.trim();
  if (raw) {
    const lower = raw.toLowerCase();
    if (lower === "lockfile") return "lockfile";
    if (lower === "pruned") return "pruned";
    if (lower === "truncated") return "truncated";
    if (lower.includes("binary")) return "binary";
    if (lower.includes("too large")) return "too_large";
    if (lower.includes("too many")) return "too_many_files";
    return "omitted";
  }
  if (entry.pruned && !entry.diff) return "pruned";
  if (entry.diff && entry.diff.trimEnd().endsWith(DIFF_TRUNCATED_MARKER)) {
    return "truncated";
  }
  return null;
}

export function normalizeDiffFilePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
}

function isLockfileOrGeneratedPath(path: string): boolean {
  const norm = normalizeDiffFilePath(path).toLowerCase();
  const base = norm.split("/").pop() ?? norm;
  return (
    base === "cargo.lock" ||
    base === "package-lock.json" ||
    base === "pnpm-lock.yaml" ||
    base === "yarn.lock" ||
    base === "poetry.lock" ||
    base === "composer.lock" ||
    base === "gemfile.lock" ||
    base.endsWith(".lock") ||
    base.endsWith(".min.js") ||
    base.endsWith(".min.css")
  );
}

function loadViewedFiles(scopeKey?: string): Record<string, boolean> {
  if (!scopeKey || typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(`helix:pr-viewed:${scopeKey}`);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const out: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (v === true) out[k] = true;
      }
      return out;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

function saveViewedFiles(scopeKey: string, map: Record<string, boolean>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`helix:pr-viewed:${scopeKey}`, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function parseChangesPayload(rawContent: string): FileChangeEntry[] {
  try {
    const raw: unknown = JSON.parse(rawContent);
    let items: unknown[] = [];
    let containerPruned = false;
    if (Array.isArray(raw)) {
      items = raw;
    } else if (raw && typeof raw === "object") {
      const obj = raw as Record<string, unknown>;
      if (Array.isArray(obj.files)) {
        items = obj.files;
        containerPruned = obj.pruned === true;
      }
    }
    return items
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as Record<string, unknown>).path === "string",
      )
      .map((item) => {
        const added =
          typeof item.added === "number"
            ? item.added
            : typeof item.additions === "number"
              ? item.additions
              : 0;
        const removed =
          typeof item.removed === "number"
            ? item.removed
            : typeof item.deletions === "number"
              ? item.deletions
              : 0;
        const pruned =
          item.pruned === true || (containerPruned && item.pruned !== false);
        const diff = typeof item.diff === "string" ? item.diff : "";
        const diffOmittedReason =
          typeof item.diffOmittedReason === "string"
            ? item.diffOmittedReason
            : pruned && !diff
              ? "pruned"
              : undefined;
        return {
          path: item.path as string,
          status: typeof item.status === "string" ? item.status : "modified",
          added,
          removed,
          diff,
          ...(pruned ? { pruned: true } : {}),
          ...(diffOmittedReason ? { diffOmittedReason } : {}),
        };
      });
  } catch {
    return [];
  }
}

function stripDiffTruncationMarker(diff: string): {
  lines: string[];
  hadMarker: boolean;
} {
  if (!diff) return { lines: [], hadMarker: false };
  const trimmedEnd = diff.trimEnd();
  if (trimmedEnd === DIFF_TRUNCATED_MARKER) {
    return { lines: [], hadMarker: true };
  }
  if (trimmedEnd.endsWith(`\n${DIFF_TRUNCATED_MARKER}`)) {
    const withoutMarker = trimmedEnd.slice(
      0,
      trimmedEnd.length - (`\n${DIFF_TRUNCATED_MARKER}`).length,
    );
    return {
      lines: withoutMarker ? withoutMarker.split("\n") : [],
      hadMarker: true,
    };
  }
  if (trimmedEnd.endsWith(DIFF_TRUNCATED_MARKER)) {
    const withoutMarker = trimmedEnd
      .slice(0, trimmedEnd.length - DIFF_TRUNCATED_MARKER.length)
      .trimEnd();
    return {
      lines: withoutMarker ? withoutMarker.split("\n") : [],
      hadMarker: true,
    };
  }
  return { lines: diff.split("\n"), hadMarker: false };
}

function DiffReasonBadge({
  reason,
  rawReason,
}: {
  reason: DiffOmissionReason;
  rawReason?: string;
}) {
  if (reason === "lockfile") {
    return (
      <span
        title="Diff skipped for lockfile or generated file"
        className="inline-flex items-center gap-1 rounded border border-border/70 bg-muted/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground shrink-0"
      >
        <Lock className="h-2.5 w-2.5" />
        Lockfile
      </span>
    );
  }
  if (reason === "truncated") {
    return (
      <span
        title="Diff was truncated to fit storage size limits"
        className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300 shrink-0"
      >
        <Scissors className="h-2.5 w-2.5" />
        Truncated
      </span>
    );
  }
  if (reason === "binary") {
    return (
      <span
        title="Binary file — text diff not available"
        className="inline-flex items-center gap-1 rounded border border-border/70 bg-muted/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground shrink-0"
      >
        Binary
      </span>
    );
  }
  if (reason === "too_large") {
    return (
      <span
        title="File exceeds diff size limit"
        className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300 shrink-0"
      >
        Too large
      </span>
    );
  }
  if (reason === "too_many_files" || reason === "omitted") {
    return (
      <span
        title={rawReason || "Diff preview skipped"}
        className="inline-flex items-center gap-1 rounded border border-border/70 bg-muted/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground shrink-0"
      >
        {rawReason || "Skipped"}
      </span>
    );
  }
  return (
    <span
      title="Raw diff text was pruned to save storage space"
      className="inline-flex items-center gap-1 rounded border border-border/70 bg-muted/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground shrink-0"
    >
      <Archive className="h-2.5 w-2.5" />
      Pruned
    </span>
  );
}

export interface FileCommentSummary {
  total: number;
  unresolved: number;
}

interface DiffReviewPanelProps {
  changes: FileChangeEntry[];
  focusedPath?: string | null;
  focusRequestId?: number;
  onCommit?: (message: string) => Promise<string>;
  onGenerateCommitMessage?: () => Promise<string>;
  onCreatePr?: () => Promise<string | void>;
  emptyMessage?: string;
  reviewScopeKey?: string;
  commentsByFile?: Record<string, FileCommentSummary>;
}

function splitPath(fullPath: string): { name: string; dir: string } {
  const normalized = fullPath.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  if (idx === -1) {
    return { name: normalized, dir: "" };
  }
  return {
    name: normalized.slice(idx + 1),
    dir: normalized.slice(0, idx),
  };
}

function StatusIcon({ status }: { status: string }) {
  if (status === "added") {
    return <FilePlus2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />;
  }
  if (status === "deleted") {
    return <FileX2 className="h-3.5 w-3.5 shrink-0 text-rose-500" />;
  }
  if (status === "renamed") {
    return <FileDiff className="h-3.5 w-3.5 shrink-0 text-amber-500" />;
  }
  return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-sky-500" />;
}

export const DiffReviewPanel: React.FC<DiffReviewPanelProps> = ({
  changes,
  focusedPath,
  focusRequestId,
  onCommit,
  onGenerateCommitMessage,
  onCreatePr,
  emptyMessage = "No file changes captured yet. Click Review on a Files Changed card in chat.",
  reviewScopeKey,
  commentsByFile,
}) => {
  const [viewedFiles, setViewedFiles] = useState<Record<string, boolean>>(() =>
    loadViewedFiles(reviewScopeKey),
  );
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [showFileJumpList, setShowFileJumpList] = useState(false);
  const [fileQuery, setFileQuery] = useState("");
  const [commitMessage, setCommitMessage] = useState("");
  const [isCommitting, setIsCommitting] = useState(false);
  const [isGeneratingCommit, setIsGeneratingCommit] = useState(false);
  const [isCreatingPr, setIsCreatingPr] = useState(false);
  const [commitStatus, setCommitStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Reload persisted viewed files when reviewScopeKey changes
  useEffect(() => {
    setViewedFiles(loadViewedFiles(reviewScopeKey));
  }, [reviewScopeKey]);

  // Auto-collapse lockfiles, huge diffs (>300 lines) on large PRs (>8 files), and already-viewed files
  useEffect(() => {
    const initialViewed = loadViewedFiles(reviewScopeKey);
    const isLargePr = changes.length > LARGE_PR_FILE_THRESHOLD;
    const autoMap: Record<string, boolean> = {};
    for (const entry of changes) {
      if (initialViewed[entry.path]) {
        autoMap[entry.path] = true;
        continue;
      }
      if (isLargePr) {
        const lineCount = entry.diff ? entry.diff.split("\n").length : 0;
        const isLock =
          getDiffOmissionReason(entry) === "lockfile" ||
          isLockfileOrGeneratedPath(entry.path);
        if (isLock || lineCount > LARGE_DIFF_LINE_THRESHOLD) {
          autoMap[entry.path] = true;
        }
      }
    }
    setCollapsed(autoMap);
  }, [changes, reviewScopeKey]);

  useEffect(() => {
    if (!focusedPath) return;
    setCollapsed((prev) => ({ ...prev, [focusedPath]: false }));
    const rafId = requestAnimationFrame(() => {
      const el = fileRefs.current[focusedPath];
      el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    });
    return () => cancelAnimationFrame(rafId);
  }, [focusedPath, focusRequestId, changes]);

  const normalizedCommentsMap = useMemo(() => {
    if (!commentsByFile) return null;
    const map: Record<string, FileCommentSummary> = {};
    for (const [k, v] of Object.entries(commentsByFile)) {
      map[normalizeDiffFilePath(k)] = v;
    }
    return map;
  }, [commentsByFile]);

  const toggleViewed = (path: string) => {
    if (!reviewScopeKey) return;
    setViewedFiles((prev) => {
      const nextViewed = !prev[path];
      const next = { ...prev, [path]: nextViewed };
      if (!nextViewed) delete next[path];
      saveViewedFiles(reviewScopeKey, next);
      setCollapsed((cur) => ({ ...cur, [path]: nextViewed }));
      return next;
    });
  };

  const jumpToFile = (path: string) => {
    setCollapsed((prev) => ({ ...prev, [path]: false }));
    setShowFileJumpList(false);
    requestAnimationFrame(() => {
      fileRefs.current[path]?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    });
  };

  if (changes.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
        <FileDiff className="h-6 w-6 opacity-50" />
        <p>{emptyMessage}</p>
      </div>
    );
  }

  const totalAdded = changes.reduce((sum, c) => sum + (c.added ?? 0), 0);
  const totalRemoved = changes.reduce((sum, c) => sum + (c.removed ?? 0), 0);
  const viewedCount = reviewScopeKey
    ? changes.filter((c) => viewedFiles[c.path]).length
    : 0;
  const viewedPercent =
    changes.length > 0 ? Math.round((viewedCount / changes.length) * 100) : 0;

  const normalizedQuery = fileQuery.trim().toLowerCase();
  const visibleChanges = normalizedQuery
    ? changes.filter((c) => c.path.toLowerCase().includes(normalizedQuery))
    : changes;
  const allCollapsed =
    visibleChanges.length > 0 &&
    visibleChanges.every((c) => collapsed[c.path] === true);
  const toggleAllCollapsed = () => {
    const nextState = !allCollapsed;
    const next: Record<string, boolean> = { ...collapsed };
    for (const c of visibleChanges) {
      next[c.path] = nextState;
    }
    setCollapsed(next);
  };
  const prunedCount = changes.filter(
    (c) => getDiffOmissionReason(c) === "pruned",
  ).length;
  const allDiffsOmitted =
    prunedCount > 0 && changes.every((c) => !c.diff || !c.diff.trim());

  const handleCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCommit || !commitMessage.trim() || isCommitting) return;
    setIsCommitting(true);
    setCommitStatus(null);
    try {
      const sha = await onCommit(commitMessage.trim());
      setCommitMessage("");
      setCommitStatus({ ok: true, text: `Committed ${sha}` });
    } catch (err) {
      setCommitStatus({ ok: false, text: String(err) });
    } finally {
      setIsCommitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-2.5 p-2.5 text-xs min-w-0">
      {/* Header summary + Viewed progress + Controls */}
      <div className="rounded-md border border-border/70 bg-muted/40 px-2.5 py-2 md:py-1.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-foreground">
              {changes.length} {changes.length === 1 ? "file" : "files"} changed
            </span>
            <span className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
              <span className="text-emerald-600 dark:text-emerald-400">+{totalAdded}</span>
              <span className="text-rose-600 dark:text-rose-400">-{totalRemoved}</span>
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {reviewScopeKey && (
              <span
                className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums"
                aria-label={`Viewed ${viewedCount} of ${changes.length} files`}
              >
                <span className="font-medium text-foreground">
                  Viewed {viewedCount} / {changes.length}
                </span>
              </span>
            )}
            {changes.length > 5 && (
              <button
                type="button"
                onClick={() => setShowFileJumpList((v) => !v)}
                aria-expanded={showFileJumpList}
                className={cn(
                  "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors",
                  showFileJumpList
                    ? "bg-primary/15 text-primary font-medium"
                    : "text-muted-foreground hover:text-foreground hover:bg-background/60",
                )}
              >
                <ListTree className="h-3 w-3" />
                <span>Jump to file</span>
              </button>
            )}
            {changes.length > 1 && (
              <button
                type="button"
                onClick={toggleAllCollapsed}
                title={allCollapsed ? "Expand all files" : "Collapse all files"}
                aria-label={allCollapsed ? "Expand all files" : "Collapse all files"}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground hover:bg-background/60 transition-colors"
              >
                {allCollapsed ? (
                  <>
                    <UnfoldVertical className="h-3 w-3" />
                    <span>Expand all</span>
                  </>
                ) : (
                  <>
                    <FoldVertical className="h-3 w-3" />
                    <span>Collapse all</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {reviewScopeKey && (
          <div className="h-1.5 w-full rounded-full bg-background/80 overflow-hidden">
            <div
              className={cn(
                "h-full rounded-full transition-all duration-200",
                viewedPercent === 100 ? "bg-emerald-500" : "bg-primary",
              )}
              style={{ width: `${viewedPercent}%` }}
            />
          </div>
        )}
      </div>

      {/* Collapsible File Jump Index for multi-file PRs */}
      {showFileJumpList && changes.length > 5 && (
        <div
          aria-label="Changed files index"
          className="rounded-md border border-border bg-card/60 max-h-52 overflow-y-auto divide-y divide-border/50"
        >
          {changes.map((entry) => {
            const { name, dir } = splitPath(entry.path);
            const isViewed = Boolean(reviewScopeKey && viewedFiles[entry.path]);
            const fileComments =
              normalizedCommentsMap?.[normalizeDiffFilePath(entry.path)];
            return (
              <button
                key={entry.path}
                type="button"
                onClick={() => jumpToFile(entry.path)}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-muted/50 transition-colors"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  {isViewed ? (
                    <Check className="h-3 w-3 shrink-0 text-emerald-500" />
                  ) : (
                    <StatusIcon status={entry.status} />
                  )}
                  <span
                    className={cn(
                      "font-mono text-[11px] truncate",
                      isViewed ? "text-muted-foreground line-through" : "text-foreground",
                    )}
                  >
                    {dir ? `${dir}/` : ""}
                    <strong className="font-medium">{name}</strong>
                  </span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                  {fileComments && fileComments.total > 0 && (
                    <span
                      className={cn(
                        "inline-flex items-center gap-0.5 rounded px-1 py-0 font-sans",
                        fileComments.unresolved > 0
                          ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      <MessageSquare className="h-2.5 w-2.5" />
                      {fileComments.total}
                    </span>
                  )}
                  <span className="text-emerald-600 dark:text-emerald-400">+{entry.added}</span>
                  <span className="text-rose-600 dark:text-rose-400">-{entry.removed}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {changes.length > 3 && (
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2" />
          <Input
            aria-label="Filter changed files"
            placeholder={`Filter ${changes.length} changed files…`}
            value={fileQuery}
            onChange={(e) => setFileQuery(e.target.value)}
            className="h-7 pl-8 pr-7 text-xs"
          />
          {fileQuery && (
            <button
              type="button"
              aria-label="Clear file filter"
              onClick={() => setFileQuery("")}
              className="absolute right-2 top-1.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {allDiffsOmitted && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-md border border-border/70 bg-muted/30 px-2.5 py-2 text-[11px] text-muted-foreground"
        >
          <Archive className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-75" />
          <span>
            Raw diff text for this snapshot was pruned to save storage space.
            File paths and +/- line counts are preserved.
          </span>
        </div>
      )}

      {onCommit && (
        <form onSubmit={handleCommit} className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <Input
              placeholder="Commit message..."
              value={commitMessage}
              onChange={(e) => setCommitMessage(e.target.value)}
              disabled={isCommitting || isGeneratingCommit}
              className="h-9 md:h-7 text-base md:text-xs flex-1 min-w-0"
            />
            {onGenerateCommitMessage && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={isGeneratingCommit || isCommitting}
                aria-label="Generate Commit Message"
                title="Generate commit message from current diff with AI"
                onClick={async () => {
                  setIsGeneratingCommit(true);
                  setCommitStatus(null);
                  try {
                    const generated = await onGenerateCommitMessage();
                    if (generated.trim()) {
                      setCommitMessage(generated.trim());
                    }
                  } catch (err) {
                    setCommitStatus({ ok: false, text: String(err) });
                  } finally {
                    setIsGeneratingCommit(false);
                  }
                }}
                className="h-9 md:h-7 px-2 shrink-0"
              >
                {isGeneratingCommit ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                )}
                <span className="hidden sm:inline">
                  {isGeneratingCommit ? "Generating…" : "Generate"}
                </span>
              </Button>
            )}
            <Button
              type="submit"
              size="xs"
              disabled={!commitMessage.trim() || isCommitting || isGeneratingCommit}
              className="h-9 md:h-7 px-3 md:px-2 shrink-0"
            >
              <GitCommitHorizontal className="h-3.5 w-3.5" />
              {isCommitting ? "Committing…" : "Commit"}
            </Button>
            {onCreatePr && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={isCreatingPr}
                onClick={async () => {
                  setIsCreatingPr(true);
                  setCommitStatus(null);
                  try {
                    const msg = await onCreatePr();
                    if (msg) setCommitStatus({ ok: true, text: msg });
                  } catch (err) {
                    setCommitStatus({ ok: false, text: String(err) });
                  } finally {
                    setIsCreatingPr(false);
                  }
                }}
                className="h-9 md:h-7 px-2.5 shrink-0"
                title="Push branch and open a Pull Request"
              >
                <GitPullRequest className="h-3.5 w-3.5" />
                {isCreatingPr ? "Creating PR…" : "Push & PR"}
              </Button>
            )}
          </div>
          {commitStatus && (
            <p
              className={`text-[11px] ${
                commitStatus.ok
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              }`}
            >
              {commitStatus.text}
            </p>
          )}
        </form>
      )}

      {visibleChanges.length === 0 ? (
        <div className="rounded-md border border-dashed border-border/70 p-4 text-center text-xs text-muted-foreground">
          No changed files match &ldquo;{fileQuery}&rdquo;.
        </div>
      ) : (
        visibleChanges.map((entry) => {
          const isCollapsed = collapsed[entry.path] ?? false;
          const isFocused = focusedPath === entry.path;
          const isViewed = Boolean(reviewScopeKey && viewedFiles[entry.path]);
          const { name, dir } = splitPath(entry.path);
          const omissionReason = getDiffOmissionReason(entry);
          const { lines, hadMarker } = stripDiffTruncationMarker(entry.diff);
          const isTruncated = omissionReason === "truncated" || hadMarker;
          const fileComments =
            normalizedCommentsMap?.[normalizeDiffFilePath(entry.path)];

          return (
            <div
              key={entry.path}
              className={cn(
                "overflow-hidden rounded-md border transition-colors bg-background",
                isFocused
                  ? "border-primary/70 ring-1 ring-primary/30"
                  : isViewed
                    ? "border-border/50 opacity-85"
                    : "border-border/70",
              )}
            >
              <div
                ref={(el) => {
                  fileRefs.current[entry.path] = el;
                }}
                className="scroll-mt-2.5 flex items-center justify-between gap-1 bg-muted/30 hover:bg-muted/50 transition-colors"
              >
                <button
                  type="button"
                  onClick={() =>
                    setCollapsed((prev) => ({ ...prev, [entry.path]: !isCollapsed }))
                  }
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 px-2.5 py-2.5 md:py-1.5 text-left"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-1.5">
                    {isCollapsed ? (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <StatusIcon status={entry.status} />
                    <span className="min-w-0 flex flex-col sm:flex-row sm:items-center sm:gap-1.5">
                      <span
                        className={cn(
                          "truncate font-mono text-[11px] font-medium",
                          isViewed ? "text-muted-foreground line-through" : "text-foreground",
                        )}
                      >
                        {name}
                      </span>
                      {dir && (
                        <span className="truncate font-mono text-[10px] text-muted-foreground">
                          {dir}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px]">
                    {fileComments && fileComments.total > 0 && (
                      <span
                        title={
                          fileComments.unresolved > 0
                            ? `${fileComments.unresolved} unresolved of ${fileComments.total} comments`
                            : `${fileComments.total} review ${fileComments.total === 1 ? "comment" : "comments"}`
                        }
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-1.5 py-0 font-sans text-[10px] font-medium leading-4",
                          fileComments.unresolved > 0
                            ? "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-400"
                            : "border-border bg-muted/70 text-muted-foreground",
                        )}
                      >
                        <MessageSquare className="h-2.5 w-2.5" />
                        {fileComments.unresolved > 0
                          ? `${fileComments.unresolved} open`
                          : `${fileComments.total}`}
                      </span>
                    )}
                    {entry.status === "renamed" && (
                      <span className="inline-flex items-center rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0 font-sans text-[10px] font-medium text-amber-700 dark:text-amber-400 leading-4">
                        Renamed
                      </span>
                    )}
                    {omissionReason && (
                      <DiffReasonBadge
                        reason={omissionReason}
                        rawReason={entry.diffOmittedReason}
                      />
                    )}
                    <span className="text-emerald-600 dark:text-emerald-400">
                      +{entry.added}
                    </span>
                    <span className="text-rose-600 dark:text-rose-400">
                      -{entry.removed}
                    </span>
                  </span>
                </button>

                {reviewScopeKey && (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isViewed}
                    aria-label={`Mark ${entry.path} as viewed`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleViewed(entry.path);
                    }}
                    className={cn(
                      "mr-2 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium shrink-0 transition-colors",
                      isViewed
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                        : "border-border bg-background/80 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Check className={cn("h-2.5 w-2.5", isViewed ? "opacity-100" : "opacity-40")} />
                    <span>Viewed</span>
                  </button>
                )}
              </div>

              {!isCollapsed && (
                <div className="overflow-x-auto border-t border-border/60 bg-[hsl(var(--code-bg))] font-mono text-[11px] leading-5">
                  {lines.length === 0 ? (
                    omissionReason === "pruned" ? (
                      <div className="flex items-center gap-2 bg-muted/20 px-3 py-2.5 font-sans text-[11px] text-muted-foreground">
                        <Archive className="h-3.5 w-3.5 shrink-0 opacity-75" />
                        <span>
                          Diff pruned to save storage space — file path and +/- line counts are preserved.
                        </span>
                      </div>
                    ) : omissionReason === "lockfile" ? (
                      <div className="flex items-center gap-2 bg-muted/20 px-3 py-2.5 font-sans text-[11px] text-muted-foreground">
                        <Lock className="h-3.5 w-3.5 shrink-0 opacity-75" />
                        <span>
                          Diff skipped for lockfile or generated file to keep session history lightweight.
                        </span>
                      </div>
                    ) : omissionReason === "truncated" ? (
                      <div className="flex items-center gap-2 bg-amber-500/5 px-3 py-2.5 font-sans text-[11px] text-amber-700 dark:text-amber-300/90">
                        <Scissors className="h-3.5 w-3.5 shrink-0 opacity-80" />
                        <span>
                          Diff omitted because this snapshot exceeded the storage size limit.
                        </span>
                      </div>
                    ) : omissionReason === "binary" ? (
                      <div className="px-3 py-2.5 font-sans text-[11px] text-muted-foreground">
                        Binary file — text diff preview is not available.
                      </div>
                    ) : omissionReason === "too_large" ? (
                      <div className="px-3 py-2.5 font-sans text-[11px] text-amber-700 dark:text-amber-300/90">
                        File too large — diff preview skipped.
                      </div>
                    ) : omissionReason === "too_many_files" || omissionReason === "omitted" ? (
                      <div className="px-3 py-2.5 font-sans text-[11px] text-muted-foreground">
                        {entry.diffOmittedReason || "Diff preview skipped."}
                      </div>
                    ) : (
                      <div className="px-3 py-2 text-muted-foreground">
                        No diff preview available.
                      </div>
                    )
                  ) : (
                    <>
                      {lines.map((line, idx) => {
                        let lineClass = "text-foreground/85";
                        if (line.startsWith("@@")) {
                          lineClass = "bg-sky-500/10 text-sky-700 dark:text-sky-400";
                        } else if (line.startsWith("+")) {
                          lineClass = "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300";
                        } else if (line.startsWith("-")) {
                          lineClass = "bg-rose-500/15 text-rose-800 dark:text-rose-300";
                        }
                        return (
                          <div key={idx} className={`whitespace-pre px-2.5 ${lineClass}`}>
                            {line || " "}
                          </div>
                        );
                      })}
                      {isTruncated && (
                        <div className="flex items-center gap-2 border-t border-amber-500/20 bg-amber-500/10 px-3 py-2 font-sans text-[11px] text-amber-700 dark:text-amber-300">
                          <Scissors className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            Diff truncated to stay within storage size limits — only the beginning of this file diff was saved.
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
};
