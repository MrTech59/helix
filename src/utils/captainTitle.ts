import type { Session } from "../types";

export interface CaptainHeaderDisplay {
  /** Text shown inside the Captain badge pill, or null for an icon-only pill. */
  badgeLabel: string | null;
  /** Whether to render the separate <h2> title next to the badge. */
  showTitle: boolean;
  /** Title text to render when showTitle is true. */
  displayTitle: string;
}

/**
 * Avoids redundant "[Workspace Captain] Workspace Captain" or
 * "helix-acp / [Captain] Captain · helix-acp" headers while preserving
 * custom user-given titles and numbered Captain sessions.
 */
export function getCaptainHeaderDisplay(
  title: string,
  projectId: string | null | undefined,
  projectName?: string | null,
  options?: { hideDefaultNumber?: boolean },
): CaptainHeaderDisplay {
  const trimmed = title.trim();
  const normalized = trimmed.toLowerCase();

  if (options?.hideDefaultNumber && isDefaultCaptainTitle(trimmed, projectName)) {
    return !projectId
      ? {
          badgeLabel: "Workspace Captain",
          showTitle: false,
          displayTitle: "Workspace Captain",
        }
      : {
          badgeLabel: "Captain",
          showTitle: false,
          displayTitle: "Captain",
        };
  }

  if (!projectId) {
    if (!trimmed || normalized === "workspace captain" || normalized === "new thread") {
      return {
        badgeLabel: "Workspace Captain",
        showTitle: false,
        displayTitle: trimmed || "Workspace Captain",
      };
    }
    if (
      normalized.startsWith("workspace captain ") ||
      normalized.startsWith("workspace captain#") ||
      normalized.startsWith("workspace captain·")
    ) {
      return {
        badgeLabel: null,
        showTitle: true,
        displayTitle: trimmed,
      };
    }
    return {
      badgeLabel: "Workspace Captain",
      showTitle: true,
      displayTitle: trimmed,
    };
  }

  const normalizedProject = (projectName ?? "").trim().toLowerCase();
  if (
    !trimmed ||
    normalized === "captain" ||
    (normalizedProject &&
      (normalized === `${normalizedProject} captain` ||
        normalized === `captain · ${normalizedProject}` ||
        normalized === `captain - ${normalizedProject}`))
  ) {
    return {
      badgeLabel: "Captain",
      showTitle: false,
      displayTitle: trimmed || "Captain",
    };
  }

  if (
    normalized.startsWith("captain · ") ||
    normalized.startsWith("captain - ") ||
    normalized.startsWith("captain #") ||
    (normalizedProject &&
      (normalized.startsWith(`${normalizedProject} captain `) ||
        normalized.startsWith(`${normalizedProject} captain#`)))
  ) {
    return {
      badgeLabel: null,
      showTitle: true,
      displayTitle: trimmed,
    };
  }

  return {
    badgeLabel: "Captain",
    showTitle: true,
    displayTitle: trimmed,
  };
}

/**
 * Picks the next non-colliding Captain title when creating a new Captain
 * session (e.g. "Workspace Captain", "Workspace Captain 2", "helix-acp Captain 2").
 */
export function getNextCaptainTitle(
  baseTitle: string,
  existingTitles: Iterable<string>,
): string {
  const taken = new Set<string>();
  for (const t of existingTitles) {
    taken.add(t.trim().toLowerCase());
  }
  const baseNormalized = baseTitle.trim().toLowerCase();
  if (!taken.has(baseNormalized)) {
    return baseTitle;
  }
  let n = 2;
  while (
    taken.has(`${baseNormalized} ${n}`) ||
    taken.has(`${baseNormalized} #${n}`)
  ) {
    n += 1;
  }
  return `${baseTitle} ${n}`;
}

/**
 * Disambiguates multiple open Captain tabs that share an identical title
 * (e.g., two pre-existing "Workspace Captain" tabs -> "Workspace Captain" and
 * "Workspace Captain 2"). Unique tabs keep their original titles untouched.
 */
export function disambiguateCaptainTabTitles(
  sessions: Session[],
): Map<string, string> {
  const result = new Map<string, string>();
  const captainGroups = new Map<string, Session[]>();
  const allTitlesLower = new Set<string>();

  for (const s of sessions) {
    const key = s.title.trim().toLowerCase();
    allTitlesLower.add(key);
    if (s.session_kind === "captain") {
      const group = captainGroups.get(key);
      if (group) {
        group.push(s);
      } else {
        captainGroups.set(key, [s]);
      }
    }
  }

  for (const [key, group] of captainGroups.entries()) {
    if (group.length <= 1) continue;
    // Keep the first tab's base title; assign lowest unused number to duplicates
    result.set(group[0].id, group[0].title);
    let nextNum = 2;
    for (let i = 1; i < group.length; i += 1) {
      while (
        allTitlesLower.has(`${key} ${nextNum}`) ||
        allTitlesLower.has(`${key} #${nextNum}`)
      ) {
        nextNum += 1;
      }
      const label = `${group[i].title.trim()} ${nextNum}`;
      allTitlesLower.add(label.toLowerCase());
      result.set(group[i].id, label);
      nextNum += 1;
    }
  }

  return result;
}

/**
 * Returns true if a Captain session still has an auto-generated default title
 * (before the first user message auto-titles it or the user renames it).
 */
export function isDefaultCaptainTitle(
  title: string,
  projectName?: string | null,
): boolean {
  const normalized = title.trim().toLowerCase();
  if (!normalized) return true;
  if (
    normalized === "new thread" ||
    normalized === "workspace captain" ||
    normalized.startsWith("workspace captain #") ||
    normalized === "new workspace captain" ||
    normalized === "captain" ||
    normalized.startsWith("captain #")
  ) {
    return true;
  }
  if (
    normalized.startsWith("captain · ") ||
    normalized.startsWith("captain - ")
  ) {
    if (!projectName) return true;
    const normalizedProject = projectName.trim().toLowerCase();
    if (
      normalized === `captain · ${normalizedProject}` ||
      normalized === `captain - ${normalizedProject}` ||
      normalized.startsWith(`captain · ${normalizedProject} #`) ||
      normalized.startsWith(`captain - ${normalizedProject} #`)
    ) {
      return true;
    }
  }
  if (normalized.startsWith("new ") && normalized.endsWith(" captain")) {
    return true;
  }
  return false;
}

/**
 * Formats a Captain session title for the Simple Mode thread switcher, where
 * the scope subtitle ("Workspace" / project name) is already rendered below.
 */
export function formatCaptainSwitcherLabel(
  session: Session,
  projectName?: string | null,
): { title: string; isPlaceholder: boolean } {
  const trimmed = session.title.trim();
  if (isDefaultCaptainTitle(trimmed, projectName)) {
    return { title: "New thread", isPlaceholder: true };
  }
  return { title: trimmed, isPlaceholder: false };
}
