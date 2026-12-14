import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import WorkspaceFilesView from "./WorkspaceFilesView";
import * as api from "../api";

vi.mock("../api", () => ({
  listSessionWorkspaceFiles: vi.fn().mockResolvedValue([
    "README.md",
    "src/main.ts",
    "src/timer/controller.ts",
    "data/stats.csv",
    "config.json",
  ]),
  readSessionWorkspaceFile: vi.fn(async (_sid: string, path: string) => {
    if (path.endsWith("README.md")) {
      return {
        path: `C:/dev/proj/${path}`,
        relativePath: "README.md",
        content: "# Neon Pomodoro\n\nFocus timer app.",
        sizeBytes: 34,
        truncated: false,
        isBinary: false,
        language: "markdown",
      };
    }
    if (path.endsWith(".csv")) {
      return {
        path: `C:/dev/proj/${path}`,
        relativePath: path,
        content: "mode,minutes\nfocus,25\nbreak,5",
        sizeBytes: 28,
        truncated: false,
        isBinary: false,
        language: "text",
      };
    }
    if (path.endsWith(".json")) {
      return {
        path: `C:/dev/proj/${path}`,
        relativePath: path,
        content: '{"name":"pomodoro","version":1}',
        sizeBytes: 31,
        truncated: false,
        isBinary: false,
        language: "json",
      };
    }
    return {
      path: `C:/dev/proj/${path}`,
      relativePath: path,
      content: "export const ok = true;\nconsole.log(ok);",
      sizeBytes: 40,
      truncated: false,
      isBinary: false,
      language: "typescript",
    };
  }),
}));

describe("WorkspaceFilesView", () => {
  it("renders folder tree, modified badges, filters files, opens files, and supports Raw/Preview toggles", async () => {
    render(
      <WorkspaceFilesView
        sessionId="s1"
        workspaceDir="C:\\dev\\proj"
        modifiedFiles={{
          "README.md": { taskKey: "T1", op: "Write" },
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("README.md")).toBeInTheDocument();
      expect(screen.getByText("src")).toBeInTheDocument();
      expect(screen.getByText("T1 · Write")).toBeInTheDocument();
    });
    expect(
      screen.getByText("1 modified by team"),
    ).toBeInTheDocument();

    // Expand src folder
    fireEvent.click(screen.getByRole("button", { name: /^src$/i }));
    expect(screen.getByText("main.ts")).toBeInTheDocument();

    // Open README.md -> Markdown preview by default + Synced indicator, toggle to Raw
    fireEvent.click(screen.getByText("README.md"));
    await waitFor(() => {
      expect(screen.getByText("Neon Pomodoro")).toBeInTheDocument();
      expect(screen.getByText("Synced")).toBeInTheDocument();
    });
    const rawBtn = screen.getByRole("button", { name: /^raw$/i });
    fireEvent.click(rawBtn);
    expect(rawBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("# Neon Pomodoro")).toBeInTheDocument();

    // Switch back to Files and open CSV -> Table toggle
    fireEvent.click(screen.getByRole("button", { name: /^files$/i }));
    fireEvent.change(screen.getByLabelText(/filter workspace files/i), {
      target: { value: "stats.csv" },
    });
    fireEvent.click(screen.getByText("data/stats.csv"));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^table$/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /^table$/i }));
    expect(screen.getByText("focus")).toBeInTheDocument();
    expect(screen.getByText("25")).toBeInTheDocument();
  });

  it("auto-opens a requested file tab when requestedFile prop updates and calls onConsumeRequestedFile", async () => {
    const onConsume = vi.fn();
    render(
      <WorkspaceFilesView
        sessionId="s1"
        workspaceDir="C:\\dev\\proj"
        requestedFile={{
          path: "C:/dev/proj/src/timer/controller.ts",
          nonce: 1,
        }}
        onConsumeRequestedFile={onConsume}
      />,
    );

    await waitFor(() => {
      expect(api.readSessionWorkspaceFile).toHaveBeenCalledWith(
        "s1",
        "C:/dev/proj/src/timer/controller.ts",
      );
      expect(screen.getByText("export const ok = true;")).toBeInTheDocument();
    });
    expect(onConsume).toHaveBeenCalledTimes(1);
  });

  it("closes file tabs on middle-click and supports right-click context menu actions", async () => {
    render(
      <WorkspaceFilesView sessionId="s1" workspaceDir="C:\\dev\\proj" />,
    );

    await waitFor(() => {
      expect(screen.getByText("README.md")).toBeInTheDocument();
      expect(screen.getByText("config.json")).toBeInTheDocument();
    });

    // Open README.md, config.json, and src/main.ts
    fireEvent.click(screen.getByText("README.md"));
    fireEvent.click(screen.getByRole("button", { name: /^files$/i }));
    fireEvent.click(screen.getByText("config.json"));
    fireEvent.click(screen.getByRole("button", { name: /^files$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^src$/i }));
    fireEvent.click(screen.getByText("main.ts"));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Close README.md" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Close config.json" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Close main.ts" })).toBeInTheDocument();
    });

    // Middle-click main.ts tab closes it
    const mainTabBtn = screen.getByRole("button", { name: "main.ts" });
    fireEvent(
      mainTabBtn.parentElement!,
      new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }),
    );
    expect(screen.queryByRole("button", { name: "Close main.ts" })).not.toBeInTheDocument();

    // Right-click README.md -> Close other tabs
    const readmeTabBtn = screen.getByRole("button", { name: "README.md" });
    fireEvent.contextMenu(readmeTabBtn.parentElement!, { clientX: 50, clientY: 50 });
    expect(screen.getByRole("menu", { name: "File tab actions" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Close other tabs" }));
    expect(screen.queryByRole("button", { name: "Close config.json" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close README.md" })).toBeInTheDocument();

    // Right-click README.md -> Close all tabs
    fireEvent.contextMenu(screen.getByRole("button", { name: "README.md" }).parentElement!, {
      clientX: 50,
      clientY: 50,
    });
    fireEvent.click(screen.getByRole("menuitem", { name: "Close all tabs" }));
    expect(screen.queryByRole("button", { name: "Close README.md" })).not.toBeInTheDocument();
  });

  it("hides the inner Files tab bar until a file tab is open", async () => {
    render(
      <WorkspaceFilesView sessionId="s1" workspaceDir="C:\\dev\\proj" />,
    );

    await waitFor(() => {
      expect(screen.getByText("README.md")).toBeInTheDocument();
    });
    // SessionView already exposes the Chat/Files switch; no redundant strip
    expect(
      screen.queryByRole("button", { name: /^files$/i }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("README.md"));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^files$/i }),
      ).toBeInTheDocument();
    });
  });

  it("renders inline image preview when imageDataUrl is returned", async () => {
    vi.mocked(api.listSessionWorkspaceFiles).mockResolvedValueOnce([
      "shot.png",
    ]);
    vi.mocked(api.readSessionWorkspaceFile).mockResolvedValueOnce({
      path: "C:\\dev\\proj\\shot.png",
      relativePath: "shot.png",
      content: "",
      sizeBytes: 1024,
      truncated: false,
      isBinary: true,
      language: "plaintext",
      imageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
    });

    render(
      <WorkspaceFilesView sessionId="s1" workspaceDir="C:\\dev\\proj" />,
    );
    await waitFor(() => {
      expect(screen.getByText("shot.png")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText("shot.png"));

    await waitFor(() => {
      const img = screen.getByRole("img", { name: "shot.png" });
      expect(img).toHaveAttribute(
        "src",
        "data:image/png;base64,iVBORw0KGgo=",
      );
    });
  });
});
