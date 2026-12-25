import type { CaptainLiveState } from "../types";
import type { LiveActivityDisplayPhase } from "./stabilizeLiveStatus";

const GENERIC_LIVE_SUMMARIES = new Set([
  "captain is planning",
  "captain is working",
  "captain is thinking",
  "captain is ready",
  "working",
  "thinking",
  "idle",
  "planning",
]);

export const CAPTAIN_ROTATING_PHRASES: readonly string[] = [
  "Captain is plotting the course…",
  "Captain is checking the charts…",
  "Captain is scanning the horizon…",
  "Captain is sizing up the mission…",
  "Captain is rallying the crew…",
  "Captain is mapping out the route…",
  "Captain is surveying the deck…",
  "Drafting the flight plan…",
  "Evaluating workstreams…",
  "Weighing the tradeoffs…",
];

export const CAPTAIN_DEEP_WORK_PHRASES: readonly string[] = [
  "Still working — mapping out the best approach…",
  "Still at the helm — connecting the dots…",
  "Taking a closer look — almost got a plan…",
];

function isGenericSummary(summary: string): boolean {
  const normalized = summary
    .trim()
    .toLowerCase()
    .replace(/[.…]+$/g, "")
    .trim();
  return !normalized || GENERIC_LIVE_SUMMARIES.has(normalized);
}

export interface CaptainWorkingPhraseInput {
  liveState?: CaptainLiveState | null;
  displayedActivityPhase?: LiveActivityDisplayPhase | null;
  elapsedMs: number;
  seed?: number;
}

/**
 * Returns a lively, phase-aware, time-escalating status phrase for Captain's
 * inline working indicator with zero LLM/token cost.
 */
export function getCaptainWorkingPhrase({
  liveState,
  displayedActivityPhase,
  elapsedMs,
  seed = 0,
}: CaptainWorkingPhraseInput): string {
  // 1. Specific backend phase/summary takes priority
  if (liveState && liveState.state !== "idle") {
    const rawSummary = liveState.summary?.trim() ?? "";
    if (rawSummary && !isGenericSummary(rawSummary)) {
      return rawSummary;
    }
    if (liveState.state === "delegating") {
      return "Dispatching sub-agents…";
    }
    if (liveState.state === "waiting_on_children") {
      const count = liveState.activeChildCount ?? 0;
      if (count === 1) return "Checking 1 active workstream…";
      if (count > 1) return `Checking ${count} active workstreams…`;
      return "Checking active workstreams…";
    }
  }

  // 2. Live ACP activity phase
  if (displayedActivityPhase === "tool") {
    return "Scanning your repos & tools…";
  }
  if (displayedActivityPhase === "responding") {
    return "Drafting response…";
  }

  // 3. Time-based escalation with rotating nautical/mission-control phrases
  const safeElapsed = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const safeSeed = Math.abs(Math.floor(Number.isFinite(seed) ? seed : 0));

  if (safeElapsed < 4000) {
    return "Captain is reading your request…";
  }

  if (safeElapsed < 13000) {
    const step = Math.floor((safeElapsed - 4000) / 4000);
    const idx = (safeSeed + step) % CAPTAIN_ROTATING_PHRASES.length;
    return CAPTAIN_ROTATING_PHRASES[idx];
  }

  const deepStep = Math.floor((safeElapsed - 13000) / 5000);
  const deepIdx = (safeSeed + deepStep) % CAPTAIN_DEEP_WORK_PHRASES.length;
  return CAPTAIN_DEEP_WORK_PHRASES[deepIdx];
}
