import { useState } from "react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_STATUS_HOLD_MS } from "../utils/stabilizeLiveStatus";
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
  isLive = false,
}: {
  items: ToolCallGroupItem[];
  groupKey?: string;
  defaultExpanded?: boolean;
  workingDir?: string | null;
  isLive?: boolean;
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
      isLive={isLive}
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

  it("holds Executing tools state across brief gaps between sequential tools when live", () => {
    vi.useFakeTimers();
    try {
      const runningItems: ToolCallGroupItem[] = [
        {
          key: "tc-1",
          toolCall: {
            toolCallId: "tc-1",
            name: "read_file",
            title: "a.ts",
            kind: "read",
            status: "completed",
          },
        },
        {
          key: "tc-2",
          toolCall: {
            toolCallId: "tc-2",
            name: "read_file",
            title: "b.ts",
            kind: "read",
            status: "in_progress",
          },
        },
      ];

      const completedItems: ToolCallGroupItem[] = [
        runningItems[0],
        {
          key: "tc-2",
          toolCall: {
            ...runningItems[1].toolCall,
            status: "completed",
          },
        },
      ];

      const { rerender } = render(
        <StatefulToolCallGroup items={runningItems} isLive={true} />,
      );
      expect(screen.getByText("Executing tools")).toBeInTheDocument();
      expect(screen.getByText("running")).toBeInTheDocument();

      // Tool 2 finishes while turn is still live -> holds Executing tools instead of flickering
      rerender(<StatefulToolCallGroup items={completedItems} isLive={true} />);
      expect(screen.getByText("Executing tools")).toBeInTheDocument();
      expect(screen.getByText("running")).toBeInTheDocument();

      // After hold window with no new tools -> settles cleanly to Used 2 tools / completed
      act(() => {
        vi.advanceTimersByTime(DEFAULT_STATUS_HOLD_MS);
      });
      expect(screen.getByText("Used 2 tools")).toBeInTheDocument();
      expect(screen.getByText("completed")).toBeInTheDocument();

      // If another tool starts and then the turn ends (isLive=false), settles immediately
      rerender(<StatefulToolCallGroup items={runningItems} isLive={true} />);
      expect(screen.getByText("Executing tools")).toBeInTheDocument();
      rerender(<StatefulToolCallGroup items={completedItems} isLive={false} />);
      expect(screen.getByText("Used 2 tools")).toBeInTheDocument();
      expect(screen.getByText("completed")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders a pruned single tool call with subtle badge and informative notice when expanded", async () => {
    const user = userEvent.setup();
    render(
      <StatefulToolCallGroup
        items={[
          {
            key: "tc-pruned",
            toolCall: {
              toolCallId: "tc-pruned",
              name: "run_command",
              title: "cargo test",
              kind: "execute",
              status: "completed",
              pruned: true,
            },
          },
        ]}
      />,
    );

    const btn = screen.getByRole("button", { name: /run_command: cargo test/i });
    expect(btn).toBeInTheDocument();
    expect(screen.getByText("Pruned")).toBeInTheDocument();
    expect(screen.getByText("completed")).toBeInTheDocument();

    await user.click(btn);
    expect(
      screen.getByText(
        /Raw input and output payloads were pruned to save storage space/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/No additional details recorded/i),
    ).not.toBeInTheDocument();
  });

  it("renders a group of pruned tool calls with summary indicator and per-item notices", async () => {
    const user = userEvent.setup();
    render(
      <StatefulToolCallGroup
        items={[
          {
            key: "tc-1",
            toolCall: {
              toolCallId: "tc-1",
              name: "read_file",
              title: "src/main.rs",
              kind: "read",
              status: "completed",
              pruned: true,
            },
          },
          {
            key: "tc-2",
            toolCall: {
              toolCallId: "tc-2",
              name: "run_command",
              title: "npm test",
              kind: "execute",
              status: "completed",
              pruned: true,
            },
          },
        ]}
      />,
    );

    const groupBtn = screen.getByRole("button", { name: /Used 2 tools/i });
    expect(screen.getByText("pruned")).toBeInTheDocument();

    await user.click(groupBtn);
    const firstRow = screen.getByRole("button", {
      name: /read_file: src\/main\.rs/i,
    });
    await user.click(firstRow);
    expect(
      screen.getByText(
        /Raw input and output payloads were pruned to save storage space/i,
      ),
    ).toBeInTheDocument();
  });

  it("renders size-truncated tool payloads cleanly without raw truncation markers", async () => {
    const user = userEvent.setup();
    render(
      <StatefulToolCallGroup
        items={[
          {
            key: "tc-trunc",
            toolCall: {
              toolCallId: "tc-trunc",
              name: "run_command",
              title: "cargo test --workspace\n... [truncated]",
              kind: "execute",
              status: "completed",
              command: "cargo test --workspace --all-targets\n... [truncated]",
              output: "running 42 tests\ntest ok\n... [truncated]",
            },
          },
        ]}
      />,
    );

    expect(screen.getByText("Truncated")).toBeInTheDocument();
    const btn = screen.getByRole("button", {
      name: /run_command: cargo test --workspace…/i,
    });
    await user.click(btn);

    expect(
      screen.getByText("cargo test --workspace --all-targets"),
    ).toBeInTheDocument();
    expect(screen.getByText(/running 42 tests/)).toBeInTheDocument();
    expect(screen.queryByText(/\.\.\. \[truncated\]/)).not.toBeInTheDocument();
    expect(
      screen.getByText(/Input was truncated to stay within storage limits/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Output was truncated to stay within storage limits/i),
    ).toBeInTheDocument();
  });

  it("handles fully omitted truncated output marker without rendering an empty pre block", async () => {
    const user = userEvent.setup();
    render(
      <StatefulToolCallGroup
        items={[
          {
            key: "tc-omitted",
            toolCall: {
              toolCallId: "tc-omitted",
              name: "read_file",
              title: "huge.log",
              kind: "read",
              status: "completed",
              output: "... [truncated]",
            },
          },
        ]}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: /read_file: huge\.log/i }),
    );
    expect(
      screen.getByText(
        /Output payload was omitted because it exceeded storage limits/i,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("... [truncated]")).not.toBeInTheDocument();
  });

  it("caps the expanded group list height and scrolls internally while keeping the toggle header outside", async () => {
    const user = userEvent.setup();
    const items: ToolCallGroupItem[] = Array.from({ length: 15 }, (_, idx) => ({
      key: `tc-${idx + 1}`,
      toolCall: {
        toolCallId: `tc-${idx + 1}`,
        name: "read_file",
        title: `src/file-${idx + 1}.ts`,
        kind: "read",
        status: "completed",
      },
    }));

    render(<StatefulToolCallGroup items={items} />);

    const headerBtn = screen.getByRole("button", { name: /Used 15 tools/i });
    expect(screen.queryByTestId("tool-call-group-list")).not.toBeInTheDocument();

    await user.click(headerBtn);

    const listContainer = screen.getByTestId("tool-call-group-list");
    expect(listContainer.className).toContain("max-h-[21rem]");
    expect(listContainer.className).toContain("overflow-y-auto");
    expect(listContainer.contains(headerBtn)).toBe(false);
    expect(
      screen.getByRole("button", { name: /read_file: src\/file-15\.ts/i }),
    ).toBeInTheDocument();

    // Header remains directly clickable to collapse the group
    await user.click(headerBtn);
    expect(screen.queryByTestId("tool-call-group-list")).not.toBeInTheDocument();
  });

  it("shows the primary active long-running task while collapsed and collapses consecutive polling calls when expanded", async () => {
    const user = userEvent.setup();
    const items: ToolCallGroupItem[] = [
      {
        key: "tc-build",
        toolCall: {
          toolCallId: "tc-build",
          name: "run_command",
          title: "npm run build",
          kind: "execute",
          status: "completed",
        },
      },
      {
        key: "tc-test",
        toolCall: {
          toolCallId: "tc-test",
          name: "run_command",
          title: "cargo test --workspace",
          kind: "execute",
          status: "in_progress",
          command: "cargo test --workspace",
        },
      },
      {
        key: "tc-poll-1",
        toolCall: {
          toolCallId: "tc-poll-1",
          name: "manage_task",
          title: "Run manage_task",
          status: "completed",
          output: "still running",
        },
      },
      {
        key: "tc-poll-2",
        toolCall: {
          toolCallId: "tc-poll-2",
          name: "manage_task",
          title: "Run manage_task",
          status: "completed",
          output: "still running",
        },
      },
      {
        key: "tc-poll-3",
        toolCall: {
          toolCallId: "tc-poll-3",
          name: "manage_task",
          title: "Run manage_task",
          status: "in_progress",
        },
      },
    ];

    render(<StatefulToolCallGroup items={items} isLive={true} />);

    // Collapsed: active preview shows cargo test --workspace, not manage_task
    const activePreview = screen.getByTestId("tool-call-group-active-preview");
    expect(activePreview).toHaveTextContent("cargo test --workspace");
    expect(activePreview).not.toHaveTextContent("manage_task");

    // Expand group: 3 consecutive manage_task calls collapse into a single ×3 row
    await user.click(screen.getByRole("button", { name: /Executing tools/i }));
    expect(screen.getByText("×3")).toBeInTheDocument();
    expect(screen.getAllByText(/Run manage_task/i)).toHaveLength(1);

    // Expanding the collapsed repeat group reveals individual checks
    await user.click(screen.getByRole("button", { name: /Run manage_task/i }));
    expect(screen.getAllByText(/Run manage_task/i)).toHaveLength(4);
  });
});
