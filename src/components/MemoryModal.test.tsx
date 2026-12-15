import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MemoryModal from "./MemoryModal";
import * as api from "../api";

vi.mock("../api", () => ({
  clearMemories: vi.fn(),
  forgetMemory: vi.fn(),
  getMemoryConfig: vi.fn(),
  listMemories: vi.fn(),
  reflectMemories: vi.fn(),
  retainMemory: vi.fn(),
  setMemoryPinned: vi.fn(),
}));

describe("MemoryModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getMemoryConfig).mockResolvedValue({
      provider: "local",
      retrievalMode: "mcp",
      autoRetain: false,
      maxRecallItems: 5,
      hindsightBaseUrl: "http://localhost:8888",
      hindsightApiKey: "",
      hindsightDefaultBank: "helix-global",
    });
    vi.mocked(api.listMemories).mockResolvedValue([
      {
        id: "mem-1",
        scope: "global",
        projectId: null,
        content: "Always write Rust tests under tests/",
        tags: ["testing"],
        source: "manual",
        pinned: false,
        createdAt: "2026-12-13T00:00:00Z",
        updatedAt: "2026-12-13T00:00:00Z",
      },
    ]);
  });

  it("lists, adds, pins, reflects, forgets, and clears memories", async () => {
    const user = userEvent.setup();
    vi.mocked(api.retainMemory).mockResolvedValue({
      id: "mem-2",
      scope: "global",
      projectId: null,
      content: "Use Hindsight for graph memory",
      tags: ["memory"],
      source: "manual",
      pinned: true,
      createdAt: "2026-12-13T00:00:01Z",
      updatedAt: "2026-12-13T00:00:01Z",
    });
    vi.mocked(api.setMemoryPinned).mockResolvedValue({
      id: "mem-1",
      scope: "global",
      projectId: null,
      content: "Always write Rust tests under tests/",
      tags: ["testing"],
      source: "manual",
      pinned: true,
      createdAt: "2026-12-13T00:00:00Z",
      updatedAt: "2026-12-13T00:00:00Z",
    });
    vi.mocked(api.reflectMemories).mockResolvedValue({
      text: "Tests go under tests/.",
      basedOn: ["mem-1"],
    });
    vi.mocked(api.forgetMemory).mockResolvedValue(undefined);
    vi.mocked(api.clearMemories).mockResolvedValue(1);

    render(<MemoryModal projects={[]} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(
        screen.getByText("Always write Rust tests under tests/"),
      ).toBeInTheDocument();
    });

    await user.type(
      screen.getByPlaceholderText(
        /Store a fact, preference, or architectural decision/i,
      ),
      "Use Hindsight for graph memory",
    );
    await user.click(screen.getByRole("button", { name: "Save memory" }));
    expect(api.retainMemory).toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Pin memory" }));
    expect(api.setMemoryPinned).toHaveBeenCalledWith("mem-1", true);

    await user.type(
      screen.getByPlaceholderText(/Ask what Helix remembers/i),
      "Where do tests go?",
    );
    await user.click(screen.getByRole("button", { name: "Reflect" }));
    await waitFor(() => {
      expect(screen.getByText("Tests go under tests/.")).toBeInTheDocument();
    });

    expect(screen.getByText("Local SQLite")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Forget memory" }));
    expect(api.forgetMemory).toHaveBeenCalledWith(
      { scope: "global", projectId: null, bankId: null },
      "mem-1",
    );
  });

  it("requires two-step confirmation before clearing memories", async () => {
    const user = userEvent.setup();
    vi.mocked(api.clearMemories).mockResolvedValue(1);

    render(<MemoryModal projects={[]} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(
        screen.getByText("Always write Rust tests under tests/"),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Clear all" }));
    expect(api.clearMemories).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Confirm clear?" }));
    expect(api.clearMemories).toHaveBeenCalledWith({
      scope: "global",
      projectId: null,
      bankId: null,
    });
  });

  it("closes on Escape and backdrop click", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<MemoryModal projects={[]} onClose={onClose} />);

    const dialog = screen.getByRole("dialog", { name: "Memory Explorer" });

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("collapses and expands the reflect section", async () => {
    const user = userEvent.setup();
    render(<MemoryModal projects={[]} onClose={vi.fn()} />);

    const toggle = screen.getByRole("button", {
      name: /Reflect over memories/i,
    });
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    await user.click(toggle);
    expect(
      screen.queryByPlaceholderText(/Ask what Helix remembers/i),
    ).not.toBeInTheDocument();

    await user.click(toggle);
    expect(
      screen.getByPlaceholderText(/Ask what Helix remembers/i),
    ).toBeInTheDocument();
  });
});
