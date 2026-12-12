import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AgentConnectionPanel from "./AgentConnectionPanel";
import * as api from "../api";
import type { AgentConnection } from "../types";

vi.mock("../api", () => ({
  createAgentConnection: vi.fn(),
  deleteAgentConnection: vi.fn(),
  listAgentConnections: vi.fn(),
  updateAgentConnection: vi.fn(),
}));

const savedAgent: AgentConnection = {
  id: "a1",
  name: "Antigravity",
  transport: "stdio",
  config: JSON.stringify({ command: "agy", args: ["acp"] }, null, 2),
  created_at: "2026-01-01T00:00:00Z",
};

describe("AgentConnectionPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listAgentConnections).mockResolvedValue([savedAgent]);
  });

  it("validates JSON config and supports Antigravity ACP preset", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createAgentConnection).mockResolvedValue(savedAgent);

    render(<AgentConnectionPanel onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText("Antigravity")).toBeInTheDocument();
    });

    await user.type(screen.getByPlaceholderText("Agent name"), "BadAgent");
    await user.type(
      screen.getByPlaceholderText(/"command": "agy"/),
      "not-valid-json",
    );
    await user.click(screen.getByRole("button", { name: "Add agent" }));
    expect(screen.getByText("Config must be valid JSON.")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Antigravity ACP preset" }),
    );
    await user.click(screen.getByRole("button", { name: "Add agent" }));
    expect(api.createAgentConnection).toHaveBeenCalledWith(
      "BadAgent",
      "stdio",
      JSON.stringify({ command: "agy", args: ["acp"] }, null, 2),
    );
  });

  it("supports editing and deleting an existing agent", async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateAgentConnection).mockResolvedValue({
      ...savedAgent,
      name: "Antigravity Updated",
    });

    render(<AgentConnectionPanel onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText("Antigravity")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByText("Editing: Antigravity")).toBeInTheDocument();

    const nameInput = screen.getByPlaceholderText("Agent name");
    await user.clear(nameInput);
    await user.type(nameInput, "Antigravity Updated");
    await user.click(screen.getByRole("button", { name: "Update agent" }));

    expect(api.updateAgentConnection).toHaveBeenCalledWith(
      "a1",
      "Antigravity Updated",
      "stdio",
      savedAgent.config,
    );

    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(api.deleteAgentConnection).toHaveBeenCalledWith("a1");
  });
});
