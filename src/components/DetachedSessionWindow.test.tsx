import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import DetachedSessionWindow from "./DetachedSessionWindow";
import * as api from "../api";
import * as backend from "../backend";
import {
  clonePresetToCustomTheme,
  DEFAULT_APPEARANCE,
  saveAppearance,
  saveCustomThemesToStorage,
} from "../themes";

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

const mockWindowState = vi.hoisted(() => ({
  maximized: false,
  resizeListeners: new Set<() => void>(),
  minimize: vi.fn(),
  toggleMaximize: vi.fn(),
  close: vi.fn(),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    minimize: mockWindowState.minimize,
    toggleMaximize: mockWindowState.toggleMaximize,
    close: mockWindowState.close,
    isMaximized: vi.fn(() => Promise.resolve(mockWindowState.maximized)),
    onResized: vi.fn((cb: () => void) => {
      mockWindowState.resizeListeners.add(cb);
      return Promise.resolve(() => {
        mockWindowState.resizeListeners.delete(cb);
      });
    }),
  }),
}));

describe("DetachedSessionWindow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockWindowState.maximized = false;
    mockWindowState.resizeListeners.clear();
    mockWindowState.toggleMaximize.mockReset().mockImplementation(async () => {
      mockWindowState.maximized = !mockWindowState.maximized;
    });
    localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.removeAttribute("data-glass");
    document.documentElement.removeAttribute("style");
    vi.spyOn(backend, "isTauriEnv").mockReturnValue(true);
    vi.spyOn(backend, "backendListen").mockResolvedValue(() => {});
    vi.spyOn(api, "getCustomThemes").mockResolvedValue([]);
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

  it("applies persisted custom themes and glassmorphism on mount and syncs updates on storage events", async () => {
    const custom = clonePresetToCustomTheme("helix-oled", "Matrix Glass");
    custom.overrides = {
      background: "120 33% 2.4%",
      primary: "135 100% 50%",
    };
    custom.glass = {
      enabled: true,
      surfaceOpacity: 0.65,
      popoverOpacity: 0.75,
      blurPx: 18,
      borderOpacity: 0.3,
      ambientGlow: 0.4,
    };
    saveCustomThemesToStorage([custom]);
    saveAppearance({
      ...DEFAULT_APPEARANCE,
      colorMode: "dark",
      darkPreset: custom.id,
      accentColor: "preset",
    });

    vi.spyOn(api, "getSession").mockResolvedValue({
      id: "sess-theme-1",
      project_id: null,
      title: "Themed Tab",
      agent_connection_id: null,
      acp_session_id: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });

    render(<DetachedSessionWindow sessionId="sess-theme-1" />);

    expect(document.documentElement.getAttribute("data-theme")).toBe(custom.id);
    expect(document.documentElement.getAttribute("data-glass")).toBe("true");
    expect(
      document.documentElement.style.getPropertyValue("--background"),
    ).toBe("120 33% 2.4%");
    expect(
      document.documentElement.style.getPropertyValue("--glass-blur"),
    ).toBe("18px");

    // Simulate main window updating the custom theme and firing a storage event
    const updated = {
      ...custom,
      overrides: { ...custom.overrides, primary: "280 90% 60%" },
      glass: { ...custom.glass, blurPx: 24 },
    };
    saveCustomThemesToStorage([updated]);
    window.dispatchEvent(new StorageEvent("storage", { key: "helix_custom_themes" }));

    expect(
      document.documentElement.style.getPropertyValue("--primary"),
    ).toBe("280 90% 60%");
    expect(
      document.documentElement.style.getPropertyValue("--glass-blur"),
    ).toBe("24px");
  });

  it("updates maximize button icon and label when maximized state changes", async () => {
    const user = userEvent.setup();
    vi.spyOn(api, "getSession").mockResolvedValue({
      id: "sess-max-1",
      project_id: null,
      title: "Maximizable Window",
      agent_connection_id: null,
      acp_session_id: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });

    render(<DetachedSessionWindow sessionId="sess-max-1" />);

    const maxBtn = screen.getByRole("button", { name: "Maximize window" });
    expect(maxBtn).toHaveAttribute("title", "Maximize");
    expect(
      maxBtn.querySelector('[data-window-maximize-state="maximize"]'),
    ).toBeInTheDocument();

    await user.click(maxBtn);
    expect(mockWindowState.toggleMaximize).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      const restoreBtn = screen.getByRole("button", { name: "Restore window" });
      expect(restoreBtn).toHaveAttribute("title", "Restore");
      expect(
        restoreBtn.querySelector('[data-window-maximize-state="restore"]'),
      ).toBeInTheDocument();
    });
  });
});
