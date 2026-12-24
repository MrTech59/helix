import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle2,
  CircleDot,
  Clock,
  Loader2,
  X,
} from "lucide-react";
import type {
  CrossProjectLinkedIssueProject,
  IssueFilterQueue,
  IssueFilterSortMode,
  IssueFilterState,
  IssueSummary,
  PullRequestLabel,
} from "../../types";
import { createIssue } from "../../api";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import SearchableConfigSelect from "../SearchableConfigSelect";
import { cn } from "../../lib/utils";
import { providerDisplayLabel } from "./PullRequestDetailView";

export type IssueSmartQueueId =
  | "assigned_to_me"
  | "unassigned"
  | "in_progress"
  | "all_open"
  | "closed";

export const ISSUE_SMART_QUEUES: Array<{
  id: IssueSmartQueueId;
  label: string;
  description: string;
}> = [
  {
    id: "assigned_to_me",
    label: "Assigned to Me",
    description: "Open issues assigned to you",
  },
  {
    id: "unassigned",
    label: "Unassigned",
    description: "Open issues with no assignee",
  },
  {
    id: "in_progress",
    label: "In Progress",
    description: "Issues actively in progress",
  },
  {
    id: "all_open",
    label: "All Open",
    description: "All open and in-progress issues",
  },
  {
    id: "closed",
    label: "Closed / Done",
    description: "Resolved or closed issues",
  },
];

export type IssueTriageBucket =
  | "assigned_to_me"
  | "in_progress"
  | "unassigned"
  | "other_open"
  | "closed";

export const ISSUE_TRIAGE_BUCKET_ORDER: IssueTriageBucket[] = [
  "assigned_to_me",
  "in_progress",
  "unassigned",
  "other_open",
  "closed",
];

export const ISSUE_TRIAGE_BUCKET_META: Record<
  IssueTriageBucket,
  { label: string; toneClass: string }
> = {
  assigned_to_me: {
    label: "Assigned to Me",
    toneClass: "text-primary",
  },
  in_progress: {
    label: "In Progress",
    toneClass: "text-amber-600 dark:text-amber-400",
  },
  unassigned: {
    label: "Unassigned",
    toneClass: "text-emerald-600 dark:text-emerald-400",
  },
  other_open: {
    label: "Other Open",
    toneClass: "text-muted-foreground",
  },
  closed: {
    label: "Closed / Done",
    toneClass: "text-violet-600 dark:text-violet-400",
  },
};

export function isIssueClosed(issue: IssueSummary): boolean {
  return issue.stateCategory === "closed";
}

export function isIssueInProgress(issue: IssueSummary): boolean {
  return issue.stateCategory === "in_progress";
}

export function classifyIssueTriage(issue: IssueSummary): IssueTriageBucket {
  if (isIssueClosed(issue)) return "closed";
  if (issue.isAssignedToViewer) return "assigned_to_me";
  if (isIssueInProgress(issue)) return "in_progress";
  if (issue.assignees.length === 0) return "unassigned";
  return "other_open";
}

export function matchesIssueQueue(
  issue: IssueSummary,
  queue: IssueFilterQueue,
): boolean {
  switch (queue) {
    case "assigned_to_me":
      return !isIssueClosed(issue) && Boolean(issue.isAssignedToViewer);
    case "unassigned":
      return !isIssueClosed(issue) && issue.assignees.length === 0;
    case "in_progress":
      return isIssueInProgress(issue);
    case "all_open":
      return !isIssueClosed(issue);
    case "closed":
      return isIssueClosed(issue);
    case "all":
    default:
      return true;
  }
}

export function matchesIssueFacets(
  issue: IssueSummary,
  filters: Pick<
    IssueFilterState,
    | "queue"
    | "stateFilter"
    | "assigneeFilter"
    | "authorFilter"
    | "labelFilter"
    | "typeFilter"
    | "search"
  >,
  extraSearchText?: string,
): boolean {
  if (!matchesIssueQueue(issue, filters.queue)) return false;

  if (filters.stateFilter === "open" && isIssueClosed(issue)) return false;
  if (filters.stateFilter === "in_progress" && !isIssueInProgress(issue))
    return false;
  if (filters.stateFilter === "closed" && !isIssueClosed(issue)) return false;

  if (filters.assigneeFilter === "me") {
    if (!issue.isAssignedToViewer) return false;
  } else if (filters.assigneeFilter === "unassigned") {
    if (issue.assignees.length > 0) return false;
  } else if (filters.assigneeFilter !== "all") {
    const target = filters.assigneeFilter.toLowerCase();
    const matched = issue.assignees.some(
      (a) =>
        a.login.toLowerCase() === target ||
        (a.displayName ?? "").toLowerCase() === target,
    );
    if (!matched) return false;
  }

  if (filters.authorFilter !== "all") {
    const target = filters.authorFilter.toLowerCase();
    const authorLogin = (issue.author?.login ?? "").toLowerCase();
    const authorName = (issue.author?.displayName ?? "").toLowerCase();
    if (authorLogin !== target && authorName !== target) return false;
  }

  if (filters.labelFilter !== "all") {
    const target = filters.labelFilter.toLowerCase();
    if (!issue.labels.some((l) => l.name.toLowerCase() === target)) {
      return false;
    }
  }

  if (filters.typeFilter !== "all") {
    const target = filters.typeFilter.toLowerCase();
    if ((issue.workItemType ?? "").toLowerCase() !== target) return false;
  }

  const q = filters.search.trim().toLowerCase();
  if (q.length > 0) {
    const haystack = [
      issue.key,
      issue.displayKey,
      issue.title,
      issue.state,
      issue.workItemType ?? "",
      issue.author?.login ?? "",
      issue.author?.displayName ?? "",
      ...issue.assignees.flatMap((a) => [a.login, a.displayName ?? ""]),
      ...issue.labels.map((l) => l.name),
      extraSearchText ?? "",
    ]
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(q)) return false;
  }

  return true;
}

function parseTimestamp(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function compareIssueSummaries(
  a: IssueSummary,
  b: IssueSummary,
  sortMode: IssueFilterSortMode,
): number {
  if (sortMode === "triage") {
    const rankA = ISSUE_TRIAGE_BUCKET_ORDER.indexOf(classifyIssueTriage(a));
    const rankB = ISSUE_TRIAGE_BUCKET_ORDER.indexOf(classifyIssueTriage(b));
    if (rankA !== rankB) return rankA - rankB;
    return parseTimestamp(b.updatedAt) - parseTimestamp(a.updatedAt);
  }
  if (sortMode === "newest") {
    return parseTimestamp(b.createdAt) - parseTimestamp(a.createdAt);
  }
  if (sortMode === "oldest") {
    return parseTimestamp(a.createdAt) - parseTimestamp(b.createdAt);
  }
  if (sortMode === "most_discussed") {
    if (b.commentCount !== a.commentCount) return b.commentCount - a.commentCount;
    return parseTimestamp(b.updatedAt) - parseTimestamp(a.updatedAt);
  }
  // "updated"
  return parseTimestamp(b.updatedAt) - parseTimestamp(a.updatedAt);
}

/**
 * Formats a clean composer draft prompt when starting a chat from an issue.
 * The draft is pre-filled in the composer without auto-sending so the user can review or refine it.
 */
export function formatIssueDraftPrompt(
  summary: IssueSummary,
  body?: string | null,
): string {
  const lines: string[] = [
    `Let's work on ${summary.displayKey}: ${summary.title}`,
  ];
  if (summary.url) {
    lines.push(`Issue URL: ${summary.url}`);
  }
  if (summary.workItemType) {
    lines.push(`Type: ${summary.workItemType} | State: ${summary.state}`);
  }
  const trimmedBody = (body ?? "").trim();
  if (trimmedBody) {
    const snippet =
      trimmedBody.length > 1200
        ? `${trimmedBody.slice(0, 1200)}\n…`
        : trimmedBody;
    lines.push("", "Description:", snippet);
  }
  lines.push(
    "",
    "Please inspect the relevant code, propose a clear plan, and let me know before making changes.",
  );
  return lines.join("\n");
}

export function issueStateBadgeClass(category: string): string {
  switch (category) {
    case "closed":
      return "border-violet-500/40 bg-violet-500/15 text-violet-700 dark:text-violet-400";
    case "in_progress":
      return "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-400";
    default:
      return "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400";
  }
}

export function IssueStateIcon({
  category,
  className = "h-3.5 w-3.5",
}: {
  category: string;
  className?: string;
}) {
  if (category === "closed") {
    return (
      <CheckCircle2
        className={cn(className, "text-violet-600 dark:text-violet-400")}
      />
    );
  }
  if (category === "in_progress") {
    return (
      <Clock className={cn(className, "text-amber-600 dark:text-amber-400")} />
    );
  }
  return (
    <CircleDot
      className={cn(className, "text-emerald-600 dark:text-emerald-400")}
    />
  );
}

export function IssueLabelPill({ label }: { label: PullRequestLabel }) {
  const hex = label.color?.replace(/^#/, "").trim();
  const validHex = hex && /^[0-9a-fA-F]{6}$/.test(hex) ? `#${hex}` : null;
  return (
    <Badge
      variant="outline"
      className="text-[10px] px-1.5 py-0 h-4 font-normal"
      style={
        validHex
          ? {
              borderColor: `${validHex}66`,
              backgroundColor: `${validHex}18`,
            }
          : undefined
      }
    >
      {validHex && (
        <span
          className="inline-block h-1.5 w-1.5 rounded-full mr-1 shrink-0"
          style={{ backgroundColor: validHex }}
        />
      )}
      {label.name}
    </Badge>
  );
}

export interface CreateIssueModalProps {
  open: boolean;
  onClose: () => void;
  /** Fixed project mode (e.g. from per-project IssuesPanel) */
  fixedProject?: {
    projectId: string;
    projectName: string;
    provider?: string | null;
  } | null;
  /** Cross-project mode (e.g. from AllIssuesView) */
  linkedProjects?: CrossProjectLinkedIssueProject[];
  defaultProjectId?: string | null;
  onCreated: (projectId: string, issue: IssueSummary) => void;
}

const ADO_WORK_ITEM_TYPES = [
  { value: "Issue", name: "Issue" },
  { value: "Bug", name: "Bug" },
  { value: "Task", name: "Task" },
  { value: "User Story", name: "User Story" },
  { value: "Product Backlog Item", name: "Product Backlog Item" },
];

export function CreateIssueModal({
  open,
  onClose,
  fixedProject = null,
  linkedProjects = [],
  defaultProjectId = null,
  onCreated,
}: CreateIssueModalProps) {
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    fixedProject?.projectId ?? defaultProjectId ?? linkedProjects[0]?.projectId ?? "",
  );
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [labelsInput, setLabelsInput] = useState("");
  const [workItemType, setWorkItemType] = useState("Issue");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedProjectId(
      fixedProject?.projectId ??
        (defaultProjectId &&
        linkedProjects.some((p) => p.projectId === defaultProjectId)
          ? defaultProjectId
          : linkedProjects[0]?.projectId ?? ""),
    );
    setTitle("");
    setBody("");
    setLabelsInput("");
    setWorkItemType("Issue");
    setError(null);
  }, [open, fixedProject, defaultProjectId, linkedProjects]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const activeProvider = fixedProject
    ? fixedProject.provider
    : linkedProjects.find((p) => p.projectId === selectedProjectId)?.provider;
  const isAdo = activeProvider === "azure_devops";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProjectId = fixedProject?.projectId ?? selectedProjectId;
    if (!targetProjectId) {
      setError("Please select a project.");
      return;
    }
    if (!title.trim()) {
      setError("Title is required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const labels = labelsInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const created = await createIssue(targetProjectId, {
        title: title.trim(),
        body,
        labels: labels.length > 0 ? labels : undefined,
        workItemType: isAdo ? workItemType : undefined,
      });
      onCreated(targetProjectId, created);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isAdo ? "Create Work Item" : "Create Issue"}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-lg rounded-xl border border-border bg-popover text-popover-foreground shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2 min-w-0">
            <CircleDot className="h-4 w-4 text-primary shrink-0" />
            <h2 className="text-sm font-semibold truncate">
              {isAdo ? "Create Work Item" : "Create Issue"}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            disabled={submitting}
            onClick={onClose}
            className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {!fixedProject && linkedProjects.length > 0 && (
            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground">
                Project
              </label>
              <SearchableConfigSelect
                ariaLabel="Target project"
                optionName="Project"
                value={selectedProjectId}
                onChange={(val) => setSelectedProjectId(val)}
                variant="compact"
                triggerClassName="h-8 text-xs w-full"
                choices={linkedProjects.map((p) => ({
                  value: p.projectId,
                  name: `${p.projectName} (${providerDisplayLabel(p.provider)})`,
                }))}
              />
            </div>
          )}

          {isAdo && (
            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground">
                Work Item Type
              </label>
              <SearchableConfigSelect
                ariaLabel="Work item type"
                optionName="Work item type"
                value={workItemType}
                onChange={(val) => setWorkItemType(val)}
                variant="compact"
                triggerClassName="h-8 text-xs w-full"
                choices={ADO_WORK_ITEM_TYPES}
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-medium text-foreground">Title</label>
            <Input
              placeholder={isAdo ? "Work item title" : "Issue title"}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="h-8 text-xs"
              autoFocus
              required
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-foreground">
              Description
            </label>
            <Textarea
              placeholder="Describe the issue, reproduction steps, or acceptance criteria…"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={4}
              className="text-xs"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-foreground">
              {isAdo ? "Tags (comma-separated)" : "Labels (comma-separated)"}
            </label>
            <Input
              placeholder={isAdo ? "backend, high-priority" : "bug, enhancement"}
              value={labelsInput}
              onChange={(e) => setLabelsInput(e.target.value)}
              className="h-8 text-xs"
            />
          </div>

          {error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-border bg-muted/20">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={submitting}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={submitting}>
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />}
            Create
          </Button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
