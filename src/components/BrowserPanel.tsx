import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Globe,
  LogIn,
  PowerOff,
  RotateCw,
} from "lucide-react";
import {
  browserBack,
  browserClickAt,
  browserClose,
  browserForward,
  browserManualLogin,
  browserOpen,
  browserReload,
  browserScreenshot,
  browserScroll,
  browserSendKey,
} from "../api";
import type { BrowserState } from "../types";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface BrowserPanelProps {
  state: BrowserState;
  onStateChange: (next: BrowserState) => void;
}

export default function BrowserPanel({
  state,
  onStateChange,
}: BrowserPanelProps) {
  const [urlInput, setUrlInput] = useState(state.url || "https://");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const scrollBusyRef = useRef(false);
  const keyQueueRef = useRef<Array<{ key: string; text?: string }>>([]);
  const keyFlushingRef = useRef(false);

  const flushKeyQueue = async () => {
    if (keyFlushingRef.current) return;
    keyFlushingRef.current = true;
    try {
      while (keyQueueRef.current.length > 0) {
        const first = keyQueueRef.current.shift()!;
        if (first.text) {
          let merged = first.text;
          while (
            keyQueueRef.current.length > 0 &&
            keyQueueRef.current[0].text
          ) {
            merged += keyQueueRef.current.shift()!.text!;
          }
          const next = await browserSendKey(merged, merged);
          onStateChange(next);
        } else {
          const next = await browserSendKey(first.key);
          onStateChange(next);
        }
      }
    } catch (err) {
      setError(String(err));
    } finally {
      keyFlushingRef.current = false;
    }
  };

  useEffect(() => {
    if (state.url) {
      setUrlInput(state.url);
    }
  }, [state.url]);

  const runAction = async (fn: () => Promise<BrowserState>) => {
    setIsBusy(true);
    setError(null);
    try {
      const next = await fn();
      onStateChange(next);
    } catch (err) {
      setError(String(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleNavigate = (e: React.FormEvent) => {
    e.preventDefault();
    let target = urlInput.trim();
    if (!target) return;
    if (!/^https?:\/\//i.test(target)) {
      target = `https://${target}`;
    }
    void runAction(() => browserOpen(target));
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-neutral-950 text-neutral-100">
      <div className="p-2 border-b border-neutral-800 space-y-1.5">
        <form onSubmit={handleNavigate} className="flex items-center gap-1">
          <Globe className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
          <Input
            aria-label="Browser URL"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://example.com"
            className="h-7 text-xs bg-neutral-900 border-neutral-700 text-neutral-100 flex-1"
          />
          <Button type="submit" size="xs" disabled={isBusy}>
            Go
          </Button>
        </form>

        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Browser back"
              title="Back"
              disabled={isBusy}
              onClick={() => void runAction(browserBack)}
              className="h-6 w-6 text-neutral-300 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Browser forward"
              title="Forward"
              disabled={isBusy}
              onClick={() => void runAction(browserForward)}
              className="h-6 w-6 text-neutral-300 hover:text-white"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Browser reload"
              title="Reload"
              disabled={isBusy}
              onClick={() => void runAction(browserReload)}
              className="h-6 w-6 text-neutral-300 hover:text-white"
            >
              <RotateCw className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Browser screenshot"
              title="Capture screenshot"
              disabled={isBusy}
              onClick={() => void runAction(browserScreenshot)}
              className="h-6 w-6 text-neutral-300 hover:text-white"
            >
              <Camera className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Browser scroll up"
              title="Scroll page up"
              disabled={isBusy || !state.isOpen}
              onClick={() => void runAction(() => browserScroll("up", 350))}
              className="h-6 w-6 text-neutral-300 hover:text-white"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Browser scroll down"
              title="Scroll page down"
              disabled={isBusy || !state.isOpen}
              onClick={() => void runAction(() => browserScroll("down", 350))}
              className="h-6 w-6 text-neutral-300 hover:text-white"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="xs"
              aria-label="Manual browser sign in"
              title="Open real Chrome/Edge window on Helix profile to sign in (saves cookies)"
              disabled={isBusy}
              onClick={() => {
                const rawTarget = (state.url || urlInput).trim();
                const target =
                  rawTarget && rawTarget !== "https://" ? rawTarget : undefined;
                setError(null);
                void browserManualLogin(target)
                  .then((msg) => {
                    setInfoMessage(msg);
                    onStateChange({ ...state, isOpen: false });
                  })
                  .catch((err) => setError(String(err)));
              }}
              className="h-6 text-[11px] border-neutral-700 bg-neutral-900 text-neutral-200 hover:bg-neutral-800"
            >
              <LogIn className="h-3 w-3" />
              Sign in
            </Button>
            {state.isOpen && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close browser"
                title="Close browser session"
                onClick={() => {
                  void browserClose()
                    .then(() =>
                      onStateChange({ ...state, isOpen: false }),
                    )
                    .catch((err) => setError(String(err)));
                }}
                className="h-6 w-6 text-neutral-400 hover:text-red-400"
              >
                <PowerOff className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="px-2.5 py-1.5 bg-red-950/60 border-b border-red-900 text-red-200 text-[11px]">
          {error}
        </div>
      )}

      {infoMessage && (
        <div className="px-2.5 py-1.5 bg-sky-950/60 border-b border-sky-900 text-sky-200 text-[11px] flex items-start justify-between gap-2">
          <span>{infoMessage}</span>
          <button
            type="button"
            onClick={() => setInfoMessage(null)}
            className="text-sky-300 hover:text-white shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      <div className="flex-1 overflow-auto p-2.5 space-y-2">
        {state.title && (
          <div className="text-[11px] text-neutral-400 truncate">
            {state.title}
          </div>
        )}
        {state.screenshotBase64 ? (
          <div className="space-y-1.5">
            <div
              data-testid="browser-viewport"
              tabIndex={0}
              onClick={(e) => {
                if (!state.isOpen || isBusy) return;
                e.currentTarget.focus();
                const img = e.currentTarget.querySelector("img");
                const rect = (img ?? e.currentTarget).getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return;
                const xRatio = Math.min(
                  1,
                  Math.max(0, (e.clientX - rect.left) / rect.width),
                );
                const yRatio = Math.min(
                  1,
                  Math.max(0, (e.clientY - rect.top) / rect.height),
                );
                void browserClickAt(xRatio, yRatio)
                  .then((next) => onStateChange(next))
                  .catch((err) => setError(String(err)));
              }}
              onKeyDown={(e) => {
                if (!state.isOpen) return;
                const controlKeys = new Set([
                  "Enter",
                  "Backspace",
                  "Tab",
                  "Escape",
                  "Delete",
                  "ArrowUp",
                  "ArrowDown",
                  "ArrowLeft",
                  "ArrowRight",
                ]);
                const isPrintable =
                  e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
                if (!isPrintable && !controlKeys.has(e.key)) return;
                e.preventDefault();
                keyQueueRef.current.push({
                  key: e.key,
                  text: isPrintable ? e.key : undefined,
                });
                void flushKeyQueue();
              }}
              onWheel={(e) => {
                if (!state.isOpen || scrollBusyRef.current) return;
                e.preventDefault();
                const dir = e.deltaY >= 0 ? "down" : "up";
                const amount = Math.min(
                  800,
                  Math.max(150, Math.abs(Math.round(e.deltaY)) * 2),
                );
                scrollBusyRef.current = true;
                void browserScroll(dir, amount)
                  .then((next) => onStateChange(next))
                  .catch((err) => setError(String(err)))
                  .finally(() => {
                    scrollBusyRef.current = false;
                  });
              }}
              className="relative w-full overflow-hidden rounded border border-neutral-800 bg-black cursor-pointer focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <img
                src={`data:image/png;base64,${state.screenshotBase64}`}
                alt={state.title || state.url || "Browser viewport"}
                className="w-full block object-contain select-none"
                draggable={false}
              />
              {state.cursor &&
                state.cursor.viewportWidth > 0 &&
                state.cursor.viewportHeight > 0 && (
                  <div
                    data-testid="browser-agent-cursor"
                    style={{
                      left: `${(state.cursor.x / state.cursor.viewportWidth) * 100}%`,
                      top: `${(state.cursor.y / state.cursor.viewportHeight) * 100}%`,
                    }}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1.5 transition-all duration-150"
                  >
                    <span className="h-3.5 w-3.5 rounded-full bg-blue-500 border-2 border-white shadow-[0_0_0_4px_rgba(59,130,246,0.35)] animate-pulse" />
                    <span className="px-1.5 py-0.5 rounded bg-neutral-900/90 text-white text-[10px] font-semibold border border-blue-500/70 whitespace-nowrap shadow">
                      {state.cursor.label}
                    </span>
                  </div>
                )}
            </div>
            <p className="text-[10px] text-neutral-500">
              Click to interact, scroll to pan, type into focused fields. Cookies &amp; logins persist across restarts.
            </p>
          </div>
        ) : (
          <div className="rounded border border-dashed border-neutral-800 p-6 text-center text-xs text-neutral-500">
            No page loaded yet. Enter a URL above or ask an agent to open a
            webpage.
          </div>
        )}

        {state.logs.length > 0 && (
          <details className="rounded border border-neutral-800 bg-neutral-900/50 p-2 text-[11px]">
            <summary className="cursor-pointer text-neutral-300 font-medium">
              Action Log ({state.logs.length})
            </summary>
            <div className="mt-1.5 space-y-1 max-h-40 overflow-auto font-mono">
              {state.logs.map((log, idx) => (
                <div key={idx} className="text-neutral-400 truncate">
                  <span className="text-neutral-500">{log.timestamp}</span>{" "}
                  <span className="text-sky-400">[{log.action}]</span>{" "}
                  <span>{log.detail}</span>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
