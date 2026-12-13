import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SessionTabBar from "./SessionTabBar";
import type { AgentConnection, Project, Session } from "../types";

const projects: Project[] = [
  {
    id: "p1",
    name: "Helix Core",
    description: "",
    instructions: "",
    working_dir: "C:\\dev\\helix-acp",
    default_agent_connection_id: "a1",
    default_config_options: JSON.stringify({ model: "project-fallback-model" }),
    permission_policy: "ask",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const agents: AgentConnection[] = [
  {
    id: "a1",
    name: "Devin Desktop",
    transport: "stdio",
    config: "{}",
    is_default: false,
    default_config_options: JSON.stringify({ model: "agent-fallback-model" }),
    created_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "a2",
    name: "Hermes (Remote HTTP Gateway)",
    transport: "hermes-gateway",
    config: "{}",
    is_default: true,
    default_config_options: JSON.stringify({ model: "DeepSeek-V4-Flash" }),
    created_at: "2026-01-01T00:00:00Z",
  },
];

const projectSession: Session = {
  id: "s1",
  project_id: "p1",
  title: "Very long refactor session title for tab hover test",
  agent_connection_id: null,
  acp_session_id: null,
  worktree_branch: "feat/tab-tooltips",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const quickChatSession: Session = {
  id: "s2",
  project_id: null,
  title: "Quick server check",
  agent_connection_id: null,
  acp_session_id: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("SessionTabBar", () => {
  it("shows project, agent, live model, mode, and worktree branch on hover for a project tab", () => {
    render(
      <SessionTabBar
        openSessions={[projectSession]}
        focusedSessionId="s1"
        projects={projects}
        agentConnections={agents}
        sessionActivity={{
          s1: {
            isLoading: false,
            hasPendingPermission: false,
            model: "SWE-2 Flash Medium",
            mode: "Code",
          },
        }}
        onSelectSession={vi.fn()}
        onCloseSession={vi.fn()}
      />,
    );

    const tabButton = screen.getByRole("button", {
      name: projectSession.title,
    });
    fireEvent.mouseEnter(tabButton.parentElement!);

    const tooltip = screen.getByRole("tooltip");
    expect(tooltip).toHaveTextContent(projectSession.title);
    expect(tooltip).toHaveTextContent("Idle");
    expect(tooltip).toHaveTextContent("Helix Core");
    expect(tooltip).toHaveTextContent("feat/tab-tooltips");
    expect(tooltip).toHaveTextContent("Devin Desktop");
    expect(tooltip).toHaveTextContent("SWE-2 Flash Medium");
    expect(tooltip).toHaveTextContent("Code");
    expect(tabButton).toHaveAttribute("aria-describedby", tooltip.id);

    fireEvent.mouseLeave(tabButton.parentElement!);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("shows Quick chat, fallback model, and live status for a standalone tab", () => {
    const { rerender } = render(
      <SessionTabBar
        openSessions={[quickChatSession]}
        focusedSessionId={null}
        projects={projects}
        agentConnections={agents}
        sessionActivity={{
          s2: {
            isLoading: true,
            hasPendingPermission: false,
          },
        }}
        onSelectSession={vi.fn()}
        onCloseSession={vi.fn()}
      />,
    );

    const tabButton = screen.getByRole("button", {
      name: quickChatSession.title,
    });
    fireEvent.mouseEnter(tabButton.parentElement!);

    let tooltip = screen.getByRole("tooltip");
    expect(tooltip).toHaveTextContent("Quick chat");
    expect(tooltip).toHaveTextContent("Hermes (Remote HTTP Gateway)");
    expect(tooltip).toHaveTextContent("DeepSeek-V4-Flash");
    expect(tooltip).toHaveTextContent("Working…");

    rerender(
      <SessionTabBar
        openSessions={[quickChatSession]}
        focusedSessionId={null}
        projects={projects}
        agentConnections={agents}
        sessionActivity={{
          s2: {
            isLoading: true,
            hasPendingPermission: true,
          },
        }}
        onSelectSession={vi.fn()}
        onCloseSession={vi.fn()}
      />,
    );

    tooltip = screen.getByRole("tooltip");
    expect(tooltip).toHaveTextContent("Needs approval");
  });

  it("invokes onSelectSession and onCloseSession when clicking tab and close button", async () => {
    const user = userEvent.setup();
    const onSelectSession = vi.fn();
    const onCloseSession = vi.fn();

    render(
      <SessionTabBar
        openSessions={[projectSession, quickChatSession]}
        focusedSessionId="s1"
        projects={projects}
        agentConnections={agents}
        sessionActivity={{}}
        onSelectSession={onSelectSession}
        onCloseSession={onCloseSession}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: quickChatSession.title }),
    );
    expect(onSelectSession).toHaveBeenCalledWith(quickChatSession);

    await user.click(
      screen.getByRole("button", {
        name: `Close tab ${projectSession.title}`,
      }),
    );
    expect(onCloseSession).toHaveBeenCalledWith("s1");
  });
});
