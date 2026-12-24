export const PROMPT_HISTORY_STORAGE_KEY = "helix.composer.promptHistory.v1";
export const MAX_PROMPT_HISTORY_ENTRIES = 50;
export const MAX_PROMPT_HISTORY_ENTRY_BYTES = 4096;

const textEncoder =
  typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

export function getUtf8ByteLength(value: string): number {
  if (textEncoder) {
    return textEncoder.encode(value).length;
  }
  return value.length * 2;
}

export function sanitizePromptHistory(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (getUtf8ByteLength(trimmed) > MAX_PROMPT_HISTORY_ENTRY_BYTES) continue;
    if (result.length > 0 && result[result.length - 1] === trimmed) continue;
    result.push(trimmed);
    if (result.length >= MAX_PROMPT_HISTORY_ENTRIES) break;
  }
  return result;
}

export function loadPromptHistory(): string[] {
  try {
    const raw = window.localStorage.getItem(PROMPT_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    return sanitizePromptHistory(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function savePromptHistory(entries: string[]): void {
  try {
    const sanitized = sanitizePromptHistory(entries);
    window.localStorage.setItem(
      PROMPT_HISTORY_STORAGE_KEY,
      JSON.stringify(sanitized),
    );
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function addPromptHistoryEntry(rawPrompt: string): string[] {
  const trimmed = rawPrompt.trim();
  const current = loadPromptHistory();
  if (!trimmed) return current;
  if (getUtf8ByteLength(trimmed) > MAX_PROMPT_HISTORY_ENTRY_BYTES) {
    return current;
  }
  if (current[0] === trimmed) {
    return current;
  }
  const next = [trimmed, ...current].slice(0, MAX_PROMPT_HISTORY_ENTRIES);
  savePromptHistory(next);
  return next;
}

export function clearPromptHistory(): void {
  try {
    window.localStorage.removeItem(PROMPT_HISTORY_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function isCursorOnFirstLine(
  value: string,
  selectionStart: number,
): boolean {
  const clamped = Math.max(0, Math.min(selectionStart, value.length));
  return !value.slice(0, clamped).includes("\n");
}

export function isCursorOnLastLine(
  value: string,
  selectionEnd: number,
): boolean {
  const clamped = Math.max(0, Math.min(selectionEnd, value.length));
  return !value.slice(clamped).includes("\n");
}

export function getRecalledCursorPosition(
  value: string,
  direction: "up" | "down",
): number {
  if (direction === "up") {
    const firstNewline = value.indexOf("\n");
    return firstNewline === -1 ? value.length : firstNewline;
  }
  return value.length;
}
