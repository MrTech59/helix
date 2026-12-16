import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AgentAuthModal from "./AgentAuthModal";
import * as api from "../api";
import type { AgentAuthStateEvent, AgentConnection } from "../types";

let authListener: ((event: { payload: AgentAuthStateEvent }) => void) | null =
  null;
let mockLocalBackend = false;

vi.mock("../api", () => ({
  listAgentAuthMethods: vi.fn(),
  startAgentAuth: vi.fn(),
  submitAgentAuthResponse: vi.fn(),
  cancelAgentAuth: vi.fn(),
}));

vi.mock("../backend", () => ({
  isLocalBackend: () => mockLocalBackend,
  backendListen: vi.fn(async (_event: string, cb: (e: { payload: AgentAuthStateEvent }) => void) => {
    authListener = cb;
    return () => {
      authListener = null;
    };
  }),
}));

const agyAgent: AgentConnection = {
  id: "agent-agy",
  name: "Antigravity",
  transport: "stdio",
  config: JSON.stringify({ command: "/usr/local/bin/agy", args: ["acp"] }),
  is_default: true,
  default_config_options: "{}",
  created_at: "2026-01-01T00:00:00Z",
};

describe("AgentAuthModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authListener = null;
    mockLocalBackend = false;
    vi.mocked(api.listAgentAuthMethods).mockResolvedValue([
      {
        id: "agy-google-code",
        name: "Google Account (Headless / Code Paste)",
        description: "Works on remote headless servers.",
        kind: "oauth_code",
      },
      {
        id: "agy-api-key",
        name: "Gemini API Key",
        description: "Store GEMINI_API_KEY in Helix Secrets.",
        kind: "credentials",
      },
    ]);
    vi.mocked(api.submitAgentAuthResponse).mockResolvedValue(undefined);
    vi.mocked(api.cancelAgentAuth).mockResolvedValue(undefined);
  });

  it("handles remote Antigravity OAuth code-paste flow end-to-end", async () => {
    const user = userEvent.setup();
    const onAuthenticated = vi.fn();
    vi.mocked(api.startAgentAuth).mockResolvedValue({
      flowId: "flow-1",
      agentConnectionId: agyAgent.id,
      phase: "starting",
      message: "Starting sign-in…",
      interaction: null,
    });

    render(
      <AgentAuthModal
        agent={agyAgent}
        onClose={vi.fn()}
        onAuthenticated={onAuthenticated}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByText("Google Account (Headless / Code Paste)"),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(api.startAgentAuth).toHaveBeenCalledWith(
      "agent-agy",
      "agy-google-code",
      "remote",
    );

    // Emit waiting browser_url event from backend
    act(() => {
      authListener?.({
        payload: {
          flowId: "flow-1",
          agentConnectionId: agyAgent.id,
          phase: "waiting",
          message: "Open Google sign-in.",
          interaction: {
            type: "browser_url",
            url: "https://accounts.google.com/o/oauth2/auth?state=s1",
            mode: "paste_code",
            prompt: "Paste the sign-in code here:",
          },
        },
      });
    });

    const link = screen.getByRole("link", { name: /Open Sign-In Link/i });
    expect(link).toHaveAttribute(
      "href",
      "https://accounts.google.com/o/oauth2/auth?state=s1",
    );

    await user.type(
      screen.getByPlaceholderText(/Paste sign-in code/i),
      "4/0test-code",
    );
    await user.click(screen.getByRole("button", { name: "Submit" }));

    expect(api.submitAgentAuthResponse).toHaveBeenCalledWith("flow-1", {
      type: "code",
      code: "4/0test-code",
    });

    // Emit succeeded event
    act(() => {
      authListener?.({
        payload: {
          flowId: "flow-1",
          agentConnectionId: agyAgent.id,
          phase: "succeeded",
          message: "Signed in to Antigravity with Google.",
          interaction: null,
        },
      });
    });

    expect(screen.getByText("Authentication complete")).toBeInTheDocument();
    expect(onAuthenticated).toHaveBeenCalledTimes(1);
  });

  it("handles interactive PTY terminal login with detected clickable URLs", async () => {
    const user = userEvent.setup();
    vi.mocked(api.startAgentAuth).mockResolvedValue({
      flowId: "flow-pty",
      agentConnectionId: agyAgent.id,
      phase: "starting",
      message: "Starting…",
      interaction: null,
    });

    render(<AgentAuthModal agent={agyAgent} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: "Continue" }));

    act(() => {
      authListener?.({
        payload: {
          flowId: "flow-pty",
          agentConnectionId: agyAgent.id,
          phase: "waiting",
          message: null,
          interaction: {
            type: "terminal",
            outputChunk: "Visit https://claude.ai/login\n",
            transcript: "Visit https://claude.ai/login\n",
            detectedUrls: ["https://claude.ai/login"],
          },
        },
      });
    });

    expect(screen.getByRole("link", { name: /Open Link/i })).toHaveAttribute(
      "href",
      "https://claude.ai/login",
    );

    await user.type(
      screen.getByPlaceholderText(/Type input or paste code/i),
      "my-code",
    );
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(api.submitAgentAuthResponse).toHaveBeenCalledWith("flow-pty", {
      type: "terminal_input",
      data: "my-code\r",
    });
  });

  it("pre-selects local browser loopback flow for Antigravity in local mode", async () => {
    mockLocalBackend = true;
    const user = userEvent.setup();
    vi.mocked(api.listAgentAuthMethods).mockResolvedValue([
      {
        id: "agy-google-code",
        name: "Google Account (Headless / Code Paste)",
        description: "Works on remote headless servers.",
        kind: "oauth_code",
      },
      {
        id: "agy-google-loopback",
        name: "Google Account (Browser Redirect)",
        description: "Automatic callback locally.",
        kind: "oauth_loopback",
      },
    ]);
    vi.mocked(api.startAgentAuth).mockResolvedValue({
      flowId: "flow-local",
      agentConnectionId: agyAgent.id,
      phase: "starting",
      message: "Starting sign-in…",
      interaction: null,
    });

    render(<AgentAuthModal agent={agyAgent} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(
        screen.getByText("Google Account (Browser Redirect)"),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(api.startAgentAuth).toHaveBeenCalledWith(
      "agent-agy",
      "agy-google-loopback",
      "local",
    );
  });
});
