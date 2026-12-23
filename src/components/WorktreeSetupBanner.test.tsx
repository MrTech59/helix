import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import WorktreeSetupBanner, {
  type WorktreeSetupState,
} from "./WorktreeSetupBanner";

describe("WorktreeSetupBanner", () => {
  it("renders copied files, streamed hook logs, and Review & Trust action when awaiting trust", async () => {
    const user = userEvent.setup();
    const onReviewTrust = vi.fn();

    const state: WorktreeSetupState = {
      status: "awaiting_trust",
      copiedFiles: [".env.local", "config/dev.json"],
      blockedPaths: [{ path: "../secret", reason: "Path traversal forbidden" }],
      logs: [
        {
          phase: "setup",
          commandIndex: 0,
          command: "npm ci",
          stream: "command",
          line: "npm ci",
          timestamp: "2026-12-23T12:00:00Z",
        },
        {
          phase: "setup",
          commandIndex: 0,
          command: "npm ci",
          stream: "stdout",
          line: "added 42 packages",
          timestamp: "2026-12-23T12:00:01Z",
        },
      ],
    };

    render(
      <WorktreeSetupBanner state={state} onReviewTrust={onReviewTrust} />,
    );

    expect(screen.getByTestId("worktree-setup-banner")).toBeInTheDocument();
    expect(screen.getByTestId("worktree-copied-files-badge")).toHaveTextContent(
      "2 files copied",
    );
    expect(screen.getByText("1 blocked")).toBeInTheDocument();

    await user.click(screen.getByTestId("worktree-review-trust-btn"));
    expect(onReviewTrust).toHaveBeenCalledTimes(1);

    await user.click(screen.getByTestId("worktree-setup-details-toggle"));
    expect(screen.getByText(".env.local")).toBeInTheDocument();
    expect(screen.getByText("config/dev.json")).toBeInTheDocument();
    expect(screen.getByText("../secret")).toBeInTheDocument();
    expect(screen.getByTestId("worktree-hook-logs")).toHaveTextContent(
      "$ npm ci",
    );
    expect(screen.getByTestId("worktree-hook-logs")).toHaveTextContent(
      "added 42 packages",
    );
  });
});
