import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PullRemoteProjectModal from "./PullRemoteProjectModal";
import type { WorkerNode } from "../types";

const mockListWorkerNodes = vi.fn<() => Promise<WorkerNode[]>>();
const mockListRemoteWorkerProjects = vi.fn();
const mockPullProjectFromWorker = vi.fn();

vi.mock("../api", () => ({
  listWorkerNodes: () => mockListWorkerNodes(),
  pickDirectory: vi.fn().mockResolvedValue(null),
  listFilesystemEntries: vi.fn(),
  createDirectory: vi.fn(),
}));

vi.mock("../projectSyncApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../projectSyncApi")>();
  return {
    ...actual,
    listRemoteWorkerProjects: (nodeId: string) =>
      mockListRemoteWorkerProjects(nodeId),
    pullProjectFromWorker: (...args: unknown[]) =>
      mockPullProjectFromWorker(...args),
    listenProjectSyncProgress: vi.fn().mockResolvedValue(() => {}),
  };
});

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

describe("PullRemoteProjectModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListWorkerNodes.mockResolvedValue([sampleNode]);
    mockListRemoteWorkerProjects.mockResolvedValue([
      {
        id: "remote-proj-1",
        name: "Worker Only App",
        description: "Lives on worker",
        workingDir: "/home/dev/worker-only",
        sessionCount: 4,
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ]);
  });

  it("lists remote projects and pulls selected project into local folder", async () => {
    const user = userEvent.setup();
    const onPulled = vi.fn();

    mockPullProjectFromWorker.mockResolvedValue({
      ok: true,
      direction: "pull",
      nodeId: "node-1",
      nodeName: "Linux Build Box",
      projectId: "remote-proj-1",
      localWorkingDir: "C:\\dev\\pulled-app",
      remoteWorkingDir: "/home/dev/worker-only",
      filesTransferred: 5,
      bytesTransferred: 2048,
      filesDeleted: 0,
      skippedFiles: [],
      dbApplied: {
        projectCreated: true,
        sessionsInserted: 4,
        sessionsUpdated: 0,
        messagesInserted: 10,
        attachmentsImported: 0,
        skillsUpserted: 0,
        tagsUpserted: 0,
        permissionRulesUpserted: 0,
        memoriesUpserted: 0,
        queuedTasksUpserted: 0,
      },
      warnings: [],
      syncedAt: "2026-01-01T00:00:00Z",
    });

    render(<PullRemoteProjectModal onClose={vi.fn()} onPulled={onPulled} />);

    expect(await screen.findByText("Worker Only App")).toBeInTheDocument();

    const localInput = screen.getByLabelText("Local Destination Folder");
    await user.type(localInput, "C:\\dev\\pulled-app");

    await user.click(screen.getByRole("button", { name: /^Pull Project$/i }));

    await waitFor(() => {
      expect(mockPullProjectFromWorker).toHaveBeenCalledTimes(1);
      expect(
        screen.getByText(/Pulled project from Linux Build Box/i),
      ).toBeInTheDocument();
      expect(onPulled).toHaveBeenCalledTimes(1);
    });
  });
});
