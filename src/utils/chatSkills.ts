import type { AgentSkill } from "../types";

export interface ActiveSkillToken {
  start: number;
  end: number;
  query: string;
}

/**
 * Detect an active `$skill` token at the cursor position.
 * Only triggers at start-of-input or immediately after whitespace.
 */
export function findActiveSkillToken(
  input: string,
  cursorPos: number,
): ActiveSkillToken | null {
  if (cursorPos <= 0 || cursorPos > input.length) return null;
  const beforeCursor = input.slice(0, cursorPos);
  const match = beforeCursor.match(/(?:^|\s)\$([a-zA-Z0-9_-]*)$/);
  if (!match) return null;
  const query = match[1];
  const dollarIndex = cursorPos - query.length - 1;
  if (dollarIndex < 0 || input[dollarIndex] !== "$") return null;
  return {
    start: dollarIndex,
    end: cursorPos,
    query,
  };
}

export function getSelectableAgentSkills(skills: AgentSkill[]): AgentSkill[] {
  return skills.filter((s) => !s.shadowedBy && s.enabled);
}

export function filterAgentSkills(
  skills: AgentSkill[],
  rawQuery: string,
): AgentSkill[] {
  const selectable = getSelectableAgentSkills(skills);
  const query = rawQuery.trim().toLowerCase();
  if (!query) return selectable;

  const ranked: Array<{ skill: AgentSkill; rank: number; index: number }> = [];
  selectable.forEach((skill, index) => {
    const name = skill.name.toLowerCase();
    const desc = skill.description.toLowerCase();

    let rank: number | null = null;
    if (name === query) {
      rank = 0;
    } else if (name.startsWith(query)) {
      rank = 1;
    } else if (name.includes(query)) {
      rank = 2;
    } else if (desc.includes(query)) {
      rank = 3;
    }

    if (rank !== null) {
      ranked.push({ skill, rank, index });
    }
  });

  ranked.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return ranked.map((r) => r.skill);
}

export function stripActiveSkillToken(
  input: string,
  token: ActiveSkillToken,
): { nextInput: string; nextCursor: number } {
  const before = input.slice(0, token.start);
  const after = input.slice(token.end);
  if (before.endsWith(" ") && after.startsWith(" ")) {
    return {
      nextInput: `${before}${after.slice(1)}`,
      nextCursor: before.length,
    };
  }
  if (!before && after.startsWith(" ")) {
    return {
      nextInput: after.slice(1),
      nextCursor: 0,
    };
  }
  return {
    nextInput: `${before}${after}`,
    nextCursor: before.length,
  };
}

/**
 * Resolve a skill invocation from either an attached composer skill chip
 * or an inline leading `$skill-name [args]` typed directly into the composer.
 */
export function resolveSkillInvocation(
  attachedSkill: AgentSkill | null,
  rawText: string,
  allSkills: AgentSkill[],
): { skill: AgentSkill | null; remainingText: string } {
  const trimmed = rawText.trim();
  if (attachedSkill) {
    return { skill: attachedSkill, remainingText: trimmed };
  }

  const leading = trimmed.match(/^\$([a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/);
  if (leading) {
    const [, rawName, rest = ""] = leading;
    const matched = getSelectableAgentSkills(allSkills).find(
      (s) => s.name.toLowerCase() === rawName.toLowerCase(),
    );
    if (matched) {
      return { skill: matched, remainingText: rest.trim() };
    }
  }

  return { skill: null, remainingText: trimmed };
}
