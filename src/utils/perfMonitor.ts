export type PerfEventKind = "ui-stall" | "long-task" | "slow-ipc" | "ipc-error";

export interface PerfEvent {
  ts: number;
  iso: string;
  kind: PerfEventKind;
  durationMs: number;
  label: string;
  context: string;
  detail?: string;
  inFlight?: string[];
}

export interface PerfMonitorOptions {
  maxEntries?: number;
  uiStallThresholdMs?: number;
  longTaskThresholdMs?: number;
  slowIpcThresholdMs?: number;
  logToConsole?: boolean;
}

interface InFlightCall {
  id: number;
  cmd: string;
  startedAt: number;
  hint?: string;
}

const DEFAULT_MAX_ENTRIES = 200;
const DEFAULT_UI_STALL_MS = 120;
const DEFAULT_LONG_TASK_MS = 100;
const DEFAULT_SLOW_IPC_MS = 150;

let maxEntries = DEFAULT_MAX_ENTRIES;
let uiStallThresholdMs = DEFAULT_UI_STALL_MS;
let longTaskThresholdMs = DEFAULT_LONG_TASK_MS;
let slowIpcThresholdMs = DEFAULT_SLOW_IPC_MS;
let logToConsole = true;

const events: PerfEvent[] = [];
const inFlightCalls = new Map<number, InFlightCall>();
let nextCallId = 1;
let currentContext = "app";
let monitorStopFn: (() => void) | null = null;

function nowMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

function summarizeArgs(args?: Record<string, unknown>): string | undefined {
  if (!args) return undefined;
  const parts: string[] = [];
  for (const key of ["sessionId", "projectId", "agentConnectionId", "id", "path", "query"]) {
    const val = args[key];
    if (typeof val === "string" && val.trim().length > 0) {
      const trimmed = val.trim();
      const short = trimmed.length > 28 ? `${trimmed.slice(0, 28)}…` : trimmed;
      parts.push(`${key}=${short}`);
    }
  }
  return parts.length > 0 ? parts.join(" ") : undefined;
}

function snapshotInFlight(refNow: number): string[] {
  const list: string[] = [];
  for (const call of inFlightCalls.values()) {
    const age = Math.max(0, Math.round(refNow - call.startedAt));
    list.push(call.hint ? `${call.cmd}(${call.hint}) ${age}ms` : `${call.cmd} ${age}ms`);
  }
  return list;
}

function pushEvent(event: PerfEvent): void {
  events.push(event);
  if (events.length > maxEntries) {
    events.splice(0, events.length - maxEntries);
  }
  if (logToConsole && typeof console !== "undefined" && typeof console.warn === "function") {
    const inFlightStr =
      event.inFlight && event.inFlight.length > 0
        ? ` | in-flight: ${event.inFlight.join(", ")}`
        : "";
    const detailStr = event.detail ? ` | ${event.detail}` : "";
    console.warn(
      `[helix-perf] ${event.kind} ${Math.round(event.durationMs)}ms (${event.label}) [${event.context}]${detailStr}${inFlightStr}`,
    );
  }
}

export function setPerfContext(context: string): void {
  currentContext = context.trim() || "app";
}

export function getPerfEvents(): PerfEvent[] {
  return [...events];
}

export function clearPerfEvents(): void {
  events.length = 0;
}

export function getInFlightIpc(): string[] {
  return snapshotInFlight(nowMs());
}

export function formatPerfLog(): string {
  if (events.length === 0) {
    return "No UI freezes or slow IPC calls recorded yet.";
  }
  return events
    .map((e) => {
      const time = e.iso.slice(11, 23);
      const dur = `${Math.round(e.durationMs)}ms`.padStart(6, " ");
      const detail = e.detail ? ` | ${e.detail}` : "";
      const inFlight =
        e.inFlight && e.inFlight.length > 0
          ? ` | in-flight: ${e.inFlight.join(", ")}`
          : "";
      return `${time} [${e.kind}] ${dur} ${e.label} (${e.context})${detail}${inFlight}`;
    })
    .join("\n");
}

export function beginIpcTrace(
  command: string,
  args?: Record<string, unknown>,
): { finish: (error?: unknown) => void } {
  const id = nextCallId++;
  const startedAt = nowMs();
  const hint = summarizeArgs(args);
  inFlightCalls.set(id, { id, cmd: command, startedAt, hint });

  let finished = false;
  return {
    finish: (error?: unknown) => {
      if (finished) return;
      finished = true;
      inFlightCalls.delete(id);
      const durationMs = Math.max(0, nowMs() - startedAt);
      if (error !== undefined) {
        const errMsg = error instanceof Error ? error.message : String(error);
        pushEvent({
          ts: Date.now(),
          iso: new Date().toISOString(),
          kind: "ipc-error",
          durationMs,
          label: command,
          context: currentContext,
          detail: hint ? `${hint} · ${errMsg}` : errMsg,
        });
      } else if (durationMs >= slowIpcThresholdMs) {
        pushEvent({
          ts: Date.now(),
          iso: new Date().toISOString(),
          kind: "slow-ipc",
          durationMs,
          label: command,
          context: currentContext,
          detail: hint,
        });
      }
    },
  };
}

export function recordUiStall(
  durationMs: number,
  label = "raf-gap",
  kind: "ui-stall" | "long-task" = "ui-stall",
): void {
  const refNow = nowMs();
  pushEvent({
    ts: Date.now(),
    iso: new Date().toISOString(),
    kind,
    durationMs,
    label,
    context: currentContext,
    inFlight: snapshotInFlight(refNow),
  });
}

export function startPerfMonitor(options?: PerfMonitorOptions): () => void {
  if (monitorStopFn) return monitorStopFn;

  if (options?.maxEntries !== undefined) maxEntries = options.maxEntries;
  if (options?.uiStallThresholdMs !== undefined) {
    uiStallThresholdMs = options.uiStallThresholdMs;
  }
  if (options?.longTaskThresholdMs !== undefined) {
    longTaskThresholdMs = options.longTaskThresholdMs;
  }
  if (options?.slowIpcThresholdMs !== undefined) {
    slowIpcThresholdMs = options.slowIpcThresholdMs;
  }
  if (options?.logToConsole !== undefined) {
    logToConsole = options.logToConsole;
  }

  let stopped = false;
  let rafId: number | null = null;
  let lastFrameAt = nowMs();
  let observer: PerformanceObserver | null = null;

  const resetFrameClock = () => {
    lastFrameAt = nowMs();
  };

  const onVisibilityChange = () => {
    resetFrameClock();
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
    const tick = (frameTime: number) => {
      if (stopped) return;
      const hidden =
        typeof document !== "undefined" && document.visibilityState === "hidden";
      if (!hidden) {
        const gap = frameTime - lastFrameAt;
        if (gap >= uiStallThresholdMs) {
          recordUiStall(gap, "main-thread-stall", "ui-stall");
        }
      }
      lastFrameAt = frameTime;
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
  }

  if (
    typeof PerformanceObserver !== "undefined" &&
    Array.isArray(PerformanceObserver.supportedEntryTypes) &&
    PerformanceObserver.supportedEntryTypes.includes("longtask")
  ) {
    try {
      observer = new PerformanceObserver((list) => {
        if (stopped) return;
        for (const entry of list.getEntries()) {
          if (entry.duration >= longTaskThresholdMs) {
            recordUiStall(entry.duration, entry.name || "longtask", "long-task");
          }
        }
      });
      observer.observe({ entryTypes: ["longtask"] });
    } catch {
      observer = null;
    }
  }

  if (typeof window !== "undefined") {
    (window as unknown as Record<string, unknown>).__helixPerf = {
      get: getPerfEvents,
      format: formatPerfLog,
      clear: clearPerfEvents,
      inFlight: getInFlightIpc,
    };
  }

  monitorStopFn = () => {
    stopped = true;
    if (rafId !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
    monitorStopFn = null;
  };

  return monitorStopFn;
}
