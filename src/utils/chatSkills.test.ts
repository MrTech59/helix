import { describe, expect, it } from "vitest";
import type { AgentSkill } from "../types";
import {
  filterAgentSkills,
  findActiveSkillToken,
  resolveSkillInvocation,
  stripActiveSkillToken,
} from "./chatSkills";

const makeSkill = (overrides: Partial<AgentSkill>): AgentSkill => ({
  skillKey: "global:agents:default",
  name: "default",
  description: "Default skill",
  scope: "global",
  source: "agents",
  isWritable: true,
  enabled: true,
  shadowedBy: null,
  filePath: "/home/.agents/skills/default/SKILL.md",
  baseDir: "/home/.agents/skills/default",
  paths: [],
  metadata: {},
  disableModelInvocation: false,
  resources: { scripts: [], references: [], assets: [] },
  warnings: [],
  ...overrides,
});

describe("chatSkills utilities", () => {
  it("detects $skill tokens at start of input or after whitespace", () => {
    expect(findActiveSkillToken("$", 1)).toEqual({
      start: 0,
      end: 1,
      query: "",
    });
    expect(findActiveSkillToken("$git", 4)).toEqual({
      start: 0,
      end: 4,
      query: "git",
    });
    expect(findActiveSkillToken("please run $code-rev", 20)).toEqual({
      start: 11,
      end: 20,
      query: "code-rev",
    });
    // Mid-word $ does not trigger
    expect(findActiveSkillToken("price$10", 8)).toBeNull();
  });

  it("filters and ranks enabled, non-shadowed skills", () => {
    const skills: AgentSkill[] = [
      makeSkill({
        skillKey: "project:agents:gitnexus-pr-review",
        name: "gitnexus-pr-review",
        description: "Review pull requests with GitNexus",
        scope: "project",
      }),
      makeSkill({
        skillKey: "global:agents:pr",
        name: "pr",
        description: "Short PR helper",
      }),
      makeSkill({
        skillKey: "global:agents:disabled-pr",
        name: "disabled-pr",
        description: "Disabled skill",
        enabled: false,
      }),
      makeSkill({
        skillKey: "global:claude:pr",
        name: "shadowed-pr",
        description: "Shadowed skill",
        shadowedBy: "project:agents:pr",
      }),
    ];

    expect(filterAgentSkills(skills, "").map((s) => s.name)).toEqual([
      "gitnexus-pr-review",
      "pr",
    ]);
    expect(filterAgentSkills(skills, "pr").map((s) => s.name)).toEqual([
      "pr",
      "gitnexus-pr-review",
    ]);
  });

  it("strips active $skill token cleanly", () => {
    const token = findActiveSkillToken("check $git now", 10)!;
    expect(stripActiveSkillToken("check $git now", token)).toEqual({
      nextInput: "check now",
      nextCursor: 6,
    });
  });

  it("resolves skill from attached chip or leading inline $skill-name", () => {
    const review = makeSkill({
      skillKey: "project:agents:code-review",
      name: "code-review",
      description: "Review diffs",
    });

    expect(resolveSkillInvocation(review, "  src/app.ts  ", [review])).toEqual({
      skill: review,
      remainingText: "src/app.ts",
    });

    expect(
      resolveSkillInvocation(null, "$code-review check auth.rs", [review]),
    ).toEqual({
      skill: review,
      remainingText: "check auth.rs",
    });

    expect(
      resolveSkillInvocation(null, "$unknown-skill hello", [review]),
    ).toEqual({
      skill: null,
      remainingText: "$unknown-skill hello",
    });
  });
});
