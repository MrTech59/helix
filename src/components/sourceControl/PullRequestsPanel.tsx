import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  FileDiff,
  GitBranch,
  GitMerge,
  GitPullRequest,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  XCircle,
} from "lucide-react";
import type {
  FileChangeEntry,
  ProjectSourceControl,
  PullRequestDetail,
  PullRequestSummary,
} from "../../types";
import {
  checkoutPullRequestSession,
  commentPullRequest,
  createPullRequest,
  getProjectGitBranches,
  getPullRequest,
  getPullRequestDiff,
  listPullRequests,
  mergePullRequest,
  reviewPullRequest,
} from "../../api";
import { DiffReviewPanel } from "../DiffReviewPanel";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";

interface PullRequestsPanelProps {
  projectId: string;
  binding: ProjectSourceControl | null;
  onOpenSettings?: () => void;
  onSessionCreated?: (sessionId: string) => void;
}

function stateBadgeClass(state: string, isDraft: boolean): string {
  if (isDraft && state === "open") {
    return "border-border bg-muted text-muted-foreground";
  }
  switch (state) {
    case "merged":
      return "border-violet-500/40 bg-violet-500/15 text-violet-500";
    case "closed":
      return "border-rose-500/40 bg-rose-500/15 text-rose-500";
    default:
      return "border-emerald-500/40 bg-emerald-500/15 text-emerald-500";
  }
}

interface BranchComboboxProps {
  label: string;
  placeholder: string;
  value: string;
  onChange: (next: string) => void;
  branches: string[];
  currentBranch?: string | null;
  defaultBranch?: string | null;
  required?: boolean;
}

function BranchCombobox({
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
  // Show all branches if value is empty or already matches an existing branch exactly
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
          className="absolute z-20 mt-1 w-full max-h-48 overflow-auto rounded-md border border-border bg-popover shadow-md py-1"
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

export default function PullRequestsPanel({
  projectId,
  binding,
  onOpenSettings,
  onSessionCreated,
}: PullRequestsPanelProps) {
  const [items, setItems] = useState<PullRequestSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stateFilter, setStateFilter] = useState<"open" | "merged" | "closed" | "all">("open");
  const [involvement, setInvolvement] = useState<"all" | "authored" | "review_requested">("all");
  const [search, setSearch] = useState("");

  // Selected PR detail
  const [selectedNumber, setSelectedNumber] = useState<number | null>(null);
  const [detail, setDetail] = useState<PullRequestDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<"overview" | "files">("overview");
  const [diffFiles, setDiffFiles] = useState<FileChangeEntry[] | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);

  // Actions
  const [commentDraft, setCommentDraft] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [mergeMethod, setMergeMethod] = useState<"squash" | "merge" | "rebase">("squash");

  // Create PR modal
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [newHead, setNewHead] = useState("");
  const [newBase, setNewBase] = useState(binding?.defaultBranch || "main");
  const [newDraft, setNewDraft] = useState(false);
  const [creating, setCreating] = useState(false);
  const [gitBranches, setGitBranches] = useState<string[]>([]);
  const [currentGitBranch, setCurrentGitBranch] = useState<string | null>(null);
  const [detectedDefaultBranch, setDetectedDefaultBranch] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await listPullRequests(projectId, {
        state: stateFilter,
        involvement,
        search: search.trim() || undefined,
        limit: 40,
      });
      setItems(page.items);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [projectId, stateFilter, involvement, search]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (binding?.defaultBranch) {
      setNewBase(binding.defaultBranch);
    }
  }, [binding?.defaultBranch]);

  const loadGitBranches = useCallback(async () => {
    try {
      const info = await getProjectGitBranches(projectId);
      setGitBranches(info.branches ?? []);
      setCurrentGitBranch(info.currentBranch ?? null);
      setDetectedDefaultBranch(info.defaultBranch ?? null);
      if (info.currentBranch) {
        setNewHead((prev) => (prev.trim() ? prev : info.currentBranch!));
      }
      if (!binding?.defaultBranch && info.defaultBranch) {
        setNewBase((prev) => (prev === "main" || !prev.trim() ? info.defaultBranch! : prev));
      }
    } catch {
      // ignore if project is not a local git repo
    }
  }, [projectId, binding?.defaultBranch]);

  useEffect(() => {
    if (showCreate) {
      void loadGitBranches();
    }
  }, [showCreate, loadGitBranches]);

  const loadDetail = useCallback(
    async (num: number) => {
      setSelectedNumber(num);
      setDetailLoading(true);
      setDetailTab("overview");
      setDiffFiles(null);
      setActionMessage(null);
      try {
        const res = await getPullRequest(projectId, num);
        setDetail(res);
      } catch (err) {
        setError(String(err));
      } finally {
        setDetailLoading(false);
      }
    },
    [projectId],
  );

  const handleOpenFilesTab = async () => {
    setDetailTab("files");
    if (selectedNumber == null || diffFiles !== null) return;
    setDiffLoading(true);
    try {
      const files = await getPullRequestDiff(projectId, selectedNumber);
      setDiffFiles(files);
    } catch (err) {
      setActionMessage(`Failed to load diff: ${String(err)}`);
    } finally {
      setDiffLoading(false);
    }
  };

  const handleComment = async () => {
    if (selectedNumber == null || !commentDraft.trim()) return;
    setSubmittingComment(true);
    setActionMessage(null);
    try {
      await commentPullRequest(projectId, selectedNumber, commentDraft.trim());
      setCommentDraft("");
      await loadDetail(selectedNumber);
    } catch (err) {
      setActionMessage(String(err));
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleReview = async (verdict: "approve" | "request_changes") => {
    if (selectedNumber == null) return;
    setActionBusy(verdict);
    setActionMessage(null);
    try {
      await reviewPullRequest(projectId, selectedNumber, verdict, commentDraft.trim() || null);
      setCommentDraft("");
      setActionMessage(verdict === "approve" ? "Approved pull request." : "Requested changes.");
      await loadDetail(selectedNumber);
    } catch (err) {
      setActionMessage(String(err));
    } finally {
      setActionBusy(null);
    }
  };

  const handleMerge = async () => {
    if (selectedNumber == null) return;
    setActionBusy("merge");
    setActionMessage(null);
    try {
      await mergePullRequest(projectId, selectedNumber, mergeMethod);
      setActionMessage("Pull request merged.");
      await loadDetail(selectedNumber);
      void loadList();
    } catch (err) {
      setActionMessage(String(err));
    } finally {
      setActionBusy(null);
    }
  };

  const handleCheckoutSession = async () => {
    if (selectedNumber == null) return;
    setActionBusy("checkout");
    setActionMessage(null);
    try {
      const session = await checkoutPullRequestSession(projectId, selectedNumber);
      onSessionCreated?.(session.id);
    } catch (err) {
      setActionMessage(String(err));
    } finally {
      setActionBusy(null);
    }
  };

  const handleCreatePr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newHead.trim() || !newBase.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const created = await createPullRequest(projectId, {
        title: newTitle.trim(),
        body: newBody,
        headBranch: newHead.trim(),
        baseBranch: newBase.trim(),
        isDraft: newDraft,
      });
      setShowCreate(false);
      setNewTitle("");
      setNewBody("");
      setNewHead("");
      setNewDraft(false);
      await loadList();
      await loadDetail(created.number);
    } catch (err) {
      setError(String(err));
    } finally {
      setCreating(false);
    }
  };

  // Detail View
  if (selectedNumber !== null) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSelectedNumber(null);
              setDetail(null);
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5 mr-1" />
            All Pull Requests
          </Button>
          {detail && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={actionBusy !== null}
                onClick={handleCheckoutSession}
              >
                {actionBusy === "checkout" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                ) : (
                  <GitBranch className="h-3.5 w-3.5 mr-1" />
                )}
                Open in Worktree Session
              </Button>
              {detail.summary.url && (
                <a
                  href={detail.summary.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs text-foreground hover:bg-muted"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open
                </a>
              )}
            </div>
          )}
        </div>

        {detailLoading || !detail ? (
          <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading pull request #{selectedNumber}…
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-card/60 p-4 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge
                      variant="outline"
                      className={stateBadgeClass(detail.summary.state, detail.summary.isDraft)}
                    >
                      {detail.summary.isDraft && detail.summary.state === "open"
                        ? "Draft"
                        : detail.summary.state}
                    </Badge>
                    <span className="text-xs font-mono text-muted-foreground">
                      #{detail.summary.number}
                    </span>
                    <h3 className="text-sm font-semibold text-foreground">
                      {detail.summary.title}
                    </h3>
                  </div>
                  <div className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
                    <span className="font-mono bg-muted px-1.5 py-0.5 rounded">
                      {detail.summary.headBranch} → {detail.summary.baseBranch}
                    </span>
                    {detail.summary.author && (
                      <span>by {detail.summary.author.displayName || detail.summary.author.login}</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Sub-tabs: Overview vs Files */}
              <div className="flex items-center gap-2 pt-2 border-t border-border/60">
                <Button
                  type="button"
                  size="sm"
                  variant={detailTab === "overview" ? "secondary" : "ghost"}
                  onClick={() => setDetailTab("overview")}
                >
                  <MessageSquare className="h-3.5 w-3.5 mr-1" />
                  Overview ({detail.comments.length})
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={detailTab === "files" ? "secondary" : "ghost"}
                  onClick={handleOpenFilesTab}
                >
                  <FileDiff className="h-3.5 w-3.5 mr-1" />
                  Files Changed
                </Button>
              </div>
            </div>

            {actionMessage && (
              <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-foreground">
                {actionMessage}
              </div>
            )}

            {detailTab === "files" ? (
              <div className="rounded-lg border border-border bg-card/40 overflow-hidden">
                {diffLoading ? (
                  <div className="flex items-center gap-2 p-6 text-xs text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading changed files…
                  </div>
                ) : (
                  <DiffReviewPanel changes={diffFiles ?? []} />
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {detail.body && (
                  <div className="rounded-lg border border-border bg-card/40 p-4 text-xs text-foreground whitespace-pre-wrap">
                    {detail.body}
                  </div>
                )}

                {/* Checks & Reviewers */}
                {(detail.checks.length > 0 || detail.reviewers.length > 0) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {detail.checks.length > 0 && (
                      <div className="rounded-lg border border-border bg-card/40 p-3 space-y-2">
                        <div className="text-xs font-medium text-foreground">Checks</div>
                        <div className="space-y-1.5">
                          {detail.checks.map((c, idx) => (
                            <div
                              key={`${c.name}-${idx}`}
                              className="flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="flex items-center gap-1.5 truncate">
                                {c.status === "passing" ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                                ) : c.status === "failing" ? (
                                  <XCircle className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                                ) : (
                                  <Clock className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                                )}
                                <span className="truncate">{c.name}</span>
                              </span>
                              <span className="text-[11px] text-muted-foreground shrink-0">
                                {c.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {detail.reviewers.length > 0 && (
                      <div className="rounded-lg border border-border bg-card/40 p-3 space-y-2">
                        <div className="text-xs font-medium text-foreground">Reviewers</div>
                        <div className="space-y-1.5">
                          {detail.reviewers.map((r, idx) => (
                            <div
                              key={`${r.actor.login}-${idx}`}
                              className="flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="truncate">
                                {r.actor.displayName || r.actor.login}
                              </span>
                              <Badge variant="outline" className="text-[10px]">
                                {r.status.replace("_", " ")}
                              </Badge>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Merge & Review Actions (for open PRs) */}
                {detail.summary.state === "open" && (
                  <div className="rounded-lg border border-border bg-card/40 p-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={actionBusy !== null}
                        onClick={() => handleReview("approve")}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1 text-emerald-500" />
                        Approve
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={actionBusy !== null}
                        onClick={() => handleReview("request_changes")}
                      >
                        <XCircle className="h-3.5 w-3.5 mr-1 text-rose-500" />
                        Request Changes
                      </Button>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="Merge method"
                        value={mergeMethod}
                        onChange={(e) =>
                          setMergeMethod(e.target.value as "squash" | "merge" | "rebase")
                        }
                        className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                      >
                        <option value="squash">Squash &amp; merge</option>
                        <option value="merge">Merge commit</option>
                        <option value="rebase">Rebase &amp; merge</option>
                      </select>
                      <Button
                        type="button"
                        size="sm"
                        disabled={actionBusy !== null}
                        onClick={handleMerge}
                      >
                        {actionBusy === "merge" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                        ) : (
                          <GitMerge className="h-3.5 w-3.5 mr-1" />
                        )}
                        Merge PR
                      </Button>
                    </div>
                  </div>
                )}

                {/* Comments */}
                <div className="space-y-2.5">
                  <div className="text-xs font-medium text-foreground">
                    Comments ({detail.comments.length})
                  </div>
                  {detail.comments.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-lg border border-border bg-card/40 p-3 space-y-1 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2 text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {c.author?.displayName || c.author?.login || "Unknown"}
                        </span>
                        {c.filePath && (
                          <span className="font-mono text-[11px]">
                            {c.filePath}
                            {c.line ? `:${c.line}` : ""}
                          </span>
                        )}
                      </div>
                      <div className="whitespace-pre-wrap text-foreground/90">{c.body}</div>
                    </div>
                  ))}

                  <div className="space-y-2">
                    <Textarea
                      placeholder="Write a comment…"
                      value={commentDraft}
                      onChange={(e) => setCommentDraft(e.target.value)}
                      rows={3}
                      className="text-xs"
                    />
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="sm"
                        disabled={submittingComment || !commentDraft.trim()}
                        onClick={handleComment}
                      >
                        {submittingComment ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                        ) : (
                          <Send className="h-3.5 w-3.5 mr-1" />
                        )}
                        Comment
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // List View
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <select
            aria-label="PR state filter"
            value={stateFilter}
            onChange={(e) =>
              setStateFilter(e.target.value as "open" | "merged" | "closed" | "all")
            }
            className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
          >
            <option value="open">Open</option>
            <option value="merged">Merged</option>
            <option value="closed">Closed</option>
            <option value="all">All</option>
          </select>
          <select
            aria-label="PR involvement filter"
            value={involvement}
            onChange={(e) =>
              setInvolvement(e.target.value as "all" | "authored" | "review_requested")
            }
            className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
          >
            <option value="all">Everyone</option>
            <option value="authored">Created by me</option>
            <option value="review_requested">Review requested</option>
          </select>
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
            <Input
              placeholder="Filter PRs…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-xs w-48"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={loadList} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </Button>
          <Button type="button" size="sm" onClick={() => setShowCreate((v) => !v)}>
            <Plus className="h-3.5 w-3.5 mr-1" />
            New PR
          </Button>
        </div>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreatePr}
          className="rounded-lg border border-border bg-muted/30 p-3.5 space-y-2.5"
        >
          <div className="text-xs font-semibold text-foreground">Create Pull Request</div>
          <Input
            placeholder="Pull request title"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            className="h-8 text-xs"
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <BranchCombobox
              label="Source branch"
              placeholder="Source branch (e.g. feat/my-change)"
              value={newHead}
              onChange={setNewHead}
              branches={gitBranches}
              currentBranch={currentGitBranch}
              defaultBranch={binding?.defaultBranch || detectedDefaultBranch}
              required
            />
            <BranchCombobox
              label="Target branch"
              placeholder="Target branch (e.g. main)"
              value={newBase}
              onChange={setNewBase}
              branches={gitBranches}
              currentBranch={currentGitBranch}
              defaultBranch={binding?.defaultBranch || detectedDefaultBranch}
              required
            />
          </div>
          <Textarea
            placeholder="Description (markdown)…"
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            rows={3}
            className="text-xs"
          />
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={newDraft}
                onChange={(e) => setNewDraft(e.target.checked)}
              />
              Create as draft
            </label>
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={creating}>
                {creating && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />}
                Create Pull Request
              </Button>
            </div>
          </div>
        </form>
      )}

      {error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive space-y-2">
          <div>{error}</div>
          {onOpenSettings && (
            <Button type="button" variant="outline" size="sm" onClick={onOpenSettings}>
              Open Source Control Settings
            </Button>
          )}
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading pull requests…
        </div>
      ) : items.length === 0 && !error ? (
        <div className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
          <GitPullRequest className="h-6 w-6 mx-auto mb-2 opacity-50" />
          No pull requests match the current filter.
        </div>
      ) : (
        <div className="divide-y divide-border/60 rounded-lg border border-border bg-card/40 overflow-hidden">
          {items.map((pr) => (
            <button
              key={pr.number}
              type="button"
              onClick={() => loadDetail(pr.number)}
              className="w-full text-left px-3.5 py-3 hover:bg-muted/40 transition-colors flex items-start justify-between gap-3"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className={stateBadgeClass(pr.state, pr.isDraft)}>
                    {pr.isDraft && pr.state === "open" ? "Draft" : pr.state}
                  </Badge>
                  <span className="font-mono text-xs text-muted-foreground">#{pr.number}</span>
                  <span className="text-sm font-medium text-foreground truncate">{pr.title}</span>
                </div>
                <div className="text-[11px] text-muted-foreground flex items-center gap-2 flex-wrap">
                  <span className="font-mono">
                    {pr.headBranch} → {pr.baseBranch}
                  </span>
                  {pr.author && <span>• {pr.author.displayName || pr.author.login}</span>}
                  {pr.reviewDecision && (
                    <Badge variant="outline" className="text-[10px]">
                      {pr.reviewDecision.replace("_", " ")}
                    </Badge>
                  )}
                </div>
              </div>
              {pr.labels.length > 0 && (
                <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
                  {pr.labels.slice(0, 3).map((l) => (
                    <Badge key={l.name} variant="secondary" className="text-[10px]">
                      {l.name}
                    </Badge>
                  ))}
                </div>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
