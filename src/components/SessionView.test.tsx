import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { listen } from "@tauri-apps/api/event";
import SessionView from "./SessionView";
import * as api from "../api";
import type { Session, SessionConfigOption } from "../types";

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(),
}));

vi.mock("../api", () => ({
  connectAcpSession: vi.fn(),
  createMessage: vi.fn(),
  listAgentConnections: vi.fn(),
  listMessagesForSession: vi.fn(),
  sendPrompt: vi.fn(),
  setSessionConfigOption: vi.fn(),
  updateSessionAgent: vi.fn(),
}));

const baseSession: Session = {
  id: "s1",
  project_id: "p1",
  title: "New chat",
  agent_connection_id: "a1",
  acp_session_id: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const sampleOptions: SessionConfigOption[] = [
  {
    id: "model",
    name: "Model",
    type: "select",
    currentValue: "gemini-4-neon",
    options: [
      { value: "gemini-4-neon", name: "Gemini 4 Neon" },
      { value: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
    ],
  },
  {
    id: "thought_level",
    name: "Thinking Level",
    type: "select",
    currentValue: "high",
    options: [
      { value: "low", name: "Low" },
      { value: "high", name: "High" },
    ],
  },
];

describe("SessionView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listen).mockResolvedValue(() => {});
    vi.mocked(api.listMessagesForSession).mockResolvedValue([]);
    vi.mocked(api.listAgentConnections).mockResolvedValue([
      {
        id: "a1",
        name: "Antigravity",
        transport: "stdio",
        config: '{"command":"agy","args":["acp"]}',
        created_at: "2026-01-01T00:00:00Z",
      },
    ]);
    vi.mocked(api.connectAcpSession).mockResolvedValue(sampleOptions);
  });

  it("loads ACP config options and updates them on selection", async () => {
    const user = userEvent.setup();
    vi.mocked(api.setSessionConfigOption).mockResolvedValue([
      { ...sampleOptions[0], currentValue: "claude-sonnet-5-5" },
      sampleOptions[1],
    ]);

    render(<SessionView session={baseSession} onBack={vi.fn()} />);

    await waitFor(() => {
      expect(api.connectAcpSession).toHaveBeenCalledWith("s1");
    });

    expect(screen.getByText("Model:")).toBeInTheDocument();
    expect(screen.getByText("Thinking Level:")).toBeInTheDocument();

    const selects = screen.getAllByRole("combobox");
    // selects[0] is Agent dropdown, selects[1] is Model, selects[2] is Thinking Level
    await user.selectOptions(selects[1], "claude-sonnet-5-5");

    expect(api.setSessionConfigOption).toHaveBeenCalledWith(
      "s1",
      "model",
      "claude-sonnet-5-5",
    );
  });

  it("handles local-only mode when no agent is selected", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createMessage).mockResolvedValue({
      id: "m1",
      session_id: "s1",
      role: "user",
      content: "Hi",
      created_at: "2026-01-01T00:00:00Z",
    });

    render(
      <SessionView
        session={{ ...baseSession, agent_connection_id: null }}
        onBack={vi.fn()}
      />,
    );

    await user.type(screen.getByPlaceholderText("Type a message..."), "Hi");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(api.createMessage).toHaveBeenCalledWith("s1", "user", "Hi");
    expect(api.createMessage).toHaveBeenCalledWith(
      "s1",
      "assistant",
      "Select an ACP agent from the dropdown to get a real response.",
    );
  });
});
