import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ProjectDetail from "./ProjectDetail";
import * as api from "../api";
import type { Project } from "../types";

vi.mock("../api", () => ({
  createSession: vi.fn(),
  createSkill: vi.fn(),
  deletePermissionRule: vi.fn(),
  deleteProject: vi.fn(),
  deleteSession: vi.fn(),
  deleteSkill: vi.fn(),
  listAgentConnections: vi.fn(),
  listMcpServers: vi.fn(),
  listPermissionRules: vi.fn(),
  listSessionsForProject: vi.fn(),
  listSkillsForProject: vi.fn(),
  pickDirectory: vi.fn(),
  probeAgentConfigOptions: vi.fn(),
  updateProject: vi.fn(),
  updateProjectMcpServers: vi.fn(),
  updateProjectMemory: vi.fn(),
  updateSkill: vi.fn(),
}));

const project: Project = {
  id: "p1",
  name: "Test Project",
  description: "Desc",
  instructions: "Be helpful",
  working_dir: "C:\\temp",
  default_agent_connection_id: null,
  default_config_options: "{}",
  permission_policy: "ask",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("ProjectDetail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listSkillsForProject).mockResolvedValue([]);
    vi.mocked(api.listSessionsForProject).mockResolvedValue([]);
    vi.mocked(api.listPermissionRules).mockResolvedValue([]);
    vi.mocked(api.listMcpServers).mockResolvedValue([]);
    vi.mocked(api.updateProjectMcpServers).mockResolvedValue(project);
    vi.mocked(api.probeAgentConfigOptions).mockResolvedValue([
      {
        id: "model",
        name: "Model",
        type: "select",
        currentValue: "gemini-4-neon",
        options: [
          { value: "gemini-4-neon", name: "Gemini 4 Neon" },
          { value: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
        ],
      },
      {
        id: "thought_level",
        name: "Thinking Level",
        type: "select",
        currentValue: "high",
        options: [
          { value: "low", name: "Low" },
          { value: "medium", name: "Medium" },
        ],
      },
    ]);
    vi.mocked(api.listAgentConnections).mockResolvedValue([
      {
        id: "a1",
        name: "Antigravity",
        transport: "stdio",
        config: '{"command":"agy","args":["acp"]}',
        is_default: true,
        default_config_options: "{}",
        created_at: "2026-01-01T00:00:00Z",
      },
    ]);
  });

  it("displays live quick-config pills, supports inline rename, and updates working directory", async () => {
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

    // Inline click-to-rename in the hero header
    await user.click(screen.getByRole("button", { name: "Rename project" }));
    const nameInput = screen.getByLabelText("Project name");
    await user.clear(nameInput);
    await user.type(nameInput, "Renamed{Enter}");
    expect(api.updateProject).toHaveBeenCalledWith(
      "p1",
      "Renamed",
      "Desc",
      "Be helpful",
      "C:\\temp",
      null,
      "{}",
      "ask",
    );

    // Quick-config pills update live without entering a separate Edit mode
    await user.selectOptions(
      screen.getByLabelText("Default ACP agent"),
      "a1",
    );
    await waitFor(() => {
      expect(api.probeAgentConfigOptions).toHaveBeenCalledWith("a1", "C:\\temp");
    });

    await user.selectOptions(
      screen.getByLabelText("Default Model"),
      "claude-sonnet-5-5",
    );
    await user.selectOptions(
      screen.getByLabelText("Default Thinking Level"),
      "medium",
    );
    await user.selectOptions(
      screen.getByLabelText("Tool permissions"),
      "allow_all",
    );

    expect(api.updateProject).toHaveBeenLastCalledWith(
      "p1",
      "Renamed",
      "Desc",
      "Be helpful",
      "C:\\temp",
      "a1",
      JSON.stringify({ model: "claude-sonnet-5-5", thought_level: "medium" }),
      "allow_all",
    );

    // Configuration tab allows browsing working directory
    await user.click(screen.getByRole("tab", { name: "Configuration" }));
    const dirInput = screen.getByPlaceholderText("C:\\path\\to\\workspace");
    vi.mocked(api.pickDirectory).mockResolvedValueOnce("C:\\dev");
    await user.click(
      screen.getByRole("button", { name: "Browse working directory" }),
    );
    expect(dirInput).toHaveValue("C:\\dev");
    expect(onProjectUpdated).toHaveBeenCalled();
  });

  it("creates skills and sessions using project default agent", async () => {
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
        project={{ ...project, default_agent_connection_id: "a1" }}
        onProjectUpdated={vi.fn()}
        onProjectDeleted={vi.fn()}
        onSessionSelected={onSessionSelected}
      />,
    );

    await user.click(
      screen.getByRole("tab", { name: /Instructions & Skills/i }),
    );
    await user.click(screen.getByRole("button", { name: "Add skill" }));
    await user.type(screen.getByPlaceholderText("New skill name"), "Testing");
    await user.type(
      screen.getByPlaceholderText("Skill content / prompt fragment"),
      "Write tests",
    );
    await user.click(screen.getByRole("button", { name: "Save skill" }));
    expect(api.createSkill).toHaveBeenCalledWith("p1", "Testing", "Write tests");

    await user.click(screen.getByRole("button", { name: "+ New chat" }));
    expect(api.createSession).toHaveBeenCalledWith("p1", "New chat", "a1");
    await waitFor(() => {
      expect(onSessionSelected).toHaveBeenCalledWith("s1");
    });
  });

  it("supports per-project memory overrides and View Project Memory", async () => {
    const user = userEvent.setup();
    const onProjectUpdated = vi.fn();
    const onOpenMemory = vi.fn();
    const updated = {
      ...project,
      memory_provider: "hindsight",
      memory_bank_id: "proj-bank",
    };
    vi.mocked(api.updateProjectMemory).mockResolvedValue(updated);

    render(
      <ProjectDetail
        project={project}
        onProjectUpdated={onProjectUpdated}
        onProjectDeleted={vi.fn()}
        onSessionSelected={vi.fn()}
        onOpenMemory={onOpenMemory}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Project actions" }));
    await user.click(
      screen.getByRole("menuitem", { name: "View Project Memory" }),
    );
    expect(onOpenMemory).toHaveBeenCalledWith("p1");

    await user.click(screen.getByRole("tab", { name: "Configuration" }));
    await user.selectOptions(
      screen.getByLabelText("Project memory provider"),
      "hindsight",
    );
    await user.type(
      screen.getByLabelText("Project memory bank ID"),
      "proj-bank",
    );
    await user.click(screen.getByRole("button", { name: "Save memory" }));

    await waitFor(() => {
      expect(api.updateProjectMemory).toHaveBeenCalledWith(
        "p1",
        "hindsight",
        "proj-bank",
      );
      expect(onProjectUpdated).toHaveBeenCalledWith(updated);
    });
  });

  it("adapts quick-start prompts for non-code document projects", async () => {
    render(
      <ProjectDetail
        project={{
          ...project,
          name: "Health",
          description: "Health docs and forms",
          instructions: "",
        }}
        onProjectUpdated={vi.fn()}
        onProjectDeleted={vi.fn()}
        onSessionSelected={vi.fn()}
      />,
    );

    expect(
      await screen.findByRole("button", {
        name: "Summarize files in this folder",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Explain this codebase" }),
    ).not.toBeInTheDocument();
  });
});
