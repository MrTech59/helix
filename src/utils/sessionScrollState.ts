export interface SessionScrollState {
  scrollTop: number;
  isNearBottom: boolean;
  visibleMessageCount: number;
}

const scrollStates = new Map<string, SessionScrollState>();

export function getSessionScrollState(
  sessionId: string,
): SessionScrollState | undefined {
  return scrollStates.get(sessionId);
}

export function setSessionScrollState(
  sessionId: string,
  state: SessionScrollState,
): void {
  scrollStates.set(sessionId, {
    scrollTop: Math.max(0, state.scrollTop),
    isNearBottom: state.isNearBottom,
    visibleMessageCount: state.visibleMessageCount,
  });
}

export function clearSessionScrollState(sessionId: string): void {
  scrollStates.delete(sessionId);
}

export function clearAllSessionScrollStates(): void {
  scrollStates.clear();
}
