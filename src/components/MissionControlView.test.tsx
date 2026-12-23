import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MissionControlView from "./MissionControlView";
import * as api from "../api";
import type {
  CrossProjectQueuedTask,
  Project,
  ProjectActivitySummary,
  TaskDiffDetail,
} from "../types";

vi.mock("../api", () => ({
  getProjectActivityRollup: vi.fn(),
  listAllQueuedTasks: vi.fn(),
  getGlobalTaskQueueState: vi.fn(),
  pauseAllTaskQueues: vi.fn(),
  resumeAllTaskQueues: vi.fn(),
  respondPermission: vi.fn(),
  resolvePermissionAction: vi.fn(),
  listActionNeededItems: vi.fn(),
  answerSessionQuestion: vi.fn(),
  replyToNotification: vi.fn(),
  dismissNotification: vi.fn(),
  snoozeSession: vi.fn(),
  retryTeamworkTask: vi.fn(),
  resumeTeamworkRun: vi.fn(),
  approveQueuedTask: vi.fn(),
  cancelQueuedTask: vi.fn(),
  retryQueuedTask: vi.fn(),
  getQueuedTaskDiff: vi.fn(),
  updateProjectTaskQueueConfig: vi.fn(),
  processTaskQueueNow: vi.fn(),
  createQueuedTask: vi.fn(),
  onProjectActivityUpdated: vi.fn().mockResolvedValue(() => {}),
  onGlobalTaskQueueStateUpdated: vi.fn().mockResolvedValue(() => {}),
  onInboxUpdated: vi.fn().mockResolvedValue(() => {}),
}));

vi.mock("../backend", () => ({
  backendListen: vi.fn().mockResolvedValue(() => {}),
}));

const sampleProjects: Project[] = [
  {
    id: "p-attn",
    name: "Payments",
    description: "Billing service",
    instructions: "",
    working_dir: "C:\\payments",
    default_agent_connection_id: null,
    default_config_options: "{}",
    permission_policy: "ask",
    lifecycle_status: "active",
    pinned: true,
    group_name: "Work",
    sort_order: 0,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-03T00:00:00Z",
  },
  {
    id: "p-busy",
    name: "Search",
    description: "Indexer",
    instructions: "",
    working_dir: "C:\\search",
    default_agent_connection_id: null,
    default_config_options: "{}",
    permission_policy: "ask",
    lifecycle_status: "active",
    pinned: false,
    group_name: "Work",
    sort_order: 1,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-03T00:00:00Z",
  },
  {
    id: "p-idle",
    name: "Docs",
    description: "Static docs",
    instructions: "",
    working_dir: "C:\\docs",
    default_agent_connection_id: null,
    default_config_options: "{}",
    permission_policy: "ask",
    lifecycle_status: "active",
    pinned: false,
    group_name: "Side",
    sort_order: 2,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-02T00:00:00Z",
  },
  {
    id: "p-paused",
    name: "Legacy",
    description: "Paused service",
    instructions: "",
    working_dir: "C:\\legacy",
    default_agent_connection_id: null,
    default_config_options: "{}",
    permission_policy: "ask",
    lifecycle_status: "paused",
    pinned: false,
    group_name: null,
    sort_order: 3,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const sampleRollup: ProjectActivitySummary[] = [
  {
    projectId: "p-attn",
    lifecycleStatus: "active",
    pinned: true,
    groupName: "Work",
    sortOrder: 0,
    accentColor: null,
    runningSessionsCount: 1,
    runningTasksCount: 0,
    queuedTasksCount: 2,
    needsReviewTasksCount: 1,
    pendingPermissionsCount: 1,
    needsAttentionCount: 2,
    lastActivityAt: "2026-01-03T12:00:00Z",
    autoStart: true,
    maxConcurrency: 2,
    healthState: "needs_you",
    activeSessions: [
      {
        sessionId: "s-pay-1",
        title: "Fix Stripe webhook",
        isTeamwork: false,
        hasPendingPermission: true,
      },
    ],
    runningTasks: [],
    needsReviewTasks: [
      {
        taskId: "t-rev-1",
        title: "Add idempotency key",
        status: "needs_review",
        sessionId: "s-pay-2",
        worktreeBranch: "task/idempotency",
        prUrl: null,
      },
    ],
    pendingPermissions: [
      {
        requestId: "req-1",
        sessionId: "s-pay-1",
        projectId: "p-attn",
        toolName: "run_command",
        eventPayload: {
          options: [{ optionId: "allow_once", name: "Allow once", kind: "allow_once" }],
        },
      },
    ],
  },
  {
    projectId: "p-busy",
    lifecycleStatus: "active",
    pinned: false,
    groupName: "Work",
    sortOrder: 1,
    accentColor: null,
    runningSessionsCount: 1,
    runningTasksCount: 1,
    queuedTasksCount: 1,
    needsReviewTasksCount: 0,
    pendingPermissionsCount: 0,
    needsAttentionCount: 0,
    lastActivityAt: "2026-01-03T11:00:00Z",
    autoStart: false,
    maxConcurrency: 1,
    healthState: "busy",
    activeSessions: [],
    runningTasks: [
      {
        taskId: "t-run-1",
        title: "Rebuild inverted index",
        status: "running",
        sessionId: "s-search-1",
        worktreeBranch: null,
        prUrl: null,
      },
    ],
    needsReviewTasks: [],
    pendingPermissions: [],
  },
  {
    projectId: "p-idle",
    lifecycleStatus: "active",
    pinned: false,
    groupName: "Side",
    sortOrder: 2,
    accentColor: null,
    runningSessionsCount: 0,
    runningTasksCount: 0,
    queuedTasksCount: 0,
    needsReviewTasksCount: 0,
    pendingPermissionsCount: 0,
    needsAttentionCount: 0,
    lastActivityAt: "2026-01-02T09:00:00Z",
    autoStart: true,
    maxConcurrency: 1,
    healthState: "idle",
    activeSessions: [],
    runningTasks: [],
    needsReviewTasks: [],
    pendingPermissions: [],
  },
  {
    projectId: "p-paused",
    lifecycleStatus: "paused",
    pinned: false,
    groupName: null,
    sortOrder: 3,
    accentColor: null,
    runningSessionsCount: 0,
    runningTasksCount: 0,
    queuedTasksCount: 0,
    needsReviewTasksCount: 0,
    pendingPermissionsCount: 0,
    needsAttentionCount: 0,
    lastActivityAt: "2026-01-01T00:00:00Z",
    autoStart: true,
    maxConcurrency: 1,
    healthState: "paused",
    activeSessions: [],
    runningTasks: [],
    needsReviewTasks: [],
    pendingPermissions: [],
  },
];

const sampleTasks: CrossProjectQueuedTask[] = [
  {
    id: "t-rev-1",
    projectId: "p-attn",
    projectName: "Payments",
    projectLifecycleStatus: "active",
    projectAccentColor: null,
    title: "Add idempotency key",
    description: "",
    prompt: "Add idempotency keys to webhook handler",
    status: "needs_review",
    priority: 1,
    position: 0,
    executionMode: "prompt",
    configOptionsJson: "{}",
    useWorktree: true,
    worktreeBranch: "task/idempotency",
    sessionId: "s-pay-2",
    attemptCount: 1,
    maxRetries: 1,
    createdAt: "2026-01-03T10:00:00Z",
    updatedAt: "2026-01-03T11:30:00Z",
  },
  {
    id: "t-run-1",
    projectId: "p-busy",
    projectName: "Search",
    projectLifecycleStatus: "active",
    projectAccentColor: null,
    title: "Rebuild inverted index",
    description: "",
    prompt: "Rebuild index",
    status: "running",
    priority: 0,
    position: 1,
    executionMode: "prompt",
    configOptionsJson: "{}",
    useWorktree: false,
    sessionId: "s-search-1",
    attemptCount: 1,
    maxRetries: 1,
    createdAt: "2026-01-03T10:00:00Z",
    updatedAt: "2026-01-03T11:00:00Z",
  },
];

const sampleDiff: TaskDiffDetail = {
  taskId: "t-rev-1",
  branch: "task/idempotency",
  worktreePath: "C:\\payments\\.wt",
  summary: {
    filesChanged: 1,
    insertions: 12,
    deletions: 2,
    branch: "task/idempotency",
  },
  files: [
    {
      path: "src/webhook.ts",
      status: "modified",
      insertions: 12,
      deletions: 2,
      patch: "+const key = req.headers['idempotency-key'];",
    },
  ],
};

describe("MissionControlView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.removeItem("helix_mc_view_mode");
    vi.mocked(api.getProjectActivityRollup).mockResolvedValue(sampleRollup);
    vi.mocked(api.listAllQueuedTasks).mockResolvedValue(sampleTasks);
    vi.mocked(api.getGlobalTaskQueueState).mockResolvedValue({
      globalPaused: false,
    });
    vi.mocked(api.pauseAllTaskQueues).mockResolvedValue({ globalPaused: true });
    vi.mocked(api.resumeAllTaskQueues).mockResolvedValue({
      globalPaused: false,
    });
    vi.mocked(api.respondPermission).mockResolvedValue(undefined);
    vi.mocked(api.resolvePermissionAction).mockResolvedValue(undefined);
    vi.mocked(api.listActionNeededItems).mockResolvedValue(null as never);
    vi.mocked(api.approveQueuedTask).mockResolvedValue(sampleTasks[0]);
    vi.mocked(api.getQueuedTaskDiff).mockResolvedValue(sampleDiff);
    vi.mocked(api.updateProjectTaskQueueConfig).mockResolvedValue({
      projectId: "p-busy",
      maxConcurrency: 1,
      autoStart: true,
      defaultUseWorktree: true,
      updatedAt: "2026-01-03T12:00:00Z",
    });
    vi.mocked(api.processTaskQueueNow).mockResolvedValue([]);
    vi.mocked(api.createQueuedTask).mockResolvedValue(sampleTasks[1]);
  });

  it("renders Needs You strip, groups projects by health state, and supports Quick Approve, Auto-run toggle, Quick Enqueue, and Table view", async () => {
    const user = userEvent.setup();
    const onOpenProject = vi.fn();
    const onOpenSession = vi.fn();
    const onCreateSession = vi.fn();

    render(
      <MissionControlView
        projects={sampleProjects}
        onOpenProject={onOpenProject}
        onOpenSession={onOpenSession}
        onCreateSession={onCreateSession}
      />,
    );

    // Wait for Needs You strip to render
    const needsYou = await screen.findByTestId("mc-needs-you-strip");
    expect(within(needsYou).getByText("run_command")).toBeInTheDocument();
    expect(within(needsYou).getByText("Add idempotency key")).toBeInTheDocument();

    // Quick approve pending permission (via shared ActionNeededCard)
    const permCard = screen.getByTestId("mc-needs-you-perm-req-1");
    await user.click(within(permCard).getByRole("button", { name: /Quick Approve/i }));
    expect(api.resolvePermissionAction).toHaveBeenCalledWith("req-1", "allow_once");

    // Jump to active session from Needs You
    await user.click(within(permCard).getByRole("button", { name: "Jump" }));
    expect(onOpenSession).toHaveBeenCalledWith("s-pay-1", "p-attn");

    // Projects are grouped into Needs Attention -> Busy -> Idle -> Paused / Archived
    expect(screen.getByTestId("mc-section-needs-attention")).toHaveTextContent("Payments");
    expect(screen.getByTestId("mc-section-busy")).toHaveTextContent("Search");
    expect(screen.getByTestId("mc-section-idle")).toHaveTextContent("Docs");
    expect(screen.getByTestId("mc-section-paused-archived")).toHaveTextContent("Legacy");

    // Toggle Auto-run on Search project
    await user.click(
      screen.getByRole("switch", { name: "Auto-run queue for Search" }),
    );
    expect(api.updateProjectTaskQueueConfig).toHaveBeenCalledWith("p-busy", {
      autoStart: true,
    });

    // Quick enqueue inline prompt on Docs project
    const enqueueInput = screen.getByLabelText("Quick enqueue for Docs");
    await user.type(enqueueInput, "Update API reference docs");
    await user.click(screen.getByRole("button", { name: "Enqueue task in Docs" }));
    expect(api.createQueuedTask).toHaveBeenCalledWith({
      projectId: "p-idle",
      title: "Update API reference docs",
      prompt: "Update API reference docs",
    });

    // Toggle Cards -> Table view
    await user.click(screen.getByRole("button", { name: "Table view" }));
    expect(screen.getByTestId("mc-project-row-p-attn")).toBeInTheDocument();
    expect(localStorage.getItem("helix_mc_view_mode")).toBe("table");
  });

  it("renders cross-project Task Queue tab with global pause/resume and inline needs_review diff approval", async () => {
    const user = userEvent.setup();

    render(
      <MissionControlView
        projects={sampleProjects}
        onOpenProject={vi.fn()}
        onOpenSession={vi.fn()}
        onCreateSession={vi.fn()}
      />,
    );

    await screen.findByTestId("mc-needs-you-strip");

    // Switch to Task Queue sub-tab
    await user.click(screen.getByRole("tab", { name: /Task Queue/i }));
    expect(screen.getByTestId("mc-task-queue-tab")).toBeInTheDocument();
    expect(screen.getByTestId("mc-task-item-t-rev-1")).toHaveTextContent(
      "Add idempotency key",
    );
    expect(screen.getByTestId("mc-task-item-t-run-1")).toHaveTextContent(
      "Rebuild inverted index",
    );

    // Pause all queues globally
    vi.mocked(api.getGlobalTaskQueueState).mockResolvedValue({
      globalPaused: true,
    });
    await user.click(screen.getByRole("button", { name: /Pause All Queues/i }));
    expect(api.pauseAllTaskQueues).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.getByTestId("mc-global-paused-badge")).toBeInTheDocument();
    });

    // Inline diff review on needs_review task
    const revRow = screen.getByTestId("mc-task-item-t-rev-1");
    await user.click(within(revRow).getByRole("button", { name: /Review Diff/i }));
    expect(api.getQueuedTaskDiff).toHaveBeenCalledWith("t-rev-1");
    expect(await screen.findByText("src/webhook.ts")).toBeInTheDocument();

    // Approve needs_review task
    await user.click(within(revRow).getByRole("button", { name: /^Approve$/i }));
    expect(api.approveQueuedTask).toHaveBeenCalledWith("t-rev-1", false);
  });

  it("shows Pick from Issues on idle project cards and calls onOpenProjectIssues", async () => {
    const user = userEvent.setup();
    const onOpenProjectIssues = vi.fn();

    render(
      <MissionControlView
        projects={sampleProjects}
        onOpenProject={vi.fn()}
        onOpenSession={vi.fn()}
        onCreateSession={vi.fn()}
        onOpenProjectIssues={onOpenProjectIssues}
      />,
    );

    const idleCard = await screen.findByTestId("mc-project-card-p-idle");
    const pickBtn = within(idleCard).getByRole("button", {
      name: /Pick from Issues/i,
    });
    await user.click(pickBtn);
    expect(onOpenProjectIssues).toHaveBeenCalledWith("p-idle");
  });

  it("renders initialActionNeededItems immediately before listActionNeededItems resolves", () => {
    vi.mocked(api.listActionNeededItems).mockReturnValue(new Promise(() => {}));

    render(
      <MissionControlView
        projects={sampleProjects}
        initialActionNeededItems={[
          {
            id: "question:s-pay-1:m-1",
            kind: "pending_question",
            projectId: "p-attn",
            projectName: "Payments",
            projectAccentColor: null,
            sessionId: "s-pay-1",
            sessionTitle: "Fix Stripe webhook",
            title: "Cached question title",
            subtitle: "Waiting for your answer",
            createdAt: "2026-01-03T11:55:00Z",
            payload: { sessionId: "s-pay-1", messageId: "m-1", questions: {} },
          },
        ]}
        onOpenProject={vi.fn()}
        onOpenSession={vi.fn()}
        onCreateSession={vi.fn()}
      />,
    );

    const needsYou = screen.getByTestId("mc-needs-you-strip");
    expect(within(needsYou).getByText("Cached question title")).toBeInTheDocument();
  });
});
