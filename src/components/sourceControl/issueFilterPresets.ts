import type {
  IssueFilterDensity,
  IssueFilterGroupMode,
  IssueFilterProviderValue,
  IssueFilterQueue,
  IssueFilterSortMode,
  IssueFilterState,
  IssueFilterStateValue,
} from "../../types";

export type IssueFilterViewMode = "inbox" | "project";

export const INBOX_ISSUE_VIEW_SCOPE = "inbox";

export function projectIssueViewScope(projectId: string): string {
  return `project:${projectId}`;
}

export const DEFAULT_ISSUE_FILTER_STATE: IssueFilterState = {
  queue: "all_open",
  stateFilter: "open",
  projectFilter: "all",
  providerFilter: "all",
  assigneeFilter: "all",
  authorFilter: "all",
  labelFilter: "all",
  typeFilter: "all",
  search: "",
  sortMode: "triage",
  groupMode: "triage",
  density: "comfortable",
};

const VALID_QUEUES: ReadonlySet<IssueFilterQueue> = new Set([
  "all_open",
  "assigned_to_me",
  "unassigned",
  "in_progress",
  "closed",
  "all",
]);

const VALID_STATES: ReadonlySet<IssueFilterStateValue> = new Set([
  "open",
  "in_progress",
  "closed",
  "all",
]);

const VALID_PROVIDERS: ReadonlySet<IssueFilterProviderValue> = new Set([
  "all",
  "github",
  "gitlab",
  "azure_devops",
]);

const VALID_SORT_MODES: ReadonlySet<IssueFilterSortMode> = new Set([
  "triage",
  "updated",
  "newest",
  "oldest",
  "most_discussed",
]);

const VALID_GROUP_MODES: ReadonlySet<IssueFilterGroupMode> = new Set([
  "triage",
  "flat",
  "project",
  "state",
  "assignee",
  "provider",
  "type",
]);

const VALID_DENSITIES: ReadonlySet<IssueFilterDensity> = new Set([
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

export function sanitizeIssueFilterState(
  raw: Partial<Record<keyof IssueFilterState, unknown>> | null | undefined,
  validProjectIds?: ReadonlySet<string> | readonly string[] | null,
): IssueFilterState {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_ISSUE_FILTER_STATE };
  }

  let projectFilter = pickStringFilter(
    raw.projectFilter,
    DEFAULT_ISSUE_FILTER_STATE.projectFilter,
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
    queue: pickEnum(raw.queue, VALID_QUEUES, DEFAULT_ISSUE_FILTER_STATE.queue),
    stateFilter: pickEnum(
      raw.stateFilter,
      VALID_STATES,
      DEFAULT_ISSUE_FILTER_STATE.stateFilter,
    ),
    projectFilter,
    providerFilter: pickEnum(
      raw.providerFilter,
      VALID_PROVIDERS,
      DEFAULT_ISSUE_FILTER_STATE.providerFilter,
    ),
    assigneeFilter: pickStringFilter(
      raw.assigneeFilter,
      DEFAULT_ISSUE_FILTER_STATE.assigneeFilter,
    ),
    authorFilter: pickStringFilter(
      raw.authorFilter,
      DEFAULT_ISSUE_FILTER_STATE.authorFilter,
    ),
    labelFilter: pickStringFilter(
      raw.labelFilter,
      DEFAULT_ISSUE_FILTER_STATE.labelFilter,
    ),
    typeFilter: pickStringFilter(
      raw.typeFilter,
      DEFAULT_ISSUE_FILTER_STATE.typeFilter,
    ),
    search:
      typeof raw.search === "string"
        ? raw.search
        : DEFAULT_ISSUE_FILTER_STATE.search,
    sortMode: pickEnum(
      raw.sortMode,
      VALID_SORT_MODES,
      DEFAULT_ISSUE_FILTER_STATE.sortMode,
    ),
    groupMode: pickEnum(
      raw.groupMode,
      VALID_GROUP_MODES,
      DEFAULT_ISSUE_FILTER_STATE.groupMode,
    ),
    density: pickEnum(
      raw.density,
      VALID_DENSITIES,
      DEFAULT_ISSUE_FILTER_STATE.density,
    ),
  };
}

/**
 * Resets filter, queue, state, and search fields back to defaults
 * while preserving the user's chosen layout (sortMode, groupMode, density).
 */
export function clearIssueFilters(current: IssueFilterState): IssueFilterState {
  return {
    ...DEFAULT_ISSUE_FILTER_STATE,
    sortMode: current.sortMode,
    groupMode: current.groupMode,
    density: current.density,
  };
}

/**
 * Determines whether any filter is active for the given view mode.
 * Layout preferences (sortMode, groupMode, density) do not count as active filters.
 */
export function hasActiveIssueFilters(
  state: IssueFilterState,
  mode: IssueFilterViewMode = "inbox",
): boolean {
  if (
    state.queue !== DEFAULT_ISSUE_FILTER_STATE.queue ||
    state.stateFilter !== DEFAULT_ISSUE_FILTER_STATE.stateFilter ||
    state.assigneeFilter !== DEFAULT_ISSUE_FILTER_STATE.assigneeFilter ||
    state.authorFilter !== DEFAULT_ISSUE_FILTER_STATE.authorFilter ||
    state.labelFilter !== DEFAULT_ISSUE_FILTER_STATE.labelFilter ||
    state.typeFilter !== DEFAULT_ISSUE_FILTER_STATE.typeFilter ||
    state.search.trim().length > 0
  ) {
    return true;
  }

  if (mode === "inbox") {
    return (
      state.projectFilter !== DEFAULT_ISSUE_FILTER_STATE.projectFilter ||
      state.providerFilter !== DEFAULT_ISSUE_FILTER_STATE.providerFilter
    );
  }

  return false;
}

export function issueFiltersEqual(
  a: IssueFilterState,
  b: IssueFilterState,
  mode: IssueFilterViewMode = "inbox",
): boolean {
  const sharedEqual =
    a.queue === b.queue &&
    a.stateFilter === b.stateFilter &&
    a.assigneeFilter === b.assigneeFilter &&
    a.authorFilter === b.authorFilter &&
    a.labelFilter === b.labelFilter &&
    a.typeFilter === b.typeFilter &&
    a.search === b.search &&
    a.sortMode === b.sortMode &&
    a.density === b.density;

  if (!sharedEqual) return false;
  if (mode === "project") return true;

  return (
    a.projectFilter === b.projectFilter &&
    a.providerFilter === b.providerFilter &&
    a.groupMode === b.groupMode
  );
}

const QUEUE_LABELS: Record<IssueFilterQueue, string> = {
  assigned_to_me: "Assigned to Me",
  unassigned: "Unassigned",
  in_progress: "In Progress",
  all_open: "All Open",
  closed: "Closed / Done",
  all: "All",
};

const SORT_LABELS: Record<IssueFilterSortMode, string> = {
  triage: "Triage",
  updated: "Recently updated",
  newest: "Newest",
  oldest: "Oldest",
  most_discussed: "Most discussed",
};

const GROUP_LABELS: Record<IssueFilterGroupMode, string> = {
  triage: "Triage",
  flat: "Flat",
  project: "Project",
  state: "State",
  assignee: "Assignee",
  provider: "Provider",
  type: "Type",
};

const PROVIDER_LABELS: Record<IssueFilterProviderValue, string> = {
  all: "All providers",
  github: "GitHub",
  gitlab: "GitLab",
  azure_devops: "Azure DevOps",
};

export function summarizeIssueFilterState(
  state: IssueFilterState,
  mode: IssueFilterViewMode = "inbox",
  projectNameById?: ReadonlyMap<string, string> | Record<string, string>,
): string[] {
  const parts: string[] = [];

  if (state.queue !== "all_open") {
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
  if (state.assigneeFilter !== "all") {
    const label =
      state.assigneeFilter === "me"
        ? "Me"
        : state.assigneeFilter === "unassigned"
          ? "Unassigned"
          : state.assigneeFilter;
    parts.push(`Assignee: ${label}`);
  }
  if (state.authorFilter !== "all") {
    parts.push(`Author: ${state.authorFilter}`);
  }
  if (state.labelFilter !== "all") {
    parts.push(`Label: ${state.labelFilter}`);
  }
  if (state.typeFilter !== "all") {
    parts.push(`Type: ${state.typeFilter}`);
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
