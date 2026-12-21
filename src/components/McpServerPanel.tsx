import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Pencil, Plug, Trash2, X } from "lucide-react";
import {
  createMcpServer,
  deleteMcpServer,
  listMcpServers,
  listSecrets,
  updateMcpServer,
} from "../api";
import type { McpServer, McpTransport, SecretSummary } from "../types";
import { validateServerUrl } from "../backend";
import KeyValueSecretsEditor, {
  kvObjectToRows,
  resolveKvRowsToRecord,
  type KvSecretRow,
} from "./KeyValueSecretsEditor";
import { sanitizeSecretName } from "./SecretFieldInput";
import SearchableConfigSelect from "./SearchableConfigSelect";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { Input } from "./ui/input";

interface McpPreset {
  id: string;
  label: string;
  name: string;
  transport: McpTransport;
  config: Record<string, unknown>;
}

const MCP_PRESETS: McpPreset[] = [
  {
    id: "custom",
    label: "Custom MCP Server",
    name: "",
    transport: "stdio",
    config: { command: "", args: [], env: {} },
  },
  {
    id: "filesystem",
    label: "Filesystem (npx)",
    name: "filesystem",
    transport: "stdio",
    config: {
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-filesystem", "."],
      env: {},
    },
  },
  {
    id: "github",
    label: "GitHub (npx)",
    name: "github",
    transport: "stdio",
    config: {
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-github"],
      env: { GITHUB_PERSONAL_ACCESS_TOKEN: "" },
    },
  },
  {
    id: "playwright",
    label: "Playwright Browser (npx)",
    name: "playwright",
    transport: "stdio",
    config: {
      command: "npx",
      args: ["-y", "@playwright/mcp@latest"],
      env: {},
    },
  },
  {
    id: "context7",
    label: "Context7 Docs (npx)",
    name: "context7",
    transport: "stdio",
    config: {
      command: "npx",
      args: ["-y", "@upstash/context7-mcp"],
      env: {},
    },
  },
  {
    id: "sequential-thinking",
    label: "Sequential Thinking (npx)",
    name: "sequential-thinking",
    transport: "stdio",
    config: {
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-sequential-thinking"],
      env: {},
    },
  },
  {
    id: "http-local",
    label: "Remote HTTP MCP",
    name: "remote-mcp",
    transport: "http",
    config: {
      url: "http://127.0.0.1:3000/mcp",
      headers: {},
    },
  },
];

function parseConfigObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // ignore invalid JSON
  }
  return {};
}

interface McpServerPanelProps {
  onClose: () => void;
  onChanged?: () => void;
}

export default function McpServerPanel({
  onClose,
  onChanged,
}: McpServerPanelProps) {
  const [servers, setServers] = useState<McpServer[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [presetId, setPresetId] = useState<string>("custom");
  const [name, setName] = useState("");
  const [transport, setTransport] = useState<McpTransport>("stdio");
  const [command, setCommand] = useState("");
  const [argsText, setArgsText] = useState("");
  const [url, setUrl] = useState("");
  const [configJson, setConfigJson] = useState(
    JSON.stringify({ command: "", args: [], env: {} }, null, 2),
  );
  const [showJson, setShowJson] = useState(false);
  const [enabledByDefault, setEnabledByDefault] = useState(false);
  const [secrets, setSecrets] = useState<SecretSummary[]>([]);
  const [kvRows, setKvRows] = useState<KvSecretRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const loadSecrets = async () => {
    try {
      const list = await listSecrets();
      setSecrets(list);
    } catch {
      // ignore if secrets endpoint is unavailable in older mocks
    }
  };

  const loadServers = async () => {
    try {
      const [list] = await Promise.all([listMcpServers(), loadSecrets()]);
      setServers(list);
    } catch (err) {
      setError(String(err));
    }
  };

  useEffect(() => {
    loadServers();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const resetForm = () => {
    setEditingId(null);
    setPresetId("custom");
    setName("");
    setTransport("stdio");
    setCommand("");
    setArgsText("");
    setUrl("");
    setConfigJson(JSON.stringify({ command: "", args: [], env: {} }, null, 2));
    setKvRows([]);
    setEnabledByDefault(false);
    setError(null);
  };

  const applyPreset = (id: string) => {
    setPresetId(id);
    const preset = MCP_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    if (preset.name) setName(preset.name);
    setTransport(preset.transport);
    if (preset.transport === "http") {
      setUrl(String(preset.config.url ?? ""));
      setCommand("");
      setArgsText("");
      setKvRows(kvObjectToRows(preset.config.headers));
    } else {
      setCommand(String(preset.config.command ?? ""));
      const args = Array.isArray(preset.config.args)
        ? preset.config.args.map(String).join(" ")
        : "";
      setArgsText(args);
      setUrl("");
      setKvRows(kvObjectToRows(preset.config.env));
    }
    setConfigJson(JSON.stringify(preset.config, null, 2));
  };

  const syncQuickToJson = (
    nextTransport: McpTransport,
    nextCommand: string,
    nextArgsText: string,
    nextUrl: string,
  ) => {
    const existing = parseConfigObject(configJson);
    if (nextTransport === "http") {
      const updated: Record<string, unknown> = {
        ...existing,
        url: nextUrl.trim(),
        headers: existing.headers ?? {},
      };
      delete updated.command;
      delete updated.args;
      setConfigJson(JSON.stringify(updated, null, 2));
    } else {
      const parsedArgs = nextArgsText
        .trim()
        .split(/\s+/)
        .filter((s) => s.length > 0);
      const updated: Record<string, unknown> = {
        ...existing,
        command: nextCommand.trim(),
        args: parsedArgs,
        env: existing.env ?? {},
      };
      delete updated.url;
      delete updated.headers;
      setConfigJson(JSON.stringify(updated, null, 2));
    }
  };

  const startEdit = (srv: McpServer) => {
    setEditingId(srv.id);
    setPresetId("custom");
    setName(srv.name);
    const tr: McpTransport = srv.transport === "http" ? "http" : "stdio";
    setTransport(tr);
    const cfg = parseConfigObject(srv.config);
    setCommand(typeof cfg.command === "string" ? cfg.command : "");
    setArgsText(
      Array.isArray(cfg.args) ? cfg.args.map(String).join(" ") : "",
    );
    setUrl(typeof cfg.url === "string" ? cfg.url : "");
    setKvRows(kvObjectToRows(tr === "http" ? cfg.headers : cfg.env));
    setConfigJson(srv.config);
    setEnabledByDefault(srv.enabled_by_default);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Server name is required.");
      return;
    }
    let parsedCfg: Record<string, unknown>;
    try {
      const p = JSON.parse(configJson);
      if (!p || typeof p !== "object" || Array.isArray(p)) {
        setError("Config must be a JSON object.");
        return;
      }
      parsedCfg = p as Record<string, unknown>;
    } catch (err) {
      setError(`Invalid JSON config: ${String(err)}`);
      return;
    }

    if (transport === "http") {
      const httpUrl = String(parsedCfg.url ?? "").trim();
      if (!httpUrl) {
        setError("HTTP MCP server requires a URL.");
        return;
      }
      const urlCheck = validateServerUrl(httpUrl);
      if (!urlCheck.ok) {
        setError(urlCheck.error);
        return;
      }
    }
    if (transport === "stdio" && !String(parsedCfg.command ?? "").trim()) {
      setError("Stdio MCP server requires a command.");
      return;
    }

    setIsSaving(true);
    try {
      const kvKey = transport === "http" ? "headers" : "env";
      let createdAnySecret = false;
      if (kvRows.length > 0) {
        const { record, createdSecret } = await resolveKvRowsToRecord(
          kvRows,
          sanitizeSecretName(name.trim() || "mcp"),
        );
        if (createdSecret) createdAnySecret = true;
        parsedCfg[kvKey] = record;
      }
      const normalizedJson = JSON.stringify(parsedCfg, null, 2);
      if (editingId) {
        await updateMcpServer(
          editingId,
          name.trim(),
          transport,
          normalizedJson,
          enabledByDefault,
        );
      } else {
        await createMcpServer(
          name.trim(),
          transport,
          normalizedJson,
          enabledByDefault,
        );
      }
      if (createdAnySecret) {
        await loadSecrets();
      }
      resetForm();
      await loadServers();
      onChanged?.();
    } catch (err) {
      setError(String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleDefault = async (srv: McpServer) => {
    try {
      await updateMcpServer(
        srv.id,
        srv.name,
        srv.transport,
        srv.config,
        !srv.enabled_by_default,
      );
      await loadServers();
      onChanged?.();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleDelete = async (srv: McpServer) => {
    try {
      await deleteMcpServer(srv.id);
      if (editingId === srv.id) resetForm();
      await loadServers();
      onChanged?.();
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="MCP Servers"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[92dvh] sm:max-h-[85dvh] flex flex-col rounded-xl border border-border bg-card text-card-foreground shadow-xl overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-border shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Plug className="h-4 w-4 text-primary shrink-0" />
            <h2 className="text-base font-semibold truncate">MCP Servers</h2>
            <span className="hidden sm:inline text-xs text-muted-foreground truncate">
              Global registry — enable per project or per chat
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close MCP Servers"
            onClick={onClose}
            className="h-9 w-9 sm:h-7 sm:w-7 shrink-0"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border">
          <div className="p-4 sm:p-5 space-y-3 md:overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium">Configured Servers</h3>
              <span className="text-xs text-muted-foreground">
                {servers.length} total
              </span>
            </div>

            {servers.length === 0 ? (
              <div className="rounded-lg bg-muted/30 p-6 text-center space-y-1.5">
                <Plug className="h-5 w-5 text-muted-foreground/70 mx-auto" />
                <p className="text-xs font-medium text-foreground">
                  Connect external tools via MCP
                </p>
                <p className="text-xs text-muted-foreground">
                  Give agents access to local files, GitHub, databases, or custom
                  APIs. Pick a preset on the right to get started.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {servers.map((srv) => (
                  <div
                    key={srv.id}
                    className="rounded-lg border border-border bg-background/60 p-3 flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium truncate">
                          {srv.name}
                        </span>
                        <Badge variant="outline" className="text-[10px]">
                          {srv.transport}
                        </Badge>
                        {srv.enabled_by_default && (
                          <Badge className="text-[10px]">
                            Default (Quick Chats)
                          </Badge>
                        )}
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          checked={srv.enabled_by_default}
                          onChange={() => handleToggleDefault(srv)}
                        />
                        <span>Enable by default for Quick Chats</span>
                      </label>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit ${srv.name}`}
                        onClick={() => startEdit(srv)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${srv.name}`}
                        onClick={() => handleDelete(srv)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium">
                {editingId ? "Edit MCP Server" : "Add MCP Server"}
              </h3>
              {editingId && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={resetForm}
                >
                  Cancel edit
                </Button>
              )}
            </div>

            {!editingId && (
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Preset
                </label>
                <SearchableConfigSelect
                  ariaLabel="MCP Preset"
                  optionName="MCP Preset"
                  choices={MCP_PRESETS.map((p) => ({
                    value: p.id,
                    name: p.label,
                  }))}
                  value={presetId}
                  variant="form"
                  triggerClassName="text-sm"
                  onChange={applyPreset}
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Server Name
                </label>
                <Input
                  aria-label="MCP Server Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. filesystem"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Transport
                </label>
                <SearchableConfigSelect
                  ariaLabel="MCP Transport"
                  optionName="MCP Transport"
                  choices={[
                    { value: "stdio", name: "stdio" },
                    { value: "http", name: "http" },
                  ]}
                  value={transport}
                  variant="form"
                  triggerClassName="text-sm"
                  onChange={(val) => {
                    const nextTr = val as McpTransport;
                    setTransport(nextTr);
                    syncQuickToJson(nextTr, command, argsText, url);
                  }}
                />
              </div>
            </div>

            {transport === "stdio" ? (
              <div className="space-y-2.5">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Command
                  </label>
                  <Input
                    aria-label="MCP Command"
                    value={command}
                    onChange={(e) => {
                      setCommand(e.target.value);
                      syncQuickToJson("stdio", e.target.value, argsText, url);
                    }}
                    placeholder="npx"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Arguments (space-separated)
                  </label>
                  <Input
                    aria-label="MCP Arguments"
                    value={argsText}
                    onChange={(e) => {
                      setArgsText(e.target.value);
                      syncQuickToJson("stdio", command, e.target.value, url);
                    }}
                    placeholder="-y @modelcontextprotocol/server-filesystem ."
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Server URL
                </label>
                <Input
                  aria-label="MCP URL"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    syncQuickToJson("http", command, argsText, e.target.value);
                  }}
                  placeholder="http://127.0.0.1:3000/mcp"
                />
              </div>
            )}

            <KeyValueSecretsEditor
              title={
                transport === "http" ? "HTTP Headers" : "Environment Variables"
              }
              keyPlaceholder={
                transport === "http" ? "Authorization" : "API_KEY"
              }
              valuePlaceholder={
                transport === "http" ? "Bearer …" : "Value"
              }
              rows={kvRows}
              secrets={secrets}
              secretNamePrefix={name || presetId || "mcp"}
              onChange={(nextRows) => {
                setKvRows(nextRows);
                const parsed = parseConfigObject(configJson);
                const kvKey = transport === "http" ? "headers" : "env";
                const rec: Record<string, string> = {};
                for (const r of nextRows) {
                  if (r.key.trim()) rec[r.key.trim()] = r.value;
                }
                parsed[kvKey] = rec;
                setConfigJson(JSON.stringify(parsed, null, 2));
              }}
              onSecretCreated={loadSecrets}
            />

            <div>
              <button
                type="button"
                onClick={() => setShowJson((s) => !s)}
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                {showJson ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                Advanced JSON Config
              </button>
              {showJson && (
                <textarea
                  aria-label="MCP JSON Config"
                  className="mt-1.5 w-full h-32 px-2.5 py-2 rounded-md border border-input bg-background font-mono text-xs"
                  value={configJson}
                  onChange={(e) => setConfigJson(e.target.value)}
                />
              )}
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={enabledByDefault}
                onChange={(e) => setEnabledByDefault(e.target.checked)}
              />
              <span>Enable by default for Quick Chats (standalone chats)</span>
            </label>

            {error && <p className="text-xs text-destructive">{error}</p>}

            <div className="flex justify-end gap-2 pt-1">
              <Button type="submit" disabled={isSaving}>
                {isSaving
                  ? "Saving…"
                  : editingId
                    ? "Save Changes"
                    : "Add MCP Server"}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
