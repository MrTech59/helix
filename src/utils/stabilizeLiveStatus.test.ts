import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_STATUS_HOLD_MS,
  useStabilizedActivityPhase,
  useStabilizedLiveActive,
  type LiveActivityDisplayPhase,
} from "./stabilizeLiveStatus";

describe("stabilizeLiveStatus", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("useStabilizedLiveActive", () => {
    it("escalates immediately on rising edge and holds through brief gaps while live", () => {
      const { result, rerender } = renderHook(
        ({ rawActive, isLive }) => useStabilizedLiveActive(rawActive, isLive),
        { initialProps: { rawActive: false, isLive: true } },
      );

      expect(result.current).toBe(false);

      // Rising edge is immediate
      rerender({ rawActive: true, isLive: true });
      expect(result.current).toBe(true);

      // Tool finishes -> holds active during the cooldown window
      rerender({ rawActive: false, isLive: true });
      expect(result.current).toBe(true);

      // Another tool starts 200ms later -> timer cancelled, never flickered
      act(() => {
        vi.advanceTimersByTime(200);
      });
      rerender({ rawActive: true, isLive: true });
      expect(result.current).toBe(true);

      // Tool finishes and no new tool starts -> settles after holdMs
      rerender({ rawActive: false, isLive: true });
      expect(result.current).toBe(true);

      act(() => {
        vi.advanceTimersByTime(DEFAULT_STATUS_HOLD_MS - 1);
      });
      expect(result.current).toBe(true);

      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(result.current).toBe(false);
    });

    it("settles immediately when isLive becomes false", () => {
      const { result, rerender } = renderHook(
        ({ rawActive, isLive }) => useStabilizedLiveActive(rawActive, isLive),
        { initialProps: { rawActive: true, isLive: true } },
      );

      expect(result.current).toBe(true);

      // Turn finishes -> immediately false without waiting for holdMs
      rerender({ rawActive: false, isLive: false });
      expect(result.current).toBe(false);
    });
  });

  describe("useStabilizedActivityPhase", () => {
    it("escalates immediately from working and holds through rapid tool gaps", () => {
      const { result, rerender } = renderHook(
        ({
          rawPhase,
          isLoading,
        }: {
          rawPhase: LiveActivityDisplayPhase;
          isLoading: boolean;
        }) => useStabilizedActivityPhase(rawPhase, isLoading),
        { initialProps: { rawPhase: "working", isLoading: true } },
      );

      expect(result.current).toBe("working");

      // Entering thinking from working is immediate
      rerender({ rawPhase: "thinking", isLoading: true });
      expect(result.current).toBe("thinking");

      // Entering tool from thinking is immediate
      rerender({ rawPhase: "tool", isLoading: true });
      expect(result.current).toBe("tool");

      // Tool completes -> holds "tool" instead of flashing "working"
      rerender({ rawPhase: "working", isLoading: true });
      expect(result.current).toBe("tool");

      // Next tool starts 100ms later -> stays "tool" with zero flicker
      act(() => {
        vi.advanceTimersByTime(100);
      });
      rerender({ rawPhase: "tool", isLoading: true });
      expect(result.current).toBe("tool");

      // Tool completes and stays idle past holdMs -> transitions cleanly to "working"
      rerender({ rawPhase: "working", isLoading: true });
      act(() => {
        vi.advanceTimersByTime(DEFAULT_STATUS_HOLD_MS);
      });
      expect(result.current).toBe("working");

      // Entering responding from working is immediate
      rerender({ rawPhase: "responding", isLoading: true });
      expect(result.current).toBe("responding");
    });

    it("rate-limits rapid oscillation between concrete phases", () => {
      const { result, rerender } = renderHook(
        ({
          rawPhase,
          isLoading,
        }: {
          rawPhase: LiveActivityDisplayPhase;
          isLoading: boolean;
        }) => useStabilizedActivityPhase(rawPhase, isLoading),
        { initialProps: { rawPhase: "working", isLoading: true } },
      );

      rerender({ rawPhase: "tool", isLoading: true });
      expect(result.current).toBe("tool");

      // Immediate switch to responding within holdMs is rate-limited
      rerender({ rawPhase: "responding", isLoading: true });
      expect(result.current).toBe("tool");

      act(() => {
        vi.advanceTimersByTime(DEFAULT_STATUS_HOLD_MS);
      });
      expect(result.current).toBe("responding");
    });
  });
});
