import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import McpServerPanel from "./McpServerPanel";
import * as api from "../api";

vi.mock("../api", () => ({
  createMcpServer: vi.fn(),
  deleteMcpServer: vi.fn(),
  listMcpServers: vi.fn(),
  listSecrets: vi.fn(),
  updateMcpServer: vi.fn(),
  upsertSecret: vi.fn(),
}));

describe("McpServerPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listSecrets).mockResolvedValue([]);
    vi.mocked(api.upsertSecret).mockResolvedValue({
      id: "sec-1",
      name: "github-github_personal_access_token",
      description: "",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });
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
    await user.click(screen.getByLabelText("MCP Preset"));
    await user.click(
      screen.getByRole("option", { name: /Context7/i }),
    );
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

  it("stores MCP env secrets in vault and writes secret reference to config", async () => {
    const user = userEvent.setup();
    vi.mocked(api.listMcpServers).mockResolvedValue([]);
    vi.mocked(api.createMcpServer).mockResolvedValue({
      id: "m3",
      name: "github",
      transport: "stdio",
      config: "{}",
      enabled_by_default: false,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });

    render(<McpServerPanel onClose={vi.fn()} />);
    await waitFor(() => {
      expect(api.listMcpServers).toHaveBeenCalled();
    });

    await user.click(screen.getByLabelText("MCP Preset"));
    await user.click(
      screen.getByRole("option", { name: /GitHub/i }),
    );
    const secretInput = screen.getByLabelText(
      "Environment Variables secret value 1",
    );
    await user.type(secretInput, "ghp_super_secret");
    await user.click(screen.getByRole("button", { name: "Add MCP Server" }));

    await waitFor(() => {
      expect(api.upsertSecret).toHaveBeenCalledWith(
        "github-github_personal_access_token",
        "ghp_super_secret",
      );
      expect(api.createMcpServer).toHaveBeenCalledWith(
        "github",
        "stdio",
        expect.stringContaining("{{secret:github-github_personal_access_token}}"),
        false,
      );
    });
  });

  it("closes on Escape and backdrop click and exposes dialog semantics", async () => {
    const user = userEvent.setup();
    vi.mocked(api.listMcpServers).mockResolvedValue([]);
    const onClose = vi.fn();

    render(<McpServerPanel onClose={onClose} />);

    const dialog = await screen.findByRole("dialog", {
      name: "MCP Servers",
    });
    expect(dialog).toHaveAttribute("aria-modal", "true");

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("explains why MCP servers are useful in the empty state", async () => {
    vi.mocked(api.listMcpServers).mockResolvedValue([]);
    render(<McpServerPanel onClose={vi.fn()} />);

    expect(
      await screen.findByText("Connect external tools via MCP"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Give agents access to local files, GitHub, databases, or custom APIs/i,
      ),
    ).toBeInTheDocument();
  });
});
