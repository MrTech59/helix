import { useEffect, useRef, useState } from "react";
import type { AgentConnection, Message, Session } from "../types";
import {
  createMessage,
  listMessagesForSession,
  listAgentConnections,
} from "../api";

interface SessionViewProps {
  session: Session;
  onBack: () => void;
}

export default function SessionView({ session, onBack }: SessionViewProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [agentConnections, setAgentConnections] = useState<AgentConnection[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(
    session.agent_connection_id,
  );
  const [isLoading, setIsLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadMessages();
    loadAgents();
  }, [session.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const loadMessages = async () => {
    const data = await listMessagesForSession(session.id);
    setMessages(data);
  };

  const loadAgents = async () => {
    const data = await listAgentConnections();
    setAgentConnections(data);
  };

  const send = async () => {
    if (!input.trim() || isLoading) return;
    const text = input.trim();
    setInput("");
    setIsLoading(true);

    // Save user message.
    await createMessage(session.id, "user", text);
    await loadMessages();

    // Placeholder: echo until ACP wiring is done.
    await createMessage(
      session.id,
      "assistant",
      "Agent response will appear here once ACP is connected.",
    );
    await loadMessages();
    setIsLoading(false);
  };

  const pickAgent = async (id: string) => {
    setSelectedAgentId(id);
    // We will add a backend command to update session agent later; for now just local state.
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
        </div>
      </div>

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
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
