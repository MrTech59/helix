import type { ToolCallState } from "../types";

const POLLING_TOOL_NAMES = new Set([
  "manage_task",
  "command_status",
  "check_status",
  "task_status",
  "task_output",
  "bash_output",
  "poll_task",
  "poll_command",
  "wait_for_task",
  "wait_for_command",
  "get_task_status",
  "check_task",
  "read_terminal",
]);

const MUTATING_TASK_ACTION_RE =
  /"(?:action|Action)"\s*:\s*"(?:kill|cancel|stop|send_input|terminate)"/i;

export function isToolCallActive(status?: string): boolean {
  const s = (status || "").toLowerCase();
  return s === "pending" || s === "in_progress" || s === "running";
}

export function isToolCallFailure(status?: string): boolean {
  const s = (status || "").toLowerCase();
  return s === "failed" || s === "error" || s === "cancelled";
}

export function isToolCallSuccess(status?: string): boolean {
  const s = (status || "").toLowerCase();
  return s === "completed" || s === "done";
}

function normalizeToolIdentifier(raw?: string): string {
  if (!raw) return "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/^run\s+/, "")
    .replace(/^call\s+/, "");
}

function matchesPollingIdentifier(raw?: string): boolean {
  const norm = normalizeToolIdentifier(raw);
  if (!norm) return false;
  if (POLLING_TOOL_NAMES.has(norm)) return true;
  for (const name of POLLING_TOOL_NAMES) {
    if (norm.startsWith(`${name}:`) || norm.startsWith(`${name} `)) {
      return true;
    }
  }
  return false;
}

export function isPollingToolCall(tc: ToolCallState): boolean {
  if (tc.command && MUTATING_TASK_ACTION_RE.test(tc.command)) {
    return false;
  }
  return (
    matchesPollingIdentifier(tc.name) || matchesPollingIdentifier(tc.title)
  );
}

/**
 * Returns currently active tool calls, prioritizing real work over polling
 * status-check calls (e.g. `cargo test` over `Run manage_task`).
 */
export function getPrimaryActiveToolCalls<T>(
  items: T[],
  getToolCall: (item: T) => ToolCallState,
): T[] {
  const active = items.filter((item) =>
    isToolCallActive(getToolCall(item).status),
  );
  if (active.length <= 1) return active;
  const nonPolling = active.filter(
    (item) => !isPollingToolCall(getToolCall(item)),
  );
  return nonPolling.length > 0 ? nonPolling : active;
}

export type CollapsedToolCallEntry<T> =
  | {
      kind: "single";
      item: T;
    }
  | {
      kind: "group";
      groupKey: string;
      label: string;
      isPolling: boolean;
      items: T[];
      activeCount: number;
      failedCount: number;
      completedCount: number;
    };

/**
 * Collapses consecutive tool calls that share the same normalized label into a
 * single expandable group entry. Polling calls (like `Run manage_task`) are
 * collapsed even if the latest call is active; non-polling calls are only
 * collapsed when consecutive items are not active so running tasks stay
 * clearly visible.
 */
export function collapseConsecutiveToolCalls<T>(
  items: T[],
  getToolCall: (item: T) => ToolCallState,
  getLabel: (tc: ToolCallState) => string,
  getKey: (item: T) => string,
): CollapsedToolCallEntry<T>[] {
  const result: CollapsedToolCallEntry<T>[] = [];
  let i = 0;

  while (i < items.length) {
    const first = items[i];
    const firstTc = getToolCall(first);
    const firstLabel = getLabel(firstTc).trim();
    const normLabel = firstLabel.toLowerCase();
    const firstIsPolling = isPollingToolCall(firstTc);
    const firstIsActive = isToolCallActive(firstTc.status);

    if (!normLabel || (!firstIsPolling && firstIsActive)) {
      result.push({ kind: "single", item: first });
      i += 1;
      continue;
    }

    let j = i + 1;
    while (j < items.length) {
      const nextTc = getToolCall(items[j]);
      const nextNormLabel = getLabel(nextTc).trim().toLowerCase();
      if (nextNormLabel !== normLabel) break;
      const nextIsPolling = isPollingToolCall(nextTc);
      if (nextIsPolling !== firstIsPolling) break;
      if (!firstIsPolling && isToolCallActive(nextTc.status)) break;
      j += 1;
    }

    const runLength = j - i;
    if (runLength === 1) {
      result.push({ kind: "single", item: first });
    } else {
      const groupItems = items.slice(i, j);
      let activeCount = 0;
      let failedCount = 0;
      let completedCount = 0;
      for (const entry of groupItems) {
        const status = getToolCall(entry).status;
        if (isToolCallActive(status)) activeCount += 1;
        else if (isToolCallFailure(status)) failedCount += 1;
        else if (isToolCallSuccess(status)) completedCount += 1;
      }
      result.push({
        kind: "group",
        groupKey: `repeat-${getKey(first)}-${runLength}`,
        label: firstLabel,
        isPolling: firstIsPolling,
        items: groupItems,
        activeCount,
        failedCount,
        completedCount,
      });
    }

    i = j;
  }

  return result;
}
