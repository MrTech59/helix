import { describe, expect, it } from "vitest";
import type { Session } from "../types";
import {
  disambiguateCaptainTabTitles,
  getCaptainHeaderDisplay,
  getNextCaptainTitle,
} from "./captainTitle";

function makeSession(overrides: Partial<Session>): Session {
  return {
    id: "s-1",
    project_id: null,
    title: "Workspace Captain",
    agent_connection_id: null,
    acp_session_id: null,
    session_kind: "captain",
    created_at: "2026-12-25T00:00:00Z",
    updated_at: "2026-12-25T00:00:00Z",
    ...overrides,
  };
}

describe("getCaptainHeaderDisplay", () => {
  it("hides duplicate title for default Workspace Captain", () => {
    expect(getCaptainHeaderDisplay("Workspace Captain", null)).toEqual({
      badgeLabel: "Workspace Captain",
      showTitle: false,
      displayTitle: "Workspace Captain",
    });
  });

  it("uses icon-only badge for numbered Workspace Captain to avoid repeating prefix", () => {
    expect(getCaptainHeaderDisplay("Workspace Captain #2", null)).toEqual({
      badgeLabel: null,
      showTitle: true,
      displayTitle: "Workspace Captain #2",
    });
  });

  it("keeps both badge and custom title for renamed Workspace Captain", () => {
    expect(getCaptainHeaderDisplay("Remote workers", null)).toEqual({
      badgeLabel: "Workspace Captain",
      showTitle: true,
      displayTitle: "Remote workers",
    });
  });

  it("hides duplicate title for default Project Captain when projectName matches", () => {
    expect(
      getCaptainHeaderDisplay("helix-acp Captain", "proj-1", "helix-acp"),
    ).toEqual({
      badgeLabel: "Captain",
      showTitle: false,
      displayTitle: "helix-acp Captain",
    });
    expect(
      getCaptainHeaderDisplay("Captain · helix-acp", "proj-1", "helix-acp"),
    ).toEqual({
      badgeLabel: "Captain",
      showTitle: false,
      displayTitle: "Captain · helix-acp",
    });
  });

  it("uses icon-only badge for numbered Project Captain to avoid repeating prefix", () => {
    expect(
      getCaptainHeaderDisplay("helix-acp Captain 2", "proj-1", "helix-acp"),
    ).toEqual({
      badgeLabel: null,
      showTitle: true,
      displayTitle: "helix-acp Captain 2",
    });
  });

  it("keeps badge and custom title for renamed Project Captain", () => {
    expect(
      getCaptainHeaderDisplay("Auth refactor", "proj-1", "helix-acp"),
    ).toEqual({
      badgeLabel: "Captain",
      showTitle: true,
      displayTitle: "Auth refactor",
    });
  });

  it("hides #2 suffix in Simple Mode when hideDefaultNumber is enabled", () => {
    expect(
      getCaptainHeaderDisplay("Captain · helix-acp #2", "proj-1", "helix-acp", {
        hideDefaultNumber: true,
      }),
    ).toEqual({
      badgeLabel: "Captain",
      showTitle: false,
      displayTitle: "Captain",
    });
    expect(
      getCaptainHeaderDisplay("Workspace Captain #2", null, undefined, {
        hideDefaultNumber: true,
      }),
    ).toEqual({
      badgeLabel: "Workspace Captain",
      showTitle: false,
      displayTitle: "Workspace Captain",
    });
  });
});

describe("getNextCaptainTitle", () => {
  it("returns base title when unused and increments number when collisions exist", () => {
    expect(getNextCaptainTitle("Workspace Captain", [])).toBe(
      "Workspace Captain",
    );
    expect(
      getNextCaptainTitle("Workspace Captain", ["Workspace Captain"]),
    ).toBe("Workspace Captain 2");
    expect(
      getNextCaptainTitle("Workspace Captain", [
        "workspace captain",
        "Workspace Captain 2",
      ]),
    ).toBe("Workspace Captain 3");
    expect(
      getNextCaptainTitle("helix-acp Captain", ["helix-acp Captain"]),
    ).toBe("helix-acp Captain 2");
  });
});

describe("disambiguateCaptainTabTitles", () => {
  it("numbers duplicate open Captain tabs while skipping already-taken numbers", () => {
    const sessions: Session[] = [
      makeSession({ id: "c1", title: "Workspace Captain" }),
      makeSession({ id: "c2", title: "Workspace Captain" }),
      makeSession({ id: "c3", title: "Workspace Captain 2" }),
      makeSession({ id: "c4", title: "Workspace Captain" }),
      makeSession({ id: "r1", title: "New chat", session_kind: "standard" }),
      makeSession({ id: "r2", title: "New chat", session_kind: "standard" }),
    ];

    const map = disambiguateCaptainTabTitles(sessions);
    expect(map.get("c1")).toBe("Workspace Captain");
    expect(map.get("c2")).toBe("Workspace Captain 3");
    expect(map.get("c4")).toBe("Workspace Captain 4");
    expect(map.has("c3")).toBe(false);
    expect(map.has("r1")).toBe(false);
    expect(map.has("r2")).toBe(false);
  });
});
