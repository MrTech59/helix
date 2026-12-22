import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  Link2,
  Loader2,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import type {
  Project,
  ProjectSourceControl,
  PullRequestLabel,
  PullRequestSummary,
} from "../../types";
import {
  createPullRequest,
  detectProjectSourceControl,
  generatePrDraft,
  getProjectGitBranches,
  updateProjectSourceControl,
} from "../../api";
import SearchableConfigSelect from "../SearchableConfigSelect";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { cn } from "../../lib/utils";

export type PrTriageBucket =
  | "action_required"
  | "ready_to_merge"
  | "in_review"
  | "draft"
  | "merged"
  | "closed";

export const TRIAGE_BUCKET_ORDER: PrTriageBucket[] = [
  "action_required",
  "ready_to_merge",
  "in_review",
  "draft",
  "merged",
  "closed",
];

export const TRIAGE_BUCKET_META: Record<
  PrTriageBucket,
  { label: string; description: string; toneClass: string }
> = {
  action_required: {
    label: "Action Required",
    description:
      "Needs your review, has requested changes, failing CI, conflicts, or unresolved threads",
    toneClass: "text-amber-600 dark:text-amber-400",
  },
  ready_to_merge: {
    label: "Ready to Merge",
    description: "Approved with no blocking failures, conflicts, or unresolved threads",
    toneClass: "text-emerald-600 dark:text-emerald-400",
  },
  in_review: {
    label: "In Review",
    description: "Open pull requests waiting for review or checks",
    toneClass: "text-sky-600 dark:text-sky-400",
  },
  draft: {
    label: "Drafts",
    description: "Work in progress",
    toneClass: "text-muted-foreground",
  },
  merged: {
    label: "Merged (Done)",
    description: "Completed and merged pull requests",
    toneClass: "text-violet-600 dark:text-violet-400",
  },
  closed: {
    label: "Closed",
    description: "Closed without merging",
    toneClass: "text-rose-600 dark:text-rose-400",
  },
};

export function isPrConflicting(pr: PullRequestSummary): boolean {
  if (pr.mergeStateStatus === "dirty") return true;
  if (
    pr.mergeStateStatus === "blocked" ||
    pr.mergeStateStatus === "behind" ||
    pr.mergeStateStatus === "unstable"
  ) {
    return false;
  }
  return pr.mergeable === false;
}

export function isPrMergeBlocked(pr: PullRequestSummary): boolean {
  return pr.mergeStateStatus === "blocked";
}

export function isPrBehind(pr: PullRequestSummary): boolean {
  return pr.mergeStateStatus === "behind";
}

export function getPrUnresolvedThreads(pr: PullRequestSummary): number {
  return Math.max(0, pr.unresolvedThreadCount ?? 0);
}

export function classifyPrTriage(pr: PullRequestSummary): PrTriageBucket {
  if (pr.state === "merged") return "merged";
  if (pr.state === "closed") return "closed";
  if (pr.isDraft) {
    if (pr.isReviewRequested) return "action_required";
    return "draft";
  }
  if (
    pr.isReviewRequested ||
    pr.reviewDecision === "changes_requested" ||
    pr.checksState === "failing" ||
    isPrConflicting(pr) ||
    isPrMergeBlocked(pr) ||
    getPrUnresolvedThreads(pr) > 0
  ) {
    return "action_required";
  }
  if (
    pr.reviewDecision === "approved" &&
    !isPrBehind(pr) &&
    pr.checksState !== "pending"
  ) {
    return "ready_to_merge";
  }
  return "in_review";
}

export type PrQueueId =
  | "all"
  | "needs_action"
  | "to_review"
  | "my_prs"
  | "ready_to_merge"
  | "merged";

export function needsMyAction(pr: PullRequestSummary): boolean {
  if (pr.state !== "open") return false;
  if (pr.isReviewRequested === true) return true;
  const hasBlocker =
    pr.reviewDecision === "changes_requested" ||
    pr.checksState === "failing" ||
    isPrConflicting(pr) ||
    isPrMergeBlocked(pr) ||
    getPrUnresolvedThreads(pr) > 0;
  if (pr.isAuthoredByViewer === true && hasBlocker) {
    return true;
  }
  // When the provider/fallback did not populate viewer identity flags, fall back to general blockers.
  if (pr.isAuthoredByViewer == null && pr.isReviewRequested == null) {
    return classifyPrTriage(pr) === "action_required";
  }
  return false;
}

export function matchesPrQueue(pr: PullRequestSummary, queue: PrQueueId): boolean {
  switch (queue) {
    case "needs_action":
      return needsMyAction(pr);
    case "to_review":
      return pr.state === "open" && pr.isReviewRequested === true;
    case "my_prs":
      return pr.state === "open" && pr.isAuthoredByViewer === true;
    case "ready_to_merge":
      return classifyPrTriage(pr) === "ready_to_merge";
    case "merged":
      return pr.state === "merged";
    case "all":
    default:
      return true;
  }
}

export interface PrActionCue {
  key?: string;
  label: string;
  tone: "amber" | "rose" | "emerald" | "violet" | "sky" | "muted";
  title?: string;
}

export function getPrBlockers(pr: PullRequestSummary): PrActionCue[] {
  if (pr.state === "merged") {
    return [{ key: "merged", label: "Merged", tone: "violet" }];
  }
  if (pr.state === "closed") {
    return [{ key: "closed", label: "Closed", tone: "muted" }];
  }

  const cues: PrActionCue[] = [];

  if (pr.isDraft) {
    cues.push({
      key: "draft",
      label: "Draft",
      tone: "muted",
      title: "Draft pull request — mark ready for review before merging",
    });
  }
  if (pr.isReviewRequested) {
    cues.push({
      key: "review_requested",
      label: "Needs your review",
      tone: "amber",
      title: "Your review has been requested",
    });
  }
  if (isPrConflicting(pr)) {
    cues.push({
      key: "conflicts",
      label: "Conflicts",
      tone: "rose",
      title: `Merge conflicts with ${pr.baseBranch}`,
    });
  }
  if (pr.reviewDecision === "changes_requested") {
    cues.push({
      key: "changes_requested",
      label: "Changes requested",
      tone: "rose",
      title: "A reviewer requested changes",
    });
  }
  if (pr.checksState === "failing") {
    const failing = pr.checksFailingCount ?? 0;
    const total =
      (pr.checksPassingCount ?? 0) +
      (pr.checksFailingCount ?? 0) +
      (pr.checksPendingCount ?? 0);
    const label =
      failing > 0 && total > 0
        ? `CI failing (${failing}/${total})`
        : "CI failing";
    cues.push({
      key: "checks_failing",
      label,
      tone: "rose",
      title: "One or more CI checks failed",
    });
  }
  const unresolved = getPrUnresolvedThreads(pr);
  if (unresolved > 0) {
    cues.push({
      key: "unresolved_threads",
      label: `${unresolved} unresolved`,
      tone: "amber",
      title: `${unresolved} unresolved review ${unresolved === 1 ? "thread" : "threads"}`,
    });
  }
  if (isPrMergeBlocked(pr)) {
    cues.push({
      key: "blocked",
      label: "Blocked",
      tone: "amber",
      title: "Merging is blocked by repository rules or required reviews",
    });
  }
  if (isPrBehind(pr)) {
    cues.push({
      key: "behind",
      label: "Behind",
      tone: "amber",
      title: `Branch is behind ${pr.baseBranch}`,
    });
  }
  if (pr.checksState === "pending") {
    const pending = pr.checksPendingCount ?? 0;
    cues.push({
      key: "checks_pending",
      label: pending > 0 ? `Checks running (${pending})` : "Checks running",
      tone: "amber",
      title: "CI checks are still running",
    });
  }

  const bucket = classifyPrTriage(pr);
  if (bucket === "ready_to_merge") {
    cues.push({
      key: "ready",
      label: "Ready to merge",
      tone: "emerald",
      title: "Approved with no blocking checks, conflicts, or unresolved threads",
    });
  } else if (pr.reviewDecision === "approved") {
    cues.push({
      key: "approved",
      label: "Approved",
      tone: "emerald",
      title: "Approved by reviewer",
    });
  } else if (!pr.isDraft && pr.reviewDecision === "pending" && !pr.isReviewRequested) {
    cues.push({
      key: "review_needed",
      label: "Needs review",
      tone: "sky",
      title: "Waiting on reviewer approval",
    });
  }

  return cues;
}

export function getPrActionCue(pr: PullRequestSummary): PrActionCue | null {
  return getPrBlockers(pr)[0] ?? null;
}

export function actionCueClass(tone: PrActionCue["tone"]): string {
  switch (tone) {
    case "amber":
      return "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-400";
    case "rose":
      return "border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-400";
    case "emerald":
      return "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400";
    case "violet":
      return "border-violet-500/35 bg-violet-500/12 text-violet-700 dark:text-violet-400";
    case "sky":
      return "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-400";
    default:
      return "border-border bg-muted/70 text-muted-foreground";
  }
}

export type PrSortMode =
  | "triage"
  | "updated"
  | "newest"
  | "oldest"
  | "smallest_diff"
  | "most_discussed";

function parseIsoMs(iso?: string | null): number {
  if (!iso) return 0;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : 0;
}

export function comparePrSummaries(
  a: PullRequestSummary,
  b: PullRequestSummary,
  sortMode: PrSortMode,
): number {
  switch (sortMode) {
    case "triage": {
      const aAction = needsMyAction(a) ? 0 : 1;
      const bAction = needsMyAction(b) ? 0 : 1;
      if (aAction !== bAction) return aAction - bAction;
      const aBucket = TRIAGE_BUCKET_ORDER.indexOf(classifyPrTriage(a));
      const bBucket = TRIAGE_BUCKET_ORDER.indexOf(classifyPrTriage(b));
      if (aBucket !== bBucket) return aBucket - bBucket;
      return parseIsoMs(b.updatedAt || b.createdAt) - parseIsoMs(a.updatedAt || a.createdAt);
    }
    case "newest":
      return parseIsoMs(b.createdAt) - parseIsoMs(a.createdAt);
    case "oldest":
      return parseIsoMs(a.updatedAt || a.createdAt) - parseIsoMs(b.updatedAt || b.createdAt);
    case "smallest_diff": {
      const aSize =
        a.additions != null || a.deletions != null
          ? (a.additions ?? 0) + (a.deletions ?? 0)
          : Number.MAX_SAFE_INTEGER;
      const bSize =
        b.additions != null || b.deletions != null
          ? (b.additions ?? 0) + (b.deletions ?? 0)
          : Number.MAX_SAFE_INTEGER;
      if (aSize !== bSize) return aSize - bSize;
      return parseIsoMs(b.updatedAt) - parseIsoMs(a.updatedAt);
    }
    case "most_discussed": {
      const aDisc = (a.commentCount ?? 0) + getPrUnresolvedThreads(a) * 2;
      const bDisc = (b.commentCount ?? 0) + getPrUnresolvedThreads(b) * 2;
      if (aDisc !== bDisc) return bDisc - aDisc;
      return parseIsoMs(b.updatedAt) - parseIsoMs(a.updatedAt);
    }
    case "updated":
    default:
      return parseIsoMs(b.updatedAt || b.createdAt) - parseIsoMs(a.updatedAt || a.createdAt);
  }
}

export function PrChecksSummaryBadge({
  pr,
  className,
}: {
  pr: PullRequestSummary;
  className?: string;
}) {
  if (!pr.checksState || pr.checksState === "none") return null;
  const passing = pr.checksPassingCount ?? 0;
  const failing = pr.checksFailingCount ?? 0;
  const pending = pr.checksPendingCount ?? 0;
  const total = passing + failing + pending;
  const ratio =
    total > 0
      ? pr.checksState === "failing"
        ? `${failing}/${total}`
        : pr.checksState === "pending"
          ? `${passing}/${total}`
          : `${passing}/${total}`
      : null;

  const title =
    total > 0
      ? pr.checksState === "failing"
        ? `${failing} of ${total} checks failing (${passing} passing${pending > 0 ? `, ${pending} pending` : ""})`
        : pr.checksState === "pending"
          ? `${pending} of ${total} checks pending (${passing} passing)`
          : `All ${total} checks passing`
      : `Checks ${pr.checksState}`;

  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 text-[10px] font-mono tabular-nums",
        pr.checksState === "passing"
          ? "text-emerald-600 dark:text-emerald-400"
          : pr.checksState === "failing"
            ? "text-rose-600 dark:text-rose-400"
            : "text-amber-600 dark:text-amber-400",
        className,
      )}
    >
      <PrChecksIcon state={pr.checksState} className="h-3 w-3" />
      {ratio && <span>{ratio}</span>}
    </span>
  );
}

export function isPrStale(pr: PullRequestSummary, now = Date.now()): boolean {
  if (pr.state !== "open") return false;
  const ts = Date.parse(pr.updatedAt || pr.createdAt);
  if (!Number.isFinite(ts)) return false;
  return now - ts > 7 * 24 * 60 * 60 * 1000;
}

export function PrStateIcon({
  state,
  isDraft,
  className = "h-4 w-4",
}: {
  state: string;
  isDraft: boolean;
  className?: string;
}) {
  if (state === "merged") {
    return <GitMerge className={cn(className, "text-violet-500 shrink-0")} aria-label="Merged" />;
  }
  if (state === "closed") {
    return (
      <GitPullRequestClosed
        className={cn(className, "text-rose-500 shrink-0")}
        aria-label="Closed"
      />
    );
  }
  if (isDraft) {
    return (
      <GitPullRequestDraft
        className={cn(className, "text-muted-foreground shrink-0")}
        aria-label="Draft"
      />
    );
  }
  return (
    <GitPullRequest className={cn(className, "text-emerald-500 shrink-0")} aria-label="Open" />
  );
}

export function PrChecksIcon({
  state,
  className = "h-3.5 w-3.5",
}: {
  state?: string | null;
  className?: string;
}) {
  if (state === "passing") {
    return (
      <CheckCircle2
        className={cn(className, "text-emerald-500 shrink-0")}
        aria-label="Checks passing"
      />
    );
  }
  if (state === "failing") {
    return (
      <XCircle
        className={cn(className, "text-rose-500 shrink-0")}
        aria-label="Checks failing"
      />
    );
  }
  if (state === "pending") {
    return (
      <Clock
        className={cn(className, "text-amber-500 shrink-0")}
        aria-label="Checks pending"
      />
    );
  }
  return null;
}

export function PrLabelPill({ label }: { label: PullRequestLabel }) {
  const hex = label.color && /^#[0-9a-fA-F]{6}$/.test(label.color) ? label.color : null;
  if (!hex) {
    return (
      <Badge variant="secondary" className="text-[10px] px-1.5 py-0 font-normal">
        {label.name}
      </Badge>
    );
  }
  return (
    <span
      style={{
        backgroundColor: `${hex}22`,
        borderColor: `${hex}66`,
      }}
      className="inline-flex items-center gap-1 rounded-full border px-1.5 py-0 text-[10px] font-medium text-foreground/90 leading-4"
    >
      <span
        aria-hidden="true"
        style={{ backgroundColor: hex }}
        className="h-1.5 w-1.5 rounded-full shrink-0"
      />
      <span className="truncate max-w-[110px]">{label.name}</span>
    </span>
  );
}

export function PrDiffStat({
  additions,
  deletions,
  changedFiles,
  className,
}: {
  additions?: number | null;
  deletions?: number | null;
  changedFiles?: number | null;
  className?: string;
}) {
  if (additions == null && deletions == null) return null;
  const title =
    changedFiles != null
      ? `${changedFiles} ${changedFiles === 1 ? "file" : "files"} changed (+${additions ?? 0} -${deletions ?? 0})`
      : `+${additions ?? 0} -${deletions ?? 0}`;
  return (
    <span
      title={title}
      className={cn("inline-flex items-center gap-1 font-mono text-[10px] tabular-nums", className)}
    >
      <span className="text-emerald-600 dark:text-emerald-400">+{additions ?? 0}</span>
      <span className="text-rose-600 dark:text-rose-400">-{deletions ?? 0}</span>
    </span>
  );
}

export function formatForkBranchLabel(
  headBranch: string,
  headRepoFullName?: string | null,
  repoPath?: string | null,
): string {
  if (
    headRepoFullName &&
    repoPath &&
    headRepoFullName.toLowerCase() !== repoPath.toLowerCase()
  ) {
    const owner = headRepoFullName.split("/")[0];
    if (owner) return `${owner}:${headBranch}`;
  }
  return headBranch;
}

export interface BranchComboboxProps {
  label: string;
  placeholder: string;
  value: string;
  onChange: (next: string) => void;
  branches: string[];
  currentBranch?: string | null;
  defaultBranch?: string | null;
  required?: boolean;
}

export function BranchCombobox({
  label,
  placeholder,
  value,
  onChange,
  branches,
  currentBranch,
  defaultBranch,
  required,
}: BranchComboboxProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const query = value.trim().toLowerCase();
  const exactMatch = branches.some((b) => b.toLowerCase() === query);
  const filtered =
    !query || exactMatch
      ? branches
      : branches.filter((b) => b.toLowerCase().includes(query));

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <Input
          aria-label={label}
          placeholder={placeholder}
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
          className="h-8 text-xs font-mono pr-7"
          required={required}
        />
        {branches.length > 0 && (
          <button
            type="button"
            aria-label={`Toggle ${label} list`}
            onClick={() => setOpen((v) => !v)}
            className="absolute right-1.5 p-1 text-muted-foreground hover:text-foreground"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {open && filtered.length > 0 && (
        <div
          role="listbox"
          aria-label={`${label} options`}
          className="absolute z-[80] mt-1 w-full max-h-48 overflow-auto rounded-md border border-border bg-popover text-popover-foreground shadow-md py-1"
        >
          {filtered.map((branch) => {
            const isSelected = branch === value;
            return (
              <button
                key={branch}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(branch);
                  setOpen(false);
                }}
                className={`w-full text-left px-2.5 py-1.5 text-xs font-mono flex items-center justify-between gap-2 hover:bg-accent hover:text-accent-foreground ${
                  isSelected ? "bg-accent/60 font-medium" : ""
                }`}
              >
                <span className="truncate">{branch}</span>
                <span className="flex items-center gap-1 shrink-0">
                  {branch === currentBranch && (
                    <Badge variant="outline" className="text-[10px] font-sans py-0">
                      current
                    </Badge>
                  )}
                  {branch === defaultBranch && (
                    <Badge variant="secondary" className="text-[10px] font-sans py-0">
                      default
                    </Badge>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface CreatePullRequestModalProps {
  projects: Array<{ id: string; name: string; defaultBranch?: string }>;
  initialProjectId?: string;
  initialHead?: string;
  initialTitle?: string;
  initialBody?: string;
  onClose: () => void;
  onCreated: (projectId: string, pr: PullRequestSummary) => void;
}

export function CreatePullRequestModal({
  projects,
  initialProjectId,
  initialHead,
  initialTitle,
  initialBody,
  onClose,
  onCreated,
}: CreatePullRequestModalProps) {
  const [projectId, setProjectId] = useState(
    initialProjectId || projects[0]?.id || "",
  );
  const [title, setTitle] = useState(initialTitle || "");
  const [body, setBody] = useState(initialBody || "");
  const [head, setHead] = useState(initialHead || "");
  const [base, setBase] = useState(
    projects.find((p) => p.id === (initialProjectId || projects[0]?.id))
      ?.defaultBranch || "main",
  );
  const [isDraft, setIsDraft] = useState(false);
  const [creating, setCreating] = useState(false);
  const [generatingDraft, setGeneratingDraft] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gitBranches, setGitBranches] = useState<string[]>([]);
  const [currentBranch, setCurrentBranch] = useState<string | null>(null);
  const [detectedDefault, setDetectedDefault] = useState<string | null>(null);

  const loadBranches = useCallback(async (pid: string) => {
    if (!pid) return;
    try {
      const info = await getProjectGitBranches(pid);
      setGitBranches(info.branches ?? []);
      setCurrentBranch(info.currentBranch ?? null);
      setDetectedDefault(info.defaultBranch ?? null);
      if (info.currentBranch) {
        setHead((prev) => (prev.trim() ? prev : info.currentBranch!));
      }
      if (info.defaultBranch) {
        setBase((prev) => (prev === "main" || !prev.trim() ? info.defaultBranch! : prev));
      }
    } catch {
      setGitBranches([]);
      setCurrentBranch(null);
      setDetectedDefault(null);
    }
  }, []);

  useEffect(() => {
    void loadBranches(projectId);
  }, [projectId, loadBranches]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleGenerateDraft = async () => {
    if (!projectId || !head.trim() || !base.trim() || generatingDraft) return;
    setGeneratingDraft(true);
    setError(null);
    try {
      const draft = await generatePrDraft({
        projectId,
        headBranch: head.trim(),
        baseBranch: base.trim(),
      });
      if (draft.title.trim()) setTitle(draft.title.trim());
      if (draft.body.trim()) setBody(draft.body.trim());
    } catch (err) {
      setError(String(err));
    } finally {
      setGeneratingDraft(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId || !title.trim() || !head.trim() || !base.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const created = await createPullRequest(projectId, {
        title: title.trim(),
        body,
        headBranch: head.trim(),
        baseBranch: base.trim(),
        isDraft,
      });
      onCreated(projectId, created);
    } catch (err) {
      setError(String(err));
      setCreating(false);
    }
  };

  if (typeof document === "undefined") return null;

  const activeProj = projects.find((p) => p.id === projectId);
  const effectiveDefault = activeProj?.defaultBranch || detectedDefault;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Create Pull Request"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg rounded-xl border border-border bg-background shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border bg-card/60">
          <div className="flex items-center gap-2 min-w-0">
            <GitPullRequest className="h-4 w-4 text-primary shrink-0" />
            <h2 className="text-sm font-semibold text-foreground truncate">
              Create Pull Request
            </h2>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close create pull request"
            onClick={onClose}
            className="h-7 w-7"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto max-h-[75dvh]">
          {error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
              {error}
            </div>
          )}

          {projects.length > 1 && !initialProjectId && (
            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-muted-foreground">
                Project
              </label>
              <SearchableConfigSelect
                ariaLabel="Target project for pull request"
                optionName="Project"
                value={projectId}
                onChange={(val) => {
                  setProjectId(val);
                  setHead("");
                  const proj = projects.find((p) => p.id === val);
                  setBase(proj?.defaultBranch || "main");
                }}
                variant="form"
                choices={projects.map((p) => ({ value: p.id, name: p.name }))}
              />
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-[11px] font-medium text-muted-foreground">
                Title
              </label>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={
                  generatingDraft || !projectId || !head.trim() || !base.trim()
                }
                onClick={() => void handleGenerateDraft()}
                className="h-6 px-2 text-[11px]"
              >
                {generatingDraft ? (
                  <Loader2 className="h-3 w-3 animate-spin mr-1" />
                ) : (
                  <Sparkles className="h-3 w-3 mr-1 text-primary" />
                )}
                {generatingDraft ? "Generating…" : "Generate PR Title & Description"}
              </Button>
            </div>
            <Input
              autoFocus
              placeholder="Concise summary of your changes"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="h-8 text-xs"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-muted-foreground">
                Source branch (head)
              </label>
              <BranchCombobox
                label="Source branch"
                placeholder="feat/my-change"
                value={head}
                onChange={setHead}
                branches={gitBranches}
                currentBranch={currentBranch}
                defaultBranch={effectiveDefault}
                required
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-muted-foreground">
                Target branch (base)
              </label>
              <BranchCombobox
                label="Target branch"
                placeholder="main"
                value={base}
                onChange={setBase}
                branches={gitBranches}
                currentBranch={currentBranch}
                defaultBranch={effectiveDefault}
                required
              />
            </div>
          </div>

          {head.trim() && base.trim() && head.trim() === base.trim() && (
            <div className="flex items-center gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>Source and target branches are the same.</span>
            </div>
          )}

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-muted-foreground">
              Description (Markdown)
            </label>
            <Textarea
              placeholder="What changed, why, and how to test…"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={5}
              className="text-xs"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isDraft}
              onChange={(e) => setIsDraft(e.target.checked)}
            />
            <span>Create as draft pull request</span>
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-border bg-card/40">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={creating || !projectId || !title.trim() || !head.trim() || !base.trim()}
          >
            {creating && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />}
            Create Pull Request
          </Button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

interface LinkRepositoryModalProps {
  project: Pick<Project, "id" | "name" | "working_dir">;
  existingBinding?: ProjectSourceControl | null;
  onClose: () => void;
  onSaved: (binding: ProjectSourceControl) => void;
}

export function LinkRepositoryModal({
  project,
  existingBinding,
  onClose,
  onSaved,
}: LinkRepositoryModalProps) {
  const [provider, setProvider] = useState<string>(existingBinding?.provider || "github");
  const [host, setHost] = useState(existingBinding?.host || "github.com");
  const [repoPath, setRepoPath] = useState(existingBinding?.repoPath || "");
  const [issueScope, setIssueScope] = useState(existingBinding?.issueScope || "");
  const [defaultBranch, setDefaultBranch] = useState(
    existingBinding?.defaultBranch || "main",
  );
  const [detecting, setDetecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleDetect = async () => {
    setDetecting(true);
    setStatus(null);
    setError(null);
    try {
      const det = await detectProjectSourceControl(project.id);
      if (det) {
        setProvider(det.provider);
        setHost(det.host);
        setRepoPath(det.repoPath);
        setIssueScope(det.issueScope);
        setDefaultBranch(det.defaultBranch || "main");
        setStatus(
          `Detected ${
            det.provider === "azure_devops"
              ? "Azure DevOps"
              : det.provider === "gitlab"
                ? "GitLab"
                : "GitHub"
          } (${det.repoPath}).`,
        );
      } else {
        setError(
          project.working_dir
            ? "No GitHub, GitLab, or Azure DevOps git remote found in this project's working directory. Enter it manually below."
            : "This project has no working directory set. Enter the repository coordinates manually below.",
        );
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setDetecting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!host.trim() || !repoPath.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const trimmedRepo = repoPath.trim();
      let effectiveIssueScope = issueScope.trim();
      if (!effectiveIssueScope) {
        if (provider === "azure_devops") {
          const parts = trimmedRepo.split("/").filter(Boolean);
          effectiveIssueScope =
            parts.length >= 2 ? parts.slice(0, 2).join("/") : trimmedRepo;
        } else {
          effectiveIssueScope = trimmedRepo;
        }
      }
      const saved = await updateProjectSourceControl(
        project.id,
        provider,
        host.trim(),
        trimmedRepo,
        effectiveIssueScope,
        defaultBranch.trim() || "main",
        true,
      );
      onSaved(saved);
    } catch (err) {
      setError(String(err));
      setSaving(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3"
      role="dialog"
      aria-modal="true"
      aria-label={`Link repository for ${project.name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-xl border border-border bg-background shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border bg-card/60">
          <div className="flex items-center gap-2 min-w-0">
            <Link2 className="h-4 w-4 text-primary shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground truncate">
                Link Repository
              </h2>
              <p className="text-[11px] text-muted-foreground truncate">
                {project.name}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close link repository"
            onClick={onClose}
            className="h-7 w-7"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="p-4 space-y-3">
          {project.working_dir && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border/80 bg-muted/30 px-3 py-2">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-foreground">
                  Auto-detect from Git remote
                </div>
                <div className="text-[10px] font-mono text-muted-foreground truncate">
                  {project.working_dir}
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDetect}
                disabled={detecting}
                className="shrink-0 h-7 text-xs"
              >
                {detecting ? (
                  <Loader2 className="h-3 w-3 animate-spin mr-1" />
                ) : (
                  <Sparkles className="h-3 w-3 mr-1 text-primary" />
                )}
                Detect
              </Button>
            </div>
          )}

          {status && (
            <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-600 dark:text-emerald-400">
              {status}
            </div>
          )}
          {error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-muted-foreground">
                Provider
              </label>
              <SearchableConfigSelect
                ariaLabel="Repository provider"
                optionName="Provider"
                value={provider}
                onChange={(next) => {
                  setProvider(next);
                  const lowerHost = host.trim().toLowerCase();
                  if (
                    next === "github" &&
                    (lowerHost === "dev.azure.com" ||
                      lowerHost === "gitlab.com" ||
                      lowerHost.endsWith(".visualstudio.com"))
                  ) {
                    setHost("github.com");
                  }
                  if (
                    next === "gitlab" &&
                    (lowerHost === "github.com" ||
                      lowerHost === "dev.azure.com" ||
                      lowerHost.endsWith(".visualstudio.com"))
                  ) {
                    setHost("gitlab.com");
                  }
                  if (
                    next === "azure_devops" &&
                    (lowerHost === "github.com" || lowerHost === "gitlab.com")
                  ) {
                    setHost("dev.azure.com");
                  }
                }}
                variant="form"
                choices={[
                  { value: "github", name: "GitHub" },
                  { value: "gitlab", name: "GitLab" },
                  { value: "azure_devops", name: "Azure DevOps" },
                ]}
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-muted-foreground">
                Host
              </label>
              <Input
                aria-label="Repository host"
                placeholder={
                  provider === "github"
                    ? "github.com"
                    : provider === "gitlab"
                      ? "gitlab.com"
                      : "dev.azure.com"
                }
                value={host}
                onChange={(e) => setHost(e.target.value)}
                className="h-8 text-xs font-mono"
                required
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-muted-foreground">
              Repository path
            </label>
            <Input
              aria-label="Repository path"
              placeholder={
                provider === "github"
                  ? "owner/repo"
                  : provider === "gitlab"
                    ? "group/subgroup/repo"
                    : "org/project/repo"
              }
              value={repoPath}
              onChange={(e) => {
                setRepoPath(e.target.value);
                if (provider === "github" || provider === "gitlab") {
                  setIssueScope(e.target.value);
                }
              }}
              className="h-8 text-xs font-mono"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-muted-foreground">
                Issue scope
              </label>
              <Input
                aria-label="Issue scope"
                placeholder={
                  provider === "github"
                    ? "owner/repo"
                    : provider === "gitlab"
                      ? "group/subgroup/repo"
                      : "org/project"
                }
                value={issueScope}
                onChange={(e) => setIssueScope(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-muted-foreground">
                Default base branch
              </label>
              <Input
                aria-label="Default base branch"
                placeholder="main"
                value={defaultBranch}
                onChange={(e) => setDefaultBranch(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-border bg-card/40">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={saving || !host.trim() || !repoPath.trim()}>
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />}
            Save Repository
          </Button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
