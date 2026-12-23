import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it("extracts ACP subagent updates from persisted subagent messages and liveSubagents and merges with tool calls", () => {
    const messages: Message[] = [
      {
        id: "m-tool",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "tc-sub",
          name: "invoke_subagent",
          title: "Run invoke_subagent",
          status: "running",
          command: JSON.stringify({
            Role: "Subagent",
            TypeName: "research",
            Prompt: "Inspect protocol",
          }),
          output: JSON.stringify({
            conversationId: "child-acp-1",
          }),
        }),
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "m-sub-persisted",
        session_id: "s1",
        role: "subagent",
        content: JSON.stringify({
          sessionId: "child-acp-2",
          title: "Persisted Worker",
          description: "Runs tests",
          status: "completed",
          output: "All tests passed",
        }),
        created_at: "2026-01-01T00:00:01Z",
      },
    ];

    const runs = extractSubagentRuns(messages, [], [
      {
        sessionId: "child-acp-1",
        title: "Protocol Analyst",
        description: "Checks ACP v1",
        status: "failed",
        error: "Permission denied",
        cwd: "/repo",
      },
    ]);

    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatchObject({
      toolCallId: "tc-sub",
      role: "Protocol Analyst",
      conversationId: "child-acp-1",
      status: "failed",
      error: "Permission denied",
      cwd: "/repo",
      source: "acp",
    });
    expect(runs[1]).toMatchObject({
      toolCallId: "acp-subagent-child-acp-2",
      role: "Persisted Worker",
      typeName: "acp",
      conversationId: "child-acp-2",
      status: "completed",
      output: "All tests passed",
      source: "acp",
    });
  });

  it("extracts Antigravity swarm add tool calls and merges swarmMembers roster snapshots", () => {
    const messages: Message[] = [
      {
        id: "m-swarm-1",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "tc-swarm-1",
          name: "swarm",
          title: "Add swarm worker @author",
          status: "completed",
          command: JSON.stringify({
            action: "add",
            name: "author",
            brief: "Implement feature",
          }),
          output: JSON.stringify({
            conversation_id: "11111111-1111-1111-1111-111111111111",
          }),
        }),
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "m-swarm-batch",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "tc-swarm-batch",
          name: "swarm",
          title: "Add 2 swarm workers",
          status: "running",
          command: JSON.stringify({
            action: "add",
            name: "worker",
            brief: "Audit files",
            tasks: ["Check a.ts", "Check b.ts"],
          }),
        }),
        created_at: "2026-01-01T00:00:01Z",
      },
    ];

    const runs = extractSubagentRuns(messages, [], [], [
      {
        name: "author",
        role: "worker",
        conversationId: "11111111-1111-1111-1111-111111111111",
        status: "waiting",
      },
      {
        name: "worker-1",
        role: "worker",
        conversationId: "22222222-2222-2222-2222-222222222222",
        status: "running",
      },
      {
        name: "reviewer",
        role: "worker",
        conversationId: "33333333-3333-3333-3333-333333333333",
        status: "running",
      },
    ]);

    expect(runs).toHaveLength(4);
    expect(runs[0]).toMatchObject({
      role: "@author",
      typeName: "swarm",
      conversationId: "11111111-1111-1111-1111-111111111111",
      status: "waiting",
    });
    expect(runs[1]).toMatchObject({
      role: "@worker-1",
      typeName: "swarm",
      prompt: "Audit files\n\nCheck a.ts",
      conversationId: "22222222-2222-2222-2222-222222222222",
      status: "running",
    });
    expect(runs[2]).toMatchObject({
      role: "@worker-2",
      typeName: "swarm",
      prompt: "Audit files\n\nCheck b.ts",
      conversationId: null,
    });
    expect(runs[3]).toMatchObject({
      role: "@reviewer",
      typeName: "swarm",
      conversationId: "33333333-3333-3333-3333-333333333333",
      status: "running",
    });
  });

  it("links invoke_subagent tool calls lacking output conversationId to detached subagent records by role", () => {
    const messages: Message[] = [
      {
        id: "m-invoke-1",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "tc-backend",
          name: "invoke_subagent",
          title: "Run invoke_subagent",
          status: "completed",
          command: JSON.stringify({
            Role: "Backend Auditor",
            TypeName: "research",
            Prompt: "Inspect protocol.rs",
          }),
        }),
        created_at: "2026-01-01T00:00:00Z",
      },
    ];

    const runs = extractSubagentRuns(messages, [], [], [
      {
        name: "Backend Auditor",
        role: "research",
        conversationId: "5736c559-a239-4456-a125-9de359599847",
        status: "",
      },
    ]);

    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      toolCallId: "tc-backend",
      role: "Backend Auditor",
      typeName: "research",
      conversationId: "5736c559-a239-4456-a125-9de359599847",
      status: "completed",
    });
  });

  it("parses OMP multi-task launches without a duplicate task tab and extracts <task-result> Markdown instead of raw JSON", () => {
    const messages: Message[] = [
      {
        id: "m-omp-task",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "functions.task:0",
          name: "task",
          title: "task",
          status: "completed",
          command: JSON.stringify({
            tasks: [
              {
                agent: "scout",
                name: "BackendAuditor",
                task: "Inspect protocol.rs",
              },
              {
                agent: "scout",
                name: "FrontendAuditor",
                task: "Inspect SubagentPanel.tsx",
              },
            ],
          }),
        }),
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "m-omp-wait-running",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "functions.wait:1",
          name: "wait",
          title: "wait",
          status: "completed",
          output: JSON.stringify({
            details: {
              jobs: [
                {
                  agentUrlId: "BackendAuditor",
                  label: "BackendAuditor",
                  status: "running",
                  durationMs: 6180,
                  requests: 2,
                  contextTokens: 7277,
                  contextWindow: 128000,
                  resolvedModel: "lite/Kimi-K2.7:medium",
                },
              ],
            },
          }),
        }),
        created_at: "2026-01-01T00:00:01Z",
      },
      {
        id: "m-omp-wait-done",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "functions.wait:2",
          name: "wait",
          title: "wait",
          status: "completed",
          output: JSON.stringify({
            content: [
              {
                type: "text",
                text: '<task-result id="BackendAuditor" agent="scout" status="completed" model="lite/Kimi-K2.7:medium" duration="34.7s">\n<output>\n- **Streaming** — `TextDelta` and `ThoughtDelta`\n</output>\n</task-result>',
              },
            ],
          }),
        }),
        created_at: "2026-01-01T00:00:02Z",
      },
    ];

    const runs = extractSubagentRuns(messages, []);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatchObject({
      toolCallId: "omp-job-BackendAuditor",
      role: "BackendAuditor",
      typeName: "scout",
      prompt: "Inspect protocol.rs",
      status: "completed",
      model: "lite/Kimi-K2.7:medium",
      output: "- **Streaming** — `TextDelta` and `ThoughtDelta`",
    });
    expect(runs[0].metrics).toEqual([{ label: "Time", value: "34.7s" }]);
    expect(runs[1]).toMatchObject({
      toolCallId: "omp-job-FrontendAuditor",
      role: "FrontendAuditor",
      typeName: "scout",
      prompt: "Inspect SubagentPanel.tsx",
    });
  });

  it("extracts Copilot background subagents, Claude Agent run_in_background/model, and OMP live jsonl links", () => {
    const messages: Message[] = [
      {
        id: "m-copilot",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "cp-1",
          name: "task",
          title: "Run task",
          status: "completed",
          command: JSON.stringify({
            agent_type: "explore",
            description: "Copilot Explorer",
            prompt: "Scan routes",
            mode: "background",
            model: "gpt-5.4",
          }),
        }),
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "m-claude-bg",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "cl-1",
          name: "Agent",
          title: "Agent",
          status: "completed",
          command: JSON.stringify({
            description: "Claude BG",
            subagent_type: "general-purpose",
            prompt: "Run checks",
            model: "sonnet",
            run_in_background: true,
          }),
        }),
        created_at: "2026-01-01T00:00:01Z",
      },
      {
        id: "m-omp-task",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "functions.task:0",
          name: "task",
          title: "task",
          status: "completed",
          command: JSON.stringify({
            tasks: [{ agent: "scout", name: "BackendAuditor", task: "Audit" }],
          }),
        }),
        created_at: "2026-01-01T00:00:02Z",
      },
    ];

    const runs = extractSubagentRuns(messages, [], [], [
      {
        name: "BackendAuditor",
        role: "omp",
        conversationId: "omp:root-1:BackendAuditor",
        status: "",
      },
    ]);

    expect(runs).toHaveLength(3);
    expect(runs[0]).toMatchObject({
      toolCallId: "cp-1",
      role: "Copilot Explorer",
      typeName: "explore",
      model: "gpt-5.4",
      conversationId: "copilot-task:cp-1",
      status: "running",
    });
    expect(runs[1]).toMatchObject({
      toolCallId: "cl-1",
      role: "Claude BG",
      typeName: "general-purpose",
      model: "sonnet",
      status: "running",
    });
    expect(runs[2]).toMatchObject({
      toolCallId: "omp-job-BackendAuditor",
      role: "BackendAuditor",
      conversationId: "omp:root-1:BackendAuditor",
    });
  });

  it("extracts OpenCode subagent tool calls, avoids raw metadata JSON, and attributes ses_* child tool calls", () => {
    const messages: Message[] = [
      {
        id: "m-oc-sub",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "chatcmpl-tool-1",
          name: "subagent",
          title: "subagent",
          status: "completed",
          kind: "think",
          command: JSON.stringify({
            agent: "explore",
            description: "Backend protocol audit",
            prompt: "Inspect protocol.rs",
          }),
          output: JSON.stringify({
            metadata: {
              sessionID: "ses_abc123",
              status: "running",
              truncated: false,
            },
          }),
        }),
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "m-oc-child-tool",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "ses_abc123:chatcmpl-tool-read",
          name: "read",
          title: "Backend protocol audit: read",
          status: "completed",
          kind: "read",
          command: "crates/helix-core/src/acp/protocol.rs",
        }),
        created_at: "2026-01-01T00:00:01Z",
      },
    ];

    const runs = extractSubagentRuns(messages, []);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      toolCallId: "chatcmpl-tool-1",
      role: "Backend protocol audit",
      typeName: "explore",
      prompt: "Inspect protocol.rs",
      conversationId: "ses_abc123",
      status: "running",
      output: "- `read` (completed): `crates/helix-core/src/acp/protocol.rs`",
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

    // Collapsible tool card expands on click to reveal full payload
    fireEvent.click(screen.getByText("run_command"));
    expect(
      screen.getByText('{"CommandLine":"echo step 1"}'),
    ).toBeInTheDocument();
  });

  it("renders response entries and OMP output as formatted Markdown and displays metrics", async () => {
    vi.mocked(api.readSubagentActivity).mockResolvedValue({
      conversationId: "11111111-1111-1111-1111-111111111111",
      status: "done",
      entries: [
        {
          stepIndex: 1,
          kind: "response",
          status: "DONE",
          timestamp: "2026-12-13T03:00:05Z",
          title: "Response",
          text: "**Summary**: All checks passed.",
        },
      ],
    });

    render(
      <SubagentPanel
        runs={[
          {
            toolCallId: "tc-md",
            role: "Backend Auditor",
            typeName: "research",
            prompt: "Audit",
            conversationId: "11111111-1111-1111-1111-111111111111",
            status: "completed",
            model: "lite/Kimi-K2.7",
            metrics: [{ label: "Time", value: "6.2s" }],
          },
        ]}
        selectedId="tc-md"
        onSelect={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Summary")).toBeInTheDocument();
      expect(screen.getByText("lite/Kimi-K2.7")).toBeInTheDocument();
      expect(screen.getByText("6.2s")).toBeInTheDocument();
    });
  });

  it("renders ACP subagent error banner and streamed output when transcript file is empty", async () => {
    vi.mocked(api.readSubagentActivity).mockResolvedValue({
      conversationId: "child-acp-err",
      status: "running",
      entries: [],
    });

    render(
      <SubagentPanel
        runs={[
          {
            toolCallId: "acp-subagent-child-acp-err",
            role: "Failing Worker",
            typeName: "acp",
            prompt: "Run check",
            conversationId: "child-acp-err",
            status: "failed",
            error: "The agent stopped because its reply reached the output token limit.",
            cwd: "/workspace/app",
            output: "Partial streamed output",
            source: "acp",
          },
        ]}
        selectedId="acp-subagent-child-acp-err"
        onSelect={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByText(
          "The agent stopped because its reply reached the output token limit.",
        ),
      ).toBeInTheDocument();
      expect(screen.getByText("/workspace/app")).toBeInTheDocument();
      expect(screen.getByText("Partial streamed output")).toBeInTheDocument();
    });
  });

  it("uses horizontally scrollable run pills, wrapping metadata chips, and touch-sized refresh button", async () => {
    vi.mocked(api.readSubagentActivity).mockResolvedValue({
      conversationId: "conv-mobile-1",
      status: "completed",
      entries: [],
    });

    render(
      <SubagentPanel
        runs={[
          {
            toolCallId: "tc-m1",
            role: "Mobile Researcher",
            typeName: "research",
            model: "gemini-2.5-pro",
            prompt: "Audit layout",
            conversationId: "conv-mobile-1",
            status: "completed",
          },
          {
            toolCallId: "tc-m2",
            role: "Mobile Tester",
            typeName: "self",
            prompt: "Verify layout",
            conversationId: null,
            status: "running",
          },
        ]}
        selectedId="tc-m1"
        onSelect={vi.fn()}
      />,
    );

    const pillBtn = screen.getByRole("button", { name: "Mobile Researcher" });
    expect(pillBtn.parentElement?.className).toContain("overflow-x-auto");

    const typeBadge = screen.getByText("research");
    expect(typeBadge.parentElement?.className).toContain("flex-wrap");

    const refreshBtn = screen.getByRole("button", {
      name: "Refresh subagent output",
    });
    expect(refreshBtn.className).toContain("h-9");
    expect(refreshBtn.className).toContain("w-9");
  });

  it("keeps completed subagent showing completed icon even if transcript snapshot still reports running", async () => {
    vi.mocked(api.readSubagentActivity).mockResolvedValue({
      conversationId: "conv-done-1",
      status: "running",
      entries: [
        {
          stepIndex: 1,
          kind: "tool",
          title: "generate_image",
          status: "DONE",
          text: "Saved image",
          timestamp: "",
        },
      ],
    });

    const { container } = render(
      <SubagentPanel
        runs={[
          {
            toolCallId: "tc-done-1",
            role: "Cursor Style Designer",
            typeName: "image-generator",
            prompt: "Generate styles",
            conversationId: "conv-done-1",
            status: "completed",
            source: "tool",
          },
        ]}
        selectedId="tc-done-1"
        onSelect={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("generate_image")).toBeInTheDocument();
    });

    expect(container.querySelector(".animate-spin")).toBeNull();
    expect(container.querySelector(".text-emerald-400")).not.toBeNull();
  });

  it("marks targeted swarm workers as killed when swarm(action: 'kill') tool call is recorded", () => {
    const messages: Message[] = [
      {
        id: "m-add-1",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "tc-add-1",
          name: "swarm",
          title: "swarm",
          status: "completed",
          command: JSON.stringify({
            action: "add",
            name: "backend",
            brief: "Audit backend",
          }),
        }),
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "m-add-2",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "tc-add-2",
          name: "swarm",
          title: "swarm",
          status: "completed",
          command: JSON.stringify({
            action: "add",
            name: "frontend",
            brief: "Audit frontend",
          }),
        }),
        created_at: "2026-01-01T00:00:01Z",
      },
      {
        id: "m-kill-1",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "tc-kill-1",
          name: "swarm",
          title: "swarm",
          status: "completed",
          command: JSON.stringify({
            action: "kill",
            name: "backend",
          }),
        }),
        created_at: "2026-01-01T00:00:02Z",
      },
    ];

    const runs = extractSubagentRuns(messages, []);
    expect(runs).toHaveLength(2);
    expect(runs.find((r) => r.role === "@backend")?.status).toBe("killed");
    expect(runs.find((r) => r.role === "@frontend")?.status).toBe("completed");
  });

  it("does not force synthetic swarmMembers with empty status to running when idle and allows transcript status updates", () => {
    const idleRuns = extractSubagentRuns(
      [],
      [],
      [],
      [
        {
          name: "Backend Auditor",
          role: "research",
          conversationId: "conv-detached-1",
          status: "",
        },
      ],
      false,
    );
    expect(idleRuns).toHaveLength(1);
    expect(idleRuns[0].status).toBe("completed");
    expect(idleRuns[0].source).toBe("tool");

    const activeRuns = extractSubagentRuns(
      [],
      [],
      [],
      [
        {
          name: "Backend Auditor",
          role: "research",
          conversationId: "conv-detached-1",
          status: "",
        },
      ],
      true,
    );
    expect(activeRuns[0].status).toBe("running");
    expect(activeRuns[0].source).toBe("tool");
  });

  it("does not regress terminal subagent status on out-of-order non-terminal tool or stale swarmMembers updates", () => {
    const messages: Message[] = [
      {
        id: "m-1",
        session_id: "s1",
        role: "tool",
        content: JSON.stringify({
          toolCallId: "tc-sub-1",
          name: "invoke_subagent",
          title: "Run invoke_subagent",
          status: "completed",
          command: JSON.stringify({
            Role: "Code Reviewer",
            TypeName: "research",
            Prompt: "Review diff",
          }),
          output: JSON.stringify({
            conversationId: "child-conv-1",
          }),
        }),
        created_at: "2026-01-01T00:00:00Z",
      },
    ];

    // Out-of-order live tool call with pending status must not downgrade completed
    const runsAfterLive = extractSubagentRuns(messages, [
      {
        toolCallId: "tc-sub-1",
        name: "invoke_subagent",
        title: "Run invoke_subagent",
        status: "pending",
      },
    ]);
    expect(runsAfterLive[0].status).toBe("completed");

    // Stale "running" in swarmMembers must not overwrite a terminal ACP subagent status
    const runsAfterAcp = extractSubagentRuns(
      [],
      [],
      [
        {
          sessionId: "child-conv-2",
          title: "ACP Worker",
          status: "completed",
        },
      ],
      [
        {
          name: "ACP Worker",
          role: "research",
          conversationId: "child-conv-2",
          status: "running",
        },
      ],
      false,
    );
    expect(runsAfterAcp[0].status).toBe("completed");
  });

  it("passes sessionId to readSubagentActivity so delegated remote sessions can proxy subagent output", async () => {
    const readSpy = vi.mocked(api.readSubagentActivity);
    readSpy.mockResolvedValue({
      conversationId: "11111111-1111-1111-1111-111111111111",
      status: "completed",
      entries: [
        {
          stepIndex: 0,
          kind: "response",
          status: "DONE",
          timestamp: "2026-12-23T13:20:00Z",
          title: "Response",
          text: "Remote subagent finished #28",
        },
      ],
    });

    render(
      <SubagentPanel
        sessionId="delegated-child-session-1"
        selectedId="tc-remote-1"
        onSelect={vi.fn()}
        runs={[
          {
            toolCallId: "tc-remote-1",
            role: "Context Menu Engineer",
            typeName: "self",
            prompt: "Implement #28",
            conversationId: "11111111-1111-1111-1111-111111111111",
            status: "completed",
          },
        ]}
      />,
    );

    await waitFor(() => {
      expect(readSpy).toHaveBeenCalledWith(
        "11111111-1111-1111-1111-111111111111",
        "delegated-child-session-1",
      );
    });
    expect(
      await screen.findByText("Remote subagent finished #28"),
    ).toBeInTheDocument();
  });
});
