import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import TeamworkDagGraph, { computeDagStages } from "./TeamworkDagGraph";
import type { TeamworkRun, TeamworkTask } from "../../types";

const run: TeamworkRun = {
  id: "run-1",
  session_id: "s1",
  preset_id: null,
  goal_prompt: "Build mdnotes",
  status: "running",
  config_json: "{}",
  error: null,
  created_at: "",
  updated_at: "",
};

const makeTask = (
  id: string,
  key: string,
  role: string,
  deps: string[],
  status = "completed",
): TeamworkTask => ({
  id,
  run_id: "run-1",
  task_key: key,
  title: `Task ${key}`,
  description: "Implement module cleanly",
  acceptance_criteria: "",
  assigned_role: role,
  agent_connection_id: null,
  depends_on_json: JSON.stringify(deps),
  status,
  use_worktree: false,
  worker_session_id: `ws-${key}`,
  worktree_branch: null,
  worktree_merged: false,
  retry_count: 0,
  max_retries: 2,
  result_summary: null,
  rework_feedback: null,
  position: 0,
  created_at: "",
  updated_at: "",
});

describe("TeamworkDagGraph", () => {
  it("groups parallel tasks into topological stages and allows inspecting workers", () => {
    const tasks = [
      makeTask("1", "T1", "implementer", []),
      makeTask("2", "T2", "implementer", ["T1"], "in_progress"),
      makeTask("3", "T3", "implementer", ["T1"], "in_progress"),
      makeTask("4", "T4", "tester", ["T2", "T3"], "pending"),
    ];

    const stages = computeDagStages(tasks);
    expect(stages).toHaveLength(3);
    expect(stages[0].map((t) => t.task_key)).toEqual(["T1"]);
    expect(stages[1].map((t) => t.task_key)).toEqual(["T2", "T3"]);
    expect(stages[2].map((t) => t.task_key)).toEqual(["T4"]);

    const onInspect = vi.fn();
    render(
      <TeamworkDagGraph
        run={run}
        tasks={tasks}
        agents={[]}
        onApprove={vi.fn()}
        onInspectWorker={onInspect}
        onRetryTask={vi.fn()}
        onSkipTask={vi.fn()}
        onMergeWorktree={vi.fn()}
      />,
    );

    expect(screen.getByText("2 parallel tasks")).toBeInTheDocument();
    const watchBtns = screen.getAllByRole("button", { name: /watch live/i });
    expect(watchBtns).toHaveLength(2);
    fireEvent.click(watchBtns[0]);
    expect(onInspect).toHaveBeenCalledWith("2");
  });

  it("shows synthesizing banner when run status is synthesizing", () => {
    render(
      <TeamworkDagGraph
        run={{ ...run, status: "synthesizing" }}
        tasks={[makeTask("1", "T1", "implementer", [], "completed")]}
        agents={[]}
        onApprove={vi.fn()}
        onInspectWorker={vi.fn()}
        onRetryTask={vi.fn()}
        onSkipTask={vi.fn()}
        onMergeWorktree={vi.fn()}
      />,
    );

    expect(
      screen.getByText(/planner is synthesizing the final report/i),
    ).toBeInTheDocument();
  });
});
