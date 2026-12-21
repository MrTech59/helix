import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import PullRequestDetailView from "./PullRequestDetailView";
import * as api from "../../api";
import type { PullRequestDetail } from "../../types";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return {
    ...actual,
    getPullRequest: vi.fn(),
    getPullRequestDiff: vi.fn(),
    listSessionsForPullRequest: vi.fn(),
    resolvePullRequestThread: vi.fn(),
    setPullRequestDraft: vi.fn(),
    checkoutPullRequestSession: vi.fn(),
  };
});

function makeDetail(overrides: Partial<PullRequestDetail> = {}): PullRequestDetail {
  return {
    summary: {
      provider: "github",
      number: 5,
      title: "Feat/voice live controller",
      url: "https://github.com/toolsmith-dev/helix/pull/5",
      state: "open",
      isDraft: true,
      headBranch: "feat/voice",
      baseBranch: "main",
      author: { login: "jodendaal" },
      labels: [],
      checksState: "failing",
      reviewDecision: "pending",
      mergeable: false,
      mergeStateStatus: "dirty",
      unresolvedThreadCount: 1,
      createdAt: "2026-12-19T00:00:00Z",
      updatedAt: "2026-12-20T00:00:00Z",
    },
    body: "Voice controller work",
    mergeable: false,
    mergeStateStatus: "dirty",
    unresolvedThreadCount: 1,
    headSha: "deadbeef",
    reviewers: [{ actor: { login: "reviewer1" }, status: "pending" }],
    checks: [
      { name: "Frontend", status: "passing" },
      { name: "Rust (ubuntu-24.04)", status: "failing" },
    ],
    comments: [
      {
        id: "c1",
        threadId: "t-open",
        threadNodeId: "PRRT_open_node",
        author: { login: "reviewer1" },
        body: "Please handle empty audio buffer",
        filePath: "src/voice.ts",
        line: 42,
        isResolved: false,
        createdAt: "2026-12-20T01:00:00Z",
        updatedAt: "2026-12-20T01:00:00Z",
      },
      {
        id: "c2",
        threadId: "t-done",
        threadNodeId: "PRRT_done_node",
        author: { login: "reviewer1" },
        body: "Nit: rename variable",
        filePath: "src/voice.ts",
        line: 10,
        isResolved: true,
        createdAt: "2026-12-19T23:00:00Z",
        updatedAt: "2026-12-19T23:00:00Z",
      },
    ],
    capabilities: {
      create: true,
      comment: true,
      review: true,
      merge: true,
      diff: true,
      checks: true,
      draft: true,
      resolveThreads: true,
    },
    ...overrides,
  };
}

describe("PullRequestDetailView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listSessionsForPullRequest).mockResolvedValue([]);
    vi.mocked(api.resolvePullRequestThread).mockResolvedValue();
    vi.mocked(api.getPullRequestDiff).mockResolvedValue([
      {
        path: "src/voice.ts",
        status: "modified",
        added: 12,
        removed: 3,
        diff: "@@ -1,2 +1,3 @@\n-old\n+new",
      },
    ]);
  });

  it("renders Done vs To-Do readiness checklist, collapses resolved threads, filters unresolved, and resolves threads", async () => {
    vi.mocked(api.getPullRequest).mockResolvedValue(makeDetail());

    render(
      <PullRequestDetailView
        projectId="proj-1"
        projectName="Helix"
        repoPath="toolsmith-dev/helix"
        prNumber={5}
      />,
    );

    // Readiness banner shows 5 items to do (Draft + Review + CI + Threads + Conflicts)
    expect(await screen.findByText("5 items to do before merge")).toBeInTheDocument();
    expect(screen.getByText("0 / 5 done")).toBeInTheDocument();
    expect(screen.getByText(/1 unresolved review thread/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Resolve in Worktree Session/i })).toBeInTheDocument();

    // Open thread visible, resolved thread collapsed by default
    expect(screen.getByText("Please handle empty audio buffer")).toBeInTheDocument();
    expect(screen.queryByText("Nit: rename variable")).not.toBeInTheDocument();

    // Expanding resolved thread shows its comment
    fireEvent.click(screen.getByRole("button", { name: /Show \(1\)/i }));
    expect(screen.getByText("Nit: rename variable")).toBeInTheDocument();

    // Filtering to Unresolved hides the resolved thread
    fireEvent.click(screen.getByRole("button", { name: /Unresolved \(1\)/i }));
    expect(screen.getByText("Please handle empty audio buffer")).toBeInTheDocument();
    expect(screen.queryByText("Nit: rename variable")).not.toBeInTheDocument();

    // Clicking Resolve calls resolvePullRequestThread with GraphQL threadNodeId
    fireEvent.click(screen.getByRole("button", { name: /^Resolve$/i }));
    await waitFor(() => {
      expect(api.resolvePullRequestThread).toHaveBeenCalledWith(
        "proj-1",
        5,
        "PRRT_open_node",
        true,
      );
    });
  });

  it("highlights Ready to merge when all 5 readiness checks pass and prioritizes Open Linked Session", async () => {
    const onSessionCreated = vi.fn();
    vi.mocked(api.listSessionsForPullRequest).mockResolvedValue([
      {
        id: "sess-1",
        project_id: "proj-1",
        title: "PR #5 voice fix",
        agent_connection_id: null,
        acp_session_id: null,
        created_at: "",
        updated_at: "",
      },
    ]);
    vi.mocked(api.getPullRequest).mockResolvedValue(
      makeDetail({
        summary: {
          ...makeDetail().summary,
          isDraft: false,
          reviewDecision: "approved",
          checksState: "passing",
          mergeable: true,
          mergeStateStatus: "clean",
          unresolvedThreadCount: 0,
        },
        mergeable: true,
        mergeStateStatus: "clean",
        unresolvedThreadCount: 0,
        checks: [{ name: "CI", status: "passing" }],
        comments: [],
      }),
    );

    render(
      <PullRequestDetailView
        projectId="proj-1"
        prNumber={5}
        onSessionCreated={onSessionCreated}
      />,
    );

    expect(await screen.findByText("Ready to merge")).toBeInTheDocument();
    expect(screen.getByText("5 / 5 done")).toBeInTheDocument();

    // Primary button opens existing linked session; secondary creates a new worktree session
    const openLinkedBtn = screen.getByRole("button", { name: /Open Linked Session/i });
    expect(openLinkedBtn).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /New Worktree Session/i }),
    ).toBeInTheDocument();

    fireEvent.click(openLinkedBtn);
    expect(onSessionCreated).toHaveBeenCalledWith("sess-1");
  });

  it("wires DiffReviewPanel with per-file comment badges and Viewed tracking in Files Changed tab", async () => {
    vi.mocked(api.getPullRequest).mockResolvedValue(makeDetail());

    render(<PullRequestDetailView projectId="proj-1" prNumber={5} />);
    await screen.findByText("Feat/voice live controller");

    fireEvent.click(screen.getByRole("button", { name: /Files Changed/i }));
    expect(await screen.findByText("Viewed 0 / 1")).toBeInTheDocument();
    expect(screen.getByText("1 open")).toBeInTheDocument();
  });
});
