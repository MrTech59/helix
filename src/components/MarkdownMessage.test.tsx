import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { openFileLink } from "../api";
import MarkdownMessage, { fileUrlToPath } from "./MarkdownMessage";

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(),
}));

vi.mock("../api", () => ({
  openFileLink: vi.fn(),
}));

vi.mock("../backend", () => ({
  isLocalBackend: () => true,
}));

describe("MarkdownMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(openUrl).mockResolvedValue(undefined);
    vi.mocked(openFileLink).mockResolvedValue(undefined);
  });

  it("parses file:// URLs into local paths", () => {
    expect(
      fileUrlToPath("file:///C:/temp/live-kill/Protocol-Kill-Switch.exe"),
    ).toBe("C:/temp/live-kill/Protocol-Kill-Switch.exe");
    expect(
      fileUrlToPath("file:///C:/my%20folder/notes.md#L10-L20"),
    ).toBe("C:/my folder/notes.md");
    expect(fileUrlToPath("https://example.com")).toBeNull();
  });

  it("renders GFM tables, bold text, inline code, code blocks, lists, and handles link clicks without navigating", async () => {
    const user = userEvent.setup();
    const md = [
      "Here are the **files** in `C:\\temp`:",
      "",
      "| File | Size |",
      "| :--- | ---: |",
      "| [Protocol-Kill-Switch.exe](file:///C:/temp/live-kill/Protocol-Kill-Switch.exe) | 1.00 GB |",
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

    await user.click(
      screen.getByRole("link", { name: "Protocol-Kill-Switch.exe" }),
    );
    expect(openFileLink).toHaveBeenCalledWith(
      "C:/temp/live-kill/Protocol-Kill-Switch.exe",
    );

    await user.click(screen.getByRole("link", { name: "app.exe" }));
    expect(openUrl).toHaveBeenCalledWith("https://example.com/app");

    expect(screen.getByText("Item one")).toBeInTheDocument();
    expect(screen.getByText("const x = 1;")).toBeInTheDocument();
  });

  it("copies code block text when Copy code is clicked", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<MarkdownMessage content={"```ts\nconst x = 42;\n```"} />);

    await user.click(screen.getByRole("button", { name: "Copy code" }));
    expect(writeText).toHaveBeenCalledWith("const x = 42;\n");
  });

  it("keeps paragraph DOM nodes mounted across re-renders", () => {
    const { rerender } = render(<MarkdownMessage content="First paragraph" />);
    const pBefore = screen.getByText("First paragraph");

    rerender(<MarkdownMessage content="First paragraph" />);
    expect(pBefore.isConnected).toBe(true);
    expect(screen.getByText("First paragraph")).toBe(pBefore);

    rerender(<MarkdownMessage content="First paragraph updated" />);
    expect(pBefore.isConnected).toBe(true);
    expect(screen.getByText("First paragraph updated")).toBe(pBefore);
  });
});
