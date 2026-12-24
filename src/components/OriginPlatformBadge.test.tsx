import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InboxSummary, Project, QueuedTask, Session } from "../types";

const apiMocks = vi.hoisted(() => ({
  getInboxSummary: vi.fn(),
  listNotifications: vi.fn(),
  onInboxUpdated: vi.fn(),
  onNotificationCreated: vi.fn(),
  onNotificationUpdated: vi.fn(),
  onSessionSnoozeUpdated: vi.fn(),
  listQueuedTasks: vi.fn(),
  getProjectTaskQueueConfig: vi.fn(),
  listAgentConnections: vi.fn(),
  listTeamPresets: vi.fn(),
  listWorkerNodes: vi.fn(),
  getPinnedSessions: vi.fn(),
  listMessagesForSession: vi.fn(),
}));

vi.mock("../api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api")>();
  return {
    ...actual,
    getInboxSummary: apiMocks.getInboxSummary,
    listNotifications: apiMocks.listNotifications,
    onInboxUpdated: apiMocks.onInboxUpdated,
    onNotificationCreated: apiMocks.onNotificationCreated,
    onNotificationUpdated: apiMocks.onNotificationUpdated,
    onSessionSnoozeUpdated: apiMocks.onSessionSnoozeUpdated,
    listQueuedTasks: apiMocks.listQueuedTasks,
    getProjectTaskQueueConfig: apiMocks.getProjectTaskQueueConfig,
    listAgentConnections: apiMocks.listAgentConnections,
    listTeamPresets: apiMocks.listTeamPresets,
    listWorkerNodes: apiMocks.listWorkerNodes,
    getPinnedSessions: apiMocks.getPinnedSessions,
    listMessagesForSession: apiMocks.listMessagesForSession,
  };
});

vi.mock("../backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../backend")>();
  return {
    ...actual,
    backendListen: vi.fn().mockResolvedValue(() => {}),
  };
});

import OriginPlatformBadge, { getOriginPlatform } from "./OriginPlatformBadge";
import ProjectSidebar from "./ProjectSidebar";
import SessionTabBar from "./SessionTabBar";
import UnifiedInboxView from "./UnifiedInboxView";
import TaskQueueBoard from "./TaskQueueBoard";

const PROJECT: Project = {
  id: "proj-1",
  name: "Helix Core",
  description: "",
  instructions: "",
  working_dir: "C:/dev/helix-acp",
  default_agent_connection_id: null,
  default_config_options: "{}",
  permission_policy: "ask",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const TG_SESSION: Session = {
  id: "sess-tg",
  project_id: null,
  title: "Telegram Dispatcher",
  agent_connection_id: null,
  acp_session_id: null,
  origin_connector_id: "conn-1",
  origin_platform: "telegram",
  created_at: "2026-12-24T10:00:00Z",
  updated_at: "2026-12-24T10:00:00Z",
};

const LOCAL_SESSION: Session = {
  id: "sess-local",
  project_id: null,
  title: "Desktop Chat",
  agent_connection_id: null,
  acp_session_id: null,
  created_at: "2026-12-24T10:00:00Z",
  updated_at: "2026-12-24T10:00:00Z",
};

describe("Telegram origin badges", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMocks.onInboxUpdated.mockResolvedValue(() => {});
    apiMocks.onNotificationCreated.mockResolvedValue(() => {});
    apiMocks.onNotificationUpdated.mockResolvedValue(() => {});
    apiMocks.onSessionSnoozeUpdated.mockResolvedValue(() => {});
    apiMocks.getPinnedSessions.mockResolvedValue([]);
    apiMocks.listMessagesForSession.mockResolvedValue([]);
    apiMocks.listAgentConnections.mockResolvedValue([]);
    apiMocks.listTeamPresets.mockResolvedValue([]);
    apiMocks.listWorkerNodes.mockResolvedValue([]);
    apiMocks.getProjectTaskQueueConfig.mockResolvedValue({
      projectId: "proj-1",
      maxConcurrency: 2,
      autoStart: true,
      defaultUseWorktree: true,
      updatedAt: "2026-12-24T10:00:00Z",
    });
  });

  it("extracts originPlatform from snake_case and camelCase records", () => {
    expect(getOriginPlatform({ origin_platform: "telegram" })).toBe("telegram");
    expect(getOriginPlatform({ originPlatform: "Telegram" })).toBe("telegram");
    expect(getOriginPlatform({})).toBeNull();

    render(<OriginPlatformBadge platform="telegram" />);
    expect(screen.getByTestId("origin-badge-telegram")).toHaveTextContent(
      "Telegram",
    );
  });

  it("renders Telegram origin badge in ProjectSidebar only for Telegram sessions", () => {
    render(
      <ProjectSidebar
        projects={[PROJECT]}
        sessionsByProject={{}}
        standaloneSessions={[TG_SESSION, LOCAL_SESSION]}
        selectedProjectId={null}
        openSessionIds={[]}
        focusedSessionId={null}
        sessionActivity={{}}
        agentConnections={[]}
        onSelectProject={vi.fn()}
        onCreateProject={vi.fn()}
        onOpenSession={vi.fn()}
        onCreateSession={vi.fn()}
        onCreateStandaloneSession={vi.fn()}
        onCreateQuickChat={vi.fn()}
        onRenameSession={vi.fn()}
        onDeleteSession={vi.fn()}
        onOpenBackends={vi.fn()}
        onOpenSettings={vi.fn()}
        activeBackendLabel="Local"
        darkMode={true}
        onToggleDarkMode={vi.fn()}
      />,
    );

    // Switch to Recent view so standalone sessions are visible immediately
    fireEvent.click(screen.getByRole("button", { name: "Recent" }));

    expect(
      screen.getByTestId("sidebar-origin-badge-sess-tg"),
    ).toHaveTextContent("Telegram");
    expect(
      screen.queryByTestId("sidebar-origin-badge-sess-local"),
    ).not.toBeInTheDocument();
  });

  it("renders Telegram origin badge in SessionTabBar only for Telegram sessions", () => {
    render(
      <SessionTabBar
        openSessions={[TG_SESSION, LOCAL_SESSION]}
        focusedSessionId="sess-tg"
        projects={[PROJECT]}
        agentConnections={[]}
        sessionActivity={{}}
        onSelectSession={vi.fn()}
        onCloseSession={vi.fn()}
      />,
    );

    expect(
      screen.getByTestId("tab-origin-badge-sess-tg"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("tab-origin-badge-sess-local"),
    ).not.toBeInTheDocument();
  });

  it("renders Telegram origin badge in UnifiedInboxView for Telegram-originated action items", async () => {
    const summary: InboxSummary = {
      actionNeededCount: 1,
      unreadNotificationsCount: 0,
      totalBadgeCount: 1,
      snoozedSessionsCount: 0,
      actionNeeded: [
        {
          id: "perm:req-1",
          kind: "pending_permission",
          projectId: null,
          projectName: null,
          projectAccentColor: null,
          sessionId: "sess-tg",
          sessionTitle: "Telegram Dispatcher",
          title: "run_command",
          subtitle: "Tool permission requested",
          createdAt: "2026-12-24T10:05:00Z",
          payload: {
            requestId: "req-1",
            sessionId: "sess-tg",
            toolName: "run_command",
          },
        },
      ],
      snoozedSessions: [],
    };
    apiMocks.getInboxSummary.mockResolvedValue(summary);
    apiMocks.listNotifications.mockResolvedValue([]);

    render(
      <UnifiedInboxView
        projects={[PROJECT]}
        sessions={[TG_SESSION, LOCAL_SESSION]}
        initialSummary={summary}
        onOpenSession={vi.fn()}
      />,
    );

    expect(
      await screen.findByTestId("inbox-origin-badge-perm:req-1"),
    ).toHaveTextContent("Telegram");
  });

  it("renders Telegram origin badge in TaskQueueBoard only for Telegram-originated tasks", async () => {
    const tasks: QueuedTask[] = [
      {
        id: "task-tg",
        projectId: "proj-1",
        title: "Fix Telegram webhook",
        description: "Enqueued via Telegram",
        prompt: "Fix it",
        status: "queued",
        priority: 1,
        position: 0,
        executionMode: "prompt",
        configOptionsJson: "{}",
        useWorktree: true,
        originConnectorId: "conn-1",
        originPlatform: "telegram",
        attemptCount: 0,
        maxRetries: 1,
        createdAt: "2026-12-24T10:00:00Z",
        updatedAt: "2026-12-24T10:00:00Z",
      },
      {
        id: "task-local",
        projectId: "proj-1",
        title: "Local refactor",
        description: "",
        prompt: "Refactor",
        status: "queued",
        priority: 2,
        position: 1,
        executionMode: "prompt",
        configOptionsJson: "{}",
        useWorktree: true,
        attemptCount: 0,
        maxRetries: 1,
        createdAt: "2026-12-24T10:00:00Z",
        updatedAt: "2026-12-24T10:00:00Z",
      },
    ];
    apiMocks.listQueuedTasks.mockResolvedValue(tasks);

    render(
      <TaskQueueBoard
        project={PROJECT}
        sourceControl={null}
        onOpenSession={vi.fn()}
      />,
    );

    expect(
      await screen.findByTestId("task-origin-badge-task-tg"),
    ).toHaveTextContent("Telegram");
    expect(
      screen.queryByTestId("task-origin-badge-task-local"),
    ).not.toBeInTheDocument();
  });
});
