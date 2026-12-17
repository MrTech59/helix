import { beforeEach, describe, expect, it } from "vitest";
import {
  clearAllSessionScrollStates,
  clearSessionScrollState,
  getSessionScrollState,
  setSessionScrollState,
} from "./sessionScrollState";

describe("sessionScrollState", () => {
  beforeEach(() => {
    clearAllSessionScrollStates();
  });

  it("returns undefined for sessions without saved scroll state", () => {
    expect(getSessionScrollState("s1")).toBeUndefined();
  });

  it("stores and restores independent scroll state per session", () => {
    setSessionScrollState("s1", {
      scrollTop: 420,
      isNearBottom: false,
      visibleMessageCount: 160,
    });
    setSessionScrollState("s2", {
      scrollTop: 1200,
      isNearBottom: true,
      visibleMessageCount: 80,
    });

    expect(getSessionScrollState("s1")).toEqual({
      scrollTop: 420,
      isNearBottom: false,
      visibleMessageCount: 160,
    });
    expect(getSessionScrollState("s2")).toEqual({
      scrollTop: 1200,
      isNearBottom: true,
      visibleMessageCount: 80,
    });
  });

  it("clamps negative scrollTop to zero and supports clearing", () => {
    setSessionScrollState("s1", {
      scrollTop: -50,
      isNearBottom: false,
      visibleMessageCount: 80,
    });
    expect(getSessionScrollState("s1")?.scrollTop).toBe(0);

    clearSessionScrollState("s1");
    expect(getSessionScrollState("s1")).toBeUndefined();
  });
});
