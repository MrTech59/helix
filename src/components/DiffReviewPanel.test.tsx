import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DiffReviewPanel } from "./DiffReviewPanel";

describe("DiffReviewPanel", () => {
  it("renders empty state when there are no changes", () => {
    render(<DiffReviewPanel changes={[]} />);
    expect(
      screen.getByText(/No file changes captured yet/i),
    ).toBeInTheDocument();
  });

  it("renders summary counts, file rows, toggles diff sections, and commits changes", async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn().mockResolvedValue("abc1234");
    render(
      <DiffReviewPanel
        changes={[
          {
            path: "src/components/App.tsx",
            status: "modified",
            added: 2,
            removed: 1,
            diff: "@@ -1,2 +1,3 @@\n-old line\n+new line\n+extra line",
          },
          {
            path: "README.md",
            status: "added",
            added: 3,
            removed: 0,
            diff: "@@ -1,0 +1,3 @@\n+# Helix",
          },
        ]}
        focusedPath="src/components/App.tsx"
        onCommit={onCommit}
      />,
    );

    expect(screen.getByText("2 files changed")).toBeInTheDocument();
    expect(screen.getByText("+5")).toBeInTheDocument();
    expect(screen.getAllByText("-1")).toHaveLength(2);

    expect(screen.getByText("App.tsx")).toBeInTheDocument();
    expect(screen.getByText("src/components")).toBeInTheDocument();
    expect(screen.getByText("-old line")).toBeInTheDocument();
    expect(screen.getByText("+new line")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /App\.tsx/i }));
    expect(screen.queryByText("-old line")).not.toBeInTheDocument();

    await user.type(
      screen.getByPlaceholderText("Commit message..."),
      "Update App",
    );
    await user.click(screen.getByRole("button", { name: "Commit" }));

    await waitFor(() => {
      expect(onCommit).toHaveBeenCalledWith("Update App");
      expect(screen.getByText("Committed abc1234")).toBeInTheDocument();
    });
  });

  it("scrolls the focused file into view and re-expands/scrolls on repeated focusRequestId", async () => {
    const user = userEvent.setup();
    const originalRaf = window.requestAnimationFrame;
    const originalCancelRaf = window.cancelAnimationFrame;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    }) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = vi.fn();

    const changes = [
      {
        path: "src/components/App.tsx",
        status: "modified" as const,
        added: 2,
        removed: 1,
        diff: "@@ -1,2 +1,3 @@\n-old line\n+new line",
      },
      {
        path: "README.md",
        status: "added" as const,
        added: 3,
        removed: 0,
        diff: "@@ -1,0 +1,3 @@\n+# Helix",
      },
    ];

    try {
      const { rerender } = render(
        <DiffReviewPanel
          changes={changes}
          focusedPath="README.md"
          focusRequestId={1}
        />,
      );

      const appCard = screen
        .getByRole("button", { name: /App\.tsx/i })
        .closest("div")!;
      const readmeCard = screen
        .getByRole("button", { name: /README\.md/i })
        .closest("div")!;

      const appScrollSpy = vi.fn();
      const readmeScrollSpy = vi.fn();
      appCard.scrollIntoView = appScrollSpy;
      readmeCard.scrollIntoView = readmeScrollSpy;

      // Collapse README.md, then re-trigger with incremented focusRequestId
      await user.click(screen.getByRole("button", { name: /README\.md/i }));
      expect(screen.queryByText("+# Helix")).not.toBeInTheDocument();

      rerender(
        <DiffReviewPanel
          changes={changes}
          focusedPath="README.md"
          focusRequestId={2}
        />,
      );

      expect(screen.getByText("+# Helix")).toBeInTheDocument();
      expect(readmeScrollSpy).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "start",
      });
      expect(appScrollSpy).not.toHaveBeenCalled();
    } finally {
      window.requestAnimationFrame = originalRaf;
      window.cancelAnimationFrame = originalCancelRaf;
    }
  });

  it("uses touch-friendly accordion rows and stacks file name and directory on narrow screens", () => {
    render(
      <DiffReviewPanel
        changes={[
          {
            path: "src/components/nested/VeryLongFileName.tsx",
            status: "modified",
            added: 4,
            removed: 2,
            diff: "@@ -1 +1 @@\n-old\n+new",
          },
        ]}
        onCommit={vi.fn()}
      />,
    );

    const fileBtn = screen.getByRole("button", { name: /VeryLongFileName\.tsx/i });
    expect(fileBtn.className).toContain("py-2.5");
    const nameEl = screen.getByText("VeryLongFileName.tsx");
    expect(nameEl.parentElement?.className).toContain("flex-col");
    expect(nameEl.parentElement?.className).toContain("sm:flex-row");

    const commitInput = screen.getByPlaceholderText("Commit message...");
    expect(commitInput.className).toContain("h-9");
  });
});
