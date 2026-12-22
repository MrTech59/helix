import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Clock,
  FilterX,
  GitPullRequest,
  Link2,
  List,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Rows2,
  Search,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import type {
  PrFilterPreset,
  PrFilterState,
  ProjectSourceControl,
  PullRequestSummary,
} from "../../types";
import {
  createPrFilterPreset,
  deletePrFilterPreset,
  getPrViewState,
  listPrFilterPresets,
  listPullRequests,
  savePrViewState,
  updatePrFilterPreset,
} from "../../api";
import { formatRelativeTime } from "../ProjectSidebar";
import SearchableConfigSelect from "../SearchableConfigSelect";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Input } from "../ui/input";
import { cn } from "../../lib/utils";
import PrFilterPresetsMenu from "./PrFilterPresetsMenu";
import {
  DEFAULT_PR_FILTER_STATE,
  clearPrFilters,
  hasActivePrFilters,
  projectPrViewScope,
  sanitizePrFilterState,
} from "./prFilterPresets";
import PullRequestDetailView, {
  providerDisplayLabel,
} from "./PullRequestDetailView";
import RateLimitIndicator from "./RateLimitIndicator";
import {
  CreatePullRequestModal,
  LinkRepositoryModal,
  PrChecksSummaryBadge,
  PrDiffStat,
  PrLabelPill,
  PrStateIcon,
  actionCueClass,
  comparePrSummaries,
  formatForkBranchLabel,
  getPrBlockers,
  isPrStale,
  matchesPrQueue,
  type PrQueueId,
  type PrSortMode,
} from "./prUi";

interface PullRequestsPanelProps {
  projectId: string;
  projectName?: string;
  projectWorkingDir?: string;
  binding: ProjectSourceControl | null;
  onBindingUpdated?: (binding: ProjectSourceControl) => void;
  onOpenSettings?: () => void;
  onSessionCreated?: (sessionId: string) => void;
  onOpenPullRequestTab?: (pr: PullRequestSummary) => void;
}

type CiFilter = "all" | "failing" | "pending" | "passing";
type ReviewFilter = "all" | "approved" | "changes_requested" | "pending";
type DensityMode = "comfortable" | "compact";

function looksLikeUnlinkedError(msg: string | null): boolean {
  if (!msg) return false;
  return /not configured|no source control|no repository|not linked|no github or azure devops|could not detect/i.test(
    msg,
  );
}

export default function PullRequestsPanel({
  projectId,
  projectName,
  projectWorkingDir,
  binding,
  onBindingUpdated,
  onOpenSettings,
  onSessionCreated,
  onOpenPullRequestTab,
}: PullRequestsPanelProps) {
  const [localBinding, setLocalBinding] = useState<ProjectSourceControl | null>(binding);
  useEffect(() => {
    setLocalBinding(binding);
  }, [binding]);

  const [items, setItems] = useState<PullRequestSummary[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rateLimitTick, setRateLimitTick] = useState(0);

  const [queue, setQueue] = useState<PrQueueId>(DEFAULT_PR_FILTER_STATE.queue);
  const [stateFilter, setStateFilter] = useState<"open" | "merged" | "closed" | "all">(
    DEFAULT_PR_FILTER_STATE.stateFilter,
  );
  const [ciFilter, setCiFilter] = useState<CiFilter>(DEFAULT_PR_FILTER_STATE.ciFilter);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>(
    DEFAULT_PR_FILTER_STATE.reviewFilter,
  );
  const [sortMode, setSortMode] = useState<PrSortMode>(DEFAULT_PR_FILTER_STATE.sortMode);
  const [density, setDensity] = useState<DensityMode>(DEFAULT_PR_FILTER_STATE.density);
  const [search, setSearch] = useState(DEFAULT_PR_FILTER_STATE.search);

  // Persisted view state & saved presets (scoped per project)
  const scopeKey = projectPrViewScope(projectId);
  const [hydratedScopeKey, setHydratedScopeKey] = useState<string | null>(null);
  const preferencesLoaded = hydratedScopeKey === scopeKey;
  const [presets, setPresets] = useState<PrFilterPreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const lastSavedSnapshotRef = useRef<string | null>(null);
  const pendingSaveRef = useRef<{
    scopeKey: string;
    filters: PrFilterState;
    activePresetId: string | null;
  } | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const currentFilterState = useMemo<PrFilterState>(
    () => ({
      ...DEFAULT_PR_FILTER_STATE,
      queue,
      stateFilter,
      ciFilter,
      reviewFilter,
      search,
      sortMode,
      density,
    }),
    [queue, stateFilter, ciFilter, reviewFilter, search, sortMode, density],
  );

  const flushPendingSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;
    lastSavedSnapshotRef.current = JSON.stringify(pending);
    void savePrViewState(
      pending.scopeKey,
      pending.filters,
      pending.activePresetId,
    ).catch(() => {});
  }, []);

  const applyProjectFilterState = useCallback((next: PrFilterState) => {
    setQueue(next.queue);
    setStateFilter(next.stateFilter);
    setCiFilter(next.ciFilter);
    setReviewFilter(next.reviewFilter);
    setSearch(next.search);
    setSortMode(next.sortMode);
    setDensity(next.density);
  }, []);

  // Hydrate remembered view state & presets on mount and whenever projectId changes
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [viewState, loadedPresets] = await Promise.all([
        getPrViewState(scopeKey).catch(() => null),
        listPrFilterPresets().catch(() => [] as PrFilterPreset[]),
      ]);
      if (cancelled) return;

      const hydratedFilters = viewState
        ? sanitizePrFilterState(viewState.filters)
        : { ...DEFAULT_PR_FILTER_STATE };
      const projectScopedFilters: PrFilterState = {
        ...DEFAULT_PR_FILTER_STATE,
        queue: hydratedFilters.queue,
        stateFilter: hydratedFilters.stateFilter,
        ciFilter: hydratedFilters.ciFilter,
        reviewFilter: hydratedFilters.reviewFilter,
        search: hydratedFilters.search,
        sortMode: hydratedFilters.sortMode,
        density: hydratedFilters.density,
      };
      const hydratedActivePresetId =
        viewState?.activePresetId &&
        loadedPresets.some((p) => p.id === viewState.activePresetId)
          ? viewState.activePresetId
          : null;

      setPresets(loadedPresets);
      applyProjectFilterState(projectScopedFilters);
      setActivePresetId(hydratedActivePresetId);
      lastSavedSnapshotRef.current = JSON.stringify({
        scopeKey,
        filters: projectScopedFilters,
        activePresetId: hydratedActivePresetId,
      });
      setHydratedScopeKey(scopeKey);
    })();
    return () => {
      cancelled = true;
    };
  }, [scopeKey, applyProjectFilterState]);

  // Debounced auto-save (~300ms) for remembered filters & layout
  useEffect(() => {
    if (!preferencesLoaded) return;
    const payload = {
      scopeKey,
      filters: currentFilterState,
      activePresetId,
    };
    const serialized = JSON.stringify(payload);
    if (serialized === lastSavedSnapshotRef.current) {
      if (saveTimerRef.current !== null) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      pendingSaveRef.current = null;
      return;
    }

    pendingSaveRef.current = payload;
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = setTimeout(() => {
      flushPendingSave();
    }, 300);
  }, [preferencesLoaded, scopeKey, currentFilterState, activePresetId, flushPendingSave]);

  // Flush any pending debounced save on unmount or project switch
  useEffect(() => {
    return () => {
      flushPendingSave();
    };
  }, [scopeKey, flushPendingSave]);

  // Fallback inline selected PR detail (when onOpenPullRequestTab is not provided)
  const [selectedNumber, setSelectedNumber] = useState<number | null>(null);

  // Portaled modals (z-[60] < z-[100])
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showLinkModal, setShowLinkModal] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const loadList = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const filter = {
        state: stateFilter,
        involvement: "all" as const,
        limit: 30,
        page: 1,
      };
      const page = forceRefresh
        ? await listPullRequests(projectId, filter, true)
        : await listPullRequests(projectId, filter);
      setItems(page.items);
      setHasMore(page.hasMore);
      setNextCursor(page.nextCursor ?? null);
      setTotalCount(page.totalCount ?? null);
      setCurrentPage(1);
    } catch (err) {
      setError(String(err));
      setItems([]);
      setHasMore(false);
      setNextCursor(null);
      setTotalCount(null);
    } finally {
      setLoading(false);
      setRateLimitTick((t) => t + 1);
    }
  }, [projectId, stateFilter]);

  useEffect(() => {
    if (!preferencesLoaded) return;
    void loadList();
  }, [preferencesLoaded, loadList]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const nextPage = currentPage + 1;
      const page = await listPullRequests(projectId, {
        state: stateFilter,
        involvement: "all",
        limit: 30,
        page: nextPage,
        cursor: nextCursor ?? undefined,
      });
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.number));
        const merged = [...prev];
        for (const pr of page.items) {
          if (!seen.has(pr.number)) {
            seen.add(pr.number);
            merged.push(pr);
          }
        }
        return merged;
      });
      setHasMore(page.hasMore);
      setNextCursor(page.nextCursor ?? null);
      setTotalCount(page.totalCount ?? totalCount);
      setCurrentPage(nextPage);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoadingMore(false);
    }
  };

  const facetFilteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((pr) => {
      if (ciFilter !== "all" && pr.checksState !== ciFilter) return false;
      if (reviewFilter !== "all") {
        if (reviewFilter === "pending") {
          if (pr.reviewDecision === "approved" || pr.reviewDecision === "changes_requested") {
            return false;
          }
        } else if (pr.reviewDecision !== reviewFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        pr.title.toLowerCase().includes(q) ||
        `#${pr.number}`.includes(q) ||
        String(pr.number) === q ||
        pr.headBranch.toLowerCase().includes(q) ||
        pr.baseBranch.toLowerCase().includes(q) ||
        (pr.author?.displayName?.toLowerCase().includes(q) ?? false) ||
        (pr.author?.login.toLowerCase().includes(q) ?? false) ||
        pr.labels.some((l) => l.name.toLowerCase().includes(q))
      );
    });
  }, [items, search, ciFilter, reviewFilter]);

  const queueCounts = useMemo(() => {
    let needsAction = 0;
    let toReview = 0;
    let myPrs = 0;
    let readyToMerge = 0;
    let merged = 0;
    for (const pr of facetFilteredItems) {
      if (matchesPrQueue(pr, "needs_action")) needsAction++;
      if (matchesPrQueue(pr, "to_review")) toReview++;
      if (matchesPrQueue(pr, "my_prs")) myPrs++;
      if (matchesPrQueue(pr, "ready_to_merge")) readyToMerge++;
      if (matchesPrQueue(pr, "merged")) merged++;
    }
    return {
      all: facetFilteredItems.length,
      needs_action: needsAction,
      to_review: toReview,
      my_prs: myPrs,
      ready_to_merge: readyToMerge,
      merged,
    };
  }, [facetFilteredItems]);

  const visibleItems = useMemo(() => {
    const queued =
      queue === "all"
        ? facetFilteredItems
        : facetFilteredItems.filter((pr) => matchesPrQueue(pr, queue));
    return [...queued].sort((a, b) => comparePrSummaries(a, b, sortMode));
  }, [facetFilteredItems, queue, sortMode]);

  const handleSelectQueue = (nextQueue: PrQueueId) => {
    setQueue(nextQueue);
    if (nextQueue === "merged") {
      if (stateFilter !== "merged" && stateFilter !== "all") {
        setStateFilter("merged");
      }
    } else if (stateFilter === "merged" || stateFilter === "closed") {
      setStateFilter("open");
    }
  };

  const hasAnyFilter = hasActivePrFilters(currentFilterState, "project");

  const resetFilters = () => {
    const cleared = clearPrFilters(currentFilterState);
    applyProjectFilterState(cleared);
    setActivePresetId(null);
  };

  const handleApplyPreset = (preset: PrFilterPreset) => {
    const sanitized = sanitizePrFilterState(preset.filters);
    applyProjectFilterState(sanitized);
    setActivePresetId(preset.id);
  };

  const handleCreatePreset = async (name: string, filters: PrFilterState) => {
    const created = await createPrFilterPreset(name, filters);
    setPresets((prev) =>
      [...prev.filter((p) => p.id !== created.id), created].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
      ),
    );
    setActivePresetId(created.id);
    return created;
  };

  const handleUpdatePreset = async (
    id: string,
    name: string,
    filters: PrFilterState,
  ) => {
    const updated = await updatePrFilterPreset(id, name, filters);
    setPresets((prev) =>
      prev
        .map((p) => (p.id === updated.id ? updated : p))
        .sort((a, b) =>
          a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
        ),
    );
    return updated;
  };

  const handleDeletePreset = async (id: string) => {
    await deletePrFilterPreset(id);
    setPresets((prev) => prev.filter((p) => p.id !== id));
    setActivePresetId((cur) => (cur === id ? null : cur));
  };

  const handleSelectPr = (pr: PullRequestSummary) => {
    if (onOpenPullRequestTab) {
      onOpenPullRequestTab(pr);
    } else {
      setSelectedNumber(pr.number);
    }
  };

  if (selectedNumber !== null) {
    return (
      <PullRequestDetailView
        projectId={projectId}
        projectName={projectName}
        repoPath={localBinding?.repoPath}
        prNumber={selectedNumber}
        onBack={() => setSelectedNumber(null)}
        onOpenInTab={onOpenPullRequestTab}
        onSessionCreated={onSessionCreated}
        onPrUpdated={() => void loadList()}
      />
    );
  }

  const showUnlinkedOnboarding = !localBinding && looksLikeUnlinkedError(error) && items.length === 0;

  const queueTabs: Array<{
    id: PrQueueId;
    label: string;
    count: number | null;
    badgeTone?: string;
  }> = [
    {
      id: "needs_action",
      label: "Needs Action",
      count: stateFilter === "merged" || stateFilter === "closed" ? null : queueCounts.needs_action,
      badgeTone:
        queueCounts.needs_action > 0
          ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30"
          : undefined,
    },
    {
      id: "to_review",
      label: "To Review",
      count: stateFilter === "merged" || stateFilter === "closed" ? null : queueCounts.to_review,
    },
    {
      id: "my_prs",
      label: "My PRs",
      count: stateFilter === "merged" || stateFilter === "closed" ? null : queueCounts.my_prs,
    },
    {
      id: "ready_to_merge",
      label: "Ready to Merge",
      count:
        stateFilter === "merged" || stateFilter === "closed"
          ? null
          : queueCounts.ready_to_merge,
      badgeTone:
        queueCounts.ready_to_merge > 0
          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
          : undefined,
    },
    {
      id: "all",
      label: stateFilter === "open" ? "All Open" : stateFilter === "closed" ? "Closed" : "All",
      count: queueCounts.all,
    },
    {
      id: "merged",
      label: "Merged (Done)",
      count: stateFilter === "merged" || stateFilter === "all" ? queueCounts.merged : null,
      badgeTone:
        queue === "merged"
          ? "bg-violet-500/15 text-violet-700 dark:text-violet-400 border-violet-500/30"
          : undefined,
    },
  ];

  return (
    <div className="space-y-3.5">
      {/* Repository Binding & Primary Actions Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card/40 px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          {localBinding ? (
            <>
              <Badge variant="secondary" className="text-[10px] font-medium">
                {providerDisplayLabel(localBinding.provider)}
              </Badge>
              <span className="font-mono text-xs text-foreground truncate max-w-[260px]">
                {localBinding.repoPath}
              </span>
              {localBinding.defaultBranch && (
                <span className="text-[11px] text-muted-foreground font-mono">
                  ({localBinding.defaultBranch})
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowLinkModal(true)}
                aria-label="Edit linked repository"
                title="Edit linked repository"
                className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
              >
                <Pencil className="h-3 w-3" />
                <span>Edit</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setShowLinkModal(true)}
              className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Link Repository</span>
            </button>
          )}
          {totalCount != null && (
            <Badge variant="outline" className="text-[10px] tabular-nums">
              {totalCount} total
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() =>
              setDensity((d) => (d === "comfortable" ? "compact" : "comfortable"))
            }
            aria-label={
              density === "comfortable"
                ? "Switch to compact density"
                : "Switch to comfortable density"
            }
            title={
              density === "comfortable"
                ? "Compact row density"
                : "Comfortable row density"
            }
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
          >
            {density === "comfortable" ? (
              <List className="h-3.5 w-3.5" />
            ) : (
              <Rows2 className="h-3.5 w-3.5" />
            )}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadList(true)}
            disabled={loading}
            aria-label="Refresh pull requests"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => setShowCreateModal(true)}
            disabled={showUnlinkedOnboarding}
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            New PR
          </Button>
        </div>
      </div>

      {/* Onboarding state when project has no linked repository */}
      <RateLimitIndicator
        provider={localBinding?.provider}
        host={localBinding?.host}
        refreshKey={rateLimitTick}
        onOpenSettings={onOpenSettings}
      />

      {showUnlinkedOnboarding ? (
        <div className="rounded-xl border border-dashed border-border bg-card/30 p-8 text-center space-y-3">
          <Link2 className="h-7 w-7 mx-auto text-primary/70" />
          <div className="space-y-1">
            <div className="text-sm font-semibold text-foreground">
              Link a repository to view Pull Requests
            </div>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              Connect <span className="font-medium text-foreground">{projectName || "this project"}</span>{" "}
              to GitHub or Azure DevOps by auto-detecting its Git remote or entering the repository
              path manually.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
            <Button type="button" size="sm" onClick={() => setShowLinkModal(true)}>
              <Link2 className="h-3.5 w-3.5 mr-1" />
              Link Repository
            </Button>
            {onOpenSettings && (
              <Button type="button" variant="outline" size="sm" onClick={onOpenSettings}>
                <Settings className="h-3.5 w-3.5 mr-1" />
                Configure Auth Settings
              </Button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Smart Triage Queue Tabs */}
          <div
            role="tablist"
            aria-label="Project pull request triage queues"
            className="flex items-center gap-1 flex-wrap"
          >
            {queueTabs.map((tab) => {
              const active = queue === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectQueue(tab.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors",
                    active
                      ? "border-primary/50 bg-primary/12 text-foreground font-medium"
                      : "border-transparent bg-muted/40 text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.count !== null && (
                    <span
                      className={cn(
                        "rounded-full border px-1.5 py-0 text-[10px] font-mono tabular-nums leading-4",
                        tab.badgeTone
                          ? tab.badgeTone
                          : active
                            ? "border-primary/30 bg-primary/10 text-primary"
                            : "border-border/70 bg-background/60 text-muted-foreground",
                      )}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Search & Multi-Facet Filter Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2" />
              <Input
                ref={searchInputRef}
                aria-label="Filter pull requests"
                placeholder="Search title, #number, branch, author, label…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-8 pl-8 pr-7 text-xs"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearch("")}
                  className="absolute right-2 top-2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="w-28">
              <SearchableConfigSelect
                ariaLabel="PR state filter"
                optionName="State"
                value={stateFilter}
                onChange={(val) => {
                  const next = val as "open" | "merged" | "closed" | "all";
                  setStateFilter(next);
                  if (next === "merged") setQueue("merged");
                  else if (queue === "merged") setQueue("all");
                }}
                variant="compact"
                triggerClassName="h-8 text-xs"
                choices={[
                  { value: "open", name: "Open" },
                  { value: "merged", name: "Merged" },
                  { value: "closed", name: "Closed" },
                  { value: "all", name: "All states" },
                ]}
              />
            </div>

            <div className="w-28">
              <SearchableConfigSelect
                ariaLabel="PR CI status filter"
                optionName="CI Status"
                value={ciFilter}
                onChange={(val) => setCiFilter(val as CiFilter)}
                variant="compact"
                triggerClassName="h-8 text-xs"
                choices={[
                  { value: "all", name: "All CI" },
                  { value: "failing", name: "CI failing" },
                  { value: "pending", name: "CI pending" },
                  { value: "passing", name: "CI passing" },
                ]}
              />
            </div>

            <div className="w-36">
              <SearchableConfigSelect
                ariaLabel="PR review filter"
                optionName="Review"
                value={reviewFilter}
                onChange={(val) => setReviewFilter(val as ReviewFilter)}
                variant="compact"
                triggerClassName="h-8 text-xs"
                choices={[
                  { value: "all", name: "All reviews" },
                  { value: "approved", name: "Approved" },
                  { value: "changes_requested", name: "Changes requested" },
                  { value: "pending", name: "Needs review" },
                ]}
              />
            </div>

            <div className="w-36">
              <SearchableConfigSelect
                ariaLabel="PR sort order"
                optionName="Sort"
                value={sortMode}
                onChange={(val) => setSortMode(val as PrSortMode)}
                variant="compact"
                triggerClassName="h-8 text-xs"
                choices={[
                  { value: "triage", name: "Triage priority" },
                  { value: "updated", name: "Recently updated" },
                  { value: "newest", name: "Newest created" },
                  { value: "oldest", name: "Oldest / Stale" },
                  { value: "smallest_diff", name: "Smallest diff" },
                  { value: "most_discussed", name: "Most discussed" },
                ]}
              />
            </div>

            <PrFilterPresetsMenu
              mode="project"
              presets={presets}
              activePresetId={activePresetId}
              currentFilters={currentFilterState}
              disabled={!preferencesLoaded}
              onApplyPreset={handleApplyPreset}
              onCreatePreset={handleCreatePreset}
              onUpdatePreset={handleUpdatePreset}
              onDeletePreset={handleDeletePreset}
            />

            <Button
              type="button"
              variant={hasAnyFilter ? "outline" : "ghost"}
              size="sm"
              disabled={!hasAnyFilter}
              onClick={resetFilters}
              className={cn(
                "h-8 text-xs px-2.5 gap-1.5",
                hasAnyFilter
                  ? "border-amber-500/40 bg-amber-500/10 text-foreground hover:bg-amber-500/20"
                  : "text-muted-foreground",
              )}
            >
              <FilterX className="h-3.5 w-3.5" />
              <span>Clear filters</span>
            </Button>
          </div>

          {error && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive space-y-2">
              <div>{error}</div>
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowLinkModal(true)}
                >
                  <Link2 className="h-3.5 w-3.5 mr-1" />
                  Edit Repository Link
                </Button>
                {onOpenSettings && (
                  <Button type="button" variant="outline" size="sm" onClick={onOpenSettings}>
                    Open Source Control Settings
                  </Button>
                )}
              </div>
            </div>
          )}

          {(!preferencesLoaded || loading) && items.length === 0 ? (
            <div className="flex items-center gap-2 py-8 justify-center text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading pull requests…
            </div>
          ) : visibleItems.length === 0 && !error ? (
            <div className="rounded-xl border border-dashed border-border bg-card/20 p-8 text-center text-xs text-muted-foreground space-y-2.5">
              <GitPullRequest className="h-6 w-6 mx-auto opacity-50" />
              <div className="text-foreground font-medium">
                {queue === "needs_action"
                  ? "Nothing needs your immediate action in this repository."
                  : "No pull requests match the current filter."}
              </div>
              {hasAnyFilter && (
                <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                  <FilterX className="h-3.5 w-3.5 mr-1" />
                  Clear filters
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="divide-y divide-border/60 rounded-xl border border-border bg-card/40 overflow-hidden">
                {visibleItems.map((pr) => {
                  const blockers = getPrBlockers(pr);
                  const stale = isPrStale(pr);
                  const updated = formatRelativeTime(pr.updatedAt);
                  const sessionCount = pr.linkedSessionCount ?? 0;
                  const isCompact = density === "compact";

                  return (
                    <button
                      key={pr.number}
                      type="button"
                      onClick={() => handleSelectPr(pr)}
                      className={cn(
                        "w-full text-left hover:bg-muted/40 transition-colors flex items-start justify-between gap-3",
                        isCompact ? "px-3 py-2" : "px-3.5 py-3",
                      )}
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <PrStateIcon
                          state={pr.state}
                          isDraft={pr.isDraft}
                          className="h-4 w-4 mt-0.5"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs text-muted-foreground">
                              #{pr.number}
                            </span>
                            <span
                              className={cn(
                                "font-medium text-foreground truncate",
                                isCompact ? "text-xs" : "text-sm",
                              )}
                            >
                              {pr.title}
                            </span>
                            {pr.isAuthoredByViewer && (
                              <Badge
                                variant="outline"
                                className="text-[9px] px-1.5 py-0 border-primary/30 text-primary"
                              >
                                Yours
                              </Badge>
                            )}
                          </div>

                          {/* Multi-signal status pills */}
                          {(blockers.length > 0 || stale || sessionCount > 0) && (
                            <div className="flex items-center gap-1 flex-wrap">
                              {blockers.slice(0, 4).map((cue) => (
                                <span
                                  key={cue.key ?? cue.label}
                                  title={cue.title}
                                  className={cn(
                                    "inline-flex items-center rounded-full border px-1.5 py-0 text-[10px] font-medium leading-4",
                                    actionCueClass(cue.tone),
                                  )}
                                >
                                  {cue.label}
                                </span>
                              ))}
                              {stale && (
                                <span
                                  title="Open with no updates for more than 7 days"
                                  className="inline-flex items-center gap-0.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-1.5 py-0 text-[10px] font-medium text-amber-700 dark:text-amber-400 leading-4"
                                >
                                  <Clock className="h-2.5 w-2.5" />
                                  Stale
                                </span>
                              )}
                              {sessionCount > 0 && (
                                <span
                                  title={`${sessionCount} linked Helix agent ${sessionCount === 1 ? "session" : "sessions"}`}
                                  className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary/10 px-1.5 py-0 text-[10px] font-medium text-primary leading-4"
                                >
                                  <Sparkles className="h-2.5 w-2.5" />
                                  {sessionCount} {sessionCount === 1 ? "session" : "sessions"}
                                </span>
                              )}
                            </div>
                          )}

                          <div className="text-[11px] text-muted-foreground flex items-center gap-2 flex-wrap">
                            <span className="font-mono truncate max-w-[240px]">
                              {formatForkBranchLabel(
                                pr.headBranch,
                                pr.headRepoFullName,
                                localBinding?.repoPath,
                              )}{" "}
                              → {pr.baseBranch}
                            </span>
                            {pr.author && (
                              <span>• {pr.author.displayName || pr.author.login}</span>
                            )}
                            {updated && <span className="tabular-nums">• {updated}</span>}
                            <PrChecksSummaryBadge pr={pr} />
                            <PrDiffStat
                              additions={pr.additions}
                              deletions={pr.deletions}
                              changedFiles={pr.changedFiles}
                            />
                            {(pr.commentCount ?? 0) > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] tabular-nums">
                                <MessageSquare className="h-2.5 w-2.5" />
                                {pr.commentCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {!isCompact && pr.labels.length > 0 && (
                        <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end max-w-[180px]">
                          {pr.labels.slice(0, 3).map((l) => (
                            <PrLabelPill key={l.name} label={l} />
                          ))}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {hasMore && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-border/80 bg-card/30 px-3.5 py-2 text-xs">
                  <span className="text-muted-foreground">
                    Showing {items.length}
                    {totalCount != null ? ` of ${totalCount}` : ""} pull requests
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMore()}
                    className="h-7 text-xs"
                  >
                    {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />}
                    Load more
                  </Button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Modals (portaled z-[60] < z-[100]) */}
      {showCreateModal && (
        <CreatePullRequestModal
          projects={[
            {
              id: projectId,
              name: projectName || "Project",
              defaultBranch: localBinding?.defaultBranch,
            },
          ]}
          initialProjectId={projectId}
          onClose={() => setShowCreateModal(false)}
          onCreated={(_pid, created) => {
            setShowCreateModal(false);
            void loadList();
            handleSelectPr(created);
          }}
        />
      )}

      {showLinkModal && (
        <LinkRepositoryModal
          project={{
            id: projectId,
            name: projectName || "Project",
            working_dir: projectWorkingDir || "",
          }}
          existingBinding={localBinding}
          onClose={() => setShowLinkModal(false)}
          onSaved={(saved) => {
            setLocalBinding(saved);
            onBindingUpdated?.(saved);
            setShowLinkModal(false);
            void loadList();
          }}
        />
      )}
    </div>
  );
}
