import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ContextTransferModal from "./ContextTransferModal";

describe("ContextTransferModal", () => {
  it("renders via createPortal to document.body with From -> To header, size badge, and 4 modes", () => {
    const { container } = render(
      <ContextTransferModal
        open={true}
        switchKind="agent"
        fromLabel="Claude Code"
        toLabel="Gemini CLI"
        messageCount={42}
        estimatedTokens={18_000}
        onGenerateSummary={vi.fn()}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    // Portal renders directly into document.body, outside container
    expect(container.innerHTML).toBe("");
    const dialog = screen.getByRole("dialog");
    expect(document.body.contains(dialog)).toBe(true);

    expect(screen.getByText("Switch Agent")).toBeInTheDocument();
    expect(screen.getByText("Claude Code")).toBeInTheDocument();
    expect(screen.getByText("Gemini CLI")).toBeInTheDocument();
    expect(screen.getByTestId("context-transfer-size-badge")).toHaveTextContent(
      "42 messages • ~18K tokens est.",
    );

    // All 4 radio modes rendered
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(4);
    expect(screen.getByText("Compact then transfer")).toBeInTheDocument();
    expect(screen.getByText("Transfer recent context")).toBeInTheDocument();
    expect(screen.getByText("Transfer full context")).toBeInTheDocument();
    expect(screen.getByText("Fresh start")).toBeInTheDocument();

    // Review & edit toggle defaults off
    const reviewCheckbox = screen.getByRole("checkbox", {
      name: /Review & edit summary before switching/i,
    });
    expect(reviewCheckbox).not.toBeChecked();

    // No large context warning when <= 50K tokens
    expect(screen.queryByText(/Large conversation/i)).not.toBeInTheDocument();
  });

  it("shows large context warning on Full mode when estimatedTokens > 50K and supports keyboard radio navigation", () => {
    render(
      <ContextTransferModal
        open={true}
        switchKind="model"
        fromLabel="Gemini 4 Neon"
        toLabel="Opus 5.5"
        messageCount={120}
        estimatedTokens={64_000}
        onGenerateSummary={vi.fn()}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText("Switch Model with Handoff")).toBeInTheDocument();
    expect(screen.getByText(/Large conversation/i)).toBeInTheDocument();

    const radios = screen.getAllByRole("radio");
    expect(radios[0]).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(radios[0], { key: "ArrowDown" });
    expect(radios[1]).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(radios[1], { key: "ArrowDown" });
    expect(radios[2]).toHaveAttribute("aria-checked", "true");
  });

  it("submits selected mode and Remember as default checkbox", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    render(
      <ContextTransferModal
        open={true}
        switchKind="agent"
        fromLabel="Claude Code"
        toLabel="Gemini CLI"
        messageCount={10}
        estimatedTokens={3_000}
        onGenerateSummary={vi.fn()}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText("Fresh start"));
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Remember my choice as default/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Switch" }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledWith({
        mode: "fresh",
        summaryOverride: null,
        rememberAsDefault: true,
      });
    });
  });

  it("runs review & edit flow when enabled and submits edited summary", async () => {
    let resolveSummary!: (value: string) => void;
    const onGenerateSummary = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveSummary = resolve;
        }),
    );
    const onConfirm = vi.fn().mockResolvedValue(undefined);

    render(
      <ContextTransferModal
        open={true}
        switchKind="agent"
        fromLabel="Claude Code"
        toLabel="Gemini CLI"
        messageCount={16}
        estimatedTokens={5_000}
        onGenerateSummary={onGenerateSummary}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /Review & edit summary before switching/i,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Generate Summary" }));

    expect(onGenerateSummary).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Generating handoff summary/i)).toBeInTheDocument();

    resolveSummary("Initial generated summary");

    const editor = await screen.findByLabelText("Handoff summary");
    expect(editor).toHaveValue("Initial generated summary");

    fireEvent.change(editor, {
      target: { value: "Edited handoff summary with extra constraint" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Complete Switch" }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledWith({
        mode: "compacted",
        summaryOverride: "Edited handoff summary with extra constraint",
        rememberAsDefault: false,
      });
    });
  });

  it("shows fallback to Recent and Full when summary generation fails", async () => {
    const onGenerateSummary = vi
      .fn()
      .mockRejectedValue(new Error("Outgoing ACP disconnected"));
    const onConfirm = vi.fn().mockResolvedValue(undefined);

    render(
      <ContextTransferModal
        open={true}
        switchKind="agent"
        fromLabel="Claude Code"
        toLabel="Gemini CLI"
        messageCount={16}
        estimatedTokens={5_000}
        onGenerateSummary={onGenerateSummary}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /Review & edit summary before switching/i,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Generate Summary" }));

    expect(
      await screen.findByText(/Outgoing ACP disconnected/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Complete Switch" }),
    ).toBeDisabled();

    fireEvent.click(
      screen.getByRole("button", { name: "Fallback to Recent" }),
    );
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledWith({
        mode: "recent",
        summaryOverride: null,
        rememberAsDefault: false,
      });
    });
  });
});
