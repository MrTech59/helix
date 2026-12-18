import type { AgentSkill, ChatMacro } from "../types";

export interface SentMacroBadge {
  trigger: string;
  description?: string;
  expandedText: string;
}

export interface SentSkillBadge {
  name: string;
  description?: string;
}

export interface SentCommandBadge {
  name: string;
  description?: string;
}

export interface ChatMessageBadges {
  macros?: SentMacroBadge[];
  skill?: SentSkillBadge;
  command?: SentCommandBadge;
}

const BADGES_PREFIX = "<!--HELIX_CHAT_BADGES:";
const BADGES_SUFFIX = "-->";

export function encodeChatBadgesForMessage(
  badges: ChatMessageBadges,
  userText: string,
): string {
  const hasMacros = Boolean(badges.macros && badges.macros.length > 0);
  const hasSkill = Boolean(badges.skill);
  const hasCommand = Boolean(badges.command);
  if (!hasMacros && !hasSkill && !hasCommand) return userText;

  const normalized: ChatMessageBadges = {};
  if (hasMacros) normalized.macros = badges.macros;
  if (hasSkill) normalized.skill = badges.skill;
  if (hasCommand) normalized.command = badges.command;

  // Escape `-->` inside JSON string values so it can never terminate the HTML comment early.
  const payload = JSON.stringify(normalized).replace(/-->/g, "--\\u003e");
  const trimmed = userText.trim();
  return trimmed
    ? `${BADGES_PREFIX}${payload}${BADGES_SUFFIX}\n${trimmed}`
    : `${BADGES_PREFIX}${payload}${BADGES_SUFFIX}`;
}

export function parseChatBadgesFromMessage(content: string): {
  badges: ChatMessageBadges | null;
  cleanContent: string;
} {
  if (!content.startsWith(BADGES_PREFIX)) {
    return { badges: null, cleanContent: content };
  }
  const endIdx = content.indexOf(BADGES_SUFFIX, BADGES_PREFIX.length);
  if (endIdx === -1) {
    return { badges: null, cleanContent: content };
  }
  const jsonStr = content.slice(BADGES_PREFIX.length, endIdx);
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    return { badges: null, cleanContent: content };
  }
  if (!parsed || typeof parsed !== "object") {
    return { badges: null, cleanContent: content };
  }

  const obj = parsed as Record<string, unknown>;
  const badges: ChatMessageBadges = {};

  if (Array.isArray(obj.macros)) {
    const validMacros = obj.macros.filter(
      (m): m is SentMacroBadge =>
        Boolean(
          m &&
            typeof m === "object" &&
            typeof (m as SentMacroBadge).trigger === "string" &&
            typeof (m as SentMacroBadge).expandedText === "string",
        ),
    );
    if (validMacros.length > 0) {
      badges.macros = validMacros;
    }
  }

  if (
    obj.skill &&
    typeof obj.skill === "object" &&
    typeof (obj.skill as SentSkillBadge).name === "string"
  ) {
    badges.skill = obj.skill as SentSkillBadge;
  }

  if (
    obj.command &&
    typeof obj.command === "object" &&
    typeof (obj.command as SentCommandBadge).name === "string"
  ) {
    badges.command = obj.command as SentCommandBadge;
  }

  if (!badges.macros && !badges.skill && !badges.command) {
    return { badges: null, cleanContent: content };
  }

  const cleanContent = content
    .slice(endIdx + BADGES_SUFFIX.length)
    .replace(/^\r?\n/, "");
  return { badges, cleanContent };
}

/**
 * Fallback parser for legacy `/skill-name [args]` user messages persisted before
 * structured chat badges were added.
 */
export function parseLegacySkillSlashMessage(
  content: string,
  agentSkills: AgentSkill[],
): { skill: SentSkillBadge | null; cleanContent: string } {
  const trimmed = content.trim();
  const match = trimmed.match(/^\/([a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/);
  if (!match) {
    return { skill: null, cleanContent: content };
  }
  const [, rawName, rest = ""] = match;
  const matched = agentSkills.find(
    (s) => !s.shadowedBy && s.name.toLowerCase() === rawName.toLowerCase(),
  );
  if (!matched) {
    return { skill: null, cleanContent: content };
  }
  return {
    skill: {
      name: matched.name,
      description: matched.description || undefined,
    },
    cleanContent: rest.trim(),
  };
}

/**
 * Build SentMacroBadge metadata for attached macros or a leading inline `!trigger [args]`.
 * Returns both the badge list and the clean user-authored text (without the expanded template).
 */
export function resolveMacroBadgesForDisplay(
  attachedMacros: ChatMacro[],
  rawText: string,
  allMacros: ChatMacro[],
  expandedText: string,
): { macros: SentMacroBadge[]; displayText: string } {
  const trimmedRaw = rawText.trim();
  if (attachedMacros.length > 0) {
    return {
      macros: attachedMacros.map((m) => ({
        trigger: m.trigger,
        description: m.description || undefined,
        expandedText:
          attachedMacros.length === 1
            ? expandedText
            : m.template.replace(/\{\{args\}\}/g, "").trim(),
      })),
      displayText: trimmedRaw,
    };
  }

  const leading = trimmedRaw.match(/^!([a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/);
  if (leading) {
    const [, rawTrigger, rest = ""] = leading;
    const matched = allMacros.find(
      (m) => m.trigger.toLowerCase() === rawTrigger.toLowerCase(),
    );
    if (matched) {
      return {
        macros: [
          {
            trigger: matched.trigger,
            description: matched.description || undefined,
            expandedText,
          },
        ],
        displayText: rest.trim(),
      };
    }
  }

  return { macros: [], displayText: expandedText };
}
