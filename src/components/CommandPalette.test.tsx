import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CommandPalette from "./CommandPalette";
import type { Project, Session } from "../types";

const project: Project = {
  id: "p1",
  name: "Helix Core",
  description: "",
  instructions: "",
  working_dir: "C:\\dev\\helix-acp",
  default_agent_connection_id: null,
  default_config_options: "{}",
  permission_policy: "ask",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const quickSession: Session = {
  id: "qs1",
  project_id: null,
  title: "Quick Debug",
  agent_connection_id: null,
  acp_session_id: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("CommandPalette", () => {
  it("filters and selects actions, projects, and chats", async () => {
    const user = userEvent.setup();
    const onSelectProject = vi.fn();
    const onSelectSession = vi.fn();
    const onNewQuickChat = vi.fn();
    const onClose = vi.fn();

    render(
      <CommandPalette
        projects={[project]}
        sessionsByProject={{ p1: [] }}
        standaloneSessions={[quickSession]}
        onSelectProject={onSelectProject}
        onSelectSession={onSelectSession}
        onNewQuickChat={onNewQuickChat}
        onOpenAgents={vi.fn()}
        onOpenBackends={vi.fn()}
        onClose={onClose}
      />,
    );

    const search = screen.getByLabelText("Search commands, projects, and chats");
    await user.type(search, "Quick Debug");
    await user.click(screen.getByText("Quick Debug"));
    expect(onSelectSession).toHaveBeenCalledWith(quickSession);
    expect(onClose).toHaveBeenCalled();

    await user.clear(search);
    await user.type(search, "Helix Core");
    await user.click(screen.getByText("Helix Core"));
    expect(onSelectProject).toHaveBeenCalledWith("p1");
  });
});
