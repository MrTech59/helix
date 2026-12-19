import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import TeamworkSetupPanel from "./TeamworkSetupPanel";
import { buildDefaultTeamRoles } from "./TeamworkComposerControl";

import * as api from "../../api";

const { probedOpts } = vi.hoisted(() => ({
  probedOpts: [
    {
      id: "model",
      name: "Model",
      category: "model",
      type: "select",
      currentValue: "claude-opus-4-6",
      options: [
        { value: "claude-opus-4-6", name: "Claude Opus 4.6" },
        { value: "claude-sonnet-4-6", name: "Claude Sonnet 4.6" },
      ],
    },
    {
      id: "thought_level",
      name: "Thinking",
      category: "thought_level",
      type: "select",
      currentValue: "medium",
      options: [
        { value: "low", name: "Low" },
        { value: "medium", name: "Medium" },
        { value: "high", name: "High" },
      ],
    },
  ],
}));

vi.mock("../../api", () => ({
  probeAgentConfigOptions: vi.fn().mockResolvedValue(probedOpts),
  checkAgentSupportsMcpHttp: vi.fn().mockResolvedValue(true),
  generateTeamPreset: vi.fn(),
}));

describe("TeamworkSetupPanel", () => {
  it("renders inheritance labels, hides duplicate summary when expanded, shows token badge, and updates role options", async () => {
    const onChangeConfig = vi.fn();
    const roles = buildDefaultTeamRoles("a1");

    render(
      <TeamworkSetupPanel
        config={{
          presetId: null,
          roles,
          maxParallelWorkers: 3,
          maxRetries: 2,
          autoRunPlan: false,
          autoApproveWorkers: false,
        }}
        onChangeConfig={onChangeConfig}
        presets={[]}
        agents={[
          {
            id: "a1",
            name: "Claude Code",
            transport: "stdio",
            config: "{}",
            is_default: true,
            default_config_options: "{}",
            created_at: "",
          },
        ]}
        defaultAgentId="a1"
        defaultAgentConfigOptions={probedOpts}
        onClose={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("complementary", { name: /team setup & guardrails/i }),
    ).toBeInTheDocument();

    // Roles start collapsed; open the Planner editor to reach its controls
    fireEvent.click(screen.getByLabelText("Configure Planner role"));

    // Explicit model inheritance & token multiplier badge
    expect(
      screen.getAllByText(/Inherits \(Claude Opus 4\.6\)/i).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText(/~4x–12x token usage · Max 2 retries/i),
    ).toBeInTheDocument();

    // Planner editor opens on click: instructions appear once (in the textarea), not duplicated in a <p>
    const plannerInstrMatches = screen.getAllByDisplayValue(
      roles[0].instructions,
    );
    expect(plannerInstrMatches).toHaveLength(1);

    const modelTrigger = await screen.findByRole("button", {
      name: "Model for Planner",
    });
    fireEvent.click(modelTrigger);
    const modelSearch = screen.getByLabelText("Filter model options");
    fireEvent.change(modelSearch, { target: { value: "sonnet" } });
    fireEvent.click(screen.getByRole("option", { name: /Claude Sonnet 4.6/i }));

    expect(onChangeConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        roles: expect.arrayContaining([
          expect.objectContaining({
            role: "planner",
            configOptions: expect.objectContaining({
              model: "claude-sonnet-4-6",
            }),
          }),
        ]),
      }),
    );

    fireEvent.click(screen.getByLabelText("Thinking level for Planner"));
    fireEvent.click(screen.getByRole("option", { name: "Thinking: High" }));
    expect(onChangeConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        roles: expect.arrayContaining([
          expect.objectContaining({
            role: "planner",
            configOptions: expect.objectContaining({ thought_level: "high" }),
          }),
        ]),
      }),
    );

    fireEvent.click(
      screen.getByRole("button", { name: /increase max parallel workers/i }),
    );
    expect(onChangeConfig).toHaveBeenCalledWith(
      expect.objectContaining({ maxParallelWorkers: 4 }),
    );

    // Skip Planner role via Include in team / Skipped toggle
    expect(screen.getByText("Include in team")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("switch", { name: /include planner role in team/i }),
    );
    expect(onChangeConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        roles: expect.arrayContaining([
          expect.objectContaining({ role: "planner", enabled: false }),
        ]),
      }),
    );

    // Reorder Planner down via Move Planner down button
    fireEvent.click(
      screen.getByRole("button", { name: /move planner down/i }),
    );
    const lastCall =
      onChangeConfig.mock.calls[onChangeConfig.mock.calls.length - 1][0];
    expect(lastCall.roles[0].role).toBe("implementer");
    expect(lastCall.roles[1].role).toBe("planner");

    // Pointer-drag Planner grip handle onto Implementer card with ghost + drop indicator
    const roleCards = document.querySelectorAll<HTMLElement>("[data-role-idx]");
    expect(roleCards.length).toBeGreaterThanOrEqual(2);
    roleCards[0].getBoundingClientRect = () =>
      ({ top: 0, bottom: 50, left: 0, right: 280, width: 280, height: 50 }) as DOMRect;
    roleCards[1].getBoundingClientRect = () =>
      ({ top: 60, bottom: 110, left: 0, right: 280, width: 280, height: 50 }) as DOMRect;

    const dragHandle = screen.getByRole("button", {
      name: /drag to reorder planner/i,
    });
    fireEvent.pointerDown(dragHandle, { clientX: 20, clientY: 20 });
    expect(screen.getByTestId("role-drag-ghost")).toBeTruthy();

    fireEvent.pointerMove(window, { clientX: 40, clientY: 85 });
    expect(screen.getByTestId("role-drop-indicator")).toBeTruthy();

    fireEvent.pointerUp(window);
    expect(screen.queryByTestId("role-drag-ghost")).toBeNull();
    const dragReorderCall =
      onChangeConfig.mock.calls[onChangeConfig.mock.calls.length - 1][0];
    expect(dragReorderCall.roles[0].role).toBe("implementer");
    expect(dragReorderCall.roles[1].role).toBe("planner");
  });

  it("generates a domain team pipeline via Build with AI and supports saving as preset", async () => {
    const onChangeConfig = vi.fn();
    const onSavePreset = vi.fn().mockResolvedValue({
      id: "preset-game-1",
      name: "Game Dev Pipeline",
      description: "Pipeline for building a 2D game",
      project_id: "proj-1",
      roles_json: "[]",
      max_parallel_workers: 4,
      max_retries: 2,
      auto_run_plan: false,
      auto_approve_workers: false,
      is_default: false,
      created_at: "",
      updated_at: "",
    });

    vi.mocked(api.generateTeamPreset).mockResolvedValueOnce({
      name: "Game Dev Pipeline",
      description: "Pipeline for building a 2D game",
      maxParallelWorkers: 4,
      maxRetries: 2,
      autoRunPlan: false,
      autoApproveWorkers: false,
      roles: [
        {
          role: "planner",
          label: "Game Architect",
          agentConnectionId: "a1",
          configOptions: {},
          instructions: "Plan gameplay and QA milestones.",
          enabled: true,
        },
        {
          role: "gameplay_engineer",
          label: "Gameplay Engineer",
          agentConnectionId: "a1",
          configOptions: {},
          instructions: "Implement core game loop and physics.",
          enabled: true,
        },
        {
          role: "qa_playtester",
          label: "QA Playtester",
          agentConnectionId: "a1",
          configOptions: {},
          instructions: "Test gameplay scenarios and report bugs.",
          enabled: true,
        },
      ],
    });

    render(
      <TeamworkSetupPanel
        config={{
          presetId: null,
          roles: buildDefaultTeamRoles("a1"),
          maxParallelWorkers: 3,
          maxRetries: 2,
          autoRunPlan: false,
          autoApproveWorkers: false,
        }}
        onChangeConfig={onChangeConfig}
        presets={[]}
        agents={[
          {
            id: "a1",
            name: "Claude Code",
            transport: "stdio",
            config: "{}",
            is_default: true,
            default_config_options: "{}",
            created_at: "",
          },
        ]}
        projectId="proj-1"
        defaultAgentId="a1"
        defaultAgentConfigOptions={probedOpts}
        onSavePreset={onSavePreset}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /build team with ai/i }));
    const textarea = screen.getByLabelText(/describe what you are building/i);
    fireEvent.change(textarea, {
      target: { value: "I am building a 2D roguelike game" },
    });

    fireEvent.click(screen.getByRole("button", { name: /generate team/i }));

    await waitFor(() => {
      expect(api.generateTeamPreset).toHaveBeenCalledWith({
        description: "I am building a 2D roguelike game",
        projectId: "proj-1",
        agentConnectionId: "a1",
        currentConfig: expect.objectContaining({
          roles: expect.any(Array),
          maxParallelWorkers: 3,
          maxRetries: 2,
        }),
        currentPresetName: null,
      });
    });

    expect(onChangeConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        presetId: null,
        maxParallelWorkers: 4,
        maxRetries: 2,
        roles: expect.arrayContaining([
          expect.objectContaining({ role: "planner", label: "Game Architect" }),
          expect.objectContaining({
            role: "gameplay_engineer",
            label: "Gameplay Engineer",
          }),
          expect.objectContaining({
            role: "qa_playtester",
            label: "QA Playtester",
          }),
        ]),
      }),
    );

    expect(screen.getByText(/generated: game dev pipeline/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /save as preset/i }));
    await waitFor(() => {
      expect(onSavePreset).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Game Dev Pipeline",
          description: "Pipeline for building a 2D game",
          projectId: "proj-1",
        }),
        null,
      );
    });
  });

  it("displays an error alert when AI team generation fails", async () => {
    vi.mocked(api.generateTeamPreset).mockRejectedValueOnce(
      new Error("No agent configured"),
    );

    render(
      <TeamworkSetupPanel
        config={{
          presetId: null,
          roles: buildDefaultTeamRoles("a1"),
          maxParallelWorkers: 3,
          maxRetries: 2,
          autoRunPlan: false,
          autoApproveWorkers: false,
        }}
        onChangeConfig={vi.fn()}
        presets={[]}
        agents={[]}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /build team with ai/i }));
    fireEvent.change(screen.getByLabelText(/describe what you are building/i), {
      target: { value: "Build a game" },
    });
    fireEvent.click(screen.getByRole("button", { name: /generate team/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("No agent configured");
    });
  });

  it("keeps all agents selectable in the role agent selector (including those bridged over stdio)", async () => {
    vi.mocked(api.checkAgentSupportsMcpHttp).mockImplementation(
      async (agentId) => agentId === "a1",
    );

    render(
      <TeamworkSetupPanel
        config={{
          presetId: null,
          roles: buildDefaultTeamRoles("a1"),
          maxParallelWorkers: 3,
          maxRetries: 2,
          autoRunPlan: false,
          autoApproveWorkers: false,
        }}
        onChangeConfig={vi.fn()}
        presets={[]}
        agents={[
          {
            id: "a1",
            name: "Claude Code",
            transport: "stdio",
            config: "{}",
            is_default: true,
            default_config_options: "{}",
            created_at: "",
          },
          {
            id: "a2",
            name: "Antigravity",
            transport: "stdio",
            config: "{}",
            is_default: false,
            default_config_options: "{}",
            created_at: "",
          },
        ]}
        defaultAgentId="a1"
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByLabelText("Configure Planner role"));

    fireEvent.click(screen.getByLabelText("Agent for Planner"));

    const agyOption = screen.getByRole("option", {
      name: "Antigravity",
    }) as HTMLButtonElement;
    expect(agyOption).not.toBeDisabled();

    const supportedOption = screen.getByRole("option", {
      name: "Claude Code",
    }) as HTMLButtonElement;
    expect(supportedOption).not.toBeDisabled();
  });

  it("starts with all roles collapsed, opens a role editor on click, and overlays below xl", () => {
    const { container } = render(
      <TeamworkSetupPanel
        config={{
          presetId: null,
          roles: buildDefaultTeamRoles("a1"),
          maxParallelWorkers: 3,
          maxRetries: 2,
          autoRunPlan: false,
          autoApproveWorkers: false,
        }}
        onChangeConfig={vi.fn()}
        presets={[]}
        agents={[]}
        onClose={vi.fn()}
      />,
    );

    expect(
      screen.getByLabelText("Configure Planner role"),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText("Configure Implementer role"),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText("Configure Tester role"),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText("Configure Reviewer role"),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Instructions for Reviewer"),
    ).toBeNull();

    fireEvent.click(screen.getByLabelText("Configure Reviewer role"));
    expect(
      screen.getByLabelText("Instructions for Reviewer"),
    ).toBeInTheDocument();

    const asideClass = container.querySelector("aside")?.className ?? "";
    expect(asideClass).toContain("fixed");
    expect(asideClass).toContain("md:absolute");
    expect(asideClass).toContain("xl:static");
  });

  it("toggles unlimited retries (-1) in guardrails", () => {
    const onChangeConfig = vi.fn();
    render(
      <TeamworkSetupPanel
        config={{
          presetId: null,
          roles: [
            {
              role: "planner",
              label: "Planner",
              configOptions: {},
              instructions: "Plan",
              enabled: true,
            },
          ],
          maxParallelWorkers: 3,
          maxRetries: 10,
          autoRunPlan: false,
          autoApproveWorkers: true,
        }}
        onChangeConfig={onChangeConfig}
        presets={[]}
        agents={[]}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /toggle unlimited retries/i }));
    expect(onChangeConfig).toHaveBeenCalledWith(
      expect.objectContaining({ maxRetries: -1 }),
    );
  });

  it("renders full-page mobile overlay classes and Back-to-chat button", () => {
    const onClose = vi.fn();
    render(
      <TeamworkSetupPanel
        config={{
          presetId: null,
          roles: [
            {
              role: "planner",
              label: "Planner",
              configOptions: {},
              instructions: "Plan",
              enabled: true,
            },
          ],
          maxParallelWorkers: 3,
          maxRetries: 2,
          autoRunPlan: false,
          autoApproveWorkers: true,
        }}
        onChangeConfig={vi.fn()}
        presets={[]}
        agents={[]}
        onClose={onClose}
      />,
    );

    const aside = screen.getByRole("complementary", {
      name: "Team Setup & Guardrails",
    });
    expect(aside.className).toContain("fixed");
    expect(aside.className).toContain("inset-0");
    expect(aside.className).toContain("h-dvh");
    expect(aside.className).toContain("max-w-none");

    fireEvent.click(screen.getByRole("button", { name: "Back to chat" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("excludes hermes-gateway agents from role choices and warns when selected as default", () => {
    render(
      <TeamworkSetupPanel
        config={{
          presetId: null,
          roles: buildDefaultTeamRoles("gw1"),
          maxParallelWorkers: 3,
          maxRetries: 2,
          autoRunPlan: false,
          autoApproveWorkers: false,
        }}
        onChangeConfig={vi.fn()}
        presets={[]}
        agents={[
          {
            id: "gw1",
            name: "Hermes Remote HTTP",
            transport: "hermes-gateway",
            config: '{"url":"http://192.168.1.189:8080"}',
            is_default: true,
            default_config_options: "{}",
            created_at: "",
          },
          {
            id: "a1",
            name: "Claude Local",
            transport: "stdio",
            config: "{}",
            is_default: false,
            default_config_options: "{}",
            created_at: "",
          },
        ]}
        defaultAgentId="gw1"
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      /Hermes Remote HTTP Gateway does not support Teamwork MCP tools/i,
    );

    fireEvent.click(screen.getByLabelText("Configure Planner role"));
    fireEvent.click(screen.getByLabelText("Agent for Planner"));

    expect(
      screen.getByRole("option", { name: "Claude Local" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: "Hermes Remote HTTP" }),
    ).not.toBeInTheDocument();
  });

  it("allows selecting a remote Worker Node execution target for worker roles and shows target badge", () => {
    const onChangeConfig = vi.fn();
    const roles = buildDefaultTeamRoles("a1");
    roles[2] = { ...roles[2], targetNodeId: "node-linux" };

    render(
      <TeamworkSetupPanel
        config={{
          presetId: null,
          roles,
          maxParallelWorkers: 3,
          maxRetries: 2,
          autoRunPlan: false,
          autoApproveWorkers: true,
        }}
        onChangeConfig={onChangeConfig}
        presets={[]}
        agents={[
          {
            id: "a1",
            name: "Claude Local",
            transport: "stdio",
            config: "{}",
            is_default: true,
            default_config_options: "{}",
            created_at: "",
          },
        ]}
        workerNodes={[
          {
            id: "node-linux",
            name: "Ubuntu Runner",
            kind: "remote_helix",
            url: "http://192.168.1.189:7878",
            hasToken: true,
            os: "linux",
            arch: "x86_64",
            version: "0.1.60",
            labels: ["linux"],
            defaultAgentConnectionId: null,
            configJson: "{}",
            enabled: true,
            createdAt: "",
            updatedAt: "",
          },
        ]}
        defaultAgentId="a1"
        onClose={vi.fn()}
      />,
    );

    // Collapsed Tester role displays the remote node badge
    expect(screen.getByTestId("role-target-badge")).toHaveTextContent(
      /Ubuntu Runner · linux/i,
    );

    // Expand Implementer role and assign it to Ubuntu Runner
    fireEvent.click(screen.getByLabelText("Configure Implementer role"));
    fireEvent.click(screen.getByLabelText("Execution target for Implementer"));
    fireEvent.click(
      screen.getByRole("option", { name: "Ubuntu Runner (linux/x86_64)" }),
    );

    expect(onChangeConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        roles: expect.arrayContaining([
          expect.objectContaining({
            role: "implementer",
            targetNodeId: "node-linux",
          }),
        ]),
      }),
    );
  });
});
