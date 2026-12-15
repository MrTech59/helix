import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ProjectCreateModal from "./ProjectCreateModal";
import * as api from "../api";

vi.mock("../api", () => ({
  listAgentConnections: vi.fn(),
  listMcpServers: vi.fn(),
  pickDirectory: vi.fn(),
  probeAgentConfigOptions: vi.fn(),
}));

describe("ProjectCreateModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listAgentConnections).mockResolvedValue([
      {
        id: "a1",
        name: "Antigravity",
        transport: "stdio",
        config: '{"command":"agy","args":["acp"]}',
        is_default: true,
        default_config_options: "{}",
        created_at: "2026-01-01T00:00:00Z",
      },
    ]);
    vi.mocked(api.listMcpServers).mockResolvedValue([]);
    vi.mocked(api.probeAgentConfigOptions).mockResolvedValue([]);
  });

  it("auto-fills project name from picked folder and submits full defaults", async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn().mockResolvedValue(undefined);
    vi.mocked(api.pickDirectory).mockResolvedValue("C:\\dev\\helix-app");

    render(<ProjectCreateModal onCreate={onCreate} onClose={vi.fn()} />);

    await user.click(
      screen.getByRole("button", { name: "Browse working directory" }),
    );
    expect(screen.getByPlaceholderText("Project name")).toHaveValue(
      "helix-app",
    );

    await user.click(screen.getByLabelText("Tool permissions"));
    await user.click(
      screen.getByRole("option", { name: "Allow all tool calls" }),
    );

    await user.click(screen.getByRole("button", { name: /Advanced Defaults/i }));
    await user.type(
      screen.getByPlaceholderText(
        "Shared project rules, coding conventions, or context for every chat...",
      ),
      "Write TypeScript tests",
    );

    await user.click(screen.getByRole("button", { name: "Create Project" }));

    await waitFor(() => {
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "helix-app",
          workingDir: "C:\\dev\\helix-app",
          defaultAgentConnectionId: "a1",
          permissionPolicy: "allow_all",
          instructions: "Write TypeScript tests",
        }),
      );
    });
  });

  it("renders searchable model dropdown when agent exposes model options and submits selected model", async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn().mockResolvedValue(undefined);
    vi.mocked(api.probeAgentConfigOptions).mockResolvedValue([
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: "claude-opus-4-6",
        options: [
          { value: "claude-opus-4-6", name: "Claude Opus 4.6", group: "Anthropic" },
          { value: "gemini-3-flash", name: "Gemini 3 Flash", group: "Google" },
        ],
      },
    ]);

    render(<ProjectCreateModal onCreate={onCreate} onClose={vi.fn()} />);

    const modelTrigger = await screen.findByRole("button", {
      name: "Default Model",
    });
    await user.click(modelTrigger);

    const searchInput = screen.getByLabelText("Filter model options");
    await user.type(searchInput, "gemini");
    await user.click(screen.getByRole("option", { name: /Gemini 3 Flash/i }));

    await user.type(screen.getByPlaceholderText("Project name"), "Search App");
    await user.click(screen.getByRole("button", { name: "Create Project" }));

    await waitFor(() => {
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Search App",
          defaultConfigOptions: { model: "gemini-3-flash" },
        }),
      );
    });
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    render(<ProjectCreateModal onCreate={vi.fn()} onClose={onClose} />);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
