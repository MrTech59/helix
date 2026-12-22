import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { PullRequestSummary } from "../../types";
import * as api from "../../api";
import {
  CreatePullRequestModal,
  classifyPrTriage,
  comparePrSummaries,
  formatForkBranchLabel,
  getPrBlockers,
  isPrStale,
  matchesPrQueue,
  needsMyAction,
} from "./prUi";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return {
    ...actual,
    getProjectGitBranches: vi.fn().mockResolvedValue({
      currentBranch: "feat/gitlab",
      defaultBranch: "main",
      branches: ["feat/gitlab", "main"],
    }),
    generatePrDraft: vi.fn(),
    createPullRequest: vi.fn(),
  };
});

function makePr(overrides: Partial<PullRequestSummary> = {}): PullRequestSummary {
  return {
    provider: "github",
    number: 1,
    title: "Test PR",
    url: "https://github.com/toolsmith-dev/helix/pull/1",
    state: "open",
    isDraft: false,
    headBranch: "feat/test",
    baseBranch: "main",
    author: { login: "alice" },
    labels: [],
    createdAt: "2026-12-18T10:00:00Z",
    updatedAt: "2026-12-20T10:00:00Z",
    ...overrides,
  };
}

describe("prUi triage, blockers, queues, and sorting", () => {
  it("classifies PR triage buckets accurately across all lifecycle states", () => {
    expect(classifyPrTriage(makePr({ state: "merged" }))).toBe("merged");
    expect(classifyPrTriage(makePr({ state: "closed" }))).toBe("closed");
    expect(classifyPrTriage(makePr({ isDraft: true }))).toBe("draft");
    expect(
      classifyPrTriage(makePr({ isDraft: true, isReviewRequested: true })),
    ).toBe("action_required");
    expect(classifyPrTriage(makePr({ checksState: "failing" }))).toBe("action_required");
    expect(classifyPrTriage(makePr({ mergeable: false }))).toBe("action_required");
    expect(classifyPrTriage(makePr({ mergeStateStatus: "blocked" }))).toBe("action_required");
    expect(classifyPrTriage(makePr({ unresolvedThreadCount: 2 }))).toBe("action_required");
    expect(
      classifyPrTriage(
        makePr({
          reviewDecision: "approved",
          checksState: "passing",
          mergeable: true,
          mergeStateStatus: "clean",
          unresolvedThreadCount: 0,
        }),
      ),
    ).toBe("ready_to_merge");
    expect(
      classifyPrTriage(
        makePr({
          reviewDecision: "approved",
          mergeStateStatus: "behind",
        }),
      ),
    ).toBe("in_review");
    expect(classifyPrTriage(makePr({ reviewDecision: "pending" }))).toBe("in_review");
  });

  it("emits multi-signal blockers simultaneously without dropping Conflicts or CI failing on a Draft PR (Helix PR #5)", () => {
    const pr5 = makePr({
      number: 5,
      isDraft: true,
      mergeable: false,
      mergeStateStatus: "dirty",
      checksState: "failing",
      checksPassingCount: 2,
      checksFailingCount: 1,
      checksPendingCount: 1,
      unresolvedThreadCount: 3,
      reviewDecision: "pending",
    });

    const labels = getPrBlockers(pr5).map((b) => b.label);
    expect(labels).toContain("Draft");
    expect(labels).toContain("Conflicts");
    expect(labels).toContain("CI failing (1/4)");
    expect(labels).toContain("3 unresolved");
  });

  it("evaluates smart queues and needsMyAction with viewer flags and fallback", () => {
    const reviewRequested = makePr({
      isReviewRequested: true,
      isAuthoredByViewer: false,
    });
    const myFailingPr = makePr({
      isReviewRequested: false,
      isAuthoredByViewer: true,
      checksState: "failing",
    });
    const otherFailingPr = makePr({
      isReviewRequested: false,
      isAuthoredByViewer: false,
      checksState: "failing",
    });
    const readyPr = makePr({
      isReviewRequested: false,
      isAuthoredByViewer: true,
      reviewDecision: "approved",
      checksState: "passing",
      mergeStateStatus: "clean",
    });
    const restFallbackFailing = makePr({
      isReviewRequested: null,
      isAuthoredByViewer: null,
      checksState: "failing",
    });

    expect(needsMyAction(reviewRequested)).toBe(true);
    expect(needsMyAction(myFailingPr)).toBe(true);
    expect(needsMyAction(otherFailingPr)).toBe(false);
    expect(needsMyAction(readyPr)).toBe(false);
    expect(needsMyAction(restFallbackFailing)).toBe(true);

    expect(matchesPrQueue(reviewRequested, "to_review")).toBe(true);
    expect(matchesPrQueue(myFailingPr, "my_prs")).toBe(true);
    expect(matchesPrQueue(readyPr, "ready_to_merge")).toBe(true);
    expect(matchesPrQueue(makePr({ state: "merged" }), "merged")).toBe(true);
  });

  it("sorts PRs by triage priority, smallest diff, oldest/stale, and most discussed", () => {
    const small = makePr({
      number: 1,
      additions: 10,
      deletions: 5,
      commentCount: 1,
      updatedAt: "2026-12-20T12:00:00Z",
      reviewDecision: "pending",
    });
    const huge = makePr({
      number: 2,
      additions: 5000,
      deletions: 200,
      commentCount: 12,
      unresolvedThreadCount: 3,
      updatedAt: "2026-12-01T12:00:00Z",
      isReviewRequested: true,
    });

    expect(comparePrSummaries(huge, small, "triage")).toBeLessThan(0);
    expect(comparePrSummaries(small, huge, "smallest_diff")).toBeLessThan(0);
    expect(comparePrSummaries(huge, small, "oldest")).toBeLessThan(0);
    expect(comparePrSummaries(huge, small, "most_discussed")).toBeLessThan(0);
  });

  it("detects stale open PRs (>7 days) and formats fork branch labels", () => {
    const now = Date.parse("2026-12-21T00:00:00Z");
    expect(isPrStale(makePr({ updatedAt: "2026-12-10T00:00:00Z" }), now)).toBe(true);
    expect(isPrStale(makePr({ updatedAt: "2026-12-19T00:00:00Z" }), now)).toBe(false);
    expect(
      isPrStale(makePr({ state: "merged", updatedAt: "2026-12-01T00:00:00Z" }), now),
    ).toBe(false);

    expect(
      formatForkBranchLabel("fix/memory", "FreeWilly435/helix", "toolsmith-dev/helix"),
    ).toBe("FreeWilly435:fix/memory");
    expect(
      formatForkBranchLabel("feat/ui", "toolsmith-dev/helix", "toolsmith-dev/helix"),
    ).toBe("feat/ui");
  });

  it("does not misclassify ADO policy-blocked or unstable PRs as merge conflicts", () => {
    const adoPolicyBlocked = makePr({
      provider: "azure_devops",
      number: 79,
      url: "https://dev.azure.com/timmysoft/Test%20Helix%20Integrations/_git/Test%20Helix%20Integrations/pullrequest/79",
      mergeable: false,
      mergeStateStatus: "blocked",
      isAuthoredByViewer: true,
      isReviewRequested: false,
    });
    const labels = getPrBlockers(adoPolicyBlocked).map((b) => b.label);
    expect(labels).toContain("Blocked");
    expect(labels).not.toContain("Conflicts");
    expect(classifyPrTriage(adoPolicyBlocked)).toBe("action_required");

    const adoUnstable = makePr({
      provider: "azure_devops",
      mergeable: false,
      mergeStateStatus: "unstable",
    });
    expect(getPrBlockers(adoUnstable).map((b) => b.label)).not.toContain("Conflicts");

    const adoConflicts = makePr({
      provider: "azure_devops",
      mergeable: false,
      mergeStateStatus: "dirty",
    });
    expect(getPrBlockers(adoConflicts).map((b) => b.label)).toContain("Conflicts");
  });

  it("generates PR title and description in CreatePullRequestModal with one click", async () => {
    vi.mocked(api.generatePrDraft).mockResolvedValue({
      title: "feat(gitlab): add GitLab MR and Issues support",
      body: "## Summary\n- Add GitLab provider\n\n## Testing\n- Added mock API tests",
      agentId: "agent-1",
    });

    render(
      <CreatePullRequestModal
        projects={[{ id: "proj-1", name: "Helix", defaultBranch: "main" }]}
        initialProjectId="proj-1"
        onClose={vi.fn()}
        onCreated={vi.fn()}
      />,
    );

    const genBtn = await screen.findByRole("button", {
      name: /Generate PR Title & Description/i,
    });
    await waitFor(() => expect(genBtn).not.toBeDisabled());

    fireEvent.click(genBtn);

    await waitFor(() => {
      expect(api.generatePrDraft).toHaveBeenCalledWith({
        projectId: "proj-1",
        headBranch: "feat/gitlab",
        baseBranch: "main",
      });
    });

    expect(
      (screen.getByPlaceholderText("Concise summary of your changes") as HTMLInputElement).value,
    ).toBe("feat(gitlab): add GitLab MR and Issues support");
    expect(
      (screen.getByPlaceholderText(/What changed, why, and how to test/i) as HTMLTextAreaElement)
        .value,
    ).toContain("## Summary");
  });
});
