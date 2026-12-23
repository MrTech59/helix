import { describe, expect, it } from "vitest";
import {
  encodeDiffCommentsForMessage,
  formatDiffCommentsForAgent,
  formatDiffLineRange,
  formatFailingChecksPrompt,
  formatPrReviewThreadsPrompt,
  parseDiffCommentsFromMessage,
  parseUnifiedDiff,
  type DiffLineComment,
} from "./diffComments";

describe("diffComments", () => {
  const sampleSingle: DiffLineComment = {
    id: "dn-1",
    filePath: "src/components/App.tsx",
    side: "new",
    startLine: 42,
    endLine: 42,
    codeSnippet: "+const value = compute(input);",
    comment: "Handle null input before calling compute.",
  };

  const sampleRangeOld: DiffLineComment = {
    id: "dn-2",
    filePath: "src/utils/auth.ts",
    side: "old",
    startLine: 10,
    endLine: 13,
    codeSnippet: "-if (!token) return;\n-validate(token);",
    comment: "Keep this token validation guard.",
  };

  it("encodes and parses diff comments without leaking metadata into cleanContent", () => {
    const encoded = encodeDiffCommentsForMessage(
      [sampleSingle, sampleRangeOld],
      "Please fix these",
    );
    expect(encoded.startsWith("<!--HELIX_DIFF_COMMENTS:")).toBe(true);

    const parsed = parseDiffCommentsFromMessage(encoded);
    expect(parsed.comments).toEqual([sampleSingle, sampleRangeOld]);
    expect(parsed.cleanContent).toBe("Please fix these");

    const notesOnly = encodeDiffCommentsForMessage([sampleSingle], "");
    const parsedOnly = parseDiffCommentsFromMessage(notesOnly);
    expect(parsedOnly.comments).toEqual([sampleSingle]);
    expect(parsedOnly.cleanContent).toBe("");

    const plain = parseDiffCommentsFromMessage("Just a normal prompt");
    expect(plain.comments).toEqual([]);
    expect(plain.cleanContent).toBe("Just a normal prompt");
  });

  it("formats line ranges and structured agent prompts cleanly", () => {
    expect(formatDiffLineRange(sampleSingle)).toBe("L42");
    expect(formatDiffLineRange(sampleRangeOld)).toBe("L10-L13 (old)");

    const prompt = formatDiffCommentsForAgent([sampleSingle, sampleRangeOld]);
    expect(prompt).toContain("2 diff review notes");
    expect(prompt).toContain("`src/components/App.tsx:L42`");
    expect(prompt).toContain("+const value = compute(input);");
    expect(prompt).toContain("Handle null input before calling compute.");
    expect(prompt).toContain("`src/utils/auth.ts:L10-L13 (old)`");
    expect(prompt).toContain("Keep this token validation guard.");
  });

  it("parses unified diffs into hunks with accurate old/new line numbers and revert patches", () => {
    const diffLines = [
      "@@ -10,3 +10,4 @@ function demo() {",
      " const a = 1;",
      "-const b = 2;",
      "+const b = 3;",
      "+const c = 4;",
      " return a + b;",
      "@@ -25 +26 @@",
      "-oldFooter();",
      "+newFooter();",
    ];
    const { hunks, parsedLines } = parseUnifiedDiff(diffLines);
    expect(hunks).toHaveLength(2);
    expect(hunks[0].oldStart).toBe(10);
    expect(hunks[0].newStart).toBe(10);
    expect(hunks[0].patch).toContain("@@ -10,3 +10,4 @@ function demo() {");
    expect(hunks[0].patch).toContain("-const b = 2;");
    expect(hunks[0].patch).not.toContain("-oldFooter();");

    expect(hunks[1].oldStart).toBe(25);
    expect(hunks[1].oldCount).toBe(1);
    expect(hunks[1].newStart).toBe(26);
    expect(hunks[1].newCount).toBe(1);

    // Check line numbering on hunk 0 lines
    const contextLine = parsedLines[1];
    expect(contextLine).toMatchObject({ type: "context", oldLine: 10, newLine: 10 });
    const delLine = parsedLines[2];
    expect(delLine).toMatchObject({ type: "del", oldLine: 11, newLine: null });
    const addLine1 = parsedLines[3];
    expect(addLine1).toMatchObject({ type: "add", oldLine: null, newLine: 11 });
    const addLine2 = parsedLines[4];
    expect(addLine2).toMatchObject({ type: "add", oldLine: null, newLine: 12 });
    const contextAfter = parsedLines[5];
    expect(contextAfter).toMatchObject({ type: "context", oldLine: 12, newLine: 13 });
  });

  it("formats failing CI checks and unresolved PR review threads for the agent", () => {
    const ciPrompt = formatFailingChecksPrompt({
      prNumber: 42,
      prTitle: "Add inline diff annotations",
      prUrl: "https://github.com/org/repo/pull/42",
      headBranch: "feat/diff-notes",
      totalChecks: 3,
      failingCount: 1,
      failingChecks: [
        {
          name: "vitest",
          status: "completed",
          conclusion: "failure",
          summary: "1 test failed",
          logExcerpt: "AssertionError: expected 1 to be 2",
          url: "https://github.com/org/repo/actions/runs/99",
        },
      ],
    });
    expect(ciPrompt).toContain('PR #42 ("Add inline diff annotations"');
    expect(ciPrompt).toContain("vitest (failure)");
    expect(ciPrompt).toContain("AssertionError: expected 1 to be 2");

    const threadsPrompt = formatPrReviewThreadsPrompt({
      prNumber: 42,
      prTitle: "Add inline diff annotations",
      prUrl: "https://github.com/org/repo/pull/42",
      headBranch: "feat/diff-notes",
      unresolvedCount: 1,
      threads: [
        {
          threadId: "t1",
          filePath: "src/components/DiffReviewPanel.tsx",
          line: 88,
          author: { login: "alice", displayName: "Alice" },
          body: "Please memoize this calculation.",
          isResolved: false,
          isOutdated: false,
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
          replies: [
            {
              id: "r1",
              author: { login: "bob" },
              body: "Agreed, will wrap in useMemo.",
              createdAt: "2026-01-01T01:00:00Z",
              updatedAt: "2026-01-01T01:00:00Z",
            },
          ],
        },
      ],
    });
    expect(threadsPrompt).toContain("Unresolved review threads (1)");
    expect(threadsPrompt).toContain("`src/components/DiffReviewPanel.tsx:88` — Alice");
    expect(threadsPrompt).toContain("Please memoize this calculation.");
    expect(threadsPrompt).toContain("**bob**: Agreed, will wrap in useMemo.");
  });
});
