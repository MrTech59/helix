import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import UnifiedInboxView from "./UnifiedInboxView";
import * as api from "../api";
import type {
  ActionNeededItem,
  InboxSummary,
  Notification,
  Project,
} from "../types";

vi.mock("../api", () => ({
  getInboxSummary: vi.fn(),
  listMessagesForSession: vi.fn().mockResolvedValue([]),
  listNotifications: vi.fn(),
  resolvePermissionAction: vi.fn(),
  respondPermission: vi.fn(),
  answerSessionQuestion: vi.fn(),
  replyToNotification: vi.fn(),
  retryTeamworkTask: vi.fn(),
  resumeTeamworkRun: vi.fn(),
  approveQueuedTask: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
  dismissNotification: vi.fn(),
  dismissAllNotifications: vi.fn(),
  snoozeSession: vi.fn(),
  unsnoozeSession: vi.fn(),
  onInboxUpdated: vi.fn().mockResolvedValue(() => {}),
  onNotificationCreated: vi.fn().mockResolvedValue(() => {}),
  onNotificationUpdated: vi.fn().mockResolvedValue(() => {}),
  onSessionSnoozeUpdated: vi.fn().mockResolvedValue(() => {}),
}));

const sampleProjects: Project[] = [
  {
    id: "p1",
    name: "Payments",
    description: "",
    instructions: "",
    working_dir: "C:\\payments",
    default_agent_connection_id: null,
    default_config_options: "{}",
    permission_policy: "ask",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const sampleActionItems: ActionNeededItem[] = [
  {
    id: "perm:req-1",
    kind: "pending_permission",
    projectId: "p1",
    projectName: "Payments",
    projectAccentColor: null,
    sessionId: "s-perm",
    sessionTitle: "Fix Stripe webhook",
    title: "run_command",
    subtitle: "Tool permission requested",
    createdAt: "2026-01-03T12:00:00Z",
    payload: {
      requestId: "req-1",
      sessionId: "s-perm",
      toolName: "run_command",
      eventPayload: { rawInput: { command: "npm test" } },
    },
  },
  {
    id: "question:s-q:m-1",
    kind: "pending_question",
    projectId: "p1",
    projectName: "Payments",
    projectAccentColor: null,
    sessionId: "s-q",
    sessionTitle: "Refactor checkout",
    title: "Agent asked a question",
    subtitle: null,
    createdAt: "2026-01-03T11:55:00Z",
    payload: {
      sessionId: "s-q",
      messageId: "m-1",
      questions: [
        {
          question: "Which currency format should we use?",
          options: [{ label: "Cents (integer)", value: "Use cents integer" }],
        },
      ],
    },
  },
  {
    id: "teamwork:tw-task-1",
    kind: "teamwork_blocked",
    projectId: "p1",
    projectName: "Payments",
    projectAccentColor: null,
    sessionId: "s-tw",
    sessionTitle: "Teamwork Run",
    title: "Implement webhook retries",
    subtitle: "Merge conflict",
    createdAt: "2026-01-03T11:50:00Z",
    payload: {
      runId: "run-1",
      taskId: "tw-task-1",
      taskKey: "T2",
      role: "backend_engineer",
      taskStatus: "failed",
      runStatus: "paused",
      sessionId: "s-tw",
      workerSessionId: "s-worker-2",
      worktreeMergeError: "Conflict in src/webhook.rs",
      canRetry: true,
      canResume: true,
    },
  },
  {
    id: "task_review:qt-1",
    kind: "task_needs_review",
    projectId: "p1",
    projectName: "Payments",
    projectAccentColor: null,
    sessionId: "s-rev",
    sessionTitle: "Add idempotency",
    title: "Add idempotency key",
    subtitle: "Needs review",
    createdAt: "2026-01-03T11:45:00Z",
    payload: {
      taskId: "qt-1",
      title: "Add idempotency key",
      status: "needs_review",
      sessionId: "s-rev",
      worktreeBranch: "task/idempotency",
    },
  },
  {
    id: "notif:n-act-1",
    kind: "agent_notification",
    projectId: "p1",
    projectName: "Payments",
    projectAccentColor: null,
    sessionId: "s-notif",
    sessionTitle: "Deploy check",
    title: "Need staging credentials",
    subtitle: null,
    createdAt: "2026-01-03T11:40:00Z",
    payload: {
      notificationId: "n-act-1",
      kind: "agent_notify",
      urgency: "action_needed",
      title: "Need staging credentials",
      body: "Please confirm the staging key before continuing.",
    },
  },
];

const sampleSummary: InboxSummary = {
  actionNeededCount: sampleActionItems.length,
  unreadNotificationsCount: 2,
  totalBadgeCount: 6,
  snoozedSessionsCount: 1,
  actionNeeded: sampleActionItems,
  snoozedSessions: [
    {
      sessionId: "s-snoozed",
      projectId: "p1",
      projectName: "Payments",
      title: "Later cleanup",
      snoozedUntil: "2026-12-24T09:00:00Z",
    },
  ],
};

const sampleNotifications: Notification[] = [
  {
    id: "n-act-1",
    projectId: "p1",
    sessionId: "s-notif",
    kind: "agent_notify",
    urgency: "action_needed",
    title: "Need staging credentials",
    body: "Please confirm the staging key before continuing.",
    actionPayloadJson: null,
    readAt: null,
    dismissedAt: null,
    createdAt: "2026-01-03T11:40:00Z",
  },
  {
    id: "n-info-1",
    projectId: "p1",
    sessionId: null,
    kind: "automation",
    urgency: "info",
    title: "Nightly build succeeded",
    body: "All 142 tests passed.",
    actionPayloadJson: null,
    readAt: null,
    dismissedAt: null,
    createdAt: "2026-01-03T10:00:00Z",
  },
];

describe("UnifiedInboxView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getInboxSummary).mockResolvedValue(sampleSummary);
    vi.mocked(api.listNotifications).mockResolvedValue(sampleNotifications);
    vi.mocked(api.resolvePermissionAction).mockResolvedValue(undefined);
    vi.mocked(api.answerSessionQuestion).mockResolvedValue({
      sessionId: "s-q",
      messageId: "m-2",
      answered: true,
    });
    vi.mocked(api.retryTeamworkTask).mockResolvedValue({} as never);
    vi.mocked(api.resumeTeamworkRun).mockResolvedValue({} as never);
    vi.mocked(api.approveQueuedTask).mockResolvedValue({} as never);
    vi.mocked(api.replyToNotification).mockResolvedValue({
      notification: sampleNotifications[0],
      sessionId: "s-notif",
      messageId: "m-3",
    });
    vi.mocked(api.dismissNotification).mockResolvedValue(sampleNotifications[0]);
    vi.mocked(api.markNotificationRead).mockResolvedValue({
      ...sampleNotifications[1],
      readAt: "2026-01-03T12:05:00Z",
    });
    vi.mocked(api.markAllNotificationsRead).mockResolvedValue(2);
    vi.mocked(api.dismissAllNotifications).mockResolvedValue(2);
    vi.mocked(api.unsnoozeSession).mockResolvedValue({} as never);
  });

  it("renders all 5 Action Needed card kinds and resolves them inline", async () => {
    const user = userEvent.setup();
    const onOpenSession = vi.fn();

    render(
      <UnifiedInboxView
        projects={sampleProjects}
        onOpenSession={onOpenSession}
      />,
    );

    const list = await screen.findByTestId("inbox-action-list");
    expect(within(list).getByText("run_command")).toBeInTheDocument();
    expect(within(list).getByText("npm test")).toBeInTheDocument();
    expect(
      within(list).getByText("Which currency format should we use?"),
    ).toBeInTheDocument();
    expect(
      within(list).getByText("Conflict in src/webhook.rs"),
    ).toBeInTheDocument();
    expect(within(list).getByText("Add idempotency key")).toBeInTheDocument();
    expect(
      within(list).getByText("Need staging credentials"),
    ).toBeInTheDocument();

    // 1. Permission Allow Once
    const permCard = screen.getByTestId("action-needed-card-perm:req-1");
    await user.click(
      within(permCard).getByRole("button", { name: /Allow Once/i }),
    );
    expect(api.resolvePermissionAction).toHaveBeenCalledWith(
      "req-1",
      "allow_once",
    );

    // 2. Question inline option click
    const qCard = screen.getByTestId("action-needed-card-question:s-q:m-1");
    await user.click(
      within(qCard).getByRole("button", { name: "Cents (integer)" }),
    );
    expect(api.answerSessionQuestion).toHaveBeenCalledWith(
      "s-q",
      "Use cents integer",
    );

    // 3. Teamwork blocked retry & jump
    const twCard = screen.getByTestId("action-needed-card-teamwork:tw-task-1");
    await user.click(within(twCard).getByRole("button", { name: /Retry/i }));
    expect(api.retryTeamworkTask).toHaveBeenCalledWith("tw-task-1");
    await user.click(within(twCard).getByRole("button", { name: /Jump/i }));
    expect(onOpenSession).toHaveBeenCalledWith("s-worker-2", "p1");

    // 4. Task needs review approve & merge
    const revCard = screen.getByTestId("action-needed-card-task_review:qt-1");
    await user.click(
      within(revCard).getByRole("button", { name: /Approve & Merge/i }),
    );
    expect(api.approveQueuedTask).toHaveBeenCalledWith("qt-1", true);

    // 5. Agent notification inline reply
    const notifCard = screen.getByTestId("action-needed-card-notif:n-act-1");
    await user.type(
      within(notifCard).getByLabelText("Reply to Need staging credentials"),
      "Use staging-v2",
    );
    await user.click(within(notifCard).getByRole("button", { name: /Reply/i }));
    expect(api.replyToNotification).toHaveBeenCalledWith(
      "n-act-1",
      "Use staging-v2",
    );
  });

  it("supports keyboard navigation (ArrowDown, Enter, A quick approve)", async () => {
    const onOpenSession = vi.fn();

    render(
      <UnifiedInboxView
        projects={sampleProjects}
        onOpenSession={onOpenSession}
      />,
    );

    await screen.findByTestId("inbox-action-list");

    // First item selected by default: pressing 'a' quick-approves req-1
    fireEvent.keyDown(window, { key: "a" });
    expect(api.resolvePermissionAction).toHaveBeenCalledWith(
      "req-1",
      "allow_once",
    );

    // ArrowDown moves selection to second item (pending_question s-q), Enter jumps
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onOpenSession).toHaveBeenCalledWith("s-q", "p1");
  });

  it("renders Notifications tab actions and Snoozed sessions drawer", async () => {
    const user = userEvent.setup();
    const onOpenSession = vi.fn();

    render(
      <UnifiedInboxView
        projects={sampleProjects}
        onOpenSession={onOpenSession}
      />,
    );

    await screen.findByTestId("inbox-action-list");

    // Expand Snoozed section & unsnooze
    const snoozedSection = screen.getByTestId("inbox-snoozed-section");
    await user.click(
      within(snoozedSection).getByRole("button", { name: /Snoozed Sessions/i }),
    );
    await user.click(
      within(snoozedSection).getByRole("button", { name: "Unsnooze" }),
    );
    expect(api.unsnoozeSession).toHaveBeenCalledWith("s-snoozed");

    // Switch to Notifications tab
    await user.click(screen.getByRole("tab", { name: /Notifications/i }));
    const notifList = await screen.findByTestId("inbox-notifications-list");
    expect(
      within(notifList).getByText("Nightly build succeeded"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Mark all read/i }));
    expect(api.markAllNotificationsRead).toHaveBeenCalledWith(null);

    await user.click(screen.getByRole("button", { name: /Dismiss all/i }));
    expect(api.dismissAllNotifications).toHaveBeenCalledWith(null);
  });

  it("refreshes in real time when inbox:updated event fires", async () => {
    let inboxHandler: ((e: { reason: string; projectId: string | null; sessionId: string | null }) => void) | null = null;
    vi.mocked(api.onInboxUpdated).mockImplementation(async (cb) => {
      inboxHandler = cb;
      return () => {};
    });

    const onInboxSummaryChange = vi.fn();
    render(
      <UnifiedInboxView
        projects={sampleProjects}
        onOpenSession={vi.fn()}
        onInboxSummaryChange={onInboxSummaryChange}
      />,
    );

    await screen.findByTestId("inbox-action-list");
    expect(onInboxSummaryChange).toHaveBeenCalledWith(sampleSummary);

    vi.mocked(api.getInboxSummary).mockResolvedValueOnce({
      ...sampleSummary,
      actionNeededCount: 0,
      totalBadgeCount: 0,
      actionNeeded: [],
    });

    await act(async () => {
      inboxHandler?.({ reason: "permission_resolved", projectId: "p1", sessionId: "s-perm" });
    });

    expect(await screen.findByTestId("inbox-action-empty")).toBeInTheDocument();
  });

  it("shows loading state instead of 'All caught up' while fetching, and hydrates immediately from initialSummary", () => {
    vi.mocked(api.getInboxSummary).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.listNotifications).mockReturnValue(new Promise(() => {}));

    const { unmount } = render(
      <UnifiedInboxView
        projects={sampleProjects}
        onOpenSession={vi.fn()}
      />,
    );

    expect(screen.getByTestId("inbox-action-loading")).toBeInTheDocument();
    expect(screen.queryByTestId("inbox-action-empty")).not.toBeInTheDocument();
    unmount();

    render(
      <UnifiedInboxView
        projects={sampleProjects}
        initialSummary={sampleSummary}
        onOpenSession={vi.fn()}
      />,
    );

    expect(screen.getByTestId("inbox-action-list")).toBeInTheDocument();
    expect(screen.getByTestId("inbox-tab-action-count")).toHaveTextContent("5");
  });

  it("offers a Notifications tab shortcut when Action Needed is empty but unread notifications remain", async () => {
    const user = userEvent.setup();
    vi.mocked(api.getInboxSummary).mockResolvedValue({
      actionNeededCount: 0,
      unreadNotificationsCount: 2,
      totalBadgeCount: 2,
      snoozedSessionsCount: 0,
      actionNeeded: [],
      snoozedSessions: [],
    });

    render(
      <UnifiedInboxView
        projects={sampleProjects}
        onOpenSession={vi.fn()}
      />,
    );

    const empty = await screen.findByTestId("inbox-action-empty");
    const notifBtn = within(empty).getByRole("button", {
      name: /View 2 unread notifications/i,
    });
    await user.click(notifBtn);
    expect(await screen.findByTestId("inbox-notifications-list")).toBeInTheDocument();
  });
});
