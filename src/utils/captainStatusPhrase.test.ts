import { describe, expect, it } from "vitest";
import type { CaptainLiveState } from "../types";
import {
  CAPTAIN_DEEP_WORK_PHRASES,
  CAPTAIN_ROTATING_PHRASES,
  getCaptainWorkingPhrase,
} from "./captainStatusPhrase";

function makeLiveState(
  overrides: Partial<CaptainLiveState>,
): CaptainLiveState {
  return {
    sessionId: "cap-1",
    state: "thinking",
    summary: "Captain is planning...",
    activeChildCount: 0,
    activeTurnKind: "user",
    consecutiveWakeups: 0,
    loopGuardPaused: false,
    recentTraces: [],
    updatedAt: "2026-12-25T00:00:00Z",
    ...overrides,
  };
}

describe("getCaptainWorkingPhrase", () => {
  it("escalates by elapsed time and rotates phrases every 4s when summary is generic", () => {
    const generic = makeLiveState({ summary: "Captain is planning..." });

    // 0-4s initial beat
    expect(
      getCaptainWorkingPhrase({
        liveState: generic,
        elapsedMs: 1200,
        seed: 2,
      }),
    ).toBe("Captain is reading your request…");

    // 4-8s uses seeded rotating phrase
    expect(
      getCaptainWorkingPhrase({
        liveState: generic,
        elapsedMs: 4500,
        seed: 2,
      }),
    ).toBe(CAPTAIN_ROTATING_PHRASES[2]);

    // 8-12s advances to the next phrase
    expect(
      getCaptainWorkingPhrase({
        liveState: generic,
        elapsedMs: 8500,
        seed: 2,
      }),
    ).toBe(CAPTAIN_ROTATING_PHRASES[3]);

    // 13s+ escalates to reassuring deep-work copy
    expect(
      getCaptainWorkingPhrase({
        liveState: generic,
        elapsedMs: 14000,
        seed: 1,
      }),
    ).toBe(CAPTAIN_DEEP_WORK_PHRASES[1]);
  });

  it("prioritizes specific backend summaries and phase transitions", () => {
    expect(
      getCaptainWorkingPhrase({
        liveState: makeLiveState({
          state: "delegating",
          summary: "Spawning workstream for auth refactor",
        }),
        elapsedMs: 1000,
      }),
    ).toBe("Spawning workstream for auth refactor");

    expect(
      getCaptainWorkingPhrase({
        liveState: makeLiveState({
          state: "delegating",
          summary: "Captain is working…",
        }),
        elapsedMs: 1000,
      }),
    ).toBe("Dispatching sub-agents…");

    expect(
      getCaptainWorkingPhrase({
        liveState: makeLiveState({
          state: "waiting_on_children",
          summary: "",
          activeChildCount: 2,
        }),
        elapsedMs: 1000,
      }),
    ).toBe("Checking 2 active workstreams…");

    expect(
      getCaptainWorkingPhrase({
        liveState: makeLiveState({ summary: "Captain is planning..." }),
        displayedActivityPhase: "tool",
        elapsedMs: 6000,
      }),
    ).toBe("Scanning your repos & tools…");

    expect(
      getCaptainWorkingPhrase({
        liveState: makeLiveState({ summary: "Captain is planning..." }),
        displayedActivityPhase: "responding",
        elapsedMs: 6000,
      }),
    ).toBe("Drafting response…");
  });
});
