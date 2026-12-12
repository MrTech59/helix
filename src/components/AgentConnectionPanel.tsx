import { useEffect, useState } from "react";
import type { AgentConnection, Transport } from "../types";
import {
  createAgentConnection,
  deleteAgentConnection,
  listAgentConnections,
  updateAgentConnection,
} from "../api";

interface AgentConnectionPanelProps {
  onClose: () => void;
}

export default function AgentConnectionPanel({
  onClose,
}: AgentConnectionPanelProps) {
  const [connections, setConnections] = useState<AgentConnection[]>([]);
  const [name, setName] = useState("");
  const [transport, setTransport] = useState<Transport>("stdio");
  const [config, setConfig] = useState("");
  const [editing, setEditing] = useState<AgentConnection | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    load();
  }, []);

  const load = async () => {
    const data = await listAgentConnections();
    setConnections(data);
  };

  const save = async () => {
    setError(null);
    if (!name.trim()) {
      setError("Agent name is required.");
      return;
    }
    if (!config.trim()) {
      setError("Config JSON is required.");
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(config);
    } catch {
      setError("Config must be valid JSON.");
      return;
    }

    if (transport === "stdio") {
      if (typeof parsed.command !== "string" || !parsed.command.trim()) {
        setError('stdio config requires a non-empty "command" string.');
        return;
      }
    } else if (typeof parsed.url !== "string" || !parsed.url.trim()) {
      setError(`${transport} config requires a non-empty "url" string.`);
      return;
    }

    try {
      if (editing) {
        await updateAgentConnection(editing.id, name.trim(), transport, config);
      } else {
        await createAgentConnection(name.trim(), transport, config);
      }
      reset();
      await load();
    } catch (err) {
      setError(String(err));
    }
  };

  const reset = () => {
    setName("");
    setTransport("stdio");
    setConfig("");
    setEditing(null);
    setError(null);
  };

  const applyAntigravityPreset = () => {
    if (!name.trim()) {
      setName("Antigravity");
    }
    setTransport("stdio");
    setConfig(JSON.stringify({ command: "agy", args: ["acp"] }, null, 2));
    setError(null);
  };

  const remove = async (id: string) => {
    await deleteAgentConnection(id);
    await load();
  };

  const exampleFor = (t: Transport) => {
    if (t === "stdio") {
      return JSON.stringify({ command: "agy", args: ["acp"] }, null, 2);
    }
    return JSON.stringify({ url: "http://localhost:3000/acp" }, null, 2);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-auto bg-white dark:bg-neutral-900 rounded-xl shadow-xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold">ACP Agents</h2>
          <button
            onClick={onClose}
            className="text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
          >
            ✕
          </button>
        </div>

        <div className="space-y-4 mb-6">
          {editing && (
            <div className="text-sm font-medium text-blue-600 dark:text-blue-400">
              Editing: {editing.name}
            </div>
          )}
          {error && (
            <div className="p-2 text-sm rounded bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-100">
              {error}
            </div>
          )}
          <input
            className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
            placeholder="Agent name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="flex gap-2">
            <select
              className="flex-1 px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
              value={transport}
              onChange={(e) => {
                const t = e.target.value as Transport;
                setTransport(t);
                if (!editing) setConfig(exampleFor(t));
              }}
            >
              <option value="stdio">stdio (subprocess)</option>
              <option value="http">HTTP / SSE</option>
              <option value="websocket">WebSocket</option>
            </select>
            {transport === "stdio" && (
              <button
                type="button"
                onClick={applyAntigravityPreset}
                className="px-3 py-2 text-sm rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                Antigravity ACP preset
              </button>
            )}
          </div>
          <textarea
            className="w-full h-32 px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 font-mono text-sm"
            placeholder={exampleFor(transport)}
            value={config}
            onChange={(e) => setConfig(e.target.value)}
          />
          <div className="flex gap-2">
            <button
              onClick={save}
              className="px-4 py-2 rounded bg-blue-600 text-white hover:bg-blue-700"
            >
              {editing ? "Update" : "Add"} agent
            </button>
            {editing && (
              <button
                onClick={reset}
                className="px-4 py-2 rounded bg-neutral-300 dark:bg-neutral-700"
              >
                Cancel
              </button>
            )}
          </div>
        </div>

        <h3 className="font-semibold mb-2">Saved agents</h3>
        {connections.length === 0 && (
          <p className="text-sm text-neutral-500">No agents configured.</p>
        )}
        <div className="space-y-2">
          {connections.map((conn) => (
            <div
              key={conn.id}
              className="p-3 rounded border border-neutral-200 dark:border-neutral-800"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="font-medium">
                  {conn.name}{" "}
                  <span className="text-xs font-normal text-neutral-500">
                    ({conn.transport})
                  </span>
                </span>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setEditing(conn);
                      setName(conn.name);
                      setTransport(conn.transport);
                      setConfig(conn.config);
                      setError(null);
                    }}
                    className="text-xs text-blue-600 hover:underline"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => remove(conn.id)}
                    className="text-xs text-red-600 hover:underline"
                  >
                    Delete
                  </button>
                </div>
              </div>
              <pre className="text-xs text-neutral-600 dark:text-neutral-400 overflow-auto bg-neutral-100 dark:bg-neutral-800 p-2 rounded">
                {conn.config}
              </pre>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
