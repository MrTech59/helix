import { useEffect, useMemo, useState } from "react";
import {
  Bot,
  FolderKanban,
  MessageSquare,
  Plus,
  Search,
  Server,
  X,
} from "lucide-react";
import type { Project, Session } from "../types";
import { cn } from "../lib/utils";
import { Input } from "./ui/input";

interface CommandPaletteProps {
  projects: Project[];
  sessionsByProject: Record<string, Session[]>;
  standaloneSessions: Session[];
  onSelectProject: (projectId: string) => void;
  onSelectSession: (session: Session) => void;
  onNewQuickChat: () => void;
  onOpenAgents: () => void;
  onOpenBackends: () => void;
  onOpenMemory?: () => void;
  onOpenSettings?: () => void;
  onOpenMcpServers?: () => void;
  onClose: () => void;
}

interface PaletteItem {
  id: string;
  group: "Actions" | "Projects" | "Quick Chats" | "Project Chats";
  label: string;
  subtitle?: string;
  icon: "action" | "project" | "chat";
  onSelect: () => void;
}

export default function CommandPalette({
  projects,
  sessionsByProject,
  standaloneSessions,
  onSelectProject,
  onSelectSession,
  onNewQuickChat,
  onOpenAgents,
  onOpenBackends,
  onOpenMemory,
  onOpenSettings,
  onOpenMcpServers,
  onClose,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [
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
    ];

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
    return list.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.subtitle?.toLowerCase().includes(q) ?? false) ||
        item.group.toLowerCase().includes(q),
    );
  }, [
    projects,
    sessionsByProject,
    standaloneSessions,
    query,
    onSelectProject,
    onSelectSession,
    onNewQuickChat,
    onOpenAgents,
    onOpenBackends,
    onClose,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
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
          <Search className="h-4 w-4 text-muted-foreground shrink-0" />
          <Input
            autoFocus
            aria-label="Search commands, projects, and chats"
            placeholder="Jump to project, chat, or action..."
            className="border-0 shadow-none focus-visible:ring-0 h-9 sm:h-8 px-1 text-base sm:text-sm"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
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
              No matching projects, chats, or actions.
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
                      "w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-left text-xs transition-colors",
                      idx === activeIndex
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-accent/60",
                    )}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {item.icon === "project" ? (
                        <FolderKanban className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      ) : item.icon === "chat" ? (
                        <MessageSquare className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      ) : item.id === "action-agents" ? (
                        <Bot className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      ) : item.id === "action-backends" ? (
                        <Server className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      ) : (
                        <Plus className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      )}
                      <span className="font-medium truncate">{item.label}</span>
                    </span>
                    {item.subtitle && (
                      <span className="text-[11px] text-muted-foreground truncate max-w-[180px]">
                        {item.subtitle}
                      </span>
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
