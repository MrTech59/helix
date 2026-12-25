import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ConnectorAllowedSender,
  ConnectorEvent,
  ConnectorStatus,
  MessagingConnectorRecord,
} from "../types";

const apiMocks = vi.hoisted(() => ({
  listMessagingConnectors: vi.fn(),
  createMessagingConnector: vi.fn(),
  updateMessagingConnector: vi.fn(),
  deleteMessagingConnector: vi.fn(),
  testMessagingConnector: vi.fn(),
  startConnectorPairing: vi.fn(),
  listConnectorAllowedSenders: vi.fn(),
  addConnectorAllowedSender: vi.fn(),
  removeConnectorAllowedSender: vi.fn(),
  listConnectorEvents: vi.fn(),
  listConnectorStatuses: vi.fn(),
  onConnectorStatusChanged: vi.fn(),
  onConnectorEventLogged: vi.fn(),
  onConnectorUpdated: vi.fn(),
  listProjects: vi.fn(),
  listAgentConnections: vi.fn(),
  probeAgentConfigOptions: vi.fn(),
  listSecrets: vi.fn(),
  upsertSecret: vi.fn(),
}));

let statusListener: ((status: ConnectorStatus) => void) | null = null;
let eventListener: ((event: ConnectorEvent) => void) | null = null;
let updatedListener: ((event: { connectorId: string }) => void) | null = null;

vi.mock("../api", () => ({
  listMessagingConnectors: apiMocks.listMessagingConnectors,
  createMessagingConnector: apiMocks.createMessagingConnector,
  updateMessagingConnector: apiMocks.updateMessagingConnector,
  deleteMessagingConnector: apiMocks.deleteMessagingConnector,
  testMessagingConnector: apiMocks.testMessagingConnector,
  startConnectorPairing: apiMocks.startConnectorPairing,
  listConnectorAllowedSenders: apiMocks.listConnectorAllowedSenders,
  addConnectorAllowedSender: apiMocks.addConnectorAllowedSender,
  removeConnectorAllowedSender: apiMocks.removeConnectorAllowedSender,
  listConnectorEvents: apiMocks.listConnectorEvents,
  listConnectorStatuses: apiMocks.listConnectorStatuses,
  onConnectorStatusChanged: apiMocks.onConnectorStatusChanged,
  onConnectorEventLogged: apiMocks.onConnectorEventLogged,
  onConnectorUpdated: apiMocks.onConnectorUpdated,
  listProjects: apiMocks.listProjects,
  listAgentConnections: apiMocks.listAgentConnections,
  probeAgentConfigOptions: apiMocks.probeAgentConfigOptions,
  listSecrets: apiMocks.listSecrets,
  upsertSecret: apiMocks.upsertSecret,
}));

import ConnectorsSettingsPanel, {
  getConnectorMode,
  normalizeConnectorMode,
  withConnectorConfig,
} from "./ConnectorsSettingsPanel";

const SAMPLE_CONNECTOR: MessagingConnectorRecord = {
  id: "conn-1",
  platform: "telegram",
  name: "Personal Telegram",
  enabled: true,
  tokenSecretId: "sec-tg",
  defaultProjectId: "proj-1",
  defaultAgentConnectionId: "agent-1",
  permissionPolicy: "interactive",
  forwardAllNotifications: false,
  mirrorDesktopUpdates: true,
  configJson: JSON.stringify({ mode: "captain" }),
  createdAt: "2026-12-24T10:00:00Z",
  updatedAt: "2026-12-24T10:00:00Z",
};

const SAMPLE_STATUS: ConnectorStatus = {
  connectorId: "conn-1",
  platform: "telegram",
  name: "Personal Telegram",
  enabled: true,
  state: "connected",
  botUsername: "helix_dev_bot",
  lastError: null,
  connectedAt: "2026-12-24T10:01:00Z",
  updatedAt: "2026-12-24T10:01:00Z",
};

const SAMPLE_SENDER: ConnectorAllowedSender = {
  id: "sender-1",
  connectorId: "conn-1",
  platformUserId: "998877",
  platformUsername: "alice",
  displayName: "Alice",
  role: "user",
  pairedAt: "2026-12-24T10:05:00Z",
  lastSeenAt: "2026-12-24T10:10:00Z",
};

describe("ConnectorsSettingsPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    statusListener = null;
    eventListener = null;
    updatedListener = null;

    apiMocks.listMessagingConnectors.mockResolvedValue([SAMPLE_CONNECTOR]);
    apiMocks.listConnectorStatuses.mockResolvedValue([SAMPLE_STATUS]);
    apiMocks.listProjects.mockResolvedValue([
      {
        id: "proj-1",
        name: "Helix Core",
        description: "",
        instructions: "",
        working_dir: "C:/dev/helix-acp",
        default_agent_connection_id: null,
        default_config_options: "{}",
        permission_policy: "ask",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ]);
    apiMocks.listAgentConnections.mockResolvedValue([
      {
        id: "agent-1",
        name: "Claude Code",
        transport: "stdio",
        config: "{}",
        is_default: true,
        default_config_options: "{}",
        created_at: "2026-01-01T00:00:00Z",
      },
    ]);
    apiMocks.probeAgentConfigOptions.mockResolvedValue([]);
    apiMocks.listSecrets.mockResolvedValue([
      {
        id: "sec-tg",
        name: "telegram-bot-token",
        description: "Telegram bot token",
        used_by: [],
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ]);
    apiMocks.upsertSecret.mockResolvedValue({
      id: "sec-new",
      name: "telegram-work-bot-token",
      created_at: "2026-12-24T10:00:00Z",
      updated_at: "2026-12-24T10:00:00Z",
    });
    apiMocks.createMessagingConnector.mockResolvedValue({
      ...SAMPLE_CONNECTOR,
      id: "conn-2",
      name: "Work Bot",
    });
    apiMocks.updateMessagingConnector.mockImplementation(
      async (_id, patch) => ({
        ...SAMPLE_CONNECTOR,
        ...patch,
      }),
    );
    apiMocks.deleteMessagingConnector.mockResolvedValue(undefined);
    apiMocks.testMessagingConnector.mockResolvedValue({
      ok: true,
      platform: "telegram",
      botId: "12345",
      botUsername: "helix_dev_bot",
      displayName: "Helix Bot",
      message: "Connected successfully",
    });
    apiMocks.startConnectorPairing.mockResolvedValue({
      id: "pair-1",
      connectorId: "conn-1",
      code: "HLX-7K9M2P",
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      consumedAt: null,
      consumedByPlatformUserId: null,
      createdAt: new Date().toISOString(),
    });
    apiMocks.listConnectorAllowedSenders.mockResolvedValue([SAMPLE_SENDER]);
    apiMocks.addConnectorAllowedSender.mockResolvedValue({
      id: "sender-2",
      connectorId: "conn-1",
      platformUserId: "554433",
      platformUsername: "bob",
      displayName: "Bob",
      role: "admin",
      pairedAt: "2026-12-24T10:15:00Z",
      lastSeenAt: null,
    });
    apiMocks.removeConnectorAllowedSender.mockResolvedValue(undefined);
    apiMocks.listConnectorEvents.mockResolvedValue([
      {
        id: "ev-1",
        connectorId: "conn-1",
        eventType: "started",
        level: "info",
        summary: "Connector 'Personal Telegram' started",
        payloadJson: "{}",
        createdAt: "2026-12-24T10:01:00Z",
      },
    ]);
    apiMocks.onConnectorStatusChanged.mockImplementation(async (cb) => {
      statusListener = cb;
      return () => {
        statusListener = null;
      };
    });
    apiMocks.onConnectorEventLogged.mockImplementation(async (cb) => {
      eventListener = cb;
      return () => {
        eventListener = null;
      };
    });
    apiMocks.onConnectorUpdated.mockImplementation(async (cb) => {
      updatedListener = cb;
      return () => {
        updatedListener = null;
      };
    });
  });

  it("renders connector card with live status pill, updates on status event, and toggles mirror/forward", async () => {
    render(<ConnectorsSettingsPanel />);

    expect(await screen.findByText("Personal Telegram")).toBeInTheDocument();
    expect(
      screen.getByTestId("connector-status-pill-conn-1"),
    ).toHaveTextContent("Connected as @helix_dev_bot");

    // Live status update -> Error
    act(() => {
      statusListener?.({
        ...SAMPLE_STATUS,
        state: "error",
        lastError: "Invalid bot token",
      });
    });
    expect(
      screen.getByTestId("connector-status-pill-conn-1"),
    ).toHaveTextContent("Error");
    expect(screen.getByText("Invalid bot token")).toBeInTheDocument();

    // Toggle mirror desktop updates & forward all notifications
    fireEvent.click(
      screen.getByRole("switch", {
        name: "Mirror desktop updates for Personal Telegram",
      }),
    );
    await waitFor(() => {
      expect(apiMocks.updateMessagingConnector).toHaveBeenCalledWith("conn-1", {
        mirrorDesktopUpdates: false,
      });
    });

    fireEvent.click(
      screen.getByRole("switch", {
        name: "Forward all Helix notifications for Personal Telegram",
      }),
    );
    await waitFor(() => {
      expect(apiMocks.updateMessagingConnector).toHaveBeenCalledWith("conn-1", {
        forwardAllNotifications: true,
      });
    });
  });

  it("opens portaled Add Connector modal with SearchableConfigSelect (zero native <select>) and SecretFieldInput", async () => {
    apiMocks.listMessagingConnectors.mockResolvedValueOnce([]);
    apiMocks.listConnectorStatuses.mockResolvedValueOnce([]);
    render(<ConnectorsSettingsPanel />);

    const addBtn = await screen.findByRole("button", {
      name: /add your first connector/i,
    });
    fireEvent.click(addBtn);

    const dialog = screen.getByRole("dialog", { name: "Add connector" });
    expect(dialog).toBeInTheDocument();

    // Zero native <select> elements anywhere in the document
    expect(document.querySelectorAll("select").length).toBe(0);

    // Routing mode defaults to Captain
    expect(
      within(dialog).getByRole("button", { name: "Routing mode" }),
    ).toHaveTextContent("Captain");

    // Fill name & bot token (auto-saved via SecretFieldInput pending value)
    fireEvent.change(within(dialog).getByLabelText("Connector Name"), {
      target: { value: "Work Bot" },
    });
    fireEvent.change(within(dialog).getByLabelText("Bot Token"), {
      target: { value: "123456:ABC-DEF" },
    });

    // Change permission policy using SearchableConfigSelect
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Permission policy" }),
    );
    fireEvent.click(screen.getByRole("option", { name: /Safe/i }));

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Save Connector" }),
    );

    await waitFor(() => {
      expect(apiMocks.upsertSecret).toHaveBeenCalledWith(
        "telegram-work-bot-token",
        "123456:ABC-DEF",
      );
      expect(apiMocks.createMessagingConnector).toHaveBeenCalledWith(
        expect.objectContaining({
          platform: "telegram",
          name: "Work Bot",
          tokenSecretId: "sec-new",
          defaultProjectId: null,
          defaultAgentConnectionId: null,
          permissionPolicy: "safe",
          mirrorDesktopUpdates: true,
          forwardAllNotifications: false,
          configJson: JSON.stringify({
            mode: "captain",
            executionMode: "captain",
          }),
        }),
      );
    });
  });

  it("opens Pair Telegram modal with 6-digit code and countdown timer", async () => {
    render(<ConnectorsSettingsPanel />);
    await screen.findByText("Personal Telegram");

    fireEvent.click(screen.getByRole("button", { name: /pair telegram/i }));

    const dialog = await screen.findByRole("dialog", {
      name: "Pair Telegram for Personal Telegram",
    });
    expect(
      await within(dialog).findByTestId("pairing-code-value"),
    ).toHaveTextContent("HLX-7K9M2P");
    expect(
      within(dialog).getByTestId("pairing-countdown"),
    ).toHaveTextContent(/Expires in 0[45]:\d\d/);
    expect(apiMocks.startConnectorPairing).toHaveBeenCalledWith("conn-1", 600);
  });

  it("manages Allowed Users in modal (list, add with SearchableConfigSelect role, remove)", async () => {
    render(<ConnectorsSettingsPanel />);
    await screen.findByText("Personal Telegram");

    fireEvent.click(screen.getByRole("button", { name: /allowed users/i }));

    const dialog = await screen.findByRole("dialog", {
      name: "Allowed users for Personal Telegram",
    });
    expect(await within(dialog).findByText("Alice")).toBeInTheDocument();
    expect(document.querySelectorAll("select").length).toBe(0);

    // Add a user with Admin role
    fireEvent.change(within(dialog).getByLabelText("Telegram User ID"), {
      target: { value: "554433" },
    });
    fireEvent.change(within(dialog).getByLabelText("Telegram Username"), {
      target: { value: "bob" },
    });
    fireEvent.change(within(dialog).getByLabelText("Display Name"), {
      target: { value: "Bob" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Allowed user role" }),
    );
    fireEvent.click(screen.getByRole("option", { name: /Admin/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Add User" }));

    await waitFor(() => {
      expect(apiMocks.addConnectorAllowedSender).toHaveBeenCalledWith("conn-1", {
        platformUserId: "554433",
        platformUsername: "bob",
        displayName: "Bob",
        role: "admin",
      });
    });

    // Remove Alice
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Remove 998877" }),
    );
    await waitFor(() => {
      expect(apiMocks.removeConnectorAllowedSender).toHaveBeenCalledWith(
        "conn-1",
        "sender-1",
      );
    });
  });

  it("tests connection and expands Activity Log with live events", async () => {
    render(<ConnectorsSettingsPanel />);
    await screen.findByText("Personal Telegram");

    fireEvent.click(screen.getByRole("button", { name: /test connection/i }));
    expect(
      await screen.findByText(/@helix_dev_bot: Connected successfully/),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Activity Log for Personal Telegram" }),
    );
    const log = await screen.findByTestId("connector-activity-log-conn-1");
    expect(
      within(log).getByText("Connector 'Personal Telegram' started"),
    ).toBeInTheDocument();

    // Live event arrives
    act(() => {
      eventListener?.({
        id: "ev-2",
        connectorId: "conn-1",
        eventType: "message_received",
        level: "info",
        summary: "Received prompt from @alice",
        payloadJson: "{}",
        createdAt: "2026-12-24T10:02:00Z",
      });
    });
    expect(
      within(log).getByText("Received prompt from @alice"),
    ).toBeInTheDocument();
  });

  it("probes agent config options and saves selected model inside configJson", async () => {
    apiMocks.probeAgentConfigOptions.mockResolvedValue([
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: "claude-sonnet-4-5",
        options: [
          { value: "claude-sonnet-4-5", name: "Claude Sonnet 4.5" },
          { value: "claude-opus-4-1", name: "Claude Opus 4.1" },
        ],
      },
    ]);

    render(<ConnectorsSettingsPanel />);
    await screen.findByText("Personal Telegram");

    fireEvent.click(
      screen.getByRole("button", { name: "Edit Personal Telegram" }),
    );

    await waitFor(() => {
      expect(apiMocks.probeAgentConfigOptions).toHaveBeenCalledWith("agent-1");
    });

    const modelBtn = await screen.findByRole("button", {
      name: "Default Model",
    });
    fireEvent.click(modelBtn);
    const opusOption = await screen.findByText("Claude Opus 4.1");
    fireEvent.click(opusOption);

    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(apiMocks.updateMessagingConnector).toHaveBeenCalledWith(
        "conn-1",
        expect.objectContaining({
          configJson: expect.stringContaining('"claude-opus-4-1"'),
        }),
      );
    });
  });

  it("sends null for all optional FK fields when creating a connector with blank optional fields", async () => {
    apiMocks.listMessagingConnectors.mockResolvedValueOnce([]);
    apiMocks.listConnectorStatuses.mockResolvedValueOnce([]);
    render(<ConnectorsSettingsPanel />);

    fireEvent.click(
      await screen.findByRole("button", {
        name: /add your first connector/i,
      }),
    );

    const dialog = screen.getByRole("dialog", { name: "Add connector" });
    fireEvent.change(within(dialog).getByLabelText("Connector Name"), {
      target: { value: "Minimal Bot" },
    });

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Save Connector" }),
    );

    await waitFor(() => {
      expect(apiMocks.upsertSecret).not.toHaveBeenCalled();
      expect(apiMocks.createMessagingConnector).toHaveBeenCalledWith(
        expect.objectContaining({
          platform: "telegram",
          name: "Minimal Bot",
          tokenSecretId: null,
          defaultProjectId: null,
          defaultAgentConnectionId: null,
        }),
      );
    });
  });

  it("sends null when clearing optional fields on edit and resolves existing secret ID case-insensitively", async () => {
    apiMocks.listSecrets.mockResolvedValue([
      {
        id: "sec-tg",
        name: "Telegram-Bot-Token",
        description: "Telegram bot token",
        used_by: [],
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ]);
    apiMocks.listMessagingConnectors.mockResolvedValue([
      {
        ...SAMPLE_CONNECTOR,
        tokenSecretId: "{{secret:telegram-bot-token}}",
      },
    ]);

    render(<ConnectorsSettingsPanel />);
    await screen.findByText("Personal Telegram");

    fireEvent.click(
      screen.getByRole("button", { name: "Edit Personal Telegram" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Edit connector" });

    // Clear Default Project -> None (standalone)
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Default project" }),
    );
    fireEvent.click(
      screen.getByRole("option", { name: /None \(standalone\)/i }),
    );

    // Clear Default Agent -> System default agent
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Default agent" }),
    );
    fireEvent.click(
      screen.getByRole("option", { name: /System default agent/i }),
    );

    fireEvent.click(
      within(dialog).getByRole("button", { name: /save changes/i }),
    );

    await waitFor(() => {
      expect(apiMocks.updateMessagingConnector).toHaveBeenCalledWith(
        "conn-1",
        expect.objectContaining({
          tokenSecretId: "sec-tg",
          defaultProjectId: null,
          defaultAgentConnectionId: null,
        }),
      );
    });
  });

  it("refreshes connector list live on connector-updated event without clobbering an open edit modal", async () => {
    render(<ConnectorsSettingsPanel />);

    expect(await screen.findByText("Personal Telegram")).toBeInTheDocument();
    expect(screen.getByTestId("connector-card-conn-1")).toHaveTextContent(
      "Captain",
    );
    expect(screen.getByTestId("connector-card-conn-1")).toHaveTextContent(
      "interactive",
    );

    // Open Edit modal and type an unsaved draft name
    fireEvent.click(
      screen.getByRole("button", { name: "Edit Personal Telegram" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Edit connector" });
    const nameInput = within(dialog).getByLabelText("Connector Name");
    fireEvent.change(nameInput, { target: { value: "My Unsaved Draft" } });
    expect(nameInput).toHaveValue("My Unsaved Draft");

    // Backend updates connector (e.g., via Telegram /mode and /permissions slash commands)
    apiMocks.listMessagingConnectors.mockResolvedValueOnce([
      {
        ...SAMPLE_CONNECTOR,
        permissionPolicy: "safe",
        configJson: JSON.stringify({
          executionMode: "direct",
          defaultConfigOptions: { model: "claude-opus-4-1" },
        }),
      },
    ]);

    act(() => {
      updatedListener?.({ connectorId: "conn-1" });
    });

    await waitFor(() => {
      const card = screen.getByTestId("connector-card-conn-1");
      expect(card).toHaveTextContent("Direct");
      expect(card).toHaveTextContent("safe");
      expect(card).toHaveTextContent("Model: claude-opus-4-1");
    });

    // Open edit modal must remain open with unsaved user edits intact
    expect(
      screen.getByRole("dialog", { name: "Edit connector" }),
    ).toBeInTheDocument();
    expect(nameInput).toHaveValue("My Unsaved Draft");
  });

  it("normalizes captain, legacy dispatcher, direct, and task_queue modes in helpers and UI", async () => {
    // Unit-level checks for normalizeConnectorMode, getConnectorMode, and withConnectorConfig
    expect(normalizeConnectorMode("captain")).toBe("captain");
    expect(normalizeConnectorMode("dispatcher")).toBe("captain");
    expect(normalizeConnectorMode(" DISPATCHER ")).toBe("captain");
    expect(normalizeConnectorMode("direct")).toBe("direct");
    expect(normalizeConnectorMode("direct_session")).toBe("direct");
    expect(normalizeConnectorMode("direct-session")).toBe("direct");
    expect(normalizeConnectorMode("session")).toBe("direct");
    expect(normalizeConnectorMode("task_queue")).toBe("task_queue");
    expect(normalizeConnectorMode("task-queue")).toBe("task_queue");
    expect(normalizeConnectorMode("direct_task")).toBe("task_queue");
    expect(normalizeConnectorMode("direct-task")).toBe("task_queue");
    expect(normalizeConnectorMode("task")).toBe("task_queue");
    expect(normalizeConnectorMode("unknown")).toBeNull();
    expect(normalizeConnectorMode(null)).toBeNull();

    expect(getConnectorMode(JSON.stringify({ executionMode: "direct" }))).toBe(
      "direct",
    );
    expect(
      getConnectorMode(JSON.stringify({ executionMode: "direct_session" })),
    ).toBe("direct");
    expect(
      getConnectorMode(JSON.stringify({ execution_mode: "direct_task" })),
    ).toBe("task_queue");
    expect(
      getConnectorMode(JSON.stringify({ executionMode: "task_queue" })),
    ).toBe("task_queue");
    expect(getConnectorMode(JSON.stringify({ mode: "direct" }))).toBe("direct");
    expect(
      getConnectorMode(
        JSON.stringify({ mode: "direct", executionMode: "dispatcher" }),
      ),
    ).toBe("captain");
    expect(
      getConnectorMode(
        JSON.stringify({ mode: "dispatcher", executionMode: "direct" }),
      ),
    ).toBe("direct");
    expect(
      getConnectorMode(JSON.stringify({ mode: "dispatcher" })),
    ).toBe("captain");
    expect(getConnectorMode("{}")).toBe("captain");

    const writtenDirect = JSON.parse(
      withConnectorConfig(
        JSON.stringify({
          execution_mode: "dispatcher",
          topicProjectBindings: { "42": "proj-1" },
        }),
        "direct",
        { model: "claude-opus-4-1" },
      ),
    );
    expect(writtenDirect).toEqual({
      mode: "direct",
      executionMode: "direct",
      topicProjectBindings: { "42": "proj-1" },
      defaultConfigOptions: { model: "claude-opus-4-1" },
    });

    const writtenTaskQueue = JSON.parse(
      withConnectorConfig("{}", "task_queue", {}),
    );
    expect(writtenTaskQueue).toEqual({
      mode: "task_queue",
      executionMode: "task_queue",
    });

    // UI-level check: connector with legacy mode="dispatcher" displays as Captain and persists "captain"
    apiMocks.listMessagingConnectors.mockResolvedValueOnce([
      {
        ...SAMPLE_CONNECTOR,
        configJson: JSON.stringify({ mode: "dispatcher" }),
      },
    ]);

    const { unmount } = render(<ConnectorsSettingsPanel />);
    await screen.findByText("Personal Telegram");
    expect(screen.getByTestId("connector-card-conn-1")).toHaveTextContent(
      "Captain",
    );
    expect(screen.getByTestId("connector-card-conn-1")).not.toHaveTextContent(
      "Dispatcher",
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Edit Personal Telegram" }),
    );
    let dialog = screen.getByRole("dialog", { name: "Edit connector" });
    expect(
      within(dialog).getByRole("button", { name: "Routing mode" }),
    ).toHaveTextContent("Captain");

    // Save without changing mode -> persists normalized "captain"
    fireEvent.click(
      within(dialog).getByRole("button", { name: /save changes/i }),
    );
    await waitFor(() => {
      expect(apiMocks.updateMessagingConnector).toHaveBeenCalledWith(
        "conn-1",
        expect.objectContaining({
          configJson: expect.any(String),
        }),
      );
    });
    let savedPayload =
      apiMocks.updateMessagingConnector.mock.calls[
        apiMocks.updateMessagingConnector.mock.calls.length - 1
      ]?.[1];
    expect(JSON.parse(savedPayload.configJson)).toMatchObject({
      mode: "captain",
      executionMode: "captain",
    });
    unmount();

    // UI-level check: connector with executionMode="direct" loads as Direct, switches to Task Queue, then back to Captain
    apiMocks.listMessagingConnectors.mockResolvedValueOnce([
      {
        ...SAMPLE_CONNECTOR,
        configJson: JSON.stringify({ executionMode: "direct" }),
      },
    ]);

    render(<ConnectorsSettingsPanel />);
    await screen.findByText("Personal Telegram");
    expect(screen.getByTestId("connector-card-conn-1")).toHaveTextContent(
      "Direct",
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Edit Personal Telegram" }),
    );
    dialog = screen.getByRole("dialog", { name: "Edit connector" });
    expect(
      within(dialog).getByRole("button", { name: "Routing mode" }),
    ).toHaveTextContent("Direct Session");

    // Open Routing mode dropdown and verify all 3 options exist (Captain, Direct Session, Task Queue)
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Routing mode" }),
    );
    expect(
      screen.getByRole("option", { name: /Captain/i }),
    ).toHaveTextContent(/Workspace-wide/i);
    expect(
      screen.getByRole("option", { name: /Direct Session/i }),
    ).toBeInTheDocument();
    const taskQueueOption = screen.getByRole("option", {
      name: /Task Queue/i,
    });
    fireEvent.click(taskQueueOption);

    fireEvent.click(
      within(dialog).getByRole("button", { name: /save changes/i }),
    );

    await waitFor(() => {
      const calls = apiMocks.updateMessagingConnector.mock.calls;
      const last = calls[calls.length - 1]?.[1];
      expect(JSON.parse(last.configJson)).toMatchObject({
        mode: "task_queue",
        executionMode: "task_queue",
      });
    });

    // Verify Task Queue card label renders properly
    apiMocks.listMessagingConnectors.mockResolvedValueOnce([
      {
        ...SAMPLE_CONNECTOR,
        configJson: JSON.stringify({ executionMode: "task_queue" }),
      },
    ]);
    act(() => {
      updatedListener?.({ connectorId: "conn-1" });
    });
    await waitFor(() => {
      expect(screen.getByTestId("connector-card-conn-1")).toHaveTextContent(
        "Task Queue",
      );
    });

    // Switch back to Captain and save
    fireEvent.click(
      screen.getByRole("button", { name: "Edit Personal Telegram" }),
    );
    dialog = screen.getByRole("dialog", { name: "Edit connector" });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Routing mode" }),
    );
    fireEvent.click(screen.getByRole("option", { name: /Captain/i }));
    fireEvent.click(
      within(dialog).getByRole("button", { name: /save changes/i }),
    );

    await waitFor(() => {
      const calls = apiMocks.updateMessagingConnector.mock.calls;
      const last = calls[calls.length - 1]?.[1];
      expect(JSON.parse(last.configJson)).toMatchObject({
        mode: "captain",
        executionMode: "captain",
      });
    });
    savedPayload =
      apiMocks.updateMessagingConnector.mock.calls[
        apiMocks.updateMessagingConnector.mock.calls.length - 1
      ]?.[1];
    expect(JSON.parse(savedPayload.configJson)).toMatchObject({
      mode: "captain",
      executionMode: "captain",
    });
  });
});
