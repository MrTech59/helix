import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NewChatContextBar from "./NewChatContextBar";
import * as api from "../api";
import * as projectSyncApi from "../projectSyncApi";
import type {
  Project,
  ProjectGitBranches,
  ProjectNodeMapping,
  WorkerNode,
} from "../types";

vi.mock("../api", () => ({
  upsertProjectNodeMapping: vi.fn(),
  listFilesystemEntries: vi.fn(),
  createDirectory: vi.fn(),
}));

vi.mock("../projectSyncApi", () => ({
  browseRemoteWorkerDirectory: vi.fn(),
}));

const PROJECTS: Project[] = [
  {
    id: "p1",
    name: "helix-acp",
    description: "",
    instructions: "",
    working_dir: "/dev/helix-acp",
    default_agent_connection_id: null,
    default_config_options: "{}",
    permission_policy: "ask",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "p2",
    name: "sproutshield",
    description: "",
    instructions: "",
    working_dir: "/dev/sproutshield",
    default_agent_connection_id: null,
    default_config_options: "{}",
    permission_policy: "ask",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const BRANCHES: ProjectGitBranches = {
  currentBranch: "main",
  defaultBranch: "main",
  branches: ["main", "feature/ux", "fix/bug"],
};

const WORKER_NODES: WorkerNode[] = [
  {
    id: "node-linux",
    name: "Build Linux",
    kind: "remote_helix",
    url: "http://10.0.0.5:8765",
    hasToken: true,
    os: "linux",
    labels: ["gpu"],
    configJson: "{}",
    enabled: true,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  },
  {
    id: "node-ssh",
    name: "Proxmox Dev",
    kind: "ssh_remote",
    url: "ssh://dev@10.0.0.8",
    hasToken: false,
    os: "linux",
    labels: [],
    configJson: "{}",
    enabled: true,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  },
  {
    id: "node-disabled",
    name: "Offline Node",
    kind: "remote_helix",
    url: "http://10.0.0.9:8765",
    hasToken: false,
    labels: [],
    configJson: "{}",
    enabled: false,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  },
];

const MAPPINGS: ProjectNodeMapping[] = [
  {
    id: "map-1",
    projectId: "p1",
    nodeId: "node-linux",
    remoteWorkingDir: "/home/dev/helix-acp",
    syncStrategy: "none",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  },
];

describe("NewChatContextBar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  it("shows No Project and hides the branch selector for a quick chat", () => {
    render(
      <NewChatContextBar
        projects={PROJECTS}
        selectedProjectId={null}
        onSelectProject={vi.fn()}
        gitBranches={null}
        useWorktree={false}
        onSelectBranch={vi.fn()}
        onSelectWorktree={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Select project" }),
    ).toHaveTextContent("No Project");
    expect(
      screen.queryByRole("button", { name: "Select git branch or worktree" }),
    ).not.toBeInTheDocument();
  });

  it("filters projects, selects a project, triggers New Project, and switches to No Project", async () => {
    const user = userEvent.setup();
    const onSelectProject = vi.fn();
    const onRequestCreateProject = vi.fn();

    render(
      <NewChatContextBar
        projects={PROJECTS}
        selectedProjectId="p1"
        onSelectProject={onSelectProject}
        onRequestCreateProject={onRequestCreateProject}
        gitBranches={BRANCHES}
        useWorktree={false}
        onSelectBranch={vi.fn()}
        onSelectWorktree={vi.fn()}
      />,
    );

    const projectBtn = screen.getByRole("button", { name: "Select project" });
    expect(projectBtn).toHaveTextContent("helix-acp");

    await user.click(projectBtn);
    await user.type(screen.getByPlaceholderText("Search projects..."), "sprout");
    expect(screen.queryByRole("menuitemradio", { name: "helix-acp" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitemradio", { name: "sproutshield" }));
    expect(onSelectProject).toHaveBeenCalledWith("p2");

    await user.click(projectBtn);
    await user.click(screen.getByRole("menuitem", { name: "New Project" }));
    expect(onRequestCreateProject).toHaveBeenCalledTimes(1);

    await user.click(projectBtn);
    await user.click(screen.getByRole("menuitemradio", { name: /No Project/i }));
    expect(onSelectProject).toHaveBeenCalledWith(null);
  });

  it("lets the user search/select a git branch, pick New Worktree, and dismiss branch errors", async () => {
    const user = userEvent.setup();
    const onSelectBranch = vi.fn();
    const onSelectWorktree = vi.fn();
    const onClearBranchError = vi.fn();

    render(
      <NewChatContextBar
        projects={PROJECTS}
        selectedProjectId="p1"
        onSelectProject={vi.fn()}
        gitBranches={BRANCHES}
        useWorktree={false}
        onSelectBranch={onSelectBranch}
        onSelectWorktree={onSelectWorktree}
        branchError="Uncommitted changes would be overwritten"
        onClearBranchError={onClearBranchError}
      />,
    );

    const branchBtn = screen.getByRole("button", {
      name: "Select git branch or worktree",
    });
    expect(branchBtn).toHaveTextContent("main");

    await user.click(branchBtn);
    await user.type(screen.getByPlaceholderText("Search branches..."), "feature");
    await user.click(screen.getByRole("menuitemradio", { name: "feature/ux" }));
    expect(onSelectBranch).toHaveBeenCalledWith("feature/ux");

    await user.click(branchBtn);
    await user.click(
      screen.getByRole("menuitemradio", { name: /Work in a New Worktree/i }),
    );
    expect(onSelectWorktree).toHaveBeenCalledTimes(1);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Uncommitted changes would be overwritten",
    );
    await user.click(screen.getByRole("button", { name: "Dismiss branch error" }));
    expect(onClearBranchError).toHaveBeenCalledTimes(1);
  });

  it("defaults to Worker: Local, lists enabled remote workers without native selects, and locks when workerLocked is true", async () => {
    const user = userEvent.setup();
    const onSelectWorkerNode = vi.fn();

    const { container, rerender } = render(
      <NewChatContextBar
        projects={PROJECTS}
        selectedProjectId="p1"
        onSelectProject={vi.fn()}
        gitBranches={BRANCHES}
        useWorktree={false}
        onSelectBranch={vi.fn()}
        onSelectWorktree={vi.fn()}
        workerNodes={WORKER_NODES}
        selectedWorkerNodeId={null}
        onSelectWorkerNode={onSelectWorkerNode}
      />,
    );

    expect(container.querySelectorAll("select")).toHaveLength(0);

    const workerBtn = screen.getByRole("button", {
      name: "Select execution worker",
    });
    expect(workerBtn).toHaveTextContent("Worker: Local");

    await user.click(workerBtn);
    expect(
      screen.queryByRole("menuitemradio", { name: /Offline Node/i }),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("menuitemradio", { name: /Build Linux/i }),
    );
    expect(onSelectWorkerNode).toHaveBeenCalledWith("node-linux");

    // When locked after the first message, worker selector is disabled
    rerender(
      <NewChatContextBar
        projects={PROJECTS}
        selectedProjectId="p1"
        onSelectProject={vi.fn()}
        gitBranches={BRANCHES}
        useWorktree={false}
        onSelectBranch={vi.fn()}
        onSelectWorktree={vi.fn()}
        workerNodes={WORKER_NODES}
        selectedWorkerNodeId="node-linux"
        onSelectWorkerNode={onSelectWorkerNode}
        workerLocked={true}
      />,
    );

    const lockedBtn = screen.getByRole("button", {
      name: "Select execution worker",
    });
    expect(lockedBtn).toHaveTextContent("Worker: Build Linux");
    expect(lockedBtn).toBeDisabled();
  });

  it("displays the mapped remote folder without copying when a mapped project and remote worker are selected", () => {
    render(
      <NewChatContextBar
        projects={PROJECTS}
        selectedProjectId="p1"
        onSelectProject={vi.fn()}
        gitBranches={BRANCHES}
        useWorktree={false}
        onSelectBranch={vi.fn()}
        onSelectWorktree={vi.fn()}
        workerNodes={WORKER_NODES}
        selectedWorkerNodeId="node-linux"
        onSelectWorkerNode={vi.fn()}
        projectNodeMappings={MAPPINGS}
      />,
    );

    // Local git branch picker is hidden when targeting a remote worker
    expect(
      screen.queryByRole("button", { name: "Select git branch or worktree" }),
    ).not.toBeInTheDocument();

    const mappedBar = screen.getByTestId("remote-mapped-path-bar");
    expect(mappedBar).toHaveTextContent("/home/dev/helix-acp");
    expect(mappedBar).toHaveTextContent("No sync");
  });

  it("offers existing remote folder (via RemotePathPickerModal with sync_strategy = none) vs git-bundle sync for unmapped projects", async () => {
    const user = userEvent.setup();
    const onSelectRemoteExistingPath = vi.fn();
    const onSelectRemoteSyncMode = vi.fn();

    vi.mocked(projectSyncApi.browseRemoteWorkerDirectory).mockResolvedValueOnce({
      currentPath: "/home/dev/sproutshield",
      parentPath: "/home/dev",
      roots: [{ name: "Home", path: "/home/dev" }],
      entries: [],
    });
    const savedMapping: ProjectNodeMapping = {
      id: "map-new",
      projectId: "p2",
      nodeId: "node-linux",
      remoteWorkingDir: "/home/dev/sproutshield",
      syncStrategy: "none",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };
    vi.mocked(api.upsertProjectNodeMapping).mockResolvedValueOnce(savedMapping);

    render(
      <NewChatContextBar
        projects={PROJECTS}
        selectedProjectId="p2"
        onSelectProject={vi.fn()}
        gitBranches={BRANCHES}
        useWorktree={false}
        onSelectBranch={vi.fn()}
        onSelectWorktree={vi.fn()}
        workerNodes={WORKER_NODES}
        selectedWorkerNodeId="node-linux"
        onSelectWorkerNode={vi.fn()}
        projectNodeMappings={MAPPINGS}
        onSelectRemoteExistingPath={onSelectRemoteExistingPath}
        onSelectRemoteSyncMode={onSelectRemoteSyncMode}
      />,
    );

    const choiceBar = screen.getByTestId("remote-unmapped-choice-bar");
    expect(choiceBar).toBeInTheDocument();

    // Option 2: Auto-sync via git bundle
    await user.click(
      screen.getByRole("button", { name: /Auto-sync via git bundle/i }),
    );
    expect(onSelectRemoteSyncMode).toHaveBeenCalledWith("git_bundle");

    // Option 1: Use existing remote folder (no sync) -> opens RemotePathPickerModal
    await user.click(
      screen.getByRole("button", {
        name: /Use existing remote folder \(no sync\)/i,
      }),
    );

    expect(
      await screen.findByText("Browsing filesystem on Build Linux"),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Select This Folder" }),
    );

    await waitFor(() => {
      expect(api.upsertProjectNodeMapping).toHaveBeenCalledWith({
        projectId: "p2",
        nodeId: "node-linux",
        remoteWorkingDir: "/home/dev/sproutshield",
        syncStrategy: "none",
      });
      expect(onSelectRemoteExistingPath).toHaveBeenCalledWith(
        "/home/dev/sproutshield",
        savedMapping,
      );
    });
  });
});
