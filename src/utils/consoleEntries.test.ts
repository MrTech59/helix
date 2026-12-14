import { describe, expect, it } from "vitest";
import { appendConsoleEntry } from "./consoleEntries";
import type { AcpConsoleEntry } from "../types";

const makeEntry = (
  overrides: Partial<AcpConsoleEntry> & Pick<AcpConsoleEntry, "source" | "text">,
): AcpConsoleEntry => ({
  sessionId: "s1",
  timestamp: "2026-12-14T18:00:00Z",
  ...overrides,
});

describe("appendConsoleEntry", () => {
  it("coalesces consecutive thought deltas including whitespace into one entry", () => {
    let entries: AcpConsoleEntry[] = [];
    entries = appendConsoleEntry(
      entries,
      makeEntry({ source: "thought", text: "   ", timestamp: "2026-12-14T18:00:00Z" }),
    );
    expect(entries).toHaveLength(0);

    entries = appendConsoleEntry(
      entries,
      makeEntry({ source: "thought", text: "Checking", timestamp: "2026-12-14T18:00:01Z" }),
    );
    entries = appendConsoleEntry(
      entries,
      makeEntry({ source: "thought", text: " ", timestamp: "2026-12-14T18:00:02Z" }),
    );
    entries = appendConsoleEntry(
      entries,
      makeEntry({ source: "thought", text: "edge cases\nnext", timestamp: "2026-12-14T18:00:03Z" }),
    );

    expect(entries).toHaveLength(1);
    expect(entries[0].timestamp).toBe("2026-12-14T18:00:01Z");
    expect(entries[0].text).toBe("Checking edge cases\nnext");
  });

  it("starts a new thought entry when separated by another source", () => {
    let entries: AcpConsoleEntry[] = [];
    entries = appendConsoleEntry(
      entries,
      makeEntry({ source: "thought", text: "First thought" }),
    );
    entries = appendConsoleEntry(
      entries,
      makeEntry({ source: "command", title: "bash", text: "pytest -q" }),
    );
    entries = appendConsoleEntry(
      entries,
      makeEntry({ source: "thought", text: "Second thought" }),
    );

    expect(entries).toHaveLength(3);
    expect(entries.map((e) => e.text)).toEqual([
      "First thought",
      "pytest -q",
      "Second thought",
    ]);
  });

  it("coalesces partial stdout chunks for the same title until a trailing newline", () => {
    let entries: AcpConsoleEntry[] = [];
    entries = appendConsoleEntry(
      entries,
      makeEntry({ source: "stdout", title: "bash", text: "69 passed" }),
    );
    entries = appendConsoleEntry(
      entries,
      makeEntry({ source: "stdout", title: "bash", text: " in 0.2s\n" }),
    );
    entries = appendConsoleEntry(
      entries,
      makeEntry({ source: "stdout", title: "bash", text: "Done" }),
    );

    expect(entries).toHaveLength(2);
    expect(entries[0].text).toBe("69 passed in 0.2s\n");
    expect(entries[1].text).toBe("Done");
  });

  it("enforces maxEntries cap", () => {
    let entries: AcpConsoleEntry[] = [];
    for (let i = 0; i < 5; i++) {
      entries = appendConsoleEntry(
        entries,
        makeEntry({ source: "info", text: `line-${i}` }),
        3,
      );
    }
    expect(entries).toHaveLength(3);
    expect(entries.map((e) => e.text)).toEqual(["line-2", "line-3", "line-4"]);
  });
});
