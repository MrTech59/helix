import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CheckpointRestoreModal from "./CheckpointRestoreModal";
import * as api from "../api";
import type { WorktreeCheckpoint } from "../types";

vi.mock("../api", () => ({
  previewWorktreeCheckpointRestore: vi.fn(),
  restoreWorktreeCheckpoint: vi.fn(),
}));

const sampleCheckpoint: WorktreeCheckpoint = {
  id: "cp-1",
  sessionId: "sess-1",
  turnId: "turn-1",
  messageId: "msg-1",
  worktreePath: "/repos/helix/.helix-worktrees/feat",
  repoRoot: "/repos/helix",
  gitRef: "refs/helix/checkpoints/sess-1/turn-1",
  commitSha: "1234567890abcdef",
  headSha: "1111111111111111",
  treeSha: "2222222222222222",
  promptPreview: "Add login validation",
  changedFilesCount: 3,
  createdAt: "2026-12-23T12:00:00Z",
};

describe("CheckpointRestoreModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads affected files preview and restores checkpoint on confirm", async () => {
    const user = userEvent.setup();
    vi.mocked(api.previewWorktreeCheckpointRestore).mockResolvedValue({
      checkpoint: sampleCheckpoint,
      affectedFiles: [
        {
          path: "src/auth.ts",
          action: "revert",
          statusCode: "M",
          insertions: 12,
          deletions: 4,
        },
        {
          path: "src/temp.ts",
          action: "delete",
          statusCode: "A",
          insertions: 0,
          deletions: 0,
        },
        {
          path: "src/old.ts",
          action: "restore",
          statusCode: "D",
          insertions: 0,
          deletions: 0,
        },
      ],
      headWillReset: true,
      currentHeadSha: "aaaaaaaabbbbbbbb",
      targetHeadSha: "1111111111111111",
    });
    vi.mocked(api.restoreWorktreeCheckpoint).mockResolvedValue({
      checkpoint: sampleCheckpoint,
      restoredFilesCount: 3,
      headReset: true,
    });

    const onRestored = vi.fn();
    const onClose = vi.fn();

    render(
      <CheckpointRestoreModal
        checkpoint={sampleCheckpoint}
        onRestored={onRestored}
        onClose={onClose}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("checkpoint-affected-files")).toBeInTheDocument();
    });

    expect(screen.getByText("src/auth.ts")).toBeInTheDocument();
    expect(screen.getByText("src/temp.ts")).toBeInTheDocument();
    expect(screen.getByText("src/old.ts")).toBeInTheDocument();
    expect(screen.getByText("Revert")).toBeInTheDocument();
    expect(screen.getByText("Delete")).toBeInTheDocument();
    expect(screen.getByText("Restore")).toBeInTheDocument();
    expect(screen.getByText("Branch HEAD will be reset")).toBeInTheDocument();

    await user.click(screen.getByTestId("confirm-restore-checkpoint-btn"));

    await waitFor(() => {
      expect(api.restoreWorktreeCheckpoint).toHaveBeenCalledWith("cp-1");
      expect(onRestored).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("shows error with retry if preview fails", async () => {
    vi.mocked(api.previewWorktreeCheckpointRestore).mockRejectedValueOnce(
      new Error("git diff failed"),
    );

    render(
      <CheckpointRestoreModal
        checkpoint={sampleCheckpoint}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("git diff failed");
    });
    expect(
      screen.getByRole("button", { name: "Retry Preview" }),
    ).toBeInTheDocument();
  });
});
