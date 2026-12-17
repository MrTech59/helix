import type { ChatMacro } from "../types";

export interface ActiveMacroToken {
  start: number;
  end: number;
  query: string;
}

/**
 * Detect an active `!macro` token at the cursor position.
 * Only triggers at start-of-input or immediately after whitespace.
 */
export function findActiveMacroToken(
  input: string,
  cursorPos: number,
): ActiveMacroToken | null {
  if (cursorPos <= 0 || cursorPos > input.length) return null;
  const beforeCursor = input.slice(0, cursorPos);
  const match = beforeCursor.match(/(?:^|\s)!([a-zA-Z0-9_-]*)$/);
  if (!match) return null;
  const query = match[1];
  const bangIndex = cursorPos - query.length - 1;
  if (bangIndex < 0 || input[bangIndex] !== "!") return null;
  return {
    start: bangIndex,
    end: cursorPos,
    query,
  };
}

export function filterChatMacros(
  macros: ChatMacro[],
  rawQuery: string,
): ChatMacro[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return macros;

  const ranked: Array<{ macro: ChatMacro; rank: number; index: number }> = [];
  macros.forEach((macro, index) => {
    const trigger = macro.trigger.toLowerCase();
    const desc = macro.description.toLowerCase();
    const template = macro.template.toLowerCase();

    let rank: number | null = null;
    if (trigger === query) {
      rank = 0;
    } else if (trigger.startsWith(query)) {
      rank = 1;
    } else if (trigger.includes(query)) {
      rank = 2;
    } else if (desc.includes(query) || template.includes(query)) {
      rank = 3;
    }

    if (rank !== null) {
      ranked.push({ macro, rank, index });
    }
  });

  ranked.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return ranked.map((r) => r.macro);
}

export function stripActiveMacroToken(
  input: string,
  token: ActiveMacroToken,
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

export function composeMessageWithMacros(
  attachedMacros: ChatMacro[],
  rawText: string,
  allMacros: ChatMacro[],
): string {
  const expandedText = expandMacrosInMessage(rawText, allMacros).trim();
  if (attachedMacros.length === 0) {
    return expandedText;
  }

  if (
    attachedMacros.length === 1 &&
    attachedMacros[0].template.includes("{{args}}")
  ) {
    return attachedMacros[0].template
      .replace(/\{\{args\}\}/g, expandedText)
      .trim();
  }

  const macroBlocks = attachedMacros
    .map((m) => m.template.replace(/\{\{args\}\}/g, "").trim())
    .filter(Boolean);

  if (!expandedText) {
    return macroBlocks.join("\n\n");
  }
  return [...macroBlocks, expandedText].join("\n\n");
}

export function replaceActiveMacroToken(
  input: string,
  token: ActiveMacroToken,
  macro: ChatMacro,
): { nextInput: string; nextCursor: number } {
  const before = input.slice(0, token.start);
  const after = input.slice(token.end);
  const placeholderIdx = macro.template.indexOf("{{args}}");
  if (placeholderIdx >= 0) {
    const cleaned = macro.template.replace(/\{\{args\}\}/g, "");
    const nextInput = `${before}${cleaned}${after}`;
    return {
      nextInput,
      nextCursor: before.length + placeholderIdx,
    };
  }
  const needsTrailingSpace =
    after.length === 0 ? " " : !/^\s/.test(after) ? " " : "";
  const nextInput = `${before}${macro.template}${needsTrailingSpace}${after}`;
  return {
    nextInput,
    nextCursor: before.length + macro.template.length + needsTrailingSpace.length,
  };
}

/**
 * Expand `!trigger` macros in a message before sending.
 * - If the message begins with `!<trigger>` matching a macro that uses `{{args}}`,
 *   substitutes the remainder of the message into `{{args}}`.
 * - Otherwise replaces any standalone `!<trigger>` tokens matching known macros.
 */
export function expandMacrosInMessage(
  input: string,
  macros: ChatMacro[],
): string {
  if (!input || macros.length === 0 || !input.includes("!")) {
    return input;
  }

  const byTrigger = new Map<string, ChatMacro>();
  for (const m of macros) {
    byTrigger.set(m.trigger.toLowerCase(), m);
  }

  const leading = input.match(/^(\s*)!([a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/);
  if (leading) {
    const [, indent, rawTrigger, rest = ""] = leading;
    const matched = byTrigger.get(rawTrigger.toLowerCase());
    if (matched) {
      if (matched.template.includes("{{args}}")) {
        return `${indent}${matched.template.replace(/\{\{args\}\}/g, rest.trim())}`.trim();
      }
      const trimmedRest = rest.trim();
      if (!trimmedRest) {
        return `${indent}${matched.template}`;
      }
      // Also expand any other inline macros in the rest of the message
      const expandedRest = expandInlineMacros(trimmedRest, byTrigger);
      return `${indent}${matched.template} ${expandedRest}`;
    }
  }

  return expandInlineMacros(input, byTrigger);
}

function expandInlineMacros(
  input: string,
  byTrigger: Map<string, ChatMacro>,
): string {
  return input.replace(
    /(^|\s)!([a-zA-Z0-9_-]+)(?=$|[\s.,!?;:)])/g,
    (full, prefix: string, rawTrigger: string) => {
      const matched = byTrigger.get(rawTrigger.toLowerCase());
      if (!matched) return full;
      const expanded = matched.template.replace(/\{\{args\}\}/g, "").trim();
      return `${prefix}${expanded}`;
    },
  );
}
