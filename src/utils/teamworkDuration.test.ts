import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeTeamworkRunDuration,
  computeTeamworkStageDuration,
  computeTeamworkTaskDuration,
  needsTeamworkLiveTick,
  useLiveNow,
  useTeamworkDurationClock,
} from "./teamworkDuration";

describe("teamworkDuration utilities", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe("computeTeamworkRunDuration", () => {
    it("computes live elapsed duration from started_at for active runs", () => {
      const now = Date.parse("2026-12-24T00:02:05Z");
      const res = computeTeamworkRunDuration(
        {
          status: "running",
          started_at: "2026-12-24T00:01:00Z",
          completed_at: null,
          created_at: "2026-12-24T00:00:30Z",
          updated_at: "2026-12-24T00:01:10Z",
        },
        now,
      );
      expect(res).toEqual({
        ms: 65_000,
        isLive: true,
        formatted: "1m 05s",
      });
    });

    it("falls back to created_at when started_at is null (legacy rows)", () => {
      const now = Date.parse("2026-12-24T00:00:42Z");
      const res = computeTeamworkRunDuration(
        {
          status: "planning",
          started_at: null,
          completed_at: null,
          created_at: "2026-12-24T00:00:00Z",
          updated_at: "2026-12-24T00:00:10Z",
        },
        now,
      );
      expect(res).toEqual({
        ms: 42_000,
        isLive: true,
        formatted: "42s",
      });
    });

    it("computes frozen duration from started_at to completed_at for terminal runs", () => {
      const now = Date.parse("2026-12-24T01:00:00Z");
      const res = computeTeamworkRunDuration(
        {
          status: "completed",
          started_at: "2026-12-24T00:00:00Z",
          completed_at: "2026-12-24T00:00:04.500Z",
          created_at: "2026-12-24T00:00:00Z",
          updated_at: "2026-12-24T00:00:05Z",
        },
        now,
      );
      expect(res).toEqual({
        ms: 4_500,
        isLive: false,
        formatted: "4.5s",
      });
    });

    it("freezes paused and legacy terminal runs at updated_at when completed_at is missing", () => {
      const now = Date.parse("2026-12-24T01:00:00Z");
      const paused = computeTeamworkRunDuration(
        {
          status: "paused",
          started_at: "2026-12-24T00:00:00Z",
          completed_at: null,
          created_at: "2026-12-24T00:00:00Z",
          updated_at: "2026-12-24T00:00:30Z",
        },
        now,
      );
      expect(paused).toEqual({
        ms: 30_000,
        isLive: false,
        formatted: "30s",
      });

      const legacyCompleted = computeTeamworkRunDuration(
        {
          status: "completed",
          started_at: null,
          completed_at: null,
          created_at: "2026-12-24T00:00:00Z",
          updated_at: "2026-12-24T00:01:15Z",
        },
        now,
      );
      expect(legacyCompleted).toEqual({
        ms: 75_000,
        isLive: false,
        formatted: "1m 15s",
      });
    });

    it("returns null when timestamps are missing/invalid and clamps negative skew to 0", () => {
      expect(
        computeTeamworkRunDuration({
          status: "running",
          started_at: null,
          completed_at: null,
          created_at: "",
          updated_at: "",
        }),
      ).toBeNull();

      const skewed = computeTeamworkRunDuration(
        {
          status: "running",
          started_at: "2026-12-24T00:01:00Z",
          completed_at: null,
          created_at: "2026-12-24T00:01:00Z",
          updated_at: "2026-12-24T00:01:00Z",
        },
        Date.parse("2026-12-24T00:00:55Z"),
      );
      expect(skewed).toEqual({
        ms: 0,
        isLive: true,
        formatted: "0s",
      });
    });

    it("formats multi-hour durations cleanly for both live and frozen runs", () => {
      const now = Date.parse("2026-12-24T01:05:09Z");
      expect(
        computeTeamworkRunDuration(
          {
            status: "running",
            started_at: "2026-12-24T00:00:00Z",
            completed_at: null,
            created_at: "2026-12-24T00:00:00Z",
            updated_at: "2026-12-24T00:00:00Z",
          },
          now,
        ),
      ).toEqual({
        ms: 3_909_000,
        isLive: true,
        formatted: "1h 05m 09s",
      });

      expect(
        computeTeamworkRunDuration(
          {
            status: "completed",
            started_at: "2026-12-24T00:00:00Z",
            completed_at: "2026-12-24T02:00:05Z",
            created_at: "2026-12-24T00:00:00Z",
            updated_at: "2026-12-24T02:00:05Z",
          },
          now,
        ),
      ).toEqual({
        ms: 7_205_000,
        isLive: false,
        formatted: "2h 00m 05s",
      });
    });
  });

  describe("computeTeamworkTaskDuration", () => {
    it("returns null for pending, skipped, or legacy tasks without started_at", () => {
      expect(
        computeTeamworkTaskDuration({
          status: "pending",
          started_at: null,
          completed_at: null,
          updated_at: "2026-12-24T00:00:10Z",
        }),
      ).toBeNull();

      expect(
        computeTeamworkTaskDuration({
          status: "skipped",
          started_at: null,
          completed_at: "2026-12-24T00:00:10Z",
          updated_at: "2026-12-24T00:00:10Z",
        }),
      ).toBeNull();
    });

    it("computes live duration for in_progress and rework tasks", () => {
      const now = Date.parse("2026-12-24T00:00:25Z");
      expect(
        computeTeamworkTaskDuration(
          {
            status: "in_progress",
            started_at: "2026-12-24T00:00:10Z",
            completed_at: null,
            updated_at: "2026-12-24T00:00:10Z",
          },
          now,
        ),
      ).toEqual({
        ms: 15_000,
        isLive: true,
        formatted: "15s",
      });

      expect(
        computeTeamworkTaskDuration(
          {
            status: "rework",
            started_at: "2026-12-24T00:00:05Z",
            completed_at: null,
            updated_at: "2026-12-24T00:00:20Z",
          },
          now,
        ),
      ).toEqual({
        ms: 20_000,
        isLive: true,
        formatted: "20s",
      });
    });

    it("computes frozen duration for completed and failed tasks", () => {
      const now = Date.parse("2026-12-24T01:00:00Z");
      expect(
        computeTeamworkTaskDuration(
          {
            status: "completed",
            started_at: "2026-12-24T00:00:00Z",
            completed_at: "2026-12-24T00:00:03.200Z",
            updated_at: "2026-12-24T00:00:04Z",
          },
          now,
        ),
      ).toEqual({
        ms: 3_200,
        isLive: false,
        formatted: "3.2s",
      });
    });
  });

  describe("computeTeamworkStageDuration", () => {
    it("returns null when no task in the stage has started", () => {
      expect(
        computeTeamworkStageDuration([
          {
            status: "pending",
            started_at: null,
            completed_at: null,
            updated_at: "",
          },
        ]),
      ).toBeNull();
    });

    it("spans earliest started_at to latest completed_at for a completed parallel stage", () => {
      const res = computeTeamworkStageDuration(
        [
          {
            status: "completed",
            started_at: "2026-12-24T00:01:10Z",
            completed_at: "2026-12-24T00:02:00Z",
            updated_at: "2026-12-24T00:02:00Z",
          },
          {
            status: "completed",
            started_at: "2026-12-24T00:01:00Z",
            completed_at: "2026-12-24T00:02:30Z",
            updated_at: "2026-12-24T00:02:30Z",
          },
        ],
        Date.parse("2026-12-24T00:10:00Z"),
      );
      expect(res).toEqual({
        ms: 90_000,
        isLive: false,
        formatted: "1m 30s",
      });
    });

    it("ticks live from earliest started_at to now when any task in the parallel stage is active", () => {
      const now = Date.parse("2026-12-24T00:02:15Z");
      const res = computeTeamworkStageDuration(
        [
          {
            status: "completed",
            started_at: "2026-12-24T00:01:00Z",
            completed_at: "2026-12-24T00:01:40Z",
            updated_at: "2026-12-24T00:01:40Z",
          },
          {
            status: "in_progress",
            started_at: "2026-12-24T00:01:05Z",
            completed_at: null,
            updated_at: "2026-12-24T00:01:05Z",
          },
        ],
        now,
      );
      expect(res).toEqual({
        ms: 75_000,
        isLive: true,
        formatted: "1m 15s",
      });
    });

    it("freezes rework tasks and stages when parent run is paused or terminal", () => {
      const now = Date.parse("2026-12-24T01:00:00Z");
      const reworkTask = {
        status: "rework",
        started_at: "2026-12-24T00:01:00Z",
        completed_at: null,
        updated_at: "2026-12-24T00:01:45Z",
      };
      const pausedRun = {
        status: "paused",
        started_at: "2026-12-24T00:00:00Z",
        completed_at: null,
        created_at: "2026-12-24T00:00:00Z",
      };
      const cancelledRun = {
        status: "cancelled",
        started_at: "2026-12-24T00:00:00Z",
        completed_at: "2026-12-24T00:02:00Z",
        created_at: "2026-12-24T00:00:00Z",
      };

      expect(needsTeamworkLiveTick(pausedRun, [reworkTask])).toBe(false);
      expect(needsTeamworkLiveTick(cancelledRun, [reworkTask])).toBe(false);

      expect(
        computeTeamworkTaskDuration(reworkTask, now, { runActive: false }),
      ).toEqual({
        ms: 45_000,
        isLive: false,
        formatted: "45s",
      });

      expect(
        computeTeamworkStageDuration(
          [
            {
              status: "completed",
              started_at: "2026-12-24T00:00:30Z",
              completed_at: "2026-12-24T00:01:10Z",
              updated_at: "2026-12-24T00:01:10Z",
            },
            reworkTask,
          ],
          now,
          { runActive: false },
        ),
      ).toEqual({
        ms: 75_000,
        isLive: false,
        formatted: "1m 15s",
      });
    });
  });

  describe("useLiveNow and useTeamworkDurationClock", () => {
    it("ticks every second while active and avoids re-renders when inactive/terminal", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-24T00:00:00Z"));

      let renderCount = 0;
      const { result, rerender } = renderHook(
        ({ active }: { active: boolean }) => {
          renderCount += 1;
          return useLiveNow(active, 1000);
        },
        { initialProps: { active: false } },
      );

      const initialNow = result.current;
      expect(renderCount).toBe(1);

      act(() => {
        vi.advanceTimersByTime(5_000);
      });
      // Inactive hook should not tick or trigger re-renders
      expect(renderCount).toBe(1);
      expect(result.current).toBe(initialNow);

      // Activate ticking
      rerender({ active: true });
      const countAfterActivate = renderCount;
      act(() => {
        vi.advanceTimersByTime(3_000);
      });
      expect(result.current).toBe(Date.parse("2026-12-24T00:00:08Z"));
      expect(renderCount).toBeGreaterThan(countAfterActivate);

      // Deactivate again (e.g. run reaches terminal status)
      rerender({ active: false });
      const countAfterDeactivate = renderCount;
      const frozenNow = result.current;
      act(() => {
        vi.advanceTimersByTime(5_000);
      });
      expect(renderCount).toBe(countAfterDeactivate);
      expect(result.current).toBe(frozenNow);
    });

    it("detects live tick need from run and tasks via needsTeamworkLiveTick and useTeamworkDurationClock", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-24T00:01:00Z"));

      const activeRun = {
        status: "running",
        started_at: "2026-12-24T00:00:00Z",
        completed_at: null,
        created_at: "2026-12-24T00:00:00Z",
      };
      const terminalRun = {
        status: "completed",
        started_at: "2026-12-24T00:00:00Z",
        completed_at: "2026-12-24T00:00:45Z",
        created_at: "2026-12-24T00:00:00Z",
      };

      expect(needsTeamworkLiveTick(activeRun, [])).toBe(true);
      expect(needsTeamworkLiveTick(terminalRun, [])).toBe(false);

      const { result, rerender } = renderHook(
        ({
          run,
        }: {
          run: {
            status: string;
            started_at: string | null;
            completed_at: string | null;
            created_at: string;
          };
        }) => useTeamworkDurationClock(run, []),
        { initialProps: { run: activeRun as {
          status: string;
          started_at: string | null;
          completed_at: string | null;
          created_at: string;
        } } },
      );

      act(() => {
        vi.advanceTimersByTime(2_000);
      });
      expect(result.current).toBe(Date.parse("2026-12-24T00:01:02Z"));

      rerender({ run: terminalRun });
      act(() => {
        vi.advanceTimersByTime(4_000);
      });
      expect(result.current).toBe(Date.parse("2026-12-24T00:01:02Z"));
    });
  });
});
