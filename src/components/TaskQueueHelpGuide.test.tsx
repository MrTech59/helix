import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  TASK_QUEUE_HELP_DISMISSED_KEY,
  TaskQueueHelpBanner,
  TaskQueueHelpButton,
  useTaskQueueHelpState,
} from "./TaskQueueHelpGuide";

function Harness({ defaultExpanded = false }: { defaultExpanded?: boolean }) {
  const { open, toggle, dismiss } = useTaskQueueHelpState(defaultExpanded);
  return (
    <div>
      <TaskQueueHelpButton open={open} onToggle={toggle} />
      <TaskQueueHelpBanner open={open} onDismiss={dismiss} />
    </div>
  );
}

describe("TaskQueueHelpGuide", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("toggles the How Task Queue works banner via the ? button and dismisses cleanly", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const helpBtn = screen.getByRole("button", { name: "How Task Queue works" });
    expect(helpBtn).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByTestId("task-queue-help-banner"),
    ).not.toBeInTheDocument();

    await user.click(helpBtn);
    expect(helpBtn).toHaveAttribute("aria-expanded", "true");
    const banner = screen.getByTestId("task-queue-help-banner");
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveTextContent("Auto-Run & Pause");
    expect(banner).toHaveTextContent("Concurrency & Execution Mode");
    expect(banner).toHaveTextContent("Isolated Git Worktrees");
    expect(banner).toHaveTextContent("Retries & Restart Recovery");
    expect(banner).toHaveTextContent("Needs Review & Approval");

    await user.click(
      screen.getByRole("button", { name: "Dismiss Task Queue guide" }),
    );
    expect(
      screen.queryByTestId("task-queue-help-banner"),
    ).not.toBeInTheDocument();
    expect(window.localStorage.getItem(TASK_QUEUE_HELP_DISMISSED_KEY)).toBe("1");
  });

  it("closes on Escape when open", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(
      screen.getByRole("button", { name: "How Task Queue works" }),
    );
    expect(screen.getByTestId("task-queue-help-banner")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByTestId("task-queue-help-banner"),
    ).not.toBeInTheDocument();
  });
});
