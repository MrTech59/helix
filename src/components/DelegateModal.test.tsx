import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import DelegateModal from "./DelegateModal";
import type {
  AgentConnection,
  DelegateRemoteTaskResult,
  WorkerNode,
} from "../types";

vi.mock("../api", () => ({
  listWorkerNodes: vi.fn().mockResolvedValue([]),
}));

const sampleAgents: AgentConnection[] = [
  {
    id: "agent-1",
    name: "Claude Code",
    transport: "stdio",
    config: JSON.stringify({ command: "claude-code-acp" }),
    is_default: true,
    default_config_options: "{}",
    created_at: "2026-01-01T00:00:00Z",
  },
];

const sampleWorkerNodes: WorkerNode[] = [
  {
    id: "node-remote",
    name: "Build Linux",
    kind: "remote_helix",
    url: "http://10.0.0.5:8765",
    hasToken: true,
    labels: ["linux"],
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
    labels: [],
    configJson: JSON.stringify({ destination: "dev@10.0.0.8" }),
    enabled: true,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  },
  {
    id: "node-disabled",
    name: "Disabled Box",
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

describe("DelegateModal", () => {
  it("delegates locally by default and closes on completion", async () => {
    const user = userEvent.setup();
    const onDelegate = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <DelegateModal
        agents={sampleAgents}
        defaultAgentId="agent-1"
        hasProject={true}
        workerNodes={sampleWorkerNodes}
        onDelegate={onDelegate}
        onClose={onClose}
      />,
    );

    // Keep-alive toggle should not be shown for Local execution
    expect(
      screen.queryByLabelText(/Keep remote session alive/i),
    ).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Task Prompt"), "Run local tests");
    await user.click(
      screen.getByRole("button", { name: "Launch delegated session" }),
    );

    await waitFor(() => {
      expect(onDelegate).toHaveBeenCalledWith({
        agentConnectionId: "agent-1",
        prompt: "Run local tests",
        useWorktree: true,
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("allows targeting an enabled WorkerNode, toggling keep-alive, and displays remote session info on completion", async () => {
    const user = userEvent.setup();
    const remoteResult: DelegateRemoteTaskResult = {
      sessionId: "local-mirror-1",
      remoteTaskId: "rt-keep-99",
      nodeId: "node-ssh",
      nodeName: "Proxmox Dev",
      nodeKind: "ssh_remote",
      status: "completed",
      error: null,
      keepAlive: true,
      remoteSessionId: "remote-sess-abc",
      remoteWorkingDir: "/home/dev/repo/.helix-worktrees/remote-rt-keep-99",
      output: "All checks passed remotely.",
    };
    const onDelegate = vi.fn().mockResolvedValue(remoteResult);
    const onClose = vi.fn();

    render(
      <DelegateModal
        agents={sampleAgents}
        defaultAgentId="agent-1"
        hasProject={true}
        workerNodes={sampleWorkerNodes}
        onDelegate={onDelegate}
        onClose={onClose}
      />,
    );

    // Open Execution Target dropdown
    await user.click(screen.getByRole("button", { name: "Execution Target" }));

    // Disabled node must not appear; enabled nodes must appear
    expect(screen.queryByText(/Disabled Box/)).not.toBeInTheDocument();
    expect(screen.getByText(/Build Linux \(Remote Helix\)/)).toBeInTheDocument();

    // Select the SSH remote node
    await user.click(screen.getByText(/Proxmox Dev \(SSH Tunnel\)/));

    // Toggle "Keep remote session alive"
    const keepAliveCheckbox = screen.getByLabelText(
      /Keep remote session alive/i,
    );
    expect(keepAliveCheckbox).not.toBeChecked();
    await user.click(keepAliveCheckbox);
    expect(keepAliveCheckbox).toBeChecked();

    await user.type(
      screen.getByLabelText("Task Prompt"),
      "Run remote build and keep session open",
    );
    await user.click(
      screen.getByRole("button", { name: "Dispatch to remote worker" }),
    );

    await waitFor(() => {
      expect(onDelegate).toHaveBeenCalledWith({
        agentConnectionId: "",
        prompt: "Run remote build and keep session open",
        useWorktree: true,
        targetNodeId: "node-ssh",
        keepAlive: true,
      });
    });

    // Modal stays open to display remote session info
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId("remote-delegate-result")).toBeInTheDocument();
    expect(screen.getByTestId("remote-session-id")).toHaveTextContent(
      "remote-sess-abc",
    );
    expect(screen.getByTestId("remote-working-dir")).toHaveTextContent(
      "/home/dev/repo/.helix-worktrees/remote-rt-keep-99",
    );
    expect(screen.getByText(/All checks passed remotely\./)).toBeInTheDocument();

    // Clicking Done closes the modal
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes immediately when remote delegation returns status running so user jumps into live child session", async () => {
    const user = userEvent.setup();
    const runningResult: DelegateRemoteTaskResult = {
      sessionId: "local-mirror-live",
      remoteTaskId: "rt-live-1",
      nodeId: "node-remote",
      nodeName: "Build Linux",
      nodeKind: "remote_helix",
      status: "running",
      error: null,
      keepAlive: false,
      remoteSessionId: null,
      remoteWorkingDir: null,
      output: "",
    };
    const onDelegate = vi.fn().mockResolvedValue(runningResult);
    const onClose = vi.fn();

    render(
      <DelegateModal
        agents={sampleAgents}
        defaultAgentId="agent-1"
        hasProject={true}
        workerNodes={sampleWorkerNodes}
        onDelegate={onDelegate}
        onClose={onClose}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Execution Target" }));
    await user.click(screen.getByText(/Build Linux \(Remote Helix\)/));
    await user.type(
      screen.getByLabelText("Task Prompt"),
      "Run live streaming build",
    );
    await user.click(
      screen.getByRole("button", { name: "Dispatch to remote worker" }),
    );

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.queryByTestId("remote-delegate-result"),
    ).not.toBeInTheDocument();
  });

  it("supports selecting multiple remote worker nodes in parallel fan-out", async () => {
    const user = userEvent.setup();
    const runningResult: DelegateRemoteTaskResult = {
      sessionId: "local-mirror-multi-1",
      remoteTaskId: "rt-multi-1",
      nodeId: "node-remote",
      nodeName: "Build Linux",
      nodeKind: "remote_helix",
      status: "running",
      error: null,
      keepAlive: false,
      remoteSessionId: null,
      remoteWorkingDir: null,
      output: "",
    };
    const onDelegate = vi.fn().mockResolvedValue(runningResult);
    const onClose = vi.fn();

    render(
      <DelegateModal
        agents={sampleAgents}
        defaultAgentId="agent-1"
        hasProject={true}
        workerNodes={sampleWorkerNodes}
        onDelegate={onDelegate}
        onClose={onClose}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Execution Target" }));
    await user.click(screen.getByText(/Build Linux \(Remote Helix\)/));

    // Multi-target list appears with Build Linux pre-checked
    expect(screen.getByTestId("remote-multi-target-list")).toBeInTheDocument();
    const linuxCheckbox = screen.getByLabelText("Select remote worker Build Linux");
    const sshCheckbox = screen.getByLabelText("Select remote worker Proxmox Dev");
    expect(linuxCheckbox).toBeChecked();
    expect(sshCheckbox).not.toBeChecked();

    // Check Proxmox Dev as well
    await user.click(sshCheckbox);
    expect(sshCheckbox).toBeChecked();

    await user.type(
      screen.getByLabelText("Task Prompt"),
      "Test branch on Linux and Proxmox",
    );
    await user.click(
      screen.getByRole("button", { name: "Dispatch to 2 remote workers" }),
    );

    await waitFor(() => {
      expect(onDelegate).toHaveBeenCalledWith({
        agentConnectionId: "",
        prompt: "Test branch on Linux and Proxmox",
        useWorktree: true,
        targetNodeId: "node-remote",
        targetNodeIds: ["node-remote", "node-ssh"],
        keepAlive: false,
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
