import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  beginIpcTrace,
  clearPerfEvents,
  formatPerfLog,
  getInFlightIpc,
  getPerfEvents,
  recordUiStall,
  setPerfContext,
  startPerfMonitor,
} from "./perfMonitor";

describe("perfMonitor", () => {
  let stopMonitor: (() => void) | null = null;

  beforeEach(() => {
    clearPerfEvents();
    setPerfContext("chat:s1 (Test Chat)");
    stopMonitor = startPerfMonitor({
      slowIpcThresholdMs: 50,
      uiStallThresholdMs: 100,
      logToConsole: false,
    });
  });

  afterEach(() => {
    stopMonitor?.();
    stopMonitor = null;
    clearPerfEvents();
    vi.restoreAllMocks();
  });

  it("records slow IPC calls and skips fast ones", () => {
    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);

    const fast = beginIpcTrace("list_projects");
    now += 10;
    fast.finish();
    expect(getPerfEvents()).toHaveLength(0);

    const slow = beginIpcTrace("connect_acp_session", { sessionId: "s1" });
    expect(getInFlightIpc()).toHaveLength(1);
    now += 320;
    slow.finish();
    expect(getInFlightIpc()).toHaveLength(0);

    const events = getPerfEvents();
    expect(events).toHaveLength(1);
    expect(events[0].kind).toBe("slow-ipc");
    expect(events[0].label).toBe("connect_acp_session");
    expect(events[0].durationMs).toBe(320);
    expect(events[0].detail).toContain("sessionId=s1");
  });

  it("records UI stalls with currently in-flight IPC calls and formats log", () => {
    let now = 2000;
    vi.spyOn(performance, "now").mockImplementation(() => now);

    const inFlight = beginIpcTrace("connect_acp_session", { sessionId: "s1" });
    now += 250;
    recordUiStall(480, "main-thread-stall", "ui-stall");
    inFlight.finish();

    const events = getPerfEvents();
    const stall = events.find((e) => e.kind === "ui-stall");
    expect(stall).toBeDefined();
    expect(stall?.inFlight?.[0]).toContain("connect_acp_session");

    const formatted = formatPerfLog();
    expect(formatted).toContain("[ui-stall]");
    expect(formatted).toContain("connect_acp_session");
    expect(formatted).toContain("chat:s1 (Test Chat)");
  });

  it("records IPC errors", () => {
    const trace = beginIpcTrace("send_prompt", { sessionId: "s1" });
    trace.finish(new Error("boom"));

    const events = getPerfEvents();
    expect(events).toHaveLength(1);
    expect(events[0].kind).toBe("ipc-error");
    expect(events[0].detail).toContain("boom");
  });
});
