import { render, screen, waitFor } from "@testing-library/react";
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

  it("creates and edits a container_profile worker node via modal", async () => {
    const user = userEvent.setup();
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

    // Open Add Node modal and select container_profile
    await user.click(screen.getByRole("button", { name: /add node/i }));
    await user.type(screen.getByLabelText("Name"), "Linux Docker Worker");
    await user.selectOptions(
      screen.getByLabelText("Node Type"),
      "container_profile",
    );

    await user.selectOptions(
      screen.getByLabelText("Container Runtime"),
      "podman",
    );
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
    expect(screen.getByLabelText("Container Runtime")).toHaveValue("podman");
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
  });
});
