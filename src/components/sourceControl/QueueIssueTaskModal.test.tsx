import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import QueueIssueTaskModal from "./QueueIssueTaskModal";
import * as api from "../../api";

vi.mock("../../api", () => ({
  createQueuedTaskFromIssue: vi.fn(),
  getProjectTaskQueueConfig: vi.fn(),
  listAgentConnections: vi.fn(),
  listTeamPresets: vi.fn(),
  listWorkerNodes: vi.fn(),
}));

describe("QueueIssueTaskModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getProjectTaskQueueConfig).mockResolvedValue({
      projectId: "p-1",
      maxConcurrency: 2,
      autoStart: true,
      defaultAgentConnectionId: "a-1",
      defaultTeamPresetId: "tp-1",
      defaultTargetNodeId: null,
      defaultUseWorktree: true,
      updatedAt: "2026-12-23T12:00:00Z",
    });
    vi.mocked(api.listAgentConnections).mockResolvedValue([
      {
        id: "a-1",
        name: "Claude Code",
        transport: "stdio",
        config: "{}",
        is_default: true,
        default_config_options: "{}",
        created_at: "2026-12-23T00:00:00Z",
      },
    ]);
    vi.mocked(api.listTeamPresets).mockResolvedValue([
      {
        id: "tp-1",
        name: "Full-Stack Squad",
        description: "",
        rolesJson: "[]",
        maxParallelWorkers: 2,
        maxRetries: 2,
        autoRunPlan: true,
        autoApproveWorkers: true,
        autoMergeWorktrees: true,
        isDefault: true,
        createdAt: "2026-12-23T00:00:00Z",
        updatedAt: "2026-12-23T00:00:00Z",
      } as never,
    ]);
    vi.mocked(api.listWorkerNodes).mockResolvedValue([
      {
        id: "w-1",
        name: "Build Box",
        url: "http://build-box:4000",
        status: "online",
        os: "linux",
        enabled: true,
        created_at: "2026-12-23T00:00:00Z",
        updated_at: "2026-12-23T00:00:00Z",
      } as never,
    ]);
    vi.mocked(api.createQueuedTaskFromIssue).mockResolvedValue({
      id: "task-99",
      projectId: "p-1",
      title: "#42 Fix auth",
      description: "",
      prompt: "Fix auth",
      status: "queued",
      priority: 2,
      position: 0,
      executionMode: "teamwork",
      agentConnectionId: null,
      configOptionsJson: "{}",
      teamPresetId: "tp-1",
      targetNodeId: "w-1",
      useWorktree: true,
      attemptCount: 0,
      maxRetries: 1,
      createdAt: "2026-12-23T12:00:00Z",
      updatedAt: "2026-12-23T12:00:00Z",
    });
  });

  it("lets the user pick Teamwork execution mode, remote worker, priority, and extra instructions before queueing", async () => {
    const user = userEvent.setup();
    const onQueued = vi.fn();
    const onClose = vi.fn();

    render(
      <QueueIssueTaskModal
        target={{
          projectId: "p-1",
          projectName: "Helix",
          issueKey: "42",
          displayKey: "#42",
          title: "Fix auth",
        }}
        onClose={onClose}
        onQueued={onQueued}
      />,
    );

    expect(
      screen.getByRole("dialog", { name: "Queue Issue as Task" }),
    ).toBeInTheDocument();

    // Switch Execution Mode to Teamwork Mission Preset
    await user.click(
      screen.getByRole("button", { name: /Issue task execution mode/i }),
    );
    await user.click(
      await screen.findByRole("option", { name: "Teamwork Mission Preset" }),
    );

    // Pick Priority -> High (2)
    await user.click(
      screen.getByRole("button", { name: /Issue task priority/i }),
    );
    await user.click(
      await screen.findByRole("option", { name: "High (2)" }),
    );

    // Pick Execution Target -> Build Box
    await user.click(
      screen.getByRole("button", { name: /Issue task execution target/i }),
    );
    await user.click(
      await screen.findByRole("option", { name: /Build Box/i }),
    );

    await user.type(
      screen.getByLabelText("Extra Instructions (optional)"),
      "Include unit tests",
    );

    await user.click(screen.getByRole("button", { name: "Queue Task" }));

    await waitFor(() => {
      expect(api.createQueuedTaskFromIssue).toHaveBeenCalledWith({
        projectId: "p-1",
        issueKey: "42",
        executionMode: "teamwork",
        agentConnectionId: null,
        teamPresetId: "tp-1",
        targetNodeId: "w-1",
        useWorktree: true,
        priority: 2,
        extraInstructions: "Include unit tests",
      });
    });
    expect(onQueued).toHaveBeenCalledWith(
      expect.objectContaining({ id: "task-99" }),
      "p-1",
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("shows Local (this machine) target and lets the user choose Current branch workspace", async () => {
    const user = userEvent.setup();
    const onQueued = vi.fn();
    const onClose = vi.fn();

    render(
      <QueueIssueTaskModal
        target={{
          projectId: "p-1",
          projectName: "Helix",
          issueKey: "58",
          displayKey: "#58",
          title: "Fix tab overflow",
        }}
        onClose={onClose}
        onQueued={onQueued}
      />,
    );

    const targetBtn = screen.getByRole("button", {
      name: /Issue task execution target/i,
    });
    expect(targetBtn).toHaveTextContent("Local (this machine)");
    expect(screen.queryByText(/Local isolated worktree/i)).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /Issue task workspace/i }),
    );
    await user.click(
      await screen.findByRole("option", {
        name: "Current branch (working directory)",
      }),
    );

    await user.click(screen.getByRole("button", { name: "Queue Task" }));

    await waitFor(() => {
      expect(api.createQueuedTaskFromIssue).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: "p-1",
          issueKey: "58",
          targetNodeId: null,
          useWorktree: false,
        }),
      );
    });
  });
});
