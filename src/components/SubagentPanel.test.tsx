import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { extractSubagentRuns, SubagentPanel } from "./SubagentPanel";
import * as api from "../api";
import type { Message } from "../types";

vi.mock("../api", () => ({
  readSubagentActivity: vi.fn(),
}));

describe("extractSubagentRuns", () => {
  it("extracts invoke_subagent runs from persisted tool messages and live tool calls", () => {
    const messages: Message[] = [
      {
        id: "m1",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "tc-1",
          name: "invoke_subagent",
          title: "Run invoke_subagent",
          status: "completed",
          command: JSON.stringify({
            Role: "Game Logic Reader",
            TypeName: "research",
            Prompt: "Read game.js",
          }),
          output: JSON.stringify({
            conversationId: "11111111-1111-1111-1111-111111111111",
          }),
        }),
        created_at: "2026-01-01T00:00:00Z",
      },
    ];

    const runs = extractSubagentRuns(messages, []);
    expect(runs).toEqual([
      {
        toolCallId: "tc-1",
        role: "Game Logic Reader",
        typeName: "research",
        prompt: "Read game.js",
        conversationId: "11111111-1111-1111-1111-111111111111",
        status: "completed",
        output: JSON.stringify({
          conversationId: "11111111-1111-1111-1111-111111111111",
        }),
      },
    ]);
  });
});

describe("SubagentPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("polls and renders transcript entries for the selected subagent", async () => {
    vi.mocked(api.readSubagentActivity).mockResolvedValue({
      conversationId: "11111111-1111-1111-1111-111111111111",
      status: "done",
      entries: [
        {
          stepIndex: 1,
          kind: "tool",
          status: "DONE",
          timestamp: "2026-12-13T03:00:01Z",
          title: "run_command",
          text: '{"CommandLine":"echo step 1"}',
        },
        {
          stepIndex: 2,
          kind: "output",
          status: "DONE",
          timestamp: "2026-12-13T03:00:02Z",
          title: "GENERIC",
          text: "Worker A step 1",
        },
      ],
    });

    render(
      <SubagentPanel
        runs={[
          {
            toolCallId: "tc-1",
            role: "Worker A",
            typeName: "self",
            prompt: "Run 30s command",
            conversationId: "11111111-1111-1111-1111-111111111111",
            status: "completed",
          },
        ]}
        selectedId="tc-1"
        onSelect={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(api.readSubagentActivity).toHaveBeenCalledWith(
        "11111111-1111-1111-1111-111111111111",
      );
      expect(screen.getByText("Worker A step 1")).toBeInTheDocument();
      expect(screen.getByText("run_command")).toBeInTheDocument();
    });
  });
});
