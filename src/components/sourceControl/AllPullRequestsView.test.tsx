import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import AllPullRequestsView from "./AllPullRequestsView";
import * as api from "../../api";
import type { Project } from "../../types";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return {
    ...actual,
    listAllPullRequests: vi.fn(),
    listPullRequests: vi.fn(),
    getPullRequest: vi.fn(),
    getPullRequestDiff: vi.fn(),
    listSessionsForPullRequest: vi.fn(),
    getProjectGitBranches: vi.fn(),
    createPullRequest: vi.fn(),
    detectProjectSourceControl: vi.fn(),
    updateProjectSourceControl: vi.fn(),
  };
});

const PROJECTS: Project[] = [
  {
    id: "p-gh",
    name: "Alpha GH",
    description: "",
    instructions: "",
    working_dir: "C:/dev/alpha",
    default_agent_connection_id: null,
    default_config_options: "{}",
    permission_policy: "ask",
    created_at: "",
    updated_at: "",
  },
  {
    id: "p-ado",
    name: "Beta ADO",
    description: "",
    instructions: "",
    working_dir: "C:/dev/beta",
    default_agent_connection_id: null,
    default_config_options: "{}",
    permission_policy: "ask",
    created_at: "",
    updated_at: "",
  },
  {
    id: "p-unlinked",
    name: "Gamma Local",
    description: "",
    instructions: "",
    working_dir: "C:/dev/gamma",
    default_agent_connection_id: null,
    default_config_options: "{}",
    permission_policy: "ask",
    created_at: "",
    updated_at: "",
  },
];

describe("AllPullRequestsView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listSessionsForPullRequest).mockResolvedValue([]);
    vi.mocked(api.getProjectGitBranches).mockResolvedValue({
      currentBranch: "feat/new-pr",
      defaultBranch: "main",
      branches: ["feat/new-pr", "main"],
    });
    vi.mocked(api.listAllPullRequests).mockResolvedValue({
      configuredProjectCount: 2,
      linkedProjects: [
        {
          projectId: "p-gh",
          projectName: "Alpha GH",
          provider: "github",
          host: "github.com",
          repoPath: "acme/alpha",
          defaultBranch: "main",
          prCount: 2,
          hasMore: true,
          nextCursor: "cursor-page-2",
          totalCount: 5,
        },
        {
          projectId: "p-ado",
          projectName: "Beta ADO",
          provider: "azure_devops",
          host: "dev.azure.com",
          repoPath: "myorg/myproj/beta",
          defaultBranch: "main",
          prCount: 1,
          hasMore: false,
        },
      ],
      unlinkedProjects: [
        {
          projectId: "p-unlinked",
          projectName: "Gamma Local",
          workingDir: "C:/dev/gamma",
        },
      ],
      items: [
        {
          projectId: "p-gh",
          projectName: "Alpha GH",
          repoPath: "acme/alpha",
          host: "github.com",
          linkedSessionCount: 2,
          pr: {
            provider: "github",
            number: 12,
            title: "GitHub Feature",
            url: "https://github.com/acme/alpha/pull/12",
            state: "open",
            isDraft: false,
            headBranch: "feat/gh",
            baseBranch: "main",
            author: { login: "octocat" },
            labels: [{ name: "frontend", color: "#3b82f6" }],
            checksState: "passing",
            checksPassingCount: 4,
            checksFailingCount: 0,
            checksPendingCount: 0,
            reviewDecision: "approved",
            mergeable: true,
            mergeStateStatus: "clean",
            unresolvedThreadCount: 0,
            isAuthoredByViewer: true,
            isReviewRequested: false,
            additions: 120,
            deletions: 15,
            changedFiles: 4,
            createdAt: "2026-12-19T10:00:00Z",
            updatedAt: "2026-12-20T10:00:00Z",
          },
        },
        {
          projectId: "p-gh",
          projectName: "Alpha GH",
          repoPath: "acme/alpha",
          host: "github.com",
          pr: {
            provider: "github",
            number: 15,
            title: "Urgent Review Needed",
            url: "https://github.com/acme/alpha/pull/15",
            state: "open",
            isDraft: false,
            headBranch: "fix/urgent",
            baseBranch: "main",
            author: { login: "bob" },
            labels: [{ name: "bug", color: "#ef4444" }],
            checksState: "failing",
            checksPassingCount: 2,
            checksFailingCount: 1,
            checksPendingCount: 0,
            reviewDecision: "pending",
            mergeable: false,
            mergeStateStatus: "dirty",
            unresolvedThreadCount: 2,
            isAuthoredByViewer: false,
            isReviewRequested: true,
            createdAt: "2026-12-19T11:00:00Z",
            updatedAt: "2026-12-20T11:00:00Z",
          },
        },
        {
          projectId: "p-ado",
          projectName: "Beta ADO",
          repoPath: "myorg/myproj/beta",
          host: "dev.azure.com",
          pr: {
            provider: "azure_devops",
            number: 44,
            title: "ADO Hotfix",
            url: "https://dev.azure.com/myorg/myproj/_git/beta/pullrequest/44",
            state: "open",
            isDraft: true,
            headBranch: "fix/ado",
            baseBranch: "main",
            author: { login: "dev@corp.com", displayName: "Dev User" },
            labels: [],
            createdAt: "2026-12-20T10:00:00Z",
            updatedAt: "2026-12-20T12:00:00Z",
          },
        },
      ],
      errors: [
        {
          projectId: "p-err",
          projectName: "Broken Repo",
          provider: "github",
          repoPath: "acme/broken",
          message: "Bad credentials",
        },
      ],
    });

    vi.mocked(api.getPullRequest).mockResolvedValue({
      summary: {
        provider: "github",
        number: 12,
        title: "GitHub Feature",
        url: "https://github.com/acme/alpha/pull/12",
        state: "open",
        isDraft: false,
        headBranch: "feat/gh",
        baseBranch: "main",
        author: { login: "octocat" },
        labels: [],
        createdAt: "2026-12-19T10:00:00Z",
        updatedAt: "2026-12-20T10:00:00Z",
      },
      body: "## Summary\n\nCombined view preview",
      reviewers: [],
      checks: [],
      comments: [],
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
    });
  });

  it("renders combined GitHub and ADO PRs, triage groups, multi-signal badges, partial error banner, previews inline, and opens in tab", async () => {
    const onOpenPullRequestTab = vi.fn();
    render(
      <AllPullRequestsView
        projects={PROJECTS}
        onOpenPullRequestTab={onOpenPullRequestTab}
      />,
    );

    expect(await screen.findByText("GitHub Feature")).toBeInTheDocument();
    expect(screen.getByText("Urgent Review Needed")).toBeInTheDocument();
    expect(screen.getByText("ADO Hotfix")).toBeInTheDocument();
    expect(screen.getByText("2 sessions")).toBeInTheDocument();
    expect(screen.getByText("Conflicts")).toBeInTheDocument();
    // CI status is shown once via the concise right-aligned checks indicator (no duplicate CI pill)
    expect(screen.queryByText("CI failing (1/3)")).not.toBeInTheDocument();
    expect(
      screen.getAllByTitle("1 of 3 checks failing (2 passing)").length,
    ).toBeGreaterThan(0);
    expect(screen.getByText("2 unresolved")).toBeInTheDocument();
    expect(screen.getByText(/Some projects could not load pull requests/i)).toBeInTheDocument();
    expect(screen.getByText(/Broken Repo/)).toBeInTheDocument();

    // Clicking a row opens the split preview pane
    fireEvent.click(screen.getByText("GitHub Feature"));
    expect(
      await screen.findByRole("heading", { level: 2, name: "Summary" }),
    ).toBeInTheDocument();

    // Clicking "Open in Tab" inside preview delegates to workspace tab bar
    fireEvent.click(screen.getByRole("button", { name: /^Open in Tab$/i }));
    expect(onOpenPullRequestTab).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: "p-gh",
        projectName: "Alpha GH",
        pr: expect.objectContaining({ number: 12 }),
      }),
    );
  });

  it("filters PRs via smart triage queue tabs, search, and multi-facet filters", async () => {
    render(
      <AllPullRequestsView
        projects={PROJECTS}
        onOpenPullRequestTab={vi.fn()}
      />,
    );

    await screen.findByText("GitHub Feature");

    // Ready to Merge queue shows only approved clean PR #12
    fireEvent.click(screen.getByRole("tab", { name: /Ready to Merge/i }));
    expect(screen.getByText("GitHub Feature")).toBeInTheDocument();
    expect(screen.queryByText("Urgent Review Needed")).not.toBeInTheDocument();
    expect(screen.queryByText("ADO Hotfix")).not.toBeInTheDocument();

    // Needs Action queue shows PR #15 (review requested)
    fireEvent.click(screen.getByRole("tab", { name: /Needs Action/i }));
    expect(screen.getByText("Urgent Review Needed")).toBeInTheDocument();
    expect(screen.queryByText("GitHub Feature")).not.toBeInTheDocument();

    // Reset filters restores all items
    fireEvent.click(screen.getByRole("button", { name: /Reset/i }));
    expect(screen.getByText("GitHub Feature")).toBeInTheDocument();
    expect(screen.getByText("ADO Hotfix")).toBeInTheDocument();

    // Search filters by label or branch and can be cleared
    const searchInput = screen.getByLabelText("Search pull requests");
    fireEvent.change(searchInput, { target: { value: "frontend" } });
    expect(screen.getByText("GitHub Feature")).toBeInTheDocument();
    expect(screen.queryByText("ADO Hotfix")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByText("ADO Hotfix")).toBeInTheDocument();
  });

  it("links unlinked projects via LinkRepositoryModal and loads more paginated PRs", async () => {
    vi.mocked(api.updateProjectSourceControl).mockResolvedValue({
      projectId: "p-unlinked",
      provider: "github",
      host: "github.com",
      repoPath: "acme/gamma",
      issueScope: "acme/gamma",
      defaultBranch: "main",
      autoDetected: false,
      enabled: true,
      updatedAt: "",
    });
    vi.mocked(api.listPullRequests).mockResolvedValue({
      items: [
        {
          provider: "github",
          number: 99,
          title: "Paginated Page 2 PR",
          url: "https://github.com/acme/alpha/pull/99",
          state: "open",
          isDraft: false,
          headBranch: "feat/p2",
          baseBranch: "main",
          author: { login: "alice" },
          labels: [],
          createdAt: "2026-12-18T10:00:00Z",
          updatedAt: "2026-12-18T12:00:00Z",
        },
      ],
      hasMore: false,
      nextCursor: null,
      capabilities: {
        create: true,
        comment: true,
        review: true,
        merge: true,
        diff: true,
        checks: true,
        draft: true,
      },
    });

    render(
      <AllPullRequestsView
        projects={PROJECTS}
        onOpenPullRequestTab={vi.fn()}
      />,
    );

    await screen.findByText("GitHub Feature");

    // Load more uses cursor pagination
    fireEvent.click(screen.getByRole("button", { name: /Load more/i }));
    await waitFor(() => {
      expect(api.listPullRequests).toHaveBeenCalledWith(
        "p-gh",
        expect.objectContaining({
          cursor: "cursor-page-2",
          page: 2,
        }),
      );
    });
    expect(await screen.findByText("Paginated Page 2 PR")).toBeInTheDocument();

    // Unlinked projects are collapsed into the single Link Repo dropdown instead of inline filter badges
    expect(
      screen.queryByRole("button", { name: /Link Gamma Local/i }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Link repository" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Gamma Local/i }));
    expect(
      screen.getByRole("dialog", { name: /Link repository for Gamma Local/i }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Repository path"), {
      target: { value: "acme/gamma" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Repository/i }));
    await waitFor(() => {
      expect(api.updateProjectSourceControl).toHaveBeenCalledWith(
        "p-unlinked",
        "github",
        "github.com",
        "acme/gamma",
        "acme/gamma",
        "main",
        true,
      );
    });
  });

  it("supports keyboard navigation (j, o, /, Escape) while ignoring input focus", async () => {
    const onOpenPullRequestTab = vi.fn();
    render(
      <AllPullRequestsView
        projects={PROJECTS}
        onOpenPullRequestTab={onOpenPullRequestTab}
      />,
    );

    await screen.findByText("Urgent Review Needed");

    // Pressing j selects the first triage item (PR #15 in Action Required) and opens preview
    fireEvent.keyDown(window, { key: "j" });
    await waitFor(() => {
      expect(api.getPullRequest).toHaveBeenCalledWith("p-gh", 15);
    });

    // Pressing o opens the selected PR in a tab
    fireEvent.keyDown(window, { key: "o" });
    expect(onOpenPullRequestTab).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: "p-gh",
        pr: expect.objectContaining({ number: 15 }),
      }),
    );

    // Pressing / focuses search input
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(screen.getByLabelText("Search pull requests"));

    // Pressing Escape while unfocused closes preview
    (document.activeElement as HTMLElement)?.blur();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("button", { name: /Close Preview/i })).not.toBeInTheDocument();
  });

  it("derives org/project issueScope when linking an Azure DevOps repo with spaces in LinkRepositoryModal", async () => {
    vi.mocked(api.updateProjectSourceControl).mockResolvedValue({
      projectId: "p-unlinked",
      provider: "azure_devops",
      host: "dev.azure.com",
      repoPath: "timmysoft/Test Helix Integrations/Test Helix Integrations",
      issueScope: "timmysoft/Test Helix Integrations",
      defaultBranch: "main",
      autoDetected: false,
      enabled: true,
      updatedAt: "",
    });

    render(
      <AllPullRequestsView
        projects={PROJECTS}
        onOpenPullRequestTab={vi.fn()}
      />,
    );
    await screen.findByText("ADO Hotfix");

    fireEvent.click(screen.getByRole("button", { name: "Link repository" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Gamma Local/i }));
    expect(
      screen.getByRole("dialog", { name: /Link repository for Gamma Local/i }),
    ).toBeInTheDocument();

    // Switch provider to Azure DevOps via SearchableConfigSelect
    fireEvent.click(screen.getByLabelText("Repository provider"));
    fireEvent.click(await screen.findByRole("option", { name: /Azure DevOps/i }));

    const hostInput = screen.getByLabelText("Repository host") as HTMLInputElement;
    expect(hostInput.value).toBe("dev.azure.com");

    fireEvent.change(screen.getByLabelText("Repository path"), {
      target: { value: "timmysoft/Test Helix Integrations/Test Helix Integrations" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Repository/i }));

    await waitFor(() => {
      expect(api.updateProjectSourceControl).toHaveBeenCalledWith(
        "p-unlinked",
        "azure_devops",
        "dev.azure.com",
        "timmysoft/Test Helix Integrations/Test Helix Integrations",
        "timmysoft/Test Helix Integrations",
        "main",
        true,
      );
    });
  });
});
