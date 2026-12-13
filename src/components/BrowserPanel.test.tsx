import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import BrowserPanel from "./BrowserPanel";
import * as api from "../api";
import type { BrowserState } from "../types";

vi.mock("../api", () => ({
  browserBack: vi.fn(),
  browserClose: vi.fn(),
  browserForward: vi.fn(),
  browserOpen: vi.fn(),
  browserPopoutWindow: vi.fn(),
  browserReload: vi.fn(),
  browserScreenshot: vi.fn(),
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
      expect(api.browserOpen).toHaveBeenCalledWith("https://helix.dev");
      expect(onStateChange).toHaveBeenCalled();
    });

    await user.click(screen.getByRole("button", { name: "Browser back" }));
    expect(api.browserBack).toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Browser reload" }));
    expect(api.browserReload).toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Pop out browser" }));
    expect(api.browserPopoutWindow).toHaveBeenCalledWith("https://example.com");
  });
});
