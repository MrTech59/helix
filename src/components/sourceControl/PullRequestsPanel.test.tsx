import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import PullRequestsPanel from "./PullRequestsPanel";
import * as api from "../../api";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return {
    ...actual,
    listPullRequests: vi.fn(),
    getPullRequest: vi.fn(),
    getPullRequestDiff: vi.fn(),
    getProjectGitBranches: vi.fn(),
    createPullRequest: vi.fn(),
    commentPullRequest: vi.fn(),
    reviewPullRequest: vi.fn(),
    mergePullRequest: vi.fn(),
    checkoutPullRequestSession: vi.fn(),
  };
});

const SAMPLE_CAPS = {
  create: true,
  comment: true,
  review: true,
  merge: true,
  diff: true,
  checks: true,
  draft: true,
};

describe("PullRequestsPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listPullRequests).mockResolvedValue({
      items: [
        {
          provider: "github",
          number: 42,
          title: "Add GitHub & ADO integration",
          url: "https://github.com/acme/app/pull/42",
          state: "open",
          isDraft: false,
          headBranch: "feat/sc",
          baseBranch: "main",
          author: { login: "octocat" },
          labels: [{ name: "feature" }],
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-02T00:00:00Z",
        },
      ],
      hasMore: false,
      capabilities: SAMPLE_CAPS,
    });
    vi.mocked(api.getPullRequest).mockResolvedValue({
      summary: {
        provider: "github",
        number: 42,
        title: "Add GitHub & ADO integration",
        url: "https://github.com/acme/app/pull/42",
        state: "open",
        isDraft: false,
        headBranch: "feat/sc",
        baseBranch: "main",
        author: { login: "octocat" },
        labels: [],
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-02T00:00:00Z",
      },
      body: "Full PR description",
      reviewers: [{ actor: { login: "bob" }, status: "approved" }],
      checks: [{ name: "CI", status: "passing" }],
      comments: [],
      capabilities: SAMPLE_CAPS,
    });
    vi.mocked(api.reviewPullRequest).mockResolvedValue();
    vi.mocked(api.getProjectGitBranches).mockResolvedValue({
      currentBranch: "feat/my-branch",
      defaultBranch: "main",
      branches: ["feat/my-branch", "main", "release/v1"],
    });
  });

  it("lists pull requests, opens detail, and submits approval", async () => {
    render(<PullRequestsPanel projectId="proj-1" binding={null} />);

    expect(await screen.findByText("Add GitHub & ADO integration")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Add GitHub & ADO integration"));

    expect(await screen.findByText("Full PR description")).toBeInTheDocument();
    expect(screen.getByText("CI")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Approve/i }));
    await waitFor(() => {
      expect(api.reviewPullRequest).toHaveBeenCalledWith("proj-1", 42, "approve", null);
    });
  });

  it("defaults new PR source branch to current local branch and lets user pick or type branches", async () => {
    render(<PullRequestsPanel projectId="proj-1" binding={null} />);
    await screen.findByText("Add GitHub & ADO integration");

    fireEvent.click(screen.getByRole("button", { name: /New PR/i }));

    const sourceInput = (await screen.findByLabelText("Source branch")) as HTMLInputElement;
    await waitFor(() => {
      expect(sourceInput.value).toBe("feat/my-branch");
    });

    // Open dropdown and select another branch
    fireEvent.focus(sourceInput);
    const option = await screen.findByRole("option", { name: /release\/v1/i });
    fireEvent.mouseDown(option);
    expect(sourceInput.value).toBe("release/v1");

    // Still allows typing an arbitrary custom branch name
    fireEvent.change(sourceInput, { target: { value: "custom/typed-branch" } });
    expect(sourceInput.value).toBe("custom/typed-branch");
  });

  it("renders markdown in PR descriptions and comments and strips HTML comments", async () => {
    vi.mocked(api.getPullRequest).mockResolvedValueOnce({
      summary: {
        provider: "github",
        number: 42,
        title: "Add GitHub & ADO integration",
        url: "https://github.com/acme/app/pull/42",
        state: "open",
        isDraft: false,
        headBranch: "feat/sc",
        baseBranch: "main",
        author: { login: "octocat" },
        labels: [],
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-02T00:00:00Z",
      },
      body: "<!-- Template guidance -->\n\n## Problem\n\n- [ ] `npm test`\n- [x] `cargo test`",
      reviewers: [],
      checks: [],
      comments: [
        {
          id: "c1",
          author: { login: "reviewer" },
          body: "### Review\n\nLooks **great**!",
          createdAt: "2026-01-02T01:00:00Z",
          updatedAt: "2026-01-02T01:00:00Z",
        },
      ],
      capabilities: SAMPLE_CAPS,
    });

    render(<PullRequestsPanel projectId="proj-1" binding={null} />);
    fireEvent.click(await screen.findByText("Add GitHub & ADO integration"));

    expect(await screen.findByRole("heading", { level: 2, name: "Problem" })).toBeInTheDocument();
    expect(screen.queryByText(/Template guidance/)).not.toBeInTheDocument();
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes.length).toBe(2);
    expect((checkboxes[0] as HTMLInputElement).checked).toBe(false);
    expect((checkboxes[1] as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole("heading", { level: 3, name: "Review" })).toBeInTheDocument();
  });

  it("delegates PR click to onOpenPullRequestTab when provided", async () => {
    const onOpenPullRequestTab = vi.fn();
    render(
      <PullRequestsPanel
        projectId="proj-1"
        binding={null}
        onOpenPullRequestTab={onOpenPullRequestTab}
      />,
    );

    fireEvent.click(await screen.findByText("Add GitHub & ADO integration"));
    expect(onOpenPullRequestTab).toHaveBeenCalledWith(
      expect.objectContaining({ number: 42, title: "Add GitHub & ADO integration" }),
    );
  });
});
