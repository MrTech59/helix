import { useEffect, useRef, useState } from "react";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { backendListen as listen } from "../backend";
import type {
  AcpConsoleEntry,
  AcpLogEntry,
  AgentConnection,
  Message,
  PermissionRequestEvent,
  PermissionScope,
  Session,
  SessionConfigOption,
  ToolCallState,
} from "../types";
import AgentConnectionPanel from "./AgentConnectionPanel";
import MarkdownMessage from "./MarkdownMessage";
import {
  connectAcpSession,
  createMessage,
  listMessagesForSession,
  listAgentConnections,
  respondPermission,
  sendPrompt,
  setSessionConfigOption,
  updateSessionAgent,
} from "../api";

interface SessionViewProps {
  session: Session;
  onBack: () => void;
}

interface PromptUpdatePayload {
  session_id: string;
  type: "delta" | "toolCall" | "stop" | "error";
  delta?: string;
  toolCallId?: string;
  title?: string;
  name?: string;
  status?: string;
  kind?: string;
  stop_reason?: string;
  message?: string;
}

export default function SessionView({ session, onBack }: SessionViewProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [agentConnections, setAgentConnections] = useState<AgentConnection[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(
    session.agent_connection_id,
  );
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAgents, setShowAgents] = useState(false);
  const [configOptions, setConfigOptions] = useState<SessionConfigOption[]>([]);
  const [isConnectingAgent, setIsConnectingAgent] = useState(false);
  const [pendingPermissions, setPendingPermissions] = useState<
    PermissionRequestEvent[]
  >([]);
  const [toolCalls, setToolCalls] = useState<ToolCallState[]>([]);
  const [acpLogs, setAcpLogs] = useState<AcpLogEntry[]>([]);
  const [consoleEntries, setConsoleEntries] = useState<AcpConsoleEntry[]>([]);
  const [showSidePanel, setShowSidePanel] = useState(false);
  const [sidePanelTab, setSidePanelTab] = useState<"console" | "log">(
    "console",
  );
  const bottomRef = useRef<HTMLDivElement>(null);
  const consoleBottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadMessages();
    loadAgents();

    let active = true;
    let unlistenPrompt: UnlistenFn | undefined;
    let unlistenPerm: UnlistenFn | undefined;
    let unlistenLog: UnlistenFn | undefined;
    let unlistenConsole: UnlistenFn | undefined;

    listen<PromptUpdatePayload>("prompt-update", (event) => {
      if (event.payload.session_id !== session.id) return;
      if (event.payload.type === "delta" && event.payload.delta) {
        appendStreamingDelta(event.payload.delta);
      } else if (event.payload.type === "toolCall" && event.payload.toolCallId) {
        const tc: ToolCallState = {
          toolCallId: event.payload.toolCallId,
          title: event.payload.title ?? event.payload.name ?? "Tool call",
          name: event.payload.name,
          status: event.payload.status ?? "pending",
          kind: event.payload.kind,
        };
        setToolCalls((prev) => {
          const idx = prev.findIndex((p) => p.toolCallId === tc.toolCallId);
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = tc;
            return copy;
          }
          return [...prev, tc];
        });
      } else if (event.payload.type === "error") {
        setError(event.payload.message ?? "Agent error");
        setIsLoading(false);
      } else if (event.payload.type === "stop") {
        setIsLoading(false);
      }
    }).then((fn) => {
      if (!active) {
        fn();
      } else {
        unlistenPrompt = fn;
      }
    });

    listen<PermissionRequestEvent>("acp-permission-request", (event) => {
      if (event.payload.sessionId !== session.id) return;
      setPendingPermissions((prev) =>
        prev.some((p) => p.requestId === event.payload.requestId)
          ? prev
          : [...prev, event.payload],
      );
    }).then((fn) => {
      if (!active) {
        fn();
      } else {
        unlistenPerm = fn;
      }
    });

    listen<AcpLogEntry>("acp-log", (event) => {
      if (event.payload.sessionId !== session.id) return;
      setAcpLogs((prev) => [...prev.slice(-199), event.payload]);
    }).then((fn) => {
      if (!active) {
        fn();
      } else {
        unlistenLog = fn;
      }
    });

    listen<AcpConsoleEntry>("acp-console", (event) => {
      if (event.payload.sessionId !== session.id) return;
      setConsoleEntries((prev) => [...prev.slice(-499), event.payload]);
    }).then((fn) => {
      if (!active) {
        fn();
      } else {
        unlistenConsole = fn;
      }
    });

    return () => {
      active = false;
      if (unlistenPrompt) unlistenPrompt();
      if (unlistenPerm) unlistenPerm();
      if (unlistenLog) unlistenLog();
      if (unlistenConsole) unlistenConsole();
    };
  }, [session.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (showSidePanel && sidePanelTab === "console") {
      consoleBottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [consoleEntries, showSidePanel, sidePanelTab]);

  useEffect(() => {
    let cancelled = false;
    if (!selectedAgentId) {
      setConfigOptions([]);
      setIsConnectingAgent(false);
      return;
    }

    setIsConnectingAgent(true);
    setError(null);
    connectAcpSession(session.id)
      .then((opts) => {
        if (!cancelled) setConfigOptions(opts);
      })
      .catch((err) => {
        if (!cancelled) {
          setConfigOptions([]);
          setError(String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setIsConnectingAgent(false);
      });

    return () => {
      cancelled = true;
    };
  }, [session.id, selectedAgentId]);

  const loadMessages = async () => {
    const data = await listMessagesForSession(session.id);
    setMessages(data);
  };

  const loadAgents = async () => {
    const data = await listAgentConnections();
    setAgentConnections(data);
  };

  const appendStreamingDelta = (delta: string) => {
    setMessages((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === "assistant") {
        return [
          ...prev.slice(0, -1),
          { ...last, content: last.content + delta },
        ];
      }
      return [
        ...prev,
        {
          id: `streaming-${Date.now()}`,
          session_id: session.id,
          role: "assistant",
          content: delta,
          created_at: new Date().toISOString(),
        },
      ];
    });
  };

  const send = async () => {
    if (!input.trim() || isLoading) return;
    const text = input.trim();
    setInput("");
    setError(null);

    await createMessage(session.id, "user", text);
    await loadMessages();

    if (!selectedAgentId) {
      await createMessage(
        session.id,
        "assistant",
        "Select an ACP agent from the dropdown to get a real response.",
      );
      await loadMessages();
      return;
    }

    setIsLoading(true);
    setToolCalls([]);
    try {
      await sendPrompt(session.id, text);
      // Streaming updates append live; once stopped we persist happened on the backend.
      await loadMessages();
    } catch (e) {
      setError(String(e));
    } finally {
      setIsLoading(false);
      setPendingPermissions([]);
    }
  };

  const pickAgent = async (id: string) => {
    const nextId = id || null;
    await updateSessionAgent(session.id, nextId);
    setSelectedAgentId(nextId);
  };

  const changeConfigOption = async (configId: string, value: string) => {
    setError(null);
    try {
      const updated = await setSessionConfigOption(session.id, configId, value);
      setConfigOptions(updated);
    } catch (e) {
      setError(String(e));
    }
  };

  const handlePermission = async (
    requestId: string,
    optionId: string | null,
    scope?: PermissionScope,
  ) => {
    setPendingPermissions((prev) =>
      prev.filter((p) => p.requestId !== requestId),
    );
    try {
      await respondPermission(requestId, optionId, scope);
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="flex-1 h-full flex flex-col bg-white dark:bg-neutral-950">
      <div className="flex items-center justify-between p-4 border-b border-neutral-200 dark:border-neutral-800">
        <button
          onClick={onBack}
          className="text-sm px-3 py-1 rounded bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700"
        >
          ← Back
        </button>
        <h2 className="font-semibold truncate max-w-md">{session.title}</h2>
        <div className="flex items-center gap-2">
          <label className="text-sm text-neutral-500">Agent:</label>
          <select
            className="text-sm px-2 py-1 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
            value={selectedAgentId ?? ""}
            onChange={(e) => pickAgent(e.target.value)}
          >
            <option value="">Local only</option>
            {agentConnections.map((conn) => (
              <option key={conn.id} value={conn.id}>
                {conn.name} ({conn.transport})
              </option>
            ))}
          </select>
          <button
            onClick={() => setShowAgents(true)}
            className="text-sm px-2 py-1 rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            Manage
          </button>
          <button
            onClick={() => setShowSidePanel((v) => !v)}
            className={`text-sm px-2 py-1 rounded border ${
              showSidePanel
                ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-200"
                : "border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            }`}
          >
            Console ({consoleEntries.length})
          </button>
        </div>
      </div>

      {selectedAgentId && (
        <div className="flex flex-wrap items-center gap-4 px-4 py-2 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 text-sm">
          {isConnectingAgent ? (
            <span className="text-neutral-500">Loading agent options…</span>
          ) : configOptions.length === 0 ? (
            <span className="text-neutral-500">
              No configurable options reported by agent.
            </span>
          ) : (
            configOptions.map((opt) => (
              <div key={opt.id} className="flex items-center gap-1.5">
                <label className="text-neutral-500 text-xs">{opt.name}:</label>
                <select
                  className="text-xs px-2 py-1 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
                  value={opt.currentValue}
                  disabled={isLoading}
                  onChange={(e) => changeConfigOption(opt.id, e.target.value)}
                >
                  {opt.options.map((choice) => (
                    <option
                      key={choice.value}
                      value={choice.value}
                      title={choice.description}
                    >
                      {choice.name}
                    </option>
                  ))}
                </select>
              </div>
            ))
          )}
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        <div className="flex-1 flex flex-col min-w-0">
          <div className="flex-1 overflow-auto p-4 space-y-4">
        {messages.length === 0 && (
          <p className="text-center text-neutral-500 mt-8">
            Start the conversation.
          </p>
        )}
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex ${
              msg.role === "user" ? "justify-end" : "justify-start"
            }`}
          >
            {msg.role === "user" ? (
              <div className="max-w-2xl px-4 py-2 rounded-2xl whitespace-pre-wrap bg-blue-600 text-white rounded-br-none">
                {msg.content}
              </div>
            ) : (
              <div className="max-w-3xl w-full px-4 py-3 rounded-2xl rounded-bl-none border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-sm">
                <MarkdownMessage content={msg.content} />
              </div>
            )}
          </div>
        ))}
        {toolCalls.length > 0 && (
          <div className="space-y-1.5">
            {toolCalls.map((tc) => (
              <div
                key={tc.toolCallId}
                className="flex items-center justify-between px-3 py-1.5 rounded border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 text-xs"
              >
                <span className="font-mono truncate mr-2">
                  {tc.name ? `${tc.name}: ` : ""}
                  {tc.title}
                </span>
                <span className="px-2 py-0.5 rounded bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 shrink-0">
                  {tc.status}
                </span>
              </div>
            ))}
          </div>
        )}
        {pendingPermissions.map((perm) => (
          <div
            key={perm.requestId}
            className="p-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-amber-900 dark:text-amber-100">
                Permission requested{perm.toolName ? ` (${perm.toolName})` : ""}
              </span>
              {perm.kind && (
                <span className="text-xs px-2 py-0.5 rounded bg-amber-200 dark:bg-amber-900 text-amber-900 dark:text-amber-100">
                  {perm.kind}
                </span>
              )}
            </div>
            <p className="text-xs font-mono break-all text-neutral-800 dark:text-neutral-200">
              {perm.title}
            </p>
            {perm.rawInput !== undefined && perm.rawInput !== null && (
              <pre className="text-xs p-2 rounded bg-white/70 dark:bg-neutral-900 overflow-auto max-h-32">
                {JSON.stringify(perm.rawInput, null, 2)}
              </pre>
            )}
            <div className="flex flex-wrap gap-2">
              {(() => {
                const allowOpt =
                  perm.options.find((o) =>
                    o.kind?.toLowerCase().startsWith("allow"),
                  ) ??
                  perm.options.find(
                    (o) =>
                      o.optionId.toLowerCase().includes("allow") ||
                      o.name.toLowerCase().includes("allow"),
                  ) ??
                  perm.options[0];
                const rejectOpts = perm.options.filter(
                  (o) =>
                    o.kind?.toLowerCase().startsWith("reject") ||
                    o.optionId.toLowerCase().includes("deny") ||
                    o.optionId.toLowerCase().includes("reject") ||
                    o.name.toLowerCase().includes("deny") ||
                    o.name.toLowerCase().includes("reject"),
                );
                const toolLabel = perm.toolName ?? "this tool";
                return (
                  <>
                    {allowOpt && (
                      <>
                        <button
                          onClick={() =>
                            handlePermission(
                              perm.requestId,
                              allowOpt.optionId,
                              "once",
                            )
                          }
                          className="px-3 py-1 text-xs rounded bg-blue-600 text-white hover:bg-blue-700"
                        >
                          Allow once
                        </button>
                        <button
                          onClick={() =>
                            handlePermission(
                              perm.requestId,
                              allowOpt.optionId,
                              "session_tool",
                            )
                          }
                          className="px-3 py-1 text-xs rounded bg-blue-100 text-blue-800 hover:bg-blue-200 dark:bg-blue-900/60 dark:text-blue-100"
                        >
                          Allow {toolLabel} (session)
                        </button>
                        <button
                          onClick={() =>
                            handlePermission(
                              perm.requestId,
                              allowOpt.optionId,
                              "session_all",
                            )
                          }
                          className="px-3 py-1 text-xs rounded bg-blue-100 text-blue-800 hover:bg-blue-200 dark:bg-blue-900/60 dark:text-blue-100"
                        >
                          Allow all (session)
                        </button>
                        <button
                          onClick={() =>
                            handlePermission(
                              perm.requestId,
                              allowOpt.optionId,
                              "project_tool",
                            )
                          }
                          className="px-3 py-1 text-xs rounded bg-indigo-100 text-indigo-800 hover:bg-indigo-200 dark:bg-indigo-900/60 dark:text-indigo-100"
                        >
                          Allow {toolLabel} (project)
                        </button>
                        <button
                          onClick={() =>
                            handlePermission(
                              perm.requestId,
                              allowOpt.optionId,
                              "project_all",
                            )
                          }
                          className="px-3 py-1 text-xs rounded bg-indigo-100 text-indigo-800 hover:bg-indigo-200 dark:bg-indigo-900/60 dark:text-indigo-100"
                        >
                          Allow all (project)
                        </button>
                        <button
                          onClick={() =>
                            handlePermission(
                              perm.requestId,
                              allowOpt.optionId,
                              "global_tool",
                            )
                          }
                          className="px-3 py-1 text-xs rounded bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:bg-emerald-900/60 dark:text-emerald-100"
                        >
                          Always allow {toolLabel}
                        </button>
                      </>
                    )}
                    {rejectOpts.map((opt) => (
                      <button
                        key={opt.optionId}
                        onClick={() =>
                          handlePermission(perm.requestId, opt.optionId, "once")
                        }
                        className="px-3 py-1 text-xs rounded bg-red-600 text-white hover:bg-red-700"
                      >
                        {opt.name}
                      </button>
                    ))}
                  </>
                );
              })()}
              <button
                onClick={() => handlePermission(perm.requestId, null)}
                className="px-3 py-1 text-xs rounded bg-neutral-300 dark:bg-neutral-700 hover:bg-neutral-400 dark:hover:bg-neutral-600"
              >
                Cancel
              </button>
            </div>
          </div>
        ))}
        {error && (
          <div className="p-3 rounded bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-100">
            {error}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="p-4 border-t border-neutral-200 dark:border-neutral-800">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <input
            className="flex-1 px-4 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
            placeholder="Type a message..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={isLoading}
          />
          <button
            type="submit"
            disabled={isLoading || !input.trim()}
            className="px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {isLoading ? "…" : "Send"}
          </button>
        </form>
      </div>
        </div>

        {showSidePanel && (
          <aside className="fixed inset-y-0 right-0 z-40 w-full sm:w-96 md:static md:w-96 md:max-w-[45vw] border-l border-neutral-200 dark:border-neutral-800 bg-neutral-950 text-neutral-100 flex flex-col">
            <div className="flex items-center justify-between px-3 py-2 border-b border-neutral-800 text-xs">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setSidePanelTab("console")}
                  className={`px-2 py-1 rounded ${
                    sidePanelTab === "console"
                      ? "bg-neutral-800 text-white font-semibold"
                      : "text-neutral-400 hover:text-white"
                  }`}
                >
                  Console ({consoleEntries.length})
                </button>
                <button
                  onClick={() => setSidePanelTab("log")}
                  className={`px-2 py-1 rounded ${
                    sidePanelTab === "log"
                      ? "bg-neutral-800 text-white font-semibold"
                      : "text-neutral-400 hover:text-white"
                  }`}
                >
                  ACP Log ({acpLogs.length})
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() =>
                    sidePanelTab === "console"
                      ? setConsoleEntries([])
                      : setAcpLogs([])
                  }
                  className="text-neutral-400 hover:text-white"
                >
                  Clear
                </button>
                <button
                  onClick={() => setShowSidePanel(false)}
                  aria-label="Close console panel"
                  className="text-neutral-400 hover:text-white"
                >
                  ✕
                </button>
              </div>
            </div>

            {sidePanelTab === "console" ? (
              <div className="flex-1 overflow-auto p-3 font-mono text-xs space-y-2">
                {consoleEntries.length === 0 ? (
                  <p className="text-neutral-500">
                    No console output yet. Tool commands, stdout, and agent
                    stderr will appear here.
                  </p>
                ) : (
                  consoleEntries.map((entry, idx) => (
                    <div
                      key={idx}
                      className="border-b border-neutral-900 pb-1.5 last:border-b-0"
                    >
                      <div className="flex items-center gap-2 text-[10px] text-neutral-500 mb-0.5">
                        <span>{entry.timestamp.slice(11, 19)}</span>
                        <span
                          className={
                            entry.source === "stderr"
                              ? "text-amber-400"
                              : entry.source === "command"
                                ? "text-cyan-400"
                                : entry.source === "thought"
                                  ? "text-purple-400"
                                  : entry.source === "info"
                                    ? "text-sky-400"
                                    : "text-emerald-400"
                          }
                        >
                          [{entry.source}]
                        </span>
                        {entry.title && (
                          <span className="truncate text-neutral-400">
                            {entry.title}
                          </span>
                        )}
                      </div>
                      <pre
                        className={`whitespace-pre-wrap break-words ${
                          entry.source === "command"
                            ? "text-cyan-300"
                            : entry.source === "stderr"
                              ? "text-amber-200"
                              : entry.source === "thought"
                                ? "text-purple-200 italic"
                                : entry.source === "info"
                                  ? "text-sky-200"
                                  : "text-neutral-200"
                        }`}
                      >
                        {entry.text}
                      </pre>
                    </div>
                  ))
                )}
                <div ref={consoleBottomRef} />
              </div>
            ) : (
              <div className="flex-1 overflow-auto p-2 font-mono text-xs space-y-1">
                {acpLogs.length === 0 ? (
                  <p className="text-neutral-500">No ACP traffic yet.</p>
                ) : (
                  acpLogs.map((entry, idx) => (
                    <details
                      key={idx}
                      className="border-b border-neutral-900 pb-1"
                    >
                      <summary className="cursor-pointer select-none">
                        <span className="text-neutral-500 mr-2">
                          {entry.timestamp.slice(11, 19)}
                        </span>
                        <span
                          className={
                            entry.direction === "error" ||
                            entry.direction === "stderr"
                              ? "text-red-400 mr-2"
                              : entry.direction === "out"
                                ? "text-blue-400 mr-2"
                                : "text-green-400 mr-2"
                          }
                        >
                          [{entry.direction}]
                        </span>
                        <span>{entry.summary}</span>
                      </summary>
                      <pre className="mt-1 pl-4 text-neutral-400 whitespace-pre-wrap break-all">
                        {entry.raw}
                      </pre>
                    </details>
                  ))
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {showAgents && (
        <AgentConnectionPanel
          onClose={() => {
            setShowAgents(false);
            loadAgents();
            if (selectedAgentId) {
              setIsConnectingAgent(true);
              connectAcpSession(session.id)
                .then(setConfigOptions)
                .catch((err) => setError(String(err)))
                .finally(() => setIsConnectingAgent(false));
            }
          }}
        />
      )}
    </div>
  );
}
