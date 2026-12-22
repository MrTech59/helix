import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import PullRequestsPanel from "./PullRequestsPanel";
import * as api from "../../api";
import type { PrFilterPreset, PrViewState } from "../../types";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return {
    ...actual,
    listPullRequests: vi.fn(),
    getPullRequest: vi.fn(),
    getPullRequestDiff: vi.fn(),
    getProjectGitBranches: vi.fn(),
    listSessionsForPullRequest: vi.fn(),
    createPullRequest: vi.fn(),
    commentPullRequest: vi.fn(),
    reviewPullRequest: vi.fn(),
    mergePullRequest: vi.fn(),
    checkoutPullRequestSession: vi.fn(),
    detectProjectSourceControl: vi.fn(),
    updateProjectSourceControl: vi.fn(),
    getPrViewState: vi.fn(),
    savePrViewState: vi.fn(),
    listPrFilterPresets: vi.fn(),
    createPrFilterPreset: vi.fn(),
    updatePrFilterPreset: vi.fn(),
    deletePrFilterPreset: vi.fn(),
    listSourceControlRateLimits: vi.fn(),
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
  resolveThreads: true,
};

describe("PullRequestsPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listSourceControlRateLimits).mockResolvedValue([]);
    vi.mocked(api.getPrViewState).mockResolvedValue(null);
    vi.mocked(api.listPrFilterPresets).mockResolvedValue([]);
    vi.mocked(api.savePrViewState).mockImplementation(
      async (scopeKey, filters, activePresetId = null): Promise<PrViewState> => ({
        scopeKey,
        filters,
        activePresetId,
        updatedAt: "2026-01-02T00:00:00Z",
      }),
    );
    vi.mocked(api.listSessionsForPullRequest).mockResolvedValue([]);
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
          linkedSessionCount: 1,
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

  it("lists pull requests with linked session badge, opens detail, and submits approval", async () => {
    render(<PullRequestsPanel projectId="proj-1" binding={null} />);

    expect(await screen.findByText("Add GitHub & ADO integration")).toBeInTheDocument();
    expect(screen.getByText("1 session")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Add GitHub & ADO integration"));

    expect(await screen.findByText("Full PR description")).toBeInTheDocument();
    expect(screen.getByText("CI")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Approve/i }));
    await waitFor(() => {
      expect(api.reviewPullRequest).toHaveBeenCalledWith("proj-1", 42, "approve", null);
    });
  });

  it("opens portaled CreatePullRequestModal with current branch defaulted and branch combobox", async () => {
    render(<PullRequestsPanel projectId="proj-1" binding={null} />);
    await screen.findByText("Add GitHub & ADO integration");

    fireEvent.click(screen.getByRole("button", { name: /New PR/i }));
    expect(screen.getByRole("dialog", { name: /Create Pull Request/i })).toBeInTheDocument();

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

  it("shows welcoming Link Repository onboarding when project is unlinked and lets user link via modal", async () => {
    const onBindingUpdated = vi.fn();
    vi.mocked(api.listPullRequests)
      .mockRejectedValueOnce(new Error("No source control repository configured for this project"))
      .mockResolvedValueOnce({
        items: [],
        hasMore: false,
        capabilities: SAMPLE_CAPS,
      });
    vi.mocked(api.updateProjectSourceControl).mockResolvedValue({
      projectId: "proj-1",
      provider: "github",
      host: "github.com",
      repoPath: "toolsmith-dev/helix",
      issueScope: "toolsmith-dev/helix",
      defaultBranch: "main",
      autoDetected: false,
      enabled: true,
      updatedAt: "",
    });

    render(
      <PullRequestsPanel
        projectId="proj-1"
        projectName="Helix"
        projectWorkingDir="C:/dev/helix"
        binding={null}
        onBindingUpdated={onBindingUpdated}
      />,
    );

    expect(
      await screen.findByText(/Link a repository to view Pull Requests/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: /Link Repository/i })[0]);
    expect(
      screen.getByRole("dialog", { name: /Link repository for Helix/i }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Repository path"), {
      target: { value: "toolsmith-dev/helix" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Repository/i }));

    await waitFor(() => {
      expect(onBindingUpdated).toHaveBeenCalledWith(
        expect.objectContaining({ repoPath: "toolsmith-dev/helix" }),
      );
    });
    expect(await screen.findByText("toolsmith-dev/helix")).toBeInTheDocument();
  });

  it("supports Load more cursor pagination", async () => {
    vi.mocked(api.listPullRequests)
      .mockResolvedValueOnce({
        items: [
          {
            provider: "github",
            number: 10,
            title: "First Page PR",
            url: "https://github.com/acme/app/pull/10",
            state: "open",
            isDraft: false,
            headBranch: "feat/1",
            baseBranch: "main",
            labels: [],
            createdAt: "2026-01-01T00:00:00Z",
            updatedAt: "2026-01-02T00:00:00Z",
          },
        ],
        hasMore: true,
        nextCursor: "cur-2",
        totalCount: 2,
        capabilities: SAMPLE_CAPS,
      })
      .mockResolvedValueOnce({
        items: [
          {
            provider: "github",
            number: 9,
            title: "Second Page PR",
            url: "https://github.com/acme/app/pull/9",
            state: "open",
            isDraft: false,
            headBranch: "feat/2",
            baseBranch: "main",
            labels: [],
            createdAt: "2026-01-01T00:00:00Z",
            updatedAt: "2026-01-01T12:00:00Z",
          },
        ],
        hasMore: false,
        nextCursor: null,
        totalCount: 2,
        capabilities: SAMPLE_CAPS,
      });

    render(<PullRequestsPanel projectId="proj-1" binding={null} />);
    expect(await screen.findByText("First Page PR")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Load more/i }));
    await waitFor(() => {
      expect(api.listPullRequests).toHaveBeenLastCalledWith(
        "proj-1",
        expect.objectContaining({ cursor: "cur-2", page: 2 }),
      );
    });
    expect(await screen.findByText("Second Page PR")).toBeInTheDocument();
  });

  it("hydrates per-project view state before fetching PRs, flushes pending save on projectId switch, and re-hydrates new project", async () => {
    let resolveProj1!: (value: PrViewState | null) => void;
    const proj1Promise = new Promise<PrViewState | null>((resolve) => {
      resolveProj1 = resolve;
    });

    vi.mocked(api.getPrViewState).mockImplementation((scopeKey) => {
      if (scopeKey === "project:proj-1") return proj1Promise;
      if (scopeKey === "project:proj-2") {
        return Promise.resolve({
          scopeKey: "project:proj-2",
          activePresetId: null,
          updatedAt: "2026-01-02T00:00:00Z",
          filters: {
            queue: "all",
            stateFilter: "closed",
            projectFilter: "all",
            providerFilter: "all",
            ciFilter: "all",
            reviewFilter: "all",
            authorFilter: "all",
            labelFilter: "all",
            search: "proj2-query",
            sortMode: "oldest",
            groupMode: "triage",
            density: "compact",
          },
        });
      }
      return Promise.resolve(null);
    });

    const { rerender } = render(<PullRequestsPanel projectId="proj-1" binding={null} />);

    // Must wait for preferences before fetching PRs
    expect(api.getPrViewState).toHaveBeenCalledWith("project:proj-1");
    expect(api.listPullRequests).not.toHaveBeenCalled();

    resolveProj1({
      scopeKey: "project:proj-1",
      activePresetId: null,
      updatedAt: "2026-01-02T00:00:00Z",
      filters: {
        queue: "all",
        stateFilter: "merged",
        projectFilter: "all",
        providerFilter: "all",
        ciFilter: "all",
        reviewFilter: "all",
        authorFilter: "all",
        labelFilter: "all",
        search: "",
        sortMode: "newest",
        groupMode: "triage",
        density: "comfortable",
      },
    });

    await waitFor(() => {
      expect(api.listPullRequests).toHaveBeenCalledTimes(1);
      expect(api.listPullRequests).toHaveBeenCalledWith(
        "proj-1",
        expect.objectContaining({ state: "merged" }),
      );
    });

    // Make a filter change on proj-1 and switch to proj-2 before debounce fires
    fireEvent.change(screen.getByLabelText("Filter pull requests"), {
      target: { value: "unsaved-proj1" },
    });
    expect(api.savePrViewState).not.toHaveBeenCalled();

    rerender(<PullRequestsPanel projectId="proj-2" binding={null} />);

    // Pending save for proj-1 flushes immediately on scope change
    expect(api.savePrViewState).toHaveBeenCalledWith(
      "project:proj-1",
      expect.objectContaining({ search: "unsaved-proj1" }),
      null,
    );

    // proj-2 hydrates its own saved state before fetching
    await waitFor(() => {
      expect(api.listPullRequests).toHaveBeenLastCalledWith(
        "proj-2",
        expect.objectContaining({ state: "closed" }),
      );
    });
    expect((screen.getByLabelText("Filter pull requests") as HTMLInputElement).value).toBe(
      "proj2-query",
    );
    expect(screen.getByLabelText("PR sort order")).toHaveTextContent("Oldest / Stale");
  });

  it("debounces auto-save and flushes pending save on unmount", async () => {
    const { unmount } = render(<PullRequestsPanel projectId="proj-1" binding={null} />);
    await screen.findByText("Add GitHub & ADO integration");

    expect(api.savePrViewState).not.toHaveBeenCalled();

    const searchInput = screen.getByLabelText("Filter pull requests");
    fireEvent.change(searchInput, { target: { value: "feature" } });
    expect(api.savePrViewState).not.toHaveBeenCalled();

    await waitFor(
      () => {
        expect(api.savePrViewState).toHaveBeenCalledWith(
          "project:proj-1",
          expect.objectContaining({ search: "feature" }),
          null,
        );
      },
      { timeout: 1500 },
    );

    vi.mocked(api.savePrViewState).mockClear();

    fireEvent.change(searchInput, { target: { value: "flush-me" } });
    unmount();

    expect(api.savePrViewState).toHaveBeenCalledWith(
      "project:proj-1",
      expect.objectContaining({ search: "flush-me" }),
      null,
    );
  });

  it("Clear filters resets filters and active preset while preserving sortMode and density, and supports Presets in project mode", async () => {
    const preset: PrFilterPreset = {
      id: "preset-proj",
      name: "Compact Feature Review",
      filters: {
        queue: "all",
        stateFilter: "all",
        projectFilter: "some-other-project",
        providerFilter: "azure_devops",
        ciFilter: "all",
        reviewFilter: "all",
        authorFilter: "someone",
        labelFilter: "bug",
        search: "GitHub",
        sortMode: "smallest_diff",
        groupMode: "author",
        density: "compact",
      },
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };

    vi.mocked(api.listPrFilterPresets).mockResolvedValue([preset]);
    vi.mocked(api.createPrFilterPreset).mockImplementation(async (name, filters) => ({
      id: "preset-created",
      name,
      filters,
      createdAt: "2026-01-02T00:00:00Z",
      updatedAt: "2026-01-02T00:00:00Z",
    }));

    render(<PullRequestsPanel projectId="proj-1" binding={null} />);
    await screen.findByText("Add GitHub & ADO integration");

    // Clear filters is initially disabled when no filters are active
    expect(screen.getByRole("button", { name: /Clear filters/i })).toBeDisabled();

    // Apply preset via Presets menu
    fireEvent.click(screen.getByRole("button", { name: /^Presets$/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Compact Feature Review/i }));

    expect((screen.getByLabelText("Filter pull requests") as HTMLInputElement).value).toBe(
      "GitHub",
    );
    expect(screen.getByLabelText("PR sort order")).toHaveTextContent("Smallest diff");
    expect(screen.getByRole("button", { name: "Switch to comfortable density" })).toBeInTheDocument();
    // Preset is not marked modified in project mode even though inbox-only fields differ
    expect(
      screen.getByRole("button", { name: "Preset Compact Feature Review" }),
    ).toBeInTheDocument();

    // Clear filters resets search/state/preset while keeping sortMode & density
    const clearBtn = screen.getByRole("button", { name: /Clear filters/i });
    expect(clearBtn).not.toBeDisabled();
    fireEvent.click(clearBtn);

    expect((screen.getByLabelText("Filter pull requests") as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("button", { name: /^Presets$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Clear filters/i })).toBeDisabled();
    expect(screen.getByLabelText("PR sort order")).toHaveTextContent("Smallest diff");
    expect(screen.getByRole("button", { name: "Switch to comfortable density" })).toBeInTheDocument();

    // Save a new preset from project view
    fireEvent.click(screen.getByRole("button", { name: /^Presets$/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Save current view/i }));
    fireEvent.change(screen.getByLabelText("Preset name"), {
      target: { value: "Smallest Compact" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Preset/i }));

    await waitFor(() => {
      expect(api.createPrFilterPreset).toHaveBeenCalledWith(
        "Smallest Compact",
        expect.objectContaining({
          sortMode: "smallest_diff",
          density: "compact",
        }),
      );
    });
    expect(
      await screen.findByRole("button", { name: /Preset Smallest Compact/i }),
    ).toBeInTheDocument();
  });

  it("passes forceRefresh: true on manual Refresh button click and displays rate-limit indicator", async () => {
    vi.mocked(api.listSourceControlRateLimits).mockResolvedValue([
      {
        provider: "github",
        host: "github.com",
        resource: "core",
        limit: 5000,
        remaining: 15,
        resetAt: null,
        isRateLimited: false,
        retryAfterSecs: null,
        updatedAt: new Date().toISOString(),
      },
    ]);

    render(
      <PullRequestsPanel
        projectId="proj-1"
        binding={{
          projectId: "proj-1",
          provider: "github",
          host: "github.com",
          repoPath: "acme/app",
          issueScope: "acme/app",
          defaultBranch: "main",
          autoDetected: true,
          enabled: true,
          updatedAt: "",
        }}
      />,
    );

    expect(await screen.findByText("Add GitHub & ADO integration")).toBeInTheDocument();
    expect(api.listPullRequests).toHaveBeenCalledWith(
      "proj-1",
      expect.objectContaining({ state: "open" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(/15\/5,000 remaining/i);

    fireEvent.click(screen.getByRole("button", { name: "Refresh pull requests" }));
    await waitFor(() => {
      expect(api.listPullRequests).toHaveBeenLastCalledWith(
        "proj-1",
        expect.objectContaining({ state: "open" }),
        true,
      );
    });
  });
});
