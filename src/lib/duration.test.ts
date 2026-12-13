import { describe, expect, it } from "vitest";
import {
  computeMessageDurationMs,
  formatElapsedDuration,
  formatResponseDuration,
} from "./duration";
import type { Message } from "../types";

function makeMsg(
  id: string,
  role: string,
  createdAt: string,
): Message {
  return {
    id,
    session_id: "s1",
    role,
    content: "text",
    created_at: createdAt,
  };
}

describe("duration helpers", () => {
  it("formats live elapsed duration", () => {
    expect(formatElapsedDuration(-100)).toBe("0s");
    expect(formatElapsedDuration(0)).toBe("0s");
    expect(formatElapsedDuration(5_400)).toBe("5s");
    expect(formatElapsedDuration(65_000)).toBe("1m 05s");
    expect(formatElapsedDuration(3_723_000)).toBe("1h 02m 03s");
  });

  it("formats completed response duration", () => {
    expect(formatResponseDuration(40)).toBe("<1s");
    expect(formatResponseDuration(420)).toBe("0.4s");
    expect(formatResponseDuration(2_540)).toBe("2.5s");
    expect(formatResponseDuration(24_200)).toBe("24s");
    expect(formatResponseDuration(65_000)).toBe("1m 05s");
    expect(formatResponseDuration(3_723_000)).toBe("1h 02m 03s");
  });

  it("computes duration from live map or nearest preceding user message", () => {
    const messages: Message[] = [
      makeMsg("u1", "user", "2026-12-13T10:00:00.000Z"),
      makeMsg("t1", "tool", "2026-12-13T10:00:01.000Z"),
      makeMsg("a1", "assistant", "2026-12-13T10:00:02.500Z"),
      makeMsg("a2", "assistant", "not-a-date"),
    ];

    expect(computeMessageDurationMs(messages, 2)).toBe(2500);
    expect(computeMessageDurationMs(messages, 2, { a1: 4200 })).toBe(4200);
    expect(computeMessageDurationMs(messages, 0)).toBeNull();
    expect(computeMessageDurationMs(messages, 3)).toBeNull();
  });
});
