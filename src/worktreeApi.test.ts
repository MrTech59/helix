import { describe, expect, it, vi, beforeEach } from "vitest";
import { backendInvoke } from "./backend";
import {
  createSessionWorktree,
  createWorktreeCheckpoint,
  getWorktreeConfig,
  listWorktreeCheckpoints,
  previewWorktreeCheckpointRestore,
  pruneWorktreeCheckpoints,
  removeSessionWorktree,
  restoreWorktreeCheckpoint,
  runWorktreeSetupHooks,
  setWorktreeRepoTrust,
} from "./api";
import { DEFAULT_SETTINGS, sanitizeSettings } from "./settings";

vi.mock("./backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./backend")>();
  return {
    ...actual,
    backendInvoke: vi.fn().mockResolvedValue({}),
  };
});

describe("Issue #23 Worktree & Checkpoint API bindings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("invokes worktree lifecycle & config RPCs with camelCase args", async () => {
    await createSessionWorktree("sess-1", "feat/worktree");
    expect(backendInvoke).toHaveBeenCalledWith("create_session_worktree", {
      sessionId: "sess-1",
      branchName: "feat/worktree",
    });

    await removeSessionWorktree("sess-1", true);
    expect(backendInvoke).toHaveBeenCalledWith("remove_session_worktree", {
      sessionId: "sess-1",
      force: true,
    });

    await getWorktreeConfig({ sessionId: "sess-1" });
    expect(backendInvoke).toHaveBeenCalledWith("get_worktree_config", {
      sessionId: "sess-1",
      repoDir: null,
    });

    await getWorktreeConfig({ repoDir: "/repos/helix" });
    expect(backendInvoke).toHaveBeenCalledWith("get_worktree_config", {
      sessionId: null,
      repoDir: "/repos/helix",
    });

    await setWorktreeRepoTrust({
      repoRoot: "/repos/helix",
      trusted: true,
      configHash: "abc123",
    });
    expect(backendInvoke).toHaveBeenCalledWith("set_worktree_repo_trust", {
      repoRoot: "/repos/helix",
      sessionId: null,
      trusted: true,
      configHash: "abc123",
    });

    await runWorktreeSetupHooks("sess-1");
    expect(backendInvoke).toHaveBeenCalledWith("run_worktree_setup_hooks", {
      sessionId: "sess-1",
    });
  });

  it("invokes checkpoint list/create/preview/restore/prune RPCs with camelCase args", async () => {
    await listWorktreeCheckpoints("sess-1");
    expect(backendInvoke).toHaveBeenCalledWith("list_worktree_checkpoints", {
      sessionId: "sess-1",
    });

    await createWorktreeCheckpoint({
      sessionId: "sess-1",
      messageId: "msg-1",
      promptPreview: "Refactor auth",
    });
    expect(backendInvoke).toHaveBeenCalledWith("create_worktree_checkpoint", {
      sessionId: "sess-1",
      messageId: "msg-1",
      promptPreview: "Refactor auth",
    });

    await previewWorktreeCheckpointRestore("cp-1");
    expect(backendInvoke).toHaveBeenCalledWith(
      "preview_worktree_checkpoint_restore",
      { checkpointId: "cp-1" },
    );

    await restoreWorktreeCheckpoint("cp-1");
    expect(backendInvoke).toHaveBeenCalledWith("restore_worktree_checkpoint", {
      checkpointId: "cp-1",
    });

    await pruneWorktreeCheckpoints("sess-1");
    expect(backendInvoke).toHaveBeenCalledWith("prune_worktree_checkpoints", {
      sessionId: "sess-1",
    });
  });

  it("defaults and sanitizes worktreeCheckpointsEnabled in settings", () => {
    expect(DEFAULT_SETTINGS.worktreeCheckpointsEnabled).toBe(true);
    expect(sanitizeSettings({}).worktreeCheckpointsEnabled).toBe(true);
    expect(
      sanitizeSettings({ worktreeCheckpointsEnabled: false })
        .worktreeCheckpointsEnabled,
    ).toBe(false);
    expect(
      sanitizeSettings({ worktreeCheckpointsEnabled: "invalid" })
        .worktreeCheckpointsEnabled,
    ).toBe(true);
  });
});
