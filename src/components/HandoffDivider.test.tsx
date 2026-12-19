import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import HandoffDivider, { parsePersistedHandoff } from "./HandoffDivider";
import type { HandoffDividerPayload } from "../types";

describe("HandoffDivider", () => {
  it("parses valid persisted handoff JSON and safely rejects malformed JSON", () => {
    expect(parsePersistedHandoff("not json {")).toBeNull();
    expect(parsePersistedHandoff("null")).toBeNull();
    expect(parsePersistedHandoff("[]")).toBeNull();
    expect(
      parsePersistedHandoff(JSON.stringify({ mode: "unknown_mode" })),
    ).toBeNull();

    const parsed = parsePersistedHandoff(
      JSON.stringify({
        handoffId: "h-1",
        fromAgentName: "Claude Code",
        toAgentName: "Gemini CLI",
        mode: "compacted",
        messageCount: 14,
        estimatedTokens: 6400,
        summary: "Goal: ship handoff modal.",
      }),
    );
    expect(parsed).toEqual({
      handoffId: "h-1",
      fromAgentName: "Claude Code",
      toAgentName: "Gemini CLI",
      fromModel: null,
      toModel: null,
      mode: "compacted",
      messageCount: 14,
      estimatedTokens: 6400,
      summary: "Goal: ship handoff modal.",
    });
  });

  it("renders compacted mode and expands/collapses handoff summary", () => {
    const item: HandoffDividerPayload = {
      handoffId: "h-2",
      fromAgentName: "Claude Code",
      toAgentName: "Gemini CLI",
      mode: "compacted",
      messageCount: 42,
      estimatedTokens: 18500,
      summary: "Summary: refactored context transfer pipeline.",
    };

    render(<HandoffDivider item={item} />);

    const sep = screen.getByRole("separator");
    expect(sep).toHaveAttribute(
      "aria-label",
      "Switched to Gemini CLI • Compacted context",
    );
    expect(screen.getByText("Switched to Gemini CLI")).toBeInTheDocument();
    expect(screen.getByText("Compacted context")).toBeInTheDocument();
    expect(
      screen.queryByText("Summary: refactored context transfer pipeline."),
    ).not.toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: /Summary/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByText("Summary: refactored context transfer pipeline."),
    ).toBeInTheDocument();
    expect(screen.getByText("Claude Code")).toBeInTheDocument();
    expect(screen.getByText(/42 msgs/i)).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(
      screen.queryByText("Summary: refactored context transfer pipeline."),
    ).not.toBeInTheDocument();
  });

  it("renders recent, full, fresh, and same-ACP model switch modes accurately", () => {
    const { rerender } = render(
      <HandoffDivider
        item={{
          handoffId: "h-recent",
          fromAgentName: "Claude Code",
          toAgentName: "Codex",
          mode: "recent",
          messageCount: 12,
          estimatedTokens: 4200,
        }}
      />,
    );
    expect(screen.getByText("Switched to Codex")).toBeInTheDocument();
    expect(screen.getByText("Recent context")).toBeInTheDocument();

    rerender(
      <HandoffDivider
        item={{
          handoffId: "h-full",
          fromAgentName: "Claude Code",
          toAgentName: "Gemini CLI",
          mode: "full",
          messageCount: 42,
          estimatedTokens: 21000,
        }}
      />,
    );
    expect(screen.getByText("Full context (42 msgs)")).toBeInTheDocument();

    rerender(
      <HandoffDivider
        item={{
          handoffId: "h-fresh",
          fromAgentName: "Claude Code",
          toAgentName: "Antigravity",
          fromModel: "claude-sonnet-4",
          toModel: "gemini-4-neon",
          mode: "fresh",
          messageCount: 8,
          estimatedTokens: 1200,
        }}
      />,
    );
    expect(screen.getByText("Switched to Antigravity")).toBeInTheDocument();
    expect(screen.getByText("Fresh start")).toBeInTheDocument();

    // Same-ACP model switch uses toModel in headline
    rerender(
      <HandoffDivider
        item={{
          handoffId: "h-model",
          fromAgentName: "Antigravity",
          toAgentName: "Antigravity",
          fromModel: "gemini-4-neon",
          toModel: "claude-opus-5-5",
          mode: "compacted",
          messageCount: 10,
          estimatedTokens: 3200,
        }}
      />,
    );
    expect(screen.getByText("Switched to claude-opus-5-5")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Details/i }));
    expect(screen.getByText("gemini-4-neon")).toBeInTheDocument();
    expect(screen.getByText("claude-opus-5-5")).toBeInTheDocument();
  });
});
