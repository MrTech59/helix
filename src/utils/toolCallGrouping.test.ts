import { describe, expect, it } from "vitest";
import type { ToolCallState } from "../types";
import {
  collapseConsecutiveToolCalls,
  getPrimaryActiveToolCalls,
  isPollingToolCall,
} from "./toolCallGrouping";

function makeTool(
  id: string,
  title: string,
  status = "completed",
  extra: Partial<ToolCallState> = {},
): ToolCallState {
  return {
    toolCallId: id,
    title,
    status,
    ...extra,
  };
}

describe("toolCallGrouping", () => {
  it("identifies polling/status-check tool calls while excluding mutating task actions", () => {
    expect(isPollingToolCall(makeTool("1", "Run manage_task"))).toBe(true);
    expect(
      isPollingToolCall(
        makeTool("2", "Check status", "completed", { name: "command_status" }),
      ),
    ).toBe(true);
    expect(
      isPollingToolCall(
        makeTool("3", "Run manage_task", "completed", {
          name: "manage_task",
          command: '{"Action":"status","TaskId":"t1"}',
        }),
      ),
    ).toBe(true);
    expect(
      isPollingToolCall(
        makeTool("4", "Run manage_task", "completed", {
          name: "manage_task",
          command: '{"Action":"kill","TaskId":"t1"}',
        }),
      ),
    ).toBe(false);
    expect(isPollingToolCall(makeTool("5", "cargo test --workspace"))).toBe(
      false,
    );
  });

  it("prioritizes non-polling active tool calls over polling ones", () => {
    const items = [
      makeTool("1", "npm run build", "completed"),
      makeTool("2", "cargo test --workspace", "in_progress"),
      makeTool("3", "Run manage_task", "in_progress"),
    ];
    const primary = getPrimaryActiveToolCalls(items, (tc) => tc);
    expect(primary.map((tc) => tc.title)).toEqual(["cargo test --workspace"]);
  });

  it("collapses consecutive polling tool calls around a long-running task", () => {
    const items = [
      makeTool("1", "Run manage_task", "completed"),
      makeTool("2", "Run manage_task", "completed"),
      makeTool("3", "Run manage_task", "completed"),
      makeTool("4", "npm run build", "completed"),
      makeTool("5", "Run manage_task", "completed"),
      makeTool("6", "cargo test --workspace", "in_progress"),
      makeTool("7", "Run manage_task", "completed"),
      makeTool("8", "Run manage_task", "completed"),
      makeTool("9", "Run manage_task", "in_progress"),
    ];

    const collapsed = collapseConsecutiveToolCalls(
      items,
      (tc) => tc,
      (tc) => tc.title,
      (tc) => tc.toolCallId,
    );

    expect(collapsed).toHaveLength(5);
    expect(collapsed[0]).toMatchObject({
      kind: "group",
      label: "Run manage_task",
      isPolling: true,
      completedCount: 3,
      activeCount: 0,
    });
    expect(collapsed[1]).toMatchObject({
      kind: "single",
      item: { title: "npm run build" },
    });
    expect(collapsed[2]).toMatchObject({
      kind: "single",
      item: { title: "Run manage_task" },
    });
    expect(collapsed[3]).toMatchObject({
      kind: "single",
      item: { title: "cargo test --workspace" },
    });
    expect(collapsed[4]).toMatchObject({
      kind: "group",
      label: "Run manage_task",
      isPolling: true,
      completedCount: 2,
      activeCount: 1,
    });
  });

  it("does not collapse active non-polling tool calls", () => {
    const items = [
      makeTool("1", "cargo test", "in_progress"),
      makeTool("2", "cargo test", "in_progress"),
    ];

    const collapsed = collapseConsecutiveToolCalls(
      items,
      (tc) => tc,
      (tc) => tc.title,
      (tc) => tc.toolCallId,
    );

    expect(collapsed).toHaveLength(2);
    expect(collapsed[0].kind).toBe("single");
    expect(collapsed[1].kind).toBe("single");
  });
});
