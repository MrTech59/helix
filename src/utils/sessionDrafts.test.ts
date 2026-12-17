import { beforeEach, describe, expect, it } from "vitest";
import {
  clearAllSessionDrafts,
  clearSessionDraft,
  getSessionDraft,
  setSessionDraft,
} from "./sessionDrafts";

describe("sessionDrafts", () => {
  beforeEach(() => {
    clearAllSessionDrafts();
  });

  it("returns empty string for sessions without a draft", () => {
    expect(getSessionDraft("s1")).toBe("");
  });

  it("stores and retrieves independent drafts per session", () => {
    setSessionDraft("s1", "Draft for chat one");
    setSessionDraft("s2", "Draft for chat two");

    expect(getSessionDraft("s1")).toBe("Draft for chat one");
    expect(getSessionDraft("s2")).toBe("Draft for chat two");
  });

  it("clears a draft when set to empty string or cleared explicitly", () => {
    setSessionDraft("s1", "Work in progress");
    setSessionDraft("s2", "Keep me");

    setSessionDraft("s1", "");
    expect(getSessionDraft("s1")).toBe("");
    expect(getSessionDraft("s2")).toBe("Keep me");

    clearSessionDraft("s2");
    expect(getSessionDraft("s2")).toBe("");
  });
});
