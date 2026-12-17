import { describe, expect, it } from "vitest";
import type { ChatMacro } from "../types";
import {
  composeMessageWithMacros,
  expandMacrosInMessage,
  filterChatMacros,
  findActiveMacroToken,
  replaceActiveMacroToken,
  stripActiveMacroToken,
} from "./chatMacros";

const sampleMacros: ChatMacro[] = [
  {
    id: "1",
    trigger: "mergerelease",
    description: "Commit, merge, and tag release",
    template: "commit merge and tag for release",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "2",
    trigger: "release",
    description: "Tag specific version",
    template: "commit, merge to main, and tag release {{args}}",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "3",
    trigger: "tests",
    description: "Run all tests",
    template: "run npm test and cargo test --workspace",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

describe("chatMacros utilities", () => {
  it("detects active !macro token at start or after whitespace", () => {
    expect(findActiveMacroToken("!mer", 4)).toEqual({
      start: 0,
      end: 4,
      query: "mer",
    });
    expect(findActiveMacroToken("please !te", 10)).toEqual({
      start: 7,
      end: 10,
      query: "te",
    });
    expect(findActiveMacroToken("hello!world", 11)).toBeNull();
    expect(findActiveMacroToken("plain text", 10)).toBeNull();
  });

  it("filters and ranks macros by exact, prefix, and substring match", () => {
    const res = filterChatMacros(sampleMacros, "release");
    expect(res.map((m) => m.trigger)).toEqual(["release", "mergerelease"]);
  });

  it("replaces active token in composer and places cursor at {{args}}", () => {
    const token = findActiveMacroToken("!rel", 4)!;
    const replaced = replaceActiveMacroToken("!rel", token, sampleMacros[1]);
    expect(replaced.nextInput).toBe(
      "commit, merge to main, and tag release ",
    );
    expect(replaced.nextCursor).toBe(
      "commit, merge to main, and tag release ".length,
    );
  });

  it("expands standalone, parameterized, and inline macros on send", () => {
    expect(expandMacrosInMessage("!mergerelease", sampleMacros)).toBe(
      "commit merge and tag for release",
    );
    expect(expandMacrosInMessage("!release v0.1.46", sampleMacros)).toBe(
      "commit, merge to main, and tag release v0.1.46",
    );
    expect(
      expandMacrosInMessage("Fix lint then !mergerelease please", sampleMacros),
    ).toBe("Fix lint then commit merge and tag for release please");
    expect(expandMacrosInMessage("Unknown !nope stays", sampleMacros)).toBe(
      "Unknown !nope stays",
    );
  });

  it("strips active token cleanly and composes attached macro chips with appended text", () => {
    const token = findActiveMacroToken("please !mer", 11)!;
    expect(stripActiveMacroToken("please !mer", token)).toEqual({
      nextInput: "please ",
      nextCursor: 7,
    });

    expect(
      composeMessageWithMacros([sampleMacros[0]], "for v0.1.46", sampleMacros),
    ).toBe("commit merge and tag for release\n\nfor v0.1.46");

    expect(
      composeMessageWithMacros([sampleMacros[1]], "v0.1.46", sampleMacros),
    ).toBe("commit, merge to main, and tag release v0.1.46");

    expect(composeMessageWithMacros([sampleMacros[0]], "", sampleMacros)).toBe(
      "commit merge and tag for release",
    );
  });
});
