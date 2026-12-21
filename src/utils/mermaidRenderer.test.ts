import { describe, expect, it } from "vitest";
import { applyThemeToDocument, DEFAULT_APPEARANCE } from "../themes";
import {
  buildMermaidThemeVariables,
  getUnclosedMermaidSource,
} from "./mermaidRenderer";

describe("mermaidRenderer utilities", () => {
  it("detects unclosed streaming mermaid fenced blocks", () => {
    expect(
      getUnclosedMermaidSource("```mermaid\ngraph TD\nA --> B\n```"),
    ).toBeNull();

    expect(
      getUnclosedMermaidSource("```mermaid\ngraph TD\nA --> B"),
    ).toBe("graph TD\nA --> B");

    expect(
      getUnclosedMermaidSource("```ts\nconst x = 1;"),
    ).toBeNull();

    expect(
      getUnclosedMermaidSource(
        "```mermaid\ngraph LR\nA --> B\n```\n\n```mermaid\nsequenceDiagram\nAlice->>Bob: Hi",
      ),
    ).toBe("sequenceDiagram\nAlice->>Bob: Hi");
  });

  it("syncs Mermaid theme variables with active Helix dark and light themes", () => {
    applyThemeToDocument({
      ...DEFAULT_APPEARANCE,
      colorMode: "dark",
      darkPreset: "tron-grid",
    });
    const darkVars = buildMermaidThemeVariables();
    expect(darkVars.darkMode).toBe(true);
    expect(darkVars.primaryBorderColor).toMatch(/^#[0-9a-f]{6}$/);
    expect(darkVars.background).toMatch(/^#[0-9a-f]{6}$/);

    applyThemeToDocument({
      ...DEFAULT_APPEARANCE,
      colorMode: "light",
      lightPreset: "helix-paper",
    });
    const lightVars = buildMermaidThemeVariables();
    expect(lightVars.darkMode).toBe(false);
    expect(lightVars.background).not.toBe(darkVars.background);
    expect(lightVars.textColor).not.toBe(darkVars.textColor);
  });
});
