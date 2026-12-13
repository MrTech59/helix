import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DiffReviewPanel } from "./DiffReviewPanel";

describe("DiffReviewPanel", () => {
  it("renders empty state when there are no changes", () => {
    render(<DiffReviewPanel changes={[]} />);
    expect(
      screen.getByText(/No file changes captured yet/i),
    ).toBeInTheDocument();
  });

  it("renders summary counts, file rows, and toggles diff sections", async () => {
    const user = userEvent.setup();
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
  });
});
