import { useEffect, useState } from "react";
import {
  Bot,
  Brain,
  ChevronDown,
  ChevronRight,
  Columns2,
  FolderKanban,
  FolderOpen,
  MessageSquare,
  Moon,
  Pencil,
  Plug,
  Plus,
  Server,
  Settings,
  Sun,
  Trash2,
} from "lucide-react";
import type { Project, Session } from "../types";
import { cn } from "../lib/utils";
import { pickDirectory } from "../api";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export interface SessionActivity {
  isLoading: boolean;
  hasPendingPermission: boolean;
}

interface ProjectSidebarProps {
  projects: Project[];
  sessionsByProject: Record<string, Session[]>;
  standaloneSessions: Session[];
  selectedProjectId: string | null;
  openSessionIds: string[];
  focusedSessionId: string | null;
  sessionActivity: Record<string, SessionActivity>;
  onSelectProject: (id: string) => void;
  onCreateProject: (name: string, description: string, workingDir: string) => void;
  onCreateSession: (projectId: string) => void;
  onCreateStandaloneSession: () => void;
  onDeleteSession: (session: Session) => void;
  onOpenSession: (session: Session, mode: "focus" | "tile") => void;
  onRenameSession: (session: Session, newTitle: string) => void;
  onOpenAgents: () => void;
  onOpenBackends: () => void;
  onOpenMcpServers?: () => void;
  onOpenMemory?: () => void;
  onOpenSettings?: () => void;
  activeBackendLabel: string;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  width?: number;
}

export default function ProjectSidebar({
  projects,
  sessionsByProject,
  standaloneSessions,
  selectedProjectId,
  openSessionIds,
  focusedSessionId,
  sessionActivity,
  onSelectProject,
  onCreateProject,
  onCreateSession,
  onCreateStandaloneSession,
  onDeleteSession,
  onOpenSession,
  onRenameSession,
  onOpenAgents,
  onOpenBackends,
  onOpenMcpServers,
  onOpenMemory,
  onOpenSettings,
  activeBackendLabel,
  darkMode,
  onToggleDarkMode,
  width,
}: ProjectSidebarProps) {
  const [isCreating, setIsCreating] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [workingDir, setWorkingDir] = useState("");
  const [expandedProjects, setExpandedProjects] = useState<
    Record<string, boolean>
  >({});
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(
    null,
  );
  const [draftSessionTitle, setDraftSessionTitle] = useState("");

  const commitSessionRename = (session: Session) => {
    const trimmed = draftSessionTitle.trim();
    setRenamingSessionId(null);
    if (trimmed && trimmed !== session.title) {
      onRenameSession(session, trimmed);
    }
  };

  useEffect(() => {
    if (selectedProjectId) {
      setExpandedProjects((prev) =>
        prev[selectedProjectId] === undefined
          ? { ...prev, [selectedProjectId]: true }
          : prev,
      );
    }
  }, [selectedProjectId]);

  const toggleProject = (id: string) => {
    setExpandedProjects((prev) => ({
      ...prev,
      [id]: !(prev[id] ?? true),
    }));
  };

  const submit = () => {
    if (!name.trim()) return;
    onCreateProject(name.trim(), description.trim(), workingDir.trim());
    setName("");
    setDescription("");
    setWorkingDir("");
    setIsCreating(false);
  };

  const handlePickWorkingDir = async () => {
    try {
      const picked = await pickDirectory(workingDir);
      if (picked) {
        setWorkingDir(picked);
      }
    } catch {
      // Ignore on web/remote backends where native folder dialog is unavailable
    }
  };

  const renderSessionRow = (session: Session) => {
    const isOpen = openSessionIds.includes(session.id);
    const isFocused = focusedSessionId === session.id;
    const activity = sessionActivity[session.id];
    const isRunning = activity?.isLoading ?? false;
    const needsPerm = activity?.hasPendingPermission ?? false;

    return (
      <div
        key={session.id}
        className={cn(
          "group flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors",
          isFocused
            ? "bg-primary/15 text-primary font-medium"
            : isOpen
              ? "bg-accent/70 text-foreground"
              : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
        )}
      >
        <span
          title={
            needsPerm
              ? "Waiting for permission"
              : isRunning
                ? "Agent running"
                : isOpen
                  ? "Open in workspace"
                  : "Idle"
          }
          className={cn(
            "h-2 w-2 rounded-full shrink-0",
            needsPerm
              ? "bg-amber-500 animate-pulse"
              : isRunning
                ? "bg-blue-500 animate-pulse"
                : isOpen
                  ? "bg-emerald-500"
                  : "bg-muted-foreground/30",
          )}
        />
        {renamingSessionId === session.id ? (
          <Input
            aria-label="Rename sidebar chat"
            autoFocus
            className="h-6 px-1.5 text-xs flex-1"
            value={draftSessionTitle}
            onChange={(e) => setDraftSessionTitle(e.target.value)}
            onBlur={() => commitSessionRename(session)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitSessionRename(session);
              } else if (e.key === "Escape") {
                setRenamingSessionId(null);
              }
            }}
          />
        ) : (
          <>
            <button
              type="button"
              onClick={() => onOpenSession(session, "focus")}
              onDoubleClick={() => {
                setRenamingSessionId(session.id);
                setDraftSessionTitle(session.title);
              }}
              className="flex-1 flex items-center gap-1.5 text-left min-w-0"
            >
              <MessageSquare className="h-3 w-3 shrink-0 opacity-70" />
              <span className="truncate">{session.title}</span>
            </button>
            <button
              type="button"
              aria-label={`Rename ${session.title}`}
              title="Rename chat"
              onClick={() => {
                setRenamingSessionId(session.id);
                setDraftSessionTitle(session.title);
              }}
              className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded hover:bg-background text-muted-foreground hover:text-foreground"
            >
              <Pencil className="h-3 w-3" />
            </button>
            <button
              type="button"
              aria-label={`Tile ${session.title}`}
              title="Open in side-by-side tile"
              onClick={() => onOpenSession(session, "tile")}
              className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded hover:bg-background text-muted-foreground hover:text-foreground"
            >
              <Columns2 className="h-3 w-3" />
            </button>
            <button
              type="button"
              aria-label={`Delete ${session.title}`}
              title="Delete chat"
              onClick={() => onDeleteSession(session)}
              className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </>
        )}
      </div>
    );
  };

  return (
    <aside
      style={width ? { width: `${width}px` } : undefined}
      className="w-72 h-full border-r border-border bg-muted/30 flex flex-col shrink-0"
    >
      <div className="px-3 py-2.5 border-b border-border flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Workspace
        </span>
        <Button size="xs" onClick={() => setIsCreating(true)}>
          <Plus className="h-3.5 w-3.5" />
          Project
        </Button>
      </div>

      {isCreating && (
        <div className="p-3 border-b border-border bg-card space-y-2">
          <Input
            placeholder="Project name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            placeholder="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="flex gap-1.5 items-center">
            <Input
              className="font-mono text-xs flex-1"
              placeholder="Working directory (optional)"
              value={workingDir}
              onChange={(e) => setWorkingDir(e.target.value)}
            />
            <Button
              type="button"
              size="icon"
              variant="outline"
              aria-label="Browse working directory"
              title="Browse folder"
              onClick={handlePickWorkingDir}
            >
              <FolderOpen className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="flex gap-2">
            <Button size="sm" className="flex-1" onClick={submit}>
              Create
            </Button>
            <Button
              size="sm"
              variant="secondary"
              className="flex-1"
              onClick={() => setIsCreating(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-auto p-2 space-y-2">
        <div className="space-y-0.5 pb-2 border-b border-border/60">
          <div className="flex items-center justify-between px-1.5 py-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Quick Chats
            </span>
            <button
              type="button"
              aria-label="New quick chat"
              title="New quick chat"
              onClick={onCreateStandaloneSession}
              className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          {standaloneSessions.length === 0 ? (
            <p className="px-2 py-1 text-[11px] text-muted-foreground">
              No quick chats
            </p>
          ) : (
            <div className="space-y-0.5">
              {standaloneSessions.map(renderSessionRow)}
            </div>
          )}
        </div>

        <div className="space-y-1">
          {projects.length === 0 && (
            <p className="p-3 text-xs text-muted-foreground">No projects yet.</p>
          )}
          {projects.map((project) => {
            const isExpanded = expandedProjects[project.id] ?? true;
            const isSelectedProject =
              selectedProjectId === project.id && focusedSessionId === null;
            const sessions = sessionsByProject[project.id] ?? [];

            return (
              <div key={project.id} className="space-y-0.5">
                <div
                  className={cn(
                    "group flex items-center gap-1 rounded-md px-1.5 py-1.5 text-sm transition-colors",
                    isSelectedProject
                      ? "bg-accent text-accent-foreground font-medium"
                      : "hover:bg-accent/60 text-foreground",
                  )}
                >
                  <button
                    type="button"
                    aria-label={`Toggle ${project.name}`}
                    onClick={() => toggleProject(project.id)}
                    className="p-0.5 rounded hover:bg-background/60 text-muted-foreground"
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectProject(project.id)}
                    className="flex-1 flex items-center gap-1.5 text-left min-w-0"
                  >
                    <FolderKanban className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <span className="truncate">{project.name}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`New chat in ${project.name}`}
                    title={`New chat in ${project.name}`}
                    onClick={() => onCreateSession(project.id)}
                    className="opacity-70 group-hover:opacity-100 p-1 rounded hover:bg-background text-muted-foreground hover:text-foreground"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                {isExpanded && (
                  <div className="pl-5 space-y-0.5">
                    {sessions.length === 0 ? (
                      <p className="px-2 py-1 text-[11px] text-muted-foreground">
                        No chats
                      </p>
                    ) : (
                      sessions.map(renderSessionRow)
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="p-3 border-t border-border space-y-1.5 bg-card/40">
        <Button
          variant="outline"
          size="sm"
          className="w-full justify-between"
          onClick={onOpenBackends}
        >
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <Server className="h-3.5 w-3.5" />
            Server:
          </span>
          <span className="font-medium text-foreground truncate ml-2">
            {activeBackendLabel}
          </span>
        </Button>
        <div className="flex gap-1.5">
          <Button
            variant="outline"
            size="sm"
            className="flex-1 justify-start"
            onClick={onOpenAgents}
          >
            <Bot className="h-3.5 w-3.5" />
            ACP Agents
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label="Toggle theme"
            title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
            onClick={onToggleDarkMode}
          >
            {darkMode ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </Button>
          {onOpenMcpServers && (
            <Button
              variant="outline"
              size="icon"
              aria-label="MCP Servers"
              title="MCP Servers"
              onClick={onOpenMcpServers}
            >
              <Plug className="h-4 w-4" />
            </Button>
          )}
          {onOpenMemory && (
            <Button
              variant="outline"
              size="icon"
              aria-label="Memory"
              title="Memory Explorer"
              onClick={onOpenMemory}
            >
              <Brain className="h-4 w-4" />
            </Button>
          )}
          {onOpenSettings && (
            <Button
              variant="outline"
              size="icon"
              aria-label="Settings"
              title="Settings (Ctrl+,)"
              onClick={onOpenSettings}
            >
              <Settings className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    </aside>
  );
}
