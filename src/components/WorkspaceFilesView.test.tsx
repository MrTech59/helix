import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import WorkspaceFilesView from "./WorkspaceFilesView";
import * as api from "../api";

vi.mock("../api", () => ({
  listSessionWorkspaceFiles: vi.fn().mockResolvedValue([
    "README.md",
    "src/main.ts",
    "src/timer/controller.ts",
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
  it("renders folder tree, filters files, opens files from disk, and supports Markdown preview/code toggle", async () => {
    render(
      <WorkspaceFilesView sessionId="s1" workspaceDir="C:\\dev\\proj" />,
    );

    await waitFor(() => {
      expect(screen.getByText("README.md")).toBeInTheDocument();
      expect(screen.getByText("src")).toBeInTheDocument();
    });

    // Expand src folder
    fireEvent.click(screen.getByRole("button", { name: /^src$/i }));
    expect(screen.getByText("main.ts")).toBeInTheDocument();

    // Open README.md -> Markdown preview by default, toggle to Code
    fireEvent.click(screen.getByRole("button", { name: /README\.md/i }));
    await waitFor(() => {
      expect(screen.getByText("Neon Pomodoro")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /^code$/i }));
    expect(screen.getByText("# Neon Pomodoro")).toBeInTheDocument();

    // Switch back to Files and filter
    fireEvent.click(screen.getByRole("button", { name: /^files$/i }));
    fireEvent.change(screen.getByLabelText(/filter workspace files/i), {
      target: { value: "controller" },
    });
    expect(screen.getByText("src/timer/controller.ts")).toBeInTheDocument();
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
