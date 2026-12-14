import type { AcpConsoleEntry } from "../types";

/**
 * Appends an ACP console entry while coalescing streamed token/chunk updates
 * (e.g. `thought` deltas or partial `stdout` chunks) onto the previous entry
 * when they belong to the same stream block.
 */
export function appendConsoleEntry(
  prev: AcpConsoleEntry[],
  next: AcpConsoleEntry,
  maxEntries = 200,
): AcpConsoleEntry[] {
  if (prev.length > 0) {
    const last = prev[prev.length - 1];
    if (
      next.source === "thought" &&
      last.source === "thought" &&
      (last.title ?? "") === (next.title ?? "")
    ) {
      return [...prev.slice(0, -1), { ...last, text: last.text + next.text }];
    }
    if (
      next.source === "stdout" &&
      last.source === "stdout" &&
      Boolean(last.title) &&
      last.title === next.title &&
      !last.text.endsWith("\n")
    ) {
      return [...prev.slice(0, -1), { ...last, text: last.text + next.text }];
    }
  }

  if (next.source === "thought" && next.text.trim() === "") {
    return prev;
  }

  return [...prev.slice(-(maxEntries - 1)), next];
}
