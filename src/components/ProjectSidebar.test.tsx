import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ProjectSidebar from "./ProjectSidebar";
import type { Project, Session } from "../types";
import * as api from "../api";

vi.mock("../api", () => ({
  pickDirectory: vi.fn(),
}));

const sampleProjects: Project[] = [
  {
    id: "p1",
    name: "Alpha",
    description: "First project",
    instructions: "",
    working_dir: "C:\\alpha",
    default_agent_connection_id: null,
    default_config_options: "{}",
    permission_policy: "ask",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const sampleSessions: Record<string, Session[]> = {
  p1: [
    {
      id: "s1",
      project_id: "p1",
      title: "Chat Alpha",
      agent_connection_id: "a1",
      acp_session_id: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  ],
};

describe("ProjectSidebar", () => {
  it("renders projects + nested sessions, creates a project, tiles a session, and opens modals", async () => {
    const user = userEvent.setup();
    const onSelectProject = vi.fn();
    const onCreateProject = vi.fn();
    const onCreateSession = vi.fn();
    const onCreateStandaloneSession = vi.fn();
    const onDeleteSession = vi.fn();
    const onOpenSession = vi.fn();
    const onRenameSession = vi.fn();
    const onOpenAgents = vi.fn();
    const onOpenBackends = vi.fn();
    const onToggleDarkMode = vi.fn();

    render(
      <ProjectSidebar
        projects={sampleProjects}
        sessionsByProject={sampleSessions}
        standaloneSessions={[]}
        selectedProjectId="p1"
        openSessionIds={["s1"]}
        focusedSessionId="s1"
        sessionActivity={{ s1: { isLoading: true, hasPendingPermission: false } }}
        onSelectProject={onSelectProject}
        onCreateProject={onCreateProject}
        onCreateSession={onCreateSession}
        onCreateStandaloneSession={onCreateStandaloneSession}
        onDeleteSession={onDeleteSession}
        onOpenSession={onOpenSession}
        onRenameSession={onRenameSession}
        onOpenAgents={onOpenAgents}
        onOpenBackends={onOpenBackends}
        activeBackendLabel="Local"
        darkMode={false}
        onToggleDarkMode={onToggleDarkMode}
      />,
    );

    expect(screen.getByTitle("Agent running")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "New quick chat" }));
    expect(onCreateStandaloneSession).toHaveBeenCalled();

    await user.click(screen.getByText("Alpha"));
    expect(onSelectProject).toHaveBeenCalledWith("p1");

    await user.click(screen.getByRole("button", { name: "New chat in Alpha" }));
    expect(onCreateSession).toHaveBeenCalledWith("p1");

    await user.click(screen.getByText("Chat Alpha"));
    expect(onOpenSession).toHaveBeenCalledWith(sampleSessions.p1[0], "focus");

    await user.click(screen.getByRole("button", { name: "Tile Chat Alpha" }));
    expect(onOpenSession).toHaveBeenCalledWith(sampleSessions.p1[0], "tile");

    await user.click(screen.getByRole("button", { name: "Delete Chat Alpha" }));
    expect(onDeleteSession).toHaveBeenCalledWith(sampleSessions.p1[0]);

    await user.click(screen.getByRole("button", { name: "Rename Chat Alpha" }));
    const renameInput = screen.getByLabelText("Rename sidebar chat");
    await user.clear(renameInput);
    await user.type(renameInput, "Renamed Alpha{Enter}");
    expect(onRenameSession).toHaveBeenCalledWith(
      sampleSessions.p1[0],
      "Renamed Alpha",
    );

    await user.click(screen.getByRole("button", { name: "Project" }));
    await user.type(screen.getByPlaceholderText("Project name"), "Beta");
    await user.type(
      screen.getByPlaceholderText("Description (optional)"),
      "Second",
    );
    vi.mocked(api.pickDirectory).mockResolvedValueOnce("C:\\beta");
    await user.click(
      screen.getByRole("button", { name: "Browse working directory" }),
    );
    expect(
      screen.getByPlaceholderText("Working directory (optional)"),
    ).toHaveValue("C:\\beta");
    await user.click(screen.getByRole("button", { name: "Create" }));

    expect(onCreateProject).toHaveBeenCalledWith("Beta", "Second", "C:\\beta");

    await user.click(screen.getByRole("button", { name: "ACP Agents" }));
    expect(onOpenAgents).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /Server:/i }));
    expect(onOpenBackends).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Toggle theme" }));
    expect(onToggleDarkMode).toHaveBeenCalledTimes(1);
  });
});
