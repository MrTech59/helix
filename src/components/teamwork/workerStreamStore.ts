import type { AcpConsoleEntry, ToolCallState } from "../../types";
import { backendListen } from "../../backend";
import { appendConsoleEntry } from "../../utils/consoleEntries";

export interface WorkerPromptUpdate {
  session_id: string;
  type: "delta" | "thoughtDelta" | "toolCall" | "done" | string;
  delta?: string;
  toolCallId?: string;
  title?: string;
  name?: string;
  status?: string;
  kind?: string;
  command?: string;
  output?: string;
}

export interface WorkerLiveSnapshot {
  streamingText: string;
  streamingThought: string;
  liveToolCalls: ToolCallState[];
  consoleEntries: AcpConsoleEntry[];
  doneVersion: number;
}

export function isFileToolCall(
  name?: string,
  title?: string,
  kind?: string,
): boolean {
  const n = (name || "").toLowerCase();
  const k = (kind || "").toLowerCase();
  if (
    n === "read_file" ||
    n === "write_file" ||
    n === "edit_file" ||
    n === "view_file" ||
    n === "create_file" ||
    n === "replace_file_content" ||
    n === "multi_replace_file_content" ||
    k === "read" ||
    k === "edit" ||
    k === "write"
  ) {
    return true;
  }
  return Boolean(title && title.startsWith("File "));
}

const EMPTY_SNAPSHOT: WorkerLiveSnapshot = {
  streamingText: "",
  streamingThought: "",
  liveToolCalls: [],
  consoleEntries: [],
  doneVersion: 0,
};

const sessionStates = new Map<string, WorkerLiveSnapshot>();
const subscribers = new Set<() => void>();
let unlistenPrompt: (() => void) | null = null;
let unlistenConsole: (() => void) | null = null;
let listenersAttached = false;
let attachGeneration = 0;

function notifySubscribers() {
  for (const cb of subscribers) {
    cb();
  }
}

function getOrCreate(sessionId: string): WorkerLiveSnapshot {
  let state = sessionStates.get(sessionId);
  if (!state) {
    state = {
      streamingText: "",
      streamingThought: "",
      liveToolCalls: [],
      consoleEntries: [],
      doneVersion: 0,
    };
    sessionStates.set(sessionId, state);
  }
  return state;
}

function ensureListeners() {
  if (listenersAttached) return;
  listenersAttached = true;
  const gen = ++attachGeneration;

  Promise.resolve(
    backendListen?.<WorkerPromptUpdate>("prompt-update", (event) => {
      const p = event.payload;
      if (!p || !p.session_id) return;
      const prev = getOrCreate(p.session_id);

      if (p.type === "delta" && p.delta) {
        sessionStates.set(p.session_id, {
          ...prev,
          streamingText: prev.streamingText + p.delta,
        });
        notifySubscribers();
      } else if (p.type === "thoughtDelta" && p.delta) {
        sessionStates.set(p.session_id, {
          ...prev,
          streamingThought: prev.streamingThought + p.delta,
        });
        notifySubscribers();
      } else if (p.type === "toolCall" && p.toolCallId) {
        const callId = p.toolCallId;
        const idx = prev.liveToolCalls.findIndex(
          (t) => t.toolCallId === callId,
        );
        const existing = idx >= 0 ? prev.liveToolCalls[idx] : undefined;
        const resolvedTitle =
          p.title && (p.title !== "Tool call" || !existing?.title)
            ? p.title
            : existing?.title ?? p.name ?? "Tool call";
        const resolvedName = p.name ?? existing?.name;
        const resolvedKind = p.kind ?? existing?.kind;
        const isFile = isFileToolCall(
          resolvedName,
          resolvedTitle,
          resolvedKind,
        );
        const merged: ToolCallState = {
          toolCallId: callId,
          title: resolvedTitle,
          name: resolvedName,
          status: p.status ?? existing?.status ?? "pending",
          kind: resolvedKind,
          command: isFile
            ? undefined
            : p.command && p.command.trim()
              ? p.command
              : existing?.command,
          output: isFile
            ? undefined
            : p.output && p.output.trim()
              ? p.output
              : existing?.output,
        };
        const nextCalls =
          idx >= 0
            ? prev.liveToolCalls.map((t, i) => (i === idx ? merged : t))
            : [...prev.liveToolCalls, merged];
        sessionStates.set(p.session_id, {
          ...prev,
          liveToolCalls: nextCalls,
        });
        notifySubscribers();
      } else if (p.type === "done") {
        sessionStates.set(p.session_id, {
          ...prev,
          streamingText: "",
          streamingThought: "",
          liveToolCalls: [],
          doneVersion: prev.doneVersion + 1,
        });
        notifySubscribers();
      }
    }),
  )
    .then((fn) => {
      if (gen !== attachGeneration || subscribers.size === 0) {
        fn?.();
      } else {
        unlistenPrompt = fn ?? null;
      }
    })
    .catch(() => {});

  Promise.resolve(
    backendListen?.<AcpConsoleEntry>("acp-console", (event) => {
      const c = event.payload;
      if (!c || !c.sessionId) return;
      const prev = getOrCreate(c.sessionId);
      sessionStates.set(c.sessionId, {
        ...prev,
        consoleEntries: appendConsoleEntry(prev.consoleEntries, c, 200),
      });
      notifySubscribers();
    }),
  )
    .then((fn) => {
      if (gen !== attachGeneration || subscribers.size === 0) {
        fn?.();
      } else {
        unlistenConsole = fn ?? null;
      }
    })
    .catch(() => {});
}

function detachListeners() {
  if (!listenersAttached) return;
  listenersAttached = false;
  attachGeneration += 1;
  unlistenPrompt?.();
  unlistenPrompt = null;
  unlistenConsole?.();
  unlistenConsole = null;
}

export function getWorkerLiveSnapshot(
  sessionId?: string | null,
): WorkerLiveSnapshot {
  if (!sessionId) return EMPTY_SNAPSHOT;
  return sessionStates.get(sessionId) ?? EMPTY_SNAPSHOT;
}

export function clearWorkerLiveStreaming(sessionId?: string | null): void {
  if (!sessionId) return;
  const prev = sessionStates.get(sessionId);
  if (!prev) return;
  if (
    !prev.streamingText &&
    !prev.streamingThought &&
    prev.liveToolCalls.length === 0
  ) {
    return;
  }
  sessionStates.set(sessionId, {
    ...prev,
    streamingText: "",
    streamingThought: "",
    liveToolCalls: [],
  });
  notifySubscribers();
}

export function subscribeWorkerStreamStore(listener: () => void): () => void {
  subscribers.add(listener);
  ensureListeners();
  return () => {
    subscribers.delete(listener);
    if (subscribers.size === 0) {
      detachListeners();
    }
  };
}

export function resetWorkerStreamStoreForTest(): void {
  detachListeners();
  sessionStates.clear();
  subscribers.clear();
}
