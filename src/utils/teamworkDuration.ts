import { useEffect, useState } from "react";
import {
  formatElapsedDuration,
  formatResponseDuration,
} from "../lib/duration";
import type { TeamworkRun, TeamworkTask } from "../types";

export interface WallClockDuration {
  ms: number;
  isLive: boolean;
  formatted: string;
}

const TERMINAL_RUN_STATUSES = new Set(["completed", "failed", "cancelled"]);
const ACTIVE_RUN_STATUSES = new Set([
  "planning",
  "awaiting_approval",
  "running",
  "synthesizing",
]);

const ACTIVE_TASK_STATUSES = new Set([
  "in_progress",
  "running",
  "rework",
  "needs_rework",
]);
const TERMINAL_OR_STOPPED_TASK_STATUSES = new Set([
  "completed",
  "failed",
  "skipped",
  "blocked",
]);

export function parseTimestampMs(iso?: string | null): number | null {
  if (!iso || typeof iso !== "string") return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function formatTeamworkDuration(ms: number, isLive: boolean): string {
  return isLive ? formatElapsedDuration(ms) : formatResponseDuration(ms);
}

export function isTeamworkRunTerminal(status: string): boolean {
  return TERMINAL_RUN_STATUSES.has(status);
}

export function isTeamworkRunActive(
  run: Pick<TeamworkRun, "status" | "completed_at">,
): boolean {
  if (parseTimestampMs(run.completed_at) !== null) {
    return false;
  }
  return ACTIVE_RUN_STATUSES.has(run.status);
}

export function isTeamworkTaskActive(
  task: Pick<TeamworkTask, "status" | "completed_at">,
): boolean {
  if (parseTimestampMs(task.completed_at) !== null) {
    return false;
  }
  return ACTIVE_TASK_STATUSES.has(task.status);
}

/**
 * Computes the overall wall-clock duration for a TeamworkRun:
 * - Start: `started_at ?? created_at`
 * - End: `completed_at` if present; live `nowMs` if active; `updated_at` fallback
 *   for paused or legacy terminal rows without `completed_at`.
 * Returns `null` when no valid start timestamp exists (e.g., empty legacy fixture).
 */
export function computeTeamworkRunDuration(
  run: Pick<
    TeamworkRun,
    "status" | "started_at" | "completed_at" | "created_at" | "updated_at"
  >,
  nowMs: number = Date.now(),
): WallClockDuration | null {
  const startMs =
    parseTimestampMs(run.started_at) ?? parseTimestampMs(run.created_at);
  if (startMs === null) {
    return null;
  }

  const completedMs = parseTimestampMs(run.completed_at);
  if (completedMs !== null) {
    const ms = Math.max(0, completedMs - startMs);
    return {
      ms,
      isLive: false,
      formatted: formatTeamworkDuration(ms, false),
    };
  }

  if (isTeamworkRunActive(run)) {
    const ms = Math.max(0, nowMs - startMs);
    return {
      ms,
      isLive: true,
      formatted: formatTeamworkDuration(ms, true),
    };
  }

  // Paused or legacy terminal run without completed_at: freeze at updated_at if available.
  const fallbackEndMs = parseTimestampMs(run.updated_at);
  if (fallbackEndMs === null) {
    return null;
  }
  const ms = Math.max(0, fallbackEndMs - startMs);
  return {
    ms,
    isLive: false,
    formatted: formatTeamworkDuration(ms, false),
  };
}

/**
 * Computes the wall-clock duration for a single TeamworkTask:
 * - Requires a valid `started_at`; unstarted/pending or legacy tasks without
 *   `started_at` return `null`.
 * - End: `completed_at` if present; live `nowMs` if active (`in_progress`,
 *   `running`, `rework`, `needs_rework`); `updated_at` fallback for terminal/blocked
 *   tasks missing `completed_at`.
 */
export function computeTeamworkTaskDuration(
  task: Pick<
    TeamworkTask,
    "status" | "started_at" | "completed_at" | "updated_at"
  >,
  nowMs: number = Date.now(),
  options?: { runActive?: boolean },
): WallClockDuration | null {
  const startMs = parseTimestampMs(task.started_at);
  if (startMs === null) {
    return null;
  }

  const completedMs = parseTimestampMs(task.completed_at);
  if (completedMs !== null) {
    const ms = Math.max(0, completedMs - startMs);
    return {
      ms,
      isLive: false,
      formatted: formatTeamworkDuration(ms, false),
    };
  }

  const runAllowsLive = options?.runActive !== false;
  if (runAllowsLive && isTeamworkTaskActive(task)) {
    const ms = Math.max(0, nowMs - startMs);
    return {
      ms,
      isLive: true,
      formatted: formatTeamworkDuration(ms, true),
    };
  }

  if (
    TERMINAL_OR_STOPPED_TASK_STATUSES.has(task.status) ||
    (!runAllowsLive && isTeamworkTaskActive(task))
  ) {
    const fallbackEndMs = parseTimestampMs(task.updated_at);
    if (fallbackEndMs !== null) {
      const ms = Math.max(0, fallbackEndMs - startMs);
      return {
        ms,
        isLive: false,
        formatted: formatTeamworkDuration(ms, false),
      };
    }
  }

  return null;
}

/**
 * Computes the wall-clock span for a DAG stage:
 * - Start: earliest `started_at` among tasks in the stage.
 * - End: live `nowMs` if any task in the stage is actively running/reworking;
 *   otherwise latest `completed_at` (with `updated_at` fallback for terminal/blocked tasks).
 * Returns `null` if no task in the stage has started.
 */
export function computeTeamworkStageDuration(
  stageTasks: Array<
    Pick<TeamworkTask, "status" | "started_at" | "completed_at" | "updated_at">
  >,
  nowMs: number = Date.now(),
  options?: { runActive?: boolean },
): WallClockDuration | null {
  let earliestStartMs: number | null = null;
  let latestEndMs: number | null = null;
  let anyActive = false;
  const runAllowsLive = options?.runActive !== false;

  for (const task of stageTasks) {
    const startMs = parseTimestampMs(task.started_at);
    if (startMs === null) {
      continue;
    }
    if (earliestStartMs === null || startMs < earliestStartMs) {
      earliestStartMs = startMs;
    }

    const taskActive = isTeamworkTaskActive(task);
    if (runAllowsLive && taskActive) {
      anyActive = true;
      continue;
    }

    const completedMs = parseTimestampMs(task.completed_at);
    const endMs =
      completedMs ??
      (TERMINAL_OR_STOPPED_TASK_STATUSES.has(task.status) ||
      (!runAllowsLive && taskActive)
        ? parseTimestampMs(task.updated_at)
        : null);

    if (endMs !== null && (latestEndMs === null || endMs > latestEndMs)) {
      latestEndMs = endMs;
    }
  }

  if (earliestStartMs === null) {
    return null;
  }

  if (anyActive) {
    const ms = Math.max(0, nowMs - earliestStartMs);
    return {
      ms,
      isLive: true,
      formatted: formatTeamworkDuration(ms, true),
    };
  }

  if (latestEndMs === null) {
    return null;
  }

  const ms = Math.max(0, latestEndMs - earliestStartMs);
  return {
    ms,
    isLive: false,
    formatted: formatTeamworkDuration(ms, false),
  };
}

/**
 * Returns true if either the run itself or any task in the run needs live
 * wall-clock ticking.
 */
export function needsTeamworkLiveTick(
  run?: Pick<
    TeamworkRun,
    "status" | "started_at" | "completed_at" | "created_at"
  > | null,
  tasks: Array<Pick<TeamworkTask, "status" | "started_at" | "completed_at">> = [],
): boolean {
  if (run) {
    if (!isTeamworkRunActive(run)) {
      return false;
    }
    if (
      parseTimestampMs(run.started_at) !== null ||
      parseTimestampMs(run.created_at) !== null
    ) {
      return true;
    }
  }
  return tasks.some(
    (task) =>
      isTeamworkTaskActive(task) && parseTimestampMs(task.started_at) !== null,
  );
}

/**
 * Live-ticking wall-clock timestamp hook.
 * Only schedules an interval while `active` is true, avoiding unnecessary
 * re-renders when runs and tasks are terminal or paused.
 */
export function useLiveNow(active: boolean, intervalMs = 1000): number {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!active) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [active, intervalMs]);

  return nowMs;
}

/**
 * Convenience hook that ticks live only while the given Teamwork run or any of
 * its tasks are actively running.
 */
export function useTeamworkDurationClock(
  run?: Pick<
    TeamworkRun,
    "status" | "started_at" | "completed_at" | "created_at"
  > | null,
  tasks: Array<Pick<TeamworkTask, "status" | "started_at" | "completed_at">> = [],
  intervalMs = 1000,
): number {
  const active = needsTeamworkLiveTick(run, tasks);
  return useLiveNow(active, intervalMs);
}
