import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import {
  shortenToolTitle,
  ToolCallGroup,
  type ToolCallGroupItem,
} from "./ToolCallGroup";

function StatefulToolCallGroup({
  items,
  groupKey = "g1",
  defaultExpanded = false,
  workingDir,
}: {
  items: ToolCallGroupItem[];
  groupKey?: string;
  defaultExpanded?: boolean;
  workingDir?: string | null;
}) {
  const [groupExpanded, setGroupExpanded] = useState(defaultExpanded);
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>(
    {},
  );
  return (
    <ToolCallGroup
      items={items}
      groupKey={groupKey}
      isGroupExpanded={groupExpanded}
      onToggleGroup={() => setGroupExpanded((v) => !v)}
      expandedItems={expandedItems}
      onToggleItem={(key) =>
        setExpandedItems((prev) => ({ ...prev, [key]: !prev[key] }))
      }
      workingDir={workingDir}
    />
  );
}

describe("ToolCallGroup", () => {
  it("renders nothing when items is empty", () => {
    const { container } = render(<StatefulToolCallGroup items={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders a single tool call directly and expands its details", async () => {
    const user = userEvent.setup();
    render(
      <StatefulToolCallGroup
        items={[
          {
            key: "tc-1",
            toolCall: {
              toolCallId: "tc-1",
              name: "run_command",
              title: "git status",
              kind: "execute",
              status: "completed",
              command: "git status",
              output: "nothing to commit",
            },
          },
        ]}
      />,
    );

    const btn = screen.getByRole("button", { name: /run_command: git status/i });
    expect(btn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("1 tools")).not.toBeInTheDocument();
    expect(screen.queryByText("nothing to commit")).not.toBeInTheDocument();

    await user.click(btn);
    expect(btn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("git status")).toBeInTheDocument();
    expect(screen.getByText("nothing to commit")).toBeInTheDocument();
  });

  it("collapses multiple tool calls into a single line showing the latest call and expands to individual calls", async () => {
    const user = userEvent.setup();
    const items: ToolCallGroupItem[] = [
      {
        key: "tc-1",
        toolCall: {
          toolCallId: "tc-1",
          name: "read_file",
          title: "package.json",
          kind: "read",
          status: "completed",
          command: "package.json",
          output: '{"name":"helix"}',
        },
      },
      {
        key: "tc-2",
        toolCall: {
          toolCallId: "tc-2",
          name: "edit_file",
          title: "Cargo.toml",
          kind: "edit",
          status: "completed",
          command: "Cargo.toml",
          output: "updated version",
        },
      },
      {
        key: "tc-3",
        toolCall: {
          toolCallId: "tc-3",
          name: "run_command",
          title: "cargo test",
          kind: "execute",
          status: "completed",
          command: "cargo test",
          output: "test result: ok.",
        },
      },
    ];

    render(<StatefulToolCallGroup items={items} />);

    // Collapsed: shows generic summary count + status without raw command clutter
    const summaryBtn = screen.getByRole("button", {
      name: /Used 3 tools/i,
    });
    expect(summaryBtn).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("completed")).toBeInTheDocument();
    expect(screen.queryByText(/run_command: cargo test/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/read_file: package\.json/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/edit_file: Cargo\.toml/i)).not.toBeInTheDocument();

    // Expand group -> all individual calls appear
    await user.click(summaryBtn);
    expect(
      screen.getByRole("button", { name: /Used 3 tools/i }),
    ).toHaveAttribute("aria-expanded", "true");
    // Only the header shows the "completed" text pill; child rows use check icons
    expect(screen.getAllByText("completed")).toHaveLength(1);
    const firstCallBtn = screen.getByRole("button", {
      name: /read_file: package\.json/i,
    });
    expect(firstCallBtn).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /edit_file: Cargo\.toml/i }),
    ).toBeInTheDocument();

    // Expand an individual tool call inside the group
    await user.click(firstCallBtn);
    expect(screen.getByText('{"name":"helix"}')).toBeInTheDocument();
  });

  it("shows generic executing summary while tool calls are running", () => {
    const items: ToolCallGroupItem[] = [
      {
        key: "tc-1",
        toolCall: {
          toolCallId: "tc-1",
          name: "read_file",
          title: "src/App.tsx",
          status: "completed",
        },
      },
      {
        key: "tc-2",
        toolCall: {
          toolCallId: "tc-2",
          name: "run_command",
          title: "npm test",
          kind: "execute",
          status: "in_progress",
        },
      },
      {
        key: "tc-3",
        toolCall: {
          toolCallId: "tc-3",
          name: "read_file",
          title: "README.md",
          status: "completed",
        },
      },
    ];

    render(<StatefulToolCallGroup items={items} />);

    expect(
      screen.getByRole("button", { name: /Executing tools/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("3 tools")).toBeInTheDocument();
    expect(screen.getByText("running")).toBeInTheDocument();
  });

  it("shows failure count badge when any tool call in the group failed", () => {
    const items: ToolCallGroupItem[] = [
      {
        key: "tc-1",
        toolCall: {
          toolCallId: "tc-1",
          name: "read_file",
          title: "a.ts",
          status: "completed",
        },
      },
      {
        key: "tc-2",
        toolCall: {
          toolCallId: "tc-2",
          name: "run_command",
          title: "npm test",
          status: "failed",
        },
      },
    ];

    render(<StatefulToolCallGroup items={items} />);

    expect(
      screen.getByRole("button", { name: /Used 2 tools/i }),
    ).toBeInTheDocument();
    const badge = screen.getByText("1 failed");
    expect(badge.className).toContain("text-destructive");
  });

  it("shortens workspace-relative file paths and strips File prefix", async () => {
    const user = userEvent.setup();
    expect(
      shortenToolTitle(
        "File /C:/dev/helix-acp/src-tauri/Cargo.toml",
        "C:\\dev\\helix-acp",
      ),
    ).toBe("src-tauri/Cargo.toml");
    expect(
      shortenToolTitle("File /C:/other/path/file.ts", "C:\\dev\\helix-acp"),
    ).toBe("C:/other/path/file.ts");
    expect(shortenToolTitle("git status", "C:\\dev\\helix-acp")).toBe(
      "git status",
    );

    render(
      <StatefulToolCallGroup
        workingDir="C:\dev\helix-acp"
        items={[
          {
            key: "tc-1",
            toolCall: {
              toolCallId: "tc-1",
              name: "read_file",
              title: "File /C:/dev/helix-acp/src/api.ts",
              kind: "read",
              status: "completed",
            },
          },
          {
            key: "tc-2",
            toolCall: {
              toolCallId: "tc-2",
              name: "read_file",
              title: "File /C:/dev/helix-acp/src-tauri/Cargo.toml",
              kind: "read",
              status: "completed",
            },
          },
        ]}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Used 2 tools/i }));
    expect(
      screen.getByRole("button", { name: /read_file: src-tauri\/Cargo\.toml/i }),
    ).toBeInTheDocument();
  });
});
