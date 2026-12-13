import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  createMessage,
  createProject,
  createSession,
  createSessionWorktree,
  deleteSession,
  listAgentConnections,
  listProjects,
  listSessionsForProject,
  listStandaloneSessions,
  sendPrompt,
  updateSessionTitle,
} from "./api";
import {
  backendListen,
  extractPairingParams,
  getActiveBackendId,
  getActiveRemoteBackend,
  isTauriEnv,
  pairRemoteBackend,
} from "./backend";
import type { AgentConnection, Project, Session } from "./types";
import { cn } from "./lib/utils";
import AgentConnectionPanel from "./components/AgentConnectionPanel";
import BackendSwitcherPanel from "./components/BackendSwitcherPanel";
import CommandPalette from "./components/CommandPalette";
import McpServerPanel from "./components/McpServerPanel";
import MemoryModal from "./components/MemoryModal";
import ProjectDetail from "./components/ProjectDetail";
import ProjectSidebar, {
  type SessionActivity,
} from "./components/ProjectSidebar";
import SessionView from "./components/SessionView";
import SettingsModal from "./components/SettingsModal";
import TitleBar, { type LayoutMode } from "./components/TitleBar";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type AppSettings,
} from "./settings";
import { Button } from "./components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./components/ui/card";
import { Input } from "./components/ui/input";

function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [sessionsByProject, setSessionsByProject] = useState<
    Record<string, Session[]>
  >({});
  const [standaloneSessions, setStandaloneSessions] = useState<Session[]>([]);
  const [agentConnections, setAgentConnections] = useState<AgentConnection[]>(
    [],
  );
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null,
  );
  const [openSessions, setOpenSessions] = useState<Session[]>([]);
  const [focusedSessionId, setFocusedSessionId] = useState<string | null>(
    null,
  );
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("single");
  const [sessionActivity, setSessionActivity] = useState<
    Record<string, SessionActivity>
  >({});

  const [showAgents, setShowAgents] = useState(false);
  const [showBackends, setShowBackends] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [showMcpServers, setShowMcpServers] = useState(false);
  const [showMemory, setShowMemory] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia("(max-width: 767px)").matches;
  });
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => !isMobile);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    if (typeof window === "undefined") return 288;
    const saved = Number(localStorage.getItem("helix_sidebar_width"));
    return Number.isFinite(saved) && saved >= 200 && saved <= 480 ? saved : 288;
  });
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return localStorage.getItem("helix_theme") !== "light";
  });
  const [activeBackendId, setActiveBackendState] = useState<string>(() =>
    getActiveBackendId(),
  );

  // Web pairing state when running in a browser with no paired remote backend
  const [pairCode, setPairCode] = useState("");
  const [pairDeviceName, setPairDeviceName] = useState("Mobile / Web Browser");
  const [pairError, setPairError] = useState<string | null>(null);
  const [isPairing, setIsPairing] = useState(false);
  const autoPairAttemptedRef = useRef(false);

  const needsWebPairing = !isTauriEnv() && !getActiveRemoteBackend();

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(max-width: 767px)");
    const update = (matches: boolean) => {
      setIsMobile(matches);
      if (matches) {
        setSidebarOpen(false);
      }
    };
    const handler = (e: MediaQueryListEvent) => update(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  useEffect(() => {
    if (!needsWebPairing || autoPairAttemptedRef.current) return;
    const params = extractPairingParams(window.location.search);
    if (!params) return;
    autoPairAttemptedRef.current = true;
    setPairCode(params.code);
    window.history.replaceState({}, "", window.location.pathname);
    setPairError(null);
    setIsPairing(true);
    pairRemoteBackend(
      params.url || window.location.origin,
      params.code,
      pairDeviceName,
    )
      .then(() => {
        setPairCode("");
        setActiveBackendState(getActiveBackendId());
      })
      .catch((err) => {
        setPairError(String(err));
      })
      .finally(() => {
        setIsPairing(false);
      });
  }, [needsWebPairing]);

  useEffect(() => {
    localStorage.setItem("helix_sidebar_width", String(sidebarWidth));
  }, [sidebarWidth]);

  const startSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = sidebarWidth;
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(480, Math.max(200, startWidth + (ev.clientX - startX)));
      setSidebarWidth(next);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    localStorage.setItem("helix_theme", darkMode ? "dark" : "light");
  }, [darkMode]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowPalette((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        setShowSettings((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!needsWebPairing) {
      loadProjects();
    } else {
      setProjects([]);
      setSessionsByProject({});
      setStandaloneSessions([]);
    }
  }, [activeBackendId, needsWebPairing]);

  const handleSessionUpdated = (updated: Session) => {
    setOpenSessions((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item)),
    );
    if (updated.project_id) {
      const pid = updated.project_id;
      setSessionsByProject((prev) => ({
        ...prev,
        [pid]: (prev[pid] ?? []).map((item) =>
          item.id === updated.id ? updated : item,
        ),
      }));
    } else {
      setStandaloneSessions((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
    }
  };

  useEffect(() => {
    if (needsWebPairing) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    backendListen<Session>("session-updated", (event) => {
      handleSessionUpdated(event.payload);
    }).then((fn) => {
      if (!active) {
        fn();
      } else {
        unlisten = fn;
      }
    });
    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, [activeBackendId, needsWebPairing]);

  const loadProjects = async () => {
    try {
      const data = await listProjects();
      setProjects(data);
      const entries = await Promise.all(
        data.map(async (p) => {
          try {
            const list = await listSessionsForProject(p.id);
            return [p.id, list] as const;
          } catch {
            return [p.id, []] as const;
          }
        }),
      );
      setSessionsByProject(Object.fromEntries(entries));
      try {
        const standalone = await listStandaloneSessions();
        setStandaloneSessions(standalone);
      } catch {
        setStandaloneSessions([]);
      }
      try {
        const agents = await listAgentConnections();
        setAgentConnections(agents);
      } catch {
        setAgentConnections([]);
      }
    } catch (err) {
      console.error("Failed to load projects:", err);
      setProjects([]);
    }
  };

  const refreshProjectSessions = async (projectId: string) => {
    try {
      const list = await listSessionsForProject(projectId);
      setSessionsByProject((prev) => ({ ...prev, [projectId]: list }));
      setOpenSessions((prev) =>
        prev
          .filter((s) => s.project_id !== projectId || list.some((n) => n.id === s.id))
          .map((s) => list.find((n) => n.id === s.id) ?? s),
      );
    } catch {
      // ignore
    }
  };

  const handleWebPair = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairError(null);
    if (!pairCode.trim()) {
      setPairError("Pairing code is required.");
      return;
    }
    setIsPairing(true);
    try {
      await pairRemoteBackend(
        window.location.origin,
        pairCode,
        pairDeviceName,
      );
      setPairCode("");
      setActiveBackendState(getActiveBackendId());
    } catch (err) {
      setPairError(String(err));
    } finally {
      setIsPairing(false);
    }
  };

  const handleCreateProject = async (
    name: string,
    description: string,
    workingDir: string,
  ) => {
    const project = await createProject(name, description, "", workingDir);
    await loadProjects();
    setSelectedProjectId(project.id);
    setFocusedSessionId(null);
  };

  const handleProjectUpdated = (updated: Project) => {
    setProjects((prev) =>
      prev.map((p) => (p.id === updated.id ? updated : p)),
    );
  };

  const handleProjectDeleted = (id: string) => {
    setProjects((prev) => prev.filter((p) => p.id !== id));
    setOpenSessions((prev) => prev.filter((s) => s.project_id !== id));
    if (selectedProjectId === id) {
      setSelectedProjectId(null);
      setFocusedSessionId(null);
    }
  };

  const handleDelegateToAgent = async (
    parentSession: Session,
    opts: { agentConnectionId: string; prompt: string; useWorktree: boolean },
  ) => {
    const words = opts.prompt.trim().split(/\s+/).slice(0, 5).join(" ");
    const shortTitle =
      words.length > 40 ? `${words.slice(0, 39)}…` : words || "Delegated task";
    let child = await createSession(
      parentSession.project_id,
      shortTitle,
      opts.agentConnectionId,
    );
    if (opts.useWorktree) {
      child = await createSessionWorktree(child.id);
    }
    if (parentSession.project_id) {
      await refreshProjectSessions(parentSession.project_id);
    } else {
      await loadProjects();
    }
    openSession(child, "tile");
    await createMessage(child.id, "user", opts.prompt);
    void sendPrompt(child.id, opts.prompt).catch(() => {});
  };

  const openSession = (session: Session, mode: "focus" | "tile") => {
    setSelectedProjectId(session.project_id);
    setOpenSessions((prev) => {
      const exists = prev.some((s) => s.id === session.id);
      const next = exists ? prev : [...prev, session];
      if (mode === "tile") {
        if (next.length === 2 && layoutMode === "single") {
          setLayoutMode("split");
        } else if (next.length >= 3 && layoutMode !== "grid") {
          setLayoutMode("grid");
        }
      }
      return next;
    });
    setFocusedSessionId(session.id);
    if (isMobile) {
      setSidebarOpen(false);
    }
  };

  const handleQuickCreateSession = async (projectId: string) => {
    const proj = projects.find((p) => p.id === projectId);
    const created = await createSession(
      projectId,
      "New chat",
      proj?.default_agent_connection_id ?? undefined,
    );
    await refreshProjectSessions(projectId);
    openSession(created, "focus");
  };

  const handleCreateStandaloneSession = async () => {
    const created = await createSession(null, "Quick chat");
    try {
      const standalone = await listStandaloneSessions();
      setStandaloneSessions(standalone);
    } catch {
      setStandaloneSessions((prev) => [created, ...prev]);
    }
    openSession(created, "focus");
  };

  const handleDeleteSession = async (session: Session) => {
    await deleteSession(session.id);
    setOpenSessions((prev) => {
      const next = prev.filter((s) => s.id !== session.id);
      if (focusedSessionId === session.id) {
        setFocusedSessionId(
          next.length > 0 ? next[next.length - 1].id : null,
        );
      }
      return next;
    });
    if (session.project_id) {
      const pid = session.project_id;
      setSessionsByProject((prev) => ({
        ...prev,
        [pid]: (prev[pid] ?? []).filter((s) => s.id !== session.id),
      }));
    } else {
      setStandaloneSessions((prev) => prev.filter((s) => s.id !== session.id));
    }
  };

  const closeSession = (sessionId: string) => {
    setOpenSessions((prev) => {
      const next = prev.filter((s) => s.id !== sessionId);
      if (focusedSessionId === sessionId) {
        setFocusedSessionId(next[next.length - 1]?.id ?? null);
      }
      if (next.length <= 1 && layoutMode !== "single") {
        setLayoutMode("single");
      }
      return next;
    });
  };

  const selectedProject = projects.find((p) => p.id === selectedProjectId);
  const activeRemote = getActiveRemoteBackend();
  const activeBackendLabel = activeRemote ? activeRemote.name : "Local";

  const visibleSessions: Session[] = (() => {
    if (openSessions.length === 0) return [];
    if (isMobile || layoutMode === "single") {
      const focused = openSessions.find((s) => s.id === focusedSessionId);
      return focused ? [focused] : [];
    }
    const maxTiles = layoutMode === "split" ? 2 : 4;
    const base = openSessions.slice(0, maxTiles);
    if (!focusedSessionId || base.some((s) => s.id === focusedSessionId)) {
      return base;
    }
    const focused = openSessions.find((s) => s.id === focusedSessionId);
    if (!focused) return base;
    return [...base.slice(0, maxTiles - 1), focused];
  })();

  const showProjectDetail =
    Boolean(selectedProject) &&
    (focusedSessionId === null || visibleSessions.length === 0);

  if (needsWebPairing) {
    return (
      <div className="h-dvh w-screen flex flex-col overflow-hidden bg-background text-foreground pb-[env(safe-area-inset-bottom)]">
        <TitleBar showWorkspaceControls={false} />
        <div className="flex-1 flex items-center justify-center p-4">
          <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="text-2xl">Pair with Helix Server</CardTitle>
            <p className="text-sm text-muted-foreground">
              Enter the one-time pairing code printed by{" "}
              <code className="font-mono">helix-server</code> to lock this
              browser to a device token.
            </p>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleWebPair} className="space-y-4">
              {pairError && (
                <div className="p-2.5 text-sm rounded-md bg-destructive/15 text-destructive">
                  {pairError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium mb-1">
                  Pairing code
                </label>
                <Input
                  className="font-mono uppercase"
                  placeholder="XXXX-XXXX"
                  value={pairCode}
                  onChange={(e) => setPairCode(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Device name
                </label>
                <Input
                  value={pairDeviceName}
                  onChange={(e) => setPairDeviceName(e.target.value)}
                />
              </div>
              <Button type="submit" disabled={isPairing} className="w-full">
                {isPairing ? "Pairing…" : "Pair This Device"}
              </Button>
            </form>
          </CardContent>
        </Card>
        </div>
      </div>
    );
  }

  const closeSidebarOnMobile = () => {
    if (isMobile) setSidebarOpen(false);
  };

  const sidebarNode = (
    <ProjectSidebar
      width={isMobile ? 288 : sidebarWidth}
      projects={projects}
      sessionsByProject={sessionsByProject}
      standaloneSessions={standaloneSessions}
      agentConnections={agentConnections}
      selectedProjectId={selectedProjectId}
      openSessionIds={openSessions.map((s) => s.id)}
      focusedSessionId={focusedSessionId}
      sessionActivity={sessionActivity}
      onSelectProject={(id) => {
        setSelectedProjectId(id);
        setFocusedSessionId(null);
        refreshProjectSessions(id);
        closeSidebarOnMobile();
      }}
      onCreateProject={handleCreateProject}
      onCreateSession={handleQuickCreateSession}
      onCreateStandaloneSession={handleCreateStandaloneSession}
      onDeleteSession={handleDeleteSession}
      onOpenSession={openSession}
      onRenameSession={async (sess, newTitle) => {
        const updated = await updateSessionTitle(sess.id, newTitle);
        handleSessionUpdated(updated);
      }}
      onOpenAgents={() => {
        closeSidebarOnMobile();
        setShowAgents(true);
      }}
      onOpenBackends={() => {
        closeSidebarOnMobile();
        setShowBackends(true);
      }}
      onOpenMcpServers={() => {
        closeSidebarOnMobile();
        setShowMcpServers(true);
      }}
      onOpenMemory={() => {
        closeSidebarOnMobile();
        setShowMemory(true);
      }}
      onOpenSettings={() => {
        closeSidebarOnMobile();
        setShowSettings(true);
      }}
      activeBackendLabel={activeBackendLabel}
      darkMode={darkMode}
      onToggleDarkMode={() => setDarkMode((d) => !d)}
    />
  );

  return (
    <div className="flex flex-col h-dvh w-screen overflow-hidden bg-background text-foreground pb-[env(safe-area-inset-bottom)]">
      <TitleBar
        layoutMode={layoutMode}
        onChangeLayoutMode={setLayoutMode}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onOpenCommandPalette={() => setShowPalette(true)}
      />
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {sidebarOpen &&
          (isMobile ? (
            <div className="fixed inset-0 z-40 flex">
              <div className="relative z-10 h-full shadow-2xl">
                {sidebarNode}
              </div>
              <button
                type="button"
                aria-label="Close sidebar backdrop"
                onClick={() => setSidebarOpen(false)}
                className="flex-1 bg-black/50 backdrop-blur-[1px]"
              />
            </div>
          ) : (
            <>
              {sidebarNode}
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize workspace sidebar"
                onMouseDown={startSidebarResize}
                className="w-1 cursor-col-resize hover:bg-primary/50 active:bg-primary transition-colors shrink-0"
              />
            </>
          ))}

      <div className="flex-1 flex flex-col min-w-0 h-full">
        {openSessions.length > 0 && (
          <header className="h-9 px-3 border-b border-border bg-card/40 flex items-center gap-1.5 min-w-0 overflow-x-auto shrink-0">
            {openSessions.map((s) => {
              const isFocused = focusedSessionId === s.id;
              const act = sessionActivity[s.id];
              return (
                <div
                  key={s.id}
                  className={cn(
                    "flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-md text-xs border transition-colors shrink-0 max-w-[180px]",
                    isFocused
                      ? "bg-primary/10 border-primary/40 text-primary font-medium"
                      : "bg-background border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full shrink-0",
                      act?.hasPendingPermission
                        ? "bg-amber-500 animate-pulse"
                        : act?.isLoading
                          ? "bg-blue-500 animate-pulse"
                          : "bg-emerald-500",
                    )}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProjectId(s.project_id);
                      setFocusedSessionId(s.id);
                    }}
                    className="truncate"
                  >
                    {s.title}
                  </button>
                  <button
                    type="button"
                    aria-label={`Close tab ${s.title}`}
                    onClick={() => closeSession(s.id)}
                    className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </header>
        )}

        <main className="flex-1 min-h-0 overflow-hidden">
          {showProjectDetail && selectedProject ? (
            <ProjectDetail
              project={selectedProject}
              onProjectUpdated={handleProjectUpdated}
              onProjectDeleted={handleProjectDeleted}
              onSessionSelected={async (id) => {
                await refreshProjectSessions(selectedProject.id);
                const list = await listSessionsForProject(selectedProject.id);
                const found = list.find((s) => s.id === id);
                if (found) openSession(found, "focus");
              }}
              onSessionTiled={(session) => openSession(session, "tile")}
              onSessionDeleted={(id) => {
                setOpenSessions((prev) => prev.filter((s) => s.id !== id));
                if (focusedSessionId === id) {
                  setFocusedSessionId(null);
                }
                refreshProjectSessions(selectedProject.id);
              }}
              onOpenMemory={(pid) => {
                setSelectedProjectId(pid);
                setShowMemory(true);
              }}
            />
          ) : visibleSessions.length > 0 ? (
            <div
              className={cn(
                "h-full w-full grid gap-2 p-2 bg-muted/20",
                layoutMode === "single" || visibleSessions.length === 1
                  ? "grid-cols-1"
                  : "grid-cols-1 lg:grid-cols-2 auto-rows-fr",
              )}
            >
              {visibleSessions.map((sess) => {
                const isFocused = focusedSessionId === sess.id;
                return (
                  <div
                    key={sess.id}
                    onClick={() => setFocusedSessionId(sess.id)}
                    className={cn(
                      "min-h-0 min-w-0 rounded-xl border bg-background overflow-hidden flex flex-col shadow-sm transition-shadow",
                      isFocused && visibleSessions.length > 1
                        ? "border-primary/60 ring-1 ring-primary/30"
                        : "border-border",
                    )}
                  >
                    <SessionView
                      session={sess}
                      projectName={
                        sess.project_id
                          ? projects.find((p) => p.id === sess.project_id)?.name
                          : undefined
                      }
                      onOpenProject={
                        sess.project_id
                          ? () => {
                              setSelectedProjectId(sess.project_id);
                              setFocusedSessionId(null);
                            }
                          : undefined
                      }
                      onSessionUpdated={handleSessionUpdated}
                      compact={visibleSessions.length > 1}
                      settings={settings}
                      onDelegateToAgent={(opts) =>
                        handleDelegateToAgent(sess, opts)
                      }
                      onClose={() => closeSession(sess.id)}
                      onActivityChange={(status) =>
                        setSessionActivity((prev) => ({
                          ...prev,
                          [sess.id]: status,
                        }))
                      }
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center">
              <div className="h-14 w-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center text-2xl font-bold mb-4">
                H
              </div>
              <h1 className="text-3xl font-bold tracking-tight mb-2">Helix</h1>
              <p className="text-base text-muted-foreground mb-6 max-w-md">
                Select or create a project in the sidebar to start chatting with
                an ACP agent, or tile multiple sessions side-by-side.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={handleCreateStandaloneSession}>
                  Start a quick chat
                </Button>
                <Button variant="outline" onClick={() => setShowAgents(true)}>
                  Configure ACP agents
                </Button>
                <Button variant="outline" onClick={() => setShowBackends(true)}>
                  Servers ({activeBackendLabel})
                </Button>
              </div>
            </div>
          )}
        </main>
      </div>
      </div>

      {showAgents && (
        <AgentConnectionPanel
          onClose={() => {
            setShowAgents(false);
            listAgentConnections()
              .then(setAgentConnections)
              .catch(() => {});
          }}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          darkMode={darkMode}
          onUpdateSettings={(patch) =>
            setSettings((prev) => ({ ...prev, ...patch }))
          }
          onResetSettings={() => setSettings({ ...DEFAULT_SETTINGS })}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onOpenMemoryExplorer={() => {
            setShowSettings(false);
            setShowMemory(true);
          }}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showMemory && (
        <MemoryModal
          projects={projects}
          initialProjectId={selectedProjectId}
          onClose={() => setShowMemory(false)}
        />
      )}

      {showMcpServers && (
        <McpServerPanel onClose={() => setShowMcpServers(false)} />
      )}

      {showBackends && (
        <BackendSwitcherPanel
          onClose={() => setShowBackends(false)}
          onBackendChanged={() => {
            setSelectedProjectId(null);
            setOpenSessions([]);
            setFocusedSessionId(null);
            setSessionActivity({});
            setActiveBackendState(getActiveBackendId());
          }}
        />
      )}

      {showPalette && (
        <CommandPalette
          projects={projects}
          sessionsByProject={sessionsByProject}
          standaloneSessions={standaloneSessions}
          onSelectProject={(id) => {
            setSelectedProjectId(id);
            setFocusedSessionId(null);
            refreshProjectSessions(id);
          }}
          onSelectSession={(sess) => openSession(sess, "focus")}
          onNewQuickChat={handleCreateStandaloneSession}
          onOpenAgents={() => setShowAgents(true)}
          onOpenBackends={() => setShowBackends(true)}
          onOpenMemory={() => setShowMemory(true)}
          onOpenMcpServers={() => setShowMcpServers(true)}
          onOpenSettings={() => setShowSettings(true)}
          onClose={() => setShowPalette(false)}
        />
      )}
    </div>
  );
}

export default App;
