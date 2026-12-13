import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { listen } from "@tauri-apps/api/event";
import App from "./App";
import * as api from "./api";
import * as backend from "./backend";

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(),
}));

vi.mock("./backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./backend")>();
  return {
    ...actual,
    isTauriEnv: vi.fn(() => true),
    getActiveBackendId: vi.fn(() => "local"),
    getActiveRemoteBackend: vi.fn(() => null),
    pairRemoteBackend: vi.fn(),
  };
});

vi.mock("./api", () => ({
  createMessage: vi.fn(),
  createProject: vi.fn(),
  createSession: vi.fn(),
  deleteSession: vi.fn(),
  getSession: vi.fn(),
  listProjects: vi.fn(),
  listSessionsForProject: vi.fn(),
  listStandaloneSessions: vi.fn(),
  listSkillsForProject: vi.fn(),
  getMemoryConfig: vi.fn().mockResolvedValue(null),
  updateMemoryConfig: vi.fn(),
  testMemoryConnection: vi.fn(),
  listMessagesForSession: vi.fn(),
  listMcpServers: vi.fn().mockResolvedValue([]),
  getProject: vi.fn().mockResolvedValue(null),
  updateProjectMcpServers: vi.fn(),
  updateProjectMemory: vi.fn(),
  updateSessionMcpServers: vi.fn(),
  getBrowserConfig: vi.fn().mockResolvedValue({
    enabled: true,
    headless: true,
    executablePath: "",
    allowedDomains: [],
  }),
  updateBrowserConfig: vi.fn(),
  detectBrowserExecutable: vi.fn().mockResolvedValue(null),
  browserGetState: vi.fn().mockResolvedValue({
    url: "",
    title: "",
    screenshotBase64: null,
    elements: [],
    logs: [],
    isOpen: false,
    headless: true,
  }),
  browserOpen: vi.fn(),
  browserBack: vi.fn(),
  browserForward: vi.fn(),
  browserReload: vi.fn(),
  browserScreenshot: vi.fn(),
  browserScroll: vi.fn(),
  browserClickAt: vi.fn(),
  browserSendKey: vi.fn(),
  browserManualLogin: vi.fn(),
  browserClose: vi.fn(),
  browserPopoutWindow: vi.fn(),
  listAgentConnections: vi.fn(),
  listPermissionRules: vi.fn(),
  createAgentConnection: vi.fn(),
  updateAgentConnection: vi.fn(),
  deleteAgentConnection: vi.fn(),
  setDefaultAgentConnection: vi.fn(),
  detectAgentExecutable: vi.fn(),
  pickExecutableFile: vi.fn(),
  testAgentConnection: vi.fn(),
  checkSessionAgentAuth: vi.fn(),
  sessionSupportsImages: vi.fn(),
  probeAgentConfigOptions: vi.fn(),
  cancelPrompt: vi.fn(),
  listSessionWorkspaceFiles: vi.fn(),
  sendPrompt: vi.fn(),
  updateSessionTitle: vi.fn(),
  connectAcpSession: vi.fn(),
}));

describe("App", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(backend.isTauriEnv).mockReturnValue(true);
    vi.mocked(backend.getActiveBackendId).mockReturnValue("local");
    vi.mocked(backend.getActiveRemoteBackend).mockReturnValue(null);
    vi.mocked(listen).mockResolvedValue(() => {});
    vi.mocked(api.listProjects).mockResolvedValue([]);
    vi.mocked(api.listAgentConnections).mockResolvedValue([]);
    vi.mocked(api.listSessionsForProject).mockResolvedValue([]);
    vi.mocked(api.listStandaloneSessions).mockResolvedValue([]);
    vi.mocked(api.listMessagesForSession).mockResolvedValue([]);
    vi.mocked(api.listSkillsForProject).mockResolvedValue([]);
    vi.mocked(api.listPermissionRules).mockResolvedValue([]);
    vi.mocked(api.deleteSession).mockResolvedValue(undefined);
    vi.mocked(api.connectAcpSession).mockResolvedValue([]);
    vi.mocked(api.sessionSupportsImages).mockResolvedValue(false);
  });

  it("renders empty state and opens ACP Agents modal from sidebar", async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(api.listProjects).toHaveBeenCalled();
    });

    expect(
      screen.getByText(/Select or create a project in the sidebar/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "ACP Agents" }));
    await waitFor(() => {
      expect(screen.getByText("Saved agents")).toBeInTheDocument();
    });
  });

  it("supports tiling multiple sessions side-by-side", async () => {
    const user = userEvent.setup();
    vi.mocked(api.listProjects).mockResolvedValue([
      {
        id: "p1",
        name: "Alpha",
        description: "",
        instructions: "",
        working_dir: "",
        default_agent_connection_id: null,
        default_config_options: "{}",
        permission_policy: "ask",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ]);
    vi.mocked(api.listSessionsForProject).mockResolvedValue([
      {
        id: "s1",
        project_id: "p1",
        title: "Chat One",
        agent_connection_id: null,
        acp_session_id: null,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "s2",
        project_id: "p1",
        title: "Chat Two",
        agent_connection_id: null,
        acp_session_id: null,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ]);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("Chat One")).toBeInTheDocument();
    });

    await user.click(screen.getByText("Chat One"));
    await user.click(screen.getByRole("button", { name: "Tile Chat Two" }));

    // Both sessions are visible simultaneously in split view
    const inputs = screen.getAllByPlaceholderText("Type a message...");
    expect(inputs).toHaveLength(2);

    // Clicking the second tile keeps tiles in their original slots (no shuffling)
    await user.click(inputs[1]);
    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((h) => h.textContent)).toEqual([
      "Helix",
      "Chat One",
      "Chat Two",
    ]);

    // Deleting a chat from the sidebar removes it from both sidebar and open tiles
    await user.click(screen.getByRole("button", { name: "Delete Chat One" }));
    await waitFor(() => {
      expect(api.deleteSession).toHaveBeenCalledWith("s1");
      expect(screen.queryByText("Chat One")).not.toBeInTheDocument();
    });
  });

  it("creates and opens a standalone quick chat not part of any project", async () => {
    const user = userEvent.setup();
    const standalone = {
      id: "qs1",
      project_id: null,
      title: "Quick chat",
      agent_connection_id: null,
      acp_session_id: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };
    vi.mocked(api.createSession).mockResolvedValue(standalone);
    vi.mocked(api.listStandaloneSessions)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([standalone]);

    render(<App />);

    await waitFor(() => {
      expect(api.listProjects).toHaveBeenCalled();
    });

    await user.click(screen.getByRole("button", { name: "New quick chat" }));

    await waitFor(() => {
      expect(api.createSession).toHaveBeenCalledWith(null, "Quick chat");
      expect(
        screen.getByPlaceholderText("Type a message..."),
      ).toBeInTheDocument();
    });
  });

  it("opens Command Palette via Ctrl+K", async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(api.listProjects).toHaveBeenCalled();
    });

    await user.keyboard("{Control>}k{/Control}");
    expect(
      screen.getByRole("dialog", { name: "Command palette" }),
    ).toBeInTheDocument();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("opens Settings modal from sidebar button", async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(api.listProjects).toHaveBeenCalled();
    });

    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(
      screen.getByRole("dialog", { name: "Settings" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: "Show thinking process" }),
    ).toBeInTheDocument();
  });

  it("allows resizing the workspace sidebar by dragging its separator", async () => {
    localStorage.removeItem("helix_sidebar_width");
    render(<App />);

    await waitFor(() => {
      expect(api.listProjects).toHaveBeenCalled();
    });

    const handle = screen.getByRole("separator", {
      name: "Resize workspace sidebar",
    });
    const sidebar = handle.previousElementSibling as HTMLElement;
    expect(sidebar.style.width).toBe("288px");

    fireEvent.mouseDown(handle, { clientX: 288 });
    fireEvent.mouseMove(window, { clientX: 360 });
    fireEvent.mouseUp(window);

    expect(sidebar.style.width).toBe("360px");
    expect(localStorage.getItem("helix_sidebar_width")).toBe("360");
  });

  it("renders sidebar as a slide-over drawer with backdrop on mobile viewports", async () => {
    const user = userEvent.setup();
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(max-width: 767px)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      render(<App />);
      await waitFor(() => {
        expect(api.listProjects).toHaveBeenCalled();
      });

      expect(
        screen.queryByRole("button", { name: "ACP Agents" }),
      ).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Toggle sidebar" }));
      expect(
        screen.getByRole("button", { name: "ACP Agents" }),
      ).toBeInTheDocument();
      const backdrop = screen.getByRole("button", {
        name: "Close sidebar backdrop",
      });

      await user.click(backdrop);
      expect(
        screen.queryByRole("button", { name: "ACP Agents" }),
      ).not.toBeInTheDocument();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it("auto-pairs once when ?pair=CODE is present in web mode", async () => {
    vi.mocked(backend.isTauriEnv).mockReturnValue(false);
    vi.mocked(backend.getActiveRemoteBackend).mockReturnValue(null);
    vi.mocked(backend.getActiveBackendId).mockReturnValue("");
    vi.mocked(backend.pairRemoteBackend).mockResolvedValue({
      id: "remote-1",
      name: "Remote",
      url: "http://localhost:3000",
      token: "tok",
    });

    const originalUrl = window.location.href;
    window.history.replaceState({}, "", "/?pair=AUTO-1234");
    try {
      render(<App />);
      await waitFor(() => {
        expect(backend.pairRemoteBackend).toHaveBeenCalledTimes(1);
      });
      expect(backend.pairRemoteBackend).toHaveBeenCalledWith(
        window.location.origin,
        "AUTO-1234",
        "Mobile / Web Browser",
      );
      expect(window.location.search).toBe("");
    } finally {
      window.history.replaceState({}, "", originalUrl);
    }
  });

  it("opens a tiled BTW side session when submitting /btw from an open session", async () => {
    const user = userEvent.setup();
    vi.mocked(api.listProjects).mockResolvedValue([
      {
        id: "p1",
        name: "Alpha",
        description: "",
        instructions: "",
        working_dir: "",
        default_agent_connection_id: "a1",
        default_config_options: "{}",
        permission_policy: "ask",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ]);
    vi.mocked(api.listAgentConnections).mockResolvedValue([
      {
        id: "a1",
        name: "Hermes",
        transport: "stdio",
        config: "{}",
        is_default: true,
        default_config_options: "{}",
        created_at: "2026-01-01T00:00:00Z",
      },
    ]);
    const mainSession = {
      id: "s1",
      project_id: "p1",
      title: "Main Chat",
      agent_connection_id: "a1",
      acp_session_id: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };
    const btwSession = {
      id: "s-btw",
      project_id: "p1",
      title: "BTW: What is 2+2?",
      agent_connection_id: "a1",
      acp_session_id: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };
    vi.mocked(api.listMessagesForSession).mockImplementation(async (sid) => {
      if (sid === "s1") {
        return [
          {
            id: "m1",
            session_id: "s1",
            role: "user",
            content: "List URLs on example.com",
            created_at: "2026-01-01T00:00:00Z",
          },
          {
            id: "m2",
            session_id: "s1",
            role: "assistant",
            content: "Found https://iana.org/help/example-domains",
            created_at: "2026-01-01T00:00:01Z",
          },
        ];
      }
      return [];
    });
    vi.mocked(api.listSessionsForProject)
      .mockResolvedValueOnce([mainSession])
      .mockResolvedValue([mainSession, btwSession]);
    vi.mocked(api.createSession).mockResolvedValue(btwSession);
    vi.mocked(api.createMessage).mockResolvedValue({
      id: "m-btw",
      session_id: "s-btw",
      role: "user",
      content: "What is 2+2?",
      created_at: "2026-01-01T00:00:00Z",
    });
    vi.mocked(api.sendPrompt).mockResolvedValue(undefined);

    render(<App />);

    await user.click(await screen.findByText("Main Chat"));
    await screen.findByText(/example-domains/);
    const input = await screen.findByPlaceholderText("Type a message...");
    await user.type(input, "/btw What is 2+2?");
    await user.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(api.createSession).toHaveBeenCalledWith(
        "p1",
        "BTW: What is 2+2?",
        "a1",
      );
      expect(api.createMessage).toHaveBeenCalledWith(
        "s-btw",
        "user",
        "What is 2+2?",
      );
      expect(api.sendPrompt).toHaveBeenCalledWith(
        "s-btw",
        expect.stringContaining('Context from the parent conversation "Main Chat"'),
      );
      expect(api.sendPrompt).toHaveBeenCalledWith(
        "s-btw",
        expect.stringContaining("Assistant: Found https://iana.org/help/example-domains"),
      );
      expect(api.sendPrompt).toHaveBeenCalledWith(
        "s-btw",
        expect.stringContaining("Side question:\nWhat is 2+2?"),
      );
    });

    expect(
      await screen.findByRole("button", { name: "Close tab BTW: What is 2+2?" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Close tab Main Chat" }),
    ).toBeInTheDocument();
  });
});
