import { describe, expect, it } from "vitest";
import type { AgentSkill, ChatMacro } from "../types";
import {
  encodeChatBadgesForMessage,
  parseChatBadgesFromMessage,
  parseLegacySkillSlashMessage,
  resolveMacroBadgesForDisplay,
} from "./chatMessageBadges";

describe("chatMessageBadges utilities", () => {
  it("encodes and parses skill + macro badges including --> escaping", () => {
    const encoded = encodeChatBadgesForMessage(
      {
        skill: { name: "gitnexus-pr-review", description: "Review PRs" },
        macros: [
          {
            trigger: "tellmeajoke",
            description: "Tell a joke",
            expandedText: "Tell a joke about south africa --> make it clean",
          },
        ],
      },
      "south africa",
    );

    expect(encoded).toContain("<!--HELIX_CHAT_BADGES:");
    expect(encoded.endsWith("\nsouth africa")).toBe(true);

    const parsed = parseChatBadgesFromMessage(encoded);
    expect(parsed.cleanContent).toBe("south africa");
    expect(parsed.badges).toEqual({
      skill: { name: "gitnexus-pr-review", description: "Review PRs" },
      macros: [
        {
          trigger: "tellmeajoke",
          description: "Tell a joke",
          expandedText: "Tell a joke about south africa --> make it clean",
        },
      ],
    });
  });

  it("returns original content when no badges are present", () => {
    expect(encodeChatBadgesForMessage({}, "hello world")).toBe("hello world");
    expect(parseChatBadgesFromMessage("hello world")).toEqual({
      badges: null,
      cleanContent: "hello world",
    });
  });

  it("parses legacy /skill-name messages against discovered skills", () => {
    const skills: AgentSkill[] = [
      {
        skillKey: "project:agents:gitnexus-pr-review",
        name: "gitnexus-pr-review",
        description: "Review pull requests",
        scope: "project",
        source: "agents",
        isWritable: true,
        enabled: true,
        shadowedBy: null,
        filePath: "/repo/.agents/skills/gitnexus-pr-review/SKILL.md",
        baseDir: "/repo/.agents/skills/gitnexus-pr-review",
        paths: [],
        metadata: {},
        disableModelInvocation: false,
        resources: { scripts: [], references: [], assets: [] },
        warnings: [],
      },
    ];

    expect(
      parseLegacySkillSlashMessage("/gitnexus-pr-review PR #42", skills),
    ).toEqual({
      skill: {
        name: "gitnexus-pr-review",
        description: "Review pull requests",
      },
      cleanContent: "PR #42",
    });

    expect(parseLegacySkillSlashMessage("/unknown-cmd", skills)).toEqual({
      skill: null,
      cleanContent: "/unknown-cmd",
    });
  });

  it("resolves macro badges from attached chips and inline leading !trigger", () => {
    const jokeMacro: ChatMacro = {
      id: "m1",
      trigger: "tellmeajoke",
      description: "Tell a joke about a topic",
      template: "Please tell me a clean, funny joke about {{args}}.",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };

    expect(
      resolveMacroBadgesForDisplay(
        [jokeMacro],
        "south africa",
        [jokeMacro],
        "Please tell me a clean, funny joke about south africa.",
      ),
    ).toEqual({
      macros: [
        {
          trigger: "tellmeajoke",
          description: "Tell a joke about a topic",
          expandedText:
            "Please tell me a clean, funny joke about south africa.",
        },
      ],
      displayText: "south africa",
    });

    expect(
      resolveMacroBadgesForDisplay(
        [],
        "!tellmeajoke south africa",
        [jokeMacro],
        "Please tell me a clean, funny joke about south africa.",
      ),
    ).toEqual({
      macros: [
        {
          trigger: "tellmeajoke",
          description: "Tell a joke about a topic",
          expandedText:
            "Please tell me a clean, funny joke about south africa.",
        },
      ],
      displayText: "south africa",
    });
  });

  it("round-trips slash command badges alone and combined with skill/macro badges", () => {
    const encoded = encodeChatBadgesForMessage(
      {
        command: { name: "swarm", description: "Run parallel workers" },
      },
      "Audit this repo",
    );
    expect(parseChatBadgesFromMessage(encoded)).toEqual({
      badges: {
        command: { name: "swarm", description: "Run parallel workers" },
      },
      cleanContent: "Audit this repo",
    });

    const commandOnly = encodeChatBadgesForMessage(
      { command: { name: "compact" } },
      "",
    );
    expect(parseChatBadgesFromMessage(commandOnly)).toEqual({
      badges: { command: { name: "compact" } },
      cleanContent: "",
    });
  });
});
