import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Check,
  ChevronDown,
  Loader2,
  Plus,
  Search,
  Star,
} from "lucide-react";
import type { AgentConnection, SessionConfigOption } from "../types";
import { cn } from "../lib/utils";
import AgentIcon from "./AgentIcon";

const FAVORITES_STORAGE_KEY = "helix:favorite-models";

function loadFavoriteModels(): string[] {
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

function saveFavoriteModels(keys: string[]) {
  try {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // ignore storage errors
  }
}

function isModelOption(opt: SessionConfigOption): boolean {
  const cat = (opt.category ?? "").toLowerCase();
  const id = opt.id.toLowerCase();
  const name = opt.name.toLowerCase();
  return cat === "model" || id === "model" || name === "model";
}

function isReasoningOption(opt: SessionConfigOption): boolean {
  const cat = (opt.category ?? "").toLowerCase();
  const id = opt.id.toLowerCase();
  const name = opt.name.toLowerCase();
  return (
    cat === "thought_level" ||
    cat === "reasoning" ||
    id === "thought_level" ||
    id === "thinking" ||
    id === "reasoning" ||
    id === "reasoning_effort" ||
    id === "effort" ||
    name.includes("thinking") ||
    name.includes("reasoning")
  );
}

export interface UnifiedModelPickerProps {
  agents: AgentConnection[];
  selectedAgentId: string;
  isConnectingAgent?: boolean;
  configOptions: SessionConfigOption[];
  disabled?: boolean;
  dimmed?: boolean;
  align?: "left" | "right";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectAgent: (agentId: string) => void;
  onChangeConfigOption: (configId: string, value: string) => void;
  onManageAgents: () => void;
}

export default function UnifiedModelPicker({
  agents,
  selectedAgentId,
  isConnectingAgent = false,
  configOptions,
  disabled = false,
  dimmed = false,
  align = "left",
  open,
  onOpenChange,
  onSelectAgent,
  onChangeConfigOption,
  onManageAgents,
}: UnifiedModelPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [search, setSearch] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(() =>
    loadFavoriteModels(),
  );

  useEffect(() => {
    if (!open) {
      setSearch("");
      return;
    }
    const onMouseDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        onOpenChange(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onOpenChange(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onOpenChange]);

  const activeAgent = useMemo(
    () => agents.find((a) => a.id === selectedAgentId) ?? null,
    [agents, selectedAgentId],
  );

  const { modelOpt, reasoningOpt, otherOpts } = useMemo(() => {
    const model = configOptions.find(isModelOption) ?? null;
    const reasoning =
      configOptions.find((o) => o !== model && isReasoningOption(o)) ?? null;
    const others = configOptions.filter(
      (o) => o !== model && o !== reasoning,
    );
    return { modelOpt: model, reasoningOpt: reasoning, otherOpts: others };
  }, [configOptions]);

  const activeModelChoice = useMemo(
    () =>
      modelOpt?.options.find((c) => c.value === modelOpt.currentValue) ?? null,
    [modelOpt],
  );
  const activeReasoningChoice = useMemo(
    () =>
      reasoningOpt?.options.find(
        (c) => c.value === reasoningOpt.currentValue,
      ) ?? null,
    [reasoningOpt],
  );

  const modelLabel =
    activeModelChoice?.name ??
    modelOpt?.currentValue ??
    activeAgent?.name ??
    "Local only";
  const reasoningLabel =
    activeReasoningChoice?.name ?? reasoningOpt?.currentValue ?? null;

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  const makeFavKey = (value: string) => `${selectedAgentId}::${value}`;

  const toggleFavorite = (value: string) => {
    const key = makeFavKey(value);
    const next = favoriteSet.has(key)
      ? favorites.filter((k) => k !== key)
      : [...favorites, key];
    setFavorites(next);
    saveFavoriteModels(next);
  };

  const filteredModels = useMemo(() => {
    if (!modelOpt) return [];
    const q = search.trim().toLowerCase();
    return modelOpt.options.filter((c) => {
      if (favoritesOnly && !favoriteSet.has(makeFavKey(c.value))) {
        return false;
      }
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.value.toLowerCase().includes(q) ||
        (c.description && c.description.toLowerCase().includes(q)) ||
        (c.group && c.group.toLowerCase().includes(q))
      );
    });
  }, [modelOpt, search, favoritesOnly, favoriteSet, selectedAgentId]);

  const triggerAriaLabel = modelOpt ? "Model" : "Select agent";

  return (
    <div
      ref={containerRef}
      className={cn(
        "relative min-w-0",
        dimmed && "opacity-65 hover:opacity-100 transition-opacity",
      )}
    >
      <button
        type="button"
        aria-label={triggerAriaLabel}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => onOpenChange(!open)}
        className="inline-flex items-center gap-1.5 px-2 py-1 min-h-9 sm:min-h-0 rounded-lg hover:bg-accent text-xs text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50 max-w-[165px] sm:max-w-[320px]"
        title={
          activeAgent
            ? `${activeAgent.name} — ${modelLabel}${reasoningLabel ? ` (${reasoningLabel})` : ""}`
            : "Local only"
        }
      >
        <span className="h-4 w-4 flex items-center justify-center shrink-0">
          {isConnectingAgent ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
          ) : (
            <AgentIcon agent={activeAgent} className="h-3.5 w-3.5" />
          )}
        </span>
        <span className="font-medium text-foreground truncate">
          {isConnectingAgent ? "Connecting…" : modelLabel}
        </span>
        {!isConnectingAgent && reasoningLabel && (
          <span className="text-muted-foreground font-normal shrink-0">
            {reasoningLabel}
          </span>
        )}
        <ChevronDown className="h-3 w-3 opacity-60 shrink-0" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Agent and model selector"
          className={cn(
            "absolute bottom-full mb-2 z-50 rounded-xl border border-border bg-card text-card-foreground shadow-2xl overflow-hidden flex flex-col w-[min(calc(100vw-1.5rem),540px)] sm:w-auto max-w-[calc(100vw-1.5rem)] max-h-[65dvh] sm:max-h-none",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          <div className="flex flex-col sm:flex-row min-h-0 sm:min-h-[240px] sm:max-h-[340px] overflow-y-auto sm:overflow-hidden">
            {/* Left Rail: Favorites + ACP Agents + Manage */}
            <div className="w-full sm:w-36 shrink-0 border-b sm:border-b-0 sm:border-r border-border/70 bg-muted/25 flex flex-row sm:flex-col items-center sm:items-stretch py-1.5 sm:py-2 px-1.5 gap-1 overflow-x-auto sm:overflow-x-visible no-scrollbar">
              <button
                type="button"
                aria-label="Filter favorite models"
                aria-pressed={favoritesOnly}
                title="Starred models"
                onClick={() => setFavoritesOnly((v) => !v)}
                className={cn(
                  "shrink-0 w-auto sm:w-full h-8 sm:h-7 px-2 rounded-md flex items-center gap-1.5 text-xs transition-colors",
                  favoritesOnly
                    ? "bg-amber-500/15 text-amber-400 font-medium"
                    : "text-muted-foreground hover:text-foreground hover:bg-accent",
                )}
              >
                <Star
                  className={cn(
                    "h-3 w-3 shrink-0",
                    favoritesOnly && "fill-current",
                  )}
                />
                <span className="truncate">Starred</span>
              </button>

              <div className="w-px h-4 sm:w-auto sm:h-px bg-border/60 sm:my-0.5 sm:mx-1 shrink-0" />

              <div className="flex flex-row sm:flex-col sm:flex-1 sm:overflow-y-auto gap-1 sm:gap-0.5 shrink-0 sm:shrink">
                {agents.map((conn) => {
                  const isActive = selectedAgentId === conn.id;
                  return (
                    <button
                      key={conn.id}
                      type="button"
                      aria-label={`Agent ${conn.name}`}
                      title={`${conn.name} (${conn.transport})`}
                      onClick={() => {
                        setFavoritesOnly(false);
                        onSelectAgent(conn.id);
                      }}
                      className={cn(
                        "relative w-auto sm:w-full h-8 sm:h-7 px-2 rounded-md flex items-center gap-1.5 text-left text-xs transition-colors shrink-0",
                        isActive
                          ? "bg-accent text-foreground font-medium"
                          : "text-muted-foreground hover:text-foreground hover:bg-accent/60",
                      )}
                    >
                      {isActive && (
                        <span className="hidden sm:block absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-primary" />
                      )}
                      <AgentIcon agent={conn} className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate max-w-[120px] sm:max-w-none">{conn.name}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  aria-label="Local only"
                  title="Local only (no ACP agent)"
                  onClick={() => onSelectAgent("")}
                  className={cn(
                    "relative w-auto sm:w-full h-8 sm:h-7 px-2 rounded-md flex items-center gap-1.5 text-left text-xs transition-colors shrink-0",
                    !selectedAgentId
                      ? "bg-accent text-foreground font-medium"
                      : "text-muted-foreground hover:text-foreground hover:bg-accent/60",
                  )}
                >
                  {!selectedAgentId && (
                    <span className="hidden sm:block absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-primary" />
                  )}
                  <Bot className="h-3 w-3 shrink-0 opacity-75" />
                  <span className="truncate">Local only</span>
                </button>
              </div>

              <div className="w-px h-4 sm:w-auto sm:h-px bg-border/60 sm:my-0.5 sm:mx-1 shrink-0" />

              <button
                type="button"
                aria-label="Manage agents"
                title="Manage ACP agents…"
                onClick={() => {
                  onOpenChange(false);
                  onManageAgents();
                }}
                className="shrink-0 w-auto sm:w-full h-8 sm:h-7 px-2 rounded-md flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
              >
                <Plus className="h-3 w-3 shrink-0" />
                <span className="truncate">Manage agents</span>
              </button>
            </div>

            {/* Middle Pane: Searchable Models */}
            <div className="w-full sm:w-64 flex flex-col min-w-0 min-h-[140px] max-h-[34dvh] sm:max-h-none">
              <div className="p-2 border-b border-border/60 shrink-0">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoFocus
                    aria-label="Search models"
                    placeholder="Search models..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && modelOpt) {
                        e.preventDefault();
                        e.stopPropagation();
                        if (filteredModels.length > 0) {
                          onChangeConfigOption(
                            modelOpt.id,
                            filteredModels[0].value,
                          );
                          onOpenChange(false);
                        }
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        onOpenChange(false);
                      }
                    }}
                    className="w-full h-8 sm:h-7 pl-7 pr-2 rounded-md border border-border bg-background text-sm sm:text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
                {!selectedAgentId ? (
                  <div className="px-2.5 py-4 text-xs text-muted-foreground">
                    Local-only mode — select an ACP agent on the left to choose
                    a model.
                  </div>
                ) : isConnectingAgent ? (
                  <div className="flex items-center gap-2 px-2.5 py-4 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Loading models for {activeAgent?.name}…</span>
                  </div>
                ) : !modelOpt || modelOpt.options.length === 0 ? (
                  <div className="px-2.5 py-4 text-xs text-muted-foreground">
                    {activeAgent?.name ?? "This agent"} has no selectable models.
                  </div>
                ) : filteredModels.length === 0 ? (
                  <div className="px-2.5 py-4 text-xs text-muted-foreground">
                    {favoritesOnly
                      ? "No starred models yet."
                      : "No matching models."}
                  </div>
                ) : (
                  filteredModels.map((choice, idx) => {
                    const prevGroup =
                      idx > 0 ? filteredModels[idx - 1]?.group : undefined;
                    const showGroupHeader =
                      Boolean(choice.group) && choice.group !== prevGroup;
                    const isSelected = modelOpt.currentValue === choice.value;
                    const isFav = favoriteSet.has(makeFavKey(choice.value));

                    return (
                      <div key={choice.value}>
                        {showGroupHeader && (
                          <div
                            className={cn(
                              "px-2 pt-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80",
                              idx > 0 && "mt-1 border-t border-border/50 pt-2",
                            )}
                          >
                            {choice.group}
                          </div>
                        )}
                        <div className="group/row flex items-center gap-1 rounded-md hover:bg-accent/80 pr-1">
                          <button
                            type="button"
                            onClick={() => {
                              onChangeConfigOption(modelOpt.id, choice.value);
                              if (!reasoningOpt) {
                                onOpenChange(false);
                              }
                            }}
                            className="flex-1 min-w-0 flex items-center justify-between gap-2 px-2 py-1.5 text-left text-xs"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-medium">
                                {choice.name}
                              </div>
                              {choice.description && (
                                <div className="text-[10px] text-muted-foreground truncate">
                                  {choice.description}
                                </div>
                              )}
                            </div>
                            {isSelected && (
                              <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                            )}
                          </button>
                          <button
                            type="button"
                            aria-label={`${isFav ? "Unstar" : "Star"} ${choice.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavorite(choice.value);
                            }}
                            className={cn(
                              "p-1.5 sm:p-1 rounded transition-opacity shrink-0",
                              isFav
                                ? "text-amber-400 opacity-100"
                                : "text-muted-foreground opacity-75 sm:opacity-0 sm:group-hover/row:opacity-100 hover:text-foreground",
                            )}
                          >
                            <Star
                              className={cn(
                                "h-3 w-3",
                                isFav && "fill-current",
                              )}
                            />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Pane: Reasoning / Thinking Level */}
            {reasoningOpt && reasoningOpt.options.length > 0 && (
              <div className="w-full sm:w-44 border-t sm:border-t-0 sm:border-l border-border/70 flex flex-col min-w-0 shrink-0">
                <div className="px-3 py-1.5 sm:py-2 border-b border-border/60 flex items-center justify-between gap-1.5 shrink-0">
                  <span className="text-xs font-medium text-foreground truncate">
                    {reasoningOpt.name}
                  </span>
                  {activeModelChoice && (
                    <span className="text-[10px] text-muted-foreground truncate">
                      {activeModelChoice.name}
                    </span>
                  )}
                </div>
                <div className="flex flex-row flex-wrap sm:flex-col gap-1 sm:gap-0 sm:space-y-0.5 p-1.5 sm:flex-1 sm:overflow-y-auto">
                  {reasoningOpt.options.map((choice) => {
                    const isSelected =
                      reasoningOpt.currentValue === choice.value;
                    return (
                      <button
                        key={choice.value}
                        type="button"
                        onClick={() => {
                          onChangeConfigOption(reasoningOpt.id, choice.value);
                          onOpenChange(false);
                        }}
                        className={cn(
                          "w-auto sm:w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-left text-xs transition-colors",
                          isSelected
                            ? "bg-accent text-foreground font-medium"
                            : "text-muted-foreground hover:text-foreground hover:bg-accent/70",
                        )}
                      >
                        <span className="truncate">{choice.name}</span>
                        {isSelected && (
                          <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Footer: Active agent & extra config options (e.g. Mode) */}
          <div className="border-t border-border/70 bg-muted/20 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-muted-foreground truncate">
              {activeAgent
                ? `${activeAgent.name} (${activeAgent.transport})`
                : "Local only"}
            </span>
            {otherOpts.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {otherOpts.map((opt) => (
                  <div
                    key={opt.id}
                    className="inline-flex items-center rounded-md border border-border/70 bg-background/70 p-0.5"
                    role="group"
                    aria-label={opt.name}
                  >
                    {opt.options.map((choice) => {
                      const active = opt.currentValue === choice.value;
                      return (
                        <button
                          key={choice.value}
                          type="button"
                          onClick={() =>
                            onChangeConfigOption(opt.id, choice.value)
                          }
                          className={cn(
                            "px-1.5 py-0.5 rounded text-[10px] transition-colors",
                            active
                              ? "bg-accent text-foreground font-medium"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {choice.name}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
