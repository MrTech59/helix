import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ProjectWorkerSyncModal from "./ProjectWorkerSyncModal";
import type { Project, ProjectNodeMapping, WorkerNode } from "../types";

const mockListWorkerNodes = vi.fn<() => Promise<WorkerNode[]>>();
const mockListProjectNodeMappings = vi.fn<
  (projectId: string) => Promise<ProjectNodeMapping[]>
>();
const mockPreviewProjectSync = vi.fn();
const mockPushProjectToWorker = vi.fn();
const mockPullProjectFromWorker = vi.fn();

vi.mock("../api", () => ({
  listWorkerNodes: () => mockListWorkerNodes(),
  listProjectNodeMappings: (projectId: string) =>
    mockListProjectNodeMappings(projectId),
}));

vi.mock("../projectSyncApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../projectSyncApi")>();
  return {
    ...actual,
    previewProjectSync: (...args: unknown[]) => mockPreviewProjectSync(...args),
    pushProjectToWorker: (...args: unknown[]) =>
      mockPushProjectToWorker(...args),
    pullProjectFromWorker: (...args: unknown[]) =>
      mockPullProjectFromWorker(...args),
    listenProjectSyncProgress: vi.fn().mockResolvedValue(() => {}),
  };
});

const sampleProject: Project = {
  id: "proj-1",
  name: "My App",
  description: "Sample",
  instructions: "",
  working_dir: "C:\\dev\\my-app",
  default_agent_connection_id: null,
  default_config_options: "{}",
  permission_policy: "ask",
  secrets_access_mode: null,
  memory_provider: null,
  memory_bank_id: null,
  enabled_mcp_server_ids: "[]",
  default_use_worktree: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const sampleNode: WorkerNode = {
  id: "node-1",
  name: "Linux Build Box",
  kind: "remote_helix",
  url: "http://10.0.0.5:3001",
  hasToken: true,
  environmentId: null,
  maxPermissionMode: "allow_all",
  os: "linux",
  arch: "x86_64",
  version: "0.1.92",
  labels: [],
  defaultAgentConnectionId: null,
  configJson: "{}",
  propagateSkills: false,
  enabled: true,
  lastSeenAt: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

describe("ProjectWorkerSyncModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListWorkerNodes.mockResolvedValue([sampleNode]);
    mockListProjectNodeMappings.mockResolvedValue([
      {
        id: "map-1",
        projectId: "proj-1",
        nodeId: "node-1",
        remoteWorkingDir: "/home/dev/my-app",
        syncStrategy: "none",
        remoteAgentConnectionId: null,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ]);
  });

  it("pre-fills mapped remote path, previews push, and executes push", async () => {
    const user = userEvent.setup();
    const onSynced = vi.fn();

    mockPreviewProjectSync.mockResolvedValue({
      direction: "push",
      nodeId: "node-1",
      nodeName: "Linux Build Box",
      projectId: "proj-1",
      localWorkingDir: "C:\\dev\\my-app",
      remoteWorkingDir: "/home/dev/my-app",
      filesToAdd: [
        {
          relPath: "src/index.ts",
          size: 512,
          sha256: "abc",
          mtimeMs: 1,
          isExecutable: false,
        },
      ],
      filesToUpdate: [],
      filesToDelete: [],
      unchangedFileCount: 2,
      transferBytes: 512,
      skippedFiles: [],
      dbSummary: {
        projectName: "My App",
        projectExistsOnTarget: false,
        sessionCount: 3,
        messageCount: 12,
        attachmentCount: 1,
        skillCount: 1,
        tagCount: 0,
        permissionRuleCount: 0,
        memoryCount: 2,
        queuedTaskCount: 0,
      },
    });

    mockPushProjectToWorker.mockResolvedValue({
      ok: true,
      direction: "push",
      nodeId: "node-1",
      nodeName: "Linux Build Box",
      projectId: "proj-1",
      localWorkingDir: "C:\\dev\\my-app",
      remoteWorkingDir: "/home/dev/my-app",
      filesTransferred: 1,
      bytesTransferred: 512,
      filesDeleted: 0,
      skippedFiles: [],
      dbApplied: {
        projectCreated: true,
        sessionsInserted: 3,
        sessionsUpdated: 0,
        messagesInserted: 12,
        attachmentsImported: 1,
        skillsUpserted: 1,
        tagsUpserted: 0,
        permissionRulesUpserted: 0,
        memoriesUpserted: 2,
        queuedTasksUpserted: 0,
      },
      warnings: [],
      syncedAt: "2026-01-01T00:00:00Z",
    });

    render(
      <ProjectWorkerSyncModal
        project={sampleProject}
        onClose={vi.fn()}
        onSynced={onSynced}
      />,
    );

    const dirInput = await screen.findByLabelText("Remote Project Directory");
    expect((dirInput as HTMLInputElement).value).toBe("/home/dev/my-app");

    await user.click(screen.getByRole("button", { name: /Preview Push/i }));
    await waitFor(() => {
      expect(screen.getByText(/Push Preview/i)).toBeInTheDocument();
      expect(screen.getByText(/3 sessions/i)).toBeInTheDocument();
    });

    const pushButtons = screen.getAllByRole("button", {
      name: /Push to Worker/i,
    });
    await user.click(pushButtons[pushButtons.length - 1]);

    await waitFor(() => {
      expect(mockPushProjectToWorker).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Pushed to Linux Build Box/i)).toBeInTheDocument();
      expect(onSynced).toHaveBeenCalledTimes(1);
    });
  });

  it("shows empty state when no eligible remote workers exist", async () => {
    mockListWorkerNodes.mockResolvedValue([]);
    mockListProjectNodeMappings.mockResolvedValue([]);

    render(
      <ProjectWorkerSyncModal project={sampleProject} onClose={vi.fn()} />,
    );

    expect(
      await screen.findByText(/No eligible remote workers configured/i),
    ).toBeInTheDocument();
  });
});
