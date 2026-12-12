import { useEffect, useRef, useState } from "react";
import { listen, UnlistenFn } from "@tauri-apps/api/event";
import type {
  AgentConnection,
  Message,
  Session,
  SessionConfigOption,
} from "../types";
import AgentConnectionPanel from "./AgentConnectionPanel";
import {
  connectAcpSession,
  createMessage,
  listMessagesForSession,
  listAgentConnections,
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
  type: "delta" | "stop" | "error";
  delta?: string;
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
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadMessages();
    loadAgents();

    let unlisten: UnlistenFn | undefined;
    listen<PromptUpdatePayload>("prompt-update", (event) => {
      if (event.payload.session_id !== session.id) return;
      if (event.payload.type === "delta" && event.payload.delta) {
        appendStreamingDelta(event.payload.delta);
      } else if (event.payload.type === "error") {
        setError(event.payload.message ?? "Agent error");
        setIsLoading(false);
      } else if (event.payload.type === "stop") {
        setIsLoading(false);
      }
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      if (unlisten) unlisten();
    };
  }, [session.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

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
    try {
      await sendPrompt(session.id, text);
      // Streaming updates append live; once stopped we persist happened on the backend.
      await loadMessages();
    } catch (e) {
      setError(String(e));
    } finally {
      setIsLoading(false);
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
            <div
              className={`max-w-2xl px-4 py-2 rounded-2xl whitespace-pre-wrap ${
                msg.role === "user"
                  ? "bg-blue-600 text-white rounded-br-none"
                  : "bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 rounded-bl-none"
              }`}
            >
              {msg.content}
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
