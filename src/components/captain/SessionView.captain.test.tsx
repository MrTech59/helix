import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import SessionView from "../SessionView";
import { DEFAULT_SETTINGS } from "../../settings";
import { clearAllSessionSidePanelStates } from "../../utils/sessionSidePanelState";
import type {
  CaptainLiveState,
  CaptainMessageEvent,
  CaptainStatusEvent,
  CaptainWorkstreamSummary,
  Message,
  PermissionRequestEvent,
  Session,
} from "../../types";

type ListenerFn = (event: { payload: unknown }) => void;
const listeners = new Map<string, Set<ListenerFn>>();

vi.mock("../../backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../backend")>();
  return {
    ...actual,
    isTauriEnv: vi.fn(() => false),
    isLocalBackend: vi.fn(() => false),
    getActiveBackendId: () => "local",
    getActiveRemoteBackend: () => null,
    backendListen: vi.fn(async (eventName: string, handler: ListenerFn) => {
      let set = listeners.get(eventName);
      if (!set) {
        set = new Set();
        listeners.set(eventName, set);
      }
      set.add(handler);
      return () => {
        set?.delete(handler);
      };
    }),
  };
});

const listMessagesMock = vi.fn();
const getCaptainLiveStateMock = vi.fn();
const listCaptainWorkstreamsMock = vi.fn();
const respondPermissionMock = vi.fn();

vi.mock("../../api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api")>();
  const stubbed: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(actual)) {
    stubbed[k] = typeof v === "function" ? vi.fn().mockResolvedValue(undefined) : v;
  }
  return {
    ...stubbed,
    listMessagesForSession: (...args: unknown[]) => listMessagesMock(...args),
    getCaptainLiveState: (...args: unknown[]) => getCaptainLiveStateMock(...args),
    listCaptainWorkstreams: (...args: unknown[]) =>
      listCaptainWorkstreamsMock(...args),
    respondPermission: (...args: unknown[]) => respondPermissionMock(...args),
    getSessionLiveState: vi.fn().mockResolvedValue({
      sessionId: "cap-1",
      isRunning: false,
      startedAtMs: 0,
      streamingText: "",
      streamingThought: "",
      toolCalls: [],
      plan: [],
      subagents: [],
      pendingPermissions: [],
    }),
    getSessionStats: vi.fn().mockResolvedValue(null),
    listAgentConnections: vi.fn().mockResolvedValue([]),
    listMcpServers: vi.fn().mockResolvedValue([]),
    listTeamworkRunsForSession: vi.fn().mockResolvedValue([]),
    listTeamPresets: vi.fn().mockResolvedValue([]),
    listWorkerNodes: vi.fn().mockResolvedValue([]),
    listProjectNodeMappings: vi.fn().mockResolvedValue([]),
    listSessionAvailableCommands: vi.fn().mockResolvedValue([]),
    listSessionWorkspaceFiles: vi.fn().mockResolvedValue([]),
    listAgentSkills: vi.fn().mockResolvedValue([]),
    listChatMacros: vi.fn().mockResolvedValue([]),
    getPendingMessages: vi.fn().mockResolvedValue({ paused: false, items: [] }),
    getSessionGitDiff: vi.fn().mockResolvedValue([]),
    getSessionGitBranch: vi.fn().mockResolvedValue(null),
    getWorktreeConfig: vi.fn().mockResolvedValue(null),
    listWorktreeCheckpoints: vi.fn().mockResolvedValue([]),
    getProject: vi.fn().mockResolvedValue(null),
    getProjectSourceControl: vi.fn().mockResolvedValue(null),
    listSessionSourceControlLinks: vi.fn().mockResolvedValue([]),
    listPtys: vi.fn().mockResolvedValue([]),
    connectAcpSession: vi.fn().mockResolvedValue([]),
    checkSessionAgentAuth: vi.fn().mockResolvedValue(false),
    browserGetState: vi.fn().mockResolvedValue({
      url: "",
      title: "",
      screenshotBase64: null,
      elements: [],
      logs: [],
      isOpen: false,
      headless: true,
    }),
  };
});

function emitEvent(eventName: string, payload: unknown) {
  const set = listeners.get(eventName);
  if (!set) return;
  for (const fn of Array.from(set)) {
    fn({ payload });
  }
}

describe("SessionView Captain Mode integration", () => {
  const captainSession: Session = {
    id: "cap-1",
    project_id: "proj-1",
    title: "Captain · Helix",
    agent_connection_id: null,
    acp_session_id: null,
    session_kind: "captain",
    created_at: "2026-12-25T00:00:00Z",
    updated_at: "2026-12-25T00:00:00Z",
  };

  beforeEach(() => {
    listeners.clear();
    clearAllSessionSidePanelStates();
    vi.clearAllMocks();

    const visibleMessages: Message[] = [
      {
        id: "m-user-1",
        session_id: "cap-1",
        role: "user",
        content: "Build the auth and UI features in parallel.",
        visibility: "visible",
        created_at: "2026-12-25T00:00:01Z",
      },
      {
        id: "m-cap-1",
        session_id: "cap-1",
        role: "assistant",
        content: "Kicked off 2 parallel workstreams on isolated worktrees.",
        visibility: "visible",
        metadata_json: JSON.stringify({
          captainMessageKind: "update",
          title: "Workstreams Launched",
          relatedSessionIds: ["ws-1"],
        }),
        created_at: "2026-12-25T00:00:02Z",
      },
    ];

    const internalMessages: Message[] = [
      ...visibleMessages,
      {
        id: "m-int-1",
        session_id: "cap-1",
        role: "thought",
        content: "Internal reasoning hidden from main chat.",
        visibility: "internal",
        created_at: "2026-12-25T00:00:01.5Z",
      },
    ];

    listMessagesMock.mockImplementation(
      async (_sid: string, includeInternal?: boolean) =>
        includeInternal ? internalMessages : visibleMessages,
    );

    const liveState: CaptainLiveState = {
      sessionId: "cap-1",
      state: "waiting_on_children",
      summary: "Monitoring 1 active workstream…",
      activeChildCount: 1,
      activeTurnKind: null,
      consecutiveWakeups: 1,
      loopGuardPaused: false,
      recentTraces: [],
      updatedAt: "2026-12-25T00:00:03Z",
    };
    getCaptainLiveStateMock.mockResolvedValue(liveState);

    const workstreams: CaptainWorkstreamSummary[] = [
      {
        sessionId: "ws-1",
        title: "Auth Backend",
        projectId: "proj-1",
        projectName: "Helix",
        agentConnectionId: null,
        worktreePath: "/tmp/wt-auth",
        worktreeBranch: "feat/auth",
        isRunning: true,
        hasPendingPermission: false,
        hasPendingQuestion: false,
        lastMessagePreview: "Running cargo test...",
        createdAt: "2026-12-25T00:00:02Z",
        updatedAt: "2026-12-25T00:00:03Z",
      },
    ];
    listCaptainWorkstreamsMock.mockResolvedValue(workstreams);
    respondPermissionMock.mockResolvedValue(undefined);
  });

  it("renders clean Captain thread, workstreams drawer, internal log panel, live captain-message, and forwarded child permissions", async () => {
    const onOpenSession = vi.fn();

    render(
      <SessionView
        session={captainSession}
        settings={DEFAULT_SETTINGS}
        onOpenSession={onOpenSession}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("session-captain-badge")).toBeTruthy();
      expect(screen.getByText("Workstreams Launched")).toBeTruthy();
    });

    // Internal thought is hidden from main chat by default
    expect(
      screen.queryByText("Internal reasoning hidden from main chat."),
    ).toBeNull();

    // Status bar shows live Captain summary
    expect(screen.getByTestId("captain-status-bar")).toBeTruthy();
    expect(screen.getByText("Monitoring 1 active workstream…")).toBeTruthy();

    // Live captain-message event appends cleanly
    act(() => {
      const ev: CaptainMessageEvent = {
        sessionId: "cap-1",
        message: {
          id: "m-cap-2",
          session_id: "cap-1",
          role: "assistant",
          content: "Auth Backend passed all tests!",
          visibility: "visible",
          metadata_json: JSON.stringify({
            captainMessageKind: "milestone",
            title: "Auth Ready",
          }),
          created_at: "2026-12-25T00:01:00Z",
        },
      };
      emitEvent("captain-message", ev);
    });

    await waitFor(() => {
      expect(screen.getByText("Auth Ready")).toBeTruthy();
      expect(screen.getByText("Auth Backend passed all tests!")).toBeTruthy();
    });

    // Live captain-status update updates status bar
    act(() => {
      const statusEv: CaptainStatusEvent = {
        sessionId: "cap-1",
        state: "thinking",
        summary: "Captain is synthesizing results…",
        activeChildCount: 1,
        activeTurnKind: "wakeup",
        consecutiveWakeups: 2,
        loopGuardPaused: false,
        updatedAt: "2026-12-25T00:01:05Z",
      };
      emitEvent("captain-status", statusEv);
    });
    expect(
      screen.getByText("Captain is synthesizing results…"),
    ).toBeTruthy();

    // Forwarded child permission appears inline with workstream attribution
    act(() => {
      const permEv: PermissionRequestEvent = {
        requestId: "perm-child-1",
        sessionId: "ws-1",
        parentSessionId: "cap-1",
        childSessionTitle: "Auth Backend",
        childWorktreeBranch: "feat/auth",
        title: "Run git push",
        toolName: "run_command",
        kind: "execute",
        options: [
          { optionId: "allow", name: "Allow", kind: "allow_once" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      };
      emitEvent("acp-permission-request", permEv);
    });

    await waitFor(() => {
      expect(screen.getByText("Workstream: Auth Backend")).toBeTruthy();
      expect(screen.getByTestId("captain-needs-attention-banner")).toBeTruthy();
    });

    // Open Active Workstreams Drawer
    fireEvent.click(screen.getByTestId("captain-workstreams-toggle"));
    await waitFor(() => {
      expect(screen.getByTestId("captain-workstreams-drawer")).toBeTruthy();
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Open workstream Auth Backend" }),
    );
    expect(onOpenSession).toHaveBeenCalledWith("ws-1");

    // Open Captain Internal Log side panel
    fireEvent.click(screen.getByTestId("captain-internal-log-toggle"));
    await waitFor(() => {
      expect(screen.getByTestId("captain-internal-log-panel")).toBeTruthy();
      expect(
        screen.getByText("Internal reasoning hidden from main chat."),
      ).toBeTruthy();
    });
  });

  it("resets Captain state and auto-refreshes internal log when switching between two Captain sessions", async () => {
    const capA: Session = {
      id: "cap-a",
      project_id: "proj-1",
      title: "Captain Alpha",
      session_kind: "captain",
      agent_connection_id: null,
      acp_session_id: null,
      created_at: "2026-12-25T00:00:00Z",
      updated_at: "2026-12-25T00:00:00Z",
    };
    const capB: Session = {
      id: "cap-b",
      project_id: null,
      title: "Captain Beta",
      session_kind: "captain",
      agent_connection_id: null,
      acp_session_id: null,
      created_at: "2026-12-25T00:00:00Z",
      updated_at: "2026-12-25T00:00:00Z",
    };

    const internalA: Message = {
      id: "int-a",
      session_id: "cap-a",
      role: "thought",
      content: "Alpha secret internal reasoning",
      visibility: "internal",
      created_at: "2026-12-25T00:00:01Z",
    };
    const internalB: Message = {
      id: "int-b",
      session_id: "cap-b",
      role: "thought",
      content: "Beta fresh internal reasoning",
      visibility: "internal",
      created_at: "2026-12-25T00:00:02Z",
    };

    listMessagesMock.mockImplementation(
      async (sid: string, includeInternal?: boolean) => {
        if (sid === "cap-a") return includeInternal ? [internalA] : [];
        if (sid === "cap-b") return includeInternal ? [internalB] : [];
        return [];
      },
    );
    getCaptainLiveStateMock.mockImplementation(async (sid: string) => ({
      sessionId: sid,
      state: "idle",
      summary: sid === "cap-a" ? "Alpha summary" : "Beta summary",
      activeChildCount: 0,
      activeTurnKind: null,
      consecutiveWakeups: 0,
      loopGuardPaused: false,
      recentTraces: [],
      updatedAt: "2026-12-25T00:00:00Z",
    }));
    listCaptainWorkstreamsMock.mockResolvedValue([]);

    const { rerender } = render(
      <SessionView
        session={capA}
        settings={DEFAULT_SETTINGS}
        onOpenSession={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("captain-internal-log-toggle"));
    await waitFor(() => {
      expect(screen.getByText("Alpha secret internal reasoning")).toBeTruthy();
    });

    // Switch directly to Captain B
    rerender(
      <SessionView
        session={capB}
        settings={DEFAULT_SETTINGS}
        onOpenSession={vi.fn()}
      />,
    );

    // Alpha's stale log must be cleared immediately
    await waitFor(() => {
      expect(screen.queryByText("Alpha secret internal reasoning")).toBeNull();
    });

    // Opening Captain B's internal log loads Beta's persisted internal trace
    fireEvent.click(screen.getByTestId("captain-internal-log-toggle"));
    await waitFor(() => {
      expect(screen.getByText("Beta fresh internal reasoning")).toBeTruthy();
      expect(screen.queryByText("Alpha secret internal reasoning")).toBeNull();
    });
  });
});
