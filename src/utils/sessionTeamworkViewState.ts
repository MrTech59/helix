export type TeamworkCanvasTab = "chat" | "dag";

const teamworkCanvasTabs = new Map<string, TeamworkCanvasTab>();

export function getSessionTeamworkCanvasTab(
  sessionId: string,
): TeamworkCanvasTab | undefined {
  return teamworkCanvasTabs.get(sessionId);
}

export function setSessionTeamworkCanvasTab(
  sessionId: string,
  tab: TeamworkCanvasTab,
): void {
  if (!sessionId) return;
  teamworkCanvasTabs.set(sessionId, tab);
}

export function clearSessionTeamworkCanvasTab(sessionId: string): void {
  teamworkCanvasTabs.delete(sessionId);
}

export function clearAllSessionTeamworkCanvasTabs(): void {
  teamworkCanvasTabs.clear();
}
