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
    const onOpenMemory = vi.fn();
    const onOpenMcpServers = vi.fn();
    const onOpenSettings = vi.fn();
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
        onOpenMemory={onOpenMemory}
        onOpenMcpServers={onOpenMcpServers}
        onOpenSettings={onOpenSettings}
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

    await user.clear(search);
    await user.type(search, "Open Memory Explorer");
    await user.click(screen.getByText("Open Memory Explorer"));
    expect(onOpenMemory).toHaveBeenCalled();

    await user.clear(search);
    await user.type(search, "Configure MCP Servers");
    await user.click(screen.getByText("Configure MCP Servers"));
    expect(onOpenMcpServers).toHaveBeenCalled();

    await user.clear(search);
    await user.type(search, "Open Settings");
    await user.click(screen.getByText("Open Settings"));
    expect(onOpenSettings).toHaveBeenCalled();
  });

  it("renders mobile close button and dvh-safe sizing", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <CommandPalette
        projects={[project]}
        sessionsByProject={{ p1: [] }}
        standaloneSessions={[quickSession]}
        onSelectProject={vi.fn()}
        onSelectSession={vi.fn()}
        onNewQuickChat={vi.fn()}
        onOpenAgents={vi.fn()}
        onOpenBackends={vi.fn()}
        onClose={onClose}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "Command palette" });
    expect(dialog.className).toContain("max-h-[90dvh]");

    const closeBtn = screen.getByRole("button", {
      name: "Close command palette",
    });
    expect(closeBtn.className).toContain("h-9");
    expect(closeBtn.className).toContain("w-9");
    await user.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
