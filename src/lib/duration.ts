import type { Message } from "../types";

export function formatElapsedDuration(ms: number): string {
  const safeMs = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  return `${seconds}s`;
}

export function formatResponseDuration(ms: number): string {
  const safeMs = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  if (safeMs < 100) {
    return "<1s";
  }
  if (safeMs < 10_000) {
    const tenths = Math.round(safeMs / 100) / 10;
    if (tenths >= 10) {
      return "10s";
    }
    return `${tenths.toFixed(1)}s`;
  }
  if (safeMs < 60_000) {
    return `${Math.round(safeMs / 1000)}s`;
  }
  return formatElapsedDuration(safeMs);
}

export function computeMessageDurationMs(
  messages: Message[],
  assistantIndex: number,
  liveDurations?: Record<string, number>,
): number | null {
  const msg = messages[assistantIndex];
  if (!msg || msg.role !== "assistant") {
    return null;
  }

  const live = liveDurations?.[msg.id];
  if (typeof live === "number" && Number.isFinite(live) && live >= 0) {
    return live;
  }

  const endMs = Date.parse(msg.created_at);
  if (!Number.isFinite(endMs)) {
    return null;
  }

  for (let i = assistantIndex - 1; i >= 0; i -= 1) {
    const prev = messages[i];
    if (prev.role === "user") {
      const startMs = Date.parse(prev.created_at);
      if (!Number.isFinite(startMs) || endMs < startMs) {
        return null;
      }
      return endMs - startMs;
    }
  }

  return null;
}
