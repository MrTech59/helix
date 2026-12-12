import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ProjectDetail from "./ProjectDetail";
import * as api from "../api";
import type { Project } from "../types";

vi.mock("../api", () => ({
  createSession: vi.fn(),
  createSkill: vi.fn(),
  deleteProject: vi.fn(),
  deleteSession: vi.fn(),
  deleteSkill: vi.fn(),
  listSessionsForProject: vi.fn(),
  listSkillsForProject: vi.fn(),
  updateProject: vi.fn(),
  updateSkill: vi.fn(),
}));

const project: Project = {
  id: "p1",
  name: "Test Project",
  description: "Desc",
  instructions: "Be helpful",
  working_dir: "C:\\temp",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("ProjectDetail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listSkillsForProject).mockResolvedValue([]);
    vi.mocked(api.listSessionsForProject).mockResolvedValue([]);
  });

  it("displays project details and supports editing with working directory", async () => {
    const user = userEvent.setup();
    const onProjectUpdated = vi.fn();
    const updated: Project = {
      ...project,
      name: "Renamed",
      working_dir: "C:\\dev",
    };
    vi.mocked(api.updateProject).mockResolvedValue(updated);

    render(
      <ProjectDetail
        project={project}
        onProjectUpdated={onProjectUpdated}
        onProjectDeleted={vi.fn()}
        onSessionSelected={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Test Project")).toBeInTheDocument();
    });
    expect(screen.getByText("C:\\temp")).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    const nameInput = screen.getByPlaceholderText("Project name");
    await user.clear(nameInput);
    await user.type(nameInput, "Renamed");

    const dirInput = screen.getByPlaceholderText("C:\\path\\to\\workspace");
    await user.clear(dirInput);
    await user.type(dirInput, "C:\\dev");

    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(api.updateProject).toHaveBeenCalledWith(
      "p1",
      "Renamed",
      "Desc",
      "Be helpful",
      "C:\\dev",
    );
    expect(onProjectUpdated).toHaveBeenCalledWith(updated);
  });

  it("creates skills and sessions", async () => {
    const user = userEvent.setup();
    const onSessionSelected = vi.fn();
    vi.mocked(api.createSkill).mockResolvedValue({
      id: "sk1",
      project_id: "p1",
      name: "Testing",
      content: "Write tests",
      created_at: "2026-01-01T00:00:00Z",
    });
    vi.mocked(api.createSession).mockResolvedValue({
      id: "s1",
      project_id: "p1",
      title: "New chat",
      agent_connection_id: null,
      acp_session_id: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });

    render(
      <ProjectDetail
        project={project}
        onProjectUpdated={vi.fn()}
        onProjectDeleted={vi.fn()}
        onSessionSelected={onSessionSelected}
      />,
    );

    await user.type(screen.getByPlaceholderText("New skill name"), "Testing");
    await user.type(
      screen.getByPlaceholderText("Skill content / prompt fragment"),
      "Write tests",
    );
    await user.click(screen.getByRole("button", { name: "Add skill" }));
    expect(api.createSkill).toHaveBeenCalledWith("p1", "Testing", "Write tests");

    await user.click(screen.getByRole("button", { name: "+ New chat" }));
    expect(api.createSession).toHaveBeenCalledWith("p1", "New chat");
    await waitFor(() => {
      expect(onSessionSelected).toHaveBeenCalledWith("s1");
    });
  });
});
