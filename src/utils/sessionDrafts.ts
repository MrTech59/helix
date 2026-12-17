const drafts = new Map<string, string>();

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

export function clearSessionDraft(sessionId: string): void {
  drafts.delete(sessionId);
}

export function clearAllSessionDrafts(): void {
  drafts.clear();
}
