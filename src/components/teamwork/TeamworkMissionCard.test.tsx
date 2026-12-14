import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import TeamworkMissionCard from "./TeamworkMissionCard";
import type { TeamworkRun, TeamworkTask } from "../../types";

const baseRun: TeamworkRun = {
  id: "run-1",
  session_id: "s1",
  preset_id: null,
  goal_prompt: "Build teamwork mode",
  status: "awaiting_approval",
  config_json: "{}",
  error: null,
  created_at: "",
  updated_at: "",
};

const baseTasks: TeamworkTask[] = [
  {
    id: "t1",
    run_id: "run-1",
    task_key: "T1",
    title: "Implement backend",
    description: "",
    acceptance_criteria: "",
    assigned_role: "implementer",
    agent_connection_id: null,
    depends_on_json: "[]",
    status: "completed",
    use_worktree: true,
    worker_session_id: "ws1",
    worktree_branch: "helix-tw-run1-t1",
    worktree_merged: false,
    retry_count: 0,
    max_retries: 2,
    result_summary: "Done",
    rework_feedback: null,
    position: 0,
    created_at: "",
    updated_at: "",
  },
];

describe("TeamworkMissionCard", () => {
  it("renders Plan Approval actions and Merge Branch for worktree tasks", () => {
    const onApprove = vi.fn();
    const onOpenBoard = vi.fn();
    const onMerge = vi.fn();

    render(
      <TeamworkMissionCard
        run={baseRun}
        tasks={baseTasks}
        onOpenBoard={onOpenBoard}
        onApprove={onApprove}
        onCancel={vi.fn()}
        onMergeWorktree={onMerge}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /approve & run/i }));
    expect(onApprove).toHaveBeenCalledWith("run-1");

    fireEvent.click(screen.getByRole("button", { name: /open board/i }));
    expect(onOpenBoard).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /merge branch/i }));
    expect(onMerge).toHaveBeenCalledWith("t1");
  });

  it("calls onInspectWorker when clicking an active worker pill", () => {
    const onInspectWorker = vi.fn();
    const runningRun: TeamworkRun = { ...baseRun, status: "running" };
    const runningTasks: TeamworkTask[] = [
      { ...baseTasks[0], status: "in_progress" },
    ];

    render(
      <TeamworkMissionCard
        run={runningRun}
        tasks={runningTasks}
        isBoardOpen={true}
        stats={{
          runId: "run-1",
          totalTurns: 2,
          totalSteps: 4,
          inputTokens: 10000,
          outputTokens: 2500,
          cachedReadTokens: 0,
          totalTokens: 12500,
          totalLlmMs: 4200,
          totalToolMs: 800,
          plannerTokens: 2500,
          byTask: {},
        }}
        onOpenBoard={vi.fn()}
        onInspectWorker={onInspectWorker}
        onApprove={vi.fn()}
        onCancel={vi.fn()}
        onMergeWorktree={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: /close board/i })).toBeInTheDocument();
    expect(screen.getByText(/13K tok/i)).toBeInTheDocument();
    expect(screen.getByText(/5\.0s/i)).toBeInTheDocument();

    fireEvent.click(screen.getByTitle(/click to watch live worker activity/i));
    expect(onInspectWorker).toHaveBeenCalledWith("t1");
  });

  it("renders live planning preview and supports Refine Plan feedback submission", async () => {
    const onRefinePlan = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <TeamworkMissionCard
        run={{ ...baseRun, status: "planning" }}
        tasks={[]}
        plannerLivePreview={{
          streamingText: "Reading project files to design the game DAG...",
          streamingThought: "",
          activeToolTitle: "Reading package.json",
        }}
        onOpenBoard={vi.fn()}
        onApprove={vi.fn()}
        onRefinePlan={onRefinePlan}
        onCancel={vi.fn()}
        onMergeWorktree={vi.fn()}
      />,
    );

    expect(screen.getByText("Reading package.json")).toBeInTheDocument();
    expect(
      screen.getByText(/Reading project files to design the game DAG/i),
    ).toBeInTheDocument();

    rerender(
      <TeamworkMissionCard
        run={baseRun}
        tasks={baseTasks}
        onOpenBoard={vi.fn()}
        onApprove={vi.fn()}
        onRefinePlan={onRefinePlan}
        onCancel={vi.fn()}
        onMergeWorktree={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /refine plan/i }));
    const textarea = screen.getByLabelText(/refine plan feedback/i);
    fireEvent.change(textarea, {
      target: { value: "Split T1 into scaffold and types" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send feedback/i }));

    expect(onRefinePlan).toHaveBeenCalledWith(
      "run-1",
      "Split T1 into scaffold and types",
    );
  });

  it("shows rework count pill when tasks have retry_count > 0", () => {
    render(
      <TeamworkMissionCard
        run={{ ...baseRun, status: "running" }}
        tasks={[
          { ...baseTasks[0], retry_count: 1 },
          { ...baseTasks[1], retry_count: 0 },
        ]}
        onOpenBoard={vi.fn()}
        onApprove={vi.fn()}
        onCancel={vi.fn()}
        onMergeWorktree={vi.fn()}
      />,
    );

    expect(screen.getByText("1 rework")).toBeInTheDocument();
  });
});
