import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import McpServerPanel from "./McpServerPanel";
import * as api from "../api";

vi.mock("../api", () => ({
  createMcpServer: vi.fn(),
  deleteMcpServer: vi.fn(),
  listMcpServers: vi.fn(),
  updateMcpServer: vi.fn(),
}));

describe("McpServerPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lists configured MCP servers, creates from preset, toggles default, and deletes", async () => {
    const user = userEvent.setup();
    vi.mocked(api.listMcpServers)
      .mockResolvedValue([
        {
          id: "m1",
          name: "existing-fs",
          transport: "stdio",
          config: '{"command":"npx","args":["-y","fs"]}',
          enabled_by_default: false,
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        },
      ]);
    vi.mocked(api.createMcpServer).mockResolvedValue({
      id: "m2",
      name: "context7",
      transport: "stdio",
      config: '{"command":"npx","args":["-y","@upstash/context7-mcp"],"env":{}}',
      enabled_by_default: true,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });
    vi.mocked(api.updateMcpServer).mockResolvedValue({
      id: "m1",
      name: "existing-fs",
      transport: "stdio",
      config: '{"command":"npx","args":["-y","fs"]}',
      enabled_by_default: true,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });
    vi.mocked(api.deleteMcpServer).mockResolvedValue(undefined);

    render(<McpServerPanel onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText("existing-fs")).toBeInTheDocument();
    });

    // Select Context7 preset and submit
    await user.selectOptions(screen.getByLabelText("MCP Preset"), "context7");
    expect(screen.getByLabelText("MCP Server Name")).toHaveValue("context7");
    await user.click(screen.getByRole("button", { name: "Add MCP Server" }));

    await waitFor(() => {
      expect(api.createMcpServer).toHaveBeenCalledWith(
        "context7",
        "stdio",
        expect.stringContaining("@upstash/context7-mcp"),
        false,
      );
    });

    // Toggle default on existing server
    const defaultCheckboxes = screen.getAllByRole("checkbox");
    await user.click(defaultCheckboxes[0]);
    expect(api.updateMcpServer).toHaveBeenCalledWith(
      "m1",
      "existing-fs",
      "stdio",
      '{"command":"npx","args":["-y","fs"]}',
      true,
    );

    // Delete server
    await user.click(screen.getByRole("button", { name: "Delete existing-fs" }));
    expect(api.deleteMcpServer).toHaveBeenCalledWith("m1");
  });
});
