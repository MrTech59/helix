import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAnimatedPresence } from "./useAnimatedPresence";

describe("useAnimatedPresence", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("starts mounted and visible when initially open", () => {
    const { result } = renderHook(() => useAnimatedPresence(true, 200));
    expect(result.current.shouldRender).toBe(true);
    expect(result.current.isVisible).toBe(true);
  });

  it("mounts then becomes visible on open, and hides then unmounts after duration on close", () => {
    vi.useFakeTimers();
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    const { result, rerender } = renderHook(
      ({ open }) => useAnimatedPresence(open, 200),
      { initialProps: { open: false } },
    );
    expect(result.current).toEqual({ shouldRender: false, isVisible: false });

    // Opening mounts immediately, then transitions to visible after animation frames
    rerender({ open: true });
    expect(result.current.shouldRender).toBe(true);
    expect(result.current.isVisible).toBe(false);

    act(() => {
      while (rafQueue.length > 0) {
        rafQueue.shift()!(performance.now());
      }
    });
    expect(result.current).toEqual({ shouldRender: true, isVisible: true });

    // Closing flips isVisible immediately and unmounts after durationMs
    rerender({ open: false });
    expect(result.current).toEqual({ shouldRender: true, isVisible: false });

    act(() => {
      vi.advanceTimersByTime(199);
    });
    expect(result.current.shouldRender).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toEqual({ shouldRender: false, isVisible: false });
  });

  it("skips exit delay when prefers-reduced-motion is enabled", () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation(
        (query: string) =>
          ({
            matches: query === "(prefers-reduced-motion: reduce)",
            media: query,
            onchange: null,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
          }) as unknown as MediaQueryList,
      ),
    });

    try {
      const { result, rerender } = renderHook(
        ({ open }) => useAnimatedPresence(open, 200),
        { initialProps: { open: true } },
      );
      expect(result.current).toEqual({ shouldRender: true, isVisible: true });

      rerender({ open: false });
      expect(result.current).toEqual({ shouldRender: false, isVisible: false });
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      });
    }
  });
});
