import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import DetachedSessionWindow from "./DetachedSessionWindow";
import * as api from "../api";
import * as backend from "../backend";

vi.mock("./SessionView", () => ({
  default: ({
    session,
    onDockToMainWindow,
  }: {
    session: { title: string };
    onDockToMainWindow?: () => void;
  }) => (
    <div data-testid="mock-session-view">
      <span>{session.title}</span>
      {onDockToMainWindow && (
        <button
          type="button"
          aria-label="Dock to main window"
          onClick={onDockToMainWindow}
        >
          Dock
        </button>
      )}
    </div>
  ),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    minimize: vi.fn(),
    toggleMaximize: vi.fn(),
    close: vi.fn(),
  }),
}));

describe("DetachedSessionWindow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(backend, "isTauriEnv").mockReturnValue(true);
    vi.spyOn(backend, "backendListen").mockResolvedValue(() => {});
  });

  it("loads the detached session and reattaches back to the main window", async () => {
    const user = userEvent.setup();
    vi.spyOn(api, "getSession").mockResolvedValue({
      id: "sess-detach-1",
      project_id: "proj-1",
      title: "Parallel Audit",
      agent_connection_id: null,
      acp_session_id: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });
    vi.spyOn(api, "getProject").mockResolvedValue({
      id: "proj-1",
      name: "Helix",
      description: "",
      instructions: "",
      working_dir: "C:/dev/helix-acp",
      default_agent_connection_id: null,
      default_config_options: "{}",
      permission_policy: "ask",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });
    const reattachSpy = vi
      .spyOn(api, "reattachSessionWindow")
      .mockResolvedValue(undefined);

    render(<DetachedSessionWindow sessionId="sess-detach-1" />);

    await waitFor(() => {
      expect(screen.getByTestId("mock-session-view")).toHaveTextContent(
        "Parallel Audit",
      );
      expect(screen.getByText("Helix")).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole("button", { name: "Dock to main window" }),
    );
    expect(reattachSpy).toHaveBeenCalledWith("sess-detach-1");
  });
});
