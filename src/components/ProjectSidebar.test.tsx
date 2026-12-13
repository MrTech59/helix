import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ProjectSidebar from "./ProjectSidebar";
import type { Project } from "../types";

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

describe("ProjectSidebar", () => {
  it("renders projects, creates a project with working directory, and opens agents", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onCreate = vi.fn();
    const onOpenAgents = vi.fn();
    const onOpenBackends = vi.fn();

    render(
      <ProjectSidebar
        projects={sampleProjects}
        selectedId={null}
        onSelect={onSelect}
        onCreate={onCreate}
        onOpenAgents={onOpenAgents}
        onOpenBackends={onOpenBackends}
        activeBackendLabel="Local"
      />,
    );

    await user.click(screen.getByText("Alpha"));
    expect(onSelect).toHaveBeenCalledWith("p1");

    await user.click(screen.getByRole("button", { name: "+ Project" }));
    await user.type(screen.getByPlaceholderText("Project name"), "Beta");
    await user.type(
      screen.getByPlaceholderText("Description (optional)"),
      "Second",
    );
    await user.type(
      screen.getByPlaceholderText("Working directory (optional)"),
      "C:\\beta",
    );
    await user.click(screen.getByRole("button", { name: "Create" }));

    expect(onCreate).toHaveBeenCalledWith("Beta", "Second", "C:\\beta");

    await user.click(screen.getByRole("button", { name: "ACP Agents" }));
    expect(onOpenAgents).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /Server:/i }));
    expect(onOpenBackends).toHaveBeenCalledTimes(1);
  });
});
