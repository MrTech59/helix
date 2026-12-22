import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import WorkerNodesPanel from "./WorkerNodesPanel";
import * as api from "../api";
import type { Project, WorkerNode } from "../types";

vi.mock("../api", () => ({
  listWorkerNodes: vi.fn(),
  createWorkerNode: vi.fn(),
  updateWorkerNode: vi.fn(),
  deleteWorkerNode: vi.fn(),
  probeWorkerNode: vi.fn(),
  listProjects: vi.fn(),
  listProjectNodeMappings: vi.fn(),
  upsertProjectNodeMapping: vi.fn(),
  deleteProjectNodeMapping: vi.fn(),
  getCoordinatorAdvertiseUrl: vi.fn(),
  setCoordinatorAdvertiseUrl: vi.fn(),
  setWorkerNodePropagateSkills: vi.fn(),
  syncSettingsToWorkerNode: vi.fn(),
}));

const sampleNode: WorkerNode = {
  id: "node-1",
  name: "Mac Mini",
  kind: "remote_helix",
  url: "http://100.64.0.10:7420",
  hasToken: true,
  os: "macos",
  arch: "aarch64",
  version: "0.1.0",
  labels: ["macos", "xcode"],
  defaultAgentConnectionId: null,
  configJson: "{}",
  enabled: true,
  lastSeenAt: "2026-12-18T22:00:00Z",
  createdAt: "2026-12-18T22:00:00Z",
  updatedAt: "2026-12-18T22:00:00Z",
};

const sampleProject: Project = {
  id: "proj-1",
  name: "Helix ACP",
  description: "",
  instructions: "",
  working_dir: "C:\\dev\\helix-acp",
  default_agent_connection_id: null,
  default_config_options: "{}",
  permission_policy: "ask",
  memory_provider: null,
  memory_bank_id: null,
  enabled_mcp_server_ids: "[]",
  created_at: "2026-12-18T22:00:00Z",
  updated_at: "2026-12-18T22:00:00Z",
};

describe("WorkerNodesPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listProjects).mockResolvedValue([sampleProject]);
    vi.mocked(api.listProjectNodeMappings).mockResolvedValue([]);
    vi.mocked(api.getCoordinatorAdvertiseUrl).mockResolvedValue(null);
    vi.mocked(api.setCoordinatorAdvertiseUrl).mockImplementation(async (u) => u);
    vi.mocked(api.setWorkerNodePropagateSkills).mockImplementation(
      async (id, propagateSkills) => ({
        ...sampleNode,
        id,
        propagateSkills,
      }),
    );
    vi.mocked(api.syncSettingsToWorkerNode).mockResolvedValue({
      ok: true,
      nodeId: sampleNode.id,
      nodeName: sampleNode.name,
      appliedDomains: ["uiSettings", "uiAppearance"],
      warnings: [],
      syncedAt: "2026-12-22T19:00:00Z",
    });
  });

  it("renders empty state and creates a worker node via modal", async () => {
    const user = userEvent.setup();
    vi.mocked(api.listWorkerNodes)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([sampleNode]);
    vi.mocked(api.createWorkerNode).mockResolvedValue(sampleNode);

    render(<WorkerNodesPanel />);

    expect(
      await screen.findByText("No worker nodes configured"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /add node/i }));
    expect(
      screen.getByRole("dialog", { name: "Add Worker Node" }),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText("Name"), "Mac Mini");
    await user.type(
      screen.getByLabelText("Server URL"),
      "http://100.64.0.10:7420",
    );
    await user.type(
      screen.getByPlaceholderText(/6-digit pairing code/i),
      "123456",
    );
    await user.click(screen.getByRole("button", { name: "Add Worker Node" }));

    await waitFor(() => {
      expect(api.createWorkerNode).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Mac Mini",
          kind: "remote_helix",
          url: "http://100.64.0.10:7420",
          pairingCode: "123456",
        }),
      );
    });

    expect(await screen.findByText("Mac Mini")).toBeInTheDocument();
    expect(screen.getByText("macos / aarch64")).toBeInTheDocument();
  });

  it("probes a worker node and displays discovered capabilities", async () => {
    const user = userEvent.setup();
    vi.mocked(api.listWorkerNodes).mockResolvedValue([sampleNode]);
    vi.mocked(api.probeWorkerNode).mockResolvedValue({
      node: sampleNode,
      online: true,
      capabilities: {
        os: "macos",
        arch: "aarch64",
        version: "0.1.0",
        gitAvailable: true,
        agents: [
          { id: "ag-1", name: "Claude", transport: "stdio", isDefault: true },
        ],
      },
      error: null,
    });

    render(<WorkerNodesPanel />);
    await screen.findByText("Mac Mini");

    await user.click(screen.getByRole("button", { name: /test/i }));

    expect(
      await screen.findByText(/Online • 1 agent\(s\) • git ready/i),
    ).toBeInTheDocument();
  });

  it("loads and saves Coordinator Advertise URL", async () => {
    const user = userEvent.setup();
    vi.mocked(api.listWorkerNodes).mockResolvedValue([]);
    vi.mocked(api.getCoordinatorAdvertiseUrl).mockResolvedValue(
      "http://192.168.1.50:7420",
    );
    vi.mocked(api.setCoordinatorAdvertiseUrl).mockResolvedValue(
      "http://192.168.1.99:7420",
    );

    render(<WorkerNodesPanel />);
    const input = await screen.findByLabelText("Coordinator Advertise URL");
    expect(input).toHaveValue("http://192.168.1.50:7420");

    await user.clear(input);
    await user.type(input, "http://192.168.1.99:7420");
    await user.click(screen.getByRole("button", { name: /^save$/i }));

    await waitFor(() => {
      expect(api.setCoordinatorAdvertiseUrl).toHaveBeenCalledWith(
        "http://192.168.1.99:7420",
      );
    });
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });

  it(
    "creates and edits a container_profile worker node via modal",
    async () => {
      const user = userEvent.setup({ delay: null });
    const createdContainerNode: WorkerNode = {
      id: "node-container-1",
      name: "Linux Docker Worker",
      kind: "container_profile",
      url: "",
      hasToken: false,
      os: null,
      arch: null,
      version: null,
      labels: ["linux", "ephemeral"],
      defaultAgentConnectionId: null,
      configJson: JSON.stringify({
        runtime: "podman",
        image: "helix-worker:latest",
        port: 7900,
        env: { RUST_LOG: "info" },
        volumes: ["/host/cache:/root/.cargo"],
        network: "helix-net",
        extraArgs: ["--cpus=4"],
      }),
      enabled: true,
      lastSeenAt: null,
      createdAt: "2026-12-18T22:00:00Z",
      updatedAt: "2026-12-18T22:00:00Z",
    };

    const updatedContainerNode: WorkerNode = {
      ...createdContainerNode,
      name: "Linux Podman Worker",
      configJson: JSON.stringify({
        runtime: "podman",
        image: "helix-worker:v2",
        port: 7900,
        env: { RUST_LOG: "info" },
        volumes: ["/host/cache:/root/.cargo"],
        network: "helix-net",
        extraArgs: ["--cpus=4"],
      }),
    };

    vi.mocked(api.listWorkerNodes)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([createdContainerNode])
      .mockResolvedValueOnce([updatedContainerNode]);
    vi.mocked(api.createWorkerNode).mockResolvedValue(createdContainerNode);
    vi.mocked(api.updateWorkerNode).mockResolvedValue(updatedContainerNode);

    render(<WorkerNodesPanel />);
    await screen.findByText("No worker nodes configured");

    // Open Add Node modal and select container_profile via SearchableConfigSelect
    await user.click(screen.getByRole("button", { name: /add node/i }));
    await user.type(screen.getByLabelText("Name"), "Linux Docker Worker");
    await user.click(screen.getByRole("button", { name: "Node Type" }));
    await user.click(
      screen.getByRole("option", {
        name: "Ephemeral Container Profile (Docker / Podman)",
      }),
    );

    await user.click(screen.getByRole("button", { name: "Container Runtime" }));
    await user.click(screen.getByRole("option", { name: "Podman" }));
    await user.clear(screen.getByLabelText("Container Port"));
    await user.type(screen.getByLabelText("Container Port"), "7900");
    await user.type(
      screen.getByLabelText("Container Image"),
      "helix-worker:latest",
    );
    await user.type(screen.getByLabelText("Network (optional)"), "helix-net");
    await user.type(
      screen.getByLabelText(/Environment Variables/i),
      "RUST_LOG=info",
    );
    await user.type(
      screen.getByLabelText(/Volumes/i),
      "/host/cache:/root/.cargo",
    );
    await user.type(screen.getByLabelText(/Extra Args/i), "--cpus=4");
    await user.type(screen.getByLabelText(/Labels/i), "linux, ephemeral");

    await user.click(screen.getByRole("button", { name: "Add Worker Node" }));

    await waitFor(() => {
      expect(api.createWorkerNode).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Linux Docker Worker",
          kind: "container_profile",
          url: "",
          labels: ["linux", "ephemeral"],
          configJson: JSON.stringify({
            runtime: "podman",
            image: "helix-worker:latest",
            port: 7900,
            env: { RUST_LOG: "info" },
            volumes: ["/host/cache:/root/.cargo"],
            network: "helix-net",
            extraArgs: ["--cpus=4"],
          }),
        }),
      );
    });

    // Verify rendered container card shows image + runtime badge (not "No token")
    expect(await screen.findByText("Linux Docker Worker")).toBeInTheDocument();
    expect(
      screen.getByText(/helix-worker:latest • net:helix-net/i),
    ).toBeInTheDocument();
    expect(screen.getByText("podman")).toBeInTheDocument();
    expect(screen.queryByText("No token")).not.toBeInTheDocument();

    // Open Edit modal and verify existing container config is hydrated
    await user.click(
      screen.getByRole("button", { name: "Edit Linux Docker Worker" }),
    );
    expect(
      screen.getByRole("button", { name: "Container Runtime" }),
    ).toHaveTextContent("Podman");
    expect(screen.getByLabelText("Container Image")).toHaveValue(
      "helix-worker:latest",
    );
    expect(screen.getByLabelText("Network (optional)")).toHaveValue(
      "helix-net",
    );

    await user.clear(screen.getByLabelText("Name"));
    await user.type(screen.getByLabelText("Name"), "Linux Podman Worker");
    await user.clear(screen.getByLabelText("Container Image"));
    await user.type(screen.getByLabelText("Container Image"), "helix-worker:v2");
    await user.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(api.updateWorkerNode).toHaveBeenCalledWith(
        "node-container-1",
        expect.objectContaining({
          name: "Linux Podman Worker",
          kind: "container_profile",
          configJson: JSON.stringify({
            runtime: "podman",
            image: "helix-worker:v2",
            port: 7900,
            env: { RUST_LOG: "info" },
            volumes: ["/host/cache:/root/.cargo"],
            network: "helix-net",
            extraArgs: ["--cpus=4"],
          }),
        }),
      );
    });

    expect(await screen.findByText("Linux Podman Worker")).toBeInTheDocument();
    },
    15000,
  );

  it(
    "creates and edits an ssh_remote worker node via modal",
    async () => {
      const user = userEvent.setup({ delay: null });
    const createdSshNode: WorkerNode = {
      id: "node-ssh-1",
      name: "Proxmox Linux Runner",
      kind: "ssh_remote",
      url: "",
      hasToken: false,
      os: null,
      arch: null,
      version: null,
      labels: ["linux", "ssh"],
      defaultAgentConnectionId: null,
      configJson: JSON.stringify({
        destination: "dev@proxmox-worker",
        port: 2222,
        identityFile: "~/.ssh/id_ed25519",
        remoteBinary: "/usr/local/bin/helix-server",
        remotePort: 7901,
        workingDir: "/home/dev/repo",
        autoStartServer: true,
      }),
      enabled: true,
      lastSeenAt: null,
      createdAt: "2026-12-19T00:00:00Z",
      updatedAt: "2026-12-19T00:00:00Z",
    };

    const updatedSshNode: WorkerNode = {
      ...createdSshNode,
      name: "Proxmox Runner v2",
      configJson: JSON.stringify({
        destination: "dev@proxmox-worker-2",
        port: 2222,
        identityFile: "~/.ssh/id_ed25519",
        remoteBinary: "/usr/local/bin/helix-server",
        remotePort: 7901,
        workingDir: "/home/dev/repo",
        autoStartServer: false,
      }),
    };

    vi.mocked(api.listWorkerNodes)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([createdSshNode])
      .mockResolvedValueOnce([updatedSshNode]);
    vi.mocked(api.createWorkerNode).mockResolvedValue(createdSshNode);
    vi.mocked(api.updateWorkerNode).mockResolvedValue(updatedSshNode);

    render(<WorkerNodesPanel />);
    await screen.findByText("No worker nodes configured");

    await user.click(screen.getByRole("button", { name: /add node/i }));
    await user.type(screen.getByLabelText("Name"), "Proxmox Linux Runner");
    await user.click(screen.getByRole("button", { name: "Node Type" }));
    await user.click(
      screen.getByRole("option", { name: "SSH Remote Tunnel (Auto-Tunnel)" }),
    );

    await user.type(
      screen.getByLabelText("SSH Destination"),
      "dev@proxmox-worker",
    );
    await user.type(screen.getByLabelText("SSH Port (optional)"), "2222");
    await user.clear(screen.getByLabelText("Remote Server Port"));
    await user.type(screen.getByLabelText("Remote Server Port"), "7901");
    await user.type(
      screen.getByLabelText("Identity File (optional)"),
      "~/.ssh/id_ed25519",
    );
    await user.type(
      screen.getByLabelText("Remote Binary Path (optional)"),
      "/usr/local/bin/helix-server",
    );
    await user.type(
      screen.getByLabelText("Default Remote Working Dir (optional)"),
      "/home/dev/repo",
    );
    await user.type(screen.getByLabelText(/Labels/i), "linux, ssh");

    await user.click(screen.getByRole("button", { name: "Add Worker Node" }));

    await waitFor(() => {
      expect(api.createWorkerNode).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Proxmox Linux Runner",
          kind: "ssh_remote",
          url: "",
          labels: ["linux", "ssh"],
          configJson: JSON.stringify({
            destination: "dev@proxmox-worker",
            port: 2222,
            identityFile: "~/.ssh/id_ed25519",
            remoteBinary: "/usr/local/bin/helix-server",
            remotePort: 7901,
            workingDir: "/home/dev/repo",
            autoStartServer: true,
          }),
        }),
      );
    });

    // Verify rendered SSH node card shows SSH Tunnel badge, destination, and Test button
    expect(
      await screen.findByText("Proxmox Linux Runner"),
    ).toBeInTheDocument();
    expect(screen.getByText("SSH Tunnel")).toBeInTheDocument();
    expect(
      screen.getByText("ssh://dev@proxmox-worker:2222 → 127.0.0.1:7901"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /test/i })).toBeInTheDocument();

    // Open Edit modal and verify existing SSH config is hydrated
    await user.click(
      screen.getByRole("button", { name: "Edit Proxmox Linux Runner" }),
    );
    expect(screen.getByLabelText("SSH Destination")).toHaveValue(
      "dev@proxmox-worker",
    );
    expect(screen.getByLabelText("SSH Port (optional)")).toHaveValue(2222);
    expect(screen.getByLabelText("Remote Server Port")).toHaveValue(7901);
    expect(screen.getByLabelText("Identity File (optional)")).toHaveValue(
      "~/.ssh/id_ed25519",
    );
    expect(screen.getByLabelText("Remote Binary Path (optional)")).toHaveValue(
      "/usr/local/bin/helix-server",
    );
    expect(
      screen.getByLabelText("Default Remote Working Dir (optional)"),
    ).toHaveValue("/home/dev/repo");
    expect(
      screen.getByLabelText(/Auto-start remote helix-server/i),
    ).toBeChecked();

    await user.clear(screen.getByLabelText("Name"));
    await user.type(screen.getByLabelText("Name"), "Proxmox Runner v2");
    await user.clear(screen.getByLabelText("SSH Destination"));
    await user.type(
      screen.getByLabelText("SSH Destination"),
      "dev@proxmox-worker-2",
    );
    await user.click(screen.getByLabelText(/Auto-start remote helix-server/i));
    await user.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(api.updateWorkerNode).toHaveBeenCalledWith(
        "node-ssh-1",
        expect.objectContaining({
          name: "Proxmox Runner v2",
          kind: "ssh_remote",
          configJson: JSON.stringify({
            destination: "dev@proxmox-worker-2",
            port: 2222,
            identityFile: "~/.ssh/id_ed25519",
            remoteBinary: "/usr/local/bin/helix-server",
            remotePort: 7901,
            workingDir: "/home/dev/repo",
            autoStartServer: false,
          }),
        }),
      );
    });

    expect(await screen.findByText("Proxmox Runner v2")).toBeInTheDocument();
    },
    15000,
  );

  it("displays worker version badge and updates it when probed", async () => {
    const user = userEvent.setup();
    const updatedNode: WorkerNode = { ...sampleNode, version: "0.2.4" };
    vi.mocked(api.listWorkerNodes)
      .mockResolvedValueOnce([sampleNode])
      .mockResolvedValueOnce([updatedNode]);
    vi.mocked(api.probeWorkerNode).mockResolvedValue({
      node: updatedNode,
      online: true,
      capabilities: {
        os: "macos",
        arch: "aarch64",
        version: "0.2.4",
        gitAvailable: true,
        agents: [],
      },
      error: null,
    });

    render(<WorkerNodesPanel />);

    expect(await screen.findByText("v0.1.0")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /test/i }));

    expect(await screen.findByText("v0.2.4")).toBeInTheDocument();
  });

  it("uses SearchableConfigSelect for Project Paths modal dropdowns and saves mapping", async () => {
    const user = userEvent.setup({ delay: null });
    const secondProject: Project = {
      ...sampleProject,
      id: "proj-2",
      name: "Sproutshield",
    };
    vi.mocked(api.listWorkerNodes).mockResolvedValue([sampleNode]);
    vi.mocked(api.listProjects).mockResolvedValue([
      sampleProject,
      secondProject,
    ]);
    vi.mocked(api.upsertProjectNodeMapping).mockResolvedValue({
      id: "map-1",
      projectId: "proj-2",
      nodeId: sampleNode.id,
      remoteWorkingDir: "~/projects/sproutshield",
      syncStrategy: "git_bundle",
      createdAt: "2026-12-20T00:00:00Z",
      updatedAt: "2026-12-20T00:00:00Z",
    });

    render(<WorkerNodesPanel />);
    await screen.findByText("Mac Mini");

    await user.click(screen.getByRole("button", { name: /paths/i }));
    const dialog = screen.getByRole("dialog", {
      name: "Project Paths for Mac Mini",
    });
    expect(dialog.querySelector("select")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Project" }));
    await user.click(screen.getByRole("option", { name: "Sproutshield" }));

    await user.click(screen.getByRole("button", { name: "Sync Strategy" }));
    await user.click(
      screen.getByRole("option", { name: "Coordinator Git Bundle" }),
    );

    await user.type(
      screen.getByLabelText("Remote Repository Path"),
      "~/projects/sproutshield",
    );
    await user.click(screen.getByRole("button", { name: "Save Mapping" }));

    await waitFor(() => {
      expect(api.upsertProjectNodeMapping).toHaveBeenCalledWith({
        projectId: "proj-2",
        nodeId: sampleNode.id,
        remoteWorkingDir: "~/projects/sproutshield",
        syncStrategy: "git_bundle",
      });
    });
  });

  it("toggles skills propagation on a worker node card", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.listWorkerNodes).mockResolvedValue([
      { ...sampleNode, propagateSkills: false },
    ]);
    vi.mocked(api.setWorkerNodePropagateSkills).mockResolvedValue({
      ...sampleNode,
      propagateSkills: true,
    });

    render(<WorkerNodesPanel />);
    await screen.findByText("Mac Mini");

    const toggleBtn = screen.getByRole("button", {
      name: "Propagate skills to Mac Mini",
    });
    expect(toggleBtn).toHaveAttribute("aria-pressed", "false");

    await user.click(toggleBtn);

    await waitFor(() => {
      expect(api.setWorkerNodePropagateSkills).toHaveBeenCalledWith(
        "node-1",
        true,
      );
    });
    expect(await screen.findByText("Skills sync")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Propagate skills to Mac Mini" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("pushes coordinator settings to a worker node via the Sync Settings modal", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.listWorkerNodes).mockResolvedValue([sampleNode]);
    vi.mocked(api.syncSettingsToWorkerNode).mockResolvedValue({
      ok: true,
      nodeId: "node-1",
      nodeName: "Mac Mini",
      appliedDomains: ["uiSettings", "customThemes"],
      warnings: ["No matching local agent connection found for default preferences"],
      syncedAt: "2026-12-22T19:00:00Z",
    });

    render(<WorkerNodesPanel />);
    await screen.findByText("Mac Mini");

    await user.click(
      screen.getByRole("button", { name: "Sync settings to Mac Mini" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Sync Settings to Mac Mini",
    });
    expect(dialog).toBeInTheDocument();

    // Uncheck Appearance before pushing
    await user.click(
      screen.getByLabelText(/Appearance \(color mode, presets/i),
    );
    await user.click(screen.getByRole("button", { name: "Push Settings" }));

    await waitFor(() => {
      expect(api.syncSettingsToWorkerNode).toHaveBeenCalledWith("node-1", {
        includeUiSettings: true,
        includeAppearance: false,
        includeCustomThemes: true,
        includeFeatureFlags: true,
        includeDefaultAgentPreferences: true,
      });
    });

    expect(
      await screen.findByText(/Synced uiSettings, customThemes to Mac Mini/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/No matching local agent connection found/i),
    ).toBeInTheDocument();
  });

  it("supports enabling skills propagation and syncing settings immediately after adding a node", async () => {
    const user = userEvent.setup({ delay: null });
    const createdNode: WorkerNode = {
      ...sampleNode,
      id: "node-new",
      name: "Ubuntu Builder",
      propagateSkills: true,
    };
    vi.mocked(api.listWorkerNodes)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([createdNode]);
    vi.mocked(api.createWorkerNode).mockResolvedValue(createdNode);
    vi.mocked(api.syncSettingsToWorkerNode).mockResolvedValue({
      ok: true,
      nodeId: "node-new",
      nodeName: "Ubuntu Builder",
      appliedDomains: ["uiSettings", "uiAppearance", "customThemes"],
      warnings: [],
      syncedAt: "2026-12-22T19:00:00Z",
    });

    render(<WorkerNodesPanel />);
    await screen.findByText("No worker nodes configured");

    await user.click(screen.getByRole("button", { name: /add node/i }));
    await user.type(screen.getByLabelText("Name"), "Ubuntu Builder");
    await user.type(
      screen.getByLabelText("Server URL"),
      "http://100.64.0.22:7420",
    );
    await user.click(screen.getByLabelText(/Propagate local agent skills/i));
    await user.click(
      screen.getByLabelText(/Push coordinator settings & defaults after adding/i),
    );
    await user.click(screen.getByRole("button", { name: "Add Worker Node" }));

    await waitFor(() => {
      expect(api.createWorkerNode).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Ubuntu Builder",
          propagateSkills: true,
        }),
      );
    });
    await waitFor(() => {
      expect(api.syncSettingsToWorkerNode).toHaveBeenCalledWith("node-new");
    });

    expect(
      await screen.findByText(/Settings synced \(uiSettings, uiAppearance, customThemes\)/i),
    ).toBeInTheDocument();
  });

  it("displays unauthorized/offline sync errors and disables Push Settings when no domains are selected", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.listWorkerNodes).mockResolvedValue([sampleNode]);
    vi.mocked(api.syncSettingsToWorkerNode).mockRejectedValue(
      new Error("Worker node 'Mac Mini' rejected settings sync (HTTP 403): forbidden"),
    );

    render(<WorkerNodesPanel />);
    await screen.findByText("Mac Mini");

    await user.click(
      screen.getByRole("button", { name: "Sync settings to Mac Mini" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Sync Settings to Mac Mini",
    });
    const pushBtn = within(dialog).getByRole("button", { name: "Push Settings" });
    expect(pushBtn).toBeEnabled();

    // Unchecking all 5 domains disables Push Settings
    const checkboxes = within(dialog).getAllByRole("checkbox");
    for (const cb of checkboxes) {
      await user.click(cb);
    }
    expect(pushBtn).toBeDisabled();

    // Re-enable one domain and push -> error is displayed cleanly in the modal
    await user.click(checkboxes[0]);
    expect(pushBtn).toBeEnabled();
    await user.click(pushBtn);

    expect(
      await within(dialog).findByText(/rejected settings sync \(HTTP 403\)/i),
    ).toBeInTheDocument();
  });
});
