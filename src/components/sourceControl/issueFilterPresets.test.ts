import { describe, expect, it } from "vitest";
import {
  DEFAULT_ISSUE_FILTER_STATE,
  clearIssueFilters,
  hasActiveIssueFilters,
  issueFiltersEqual,
  projectIssueViewScope,
  sanitizeIssueFilterState,
  summarizeIssueFilterState,
} from "./issueFilterPresets";
import {
  classifyIssueTriage,
  compareIssueSummaries,
  formatIssueDraftPrompt,
  matchesIssueFacets,
  matchesIssueQueue,
} from "./issueUi";
import type { IssueSummary } from "../../types";

function makeIssue(overrides: Partial<IssueSummary> = {}): IssueSummary {
  return {
    provider: "github",
    key: "42",
    displayKey: "#42",
    title: "Fix login redirect",
    url: "https://github.com/acme/app/issues/42",
    state: "open",
    stateCategory: "open",
    workItemType: null,
    author: { login: "alice", displayName: "Alice" },
    assignees: [],
    labels: [{ name: "bug", color: "d73a4a" }],
    commentCount: 2,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-03T00:00:00Z",
    isAssignedToViewer: false,
    isAuthoredByViewer: false,
    linkedSessionCount: 0,
    ...overrides,
  };
}

describe("issueFilterPresets", () => {
  it("sanitizes invalid fields and drops unknown project IDs", () => {
    const sanitized = sanitizeIssueFilterState(
      {
        queue: "invalid_queue" as never,
        stateFilter: "closed",
        projectFilter: "deleted-proj",
        providerFilter: "github",
        assigneeFilter: "  me  ",
        sortMode: "most_discussed",
        groupMode: "project",
        density: "compact",
      },
      ["proj-1", "proj-2"],
    );

    expect(sanitized.queue).toBe("all_open");
    expect(sanitized.stateFilter).toBe("closed");
    expect(sanitized.projectFilter).toBe("all");
    expect(sanitized.providerFilter).toBe("github");
    expect(sanitized.assigneeFilter).toBe("me");
    expect(sanitized.sortMode).toBe("most_discussed");
    expect(sanitized.groupMode).toBe("project");
    expect(sanitized.density).toBe("compact");
  });

  it("clears active filters while preserving layout preferences", () => {
    const cleared = clearIssueFilters({
      ...DEFAULT_ISSUE_FILTER_STATE,
      queue: "assigned_to_me",
      projectFilter: "proj-1",
      search: "timeout",
      sortMode: "oldest",
      groupMode: "assignee",
      density: "compact",
    });

    expect(cleared.queue).toBe("all_open");
    expect(cleared.projectFilter).toBe("all");
    expect(cleared.search).toBe("");
    expect(cleared.sortMode).toBe("oldest");
    expect(cleared.groupMode).toBe("assignee");
    expect(cleared.density).toBe("compact");
    expect(hasActiveIssueFilters(cleared, "inbox")).toBe(false);
  });

  it("compares equality respecting view mode and builds summaries", () => {
    const a = { ...DEFAULT_ISSUE_FILTER_STATE, projectFilter: "proj-1" };
    const b = { ...DEFAULT_ISSUE_FILTER_STATE, projectFilter: "proj-2" };
    expect(issueFiltersEqual(a, b, "inbox")).toBe(false);
    expect(issueFiltersEqual(a, b, "project")).toBe(true);
    expect(projectIssueViewScope("proj-1")).toBe("project:proj-1");

    const summary = summarizeIssueFilterState(
      {
        ...DEFAULT_ISSUE_FILTER_STATE,
        queue: "assigned_to_me",
        projectFilter: "proj-1",
        assigneeFilter: "me",
        search: "crash",
      },
      "inbox",
      { "proj-1": "Payments" },
    );
    expect(summary).toContain("Queue: Assigned to Me");
    expect(summary).toContain("Project: Payments");
    expect(summary).toContain("Assignee: Me");
    expect(summary).toContain('Search: "crash"');
  });
});

describe("issueUi triage & filtering", () => {
  it("matches all 5 Smart Triage Queues accurately", () => {
    const assigned = makeIssue({
      isAssignedToViewer: true,
      assignees: [{ login: "me" }],
    });
    const unassigned = makeIssue({ assignees: [] });
    const inProgress = makeIssue({
      state: "Active",
      stateCategory: "in_progress",
      assignees: [{ login: "bob" }],
    });
    const closed = makeIssue({ state: "closed", stateCategory: "closed" });

    expect(matchesIssueQueue(assigned, "assigned_to_me")).toBe(true);
    expect(matchesIssueQueue(unassigned, "assigned_to_me")).toBe(false);
    expect(matchesIssueQueue(unassigned, "unassigned")).toBe(true);
    expect(matchesIssueQueue(inProgress, "in_progress")).toBe(true);
    expect(matchesIssueQueue(assigned, "all_open")).toBe(true);
    expect(matchesIssueQueue(closed, "all_open")).toBe(false);
    expect(matchesIssueQueue(closed, "closed")).toBe(true);

    expect(classifyIssueTriage(assigned)).toBe("assigned_to_me");
    expect(classifyIssueTriage(inProgress)).toBe("in_progress");
    expect(classifyIssueTriage(unassigned)).toBe("unassigned");
    expect(classifyIssueTriage(closed)).toBe("closed");
  });

  it("filters by facets and sorts by triage and discussion count", () => {
    const bug = makeIssue({
      key: "1",
      commentCount: 1,
      isAssignedToViewer: true,
      assignees: [{ login: "me" }],
      labels: [{ name: "bug" }],
      workItemType: "Bug",
    });
    const story = makeIssue({
      key: "2",
      commentCount: 9,
      assignees: [],
      labels: [{ name: "feature" }],
      workItemType: "User Story",
    });

    expect(
      matchesIssueFacets(bug, {
        ...DEFAULT_ISSUE_FILTER_STATE,
        labelFilter: "bug",
        typeFilter: "Bug",
        assigneeFilter: "me",
      }),
    ).toBe(true);
    expect(
      matchesIssueFacets(story, {
        ...DEFAULT_ISSUE_FILTER_STATE,
        labelFilter: "bug",
      }),
    ).toBe(false);

    expect(compareIssueSummaries(bug, story, "triage")).toBeLessThan(0);
    expect(compareIssueSummaries(bug, story, "most_discussed")).toBeGreaterThan(
      0,
    );
  });

  it("formats a clean pre-filled composer draft prompt", () => {
    const draft = formatIssueDraftPrompt(
      makeIssue({ displayKey: "AB#101", title: "Timeout in worker", workItemType: "Bug" }),
      "Steps to reproduce...",
    );
    expect(draft).toContain("AB#101: Timeout in worker");
    expect(draft).toContain("Steps to reproduce...");
  });
});
