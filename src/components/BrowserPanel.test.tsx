import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import BrowserPanel from "./BrowserPanel";
import * as api from "../api";
import * as backend from "../backend";
import type { BrowserState } from "../types";

vi.mock("../backend", () => ({
  isTauriEnv: vi.fn(() => false),
  backendListen: vi.fn(async () => () => {}),
}));

vi.mock("../api", () => ({
  browserBack: vi.fn(),
  browserClickAt: vi.fn(),
  browserClose: vi.fn(),
  browserForward: vi.fn(),
  browserManualLogin: vi.fn(),
  browserOpen: vi.fn(),
  browserPopoutWindow: vi.fn(),
  browserReload: vi.fn(),
  browserScreenshot: vi.fn(),
  browserScroll: vi.fn(),
  browserSendKey: vi.fn(),
  nativeBrowserOpen: vi.fn(async () => {}),
  nativeBrowserSetBounds: vi.fn(async () => {}),
  nativeBrowserHide: vi.fn(async () => {}),
  nativeBrowserNav: vi.fn(async () => {}),
  nativeBrowserClose: vi.fn(async () => {}),
}));

const initialState: BrowserState = {
  url: "https://example.com",
  title: "Example Domain",
  screenshotBase64: "iVBORw0KGgoAAAANSUhEUg==",
  elements: [],
  logs: [{ timestamp: "04:00:00", action: "open", detail: "https://example.com" }],
  cursor: {
    x: 320,
    y: 180,
    viewportWidth: 1280,
    viewportHeight: 720,
    label: "Click",
  },
  isOpen: true,
  headless: true,
};

describe("BrowserPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("navigates, triggers toolbar controls, and pops out native Tauri window", async () => {
    const user = userEvent.setup();
    const onStateChange = vi.fn();
    vi.mocked(api.browserOpen).mockResolvedValue({
      ...initialState,
      url: "https://helix.dev",
      title: "Helix",
    });
    vi.mocked(api.browserBack).mockResolvedValue(initialState);
    vi.mocked(api.browserReload).mockResolvedValue(initialState);
    vi.mocked(api.browserScroll).mockResolvedValue(initialState);
    vi.mocked(api.browserClickAt).mockResolvedValue(initialState);
    vi.mocked(api.browserSendKey).mockResolvedValue(initialState);
    vi.mocked(api.browserManualLogin).mockResolvedValue(
      "Opened a real browser window. Close it when finished.",
    );
    vi.mocked(api.browserPopoutWindow).mockResolvedValue(undefined);

    render(<BrowserPanel state={initialState} onStateChange={onStateChange} />);

    expect(screen.getByAltText("Example Domain")).toBeInTheDocument();
    const cursor = screen.getByTestId("browser-agent-cursor");
    expect(cursor).toHaveTextContent("Click");

    const urlInput = screen.getByLabelText("Browser URL");
    await user.clear(urlInput);
    await user.type(urlInput, "https://helix.dev");
    await user.click(screen.getByRole("button", { name: "Go" }));

    await waitFor(() => {
      expect(api.browserOpen).toHaveBeenCalledWith("https://helix.dev", undefined);
      expect(onStateChange).toHaveBeenCalled();
    });

    await user.click(screen.getByRole("button", { name: "Browser back" }));
    expect(api.browserBack).toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Browser reload" }));
    expect(api.browserReload).toHaveBeenCalled();

    expect(
      screen.queryByRole("button", { name: "Pop out browser" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Browser scroll down" }));
    expect(api.browserScroll).toHaveBeenCalledWith("down", 350, undefined);

    await user.click(screen.getByRole("button", { name: "Browser scroll up" }));
    expect(api.browserScroll).toHaveBeenCalledWith("up", 350, undefined);

    fireEvent.wheel(screen.getByTestId("browser-viewport"), { deltaY: 120 });
    await waitFor(() => {
      expect(api.browserScroll).toHaveBeenCalledWith("down", 240, undefined);
    });

    const viewport = screen.getByTestId("browser-viewport");
    const img = screen.getByAltText("Example Domain");
    Object.defineProperty(img, "getBoundingClientRect", {
      value: () => ({ left: 0, top: 0, width: 400, height: 200 }),
    });
    fireEvent.click(viewport, { clientX: 100, clientY: 100 });
    await waitFor(() => {
      expect(api.browserClickAt).toHaveBeenCalledWith(0.25, 0.5, undefined);
    });

    fireEvent.keyDown(viewport, { key: "a" });
    await waitFor(() => {
      expect(api.browserSendKey).toHaveBeenCalledWith("a", "a", undefined);
    });

    fireEvent.keyDown(viewport, { key: "Enter" });
    await waitFor(() => {
      expect(api.browserSendKey).toHaveBeenCalledWith("Enter", undefined, undefined);
    });

    await user.click(
      screen.getByRole("button", { name: "Manual browser sign in" }),
    );
    await waitFor(() => {
      expect(api.browserManualLogin).toHaveBeenCalledWith("https://example.com", undefined);
      expect(
        screen.getByText(
          "Opened a real browser window. Close it when finished.",
        ),
      ).toBeInTheDocument();
    });
  });

  it("uses per-chat native Tauri WebView on desktop and hides on unmount", async () => {
    const user = userEvent.setup();
    vi.mocked(backend.isTauriEnv).mockReturnValue(true);

    const { unmount } = render(
      <BrowserPanel
        sessionId="chat-abc"
        state={{ ...initialState, isOpen: false, screenshotBase64: null }}
        onStateChange={vi.fn()}
      />,
    );

    expect(screen.getByTestId("native-webview-badge")).toHaveTextContent(
      "Native WebView",
    );
    expect(
      screen.queryByRole("button", { name: "Manual browser sign in" }),
    ).not.toBeInTheDocument();

    const urlInput = screen.getByLabelText("Browser URL");
    await user.clear(urlInput);
    await user.type(urlInput, "https://portal.office.com");
    await user.click(screen.getByRole("button", { name: "Go" }));

    await waitFor(() => {
      expect(api.nativeBrowserOpen).toHaveBeenCalledWith(
        "chat-abc",
        "https://portal.office.com",
        expect.objectContaining({
          width: expect.any(Number),
          height: expect.any(Number),
        }),
      );
    });

    await user.click(screen.getByRole("button", { name: "Browser back" }));
    expect(api.nativeBrowserNav).toHaveBeenCalledWith("chat-abc", "back");

    await user.click(screen.getByRole("button", { name: "Browser reload" }));
    expect(api.nativeBrowserNav).toHaveBeenCalledWith("chat-abc", "reload");

    unmount();
    expect(api.nativeBrowserHide).toHaveBeenCalledWith("chat-abc");
  });
});
