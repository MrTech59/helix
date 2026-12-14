import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import AppTooltipLayer from "./AppTooltipLayer";

describe("AppTooltipLayer", () => {
  it("replaces native title attributes with unified dark tooltips on hover and restores title on leave", () => {
    vi.useFakeTimers();
    try {
      render(
        <div>
          <AppTooltipLayer />
          <span title="Response time: 7.5s">7.5s</span>
        </div>,
      );

      const trigger = screen.getByText("7.5s");
      vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({
        left: 100,
        right: 140,
        top: 100,
        bottom: 120,
        width: 40,
        height: 20,
        x: 100,
        y: 100,
        toJSON: () => {},
      });

      fireEvent.mouseOver(trigger);
      // Native title is immediately suppressed so the OS white tooltip never appears
      expect(trigger).not.toHaveAttribute("title");

      act(() => {
        vi.advanceTimersByTime(160);
      });

      const tooltip = screen.getByRole("tooltip");
      expect(tooltip).toHaveTextContent("Response time: 7.5s");
      expect(tooltip.className).toContain("bg-zinc-900");
      expect(tooltip.className).toContain("border-zinc-700");

      fireEvent.mouseOut(trigger);
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      expect(trigger).toHaveAttribute("title", "Response time: 7.5s");
    } finally {
      vi.useRealTimers();
    }
  });
});
