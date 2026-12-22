import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  CircleDot,
  ExternalLink,
  GitPullRequest,
  ListTodo,
  Loader2,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  Search,
  Send,
} from "lucide-react";
import type {
  IssueDetail,
  IssueSummary,
  ProjectSourceControl,
} from "../../types";
import {
  commentIssue,
  createIssue,
  createQueuedTaskFromIssue,
  getIssue,
  listIssues,
  startSessionFromIssue,
  updateIssueState,
} from "../../api";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import MarkdownMessage from "../MarkdownMessage";
import SearchableConfigSelect from "../SearchableConfigSelect";
import RateLimitIndicator from "./RateLimitIndicator";

interface IssuesPanelProps {
  projectId: string;
  binding: ProjectSourceControl | null;
  onOpenSettings?: () => void;
  onSessionCreated?: (sessionId: string) => void;
  onTaskQueued?: (taskId: string) => void;
}

function issueStateClass(category: string): string {
  switch (category) {
    case "closed":
      return "border-violet-500/40 bg-violet-500/15 text-violet-500";
    case "in_progress":
      return "border-amber-500/40 bg-amber-500/15 text-amber-500";
    default:
      return "border-emerald-500/40 bg-emerald-500/15 text-emerald-500";
  }
}

export default function IssuesPanel({
  projectId,
  binding,
  onOpenSettings,
  onSessionCreated,
  onTaskQueued,
}: IssuesPanelProps) {
  const [items, setItems] = useState<IssueSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rateLimitTick, setRateLimitTick] = useState(0);
  const [stateFilter, setStateFilter] = useState<"open" | "closed" | "all">("open");
  const [involvement, setInvolvement] = useState<"all" | "assigned" | "authored">("all");
  const [search, setSearch] = useState("");

  // Selected issue detail
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [detail, setDetail] = useState<IssueDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [updatingState, setUpdatingState] = useState(false);
  const [startingSession, setStartingSession] = useState(false);
  const [queueingTask, setQueueingTask] = useState(false);
  const [useWorktree, setUseWorktree] = useState(true);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [newLabels, setNewLabels] = useState("");
  const [newWorkItemType, setNewWorkItemType] = useState("Issue");
  const [creating, setCreating] = useState(false);

  const isAdo = binding?.provider === "azure_devops";

  const loadList = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const filter = {
        state: stateFilter,
        involvement,
        search: search.trim() || undefined,
        limit: 40,
      };
      const page = forceRefresh
        ? await listIssues(projectId, filter, true)
        : await listIssues(projectId, filter);
      setItems(page.items);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
      setRateLimitTick((t) => t + 1);
    }
  }, [projectId, stateFilter, involvement, search]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const loadDetail = useCallback(
    async (key: string, forceRefresh = false) => {
      setSelectedKey(key);
      setDetailLoading(true);
      setActionMessage(null);
      try {
        const res = forceRefresh
          ? await getIssue(projectId, key, true)
          : await getIssue(projectId, key);
        setDetail(res);
      } catch (err) {
        setError(String(err));
      } finally {
        setDetailLoading(false);
        setRateLimitTick((t) => t + 1);
      }
    },
    [projectId],
  );

  const handleStateChange = async (nextState: string) => {
    if (!selectedKey) return;
    setUpdatingState(true);
    setActionMessage(null);
    try {
      await updateIssueState(projectId, selectedKey, nextState);
      await loadDetail(selectedKey);
      void loadList();
    } catch (err) {
      setActionMessage(String(err));
    } finally {
      setUpdatingState(false);
    }
  };

  const handleComment = async () => {
    if (!selectedKey || !commentDraft.trim()) return;
    setSubmittingComment(true);
    setActionMessage(null);
    try {
      await commentIssue(projectId, selectedKey, commentDraft.trim());
      setCommentDraft("");
      await loadDetail(selectedKey);
    } catch (err) {
      setActionMessage(String(err));
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleQueueTask = async () => {
    if (!selectedKey) return;
    setQueueingTask(true);
    setActionMessage(null);
    try {
      const task = await createQueuedTaskFromIssue({
        projectId,
        issueKey: selectedKey,
        useWorktree,
      });
      setActionMessage(`Queued unattended task "${task.title}"`);
      onTaskQueued?.(task.id);
    } catch (err) {
      setActionMessage(String(err));
    } finally {
      setQueueingTask(false);
    }
  };

  const handleStartSession = async () => {
    if (!selectedKey) return;
    setStartingSession(true);
    setActionMessage(null);
    try {
      const session = await startSessionFromIssue(projectId, selectedKey, useWorktree);
      onSessionCreated?.(session.id);
    } catch (err) {
      setActionMessage(String(err));
    } finally {
      setStartingSession(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const labels = newLabels
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const created = await createIssue(projectId, {
        title: newTitle.trim(),
        body: newBody,
        labels: labels.length > 0 ? labels : undefined,
        workItemType: isAdo ? newWorkItemType : undefined,
      });
      setShowCreate(false);
      setNewTitle("");
      setNewBody("");
      setNewLabels("");
      await loadList();
      await loadDetail(created.key);
    } catch (err) {
      setError(String(err));
    } finally {
      setCreating(false);
    }
  };

  if (selectedKey !== null) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSelectedKey(null);
              setDetail(null);
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5 mr-1" />
            All {isAdo ? "Work Items" : "Issues"}
          </Button>
          {detail && (
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void loadDetail(selectedKey, true)}
                disabled={detailLoading}
                aria-label="Refresh issue"
                title="Refresh issue"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${detailLoading ? "animate-spin" : ""}`} />
              </Button>
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={useWorktree}
                  onChange={(e) => setUseWorktree(e.target.checked)}
                />
                New worktree
              </label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={queueingTask}
                onClick={() => void handleQueueTask()}
              >
                {queueingTask ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                ) : (
                  <ListTodo className="h-3.5 w-3.5 mr-1" />
                )}
                Queue Task
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={startingSession}
                onClick={handleStartSession}
              >
                {startingSession ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                ) : (
                  <MessageSquarePlus className="h-3.5 w-3.5 mr-1" />
                )}
                Work on this in Session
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
            Loading {selectedKey}…
          </div>
        ) : (
          <div className="space-y-4">
            <RateLimitIndicator
              provider={binding?.provider}
              host={binding?.host}
              refreshKey={rateLimitTick}
              onOpenSettings={onOpenSettings}
            />
            <div className="rounded-lg border border-border bg-card/60 p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    {detail.summary.workItemType && (
                      <Badge variant="secondary" className="text-[10px]">
                        {detail.summary.workItemType}
                      </Badge>
                    )}
                    <span className="font-mono text-xs text-muted-foreground">
                      {detail.summary.displayKey}
                    </span>
                    <h3 className="text-sm font-semibold text-foreground">
                      {detail.summary.title}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap text-xs text-muted-foreground">
                    {detail.summary.author && (
                      <span>
                        by {detail.summary.author.displayName || detail.summary.author.login}
                      </span>
                    )}
                    {detail.summary.assignees.length > 0 && (
                      <span>
                        • Assigned to{" "}
                        {detail.summary.assignees
                          .map((a) => a.displayName || a.login)
                          .join(", ")}
                      </span>
                    )}
                  </div>
                </div>

                {detail.states.length > 0 && (
                  <div className="w-36 shrink-0">
                    <SearchableConfigSelect
                      ariaLabel="Issue state"
                      optionName="Issue state"
                      value={detail.summary.state}
                      disabled={updatingState}
                      onChange={(val) => handleStateChange(val)}
                      variant="compact"
                      triggerClassName="h-8 text-xs"
                      choices={detail.states.map((st) => ({
                        value: st.name,
                        name: st.name,
                      }))}
                    />
                  </div>
                )}
              </div>

              {detail.summary.labels.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {detail.summary.labels.map((l) => (
                    <Badge key={l.name} variant="outline" className="text-[10px]">
                      {l.name}
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {actionMessage && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {actionMessage}
              </div>
            )}

            {detail.body && (
              <div className="rounded-lg border border-border bg-card/40 p-4 text-foreground">
                <MarkdownMessage content={detail.body} className="text-xs" />
              </div>
            )}

            {detail.linkedPullRequests.length > 0 && (
              <div className="rounded-lg border border-border bg-card/40 p-3 space-y-1.5">
                <div className="text-xs font-medium text-foreground">Linked Pull Requests</div>
                {detail.linkedPullRequests.map((pr) => (
                  <a
                    key={pr.number}
                    href={pr.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2 text-xs text-primary hover:underline"
                  >
                    <GitPullRequest className="h-3.5 w-3.5" />
                    PR #{pr.number} {pr.title ? `— ${pr.title}` : ""}
                  </a>
                ))}
              </div>
            )}

            <div className="space-y-2.5">
              <div className="text-xs font-medium text-foreground">
                Comments ({detail.comments.length})
              </div>
              {detail.comments.map((c) => (
                <div
                  key={c.id}
                  className="rounded-lg border border-border bg-card/40 p-3 space-y-1 text-xs"
                >
                  <div className="font-medium text-foreground">
                    {c.author?.displayName || c.author?.login || "Unknown"}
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
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="w-28">
            <SearchableConfigSelect
              ariaLabel="Issue state filter"
              optionName="State"
              value={stateFilter}
              onChange={(val) => setStateFilter(val as "open" | "closed" | "all")}
              variant="compact"
              triggerClassName="h-8 text-xs"
              choices={[
                { value: "open", name: "Open" },
                { value: "closed", name: "Closed" },
                { value: "all", name: "All" },
              ]}
            />
          </div>
          <div className="w-36">
            <SearchableConfigSelect
              ariaLabel="Issue involvement filter"
              optionName="Involvement"
              value={involvement}
              onChange={(val) =>
                setInvolvement(val as "all" | "assigned" | "authored")
              }
              variant="compact"
              triggerClassName="h-8 text-xs"
              choices={[
                { value: "all", name: "Everyone" },
                { value: "assigned", name: "Assigned to me" },
                { value: "authored", name: "Created by me" },
              ]}
            />
          </div>
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
            <Input
              placeholder={isAdo ? "Search work items…" : "Filter issues…"}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-xs w-48"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadList(true)}
            disabled={loading}
            aria-label="Refresh issues"
            title="Refresh issues"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </Button>
          <Button type="button" size="sm" onClick={() => setShowCreate((v) => !v)}>
            <Plus className="h-3.5 w-3.5 mr-1" />
            New {isAdo ? "Work Item" : "Issue"}
          </Button>
        </div>
      </div>

      <RateLimitIndicator
        provider={binding?.provider}
        host={binding?.host}
        refreshKey={rateLimitTick}
        onOpenSettings={onOpenSettings}
      />

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="rounded-lg border border-border bg-muted/30 p-3.5 space-y-2.5"
        >
          <div className="text-xs font-semibold text-foreground">
            Create {isAdo ? "Work Item" : "Issue"}
          </div>
          <div className="flex items-center gap-2">
            {isAdo && (
              <div className="w-36 shrink-0">
                <SearchableConfigSelect
                  ariaLabel="Work item type"
                  optionName="Work item type"
                  value={newWorkItemType}
                  onChange={(val) => setNewWorkItemType(val)}
                  variant="compact"
                  triggerClassName="h-8 text-xs"
                  choices={[
                    { value: "Issue", name: "Issue" },
                    { value: "Bug", name: "Bug" },
                    { value: "Task", name: "Task" },
                    { value: "User Story", name: "User Story" },
                    { value: "Product Backlog Item", name: "PBI" },
                  ]}
                />
              </div>
            )}
            <Input
              placeholder="Title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="h-8 text-xs flex-1"
              required
            />
          </div>
          <Textarea
            placeholder="Description…"
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            rows={3}
            className="text-xs"
          />
          <Input
            placeholder={isAdo ? "Tags (comma-separated)" : "Labels (comma-separated)"}
            value={newLabels}
            onChange={(e) => setNewLabels(e.target.value)}
            className="h-8 text-xs"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowCreate(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={creating}>
              {creating && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />}
              Create
            </Button>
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
          Loading {isAdo ? "work items" : "issues"}…
        </div>
      ) : items.length === 0 && !error ? (
        <div className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
          <CircleDot className="h-6 w-6 mx-auto mb-2 opacity-50" />
          No {isAdo ? "work items" : "issues"} match the current filter.
        </div>
      ) : (
        <div className="divide-y divide-border/60 rounded-lg border border-border bg-card/40 overflow-hidden">
          {items.map((issue) => (
            <button
              key={issue.key}
              type="button"
              onClick={() => loadDetail(issue.key)}
              className="w-full text-left px-3.5 py-3 hover:bg-muted/40 transition-colors flex items-start justify-between gap-3"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className={issueStateClass(issue.stateCategory)}>
                    {issue.state}
                  </Badge>
                  {issue.workItemType && (
                    <Badge variant="secondary" className="text-[10px]">
                      {issue.workItemType}
                    </Badge>
                  )}
                  <span className="font-mono text-xs text-muted-foreground">
                    {issue.displayKey}
                  </span>
                  <span className="text-sm font-medium text-foreground truncate">
                    {issue.title}
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground flex items-center gap-2 flex-wrap">
                  {issue.author && <span>{issue.author.displayName || issue.author.login}</span>}
                  {issue.assignees.length > 0 && (
                    <span>
                      • Assigned: {issue.assignees.map((a) => a.displayName || a.login).join(", ")}
                    </span>
                  )}
                </div>
              </div>
              {issue.labels.length > 0 && (
                <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
                  {issue.labels.slice(0, 3).map((l) => (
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
