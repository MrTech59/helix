import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Folder,
  FolderPlus,
  GitBranch,
  GitFork,
  Loader2,
  MessageSquare,
  Search,
  X,
} from "lucide-react";
import { cn } from "../lib/utils";
import type { Project, ProjectGitBranches } from "../types";

export interface NewChatContextBarProps {
  projects: Project[];
  selectedProjectId: string | null;
  onSelectProject: (projectId: string | null) => Promise<void> | void;
  onRequestCreateProject?: () => void;
  gitBranches: ProjectGitBranches | null;
  loadingBranches?: boolean;
  useWorktree: boolean;
  onSelectBranch: (branch: string) => Promise<void> | void;
  onSelectWorktree: () => void;
  branchError?: string | null;
  onClearBranchError?: () => void;
  disabled?: boolean;
  switchingProject?: boolean;
  switchingBranch?: boolean;
}

type OpenDropdown = "project" | "branch" | null;

export default function NewChatContextBar({
  projects,
  selectedProjectId,
  onSelectProject,
  onRequestCreateProject,
  gitBranches,
  loadingBranches = false,
  useWorktree,
  onSelectBranch,
  onSelectWorktree,
  branchError,
  onClearBranchError,
  disabled = false,
  switchingProject = false,
  switchingBranch = false,
}: NewChatContextBarProps) {
  const [openDropdown, setOpenDropdown] = useState<OpenDropdown>(null);
  const [projectQuery, setProjectQuery] = useState("");
  const [branchQuery, setBranchQuery] = useState("");

  const containerRef = useRef<HTMLDivElement>(null);
  const projectSearchRef = useRef<HTMLInputElement>(null);
  const branchSearchRef = useRef<HTMLInputElement>(null);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId],
  );

  const filteredProjects = useMemo(() => {
    const q = projectQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.working_dir.toLowerCase().includes(q),
    );
  }, [projects, projectQuery]);

  const branchList = useMemo(() => {
    if (!gitBranches) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    if (gitBranches.currentBranch) {
      seen.add(gitBranches.currentBranch);
      list.push(gitBranches.currentBranch);
    }
    for (const b of gitBranches.branches) {
      if (!seen.has(b)) {
        seen.add(b);
        list.push(b);
      }
    }
    return list;
  }, [gitBranches]);

  const filteredBranches = useMemo(() => {
    const q = branchQuery.trim().toLowerCase();
    if (!q) return branchList;
    return branchList.filter((b) => b.toLowerCase().includes(q));
  }, [branchList, branchQuery]);

  const showBranchPicker =
    Boolean(selectedProject) &&
    (loadingBranches ||
      Boolean(gitBranches?.currentBranch) ||
      (gitBranches?.branches?.length ?? 0) > 0);

  const activeBranchLabel = useWorktree
    ? "New Worktree"
    : gitBranches?.currentBranch ||
      gitBranches?.defaultBranch ||
      branchList[0] ||
      "Branch";

  useEffect(() => {
    if (!openDropdown) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpenDropdown(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenDropdown(null);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openDropdown]);

  useEffect(() => {
    if (openDropdown === "project") {
      setProjectQuery("");
      requestAnimationFrame(() => projectSearchRef.current?.focus());
    } else if (openDropdown === "branch") {
      setBranchQuery("");
      requestAnimationFrame(() => branchSearchRef.current?.focus());
    }
  }, [openDropdown]);

  return (
    <div
      ref={containerRef}
      data-testid="new-chat-context-bar"
      className="flex flex-col border-b border-border/50 bg-muted/20 px-3 py-1.5 rounded-t-[inherit]"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {/* Project selector */}
        <div className="relative">
          <button
            type="button"
            disabled={disabled || switchingProject}
            aria-label="Select project"
            aria-expanded={openDropdown === "project"}
            onClick={() =>
              setOpenDropdown((prev) => (prev === "project" ? null : "project"))
            }
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50",
              openDropdown === "project"
                ? "bg-accent text-foreground"
                : "text-muted-foreground hover:bg-accent/70 hover:text-foreground",
            )}
          >
            {switchingProject ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
            ) : selectedProject ? (
              <Folder className="h-3.5 w-3.5 shrink-0 text-foreground/80" />
            ) : (
              <MessageSquare className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="max-w-[180px] truncate text-foreground/90">
              {selectedProject ? selectedProject.name : "No Project"}
            </span>
            <ChevronDown className="h-3 w-3 opacity-60 shrink-0" />
          </button>

          {openDropdown === "project" && (
            <div
              role="menu"
              aria-label="Projects"
              className="absolute bottom-full left-0 mb-1.5 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-card text-card-foreground shadow-xl z-50 overflow-hidden"
            >
              <div className="flex items-center gap-2 border-b border-border/60 px-2.5 py-2">
                <Search className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <input
                  ref={projectSearchRef}
                  type="text"
                  value={projectQuery}
                  onChange={(e) => setProjectQuery(e.target.value)}
                  placeholder="Search projects..."
                  className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
              </div>

              <div className="max-h-56 overflow-y-auto py-1">
                {filteredProjects.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-muted-foreground">
                    {projects.length === 0
                      ? "No projects yet"
                      : "No matching projects"}
                  </div>
                ) : (
                  filteredProjects.map((project) => {
                    const isSelected = project.id === selectedProjectId;
                    return (
                      <button
                        key={project.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isSelected}
                        onClick={() => {
                          setOpenDropdown(null);
                          if (!isSelected) {
                            void onSelectProject(project.id);
                          }
                        }}
                        className={cn(
                          "w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition-colors cursor-pointer",
                          isSelected
                            ? "bg-accent/70 text-foreground font-medium"
                            : "text-foreground/90 hover:bg-accent/50",
                        )}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Folder className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                          <span className="truncate">{project.name}</span>
                        </span>
                        {isSelected && (
                          <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              {onRequestCreateProject && (
                <div className="border-t border-border/60 py-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenDropdown(null);
                      onRequestCreateProject();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-xs text-foreground/90 hover:bg-accent/50 transition-colors cursor-pointer"
                  >
                    <FolderPlus className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <span>New Project</span>
                  </button>
                </div>
              )}

              <div className="border-t border-border/60 py-1">
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={selectedProjectId === null}
                  onClick={() => {
                    setOpenDropdown(null);
                    if (selectedProjectId !== null) {
                      void onSelectProject(null);
                    }
                  }}
                  className={cn(
                    "w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition-colors cursor-pointer",
                    selectedProjectId === null
                      ? "bg-accent/70 text-foreground font-medium"
                      : "text-foreground/90 hover:bg-accent/50",
                  )}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <MessageSquare className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <span className="truncate">No Project</span>
                    <span className="text-[10px] text-muted-foreground">
                      Quick chat
                    </span>
                  </span>
                  {selectedProjectId === null && (
                    <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                  )}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Git Branch / Worktree selector */}
        {showBranchPicker && (
          <div className="relative">
            <button
              type="button"
              disabled={disabled || loadingBranches || switchingBranch}
              aria-label="Select git branch or worktree"
              aria-expanded={openDropdown === "branch"}
              onClick={() =>
                setOpenDropdown((prev) => (prev === "branch" ? null : "branch"))
              }
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50",
                openDropdown === "branch"
                  ? "bg-accent text-foreground"
                  : useWorktree
                    ? "bg-primary/10 text-primary hover:bg-primary/15"
                    : "text-muted-foreground hover:bg-accent/70 hover:text-foreground",
              )}
            >
              {loadingBranches || switchingBranch ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              ) : useWorktree ? (
                <GitFork className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <GitBranch className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="max-w-[160px] truncate">{activeBranchLabel}</span>
              <ChevronDown className="h-3 w-3 opacity-60 shrink-0" />
            </button>

            {openDropdown === "branch" && (
              <div
                role="menu"
                aria-label="Git branches"
                className="absolute bottom-full left-0 mb-1.5 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-card text-card-foreground shadow-xl z-50 overflow-hidden"
              >
                <div className="flex items-center gap-2 border-b border-border/60 px-2.5 py-2">
                  <Search className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  <input
                    ref={branchSearchRef}
                    type="text"
                    value={branchQuery}
                    onChange={(e) => setBranchQuery(e.target.value)}
                    placeholder="Search branches..."
                    className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                  />
                </div>

                {selectedProject && (
                  <div className="flex items-center gap-2 px-3 pt-2 pb-1 text-[11px] text-muted-foreground">
                    <Folder className="h-3 w-3 shrink-0" />
                    <span className="truncate">{selectedProject.name}</span>
                  </div>
                )}

                <div className="max-h-52 overflow-y-auto py-1">
                  {filteredBranches.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-muted-foreground">
                      No matching branches
                    </div>
                  ) : (
                    filteredBranches.map((branch) => {
                      const isCurrent =
                        !useWorktree && branch === gitBranches?.currentBranch;
                      return (
                        <button
                          key={branch}
                          type="button"
                          role="menuitemradio"
                          aria-checked={isCurrent}
                          onClick={() => {
                            setOpenDropdown(null);
                            void onSelectBranch(branch);
                          }}
                          className={cn(
                            "w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition-colors cursor-pointer",
                            isCurrent
                              ? "bg-accent/70 text-foreground font-medium"
                              : "text-foreground/90 hover:bg-accent/50",
                          )}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <GitBranch className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <span className="truncate">{branch}</span>
                          </span>
                          {isCurrent && (
                            <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>

                <div className="border-t border-border/60 py-1">
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={useWorktree}
                    onClick={() => {
                      setOpenDropdown(null);
                      onSelectWorktree();
                    }}
                    className={cn(
                      "w-full flex items-center justify-between gap-2 px-3 py-2 text-left transition-colors cursor-pointer",
                      useWorktree
                        ? "bg-primary/10 text-foreground"
                        : "text-foreground/90 hover:bg-accent/50",
                    )}
                  >
                    <span className="flex items-start gap-2 min-w-0">
                      <GitFork className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-0.5" />
                      <span className="min-w-0">
                        <span className="block text-xs font-medium leading-tight">
                          Work in a New Worktree
                        </span>
                        <span className="block text-[11px] text-muted-foreground leading-tight mt-0.5">
                          Keeps your checkout untouched
                        </span>
                      </span>
                    </span>
                    {useWorktree && (
                      <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {branchError && (
        <div
          role="alert"
          className="mt-1.5 flex items-start justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive"
        >
          <span className="flex items-start gap-1.5 min-w-0">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span className="break-words">{branchError}</span>
          </span>
          {onClearBranchError && (
            <button
              type="button"
              aria-label="Dismiss branch error"
              onClick={onClearBranchError}
              className="shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
