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

    // Expand src folder
    fireEvent.click(screen.getByRole("button", { name: /^src$/i }));
    expect(screen.getByText("main.ts")).toBeInTheDocument();

    // Open README.md -> Markdown preview by default + Synced indicator, toggle to Raw
    fireEvent.click(screen.getByText("README.md"));
    await waitFor(() => {
      expect(screen.getByText("Neon Pomodoro")).toBeInTheDocument();
      expect(screen.getByText("Synced")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /^raw$/i }));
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

  it("auto-opens a requested file tab when requestedFile prop updates", async () => {
    render(
      <WorkspaceFilesView
        sessionId="s1"
        workspaceDir="C:\\dev\\proj"
        requestedFile={{
          path: "C:/dev/proj/src/timer/controller.ts",
          nonce: 1,
        }}
      />,
    );

    await waitFor(() => {
      expect(api.readSessionWorkspaceFile).toHaveBeenCalledWith(
        "s1",
        "C:/dev/proj/src/timer/controller.ts",
      );
      expect(screen.getByText("export const ok = true;")).toBeInTheDocument();
    });
  });
});
