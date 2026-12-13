export interface BrowserElementComment {
  id: string;
  tag: string;
  selector: string;
  text: string;
  url: string;
  title: string;
  comment: string;
  screenshotBase64?: string;
}

const COMMENTS_PREFIX = "<!--HELIX_BROWSER_COMMENTS:";
const COMMENTS_SUFFIX = "-->";

export function encodeBrowserCommentsForMessage(
  comments: BrowserElementComment[],
  userText: string,
): string {
  if (comments.length === 0) return userText;
  const payload = JSON.stringify(comments);
  const trimmed = userText.trim();
  return trimmed
    ? `${COMMENTS_PREFIX}${payload}${COMMENTS_SUFFIX}\n${trimmed}`
    : `${COMMENTS_PREFIX}${payload}${COMMENTS_SUFFIX}`;
}

export function parseBrowserCommentsFromMessage(content: string): {
  comments: BrowserElementComment[];
  cleanContent: string;
} {
  if (!content.startsWith(COMMENTS_PREFIX)) {
    return { comments: [], cleanContent: content };
  }
  const endIdx = content.indexOf(COMMENTS_SUFFIX, COMMENTS_PREFIX.length);
  if (endIdx === -1) {
    return { comments: [], cleanContent: content };
  }
  const jsonStr = content.slice(COMMENTS_PREFIX.length, endIdx);
  let comments: BrowserElementComment[] = [];
  try {
    const parsed = JSON.parse(jsonStr);
    if (Array.isArray(parsed)) {
      comments = parsed.filter(
        (c): c is BrowserElementComment =>
          Boolean(c && typeof c === "object" && typeof c.selector === "string"),
      );
    }
  } catch {
    return { comments: [], cleanContent: content };
  }
  const cleanContent = content.slice(endIdx + COMMENTS_SUFFIX.length).replace(/^\r?\n/, "");
  return { comments, cleanContent };
}

export function formatBrowserCommentsForAgent(
  comments: BrowserElementComment[],
): string {
  if (comments.length === 0) return "";
  const first = comments[0];
  const header = `Comments on ${first.url || "browser page"}${first.title ? ` (page title: "${first.title}")` : ""}:`;
  const lines = comments.map((c) => {
    const textPart = c.text ? ` "${c.text}"` : "";
    const commentPart = c.comment ? `Comment: "${c.comment}"` : "Comment: (none)";
    return `- Element \`${c.selector}\`${textPart} — ${commentPart}`;
  });
  return `${header}\n${lines.join("\n")}`;
}
