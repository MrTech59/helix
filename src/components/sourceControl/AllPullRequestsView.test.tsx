import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import AllPullRequestsView from "./AllPullRequestsView";
import * as api from "../../api";
import type { Project } from "../../types";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return {
    ...actual,
    listAllPullRequests: vi.fn(),
    getPullRequest: vi.fn(),
    getPullRequestDiff: vi.fn(),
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
];

describe("AllPullRequestsView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listAllPullRequests).mockResolvedValue({
      configuredProjectCount: 2,
      items: [
        {
          projectId: "p-gh",
          projectName: "Alpha GH",
          repoPath: "acme/alpha",
          host: "github.com",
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
            labels: [],
            checksState: "passing",
            createdAt: "2026-02-01T10:00:00Z",
            updatedAt: "2026-02-02T10:00:00Z",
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
            createdAt: "2026-02-03T10:00:00Z",
            updatedAt: "2026-02-03T12:00:00Z",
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
        createdAt: "2026-02-01T10:00:00Z",
        updatedAt: "2026-02-02T10:00:00Z",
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
      },
    });
  });

  it("renders combined GitHub and ADO PRs, shows partial error banner, previews inline, and opens in tab", async () => {
    const onOpenPullRequestTab = vi.fn();
    render(
      <AllPullRequestsView
        projects={PROJECTS}
        onOpenPullRequestTab={onOpenPullRequestTab}
      />,
    );

    expect(await screen.findByText("GitHub Feature")).toBeInTheDocument();
    expect(screen.getByText("ADO Hotfix")).toBeInTheDocument();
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
});
