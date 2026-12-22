import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Bell,
  Bot,
  FileSearch,
  FolderInput,
  FolderKanban,
  Loader2,
  MessageSquare,
  Palette,
  Plus,
  Search,
  Server,
  X,
} from "lucide-react";
import type { Project, Session, SessionSearchHit } from "../types";
import { searchSessions } from "../api";
import {
  DARK_PRESET_IDS,
  DARK_THEME_PRESETS,
  LIGHT_PRESET_IDS,
  LIGHT_THEME_PRESETS,
  resolveActivePreset,
  type AppearanceSettings,
  type ColorMode,
  type CustomTheme,
  type ThemePolarity,
  type ThemePresetId,
} from "../themes";
import { cn } from "../lib/utils";
import { Input } from "./ui/input";

interface CommandPaletteProps {
  projects: Project[];
  sessionsByProject: Record<string, Session[]>;
  standaloneSessions: Session[];
  activeSession?: Session | null;
  onSelectProject: (projectId: string) => void;
  onSelectSession: (session: Session) => void;
  onSelectSearchHit?: (hit: SessionSearchHit) => void;
  onMoveSessionToProject?: (
    session: Session,
    projectId: string | null,
  ) => Promise<void> | void;
  onNewQuickChat: () => void;
  onOpenAgents: () => void;
  onOpenBackends: () => void;
  onOpenMemory?: () => void;
  onOpenPullRequests?: () => void;
  onOpenSettings?: () => void;
  /** When provided, quick theme/mode switching commands are searchable. */
  appearance?: AppearanceSettings;
  customThemes?: CustomTheme[];
  systemPrefersDark?: boolean;
  onUpdateAppearance?: (patch: Partial<AppearanceSettings>) => void;
  onOpenAppearanceSettings?: () => void;
  onOpenMcpServers?: () => void;
  onJumpToNextAttentionTab?: () => void;
  attentionTabCount?: number;
  attentionShortcutLabel?: string;
  onClose: () => void;
}

interface PaletteItem {
  id: string;
  group:
    | "Actions"
    | "Projects"
    | "Quick Chats"
    | "Project Chats"
    | "Message Matches"
    | "Appearance"
    | "Move to";
  label: string;
  subtitle?: string;
  snippet?: string;
  badge?: string;
  icon: "action" | "project" | "chat" | "theme" | "move" | "attention" | "search-hit";
  keywords?: string[];
  onSelect: () => void;
}

function renderHighlightedSnippet(snippet: string) {
  const parts = snippet.split(/(<<HL>>[\s\S]*?<<\/HL>>)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("<<HL>>") && part.endsWith("<</HL>>")) {
      const text = part.slice(6, -7);
      return (
        <mark
          key={idx}
          className="bg-primary/20 text-foreground rounded-xs px-0.5 font-medium"
        >
          {text}
        </mark>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export default function CommandPalette({
  projects,
  sessionsByProject,
  standaloneSessions,
  activeSession,
  onSelectProject,
  onSelectSession,
  onSelectSearchHit,
  onMoveSessionToProject,
  onNewQuickChat,
  onOpenAgents,
  onOpenBackends,
  onOpenMemory,
  onOpenPullRequests,
  onOpenSettings,
  appearance,
  customThemes = [],
  systemPrefersDark,
  onUpdateAppearance,
  onOpenAppearanceSettings,
  onOpenMcpServers,
  onJumpToNextAttentionTab,
  attentionTabCount,
  attentionShortcutLabel,
  onClose,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [mode, setMode] = useState<"default" | "move-session">("default");
  const [searchHits, setSearchHits] = useState<SessionSearchHit[]>([]);
  const [isSearchingMessages, setIsSearchingMessages] = useState(false);
  const latestSearchSeqRef = useRef(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (mode !== "default" || trimmed.length < 2) {
      latestSearchSeqRef.current += 1;
      setSearchHits([]);
      setIsSearchingMessages(false);
      return;
    }

    const seq = ++latestSearchSeqRef.current;
    setIsSearchingMessages(true);
    const timer = window.setTimeout(() => {
      void searchSessions(trimmed, 20)
        .then((hits) => {
          if (latestSearchSeqRef.current !== seq) return;
          setSearchHits(Array.isArray(hits) ? hits : []);
        })
        .catch(() => {
          if (latestSearchSeqRef.current !== seq) return;
          setSearchHits([]);
        })
        .finally(() => {
          if (latestSearchSeqRef.current === seq) {
            setIsSearchingMessages(false);
          }
        });
    }, 150);

    return () => {
      window.clearTimeout(timer);
    };
  }, [query, mode]);

  const canMoveActiveSession = Boolean(
    activeSession && !activeSession.parent_session_id && onMoveSessionToProject,
  );

  const items = useMemo<PaletteItem[]>(() => {
    if (mode === "move-session" && activeSession && onMoveSessionToProject) {
      const destinations: PaletteItem[] = [];
      if (activeSession.project_id !== null) {
        destinations.push({
          id: "move-to-quick-chats",
          group: "Move to",
          label: "Quick Chats",
          subtitle: "Detach from project",
          icon: "chat",
          keywords: ["quick", "standalone", "detach", "no project"],
          onSelect: () => {
            void onMoveSessionToProject(activeSession, null);
            onClose();
          },
        });
      }
      for (const project of projects) {
        if (project.id === activeSession.project_id) continue;
        destinations.push({
          id: `move-to-project-${project.id}`,
          group: "Move to",
          label: project.name,
          subtitle: project.working_dir || project.description || undefined,
          icon: "project",
          keywords: ["project", "folder", project.name.toLowerCase()],
          onSelect: () => {
            void onMoveSessionToProject(activeSession, project.id);
            onClose();
          },
        });
      }
      const q = query.trim().toLowerCase();
      if (!q) return destinations;
      return destinations.filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          (item.subtitle?.toLowerCase().includes(q) ?? false) ||
          (item.keywords ?? []).some((keyword) => keyword.includes(q)),
      );
    }

    const list: PaletteItem[] = [
      ...(onJumpToNextAttentionTab
        ? [
            {
              id: "action-jump-attention",
              group: "Actions" as const,
              label: "Jump to next tab needing attention",
              subtitle: (() => {
                const parts: string[] = [];
                if (typeof attentionTabCount === "number" && attentionTabCount > 0) {
                  parts.push(
                    `${attentionTabCount} ${attentionTabCount === 1 ? "tab" : "tabs"}`,
                  );
                }
                if (attentionShortcutLabel) {
                  parts.push(attentionShortcutLabel);
                }
                return parts.length > 0
                  ? parts.join(" · ")
                  : "Switch to next waiting, errored, or finished tab";
              })(),
              icon: "attention" as const,
              keywords: [
                "attention",
                "next",
                "tab",
                "jump",
                "permission",
                "approval",
                "finished",
                "error",
                "alert",
                "notification",
              ],
              onSelect: () => {
                onJumpToNextAttentionTab();
                onClose();
              },
            },
          ]
        : []),
      ...(canMoveActiveSession && activeSession
        ? [
            {
              id: "action-move-session",
              group: "Actions" as const,
              label: "Move current chat to project...",
              subtitle: activeSession.title,
              icon: "move" as const,
              keywords: [
                "move",
                "project",
                "folder",
                "quick chat",
                "transfer",
                "change project",
              ],
              onSelect: () => {
                setMode("move-session");
                setQuery("");
                setActiveIndex(0);
              },
            },
          ]
        : []),
      {
        id: "action-quick-chat",
        group: "Actions",
        label: "New quick chat",
        subtitle: "Start a standalone conversation",
        icon: "action",
        onSelect: () => {
          onNewQuickChat();
          onClose();
        },
      },
      ...(onOpenPullRequests
        ? [
            {
              id: "action-pull-requests",
              group: "Actions" as const,
              label: "Open Pull Requests",
              subtitle: "Browse pull requests across all projects",
              icon: "action" as const,
              keywords: ["pr", "prs", "pull", "request", "review", "github", "devops", "ado"],
              onSelect: () => {
                onOpenPullRequests();
                onClose();
              },
            },
          ]
        : []),
      {
        id: "action-agents",
        group: "Actions",
        label: "Configure ACP Agents",
        subtitle: "Manage presets and default agent",
        icon: "action",
        onSelect: () => {
          onOpenAgents();
          onClose();
        },
      },
      {
        id: "action-backends",
        group: "Actions",
        label: "Switch Server / Backend",
        subtitle: "Local or remote Helix server",
        icon: "action",
        onSelect: () => {
          onOpenBackends();
          onClose();
        },
      },
      ...(onOpenMemory
        ? [
            {
              id: "action-memory",
              group: "Actions" as const,
              label: "Open Memory Explorer",
              subtitle: "Browse, search, pin, or reflect on memories",
              icon: "action" as const,
              onSelect: () => {
                onOpenMemory();
                onClose();
              },
            },
          ]
        : []),
      ...(onOpenMcpServers
        ? [
            {
              id: "action-mcp",
              group: "Actions" as const,
              label: "Configure MCP Servers",
              subtitle: "Manage global MCP servers and defaults",
              icon: "action" as const,
              onSelect: () => {
                onOpenMcpServers();
                onClose();
              },
            },
          ]
        : []),
      ...(onOpenSettings
        ? [
            {
              id: "action-settings",
              group: "Actions" as const,
              label: "Open Settings",
              subtitle: "Chat display, memory, browser, and shortcuts",
              icon: "action" as const,
              onSelect: () => {
                onOpenSettings();
                onClose();
              },
            },
          ]
        : []),
      ...(onOpenAppearanceSettings
        ? [
            {
              id: "action-appearance",
              group: "Actions" as const,
              label: "Open Appearance Settings",
              subtitle: "Themes, accent color, font size, radius",
              icon: "theme" as const,
              keywords: ["theme", "appearance"],
              onSelect: () => {
                onOpenAppearanceSettings();
                onClose();
              },
            },
          ]
        : []),
    ];

    // Quick theme switching: revealed only while searching, so the empty
    // Ctrl+K stays calm (T1 spec §3.3 progressive disclosure).
    if (query.trim() && appearance && onUpdateAppearance) {
      const activePresetId = resolveActivePreset(
        appearance,
        systemPrefersDark ?? true,
        customThemes,
      ).id;
      const colorModes: Array<{ id: ColorMode; label: string }> = [
        { id: "system", label: "System" },
        { id: "dark", label: "Dark" },
        { id: "light", label: "Light" },
      ];
      for (const mode of colorModes) {
        list.push({
          id: `theme-mode-${mode.id}`,
          group: "Appearance",
          label: `Color Mode: ${mode.label}`,
          subtitle: appearance.colorMode === mode.id ? "Active" : undefined,
          icon: "theme",
          keywords: ["theme", "appearance", "color mode", mode.id],
          onSelect: () => {
            onUpdateAppearance({ colorMode: mode.id });
            onClose();
          },
        });
      }
      const addPresetItem = (
        id: ThemePresetId,
        presetLabel: string,
        polarity: ThemePolarity,
        patch: Partial<AppearanceSettings>,
      ) => {
        list.push({
          id: `theme-preset-${id}`,
          group: "Appearance",
          label: `Theme: ${presetLabel}`,
          subtitle:
            activePresetId === id
              ? "Active"
              : polarity === "dark"
                ? "Dark"
                : "Light",
          icon: "theme",
          keywords: ["theme", "appearance", polarity, presetLabel.toLowerCase()],
          onSelect: () => {
            onUpdateAppearance(patch);
            onClose();
          },
        });
      };
      for (const id of DARK_PRESET_IDS) {
        addPresetItem(id, DARK_THEME_PRESETS[id].label, "dark", {
          colorMode: "dark",
          darkPreset: id,
        });
      }
      for (const id of LIGHT_PRESET_IDS) {
        addPresetItem(id, LIGHT_THEME_PRESETS[id].label, "light", {
          colorMode: "light",
          lightPreset: id,
        });
      }
      for (const theme of customThemes) {
        list.push({
          id: `theme-custom-${theme.id}`,
          group: "Appearance",
          label: `Theme: ${theme.name}`,
          subtitle:
            activePresetId === theme.id
              ? "Active"
              : theme.polarity === "dark"
                ? "Custom · Dark"
                : "Custom · Light",
          icon: "theme",
          keywords: [
            "theme",
            "appearance",
            "custom",
            theme.polarity,
            theme.name.toLowerCase(),
          ],
          onSelect: () => {
            onUpdateAppearance(
              theme.polarity === "dark"
                ? {
                    colorMode: "dark",
                    darkPreset: theme.id,
                    accentColor: "preset",
                  }
                : {
                    colorMode: "light",
                    lightPreset: theme.id,
                    accentColor: "preset",
                  },
            );
            onClose();
          },
        });
      }
    }

    for (const project of projects) {
      list.push({
        id: `project-${project.id}`,
        group: "Projects",
        label: project.name,
        subtitle: project.working_dir || project.description || undefined,
        icon: "project",
        onSelect: () => {
          onSelectProject(project.id);
          onClose();
        },
      });
    }

    for (const s of standaloneSessions) {
      list.push({
        id: `quick-${s.id}`,
        group: "Quick Chats",
        label: s.title,
        icon: "chat",
        onSelect: () => {
          onSelectSession(s);
          onClose();
        },
      });
    }

    for (const project of projects) {
      const sessions = sessionsByProject[project.id] ?? [];
      for (const s of sessions) {
        list.push({
          id: `session-${s.id}`,
          group: "Project Chats",
          label: s.title,
          subtitle: project.name,
          icon: "chat",
          onSelect: () => {
            onSelectSession(s);
            onClose();
          },
        });
      }
    }

    const q = query.trim().toLowerCase();
    if (!q) return list;
    const localFiltered = list.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.subtitle?.toLowerCase().includes(q) ?? false) ||
        item.group.toLowerCase().includes(q) ||
        (item.keywords ?? []).some((keyword) => keyword.includes(q)),
    );

    const allKnownSessions = new Map<string, Session>();
    for (const s of standaloneSessions) allKnownSessions.set(s.id, s);
    for (const project of projects) {
      for (const s of sessionsByProject[project.id] ?? []) {
        allKnownSessions.set(s.id, s);
      }
    }

    const hitItems: PaletteItem[] = searchHits.map((hit, hitIdx) => {
      const roleBadge =
        hit.matchKind === "message"
          ? hit.messageRole === "user"
            ? "You"
            : "Assistant"
          : "Title";
      return {
        id: `fts-${hit.sessionId}-${hit.messageId ?? "title"}-${hitIdx}`,
        group: "Message Matches",
        label: hit.sessionTitle,
        subtitle: hit.projectName ?? "Quick Chat",
        snippet: hit.snippet,
        badge: roleBadge,
        icon: "search-hit",
        onSelect: () => {
          if (onSelectSearchHit) {
            onSelectSearchHit(hit);
          } else {
            const known = allKnownSessions.get(hit.sessionId);
            if (known) {
              onSelectSession(known);
            }
          }
          onClose();
        },
      };
    });

    return [...localFiltered, ...hitItems];
  }, [
    mode,
    activeSession,
    canMoveActiveSession,
    onMoveSessionToProject,
    projects,
    sessionsByProject,
    standaloneSessions,
    query,
    searchHits,
    onSelectProject,
    onSelectSession,
    onSelectSearchHit,
    onNewQuickChat,
    onOpenAgents,
    onOpenBackends,
    onClose,
    appearance,
    customThemes,
    systemPrefersDark,
    onUpdateAppearance,
    onOpenAppearanceSettings,
    onOpenMcpServers,
    onOpenMemory,
    onOpenSettings,
    onJumpToNextAttentionTab,
    attentionTabCount,
    attentionShortcutLabel,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, mode]);

  useEffect(() => {
    searchInputRef.current?.focus();
  }, [mode]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (mode === "move-session") {
        setMode("default");
        setQuery("");
      } else {
        onClose();
      }
    } else if (e.key === "Backspace" && mode === "move-session" && !query) {
      e.preventDefault();
      setMode("default");
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) =>
        items.length ? (i - 1 + items.length) % items.length : 0,
      );
    } else if (e.key === "Enter" && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].onSelect();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-4 sm:pt-[14vh] bg-black/50 backdrop-blur-xs p-2 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-lg max-h-[90dvh] rounded-xl border border-border bg-card text-card-foreground shadow-2xl overflow-hidden flex flex-col"
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border shrink-0">
          {mode === "move-session" ? (
            <button
              type="button"
              aria-label="Back to commands"
              onClick={() => {
                setMode("default");
                setQuery("");
              }}
              className="p-1 -ml-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          ) : (
            <Search className="h-4 w-4 text-muted-foreground shrink-0" />
          )}
          <Input
            ref={searchInputRef}
            autoFocus
            aria-label={
              mode === "move-session"
                ? "Search destination project"
                : "Search commands, projects, and chats"
            }
            placeholder={
              mode === "move-session" && activeSession
                ? `Move "${activeSession.title}" to...`
                : "Search commands, chats, or message contents..."
            }
            className="border-0 shadow-none focus-visible:ring-0 h-9 sm:h-8 px-1 text-base sm:text-sm"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {isSearchingMessages && (
            <Loader2
              aria-label="Searching messages"
              className="h-3.5 w-3.5 animate-spin text-muted-foreground shrink-0"
            />
          )}
          <kbd className="hidden sm:inline-block text-[10px] px-1.5 py-0.5 rounded border border-border bg-muted text-muted-foreground shrink-0">
            Esc
          </kbd>
          <button
            type="button"
            aria-label="Close command palette"
            onClick={onClose}
            className="sm:hidden h-9 w-9 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[70dvh] sm:max-h-80 overflow-auto p-1.5 space-y-0.5">
          {items.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              {mode === "move-session"
                ? "No other projects available."
                : "No matching projects, chats, or actions."}
            </p>
          ) : (
            items.map((item, idx) => {
              const prevGroup = idx > 0 ? items[idx - 1]?.group : null;
              const showGroup = item.group !== prevGroup;
              return (
                <div key={item.id}>
                  {showGroup && (
                    <div className="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={item.onSelect}
                    onMouseEnter={() => setActiveIndex(idx)}
                    className={cn(
                      "w-full flex flex-col gap-1 px-2.5 py-2 rounded-md text-left text-xs transition-colors",
                      idx === activeIndex
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-accent/60",
                    )}
                  >
                    <div className="w-full flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 min-w-0">
                        {item.icon === "project" ? (
                          <FolderKanban className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        ) : item.icon === "chat" ? (
                          <MessageSquare className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        ) : item.icon === "search-hit" ? (
                          <FileSearch className="h-3.5 w-3.5 text-primary shrink-0" />
                        ) : item.icon === "theme" ? (
                          <Palette className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        ) : item.icon === "move" ? (
                          <FolderInput className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        ) : item.icon === "attention" ? (
                          <Bell className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        ) : item.id === "action-agents" ? (
                          <Bot className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        ) : item.id === "action-backends" ? (
                          <Server className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        ) : (
                          <Plus className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        )}
                        <span className="font-medium truncate">{item.label}</span>
                        {item.badge && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-muted text-muted-foreground shrink-0">
                            {item.badge}
                          </span>
                        )}
                      </span>
                      {item.subtitle && (
                        <span className="text-[11px] text-muted-foreground truncate max-w-[180px] shrink-0">
                          {item.subtitle}
                        </span>
                      )}
                    </div>
                    {item.snippet && (
                      <p className="pl-5.5 text-[11px] leading-relaxed text-muted-foreground line-clamp-2 break-words">
                        {renderHighlightedSnippet(item.snippet)}
                      </p>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
