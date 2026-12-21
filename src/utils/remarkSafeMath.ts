/**
 * Safe LaTeX math extraction and Remark restoration plugin.
 *
 * Extracts inline (`$...$`) and block (`$$...$$`) math expressions before
 * Markdown inline parsing so LaTeX characters (`_`, `*`, `\\`, `^`, etc.)
 * are never mangled by CommonMark emphasis/escape rules or file linkification.
 *
 * Strictly avoids false positives on currency values (e.g. `$100`, `$100 to $200`)
 * and Helix `$skill` tokens (e.g. `$git-commit`, `$plan and $review`).
 */

export interface ExtractedMath {
  source: string;
  displayMode: boolean;
}

export interface SafeMathExtractionResult {
  text: string;
  expressions: Map<string, ExtractedMath>;
}

const MATH_TOKEN_PREFIX = "\uE000HELIXMATH";
const MATH_TOKEN_SUFFIX = "\uE001";
const MATH_TOKEN_GLOBAL_RE = /\uE000HELIXMATH(\d+)\uE001/g;

function isWordOrDigit(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9_]/.test(ch));
}

function isWhitespace(ch: string | undefined): boolean {
  return Boolean(ch && /\s/.test(ch));
}

function isEscaped(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i--) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

/**
 * Check if a candidate inline math body between `$` ... `$` is valid LaTeX math
 * and not currency or prose accidentally spanning two `$` tokens.
 */
function isValidInlineMathBody(body: string): boolean {
  if (!body || body.includes("\n")) return false;
  // Pandoc/GitHub rule: opening `$` cannot be followed by space,
  // closing `$` cannot be preceded by space.
  if (isWhitespace(body[0]) || isWhitespace(body[body.length - 1])) {
    return false;
  }
  return true;
}

/**
 * Walk a Markdown string outside fenced code blocks and inline code spans,
 * extracting valid `$$...$$` display math and `$...$` inline math into
 * Unicode PUA placeholders so CommonMark / GFM parsers leave LaTeX intact.
 */
export function extractSafeMath(markdown: string): SafeMathExtractionResult {
  const expressions = new Map<string, ExtractedMath>();
  if (!markdown.includes("$")) {
    return { text: markdown, expressions };
  }

  let out = "";
  let i = 0;
  const len = markdown.length;
  let nextId = 0;

  const pushPlaceholder = (source: string, displayMode: boolean): string => {
    const id = String(nextId++);
    expressions.set(id, { source, displayMode });
    return `${MATH_TOKEN_PREFIX}${id}${MATH_TOKEN_SUFFIX}`;
  };

  while (i < len) {
    // 1. Skip fenced code blocks at start of line (``` or ~~~)
    const atLineStart = i === 0 || markdown[i - 1] === "\n";
    if (atLineStart) {
      let lineStart = i;
      while (lineStart < len && (markdown[lineStart] === " " || markdown[lineStart] === "\t")) {
        lineStart += 1;
      }
      const fenceChar = markdown[lineStart];
      if (fenceChar === "`" || fenceChar === "~") {
        let fenceLen = 0;
        while (lineStart + fenceLen < len && markdown[lineStart + fenceLen] === fenceChar) {
          fenceLen += 1;
        }
        if (fenceLen >= 3) {
          // Find closing fence of at least fenceLen on its own line
          let scan = markdown.indexOf("\n", lineStart + fenceLen);
          if (scan === -1) {
            out += markdown.slice(i);
            return { text: out, expressions };
          }
          scan += 1;
          let closedEnd = -1;
          while (scan < len) {
            let nl = markdown.indexOf("\n", scan);
            const lineEnd = nl === -1 ? len : nl;
            const line = markdown.slice(scan, lineEnd);
            const trimmed = line.trim();
            if (
              trimmed.length >= fenceLen &&
              trimmed[0] === fenceChar &&
              new RegExp(`^${fenceChar}{${fenceLen},}$`).test(trimmed)
            ) {
              closedEnd = nl === -1 ? len : nl + 1;
              break;
            }
            if (nl === -1) break;
            scan = nl + 1;
          }
          if (closedEnd === -1) {
            // Unclosed fenced code block — skip rest of document
            out += markdown.slice(i);
            return { text: out, expressions };
          }
          out += markdown.slice(i, closedEnd);
          i = closedEnd;
          continue;
        }
      }
    }

    // 2. Skip inline code spans (`...`, ``...``, etc.)
    if (markdown[i] === "`" && !isEscaped(markdown, i)) {
      let ticks = 0;
      while (i + ticks < len && markdown[i + ticks] === "`") {
        ticks += 1;
      }
      const closer = "`".repeat(ticks);
      let closeIdx = markdown.indexOf(closer, i + ticks);
      while (closeIdx !== -1) {
        // Ensure exact backtick count match
        const afterClose = markdown[closeIdx + ticks];
        const beforeClose = markdown[closeIdx - 1];
        if (afterClose !== "`" && beforeClose !== "`") {
          break;
        }
        closeIdx = markdown.indexOf(closer, closeIdx + 1);
      }
      if (closeIdx !== -1) {
        out += markdown.slice(i, closeIdx + ticks);
        i = closeIdx + ticks;
        continue;
      }
      out += markdown.slice(i, i + ticks);
      i += ticks;
      continue;
    }

    // 3. Check for block display math `$$...$$`
    if (
      markdown[i] === "$" &&
      markdown[i + 1] === "$" &&
      !isEscaped(markdown, i)
    ) {
      // Find matching closing `$$` that is not escaped
      let searchFrom = i + 2;
      let closeIdx = -1;
      while (searchFrom < len) {
        const candidate = markdown.indexOf("$$", searchFrom);
        if (candidate === -1) break;
        if (!isEscaped(markdown, candidate)) {
          closeIdx = candidate;
          break;
        }
        searchFrom = candidate + 2;
      }
      if (closeIdx !== -1) {
        const rawBody = markdown.slice(i + 2, closeIdx);
        // Strip blockquote `>` prefixes on continuation lines if inside a blockquote
        const cleanedBody = rawBody
          .split("\n")
          .map((line) => line.replace(/^\s*>\s?/, ""))
          .join("\n")
          .trim();
        if (cleanedBody.length > 0) {
          out += pushPlaceholder(cleanedBody, true);
          i = closeIdx + 2;
          continue;
        }
      }
      out += "$$";
      i += 2;
      continue;
    }

    // 4. Check for inline math `$...$`
    if (markdown[i] === "$" && !isEscaped(markdown, i)) {
      const prevChar = i > 0 ? markdown[i - 1] : undefined;
      const nextChar = markdown[i + 1];

      // Opening `$` cannot be preceded by an alphanumeric/underscore or `$`,
      // and cannot be followed by whitespace or `$`.
      if (
        !isWordOrDigit(prevChar) &&
        prevChar !== "$" &&
        nextChar !== undefined &&
        nextChar !== "$" &&
        !isWhitespace(nextChar)
      ) {
        // Scan to end of current line for a valid closing `$`
        const lineEnd = markdown.indexOf("\n", i + 1);
        const limit = lineEnd === -1 ? len : lineEnd;
        let closeIdx = -1;
        for (let j = i + 1; j < limit; j++) {
          if (markdown[j] === "`") {
            // Do not cross inline code backticks inside inline math
            break;
          }
          if (
            markdown[j] === "$" &&
            markdown[j + 1] !== "$" &&
            !isEscaped(markdown, j)
          ) {
            const afterClose = markdown[j + 1];
            // Closing `$` cannot be followed by a letter, digit, underscore, or `$`
            // This prevents `$100 and $200` and `$skill-a and $skill-b` from matching!
            if (isWordOrDigit(afterClose) || afterClose === "$") {
              continue;
            }
            const candidateBody = markdown.slice(i + 1, j);
            if (isValidInlineMathBody(candidateBody)) {
              closeIdx = j;
              break;
            }
          }
        }

        if (closeIdx !== -1) {
          const body = markdown.slice(i + 1, closeIdx);
          out += pushPlaceholder(body, false);
          i = closeIdx + 1;
          continue;
        }
      }
    }

    out += markdown[i];
    i += 1;
  }

  return { text: out, expressions };
}

interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
  data?: {
    hName?: string;
    hProperties?: Record<string, string>;
  };
}

/**
 * Remark plugin that restores extracted math placeholders into HAST-compatible
 * `<div data-helix-math="block">` and `<span data-helix-math="inline">` nodes.
 */
export function remarkRestoreSafeMath(
  expressionsRef: { current: Map<string, ExtractedMath> },
) {
  return () => (tree: MdastNode) => {
    const expressions = expressionsRef.current;
    if (!expressions || expressions.size === 0) return;

    function transformChildren(parent: MdastNode): void {
      if (!parent.children || parent.children.length === 0) return;

      const nextChildren: MdastNode[] = [];
      for (const child of parent.children) {
        // Never touch code blocks or inline code
        if (child.type === "code" || child.type === "inlineCode") {
          nextChildren.push(child);
          continue;
        }

        if (
          child.type === "text" &&
          typeof child.value === "string" &&
          child.value.includes(MATH_TOKEN_PREFIX)
        ) {
          const value = child.value;
          let lastIdx = 0;
          MATH_TOKEN_GLOBAL_RE.lastIndex = 0;
          let match: RegExpExecArray | null;
          while ((match = MATH_TOKEN_GLOBAL_RE.exec(value)) !== null) {
            if (match.index > lastIdx) {
              nextChildren.push({
                type: "text",
                value: value.slice(lastIdx, match.index),
              });
            }
            const id = match[1];
            const expr = expressions.get(id);
            if (expr) {
              nextChildren.push({
                type: expr.displayMode ? "helixMathBlock" : "helixMathInline",
                data: {
                  hName: expr.displayMode ? "div" : "span",
                  hProperties: {
                    "data-helix-math": expr.displayMode ? "block" : "inline",
                    "data-math-source": expr.source,
                  },
                },
              });
            } else {
              nextChildren.push({ type: "text", value: match[0] });
            }
            lastIdx = match.index + match[0].length;
          }
          if (lastIdx < value.length) {
            nextChildren.push({
              type: "text",
              value: value.slice(lastIdx),
            });
          }
          continue;
        }

        transformChildren(child);

        // If a paragraph ended up containing ONLY a single display math block
        // (ignoring surrounding whitespace text nodes), unwrap the paragraph
        // so we never nest a block <div> inside a <p>.
        if (child.type === "paragraph" && child.children) {
          const nonEmpty = child.children.filter(
            (n) => !(n.type === "text" && (!n.value || !n.value.trim())),
          );
          if (
            nonEmpty.length === 1 &&
            nonEmpty[0].type === "helixMathBlock"
          ) {
            nextChildren.push(nonEmpty[0]);
            continue;
          }
        }

        nextChildren.push(child);
      }
      parent.children = nextChildren;
    }

    transformChildren(tree);
  };
}
