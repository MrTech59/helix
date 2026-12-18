import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TitleBar from "./TitleBar";

const snapListeners: Record<string, () => void> = {};

const mockIsTauri = vi.hoisted(() => ({ value: true }));

vi.mock("../backend", () => ({
  isTauriEnv: () => mockIsTauri.value,
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn((event: string, cb: () => void) => {
    snapListeners[event] = cb;
    return Promise.resolve(() => {
      delete snapListeners[event];
    });
  }),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    minimize: vi.fn(),
    toggleMaximize: vi.fn(),
    close: vi.fn(),
  }),
}));

describe("TitleBar", () => {
  beforeEach(() => {
    mockIsTauri.value = true;
  });

  it("renders centered search, layout controls, sidebar toggle, and snap-layout maximize button", async () => {
    const user = userEvent.setup();
    const onToggleSidebar = vi.fn();
    const onOpenCommandPalette = vi.fn();
    const onChangeLayoutMode = vi.fn();

    render(
      <TitleBar
        layoutMode="single"
        onToggleSidebar={onToggleSidebar}
        onOpenCommandPalette={onOpenCommandPalette}
        onChangeLayoutMode={onChangeLayoutMode}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Command palette" }));
    expect(onOpenCommandPalette).toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Split view" }));
    expect(onChangeLayoutMode).toHaveBeenCalledWith("split");

    await user.click(screen.getByRole("button", { name: "Toggle sidebar" }));
    expect(onToggleSidebar).toHaveBeenCalled();

    const sidebarBtn = screen.getByRole("button", { name: "Toggle sidebar" });
    expect(sidebarBtn).toHaveAttribute("aria-pressed", "false");
    expect(sidebarBtn).toHaveAttribute("title", "Show sidebar");
    expect(
      sidebarBtn.querySelector('[data-sidebar-icon-state="closed"]'),
    ).toBeInTheDocument();

    const minBtn = screen.getByRole("button", { name: "Minimize window" });
    const maxBtn = screen.getByRole("button", { name: "Maximize window" });
    const closeBtn = screen.getByRole("button", { name: "Close window" });
    expect(maxBtn).toHaveAttribute("id", "titlebar-maximize-btn");
    expect(minBtn).toHaveClass("cursor-pointer");
    expect(maxBtn).toHaveClass("cursor-pointer");
    expect(closeBtn).toHaveClass("cursor-pointer");

    await waitFor(() => {
      expect(snapListeners["tauri-snap://snap/mouseenter"]).toBeDefined();
      expect(snapListeners["tauri-snap://snap/mouseleave"]).toBeDefined();
    });

    act(() => {
      snapListeners["tauri-snap://snap/mouseenter"]();
    });
    expect(maxBtn).toHaveClass("bg-accent", "text-foreground");

    act(() => {
      snapListeners["tauri-snap://snap/mouseleave"]();
    });
    expect(maxBtn).not.toHaveClass("bg-accent");
  });

  it("renders update notification button in chrome when an update is available", async () => {
    const user = userEvent.setup();
    const onInstallUpdate = vi.fn();
    const updateInfo = {
      version: "0.2.0",
      currentVersion: "0.1.1",
      install: vi.fn(),
    };

    const { rerender } = render(
      <TitleBar
        availableUpdate={updateInfo}
        onInstallUpdate={onInstallUpdate}
      />,
    );

    const updateBtn = screen.getByRole("button", {
      name: "Install update v0.2.0",
    });
    expect(updateBtn).toHaveTextContent("Update v0.2.0");
    await user.click(updateBtn);
    expect(onInstallUpdate).toHaveBeenCalledTimes(1);

    rerender(
      <TitleBar
        availableUpdate={updateInfo}
        isInstallingUpdate={true}
        updateProgress={45}
        onInstallUpdate={onInstallUpdate}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Install update v0.2.0" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Install update v0.2.0" }),
    ).toHaveTextContent("Updating… 45%");
  });

  it("renders the web install button as muted secondary chrome", async () => {
    const user = userEvent.setup();
    mockIsTauri.value = false;
    const onInstallPwa = vi.fn();

    render(<TitleBar canInstallPwa onInstallPwa={onInstallPwa} />);

    const installBtn = screen.getByRole("button", {
      name: "Install Helix app",
    });
    // Muted chrome styling — the primary blue tint is reserved for updates
    expect(installBtn).toHaveClass("text-muted-foreground");
    expect(installBtn.className).not.toContain("text-primary");

    await user.click(installBtn);
    expect(onInstallPwa).toHaveBeenCalledTimes(1);
  });

  it("uses touch-friendly mobile sizing and compact search label on small screens", () => {
    render(
      <TitleBar
        onToggleSidebar={vi.fn()}
        onOpenCommandPalette={vi.fn()}
      />,
    );

    const toggleBtn = screen.getByRole("button", { name: "Toggle sidebar" });
    expect(toggleBtn.className).toContain("h-9");
    expect(toggleBtn.className).toContain("w-9");
    expect(toggleBtn.className).toContain("md:h-7");

    const paletteBtn = screen.getByRole("button", { name: "Command palette" });
    expect(paletteBtn.className).toContain("h-9");
    expect(paletteBtn).toHaveTextContent("Search…");
    expect(paletteBtn).toHaveTextContent("Search projects, chats, or commands…");
  });

  it("marks the entire titlebar as a deep Tauri drag region without shadowing inner nodes", () => {
    const { container } = render(
      <TitleBar
        onToggleSidebar={vi.fn()}
        onOpenCommandPalette={vi.fn()}
        onChangeLayoutMode={vi.fn()}
      />,
    );

    const root = container.firstElementChild as HTMLElement | null;
    expect(root).not.toBeNull();
    expect(root).toHaveAttribute("data-tauri-drag-region", "deep");

    // Inner elements must not carry a bare data-tauri-drag-region ("true" / ""),
    // which would shadow "deep" in Tauri's drag.js and block dragging on child
    // elements like the Helix logo and title text.
    const innerDragRegions = root!.querySelectorAll("[data-tauri-drag-region]");
    expect(innerDragRegions.length).toBe(0);

    // Interactive buttons must not carry data-tauri-drag-region so clicks work normally.
    for (const btn of screen.getAllByRole("button")) {
      expect(btn).not.toHaveAttribute("data-tauri-drag-region");
    }
  });

  it("renders icon-only Helix app icon with tooltip and no visible wordmark", () => {
    render(<TitleBar onToggleSidebar={vi.fn()} />);

    const brand = screen.getByTitle("Helix");
    const img = screen.getByRole("img", { name: "Helix" });
    expect(brand).toContainElement(img);
    expect(img).toHaveAttribute("src", "/icon-192.png");
    expect(screen.queryByRole("heading", { name: "Helix" })).not.toBeInTheDocument();
  });

  it("displays Command shortcut hint on macOS and Ctrl elsewhere", () => {
    const originalPlatform = navigator.platform;
    try {
      Object.defineProperty(navigator, "platform", {
        value: "MacIntel",
        configurable: true,
      });
      const { rerender } = render(
        <TitleBar onOpenCommandPalette={vi.fn()} />,
      );
      expect(screen.getByText("⌘K")).toBeInTheDocument();

      Object.defineProperty(navigator, "platform", {
        value: "Linux x86_64",
        configurable: true,
      });
      rerender(<TitleBar onOpenCommandPalette={vi.fn()} />);
      expect(screen.getByText("Ctrl+K")).toBeInTheDocument();
    } finally {
      Object.defineProperty(navigator, "platform", {
        value: originalPlatform,
        configurable: true,
      });
    }
  });

  it("reflects open and closed sidebar state on the top-left sidebar toggle icon", () => {
    const { rerender } = render(
      <TitleBar sidebarOpen={false} onToggleSidebar={vi.fn()} />,
    );
    const btn = screen.getByRole("button", { name: "Toggle sidebar" });
    expect(btn).toHaveAttribute("aria-pressed", "false");
    expect(btn).toHaveAttribute("title", "Show sidebar");
    expect(
      btn.querySelector('[data-sidebar-icon-state="closed"]'),
    ).toBeInTheDocument();

    rerender(<TitleBar sidebarOpen={true} onToggleSidebar={vi.fn()} />);
    expect(btn).toHaveAttribute("aria-pressed", "true");
    expect(btn).toHaveAttribute("title", "Hide sidebar");
    expect(
      btn.querySelector('[data-sidebar-icon-state="open"]'),
    ).toBeInTheDocument();
  });
});
