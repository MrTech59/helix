import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import MarkdownMessage from "./MarkdownMessage";

describe("MarkdownMessage", () => {
  it("renders GFM tables, bold text, inline code, code blocks, lists, and links", () => {
    const md = [
      "Here are the **files** in `C:\\temp`:",
      "",
      "| File | Size |",
      "| :--- | ---: |",
      "| [app.exe](https://example.com/app) | 10 MB |",
      "",
      "- Item one",
      "- Item two",
      "",
      "```ts",
      "const x = 1;",
      "```",
    ].join("\n");

    const { container } = render(<MarkdownMessage content={md} />);

    expect(screen.getByText("files").tagName).toBe("STRONG");
    expect(screen.getByText("C:\\temp").tagName).toBe("CODE");
    expect(container.querySelector("table")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "File" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Size" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "10 MB" })).toBeInTheDocument();

    const link = screen.getByRole("link", { name: "app.exe" });
    expect(link).toHaveAttribute("href", "https://example.com/app");
    expect(link).toHaveAttribute("target", "_blank");

    expect(screen.getByText("Item one")).toBeInTheDocument();
    expect(screen.getByText("const x = 1;")).toBeInTheDocument();
  });
});
