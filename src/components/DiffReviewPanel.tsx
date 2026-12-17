import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FileCode2, FileDiff, FilePlus2, FileX2, GitCommitHorizontal, GitPullRequest } from "lucide-react";
import type { FileChangeEntry } from "../types";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface DiffReviewPanelProps {
  changes: FileChangeEntry[];
  focusedPath?: string | null;
  focusRequestId?: number;
  onCommit?: (message: string) => Promise<string>;
  onCreatePr?: () => Promise<string | void>;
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
  return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-sky-500" />;
}

export const DiffReviewPanel: React.FC<DiffReviewPanelProps> = ({
  changes,
  focusedPath,
  focusRequestId,
  onCommit,
  onCreatePr,
}) => {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [commitMessage, setCommitMessage] = useState("");
  const [isCommitting, setIsCommitting] = useState(false);
  const [isCreatingPr, setIsCreatingPr] = useState(false);
  const [commitStatus, setCommitStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    if (!focusedPath) return;
    setCollapsed((prev) => ({ ...prev, [focusedPath]: false }));
    const rafId = requestAnimationFrame(() => {
      const el = fileRefs.current[focusedPath];
      el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    });
    return () => cancelAnimationFrame(rafId);
  }, [focusedPath, focusRequestId, changes]);

  if (changes.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
        <FileDiff className="h-6 w-6 opacity-50" />
        <p>No file changes captured yet. Click Review on a Files Changed card in chat.</p>
      </div>
    );
  }

  const totalAdded = changes.reduce((sum, c) => sum + c.added, 0);
  const totalRemoved = changes.reduce((sum, c) => sum + c.removed, 0);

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
      <div className="flex items-center justify-between rounded-md border border-border/70 bg-muted/40 px-2.5 py-2 md:py-1.5">
        <span className="font-medium text-foreground">
          {changes.length} {changes.length === 1 ? "file" : "files"} changed
        </span>
        <span className="flex items-center gap-2 font-mono text-[11px]">
          <span className="text-emerald-500">+{totalAdded}</span>
          <span className="text-rose-500">-{totalRemoved}</span>
        </span>
      </div>

      {onCommit && (
        <form onSubmit={handleCommit} className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <Input
              placeholder="Commit message..."
              value={commitMessage}
              onChange={(e) => setCommitMessage(e.target.value)}
              disabled={isCommitting}
              className="h-9 md:h-7 text-base md:text-xs flex-1 min-w-0"
            />
            <Button
              type="submit"
              size="xs"
              disabled={!commitMessage.trim() || isCommitting}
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
                commitStatus.ok ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {commitStatus.text}
            </p>
          )}
        </form>
      )}

      {changes.map((entry) => {
        const isCollapsed = collapsed[entry.path] ?? false;
        const isFocused = focusedPath === entry.path;
        const { name, dir } = splitPath(entry.path);
        const lines = entry.diff ? entry.diff.split("\n") : [];

        return (
          <div
            key={entry.path}
            ref={(el) => {
              fileRefs.current[entry.path] = el;
            }}
            className={`scroll-mt-2.5 overflow-hidden rounded-md border transition-colors ${
              isFocused ? "border-primary/70 ring-1 ring-primary/30" : "border-border/70"
            } bg-background`}
          >
            <button
              type="button"
              onClick={() =>
                setCollapsed((prev) => ({ ...prev, [entry.path]: !isCollapsed }))
              }
              className="flex w-full items-center justify-between gap-2 bg-muted/30 px-2.5 py-2.5 md:py-1.5 text-left hover:bg-muted/50"
            >
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                {isCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                )}
                <StatusIcon status={entry.status} />
                <span className="min-w-0 flex flex-col sm:flex-row sm:items-center sm:gap-1.5">
                  <span className="truncate font-mono text-[11px] font-medium text-foreground">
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
                <span className="text-emerald-500">+{entry.added}</span>
                <span className="text-rose-500">-{entry.removed}</span>
              </span>
            </button>

            {!isCollapsed && (
              <div className="overflow-x-auto border-t border-border/60 bg-[hsl(var(--code-bg))] font-mono text-[11px] leading-5">
                {lines.length === 0 ? (
                  <div className="px-3 py-2 text-muted-foreground">No diff preview available.</div>
                ) : (
                  lines.map((line, idx) => {
                    let lineClass = "text-foreground/80";
                    if (line.startsWith("@@")) {
                      lineClass = "bg-sky-500/10 text-sky-400";
                    } else if (line.startsWith("+")) {
                      lineClass = "bg-emerald-500/15 text-emerald-300";
                    } else if (line.startsWith("-")) {
                      lineClass = "bg-rose-500/15 text-rose-300";
                    }
                    return (
                      <div key={idx} className={`whitespace-pre px-2.5 ${lineClass}`}>
                        {line || " "}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
