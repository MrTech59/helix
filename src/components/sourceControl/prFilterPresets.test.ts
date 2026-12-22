import { describe, expect, it } from "vitest";
import {
  DEFAULT_PR_FILTER_STATE,
  INBOX_PR_VIEW_SCOPE,
  clearPrFilters,
  hasActivePrFilters,
  prFiltersEqual,
  projectPrViewScope,
  sanitizePrFilterState,
  summarizePrFilterState,
} from "./prFilterPresets";
import type { PrFilterState } from "../../types";

describe("prFilterPresets", () => {
  it("builds canonical scope keys", () => {
    expect(INBOX_PR_VIEW_SCOPE).toBe("inbox");
    expect(projectPrViewScope("proj-123")).toBe("project:proj-123");
  });

  it("sanitizes null, undefined, and invalid enum values back to defaults", () => {
    expect(sanitizePrFilterState(null)).toEqual(DEFAULT_PR_FILTER_STATE);
    expect(sanitizePrFilterState(undefined)).toEqual(DEFAULT_PR_FILTER_STATE);

    const sanitized = sanitizePrFilterState({
      queue: "invalid_queue",
      stateFilter: "archived",
      projectFilter: "   ",
      providerFilter: "bitbucket",
      ciFilter: "broken",
      reviewFilter: "unknown",
      authorFilter: "",
      labelFilter: "  ",
      search: 42,
      sortMode: "alphabetical",
      groupMode: "priority",
      density: "ultra",
    });

    expect(sanitized).toEqual(DEFAULT_PR_FILTER_STATE);
    expect(sanitizePrFilterState({ providerFilter: "gitlab" }).providerFilter).toBe("gitlab");
  });

  it("preserves valid values and falls back deleted projectFilter to 'all'", () => {
    const raw: Partial<PrFilterState> = {
      queue: "to_review",
      stateFilter: "all",
      projectFilter: "proj-deleted",
      providerFilter: "github",
      ciFilter: "failing",
      reviewFilter: "changes_requested",
      authorFilter: "octocat",
      labelFilter: "bug",
      search: "oauth",
      sortMode: "most_discussed",
      groupMode: "project",
      density: "compact",
    };

    // Without validProjectIds, projectFilter is preserved
    expect(sanitizePrFilterState(raw).projectFilter).toBe("proj-deleted");

    // With validProjectIds Set containing another project, projectFilter falls back to "all"
    expect(
      sanitizePrFilterState(raw, new Set(["proj-1", "proj-2"])).projectFilter,
    ).toBe("all");

    // With validProjectIds array containing the project, projectFilter is kept
    expect(
      sanitizePrFilterState(raw, ["proj-1", "proj-deleted"]).projectFilter,
    ).toBe("proj-deleted");
  });

  it("clearPrFilters resets filters, queue, state, and search while preserving layout", () => {
    const active: PrFilterState = {
      queue: "needs_action",
      stateFilter: "merged",
      projectFilter: "proj-1",
      providerFilter: "azure_devops",
      ciFilter: "failing",
      reviewFilter: "approved",
      authorFilter: "alice",
      labelFilter: "urgent",
      search: "refactor",
      sortMode: "smallest_diff",
      groupMode: "author",
      density: "compact",
    };

    expect(clearPrFilters(active)).toEqual({
      ...DEFAULT_PR_FILTER_STATE,
      sortMode: "smallest_diff",
      groupMode: "author",
      density: "compact",
    });
  });

  it("hasActivePrFilters respects inbox vs project mode and ignores layout fields", () => {
    // Default state with changed layout only -> not active
    const layoutOnly: PrFilterState = {
      ...DEFAULT_PR_FILTER_STATE,
      sortMode: "newest",
      groupMode: "flat",
      density: "compact",
    };
    expect(hasActivePrFilters(layoutOnly, "inbox")).toBe(false);
    expect(hasActivePrFilters(layoutOnly, "project")).toBe(false);

    // Inbox-only filters count in inbox mode, ignored in project mode
    const inboxOnly: PrFilterState = {
      ...DEFAULT_PR_FILTER_STATE,
      projectFilter: "proj-1",
      providerFilter: "github",
      authorFilter: "alice",
      labelFilter: "security",
    };
    expect(hasActivePrFilters(inboxOnly, "inbox")).toBe(true);
    expect(hasActivePrFilters(inboxOnly, "project")).toBe(false);

    // Shared filters count in both modes
    expect(
      hasActivePrFilters({ ...DEFAULT_PR_FILTER_STATE, queue: "my_prs" }, "project"),
    ).toBe(true);
    expect(
      hasActivePrFilters({ ...DEFAULT_PR_FILTER_STATE, stateFilter: "closed" }, "project"),
    ).toBe(true);
    expect(
      hasActivePrFilters({ ...DEFAULT_PR_FILTER_STATE, ciFilter: "passing" }, "project"),
    ).toBe(true);
    expect(
      hasActivePrFilters({ ...DEFAULT_PR_FILTER_STATE, reviewFilter: "pending" }, "project"),
    ).toBe(true);
    expect(
      hasActivePrFilters({ ...DEFAULT_PR_FILTER_STATE, search: "  fix  " }, "project"),
    ).toBe(true);
    expect(
      hasActivePrFilters({ ...DEFAULT_PR_FILTER_STATE, search: "   " }, "project"),
    ).toBe(false);
  });

  it("prFiltersEqual compares inbox-only fields only in inbox mode", () => {
    const base: PrFilterState = {
      ...DEFAULT_PR_FILTER_STATE,
      queue: "to_review",
      ciFilter: "failing",
      sortMode: "updated",
      density: "compact",
    };
    const diffInboxOnly: PrFilterState = {
      ...base,
      projectFilter: "proj-2",
      providerFilter: "github",
      authorFilter: "bob",
      labelFilter: "frontend",
      groupMode: "flat",
    };

    expect(prFiltersEqual(base, diffInboxOnly, "inbox")).toBe(false);
    expect(prFiltersEqual(base, diffInboxOnly, "project")).toBe(true);

    const diffShared: PrFilterState = {
      ...base,
      density: "comfortable",
    };
    expect(prFiltersEqual(base, diffShared, "project")).toBe(false);
    expect(prFiltersEqual(base, diffShared, "inbox")).toBe(false);
  });

  it("summarizePrFilterState formats active filters and layout concisely", () => {
    const summary = summarizePrFilterState(
      {
        ...DEFAULT_PR_FILTER_STATE,
        queue: "to_review",
        projectFilter: "p1",
        ciFilter: "failing",
        search: "login",
        sortMode: "updated",
        groupMode: "project",
        density: "compact",
      },
      "inbox",
      { p1: "Helix App" },
    );

    expect(summary).toEqual([
      "Queue: To review",
      "Project: Helix App",
      "CI: failing",
      'Search: "login"',
      "Sort: Recently updated",
      "Group: Project",
      "Density: compact",
    ]);

    const projectSummary = summarizePrFilterState(
      {
        ...DEFAULT_PR_FILTER_STATE,
        projectFilter: "p1",
        groupMode: "project",
        density: "compact",
      },
      "project",
    );
    expect(projectSummary).toEqual(["Sort: Triage", "Density: compact"]);
  });
});
