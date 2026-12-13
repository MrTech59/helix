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

  it("resolves conversationId from parent assistant reply when tool output omits it", () => {
    const messages: Message[] = [
      {
        id: "m1",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "tc-a",
          name: "invoke_subagent",
          title: "Run invoke_subagent",
          status: "completed",
          command: JSON.stringify({
            Role: "Worker A",
            TypeName: "self",
            Prompt: "Run loop A",
          }),
        }),
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "m2",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "tc-b",
          name: "invoke_subagent",
          title: "Run invoke_subagent",
          status: "completed",
          command: JSON.stringify({
            Role: "Worker B",
            TypeName: "self",
            Prompt: "Run loop B",
          }),
        }),
        created_at: "2026-01-01T00:00:01Z",
      },
      {
        id: "m3",
        session_id: "s1",
        role: "assistant",
        content:
          "Started **Worker A** (`9c88b18a-4aed-4d4b-87e5-073e1ca421b6`) and **Worker B** (`804395af-c880-4beb-b110-b639f0390701`) in parallel.",
        created_at: "2026-01-01T00:00:02Z",
      },
    ];

    const runs = extractSubagentRuns(messages, []);
    expect(runs[0].conversationId).toBe(
      "9c88b18a-4aed-4d4b-87e5-073e1ca421b6",
    );
    expect(runs[1].conversationId).toBe(
      "804395af-c880-4beb-b110-b639f0390701",
    );
  });

  it("normalizes OMP wait details.jobs and Claude/OMP task tool calls", () => {
    const messages: Message[] = [
      {
        id: "m-wait",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "tc-wait",
          name: "wait",
          title: "wait",
          status: "in_progress",
          output: JSON.stringify({
            details: {
              jobs: [
                {
                  agentUrlId: "workerA",
                  status: "running",
                  prompt: "Loop A",
                },
                {
                  agentUrlId: "workerB",
                  status: "completed",
                  output: "Done B",
                },
              ],
            },
          }),
        }),
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "m-claude",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "tc-agent",
          name: "Agent",
          title: "Agent",
          status: "completed",
          command: JSON.stringify({
            description: "Code Reviewer",
            subagent_type: "research",
            prompt: "Review diff",
          }),
        }),
        created_at: "2026-01-01T00:00:01Z",
      },
    ];

    const runs = extractSubagentRuns(messages, []);
    expect(runs).toHaveLength(3);
    expect(runs[0]).toMatchObject({
      role: "workerA",
      typeName: "omp",
      status: "running",
    });
    expect(runs[1]).toMatchObject({
      role: "workerB",
      typeName: "omp",
      status: "completed",
      output: "Done B",
    });
    expect(runs[2]).toMatchObject({
      role: "Code Reviewer",
      typeName: "research",
      prompt: "Review diff",
    });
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
