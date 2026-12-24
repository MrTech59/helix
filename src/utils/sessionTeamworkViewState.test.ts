import { beforeEach, describe, expect, it } from "vitest";
import {
  clearAllSessionTeamworkCanvasTabs,
  clearSessionTeamworkCanvasTab,
  getSessionTeamworkCanvasTab,
  setSessionTeamworkCanvasTab,
} from "./sessionTeamworkViewState";

describe("sessionTeamworkViewState", () => {
  beforeEach(() => {
    clearAllSessionTeamworkCanvasTabs();
  });

  it("returns undefined for sessions without a saved view tab", () => {
    expect(getSessionTeamworkCanvasTab("s1")).toBeUndefined();
  });

  it("stores and restores independent teamwork canvas tabs per session", () => {
    setSessionTeamworkCanvasTab("s1", "dag");
    setSessionTeamworkCanvasTab("s2", "chat");

    expect(getSessionTeamworkCanvasTab("s1")).toBe("dag");
    expect(getSessionTeamworkCanvasTab("s2")).toBe("chat");
  });

  it("ignores empty session IDs and supports clearing", () => {
    setSessionTeamworkCanvasTab("", "dag");
    expect(getSessionTeamworkCanvasTab("")).toBeUndefined();

    setSessionTeamworkCanvasTab("s1", "dag");
    setSessionTeamworkCanvasTab("s2", "dag");

    clearSessionTeamworkCanvasTab("s1");
    expect(getSessionTeamworkCanvasTab("s1")).toBeUndefined();
    expect(getSessionTeamworkCanvasTab("s2")).toBe("dag");

    clearAllSessionTeamworkCanvasTabs();
    expect(getSessionTeamworkCanvasTab("s2")).toBeUndefined();
  });
});
