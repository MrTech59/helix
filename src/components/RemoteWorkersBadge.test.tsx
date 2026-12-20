import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import RemoteWorkersBadge from "./RemoteWorkersBadge";
import type { RemoteDelegationSnapshot } from "../types";

const sampleRuns: RemoteDelegationSnapshot[] = [
  {
    remoteTaskId: "rt-linux-1",
    parentSessionId: "parent-1",
    sessionId: "child-linux-1",
    nodeId: "node-linux",
    nodeName: "Linux Box",
    nodeKind: "ssh_remote",
    title: "Test branch on Linux",
    status: "running",
    error: null,
    keepAlive: false,
    remoteSessionId: null,
    remoteWorkingDir: null,
    output: "",
    startedAt: "2026-12-20T08:00:00Z",
    updatedAt: "2026-12-20T08:00:05Z",
  },
  {
    remoteTaskId: "rt-mac-1",
    parentSessionId: "parent-1",
    sessionId: "child-mac-1",
    nodeId: "node-mac",
    nodeName: "Mac Mini",
    nodeKind: "remote_helix",
    title: "Test branch on macOS",
    status: "completed",
    error: null,
    keepAlive: true,
    remoteSessionId: "remote-mac-sess-1",
    remoteWorkingDir: "~/helix-workspaces/helix-acp",
    output: "All macOS tests passed",
    startedAt: "2026-12-20T08:00:00Z",
    updatedAt: "2026-12-20T08:01:00Z",
  },
];

describe("RemoteWorkersBadge", () => {
  it("renders nothing when there are no remote worker runs", () => {
    const { container } = render(<RemoteWorkersBadge runs={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("shows running count, opens popover with remote workers, and opens child session on click", async () => {
    const user = userEvent.setup();
    const onOpenSession = vi.fn();

    render(
      <RemoteWorkersBadge runs={sampleRuns} onOpenSession={onOpenSession} />,
    );

    const pill = screen.getByRole("button", {
      name: /2 Remote Workers · 1 running/i,
    });
    expect(pill).toBeInTheDocument();

    await user.click(pill);
    expect(screen.getByTestId("remote-workers-popover")).toBeInTheDocument();
    expect(screen.getByText("Linux Box")).toBeInTheDocument();
    expect(screen.getByText("Mac Mini")).toBeInTheDocument();

    await user.click(screen.getByText("Linux Box"));
    expect(onOpenSession).toHaveBeenCalledWith("child-linux-1");
    expect(
      screen.queryByTestId("remote-workers-popover"),
    ).not.toBeInTheDocument();
  });

  it("displays failure error message in popover for failed worker runs", async () => {
    const user = userEvent.setup();
    const failedRun: RemoteDelegationSnapshot = {
      ...sampleRuns[0],
      remoteTaskId: "rt-fail-1",
      status: "failed",
      error: "No ACP agent is configured on this remote worker.",
    };

    render(<RemoteWorkersBadge runs={[failedRun]} onOpenSession={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /1 Remote Worker/i }));
    expect(
      screen.getByText("No ACP agent is configured on this remote worker."),
    ).toBeInTheDocument();
  });
});
