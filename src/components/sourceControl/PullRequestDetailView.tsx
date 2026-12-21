import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileDiff,
  GitBranch,
  GitMerge,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  XCircle,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  FileChangeEntry,
  PullRequestDetail,
  PullRequestSummary,
  SourceControlProviderKind,
} from "../../types";
import {
  checkoutPullRequestSession,
  commentPullRequest,
  getPullRequest,
  getPullRequestDiff,
  mergePullRequest,
  reviewPullRequest,
} from "../../api";
import { isLocalBackend } from "../../backend";
import { DiffReviewPanel } from "../DiffReviewPanel";
import MarkdownMessage from "../MarkdownMessage";
import SearchableConfigSelect from "../SearchableConfigSelect";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Textarea } from "../ui/textarea";

export function prStateBadgeClass(state: string, isDraft: boolean): string {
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

export function providerDisplayLabel(provider?: SourceControlProviderKind | string | null): string {
  if (provider === "azure_devops") return "Azure DevOps";
  if (provider === "github") return "GitHub";
  return provider ? String(provider) : "";
}

export interface PullRequestDetailViewProps {
  projectId: string;
  projectName?: string;
  repoPath?: string;
  prNumber: number;
  onBack?: () => void;
  backLabel?: string;
  onOpenInTab?: (summary: PullRequestSummary) => void;
  onOpenProject?: (projectId: string) => void;
  onSessionCreated?: (sessionId: string) => void;
  onPrUpdated?: (detail: PullRequestDetail) => void;
  fullHeight?: boolean;
}

export default function PullRequestDetailView({
  projectId,
  projectName,
  repoPath,
  prNumber,
  onBack,
  backLabel = "All Pull Requests",
  onOpenInTab,
  onOpenProject,
  onSessionCreated,
  onPrUpdated,
  fullHeight = false,
}: PullRequestDetailViewProps) {
  const [detail, setDetail] = useState<PullRequestDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<"overview" | "files">("overview");
  const [diffFiles, setDiffFiles] = useState<FileChangeEntry[] | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);

  const [commentDraft, setCommentDraft] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [mergeMethod, setMergeMethod] = useState<"squash" | "merge" | "rebase">("squash");

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    setActionMessage(null);
    try {
      const res = await getPullRequest(projectId, prNumber);
      setDetail(res);
      onPrUpdated?.(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [projectId, prNumber, onPrUpdated]);

  useEffect(() => {
    setDetail(null);
    setDetailTab("overview");
    setDiffFiles(null);
    setCommentDraft("");
    setActionMessage(null);
    void loadDetail();
  }, [projectId, prNumber, loadDetail]);

  const handleOpenFilesTab = async () => {
    setDetailTab("files");
    if (diffFiles !== null) return;
    setDiffLoading(true);
    try {
      const files = await getPullRequestDiff(projectId, prNumber);
      setDiffFiles(files);
    } catch (err) {
      setActionMessage(`Failed to load diff: ${String(err)}`);
    } finally {
      setDiffLoading(false);
    }
  };

  const handleComment = async () => {
    if (!commentDraft.trim()) return;
    setSubmittingComment(true);
    setActionMessage(null);
    try {
      await commentPullRequest(projectId, prNumber, commentDraft.trim());
      setCommentDraft("");
      await loadDetail();
    } catch (err) {
      setActionMessage(String(err));
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleReview = async (verdict: "approve" | "request_changes") => {
    setActionBusy(verdict);
    setActionMessage(null);
    try {
      await reviewPullRequest(projectId, prNumber, verdict, commentDraft.trim() || null);
      setCommentDraft("");
      setActionMessage(verdict === "approve" ? "Approved pull request." : "Requested changes.");
      await loadDetail();
    } catch (err) {
      setActionMessage(String(err));
    } finally {
      setActionBusy(null);
    }
  };

  const handleMerge = async () => {
    setActionBusy("merge");
    setActionMessage(null);
    try {
      await mergePullRequest(projectId, prNumber, mergeMethod);
      setActionMessage("Pull request merged.");
      await loadDetail();
    } catch (err) {
      setActionMessage(String(err));
    } finally {
      setActionBusy(null);
    }
  };

  const handleCheckoutSession = async () => {
    setActionBusy("checkout");
    setActionMessage(null);
    try {
      const session = await checkoutPullRequestSession(projectId, prNumber);
      onSessionCreated?.(session.id);
    } catch (err) {
      setActionMessage(String(err));
    } finally {
      setActionBusy(null);
    }
  };

  const handleOpenExternal = (url: string) => {
    if (isLocalBackend()) {
      void openUrl(url).catch(() => {
        window.open(url, "_blank", "noreferrer");
      });
    } else {
      window.open(url, "_blank", "noreferrer");
    }
  };

  const content = (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <Button type="button" variant="ghost" size="sm" onClick={onBack}>
              <ArrowLeft className="h-3.5 w-3.5 mr-1" />
              {backLabel}
            </Button>
          )}
          {projectName && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground min-w-0">
              {onOpenProject ? (
                <button
                  type="button"
                  onClick={() => onOpenProject(projectId)}
                  className="font-medium text-foreground hover:text-primary hover:underline truncate"
                >
                  {projectName}
                </button>
              ) : (
                <span className="font-medium text-foreground truncate">{projectName}</span>
              )}
              {repoPath && <span className="font-mono text-[11px] truncate">({repoPath})</span>}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void loadDetail()}
            disabled={loading}
            aria-label="Refresh pull request"
            title="Refresh pull request"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </Button>
          {detail && onOpenInTab && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenInTab(detail.summary)}
            >
              <ArrowUpRight className="h-3.5 w-3.5 mr-1" />
              Open in Tab
            </Button>
          )}
          {detail && (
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
          )}
          {detail?.summary.url && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleOpenExternal(detail.summary.url)}
            >
              <ExternalLink className="h-3.5 w-3.5 mr-1" />
              Open
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
          {error}
        </div>
      )}

      {loading && !detail ? (
        <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading pull request #{prNumber}…
        </div>
      ) : detail ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-border bg-card/60 p-4 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge
                    variant="outline"
                    className={prStateBadgeClass(detail.summary.state, detail.summary.isDraft)}
                  >
                    {detail.summary.isDraft && detail.summary.state === "open"
                      ? "Draft"
                      : detail.summary.state}
                  </Badge>
                  <Badge variant="secondary" className="text-[10px]">
                    {providerDisplayLabel(detail.summary.provider)}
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
                    <span>
                      by {detail.summary.author.displayName || detail.summary.author.login}
                    </span>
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
                <div className="rounded-lg border border-border bg-card/40 p-4 text-foreground">
                  <MarkdownMessage content={detail.body} className="text-xs" />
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
                              {c.url ? (
                                <button
                                  type="button"
                                  onClick={() => handleOpenExternal(c.url!)}
                                  className="truncate text-left hover:text-primary hover:underline"
                                >
                                  {c.name}
                                </button>
                              ) : (
                                <span className="truncate">{c.name}</span>
                              )}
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
                    <div className="w-36">
                      <SearchableConfigSelect
                        ariaLabel="Merge method"
                        optionName="Merge method"
                        value={mergeMethod}
                        onChange={(val) =>
                          setMergeMethod(val as "squash" | "merge" | "rebase")
                        }
                        variant="compact"
                        triggerClassName="h-8 text-xs"
                        choices={[
                          { value: "squash", name: "Squash & merge" },
                          { value: "merge", name: "Merge commit" },
                          { value: "rebase", name: "Rebase & merge" },
                        ]}
                      />
                    </div>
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
                    className="rounded-lg border border-border bg-card/40 p-3 space-y-1.5 text-xs"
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
                    <div className="text-foreground/90">
                      <MarkdownMessage content={c.body} className="text-xs" />
                    </div>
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
      ) : null}
    </div>
  );

  if (fullHeight) {
    return (
      <div className="h-full overflow-y-auto px-5 py-5">
        <div className="max-w-4xl mx-auto">{content}</div>
      </div>
    );
  }

  return content;
}
