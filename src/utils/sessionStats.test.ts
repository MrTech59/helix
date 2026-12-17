import { describe, expect, it } from "vitest";
import {
  applyCompactionToStats,
  applyUsagePayload,
  computeDerivedStats,
  createEmptySessionStats,
  formatCompactTokens,
  formatStatDuration,
} from "./sessionStats";

describe("sessionStats", () => {
  it("accumulates token usage, cache hits, and context window", () => {
    let stats = createEmptySessionStats();
    stats = applyUsagePayload(stats, {
      inputTokens: 1000,
      outputTokens: 250,
      cachedReadTokens: 800,
    });
    stats = applyUsagePayload(stats, {
      used: 5000,
      size: 100000,
    });

    expect(stats.inputTokens).toBe(1000);
    expect(stats.outputTokens).toBe(250);
    expect(stats.totalTokens).toBe(1250);
    expect(stats.cachedReadTokens).toBe(800);
    expect(stats.contextUsed).toBe(5000);
    expect(stats.contextSize).toBe(100000);

    const derived = computeDerivedStats({
      ...stats,
      llmMs: 2000,
      ttftSumMs: 600,
      ttftCount: 2,
    });
    expect(derived.tps).toBe(179);
    expect(derived.avgTtftMs).toBe(300);
    expect(derived.cacheHitPercent).toBe(80);
    expect(derived.contextPercent).toBe(5);
  });

  it("formats compact tokens and durations", () => {
    expect(formatCompactTokens(850)).toBe("850");
    expect(formatCompactTokens(723400)).toBe("723K");
    expect(formatCompactTokens(1500000)).toBe("1.5M");
    expect(formatStatDuration(300)).toBe("0.3s");
    expect(formatStatDuration(21400)).toBe("21.4s");
    expect(formatStatDuration(72000)).toBe("1m 12s");
  });

  it("updates contextUsed immediately on completed compaction with afterTokens", () => {
    const before = {
      ...createEmptySessionStats(),
      contextUsed: 140000,
      contextSize: 200000,
    };

    const inProgress = applyCompactionToStats(before, {
      status: "in_progress",
      afterTokens: 20000,
    });
    expect(inProgress.contextUsed).toBe(140000);

    const completed = applyCompactionToStats(before, {
      status: "completed",
      afterTokens: 20000,
    });
    expect(completed.contextUsed).toBe(20000);
    expect(computeDerivedStats(completed).contextPercent).toBe(10);
  });
});
