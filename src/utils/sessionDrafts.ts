import type { PromptAttachment } from "../types";

const drafts = new Map<string, string>();
const draftAttachments = new Map<string, PromptAttachment[]>();
const draftListeners = new Set<(sessionId: string, text: string) => void>();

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

/**
 * Appends text to an existing unsent draft without clobbering what the user
 * already typed, and notifies any mounted SessionView for `sessionId`.
 */
export function appendSessionDraft(sessionId: string, text: string): string {
  const incoming = text.trim();
  if (!incoming) return getSessionDraft(sessionId);
  const existing = getSessionDraft(sessionId).trimEnd();
  const next = existing ? `${existing}\n\n${incoming}` : incoming;
  drafts.set(sessionId, next);
  for (const listener of draftListeners) {
    try {
      listener(sessionId, next);
    } catch {
      // ignore listener errors
    }
  }
  return next;
}

export function subscribeSessionDraftUpdate(
  listener: (sessionId: string, text: string) => void,
): () => void {
  draftListeners.add(listener);
  return () => {
    draftListeners.delete(listener);
  };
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
