import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SimpleModeBar from "./SimpleModeBar";
import type { Project, Session } from "../types";

const projects: Project[] = [
  {
    id: "proj-1",
    name: "helix-acp",
    description: "",
    instructions: "",
    working_dir: "C:/dev/helix-acp",
    default_agent_connection_id: null,
    default_config_options: "{}",
    permission_policy: "ask",
    created_at: "2026-12-25T00:00:00Z",
    updated_at: "2026-12-25T00:00:00Z",
  },
];

const captainSessions: Session[] = [
  {
    id: "cap-1",
    project_id: null,
    title: "Workspace Captain",
    agent_connection_id: null,
    acp_session_id: null,
    session_kind: "captain",
    created_at: "2026-12-25T00:00:00Z",
    updated_at: "2026-12-25T00:05:00Z",
  },
  {
    id: "cap-2",
    project_id: "proj-1",
    title: "Captain · helix-acp",
    agent_connection_id: null,
    acp_session_id: null,
    session_kind: "captain",
    created_at: "2026-12-25T00:00:00Z",
    updated_at: "2026-12-25T00:02:00Z",
  },
];

describe("SimpleModeBar", () => {
  it("switches between Captain threads and creates a new Captain session", async () => {
    const user = userEvent.setup();
    const onSelectCaptainSession = vi.fn();
    const onNewCaptainSession = vi.fn();
    const onToggleInbox = vi.fn();

    render(
      <SimpleModeBar
        captainSessions={captainSessions}
        activeCaptainSessionId="cap-1"
        projects={projects}
        runningSessionIds={new Set(["cap-2"])}
        inboxBadgeCount={3}
        showingInbox={false}
        onSelectCaptainSession={onSelectCaptainSession}
        onNewCaptainSession={onNewCaptainSession}
        onToggleInbox={onToggleInbox}
      />,
    );

    expect(screen.getByTestId("simple-captain-switcher")).toHaveTextContent(
      "Workspace Captain",
    );
    expect(screen.getByTestId("simple-needs-attention-btn")).toHaveTextContent(
      "Needs Attention",
    );
    expect(screen.getByTestId("simple-needs-attention-count")).toHaveTextContent(
      "3",
    );

    await user.click(screen.getByTestId("simple-captain-switcher"));
    expect(screen.getByTestId("simple-captain-switcher-menu")).toBeInTheDocument();
    expect(screen.getByText("Captain · helix-acp")).toBeInTheDocument();
    expect(screen.getByText("helix-acp")).toBeInTheDocument();

    await user.click(screen.getByText("Captain · helix-acp"));
    expect(onSelectCaptainSession).toHaveBeenCalledWith(captainSessions[1]);

    await user.click(screen.getByTestId("simple-captain-switcher"));
    await user.click(screen.getByTestId("simple-new-captain-btn"));
    expect(onNewCaptainSession).toHaveBeenCalledTimes(1);

    await user.click(screen.getByTestId("simple-needs-attention-btn"));
    expect(onToggleInbox).toHaveBeenCalledTimes(1);
  });

  it("renders a quiet Inbox button when inboxBadgeCount is zero", () => {
    render(
      <SimpleModeBar
        captainSessions={captainSessions}
        activeCaptainSessionId="cap-1"
        projects={projects}
        inboxBadgeCount={0}
        showingInbox={false}
        onSelectCaptainSession={vi.fn()}
        onNewCaptainSession={vi.fn()}
        onToggleInbox={vi.fn()}
      />,
    );

    expect(screen.getByTestId("simple-needs-attention-btn")).toHaveTextContent(
      "Inbox",
    );
    expect(
      screen.queryByTestId("simple-needs-attention-count"),
    ).not.toBeInTheDocument();
  });
});
