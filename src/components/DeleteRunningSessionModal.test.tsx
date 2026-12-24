import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import DeleteRunningSessionModal, {
  getRunningSessionDeleteContext,
} from "./DeleteRunningSessionModal";
import type { ProjectActivitySummary, Session } from "../types";

const BASE_SESSION: Session = {
  id: "sess-58",
  project_id: "proj-1",
  title: "[Task] #58: Tab overflow",
  agent_connection_id: "agent-1",
  acp_session_id: null,
  created_at: "2026-12-24T00:00:00Z",
  updated_at: "2026-12-24T00:00:00Z",
};

const BASE_PROJECT_ACTIVITY: ProjectActivitySummary = {
  projectId: "proj-1",
  lifecycleStatus: "active",
  pinned: false,
  groupName: null,
  sortOrder: 0,
  accentColor: null,
  runningSessionsCount: 1,
  runningTasksCount: 1,
  queuedTasksCount: 0,
  needsReviewTasksCount: 0,
  pendingPermissionsCount: 0,
  needsAttentionCount: 0,
  lastActivityAt: "2026-12-24T00:00:00Z",
  autoStart: true,
  maxConcurrency: 1,
  healthState: "busy",
  activeSessions: [
    {
      sessionId: "sess-58",
      title: "[Task] #58: Tab overflow",
      isTeamwork: true,
      hasPendingPermission: false,
      teamworkRunStatus: "running",
    },
  ],
  runningTasks: [
    {
      taskId: "task-58",
      title: "#58: Tab overflow",
      status: "running",
      sessionId: "sess-58",
      worktreeBranch: "helix/task-58",
      prUrl: null,
    },
  ],
  needsReviewTasks: [],
  pendingPermissions: [],
};

describe("DeleteRunningSessionModal & getRunningSessionDeleteContext", () => {
  it("returns null for an idle session", () => {
    const ctx = getRunningSessionDeleteContext(BASE_SESSION, {}, {});
    expect(ctx).toBeNull();
  });

  it("detects a session linked to a running Teamwork queued task", () => {
    const ctx = getRunningSessionDeleteContext(
      BASE_SESSION,
      {},
      { "proj-1": BASE_PROJECT_ACTIVITY },
    );
    expect(ctx).not.toBeNull();
    expect(ctx?.linkedTaskTitle).toBe("#58: Tab overflow");
    expect(ctx?.reason).toContain("Teamwork task queue run");
  });

  it("detects a session with an active prompt response", () => {
    const ctx = getRunningSessionDeleteContext(
      BASE_SESSION,
      { "sess-58": { isPromptLoading: true } },
      {},
    );
    expect(ctx).not.toBeNull();
    expect(ctx?.linkedTaskTitle).toBeNull();
    expect(ctx?.reason).toContain("active agent response");
  });

  it("renders confirmation dialog and invokes onCancel / onConfirm", () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const ctx = getRunningSessionDeleteContext(
      BASE_SESSION,
      {},
      { "proj-1": BASE_PROJECT_ACTIVITY },
    );

    render(
      <DeleteRunningSessionModal
        context={ctx}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByText("Delete running session?")).toBeInTheDocument();
    expect(
      screen.getByText(/cancel the linked queued task "#58: Tab overflow"/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Keep Running/i }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Stop & Delete/i }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
