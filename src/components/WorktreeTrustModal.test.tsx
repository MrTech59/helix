import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import WorktreeTrustModal from "./WorktreeTrustModal";

describe("WorktreeTrustModal", () => {
  it("renders nothing when closed", () => {
    const { container } = render(
      <WorktreeTrustModal
        open={false}
        repoRoot="/repos/demo"
        setupCommands={["npm ci"]}
        teardownCommands={[]}
        onApprove={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(container.innerHTML).toBe("");
    expect(screen.queryByTestId("worktree-trust-modal")).not.toBeInTheDocument();
  });

  it("renders portaled modal with setup/teardown commands and calls onApprove", async () => {
    const user = userEvent.setup();
    const onApprove = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <WorktreeTrustModal
        open={true}
        repoRoot="/repos/helix"
        yamlSource=".helix.yaml"
        setupCommands={["npm ci", "npx prisma generate"]}
        teardownCommands={["docker compose down"]}
        hooksHash="abcdef1234567890"
        trustStatus="untrusted"
        onApprove={onApprove}
        onClose={onClose}
      />,
    );

    const dialog = screen.getByTestId("worktree-trust-modal");
    expect(dialog).toBeInTheDocument();
    expect(dialog.className).toContain("z-[70]");
    expect(screen.getByText("Approve Worktree Hooks")).toBeInTheDocument();
    expect(screen.getByText("/repos/helix")).toBeInTheDocument();
    expect(screen.getByText(".helix.yaml")).toBeInTheDocument();
    expect(screen.getByText("npm ci")).toBeInTheDocument();
    expect(screen.getByText("npx prisma generate")).toBeInTheDocument();
    expect(screen.getByText("docker compose down")).toBeInTheDocument();

    await user.click(screen.getByTestId("approve-worktree-trust-btn"));
    await waitFor(() => expect(onApprove).toHaveBeenCalledTimes(1));
  });

  it("displays changed-hooks warning when trustStatus is changed", () => {
    render(
      <WorktreeTrustModal
        open={true}
        repoRoot="/repos/helix"
        setupCommands={["cargo fetch"]}
        teardownCommands={[]}
        trustStatus="changed"
        onApprove={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(
      screen.getByText("Worktree Hooks Changed — Re-Approve Required"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/worktree hook commands changed since you last approved/i),
    ).toBeInTheDocument();
  });

  it("closes on Escape and Skip Hooks click", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <WorktreeTrustModal
        open={true}
        repoRoot="/repos/helix"
        setupCommands={["npm ci"]}
        teardownCommands={[]}
        onApprove={vi.fn()}
        onClose={onClose}
      />,
    );

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Skip Hooks" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
