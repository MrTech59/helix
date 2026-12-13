import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import * as api from "./api";

vi.mock("./backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./backend")>();
  return {
    ...actual,
    isTauriEnv: () => true,
    getActiveBackendId: () => "local",
    getActiveRemoteBackend: () => null,
  };
});

vi.mock("./api", () => ({
  createProject: vi.fn(),
  getSession: vi.fn(),
  listProjects: vi.fn(),
  listAgentConnections: vi.fn(),
  createAgentConnection: vi.fn(),
  updateAgentConnection: vi.fn(),
  deleteAgentConnection: vi.fn(),
}));

describe("App", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listProjects).mockResolvedValue([]);
    vi.mocked(api.listAgentConnections).mockResolvedValue([]);
  });

  it("renders empty state and opens ACP Agents modal from sidebar", async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(api.listProjects).toHaveBeenCalled();
    });

    expect(
      screen.getByText(/Create a project to start chatting with an ACP agent/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "ACP Agents" }));
    await waitFor(() => {
      expect(screen.getByText("Saved agents")).toBeInTheDocument();
    });
  });
});
