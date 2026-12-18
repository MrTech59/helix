import { useEffect, useState } from "react";

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface AnimatedPresenceState {
  /** Whether the element should remain mounted in the DOM. */
  shouldRender: boolean;
  /** Whether the element is in its visible (open) animation state. */
  isVisible: boolean;
}

/**
 * Coordinates mount -> enter transition -> exit transition -> unmount
 * so collapsible side panels and drawers animate smoothly in both directions.
 */
export function useAnimatedPresence(
  open: boolean,
  durationMs = 200,
): AnimatedPresenceState {
  const [shouldRender, setShouldRender] = useState(open);
  const [isVisible, setIsVisible] = useState(open);

  useEffect(() => {
    if (open) {
      setShouldRender(true);
      if (prefersReducedMotion()) {
        setIsVisible(true);
        return;
      }
      let raf2: number | null = null;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setIsVisible(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        if (raf2 !== null) window.cancelAnimationFrame(raf2);
      };
    }

    setIsVisible(false);
    if (prefersReducedMotion() || durationMs <= 0) {
      setShouldRender(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShouldRender(false);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [open, durationMs]);

  return { shouldRender, isVisible };
}
