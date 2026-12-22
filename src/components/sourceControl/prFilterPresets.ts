import type {
  PrFilterCiValue,
  PrFilterDensity,
  PrFilterGroupMode,
  PrFilterProviderValue,
  PrFilterQueue,
  PrFilterReviewValue,
  PrFilterSortMode,
  PrFilterState,
  PrFilterStateValue,
} from "../../types";

export type PrFilterViewMode = "inbox" | "project";

export const INBOX_PR_VIEW_SCOPE = "inbox";

export function projectPrViewScope(projectId: string): string {
  return `project:${projectId}`;
}

export const DEFAULT_PR_FILTER_STATE: PrFilterState = {
  queue: "all",
  stateFilter: "open",
  projectFilter: "all",
  providerFilter: "all",
  ciFilter: "all",
  reviewFilter: "all",
  authorFilter: "all",
  labelFilter: "all",
  search: "",
  sortMode: "triage",
  groupMode: "triage",
  density: "comfortable",
};

const VALID_QUEUES: ReadonlySet<PrFilterQueue> = new Set([
  "all",
  "needs_action",
  "to_review",
  "my_prs",
  "ready_to_merge",
  "merged",
]);

const VALID_STATES: ReadonlySet<PrFilterStateValue> = new Set([
  "open",
  "merged",
  "closed",
  "all",
]);

const VALID_PROVIDERS: ReadonlySet<PrFilterProviderValue> = new Set([
  "all",
  "github",
  "gitlab",
  "azure_devops",
]);

const VALID_CI_FILTERS: ReadonlySet<PrFilterCiValue> = new Set([
  "all",
  "failing",
  "pending",
  "passing",
]);

const VALID_REVIEW_FILTERS: ReadonlySet<PrFilterReviewValue> = new Set([
  "all",
  "approved",
  "changes_requested",
  "pending",
]);

const VALID_SORT_MODES: ReadonlySet<PrFilterSortMode> = new Set([
  "triage",
  "updated",
  "newest",
  "oldest",
  "smallest_diff",
  "most_discussed",
]);

const VALID_GROUP_MODES: ReadonlySet<PrFilterGroupMode> = new Set([
  "triage",
  "flat",
  "project",
  "author",
  "provider",
]);

const VALID_DENSITIES: ReadonlySet<PrFilterDensity> = new Set([
  "comfortable",
  "compact",
]);

function pickEnum<T extends string>(
  value: unknown,
  allowed: ReadonlySet<T>,
  fallback: T,
): T {
  return typeof value === "string" && allowed.has(value as T)
    ? (value as T)
    : fallback;
}

function pickStringFilter(value: unknown, fallback = "all"): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

export function sanitizePrFilterState(
  raw: Partial<Record<keyof PrFilterState, unknown>> | null | undefined,
  validProjectIds?: ReadonlySet<string> | readonly string[] | null,
): PrFilterState {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_PR_FILTER_STATE };
  }

  let projectFilter = pickStringFilter(
    raw.projectFilter,
    DEFAULT_PR_FILTER_STATE.projectFilter,
  );
  if (projectFilter !== "all" && validProjectIds != null) {
    const validSet =
      validProjectIds instanceof Set
        ? validProjectIds
        : new Set(validProjectIds);
    if (!validSet.has(projectFilter)) {
      projectFilter = "all";
    }
  }

  return {
    queue: pickEnum(raw.queue, VALID_QUEUES, DEFAULT_PR_FILTER_STATE.queue),
    stateFilter: pickEnum(
      raw.stateFilter,
      VALID_STATES,
      DEFAULT_PR_FILTER_STATE.stateFilter,
    ),
    projectFilter,
    providerFilter: pickEnum(
      raw.providerFilter,
      VALID_PROVIDERS,
      DEFAULT_PR_FILTER_STATE.providerFilter,
    ),
    ciFilter: pickEnum(
      raw.ciFilter,
      VALID_CI_FILTERS,
      DEFAULT_PR_FILTER_STATE.ciFilter,
    ),
    reviewFilter: pickEnum(
      raw.reviewFilter,
      VALID_REVIEW_FILTERS,
      DEFAULT_PR_FILTER_STATE.reviewFilter,
    ),
    authorFilter: pickStringFilter(
      raw.authorFilter,
      DEFAULT_PR_FILTER_STATE.authorFilter,
    ),
    labelFilter: pickStringFilter(
      raw.labelFilter,
      DEFAULT_PR_FILTER_STATE.labelFilter,
    ),
    search: typeof raw.search === "string" ? raw.search : DEFAULT_PR_FILTER_STATE.search,
    sortMode: pickEnum(
      raw.sortMode,
      VALID_SORT_MODES,
      DEFAULT_PR_FILTER_STATE.sortMode,
    ),
    groupMode: pickEnum(
      raw.groupMode,
      VALID_GROUP_MODES,
      DEFAULT_PR_FILTER_STATE.groupMode,
    ),
    density: pickEnum(
      raw.density,
      VALID_DENSITIES,
      DEFAULT_PR_FILTER_STATE.density,
    ),
  };
}

/**
 * Resets all filter, queue, state, and search fields back to canonical defaults
 * while preserving the user's chosen view layout (sortMode, groupMode, density).
 */
export function clearPrFilters(current: PrFilterState): PrFilterState {
  return {
    ...DEFAULT_PR_FILTER_STATE,
    sortMode: current.sortMode,
    groupMode: current.groupMode,
    density: current.density,
  };
}

/**
 * Determines whether any filter is active for the given view mode.
 * Layout preferences (sortMode, groupMode, density) do not count as active filters.
 */
export function hasActivePrFilters(
  state: PrFilterState,
  mode: PrFilterViewMode = "inbox",
): boolean {
  if (
    state.queue !== DEFAULT_PR_FILTER_STATE.queue ||
    state.stateFilter !== DEFAULT_PR_FILTER_STATE.stateFilter ||
    state.ciFilter !== DEFAULT_PR_FILTER_STATE.ciFilter ||
    state.reviewFilter !== DEFAULT_PR_FILTER_STATE.reviewFilter ||
    state.search.trim().length > 0
  ) {
    return true;
  }

  if (mode === "inbox") {
    return (
      state.projectFilter !== DEFAULT_PR_FILTER_STATE.projectFilter ||
      state.providerFilter !== DEFAULT_PR_FILTER_STATE.providerFilter ||
      state.authorFilter !== DEFAULT_PR_FILTER_STATE.authorFilter ||
      state.labelFilter !== DEFAULT_PR_FILTER_STATE.labelFilter
    );
  }

  return false;
}

/**
 * Compares two PrFilterState objects for equality within the given view mode.
 * In "project" mode, inbox-only fields (projectFilter, providerFilter,
 * authorFilter, labelFilter, groupMode) are ignored.
 */
export function prFiltersEqual(
  a: PrFilterState,
  b: PrFilterState,
  mode: PrFilterViewMode = "inbox",
): boolean {
  const sharedEqual =
    a.queue === b.queue &&
    a.stateFilter === b.stateFilter &&
    a.ciFilter === b.ciFilter &&
    a.reviewFilter === b.reviewFilter &&
    a.search === b.search &&
    a.sortMode === b.sortMode &&
    a.density === b.density;

  if (!sharedEqual) return false;
  if (mode === "project") return true;

  return (
    a.projectFilter === b.projectFilter &&
    a.providerFilter === b.providerFilter &&
    a.authorFilter === b.authorFilter &&
    a.labelFilter === b.labelFilter &&
    a.groupMode === b.groupMode
  );
}

const QUEUE_LABELS: Record<PrFilterQueue, string> = {
  all: "All",
  needs_action: "Needs action",
  to_review: "To review",
  my_prs: "My PRs",
  ready_to_merge: "Ready to merge",
  merged: "Merged",
};

const SORT_LABELS: Record<PrFilterSortMode, string> = {
  triage: "Triage",
  updated: "Recently updated",
  newest: "Newest",
  oldest: "Oldest",
  smallest_diff: "Smallest diff",
  most_discussed: "Most discussed",
};

const GROUP_LABELS: Record<PrFilterGroupMode, string> = {
  triage: "Triage",
  flat: "Flat",
  project: "Project",
  author: "Author",
  provider: "Provider",
};

const PROVIDER_LABELS: Record<PrFilterProviderValue, string> = {
  all: "All providers",
  github: "GitHub",
  gitlab: "GitLab",
  azure_devops: "Azure DevOps",
};

const REVIEW_LABELS: Record<PrFilterReviewValue, string> = {
  all: "All reviews",
  approved: "Approved",
  changes_requested: "Changes requested",
  pending: "Review pending",
};

/**
 * Produces concise human-readable summary tokens for a PrFilterState,
 * useful for previewing what will be stored in a saved preset.
 */
export function summarizePrFilterState(
  state: PrFilterState,
  mode: PrFilterViewMode = "inbox",
  projectNameById?: ReadonlyMap<string, string> | Record<string, string>,
): string[] {
  const parts: string[] = [];

  if (state.queue !== "all") {
    parts.push(`Queue: ${QUEUE_LABELS[state.queue]}`);
  }
  if (state.stateFilter !== "open") {
    parts.push(`State: ${state.stateFilter}`);
  }
  if (mode === "inbox" && state.projectFilter !== "all") {
    const projectName =
      projectNameById == null
        ? undefined
        : projectNameById instanceof Map
          ? projectNameById.get(state.projectFilter)
          : (projectNameById as Record<string, string>)[state.projectFilter];
    parts.push(`Project: ${projectName ?? state.projectFilter}`);
  }
  if (mode === "inbox" && state.providerFilter !== "all") {
    parts.push(`Provider: ${PROVIDER_LABELS[state.providerFilter]}`);
  }
  if (state.ciFilter !== "all") {
    parts.push(`CI: ${state.ciFilter}`);
  }
  if (state.reviewFilter !== "all") {
    parts.push(`Review: ${REVIEW_LABELS[state.reviewFilter]}`);
  }
  if (mode === "inbox" && state.authorFilter !== "all") {
    parts.push(`Author: ${state.authorFilter}`);
  }
  if (mode === "inbox" && state.labelFilter !== "all") {
    parts.push(`Label: ${state.labelFilter}`);
  }
  if (state.search.trim().length > 0) {
    parts.push(`Search: "${state.search.trim()}"`);
  }

  parts.push(`Sort: ${SORT_LABELS[state.sortMode]}`);
  if (mode === "inbox") {
    parts.push(`Group: ${GROUP_LABELS[state.groupMode]}`);
  }
  parts.push(`Density: ${state.density}`);

  return parts;
}
