import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addPromptHistoryEntry,
  clearPromptHistory,
  getRecalledCursorPosition,
  isCursorOnFirstLine,
  isCursorOnLastLine,
  loadPromptHistory,
  MAX_PROMPT_HISTORY_ENTRIES,
  MAX_PROMPT_HISTORY_ENTRY_BYTES,
  PROMPT_HISTORY_STORAGE_KEY,
  sanitizePromptHistory,
} from "./promptHistory";

describe("promptHistory", () => {
  beforeEach(() => {
    clearPromptHistory();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearPromptHistory();
  });

  it("stores prompts newest-first and persists them in localStorage", () => {
    addPromptHistoryEntry("first prompt");
    addPromptHistoryEntry("second prompt");
    addPromptHistoryEntry("  third prompt  ");

    expect(loadPromptHistory()).toEqual([
      "third prompt",
      "second prompt",
      "first prompt",
    ]);
  });

  it("ignores empty or whitespace-only prompts", () => {
    addPromptHistoryEntry("");
    addPromptHistoryEntry("   \n\t  ");
    expect(loadPromptHistory()).toEqual([]);
  });

  it("deduplicates consecutive identical prompts while keeping non-consecutive repeats", () => {
    addPromptHistoryEntry("alpha");
    addPromptHistoryEntry("alpha");
    addPromptHistoryEntry("beta");
    addPromptHistoryEntry("alpha");

    expect(loadPromptHistory()).toEqual(["alpha", "beta", "alpha"]);
  });

  it("skips entries larger than the 4 KB UTF-8 byte cap", () => {
    const oversizedAscii = "a".repeat(MAX_PROMPT_HISTORY_ENTRY_BYTES + 1);
    const exactLimitAscii = "b".repeat(MAX_PROMPT_HISTORY_ENTRY_BYTES);
    // Multi-byte UTF-8 character (4 bytes each): 1025 emojis = 4100 bytes > 4096
    const oversizedEmoji = "🚀".repeat(1025);

    addPromptHistoryEntry("small");
    addPromptHistoryEntry(oversizedAscii);
    addPromptHistoryEntry(oversizedEmoji);
    addPromptHistoryEntry(exactLimitAscii);

    const history = loadPromptHistory();
    expect(history).toEqual([exactLimitAscii, "small"]);
  });

  it("caps stored history at MAX_PROMPT_HISTORY_ENTRIES", () => {
    for (let i = 1; i <= MAX_PROMPT_HISTORY_ENTRIES + 15; i += 1) {
      addPromptHistoryEntry(`prompt-${i}`);
    }

    const history = loadPromptHistory();
    expect(history).toHaveLength(MAX_PROMPT_HISTORY_ENTRIES);
    expect(history[0]).toBe(`prompt-${MAX_PROMPT_HISTORY_ENTRIES + 15}`);
    expect(history[history.length - 1]).toBe("prompt-16");
  });

  it("sanitizes corrupted or invalid localStorage payloads safely", () => {
    window.localStorage.setItem(PROMPT_HISTORY_STORAGE_KEY, "{not valid json");
    expect(loadPromptHistory()).toEqual([]);

    expect(
      sanitizePromptHistory([
        123,
        null,
        "   ",
        "valid 1",
        "valid 1",
        "x".repeat(MAX_PROMPT_HISTORY_ENTRY_BYTES + 10),
        "valid 2",
      ]),
    ).toEqual(["valid 1", "valid 2"]);
  });

  it("handles localStorage errors without throwing", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });

    expect(loadPromptHistory()).toEqual([]);
    expect(() => addPromptHistoryEntry("hello")).not.toThrow();
  });

  it("detects first-line and last-line cursor positions accurately", () => {
    const multi = "first\nsecond\nthird";
    expect(isCursorOnFirstLine(multi, 0)).toBe(true);
    expect(isCursorOnFirstLine(multi, 5)).toBe(true);
    expect(isCursorOnFirstLine(multi, 6)).toBe(false);

    expect(isCursorOnLastLine(multi, multi.length)).toBe(true);
    expect(isCursorOnLastLine(multi, 13)).toBe(true);
    expect(isCursorOnLastLine(multi, 12)).toBe(false);

    expect(isCursorOnFirstLine("", 0)).toBe(true);
    expect(isCursorOnLastLine("", 0)).toBe(true);
  });

  it("places cursor on end of first line when stepping up and end of text when stepping down", () => {
    expect(getRecalledCursorPosition("single line", "up")).toBe(11);
    expect(getRecalledCursorPosition("single line", "down")).toBe(11);
    expect(getRecalledCursorPosition("line 1\nline 2\nline 3", "up")).toBe(6);
    expect(getRecalledCursorPosition("line 1\nline 2\nline 3", "down")).toBe(20);
  });
});
