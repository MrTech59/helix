import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  GitPullRequest,
  Loader2,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import type {
  ProjectSourceControl,
  PullRequestSummary,
} from "../../types";
import {
  createPullRequest,
  getProjectGitBranches,
  listPullRequests,
} from "../../api";
import SearchableConfigSelect from "../SearchableConfigSelect";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import PullRequestDetailView, { prStateBadgeClass } from "./PullRequestDetailView";

interface PullRequestsPanelProps {
  projectId: string;
  projectName?: string;
  binding: ProjectSourceControl | null;
  onOpenSettings?: () => void;
  onSessionCreated?: (sessionId: string) => void;
  onOpenPullRequestTab?: (pr: PullRequestSummary) => void;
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
  projectName,
  binding,
  onOpenSettings,
  onSessionCreated,
  onOpenPullRequestTab,
}: PullRequestsPanelProps) {
  const [items, setItems] = useState<PullRequestSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stateFilter, setStateFilter] = useState<"open" | "merged" | "closed" | "all">("open");
  const [involvement, setInvolvement] = useState<"all" | "authored" | "review_requested">("all");
  const [search, setSearch] = useState("");

  // Fallback inline selected PR detail (when onOpenPullRequestTab is not provided)
  const [selectedNumber, setSelectedNumber] = useState<number | null>(null);

  // Create PR form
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

  const handleSelectPr = (pr: PullRequestSummary) => {
    if (onOpenPullRequestTab) {
      onOpenPullRequestTab(pr);
    } else {
      setSelectedNumber(pr.number);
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
      if (onOpenPullRequestTab) {
        onOpenPullRequestTab(created);
      } else {
        setSelectedNumber(created.number);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setCreating(false);
    }
  };

  if (selectedNumber !== null) {
    return (
      <PullRequestDetailView
        projectId={projectId}
        projectName={projectName}
        repoPath={binding?.repoPath}
        prNumber={selectedNumber}
        onBack={() => setSelectedNumber(null)}
        onOpenInTab={onOpenPullRequestTab}
        onSessionCreated={onSessionCreated}
        onPrUpdated={() => void loadList()}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="w-28">
            <SearchableConfigSelect
              ariaLabel="PR state filter"
              optionName="State"
              value={stateFilter}
              onChange={(val) =>
                setStateFilter(val as "open" | "merged" | "closed" | "all")
              }
              variant="compact"
              triggerClassName="h-8 text-xs"
              choices={[
                { value: "open", name: "Open" },
                { value: "merged", name: "Merged" },
                { value: "closed", name: "Closed" },
                { value: "all", name: "All" },
              ]}
            />
          </div>
          <div className="w-36">
            <SearchableConfigSelect
              ariaLabel="PR involvement filter"
              optionName="Involvement"
              value={involvement}
              onChange={(val) =>
                setInvolvement(val as "all" | "authored" | "review_requested")
              }
              variant="compact"
              triggerClassName="h-8 text-xs"
              choices={[
                { value: "all", name: "Everyone" },
                { value: "authored", name: "Created by me" },
                { value: "review_requested", name: "Review requested" },
              ]}
            />
          </div>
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
              onClick={() => handleSelectPr(pr)}
              className="w-full text-left px-3.5 py-3 hover:bg-muted/40 transition-colors flex items-start justify-between gap-3"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className={prStateBadgeClass(pr.state, pr.isDraft)}>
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
