import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import TeamworkDrawer from "./TeamworkDrawer";
import type { TeamworkNote, TeamworkRun, TeamworkTask } from "../../types";

vi.mock("../../api", () => ({
  listMessagesForSession: vi.fn().mockResolvedValue([]),
}));

const run: TeamworkRun = {
  id: "run-1",
  session_id: "s1",
  preset_id: null,
  goal_prompt: "Build feature",
  status: "paused",
  config_json: "{}",
  error: null,
  created_at: "",
  updated_at: "",
};

const tasks: TeamworkTask[] = [
  {
    id: "t1",
    run_id: "run-1",
    task_key: "T1",
    title: "Fix tests",
    description: "Ensure all green",
    acceptance_criteria: "",
    assigned_role: "tester",
    agent_connection_id: null,
    depends_on_json: "[]",
    status: "blocked",
    use_worktree: false,
    worker_session_id: "ws1",
    worktree_branch: null,
    worktree_merged: false,
    retry_count: 2,
    max_retries: 2,
    result_summary: "Failed",
    rework_feedback: "Assertion failed",
    position: 0,
    created_at: "",
    updated_at: "",
  },
];

const notes: TeamworkNote[] = [
  {
    id: "n1",
    run_id: "run-1",
    task_id: "t1",
    author_role: "tester",
    author_label: "tester (T1)",
    kind: "finding",
    content: "69/69 tests passed across mdnotes/search.py and tests/test_search.py",
    created_at: "",
  },
];

describe("TeamworkDrawer", () => {
  it("supports Retry/Skip on blocked tasks and Feed note submission", () => {
    const onRetry = vi.fn();
    const onSkip = vi.fn();
    const onAddNote = vi.fn();

    render(
      <TeamworkDrawer
        run={run}
        tasks={tasks}
        notes={notes}
        stats={{
          runId: "run-1",
          totalTurns: 2,
          totalSteps: 3,
          inputTokens: 3000,
          outputTokens: 500,
          cachedReadTokens: 0,
          totalTokens: 3500,
          totalLlmMs: 3000,
          totalToolMs: 1000,
          plannerTokens: 1000,
          byTask: {
            t1: {
              taskId: "t1",
              turns: 1,
              steps: 2,
              inputTokens: 2100,
              outputTokens: 400,
              cachedReadTokens: 0,
              totalTokens: 2500,
              llmMs: 2000,
              toolMs: 500,
            },
          },
        }}
        agents={[]}
        onClose={vi.fn()}
        onApprove={vi.fn()}
        onUpdateTask={vi.fn()}
        onAddTask={vi.fn()}
        onDeleteTask={vi.fn()}
        onRetryTask={onRetry}
        onSkipTask={onSkip}
        onMergeWorktree={vi.fn()}
        onAddNote={onAddNote}
      />,
    );

    expect(screen.getByText(/3\.5k tok/i)).toBeInTheDocument();
    expect(screen.getByText(/2\.5k tok/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledWith("t1");

    fireEvent.click(screen.getByRole("button", { name: /skip/i }));
    expect(onSkip).toHaveBeenCalledWith("t1");

    fireEvent.click(screen.getByRole("button", { name: /feed \(1\)/i }));
    expect(screen.getByText("69/69 tests")).toBeInTheDocument();
    expect(screen.getByText("mdnotes/search.py")).toBeInTheDocument();
    expect(screen.getByText("tests/test_search.py")).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/post steering note/i);
    fireEvent.change(input, { target: { value: "Try mocking the clock" } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    expect(onAddNote).toHaveBeenCalledWith("run-1", "Try mocking the clock");
  });

  it("hides stale rework_feedback banner once task is completed", () => {
    const completedTask: TeamworkTask = {
      ...tasks[0],
      status: "completed",
      rework_feedback: "Old rework feedback",
    };

    render(
      <TeamworkDrawer
        run={{ ...run, status: "running" }}
        tasks={[completedTask]}
        notes={[]}
        agents={[]}
        onClose={vi.fn()}
        onApprove={vi.fn()}
        onUpdateTask={vi.fn()}
        onAddTask={vi.fn()}
        onDeleteTask={vi.fn()}
        onRetryTask={vi.fn()}
        onSkipTask={vi.fn()}
        onMergeWorktree={vi.fn()}
        onAddNote={vi.fn()}
      />,
    );

    expect(screen.queryByText("Old rework feedback")).not.toBeInTheDocument();
  });

  it("populates task role dropdowns with custom roles from run.config_json when awaiting approval", () => {
    const customRun: TeamworkRun = {
      ...run,
      status: "awaiting_approval",
      config_json: JSON.stringify({
        roles: [
          { role: "planner", label: "Planner", enabled: true },
          { role: "gameplay_implementer", label: "Gameplay", enabled: true },
          { role: "visual_audio_designer", label: "Visuals", enabled: true },
          { role: "qa_playtester", label: "QA", enabled: true },
        ],
      }),
    };
    const customTask: TeamworkTask = {
      ...tasks[0],
      status: "pending",
      assigned_role: "visual_audio_designer",
      rework_feedback: null,
    };

    render(
      <TeamworkDrawer
        run={customRun}
        tasks={[customTask]}
        notes={[]}
        agents={[]}
        onClose={vi.fn()}
        onApprove={vi.fn()}
        onUpdateTask={vi.fn()}
        onAddTask={vi.fn()}
        onDeleteTask={vi.fn()}
        onRetryTask={vi.fn()}
        onSkipTask={vi.fn()}
        onMergeWorktree={vi.fn()}
        onAddNote={vi.fn()}
      />,
    );

    const roleSelect = screen.getByLabelText("Role for T1") as HTMLSelectElement;
    const optionValues = Array.from(roleSelect.options).map((o) => o.value);
    expect(optionValues).toEqual([
      "gameplay_implementer",
      "visual_audio_designer",
      "qa_playtester",
    ]);
    expect(roleSelect.value).toBe("visual_audio_designer");
  });
});
