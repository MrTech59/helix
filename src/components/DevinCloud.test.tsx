import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import DevinProjectConfigCard from "./DevinProjectConfigCard";
import DevinSessionControls from "./DevinSessionControls";
import UnifiedModelPicker from "./UnifiedModelPicker";
import { resolveAgentBrand } from "./AgentIcon";
import type { AgentConnection } from "../types";

vi.mock("../api", () => ({
  getProjectDevinConfig: vi.fn(),
  updateProjectDevinConfig: vi.fn(),
  deleteProjectDevinConfig: vi.fn(),
  listDevinOrgResources: vi.fn(),
  getDevinSessionStatus: vi.fn(),
  archiveDevinSession: vi.fn(),
  unarchiveDevinSession: vi.fn(),
  terminateDevinSession: vi.fn(),
  syncDevinSessionMessages: vi.fn(),
}));

import * as api from "../api";

const devinAgent: AgentConnection = {
  id: "agent-devin-1",
  name: "Devin Cloud",
  transport: "devin-cloud",
  config: JSON.stringify({ token: "{{secret:devin-pat}}", orgId: "org-work" }),
  is_default: false,
  default_config_options: "{}",
  created_at: "2026-12-17T00:00:00Z",
};

describe("Devin Cloud UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves devin brand for devin-cloud transport and preset", () => {
    expect(resolveAgentBrand(devinAgent)).toBe("devin");
    expect(resolveAgentBrand(null, "devin-cloud")).toBe("devin");
  });

  it("loads org resources and saves project-level Devin defaults", async () => {
    vi.mocked(api.getProjectDevinConfig).mockResolvedValue(null);
    vi.mocked(api.listDevinOrgResources).mockResolvedValue({
      repositories: [{ id: "r1", fullName: "acme/desktop-app" }],
      playbooks: [{ playbookId: "pb-1", title: "Mac + Win Tests" }],
      blueprints: [{ id: "snap-1", name: "Desktop CI VM" }],
    });
    vi.mocked(api.updateProjectDevinConfig).mockImplementation(
      async (cfg) => cfg,
    );

    render(<DevinProjectConfigCard projectId="proj-1" agents={[devinAgent]} />);

    await waitFor(() => {
      expect(screen.getByText("Devin Cloud Defaults")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Load Org Resources/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Loaded 1 repos, 1 playbooks, 1 VM templates/i),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Add Devin repository"), {
      target: { value: "acme/desktop-app" },
    });
    fireEvent.change(screen.getByLabelText("Project Devin Playbook"), {
      target: { value: "pb-1" },
    });
    fireEvent.change(screen.getByLabelText("Project Devin VM Template"), {
      target: { value: "snap-1" },
    });
    fireEvent.change(screen.getByLabelText("Project Devin Max ACU Limit"), {
      target: { value: "15" },
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Save Devin Defaults/i }),
    );

    await waitFor(() => {
      expect(api.updateProjectDevinConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: "proj-1",
          repos: ["acme/desktop-app"],
          playbookId: "pb-1",
          playbookTitle: "Mac + Win Tests",
          snapshotId: "snap-1",
          snapshotName: "Desktop CI VM",
          maxAcuLimit: 15,
        }),
      );
    });
  });

  it("renders Devin session status, ACU, PR chip, Open in Devin link, and lifecycle actions", async () => {
    vi.mocked(api.getDevinSessionStatus).mockResolvedValue({
      sessionId: "devin-abc123",
      orgId: "org-work",
      status: "working",
      url: "https://app.devin.ai/sessions/abc123",
      acusConsumed: 2.5,
      pullRequests: [
        { prUrl: "https://github.com/acme/desktop-app/pull/7", prState: "open" },
      ],
      tags: [],
    });
    vi.mocked(api.archiveDevinSession).mockResolvedValue(undefined);
    vi.mocked(api.syncDevinSessionMessages).mockResolvedValue(2);

    const onSynced = vi.fn();
    render(
      <DevinSessionControls
        sessionId="sess-1"
        acpSessionId="devin-abc123"
        onMessagesSynced={onSynced}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("working")).toBeInTheDocument();
    });
    expect(screen.getByText("2.50 ACU")).toBeInTheDocument();

    const openLink = screen.getByRole("link", { name: /Open in Devin/i });
    expect(openLink).toHaveAttribute(
      "href",
      "https://app.devin.ai/sessions/abc123",
    );

    const prLink = screen.getByRole("link", { name: /^PR$/i });
    expect(prLink).toHaveAttribute(
      "href",
      "https://github.com/acme/desktop-app/pull/7",
    );

    fireEvent.click(screen.getByLabelText("Refresh Devin Cloud session"));
    await waitFor(() => {
      expect(api.syncDevinSessionMessages).toHaveBeenCalledWith(
        "sess-1",
        null,
        true,
      );
      expect(onSynced).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByLabelText("Sleep Devin session"));
    await waitFor(() => {
      expect(api.archiveDevinSession).toHaveBeenCalledWith("sess-1");
    });
  });

  it("renders Devin version in the main model list and org/repos as searchable dropdowns in UnifiedModelPicker", () => {
    const onChangeConfigOption = vi.fn();
    render(
      <UnifiedModelPicker
        agents={[devinAgent]}
        selectedAgentId={devinAgent.id}
        configOptions={[
          {
            id: "devin_version",
            name: "Devin version",
            type: "select",
            currentValue: "devin-2-5",
            options: [
              { value: "devin-auto", name: "Fusion" },
              { value: "devin-2-5", name: "Devin 2.5" },
            ],
          },
          {
            id: "org_id",
            name: "Organization",
            type: "select",
            currentValue: "org_1",
            options: [{ value: "org_1", name: "TimSoft" }],
          },
          {
            id: "repos",
            name: "Repositories",
            type: "select",
            currentValue: "",
            options: [
              { value: "org/repo-1", name: "repo-1" },
              { value: "org/repo-2", name: "repo-2" },
              { value: "org/repo-3", name: "repo-3" },
              { value: "org/repo-4", name: "repo-4" },
              { value: "org/repo-5", name: "repo-5" },
            ],
          },
          {
            id: "platform",
            name: "Platform",
            type: "select",
            currentValue: "linux",
            options: [
              { value: "linux", name: "Linux" },
              { value: "macos", name: "macOS" },
              { value: "windows", name: "Windows" },
            ],
          },
        ]}
        open={true}
        onOpenChange={vi.fn()}
        onSelectAgent={vi.fn()}
        onChangeConfigOption={onChangeConfigOption}
        onManageAgents={vi.fn()}
      />,
    );

    // devin_version should populate the searchable model list
    expect(screen.getByText("Fusion")).toBeInTheDocument();

    // Organization is always a searchable dropdown (even with 1 org)
    const orgTrigger = screen.getByRole("button", { name: "Organization" });
    expect(orgTrigger).toHaveAttribute("aria-haspopup", "listbox");

    // Repositories uses SearchableConfigSelect with search input
    const repoTrigger = screen.getByRole("button", { name: "Repositories" });
    fireEvent.click(repoTrigger);
    const searchInput = screen.getByLabelText("Filter repositories options");
    fireEvent.change(searchInput, { target: { value: "repo-2" } });
    fireEvent.click(screen.getByRole("option", { name: "repo-2" }));
    expect(onChangeConfigOption).toHaveBeenCalledWith("repos", "org/repo-2");

    // platform (3 options) stays as a segmented pill group
    expect(screen.getByRole("group", { name: "Platform" })).toBeInTheDocument();
  });

  it("throttles rapid automatic status refreshes within the 15s cooldown", async () => {
    vi.mocked(api.getDevinSessionStatus).mockResolvedValue({
      sessionId: "devin-abc123",
      orgId: "org-work",
      status: "working",
      url: "https://app.devin.ai/sessions/abc123",
      acusConsumed: 1.0,
      pullRequests: [],
      tags: [],
    });

    const { rerender } = render(
      <DevinSessionControls
        sessionId="sess-1"
        acpSessionId="devin-abc123"
        refreshTrigger={0}
      />,
    );

    await waitFor(() => {
      expect(api.getDevinSessionStatus).toHaveBeenCalledTimes(1);
    });

    // Rapid auto-refreshes within 15s should be skipped
    rerender(
      <DevinSessionControls
        sessionId="sess-1"
        acpSessionId="devin-abc123"
        refreshTrigger={1}
      />,
    );
    rerender(
      <DevinSessionControls
        sessionId="sess-1"
        acpSessionId="devin-abc123"
        refreshTrigger={2}
      />,
    );

    expect(api.getDevinSessionStatus).toHaveBeenCalledTimes(1);
  });

  it("does not loop or re-fetch when parent passes new inline callback references on re-render", async () => {
    vi.mocked(api.getDevinSessionStatus).mockResolvedValue({
      sessionId: "devin-abc123",
      orgId: "org-work",
      status: "running",
      url: "https://app.devin.ai/sessions/abc123",
      acusConsumed: 0,
      sessionSize: "xs",
      pullRequests: [],
      tags: [],
    });
    vi.mocked(api.syncDevinSessionMessages).mockResolvedValue(0);

    const { rerender } = render(
      <DevinSessionControls
        sessionId="sess-1"
        acpSessionId="devin-abc123"
        onInfoChange={() => {}}
        onMessagesSynced={() => {}}
      />,
    );

    await waitFor(() => {
      expect(api.getDevinSessionStatus).toHaveBeenCalledTimes(1);
    });

    // Simulate parent re-render with fresh inline callbacks
    rerender(
      <DevinSessionControls
        sessionId="sess-1"
        acpSessionId="devin-abc123"
        onInfoChange={() => {}}
        onMessagesSynced={() => {}}
      />,
    );

    expect(api.getDevinSessionStatus).toHaveBeenCalledTimes(1);
  });

  it("renders labeled Sync button and skips auto message sync while a Helix turn is loading", async () => {
    vi.mocked(api.getDevinSessionStatus).mockResolvedValue({
      sessionId: "devin-abc123",
      orgId: "org-work",
      status: "running",
      url: "https://app.devin.ai/sessions/abc123",
      acusConsumed: 0.1,
      sessionSize: "xs",
      pullRequests: [],
      tags: [],
    });
    vi.mocked(api.syncDevinSessionMessages).mockResolvedValue(0);

    render(
      <DevinSessionControls
        sessionId="sess-1"
        acpSessionId="devin-abc123"
        isLoading={true}
      />,
    );

    await waitFor(() => {
      expect(api.getDevinSessionStatus).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText("Sync")).toBeInTheDocument();
    expect(api.syncDevinSessionMessages).not.toHaveBeenCalled();
  });

  it("collapses Open in Devin and Sync into icon buttons and omits ACU chip in compact tiled mode", async () => {
    vi.mocked(api.getDevinSessionStatus).mockResolvedValue({
      sessionId: "devin-abc123",
      orgId: "org-work",
      status: "suspended",
      url: "https://app.devin.ai/sessions/abc123",
      acusConsumed: 2.0,
      pullRequests: [],
      tags: [],
    });

    render(
      <DevinSessionControls
        sessionId="sess-1"
        acpSessionId="devin-abc123"
        compact={true}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("suspended")).toBeInTheDocument();
    });

    // ACU chip is omitted from compact header (still in tooltip & footer)
    expect(screen.queryByText("2.00 ACU")).not.toBeInTheDocument();
    // Open in Devin and Sync collapse to icon-only controls with accessible labels/tooltips
    expect(screen.queryByText("Open in Devin")).not.toBeInTheDocument();
    expect(screen.queryByText("Sync")).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Open in Devin" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Refresh Devin Cloud session" }),
    ).toBeInTheDocument();
  });
});
