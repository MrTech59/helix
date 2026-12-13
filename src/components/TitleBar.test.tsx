import { describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TitleBar from "./TitleBar";

const snapListeners: Record<string, () => void> = {};

vi.mock("../backend", () => ({
  isTauriEnv: () => true,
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
});
