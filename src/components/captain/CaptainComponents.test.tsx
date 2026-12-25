import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import CaptainMessageCard from "./CaptainMessageCard";
import CaptainStatusBar from "./CaptainStatusBar";
import CaptainWorkstreamsDrawer from "./CaptainWorkstreamsDrawer";
import CaptainInternalLogPanel from "./CaptainInternalLogPanel";
import type {
  CaptainInternalTraceEvent,
  CaptainLiveState,
  CaptainWorkstreamSummary,
  Message,
} from "../../types";

const sampleWorkstreams: CaptainWorkstreamSummary[] = [
  {
    sessionId: "ws-1",
    title: "Implement auth middleware",
    projectId: "proj-1",
    projectName: "helix-api",
    agentConnectionId: "agent-1",
    worktreePath: "/tmp/wt-auth",
    worktreeBranch: "feat/auth-middleware",
    isRunning: true,
    hasPendingPermission: false,
    hasPendingQuestion: false,
    lastMessagePreview: "Writing JWT verification tests...",
    createdAt: "2026-12-25T00:00:00Z",
    updatedAt: "2026-12-25T00:01:00Z",
  },
  {
    sessionId: "ws-2",
    title: "Update frontend login form",
    projectId: "proj-2",
    projectName: "helix-web",
    agentConnectionId: "agent-1",
    worktreePath: "/tmp/wt-ui",
    worktreeBranch: "feat/login-ui",
    isRunning: false,
    hasPendingPermission: true,
    hasPendingQuestion: false,
    lastMessagePreview: "Waiting to run npm test",
    createdAt: "2026-12-25T00:00:00Z",
    updatedAt: "2026-12-25T00:02:00Z",
  },
  {
    sessionId: "ws-3",
    title: "Database migration review",
    projectId: "proj-1",
    projectName: "helix-api",
    agentConnectionId: "agent-1",
    worktreePath: null,
    worktreeBranch: null,
    isRunning: false,
    hasPendingPermission: false,
    hasPendingQuestion: true,
    lastMessagePreview: null,
    createdAt: "2026-12-25T00:00:00Z",
    updatedAt: "2026-12-25T00:03:00Z",
  },
];

describe("CaptainMessageCard", () => {
  it("renders milestone kind, title, markdown body, and clickable related workstream chips", () => {
    const onOpenSession = vi.fn();
    const message: Message = {
      id: "msg-1",
      session_id: "cap-1",
      role: "assistant",
      content: "Auth workstream **completed** all unit tests.",
      visibility: "visible",
      metadata_json: JSON.stringify({
        captainMessageKind: "milestone",
        title: "Auth Middleware Ready",
        relatedSessionIds: ["ws-1"],
      }),
      created_at: "2026-12-25T00:05:00Z",
    };

    render(
      <CaptainMessageCard
        message={message}
        sessionId="cap-1"
        workstreams={sampleWorkstreams}
        onOpenSession={onOpenSession}
      />,
    );

    const card = screen.getByTestId("captain-message-card");
    expect(card.getAttribute("data-captain-kind")).toBe("milestone");
    expect(screen.getByText("Milestone")).toBeTruthy();
    expect(screen.getByText("Auth Middleware Ready")).toBeTruthy();
    expect(screen.getByText(/completed/)).toBeTruthy();

    const wsButton = screen.getByRole("button", {
      name: /Implement auth middleware/i,
    });
    fireEvent.click(wsButton);
    expect(onOpenSession).toHaveBeenCalledWith("ws-1");
  });

  it("renders loop_guard alerts cleanly", () => {
    const message: Message = {
      id: "msg-2",
      session_id: "cap-1",
      role: "assistant",
      content: "Autonomous background updates paused after 10 consecutive wakeups.",
      visibility: "visible",
      metadata_json: JSON.stringify({ captainMessageKind: "loop_guard" }),
      created_at: "2026-12-25T00:06:00Z",
    };

    render(<CaptainMessageCard message={message} sessionId="cap-1" />);
    expect(screen.getByText("Autonomous Updates Paused")).toBeTruthy();
    expect(
      screen.getByText(/Autonomous background updates paused after 10/i),
    ).toBeTruthy();
  });
});

describe("CaptainStatusBar", () => {
  it("displays live summary, loop-guard banner, and triggers drawer/log callbacks", () => {
    const onToggleWorkstreams = vi.fn();
    const onToggleInternalLog = vi.fn();
    const liveState: CaptainLiveState = {
      sessionId: "cap-1",
      state: "waiting_on_children",
      summary: "Monitoring 2 active workstreams…",
      activeChildCount: 2,
      activeTurnKind: null,
      consecutiveWakeups: 10,
      loopGuardPaused: true,
      recentTraces: [],
      updatedAt: "2026-12-25T00:06:00Z",
    };

    render(
      <CaptainStatusBar
        liveState={liveState}
        workstreamCount={3}
        runningWorkstreamCount={1}
        onToggleWorkstreams={onToggleWorkstreams}
        onToggleInternalLog={onToggleInternalLog}
      />,
    );

    expect(screen.getByTestId("captain-loop-guard-banner")).toBeTruthy();
    expect(screen.getByText("Monitoring 2 active workstreams…")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Toggle active workstreams" }),
    );
    expect(onToggleWorkstreams).toHaveBeenCalledTimes(1);

    fireEvent.click(
      screen.getByRole("button", { name: "Toggle Captain Internal Log" }),
    );
    expect(onToggleInternalLog).toHaveBeenCalledTimes(1);
  });
});

describe("CaptainWorkstreamsDrawer", () => {
  it("renders empty state when no workstreams exist", () => {
    render(
      <CaptainWorkstreamsDrawer workstreams={[]} onOpenSession={vi.fn()} />,
    );
    expect(
      screen.getByText(/No active workstreams yet/i),
    ).toBeTruthy();
  });

  it("renders status badges, worktree branches, and triggers open/cancel callbacks", () => {
    const onOpenSession = vi.fn();
    const onCancelWorkstream = vi.fn();

    render(
      <CaptainWorkstreamsDrawer
        workstreams={sampleWorkstreams}
        onOpenSession={onOpenSession}
        onCancelWorkstream={onCancelWorkstream}
      />,
    );

    expect(screen.getByText("Running")).toBeTruthy();
    expect(screen.getByText("Needs Approval")).toBeTruthy();
    expect(screen.getByText("Needs Answer")).toBeTruthy();
    expect(screen.getByText("feat/auth-middleware")).toBeTruthy();
    expect(screen.getByText("helix-web")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Open workstream Implement auth middleware",
      }),
    );
    expect(onOpenSession).toHaveBeenCalledWith("ws-1");

    fireEvent.click(
      screen.getByRole("button", {
        name: "Cancel workstream Implement auth middleware",
      }),
    );
    expect(onCancelWorkstream).toHaveBeenCalledWith("ws-1");
  });

  it("stops click propagation when opening a workstream so parent pane focus does not override tab switch", () => {
    const onOpenSession = vi.fn();
    const onParentPaneClick = vi.fn();

    render(
      <div onClick={onParentPaneClick}>
        <CaptainWorkstreamsDrawer
          workstreams={sampleWorkstreams}
          onOpenSession={onOpenSession}
        />
      </div>,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Open workstream Implement auth middleware",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Implement auth middleware",
      }),
    );

    expect(onOpenSession).toHaveBeenCalledTimes(2);
    expect(onOpenSession).toHaveBeenNthCalledWith(1, "ws-1");
    expect(onOpenSession).toHaveBeenNthCalledWith(2, "ws-1");
    expect(onParentPaneClick).not.toHaveBeenCalled();
  });

  it("strips markdown syntax from 2-line workstream message previews", () => {
    const markdownWorkstream: CaptainWorkstreamSummary = {
      ...sampleWorkstreams[0],
      sessionId: "ws-md",
      title: "Review PR #59",
      lastMessagePreview:
        "## Verdict: **Ready to Approve** *(pending Frontend CI green)* Commit `b081573`",
    };

    render(
      <CaptainWorkstreamsDrawer
        workstreams={[markdownWorkstream]}
        onOpenSession={vi.fn()}
      />,
    );

    expect(
      screen.getByText(
        "Verdict: Ready to Approve (pending Frontend CI green) Commit b081573",
      ),
    ).toBeTruthy();
  });
});

describe("CaptainInternalLogPanel", () => {
  it("renders persisted internal messages and live traces with working category filters", () => {
    const internalMessages: Message[] = [
      {
        id: "int-1",
        session_id: "cap-1",
        role: "thought",
        content: "Evaluating whether to split backend and frontend tasks.",
        visibility: "internal",
        created_at: "2026-12-25T00:01:00Z",
      },
      {
        id: "int-2",
        session_id: "cap-1",
        role: "system",
        content: "[Workspace Update] Child ws-1 finished.",
        visibility: "internal",
        created_at: "2026-12-25T00:02:00Z",
      },
    ];

    const liveTraces: CaptainInternalTraceEvent[] = [
      {
        sessionId: "cap-1",
        turnId: "turn-1",
        turnKind: "user",
        traceType: "tool_call",
        summary: "app_create_session(Implement auth middleware)",
        payload: { useWorktree: true },
        timestamp: "2026-12-25T00:03:00Z",
      },
    ];

    render(
      <CaptainInternalLogPanel
        internalMessages={internalMessages}
        liveTraces={liveTraces}
      />,
    );

    expect(screen.getAllByTestId("captain-internal-log-entry")).toHaveLength(3);

    fireEvent.click(screen.getByRole("button", { name: "Tools" }));
    expect(screen.getAllByTestId("captain-internal-log-entry")).toHaveLength(1);
    expect(
      screen.getByText("app_create_session(Implement auth middleware)"),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Wakeups" }));
    expect(screen.getAllByTestId("captain-internal-log-entry")).toHaveLength(1);
    expect(screen.getByText(/Child ws-1 finished/i)).toBeTruthy();
  });
});
