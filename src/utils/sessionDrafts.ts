import type { PromptAttachment } from "../types";

const drafts = new Map<string, string>();
const draftAttachments = new Map<string, PromptAttachment[]>();

export function getSessionDraft(sessionId: string): string {
  return drafts.get(sessionId) ?? "";
}

export function setSessionDraft(sessionId: string, text: string): void {
  if (!text) {
    drafts.delete(sessionId);
  } else {
    drafts.set(sessionId, text);
  }
}

export function getSessionDraftAttachments(
  sessionId: string,
): PromptAttachment[] {
  const stored = draftAttachments.get(sessionId);
  return stored ? [...stored] : [];
}

export function setSessionDraftAttachments(
  sessionId: string,
  attachments: PromptAttachment[],
): void {
  if (attachments.length === 0) {
    draftAttachments.delete(sessionId);
  } else {
    draftAttachments.set(sessionId, [...attachments]);
  }
}

export function clearSessionDraft(sessionId: string): void {
  drafts.delete(sessionId);
  draftAttachments.delete(sessionId);
}

export function clearAllSessionDrafts(): void {
  drafts.clear();
  draftAttachments.clear();
}
