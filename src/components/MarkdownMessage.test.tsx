import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  downloadSessionWorkspaceFile,
  openFileLink,
  readSessionWorkspaceFile,
  revealSessionWorkspaceFile,
} from "../api";
import MarkdownMessage, { fileUrlToPath } from "./MarkdownMessage";

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(),
}));

vi.mock("../api", () => ({
  openFileLink: vi.fn(),
  readSessionWorkspaceFile: vi.fn(),
  revealSessionWorkspaceFile: vi.fn(),
  downloadSessionWorkspaceFile: vi.fn(),
  readSessionWorkspaceFileForDownload: vi.fn(),
  openFileInDefaultApp: vi.fn(),
}));

vi.mock("../backend", () => ({
  isLocalBackend: () => true,
}));

describe("MarkdownMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(openUrl).mockResolvedValue(undefined);
    vi.mocked(openFileLink).mockResolvedValue(undefined);
    vi.mocked(revealSessionWorkspaceFile).mockResolvedValue(undefined);
    vi.mocked(downloadSessionWorkspaceFile).mockResolvedValue({
      savedPath: "C:\\Users\\test\\Downloads\\service.rs",
      fileName: "service.rs",
      sizeBytes: 128,
    });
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

  it("opens file:// links, known deliverable inline code, and workspace file paths via onOpenFile", async () => {
    const user = userEvent.setup();
    const onOpenFile = vi.fn();

    render(
      <MarkdownMessage
        onOpenFile={onOpenFile}
        knownFiles={[
          {
            name: "T2-helix-inventory.md",
            path: "C:\\temp\\helix-teamwork\\run-1\\T2-helix-inventory.md",
          },
        ]}
        content={
          "See [Report](file:///C:/temp/report.md), `T2-helix-inventory.md`, `src/types.ts:42`, and `useState`."
        }
      />,
    );

    await user.click(screen.getByRole("link", { name: "Report" }));
    expect(onOpenFile).toHaveBeenCalledWith("C:/temp/report.md");

    await user.click(
      screen.getByRole("button", { name: "T2-helix-inventory.md" }),
    );
    expect(onOpenFile).toHaveBeenCalledWith(
      "C:\\temp\\helix-teamwork\\run-1\\T2-helix-inventory.md",
    );

    await user.click(screen.getByRole("button", { name: "src/types.ts:42" }));
    expect(onOpenFile).toHaveBeenCalledWith("src/types.ts", { startLine: 42 });

    // Non-file inline code remains a plain <code> element, not a button
    expect(
      screen.queryByRole("button", { name: "useState" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("useState").tagName).toBe("CODE");
  });

  it("linkifies contextual filenames and line ranges like (SubagentPanel.tsx) and (L172-L507)", async () => {
    const user = userEvent.setup();
    const onOpenFile = vi.fn();

    render(
      <MarkdownMessage
        onOpenFile={onOpenFile}
        content="Frontend Auditor — Supported Subagent Sources (SubagentPanel.tsx): Parsed via parseSubagentRunsFromToolCall (L172-L507) with backfill (L593-L624)."
      />,
    );

    await user.click(screen.getByRole("link", { name: "SubagentPanel.tsx" }));
    expect(onOpenFile).toHaveBeenCalledWith("SubagentPanel.tsx");

    await user.click(screen.getByRole("link", { name: "L172-L507" }));
    expect(onOpenFile).toHaveBeenCalledWith("SubagentPanel.tsx", {
      startLine: 172,
      endLine: 507,
    });

    await user.click(screen.getByRole("link", { name: "L593-L624" }));
    expect(onOpenFile).toHaveBeenCalledWith("SubagentPanel.tsx", {
      startLine: 593,
      endLine: 624,
    });
  });

  it("opens custom right-click menu on markdown file links and inline code file references", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const onOpenFile = vi.fn();

    render(
      <MarkdownMessage
        sessionId="sess-1"
        onOpenFile={onOpenFile}
        content={
          "See [service.rs](file:///C:/dev/helix-acp/crates/helix-core/src/service.rs#L10-L20) and `src/App.tsx`."
        }
      />,
    );

    // 1) Right-click file:// link -> Show in File Explorer & Download File
    const link = screen.getByRole("link", { name: "service.rs" });
    fireEvent.contextMenu(link, { clientX: 60, clientY: 60 });
    expect(
      screen.getByRole("menu", { name: "Markdown file link actions" }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Show in File Explorer" }),
    );
    expect(revealSessionWorkspaceFile).toHaveBeenCalledWith(
      "sess-1",
      "C:/dev/helix-acp/crates/helix-core/src/service.rs",
    );

    fireEvent.contextMenu(link, { clientX: 60, clientY: 60 });
    fireEvent.click(screen.getByRole("menuitem", { name: "Download File" }));
    await waitFor(() => {
      expect(downloadSessionWorkspaceFile).toHaveBeenCalledWith(
        "sess-1",
        "C:/dev/helix-acp/crates/helix-core/src/service.rs",
      );
    });

    // 2) Right-click inline code file button -> Open in Files & Copy Path
    const codeBtn = screen.getByRole("button", { name: /src\/App\.tsx/i });
    fireEvent.contextMenu(codeBtn, { clientX: 90, clientY: 90 });
    fireEvent.click(screen.getByRole("menuitem", { name: "Open in Files" }));
    expect(onOpenFile).toHaveBeenCalledWith("src/App.tsx", undefined);

    fireEvent.contextMenu(codeBtn, { clientX: 90, clientY: 90 });
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy Path" }));
    expect(writeText).toHaveBeenCalledWith("src/App.tsx");
  });

  it("loads local file:// markdown images inline via readSessionWorkspaceFile and opens them on click", async () => {
    const user = userEvent.setup();
    const onOpenFile = vi.fn();
    vi.mocked(readSessionWorkspaceFile).mockResolvedValueOnce({
      path: "C:/Users/justi/cursor.jpg",
      relativePath: "cursor.jpg",
      content: "",
      sizeBytes: 1234,
      truncated: false,
      isBinary: true,
      language: "image",
      imageDataUrl: "data:image/jpeg;base64,ZmFrZQ==",
    });

    render(
      <MarkdownMessage
        sessionId="sess-img"
        onOpenFile={onOpenFile}
        content="![Helix Cursor Styles](file:///C:/Users/justi/cursor.jpg)"
      />,
    );

    const img = await screen.findByRole("img", { name: "Helix Cursor Styles" });
    expect(img).toHaveAttribute("src", "data:image/jpeg;base64,ZmFrZQ==");
    expect(readSessionWorkspaceFile).toHaveBeenCalledWith(
      "sess-img",
      "C:/Users/justi/cursor.jpg",
    );

    await user.click(img);
    expect(onOpenFile).toHaveBeenCalledWith("C:/Users/justi/cursor.jpg");
  });

  it("opens custom right-click menu on inline markdown images with Copy Image", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { write, writeText },
    });
    class MockClipboardItem {
      items: Record<string, Blob>;
      constructor(items: Record<string, Blob>) {
        this.items = items;
      }
    }
    vi.stubGlobal("ClipboardItem", MockClipboardItem);

    vi.mocked(readSessionWorkspaceFile).mockResolvedValueOnce({
      path: "C:/Users/justi/greenhouse.png",
      relativePath: "greenhouse.png",
      content: "",
      sizeBytes: 2048,
      truncated: false,
      isBinary: true,
      language: "image",
      imageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
    });

    const onOpenFile = vi.fn();
    try {
      render(
        <MarkdownMessage
          sessionId="sess-img-ctx"
          onOpenFile={onOpenFile}
          content="![Greenhouse](file:///C:/Users/justi/greenhouse.png)"
        />,
      );

      const img = await screen.findByRole("img", { name: "Greenhouse" });
      fireEvent.contextMenu(img, { clientX: 80, clientY: 80 });

      const copyImgItem = screen.getByRole("menuitem", { name: "Copy Image" });
      expect(copyImgItem).toBeInTheDocument();
      expect(
        screen.getByRole("menuitem", { name: "Open in Files" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("menuitem", { name: "Download File" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("menuitem", { name: "Show in File Explorer" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("menuitem", { name: "Copy Path" }),
      ).toBeInTheDocument();

      fireEvent.click(copyImgItem);
      await waitFor(() => {
        expect(write).toHaveBeenCalledTimes(1);
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("routes Devin Cloud attachment URLs and ATTACHMENT markers through authenticated workspace file handlers", async () => {
    const user = userEvent.setup();
    const devinUrl =
      "https://app.devin.ai/attachments/64a351c6-c235-4ab8-b373-4114cecfa7e5/image.png";
    vi.mocked(readSessionWorkspaceFile).mockResolvedValue({
      path: devinUrl,
      relativePath: "image.png",
      content: "",
      sizeBytes: 84,
      truncated: false,
      isBinary: true,
      language: "text",
      imageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
    });

    const onOpenFile = vi.fn();
    render(
      <MarkdownMessage
        sessionId="sess-devin-1"
        onOpenFile={onOpenFile}
        content={[
          `Check this: ATTACHMENT:"${devinUrl}"`,
          "",
          `![Devin Screenshot](${devinUrl})`,
        ].join("\n")}
      />,
    );

    const img = await screen.findByRole("img", { name: "Devin Screenshot" });
    expect(img).toHaveAttribute("src", "data:image/png;base64,iVBORw0KGgo=");
    expect(readSessionWorkspaceFile).toHaveBeenCalledWith(
      "sess-devin-1",
      devinUrl,
    );

    const link = screen.getByRole("link", { name: "image.png" });
    await user.click(link);
    expect(onOpenFile).toHaveBeenCalledWith(devinUrl);
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("applies overflow-wrap:anywhere to long unbroken URLs and inline code", () => {
    const longUrl =
      "https://timmysoft.visualstudio.com/DefaultCollection/Test%20Helix%20Integrations/_git/Test%20Helix%20Integrations";
    const { container } = render(
      <MarkdownMessage content={`Clone ${longUrl} or \`${longUrl}\``} />,
    );

    expect(container.firstElementChild).toHaveClass(
      "break-words",
      "[overflow-wrap:anywhere]",
      "min-w-0",
    );
    const link = screen.getByRole("link", { name: longUrl });
    expect(link).toHaveClass("break-words", "[overflow-wrap:anywhere]");

    const code = screen.getByText(longUrl, { selector: "code" });
    expect(code).toHaveClass("break-words", "[overflow-wrap:anywhere]");
  });
});
