import { beforeEach, describe, expect, it } from "vitest";
import type { PromptAttachment } from "../types";
import {
  clearAllSessionDrafts,
  clearSessionDraft,
  getSessionDraft,
  getSessionDraftAttachments,
  setSessionDraft,
  setSessionDraftAttachments,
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

  it("stores, isolates, and clears draft attachments per session", () => {
    const fileA: PromptAttachment = {
      kind: "file",
      data: "YWJj",
      mimeType: "text/plain",
      name: "a.txt",
      size: 3,
    };
    const imgB: PromptAttachment = {
      kind: "image",
      data: "cG5n",
      mimeType: "image/png",
      name: "b.png",
      size: 3,
    };

    expect(getSessionDraftAttachments("s1")).toEqual([]);

    setSessionDraftAttachments("s1", [fileA]);
    setSessionDraftAttachments("s2", [imgB]);

    const retrieved = getSessionDraftAttachments("s1");
    expect(retrieved).toEqual([fileA]);
    // Mutating returned array should not mutate stored draft
    retrieved.push(imgB);
    expect(getSessionDraftAttachments("s1")).toEqual([fileA]);
    expect(getSessionDraftAttachments("s2")).toEqual([imgB]);

    setSessionDraftAttachments("s1", []);
    expect(getSessionDraftAttachments("s1")).toEqual([]);
    expect(getSessionDraftAttachments("s2")).toEqual([imgB]);

    clearSessionDraft("s2");
    expect(getSessionDraftAttachments("s2")).toEqual([]);
  });
});
