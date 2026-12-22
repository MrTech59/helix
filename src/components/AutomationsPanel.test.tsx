import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import AutomationsPanel from "./AutomationsPanel";
import * as api from "../api";
import type { Automation, AutomationRun } from "../types";

vi.mock("../backend", () => ({
  backendListen: vi.fn().mockResolvedValue(() => {}),
}));

vi.mock("../api", () => ({
  listAutomations: vi.fn(),
  listProjects: vi.fn(),
  listAgentConnections: vi.fn(),
  listTeamPresets: vi.fn(),
  listWorkerNodes: vi.fn(),
  createAutomation: vi.fn(),
  updateAutomation: vi.fn(),
  toggleAutomationEnabled: vi.fn(),
  deleteAutomation: vi.fn(),
  listAutomationRuns: vi.fn(),
  triggerAutomationNow: vi.fn(),
  previewCronSchedule: vi.fn(),
}));

const SAMPLE_AUTO: Automation = {
  id: "auto-1",
  name: "Nightly Test Audit",
  description: "Run workspace test suite",
  projectId: "proj-1",
  workingDir: null,
  executionMode: "prompt",
  agentConnectionId: "agent-1",
  configOptionsJson: "{}",
  teamPresetId: null,
  promptTemplate: "Run tests for {{project}} on {{date}}",
  cronExpression: "0 2 * * *",
  timezone: "UTC",
  enabled: true,
  targetNodeId: null,
  useWorktree: false,
  permissionPolicy: "allow-all",
  notifyOnCompletion: true,
  notifyOnFailure: true,
  lastRunAt: "2026-12-21T02:00:00Z",
  nextRunAt: "2026-12-22T02:00:00Z",
  lastStatus: "completed",
  createdAt: "2026-12-20T00:00:00Z",
  updatedAt: "2026-12-21T02:00:00Z",
};

const SAMPLE_RUN: AutomationRun = {
  id: "run-1",
  automationId: "auto-1",
  trigger: "manual",
  status: "completed",
  sessionId: "sess-99",
  teamworkRunId: null,
  remoteTaskId: null,
  resolvedPrompt: "Run tests for Helix on 2026-12-22",
  outputSummary: "All 42 tests passed.",
  error: null,
  startedAt: "2026-12-22T02:00:00Z",
  finishedAt: "2026-12-22T02:01:00Z",
  createdAt: "2026-12-22T02:00:00Z",
};

describe("AutomationsPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listAutomations).mockResolvedValue([SAMPLE_AUTO]);
    vi.mocked(api.listProjects).mockResolvedValue([
      {
        id: "proj-1",
        name: "Helix",
        description: "",
        instructions: "",
        working_dir: "C:/dev/helix",
        default_agent_connection_id: "agent-1",
        default_config_options: "{}",
        permission_policy: "ask",
        created_at: "2026-12-20T00:00:00Z",
        updated_at: "2026-12-20T00:00:00Z",
      },
    ]);
    vi.mocked(api.listAgentConnections).mockResolvedValue([
      {
        id: "agent-1",
        name: "Claude Code",
        transport: "stdio",
        config: "{}",
        is_default: true,
        default_config_options: "{}",
        created_at: "2026-12-20T00:00:00Z",
      },
    ]);
    vi.mocked(api.listTeamPresets).mockResolvedValue([]);
    vi.mocked(api.listWorkerNodes).mockResolvedValue([]);
    vi.mocked(api.previewCronSchedule).mockResolvedValue({
      valid: true,
      description: "Daily at 09:00",
      nextRuns: ["2026-12-22T09:00:00Z", "2026-12-23T09:00:00Z"],
      error: null,
    });
    vi.mocked(api.toggleAutomationEnabled).mockResolvedValue({
      ...SAMPLE_AUTO,
      enabled: false,
    });
    vi.mocked(api.triggerAutomationNow).mockResolvedValue(SAMPLE_RUN);
    vi.mocked(api.listAutomationRuns).mockResolvedValue([SAMPLE_RUN]);
    vi.mocked(api.createAutomation).mockResolvedValue({
      ...SAMPLE_AUTO,
      id: "auto-2",
      name: "Weekly Dependency Check",
    });
  });

  it("renders automations, toggles enabled state, triggers run-now, and opens run history", async () => {
    const onOpenSession = vi.fn();
    render(<AutomationsPanel onOpenSession={onOpenSession} />);

    expect(await screen.findByText("Nightly Test Audit")).toBeInTheDocument();
    expect(screen.getByText(/0 2 \* \* \* \(UTC\)/)).toBeInTheDocument();

    // Toggle enabled switch
    fireEvent.click(screen.getByRole("switch", { name: "Toggle Nightly Test Audit" }));
    await waitFor(() => {
      expect(api.toggleAutomationEnabled).toHaveBeenCalledWith("auto-1", false);
    });

    // Trigger Run Now
    fireEvent.click(screen.getByRole("button", { name: /Run Now/i }));
    await waitFor(() => {
      expect(api.triggerAutomationNow).toHaveBeenCalledWith("auto-1");
    });

    // Open History modal and click Open Session
    fireEvent.click(screen.getByRole("button", { name: /History/i }));
    expect(await screen.findByText("All 42 tests passed.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Open Session/i }));
    expect(onOpenSession).toHaveBeenCalledWith("sess-99");
  });

  it("opens portaled modal with visual cron builder, zero native selects, and creates automation", async () => {
    render(<AutomationsPanel />);
    await screen.findByText("Nightly Test Audit");

    fireEvent.click(screen.getByRole("button", { name: /Add Automation/i }));
    expect(await screen.findByText("New Scheduled Automation")).toBeInTheDocument();

    // Verify no native <select> elements exist in document
    expect(document.querySelectorAll("select").length).toBe(0);

    fireEvent.change(screen.getByPlaceholderText(/Nightly Test Suite Audit/i), {
      target: { value: "Weekly Dependency Check" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Weekly" }));
    fireEvent.change(screen.getByPlaceholderText(/Run tests for/i), {
      target: { value: "Audit outdated dependencies" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Create Automation/i }));
    await waitFor(() => {
      expect(api.createAutomation).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Weekly Dependency Check",
          promptTemplate: "Audit outdated dependencies",
          cronExpression: "0 9 * * 1,2,3,4,5",
          timezone: "UTC",
        }),
      );
    });
  });
});
