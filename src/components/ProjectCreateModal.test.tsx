import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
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

    await user.selectOptions(
      screen.getByLabelText("Tool permissions"),
      "allow_all",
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
});
