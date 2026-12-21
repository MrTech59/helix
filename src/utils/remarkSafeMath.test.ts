import { describe, expect, it } from "vitest";
import { extractSafeMath } from "./remarkSafeMath";

describe("extractSafeMath", () => {
  it("extracts inline LaTeX math expressions", () => {
    const res = extractSafeMath(
      "Einstein showed $E = mc^2$ and $x_1 + x_2 = y$ in ($O(n \\log n)$) along the $x$-axis.",
    );
    expect(res.expressions.size).toBe(4);
    expect(Array.from(res.expressions.values())).toEqual([
      { source: "E = mc^2", displayMode: false },
      { source: "x_1 + x_2 = y", displayMode: false },
      { source: "O(n \\log n)", displayMode: false },
      { source: "x", displayMode: false },
    ]);
  });

  it("extracts single-line and multi-line display math blocks", () => {
    const md = [
      "Single line:",
      "$$E = mc^2$$",
      "",
      "Multi-line:",
      "$$",
      "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}",
      "$$",
    ].join("\n");
    const res = extractSafeMath(md);
    expect(res.expressions.size).toBe(2);
    expect(Array.from(res.expressions.values())).toEqual([
      { source: "E = mc^2", displayMode: true },
      {
        source: "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}",
        displayMode: true,
      },
    ]);
  });

  it("does NOT parse currency values as math", () => {
    const cases = [
      "It costs $100.",
      "Between $100 and $200.",
      "Prices range from $10.50 to $20.00 per month.",
      "Range: $10-$20.",
      "He paid $5 for a $2 coffee.",
      "Budget is $ 100 and 200 $ total.",
    ];
    for (const input of cases) {
      const res = extractSafeMath(input);
      expect(res.expressions.size, `Unexpected math in: ${input}`).toBe(0);
      expect(res.text).toBe(input);
    }
  });

  it("does NOT parse Helix $skill tokens or shell env vars as math", () => {
    const cases = [
      "Use $git-commit to create a commit.",
      "Combine $plan and $code-review for best results.",
      "Try $skill-a/$skill-b or ($foo) and ($bar).",
      "Check $HOME and $PATH in your shell.",
    ];
    for (const input of cases) {
      const res = extractSafeMath(input);
      expect(res.expressions.size, `Unexpected math in: ${input}`).toBe(0);
      expect(res.text).toBe(input);
    }
  });

  it("ignores escaped dollar signs, inline code, and fenced code blocks", () => {
    const md = [
      "Escaped: \\$x\\$ and \\$100.",
      "Inline code: `$E = mc^2$` and ``$$a + b$$``.",
      "```ts",
      "const formula = '$x + y$';",
      "const block = '$$z^2$$';",
      "```",
    ].join("\n");
    const res = extractSafeMath(md);
    expect(res.expressions.size).toBe(0);
    expect(res.text).toBe(md);
  });

  it("leaves unclosed streaming $$ blocks as raw text", () => {
    const partial = "Deriving:\n$$\n\\int_0^1 x^2 dx";
    const res = extractSafeMath(partial);
    expect(res.expressions.size).toBe(0);
    expect(res.text).toBe(partial);
  });
});
