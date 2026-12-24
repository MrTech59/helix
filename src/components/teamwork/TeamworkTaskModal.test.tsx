import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import TeamworkTaskModal, {
  isTaskRunning,
  taskStatusPillClass,
} from "./TeamworkTaskModal";
import type { TeamworkTask } from "../../types";

const task: TeamworkTask = {
  id: "t1",
  run_id: "run-1",
  task_key: "T1",
  title: "Polish projects UI",
  description: "",
  acceptance_criteria: "",
  assigned_role: "ui_polish_implementer",
  agent_connection_id: null,
  depends_on_json: "[]",
  status: "running",
  use_worktree: false,
  worker_session_id: "ws1",
  worktree_branch: null,
  worktree_merged: false,
  retry_count: 0,
  max_retries: 2,
  result_summary: null,
  rework_feedback: null,
  position: 0,
  created_at: "",
  updated_at: "",
};

describe("taskStatusPillClass", () => {
  it("maps running to the same violet active badge as in_progress", () => {
    expect(taskStatusPillClass("running")).toBe(
      taskStatusPillClass("in_progress"),
    );
    expect(taskStatusPillClass("running")).toContain("bg-violet-500/15");
    expect(taskStatusPillClass("completed")).toContain("bg-emerald-500/15");
    expect(taskStatusPillClass("pending")).toContain("bg-muted");
  });

  it("isTaskRunning covers both backend active statuses", () => {
    expect(isTaskRunning("running")).toBe(true);
    expect(isTaskRunning("in_progress")).toBe(true);
    expect(isTaskRunning("pending")).toBe(false);
    expect(isTaskRunning("completed")).toBe(false);
  });
});

describe("TeamworkTaskModal", () => {
  it("renders running tasks with a spinner on an open, hairline-divided canvas", () => {
    render(
      <TeamworkTaskModal
        task={task}
        allTasks={[task]}
        notes={[]}
        taskStats={null}
        runConfigJson="{}"
        agents={[]}
        onClose={vi.fn()}
        onViewOutput={vi.fn()}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "T1 task details" });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText("UI Polish Implementer")).toBeInTheDocument();
    expect(screen.getByText("running")).toBeInTheDocument();

    // Active status shows the spinning loader.
    expect(dialog.querySelector(".animate-spin")).toBeTruthy();

    // Hairline-divided body; no nested bordered boxes inside the modal.
    expect(dialog.querySelector('[class*="divide-y"]')).toBeTruthy();
    expect(
      dialog.querySelector('[class*="rounded-lg border border-border/70"]'),
    ).toBeNull();
    expect(screen.getByText("Task Brief")).toBeInTheDocument();
    expect(screen.getByText("Output Summary")).toBeInTheDocument();
  });

  it("renders OS/Node badge and allows switching Execution Target", () => {
    const onUpdateTask = vi.fn();
    render(
      <TeamworkTaskModal
        task={{
          ...task,
          status: "pending",
          target_node_id: "node-linux",
          resolved_os: "linux",
        }}
        allTasks={[task]}
        notes={[]}
        taskStats={null}
        runConfigJson="{}"
        agents={[]}
        workerNodes={[
          {
            id: "node-linux",
            name: "Ubuntu Runner",
            kind: "remote_helix",
            url: "http://192.168.1.189:7878",
            hasToken: true,
            os: "linux",
            arch: "x86_64",
            version: "0.1.60",
            labels: ["linux"],
            defaultAgentConnectionId: null,
            configJson: "{}",
            enabled: true,
            createdAt: "",
            updatedAt: "",
          },
        ]}
        onUpdateTask={onUpdateTask}
        onClose={vi.fn()}
        onViewOutput={vi.fn()}
      />,
    );

    expect(screen.getByTestId("task-target-badge")).toHaveTextContent(
      /Ubuntu Runner · Linux/i,
    );

    fireEvent.click(screen.getByLabelText("Execution target for T1"));
    fireEvent.click(screen.getByRole("option", { name: "Target: Local" }));
    expect(onUpdateTask).toHaveBeenCalledWith("t1", { targetNodeId: null });
  });

  it("renders worktree merge conflict alert, Resolve / Merge action, and Merged badge", () => {
    const onMerge = vi.fn();
    const { rerender } = render(
      <TeamworkTaskModal
        task={{
          ...task,
          status: "completed",
          use_worktree: true,
          worktree_branch: "helix-tw-run1-t1",
          worktree_merged: false,
          worktree_merge_error: "Conflict in src/api.ts",
        }}
        allTasks={[task]}
        notes={[]}
        taskStats={null}
        runConfigJson="{}"
        agents={[]}
        onMergeWorktree={onMerge}
        onClose={vi.fn()}
        onViewOutput={vi.fn()}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      /Conflict in src\/api\.ts/i,
    );
    const resolveBtns = screen.getAllByRole("button", {
      name: /resolve \/ merge/i,
    });
    fireEvent.click(resolveBtns[0]);
    expect(onMerge).toHaveBeenCalledWith("t1");

    rerender(
      <TeamworkTaskModal
        task={{
          ...task,
          status: "completed",
          use_worktree: true,
          worktree_branch: "helix-tw-run1-t1",
          worktree_merged: true,
          worktree_merge_error: null,
        }}
        allTasks={[task]}
        notes={[]}
        taskStats={null}
        runConfigJson="{}"
        agents={[]}
        onMergeWorktree={onMerge}
        onClose={vi.fn()}
        onViewOutput={vi.fn()}
      />,
    );

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: /merge/i })).toBeNull();
    expect(screen.getByTestId("worktree-merged-badge")).toHaveTextContent(
      "Merged",
    );
  });

  it("shows Resolving... loading state, inline error on failure, and re-enables for retry", async () => {
    let rejectFirst!: (err: Error) => void;
    let resolveSecond!: () => void;
    const onMerge = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveSecond = resolve;
          }),
      );

    const conflictedTask: TeamworkTask = {
      ...task,
      status: "completed",
      use_worktree: true,
      worktree_branch: "helix-tw-run1-t1",
      worktree_merged: false,
      worktree_merge_error: "Conflict in src/api.ts",
    };

    const { rerender } = render(
      <TeamworkTaskModal
        task={conflictedTask}
        allTasks={[conflictedTask]}
        notes={[]}
        taskStats={null}
        runConfigJson="{}"
        agents={[]}
        onMergeWorktree={onMerge}
        onClose={vi.fn()}
        onViewOutput={vi.fn()}
      />,
    );

    const resolveBtns = screen.getAllByRole("button", {
      name: /resolve \/ merge/i,
    });
    fireEvent.click(resolveBtns[0]);

    const resolvingBtns = screen.getAllByRole("button", {
      name: /resolving\.\.\./i,
    });
    expect(resolvingBtns).toHaveLength(2);
    for (const btn of resolvingBtns) {
      expect(btn).toBeDisabled();
      expect(btn.querySelector(".animate-spin")).toBeTruthy();
    }

    fireEvent.click(resolvingBtns[0]);
    expect(onMerge).toHaveBeenCalledTimes(1);

    await act(async () => {
      rejectFirst(new Error("Could not resolve conflict automatically"));
    });
    await waitFor(() => {
      expect(screen.getByTestId("worktree-merge-error")).toHaveTextContent(
        "Could not resolve conflict automatically",
      );
    });

    const retriedBtns = screen.getAllByRole("button", {
      name: /resolve \/ merge/i,
    });
    expect(retriedBtns[0]).not.toBeDisabled();

    // Retry and succeed
    fireEvent.click(retriedBtns[0]);
    expect(onMerge).toHaveBeenCalledTimes(2);
    await act(async () => {
      resolveSecond();
    });

    rerender(
      <TeamworkTaskModal
        task={{
          ...conflictedTask,
          worktree_merged: true,
          worktree_merge_error: null,
        }}
        allTasks={[conflictedTask]}
        notes={[]}
        taskStats={null}
        runConfigJson="{}"
        agents={[]}
        onMergeWorktree={onMerge}
        onClose={vi.fn()}
        onViewOutput={vi.fn()}
      />,
    );

    expect(screen.queryByTestId("worktree-merge-error")).toBeNull();
    expect(screen.getByTestId("worktree-merged-badge")).toHaveTextContent(
      "Merged",
    );
  });

  it("shows Merging... loading state and inline error when clean Merge Branch fails", async () => {
    let rejectMerge!: (err: Error) => void;
    const onMerge = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectMerge = reject;
        }),
    );

    const cleanTask: TeamworkTask = {
      ...task,
      status: "completed",
      use_worktree: true,
      worktree_branch: "helix-tw-run1-t1",
      worktree_merged: false,
      worktree_merge_error: null,
    };

    render(
      <TeamworkTaskModal
        task={cleanTask}
        allTasks={[cleanTask]}
        notes={[]}
        taskStats={null}
        runConfigJson="{}"
        agents={[]}
        onMergeWorktree={onMerge}
        onClose={vi.fn()}
        onViewOutput={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /merge branch/i }));
    const mergingBtn = screen.getByRole("button", { name: /merging\.\.\./i });
    expect(mergingBtn).toBeDisabled();
    expect(mergingBtn.querySelector(".animate-spin")).toBeTruthy();

    await act(async () => {
      rejectMerge(new Error("Uncommitted changes in main repo"));
    });
    await waitFor(() => {
      expect(screen.getByTestId("worktree-merge-error")).toHaveTextContent(
        "Uncommitted changes in main repo",
      );
    });
    expect(
      screen.getByRole("button", { name: /merge branch/i }),
    ).not.toBeDisabled();
  });
});