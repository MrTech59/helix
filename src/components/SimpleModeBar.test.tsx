import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SimpleModeBar, { formatCompactRelativeTime } from "./SimpleModeBar";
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
  {
    id: "proj-2",
    name: "Health",
    description: "",
    instructions: "",
    working_dir: "C:/dev/health",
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
    updated_at: "2026-12-25T13:45:00Z",
  },
  {
    id: "cap-2",
    project_id: "proj-1",
    title: "helix-acp Captain",
    agent_connection_id: null,
    acp_session_id: null,
    session_kind: "captain",
    created_at: "2026-12-25T00:00:00Z",
    updated_at: "2026-12-25T10:00:00Z",
  },
];

describe("SimpleModeBar", () => {
  it("switches between Captain threads by explicit title and opens inline scope picker for + New", async () => {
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
    expect(screen.getByText("helix-acp Captain")).toBeInTheDocument();
    expect(screen.getByText("helix-acp")).toBeInTheDocument();

    await user.click(screen.getByText("helix-acp Captain"));
    expect(onSelectCaptainSession).toHaveBeenCalledWith(captainSessions[1]);

    // + New opens inline scope picker (Workspace + projects)
    await user.click(screen.getByTestId("simple-captain-switcher"));
    await user.click(screen.getByTestId("simple-new-captain-btn"));
    expect(
      screen.getByTestId("simple-new-captain-scope-picker"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("simple-new-captain-workspace")).toHaveTextContent(
      "Workspace",
    );
    expect(screen.getByTestId("simple-new-captain-project-proj-1")).toHaveTextContent(
      "helix-acp",
    );
    expect(screen.getByTestId("simple-new-captain-project-proj-2")).toHaveTextContent(
      "Health",
    );

    // Selecting a project calls onNewCaptainSession with that projectId
    await user.click(screen.getByTestId("simple-new-captain-project-proj-2"));
    expect(onNewCaptainSession).toHaveBeenCalledWith("proj-2");

    // Selecting Workspace calls onNewCaptainSession(null)
    await user.click(screen.getByTestId("simple-captain-switcher"));
    await user.click(screen.getByTestId("simple-new-captain-btn"));
    await user.click(screen.getByTestId("simple-new-captain-workspace"));
    expect(onNewCaptainSession).toHaveBeenCalledWith(null);

    await user.click(screen.getByTestId("simple-needs-attention-btn"));
    expect(onToggleInbox).toHaveBeenCalledTimes(1);
  });

  it("directly creates a Workspace Captain when no projects exist", async () => {
    const user = userEvent.setup();
    const onNewCaptainSession = vi.fn();

    render(
      <SimpleModeBar
        captainSessions={captainSessions}
        activeCaptainSessionId="cap-1"
        projects={[]}
        inboxBadgeCount={0}
        showingInbox={false}
        onSelectCaptainSession={vi.fn()}
        onNewCaptainSession={onNewCaptainSession}
        onToggleInbox={vi.fn()}
      />,
    );

    expect(screen.getByTestId("simple-needs-attention-btn")).toHaveTextContent(
      "Inbox",
    );
    expect(
      screen.queryByTestId("simple-needs-attention-count"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByTestId("simple-captain-switcher"));
    await user.click(screen.getByTestId("simple-new-captain-btn"));
    expect(onNewCaptainSession).toHaveBeenCalledWith(null);
  });

  it("formats compact relative timestamps cleanly", () => {
    const now = Date.parse("2026-12-25T14:00:00Z");
    expect(formatCompactRelativeTime("2026-12-25T13:59:30Z", now)).toBe("now");
    expect(formatCompactRelativeTime("2026-12-25T13:07:00Z", now)).toBe("53m");
    expect(formatCompactRelativeTime("2026-12-25T11:00:00Z", now)).toBe("3h");
    expect(formatCompactRelativeTime("2026-12-23T14:00:00Z", now)).toBe("2d");
  });

  it("renders centered view switcher (Chat | Mission Control | Inbox | PRs | Issues), respects visibility flags, and highlights active view", async () => {
    const user = userEvent.setup();
    const onSelectView = vi.fn();

    const { rerender } = render(
      <SimpleModeBar
        captainSessions={captainSessions}
        activeCaptainSessionId="cap-1"
        projects={projects}
        inboxBadgeCount={1}
        showingInbox={false}
        activeView="prs"
        prBadgeCount={2}
        onSelectView={onSelectView}
        onSelectCaptainSession={vi.fn()}
        onNewCaptainSession={vi.fn()}
        onToggleInbox={vi.fn()}
      />,
    );

    expect(screen.getByTestId("simple-view-switcher")).toBeInTheDocument();
    expect(screen.getByTestId("simple-view-inbox")).toBeInTheDocument();
    expect(screen.getByTestId("simple-view-prs")).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByTestId("simple-view-chat")).not.toHaveAttribute(
      "aria-current",
    );

    await user.click(screen.getByTestId("simple-view-chat"));
    expect(onSelectView).toHaveBeenCalledWith("chat");

    await user.click(screen.getByTestId("simple-view-mission-control"));
    expect(onSelectView).toHaveBeenCalledWith("mission_control");

    await user.click(screen.getByTestId("simple-view-inbox"));
    expect(onSelectView).toHaveBeenCalledWith("inbox");

    await user.click(screen.getByTestId("simple-view-issues"));
    expect(onSelectView).toHaveBeenCalledWith("issues");

    // Respects sidebar visibility settings
    rerender(
      <SimpleModeBar
        captainSessions={captainSessions}
        activeCaptainSessionId="cap-1"
        projects={projects}
        inboxBadgeCount={0}
        showingInbox={false}
        activeView="chat"
        showMissionControl={false}
        showInbox={true}
        showPullRequests={false}
        showIssues={false}
        onSelectView={onSelectView}
        onSelectCaptainSession={vi.fn()}
        onNewCaptainSession={vi.fn()}
        onToggleInbox={vi.fn()}
      />,
    );
    expect(screen.getByTestId("simple-view-chat")).toBeInTheDocument();
    expect(screen.getByTestId("simple-view-inbox")).toBeInTheDocument();
    expect(screen.queryByTestId("simple-view-mission-control")).toBeNull();
    expect(screen.queryByTestId("simple-view-prs")).toBeNull();
    expect(screen.queryByTestId("simple-view-issues")).toBeNull();
  });
});
