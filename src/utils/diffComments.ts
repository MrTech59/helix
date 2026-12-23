import type {
  PullRequestCheckFeedback,
  PullRequestReviewThreadsResponse,
} from "../types";

export type DiffLineSide = "old" | "new";

export interface DiffLineComment {
  id: string;
  filePath: string;
  side: DiffLineSide;
  startLine: number;
  endLine: number;
  codeSnippet: string;
  comment: string;
}

const DIFF_COMMENTS_PREFIX = "<!--HELIX_DIFF_COMMENTS:";
const DIFF_COMMENTS_SUFFIX = "-->";

export function createDiffCommentId(): string {
  return `diff-note-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function formatDiffLineRange(
  comment: Pick<DiffLineComment, "startLine" | "endLine" | "side">,
): string {
  const start = Math.min(comment.startLine, comment.endLine);
  const end = Math.max(comment.startLine, comment.endLine);
  const base = start === end ? `L${start}` : `L${start}-L${end}`;
  return comment.side === "old" ? `${base} (old)` : base;
}

export function encodeDiffCommentsForMessage(
  comments: DiffLineComment[],
  userText: string,
): string {
  if (comments.length === 0) return userText;
  const payload = JSON.stringify(comments);
  const trimmed = userText.trim();
  return trimmed
    ? `${DIFF_COMMENTS_PREFIX}${payload}${DIFF_COMMENTS_SUFFIX}\n${trimmed}`
    : `${DIFF_COMMENTS_PREFIX}${payload}${DIFF_COMMENTS_SUFFIX}`;
}

export function parseDiffCommentsFromMessage(content: string): {
  comments: DiffLineComment[];
  cleanContent: string;
} {
  if (!content.startsWith(DIFF_COMMENTS_PREFIX)) {
    return { comments: [], cleanContent: content };
  }
  const endIdx = content.indexOf(DIFF_COMMENTS_SUFFIX, DIFF_COMMENTS_PREFIX.length);
  if (endIdx === -1) {
    return { comments: [], cleanContent: content };
  }
  const jsonStr = content.slice(DIFF_COMMENTS_PREFIX.length, endIdx);
  let comments: DiffLineComment[] = [];
  try {
    const parsed = JSON.parse(jsonStr);
    if (Array.isArray(parsed)) {
      comments = parsed.filter(
        (c): c is DiffLineComment =>
          Boolean(
            c &&
              typeof c === "object" &&
              typeof c.filePath === "string" &&
              (c.side === "old" || c.side === "new") &&
              typeof c.startLine === "number" &&
              typeof c.endLine === "number" &&
              typeof c.comment === "string",
          ),
      );
    }
  } catch {
    return { comments: [], cleanContent: content };
  }
  const cleanContent = content
    .slice(endIdx + DIFF_COMMENTS_SUFFIX.length)
    .replace(/^\r?\n/, "");
  return { comments, cleanContent };
}

export function formatDiffCommentsForAgent(comments: DiffLineComment[]): string {
  if (comments.length === 0) return "";
  const header = `Please address the following ${comments.length === 1 ? "diff review note" : `${comments.length} diff review notes`}:`;
  const blocks = comments.map((c, idx) => {
    const loc = `${c.filePath}:${formatDiffLineRange(c)}`;
    const snippet = c.codeSnippet.trimEnd();
    const parts = [`${idx + 1}. \`${loc}\``];
    if (snippet) {
      parts.push("```\n" + snippet + "\n```");
    }
    parts.push(`Feedback: ${c.comment.trim()}`);
    return parts.join("\n");
  });
  return `${header}\n\n${blocks.join("\n\n")}`;
}

export interface ParsedDiffLine {
  rawIndex: number;
  raw: string;
  type: "hunk" | "add" | "del" | "context" | "meta";
  oldLine: number | null;
  newLine: number | null;
  hunkIndex: number;
}

export interface ParsedDiffHunk {
  index: number;
  header: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  patch: string;
  lines: ParsedDiffLine[];
}

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export function parseUnifiedDiff(lines: string[]): {
  hunks: ParsedDiffHunk[];
  parsedLines: ParsedDiffLine[];
} {
  const hunks: ParsedDiffHunk[] = [];
  const parsedLines: ParsedDiffLine[] = [];

  let currentHunk: ParsedDiffHunk | null = null;
  let oldCursor = 0;
  let newCursor = 0;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const match = raw.match(HUNK_HEADER_RE);
    if (match) {
      const oldStart = Number.parseInt(match[1], 10);
      const oldCount = match[2] !== undefined ? Number.parseInt(match[2], 10) : 1;
      const newStart = Number.parseInt(match[3], 10);
      const newCount = match[4] !== undefined ? Number.parseInt(match[4], 10) : 1;
      oldCursor = oldStart;
      newCursor = newStart;
      const hunkIndex = hunks.length;
      const hunkLine: ParsedDiffLine = {
        rawIndex: i,
        raw,
        type: "hunk",
        oldLine: null,
        newLine: null,
        hunkIndex,
      };
      currentHunk = {
        index: hunkIndex,
        header: raw,
        oldStart,
        oldCount,
        newStart,
        newCount,
        patch: raw,
        lines: [],
      };
      hunks.push(currentHunk);
      parsedLines.push(hunkLine);
      continue;
    }

    if (
      !currentHunk &&
      (raw.startsWith("diff --git ") ||
        raw.startsWith("index ") ||
        raw.startsWith("--- ") ||
        raw.startsWith("+++ ") ||
        raw.startsWith("new file mode ") ||
        raw.startsWith("deleted file mode ") ||
        raw.startsWith("old mode ") ||
        raw.startsWith("new mode ") ||
        raw.startsWith("rename from ") ||
        raw.startsWith("rename to ") ||
        raw.startsWith("similarity index "))
    ) {
      parsedLines.push({
        rawIndex: i,
        raw,
        type: "meta",
        oldLine: null,
        newLine: null,
        hunkIndex: -1,
      });
      continue;
    }

    if (raw.startsWith("\\ No newline at end of file")) {
      const line: ParsedDiffLine = {
        rawIndex: i,
        raw,
        type: "meta",
        oldLine: null,
        newLine: null,
        hunkIndex: currentHunk ? currentHunk.index : -1,
      };
      if (currentHunk) {
        currentHunk.lines.push(line);
      }
      parsedLines.push(line);
      continue;
    }

    if (raw.startsWith("+") && !raw.startsWith("+++")) {
      const newLine = currentHunk ? newCursor++ : i + 1;
      const line: ParsedDiffLine = {
        rawIndex: i,
        raw,
        type: "add",
        oldLine: null,
        newLine,
        hunkIndex: currentHunk ? currentHunk.index : -1,
      };
      if (currentHunk) currentHunk.lines.push(line);
      parsedLines.push(line);
    } else if (raw.startsWith("-") && !raw.startsWith("---")) {
      const oldLine = currentHunk ? oldCursor++ : i + 1;
      const line: ParsedDiffLine = {
        rawIndex: i,
        raw,
        type: "del",
        oldLine,
        newLine: null,
        hunkIndex: currentHunk ? currentHunk.index : -1,
      };
      if (currentHunk) currentHunk.lines.push(line);
      parsedLines.push(line);
    } else {
      const oldLine = currentHunk ? oldCursor++ : i + 1;
      const newLine = currentHunk ? newCursor++ : i + 1;
      const line: ParsedDiffLine = {
        rawIndex: i,
        raw,
        type: "context",
        oldLine,
        newLine,
        hunkIndex: currentHunk ? currentHunk.index : -1,
      };
      if (currentHunk) currentHunk.lines.push(line);
      parsedLines.push(line);
    }
  }

  for (const hunk of hunks) {
    hunk.patch = [hunk.header, ...hunk.lines.map((l) => l.raw)].join("\n") + "\n";
  }

  return { hunks, parsedLines };
}

export function formatFailingChecksPrompt(
  feedback: PullRequestCheckFeedback,
): string {
  const header = `Fix the failing CI checks on PR #${feedback.prNumber} ("${feedback.prTitle}", branch \`${feedback.headBranch}\`).`;
  if (feedback.failingChecks.length === 0) {
    return `${header}\n\nInspect the latest test/build status and fix any remaining issues.`;
  }
  const sections = feedback.failingChecks.map((check, idx) => {
    const statusParts = [check.conclusion || check.status].filter(Boolean).join(" / ");
    const lines = [
      `### ${idx + 1}. ${check.name}${statusParts ? ` (${statusParts})` : ""}`,
    ];
    if (check.url) {
      lines.push(`URL: ${check.url}`);
    }
    if (check.summary?.trim()) {
      lines.push(`Summary:\n${check.summary.trim()}`);
    }
    if (check.logExcerpt?.trim()) {
      lines.push("Log excerpt:\n```\n" + check.logExcerpt.trim() + "\n```");
    }
    return lines.join("\n");
  });

  return [
    header,
    "",
    `Failing checks (${feedback.failingCount} of ${feedback.totalChecks}):`,
    "",
    sections.join("\n\n"),
    "",
    "Please diagnose each failure, implement the minimal clean fix, and run relevant verification checks.",
  ].join("\n");
}

export function formatPrReviewThreadsPrompt(
  response: PullRequestReviewThreadsResponse,
): string {
  const header = `Address the unresolved PR review comments on PR #${response.prNumber} ("${response.prTitle}", branch \`${response.headBranch}\`).`;
  if (response.threads.length === 0) {
    return `${header}\n\nNo unresolved inline review threads were found.`;
  }

  const sections = response.threads.map((thread, idx) => {
    const loc = thread.filePath
      ? `${thread.filePath}${thread.line != null ? `:${thread.line}` : ""}`
      : "General PR comment";
    const author =
      thread.author?.displayName || thread.author?.login || "Reviewer";
    const lines = [`### ${idx + 1}. \`${loc}\` — ${author}${thread.isOutdated ? " (outdated)" : ""}`];
    lines.push(thread.body.trim());
    if (thread.replies.length > 0) {
      lines.push("Replies:");
      for (const reply of thread.replies) {
        const replyAuthor =
          reply.author?.displayName || reply.author?.login || "Reviewer";
        lines.push(`- **${replyAuthor}**: ${reply.body.trim()}`);
      }
    }
    return lines.join("\n");
  });

  return [
    header,
    "",
    `Unresolved review threads (${response.unresolvedCount}):`,
    "",
    sections.join("\n\n"),
    "",
    "Please apply the requested changes cleanly and verify tests/build pass.",
  ].join("\n");
}
