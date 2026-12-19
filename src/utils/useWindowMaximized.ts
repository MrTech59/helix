import { useCallback, useEffect, useState } from "react";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * Tracks whether the current Tauri window is maximized.
 * Syncs on mount, on Tauri `onResized` events, and on DOM `resize` events,
 * and returns a `syncMaximized` helper for callers to refresh state after
 * invoking `toggleMaximize()`.
 */
export function useWindowMaximized(enabled: boolean) {
  const [isMaximized, setIsMaximized] = useState(false);

  const syncMaximized = useCallback(async () => {
    if (!enabled) return;
    try {
      const win = getCurrentWindow();
      if (typeof win.isMaximized === "function") {
        const maximized = await win.isMaximized();
        setIsMaximized(maximized);
      }
    } catch {
      // ignore in non-Tauri / test environments
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setIsMaximized(false);
      return;
    }

    let disposed = false;
    let unlistenResized: UnlistenFn | null = null;

    const refresh = async () => {
      try {
        const win = getCurrentWindow();
        if (typeof win.isMaximized === "function") {
          const maximized = await win.isMaximized();
          if (!disposed) {
            setIsMaximized(maximized);
          }
        }
      } catch {
        // ignore in non-Tauri / test environments
      }
    };

    void refresh();

    const onDomResize = () => {
      void refresh();
    };
    window.addEventListener("resize", onDomResize);

    const register = async () => {
      try {
        const win = getCurrentWindow();
        if (typeof win.onResized === "function") {
          const unlisten = await win.onResized(() => {
            void refresh();
          });
          if (disposed) {
            unlisten();
          } else {
            unlistenResized = unlisten;
          }
        }
      } catch {
        // ignore in non-Tauri / test environments
      }
    };
    void register();

    return () => {
      disposed = true;
      window.removeEventListener("resize", onDomResize);
      if (unlistenResized) {
        unlistenResized();
      }
    };
  }, [enabled]);

  return { isMaximized, syncMaximized };
}
