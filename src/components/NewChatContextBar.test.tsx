import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import NewChatContextBar from "./NewChatContextBar";
import type { Project, ProjectGitBranches } from "../types";

const PROJECTS: Project[] = [
  {
    id: "p1",
    name: "helix-acp",
    description: "",
    instructions: "",
    working_dir: "/dev/helix-acp",
    default_agent_connection_id: null,
    default_config_options: "{}",
    permission_policy: "ask",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "p2",
    name: "sproutshield",
    description: "",
    instructions: "",
    working_dir: "/dev/sproutshield",
    default_agent_connection_id: null,
    default_config_options: "{}",
    permission_policy: "ask",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const BRANCHES: ProjectGitBranches = {
  currentBranch: "main",
  defaultBranch: "main",
  branches: ["main", "feature/ux", "fix/bug"],
};

describe("NewChatContextBar", () => {
  it("shows No Project and hides the branch selector for a quick chat", () => {
    render(
      <NewChatContextBar
        projects={PROJECTS}
        selectedProjectId={null}
        onSelectProject={vi.fn()}
        gitBranches={null}
        useWorktree={false}
        onSelectBranch={vi.fn()}
        onSelectWorktree={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Select project" }),
    ).toHaveTextContent("No Project");
    expect(
      screen.queryByRole("button", { name: "Select git branch or worktree" }),
    ).not.toBeInTheDocument();
  });

  it("filters projects, selects a project, triggers New Project, and switches to No Project", async () => {
    const user = userEvent.setup();
    const onSelectProject = vi.fn();
    const onRequestCreateProject = vi.fn();

    render(
      <NewChatContextBar
        projects={PROJECTS}
        selectedProjectId="p1"
        onSelectProject={onSelectProject}
        onRequestCreateProject={onRequestCreateProject}
        gitBranches={BRANCHES}
        useWorktree={false}
        onSelectBranch={vi.fn()}
        onSelectWorktree={vi.fn()}
      />,
    );

    const projectBtn = screen.getByRole("button", { name: "Select project" });
    expect(projectBtn).toHaveTextContent("helix-acp");

    await user.click(projectBtn);
    await user.type(screen.getByPlaceholderText("Search projects..."), "sprout");
    expect(screen.queryByRole("menuitemradio", { name: "helix-acp" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitemradio", { name: "sproutshield" }));
    expect(onSelectProject).toHaveBeenCalledWith("p2");

    await user.click(projectBtn);
    await user.click(screen.getByRole("menuitem", { name: "New Project" }));
    expect(onRequestCreateProject).toHaveBeenCalledTimes(1);

    await user.click(projectBtn);
    await user.click(screen.getByRole("menuitemradio", { name: /No Project/i }));
    expect(onSelectProject).toHaveBeenCalledWith(null);
  });

  it("lets the user search/select a git branch, pick New Worktree, and dismiss branch errors", async () => {
    const user = userEvent.setup();
    const onSelectBranch = vi.fn();
    const onSelectWorktree = vi.fn();
    const onClearBranchError = vi.fn();

    render(
      <NewChatContextBar
        projects={PROJECTS}
        selectedProjectId="p1"
        onSelectProject={vi.fn()}
        gitBranches={BRANCHES}
        useWorktree={false}
        onSelectBranch={onSelectBranch}
        onSelectWorktree={onSelectWorktree}
        branchError="Uncommitted changes would be overwritten"
        onClearBranchError={onClearBranchError}
      />,
    );

    const branchBtn = screen.getByRole("button", {
      name: "Select git branch or worktree",
    });
    expect(branchBtn).toHaveTextContent("main");

    await user.click(branchBtn);
    await user.type(screen.getByPlaceholderText("Search branches..."), "feature");
    await user.click(screen.getByRole("menuitemradio", { name: "feature/ux" }));
    expect(onSelectBranch).toHaveBeenCalledWith("feature/ux");

    await user.click(branchBtn);
    await user.click(
      screen.getByRole("menuitemradio", { name: /Work in a New Worktree/i }),
    );
    expect(onSelectWorktree).toHaveBeenCalledTimes(1);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Uncommitted changes would be overwritten",
    );
    await user.click(screen.getByRole("button", { name: "Dismiss branch error" }));
    expect(onClearBranchError).toHaveBeenCalledTimes(1);
  });
});
