import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PermissionRequestCard from "./PermissionRequestCard";
import type { PermissionRequestEvent } from "../types";

const basePerm: PermissionRequestEvent = {
  requestId: "req-1",
  sessionId: "sess-1",
  title: "Run npm test",
  toolName: "run_command",
  kind: "execute",
  rawInput: { command: "npm test" },
  options: [
    { optionId: "allow", name: "Allow", kind: "allow_once" },
    { optionId: "reject", name: "Reject", kind: "reject_once" },
  ],
};

describe("PermissionRequestCard", () => {
  it("renders compact primary row by default without inline scope buttons", () => {
    render(
      <PermissionRequestCard
        perm={basePerm}
        hasProject={true}
        onRespond={vi.fn()}
      />,
    );

    expect(screen.getByText("Permission requested (run_command)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Allow once" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More allow options" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reject" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(screen.queryByText(/Allow run_command \(session\)/i)).not.toBeInTheDocument();
  });

  it("approves once, rejects, and cancels via primary buttons", async () => {
    const user = userEvent.setup();
    const onRespond = vi.fn();

    render(
      <PermissionRequestCard
        perm={basePerm}
        hasProject={true}
        onRespond={onRespond}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Allow once" }));
    expect(onRespond).toHaveBeenCalledWith("req-1", "allow", "once");

    await user.click(screen.getByRole("button", { name: "Reject" }));
    expect(onRespond).toHaveBeenCalledWith("req-1", "reject", "once");

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onRespond).toHaveBeenCalledWith("req-1", null);
  });

  it("opens dropdown with grouped session, project, and global options and closes on selection or Escape", async () => {
    const user = userEvent.setup();
    const onRespond = vi.fn();

    render(
      <PermissionRequestCard
        perm={basePerm}
        hasProject={true}
        onRespond={onRespond}
      />,
    );

    await user.click(screen.getByRole("button", { name: "More allow options" }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(screen.getByText("This session")).toBeInTheDocument();
    expect(screen.getByText("This project")).toBeInTheDocument();
    expect(screen.getByText("Global")).toBeInTheDocument();

    await user.click(
      screen.getByRole("menuitem", { name: "Allow run_command (project)" }),
    );
    expect(onRespond).toHaveBeenCalledWith("req-1", "allow", "project_tool");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "More allow options" }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("hides project-scoped options when hasProject is false", async () => {
    const user = userEvent.setup();

    render(
      <PermissionRequestCard
        perm={basePerm}
        hasProject={false}
        onRespond={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "More allow options" }));
    expect(screen.getByText("This session")).toBeInTheDocument();
    expect(screen.queryByText("This project")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: /project/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Always allow run_command" }),
    ).toBeInTheDocument();
  });

  it("renders secret-access header/reason and hides wildcard Allow all options for secret requests", async () => {
    const user = userEvent.setup();
    const onRespond = vi.fn();
    const secretPerm: PermissionRequestEvent = {
      requestId: "req-sec-1",
      sessionId: "sess-1",
      title: 'Access secret "github-pat"',
      toolName: "secret:github-pat",
      kind: "secret",
      rawInput: {
        secretName: "github-pat",
        description: "GitHub personal access token",
        reason: "Fetch pull request status via GitHub API",
      },
      options: [
        { optionId: "allow", name: "Allow", kind: "allow_once" },
        { optionId: "deny", name: "Deny", kind: "reject_once" },
      ],
    };

    render(
      <PermissionRequestCard
        perm={secretPerm}
        hasProject={true}
        onRespond={onRespond}
      />,
    );

    expect(screen.getByText("Secret access requested")).toBeInTheDocument();
    expect(screen.getByText("Secret Access")).toBeInTheDocument();
    expect(screen.getByText("github-pat")).toBeInTheDocument();
    expect(
      screen.getByText(/Fetch pull request status via GitHub API/),
    ).toBeInTheDocument();
    expect(
      screen.getByText("GitHub personal access token"),
    ).toBeInTheDocument();

    // Open allow menu and verify wildcard options are hidden while per-secret options remain
    await user.click(screen.getByRole("button", { name: "More allow options" }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "Allow all (session)" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "Allow all (project)" }),
    ).not.toBeInTheDocument();

    expect(
      screen.getByRole("menuitem", { name: "Allow github-pat (session)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Allow github-pat (project)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Always allow github-pat" }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("menuitem", { name: "Allow github-pat (session)" }),
    );
    expect(onRespond).toHaveBeenCalledWith("req-sec-1", "allow", "session_tool");
  });

  it("detects secret request from toolName prefix even when kind is omitted", async () => {
    const user = userEvent.setup();
    const secretByToolPerm: PermissionRequestEvent = {
      requestId: "req-sec-2",
      sessionId: "sess-1",
      title: 'Access secret "openai-key"',
      toolName: "secret:openai-key",
      options: [
        { optionId: "allow", name: "Allow", kind: "allow_once" },
        { optionId: "deny", name: "Deny", kind: "reject_once" },
      ],
    };

    render(
      <PermissionRequestCard
        perm={secretByToolPerm}
        hasProject={true}
        onRespond={vi.fn()}
      />,
    );

    expect(screen.getByText("Secret access requested")).toBeInTheDocument();
    expect(screen.getByText("openai-key")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "More allow options" }));
    expect(
      screen.queryByRole("menuitem", { name: "Allow all (session)" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "Allow all (project)" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Always allow openai-key" }),
    ).toBeInTheDocument();
  });
});
