import { useEffect, useRef, useState } from "react";
import { Download, GripVertical, X } from "lucide-react";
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
import BackendSwitcherPanel from "./components/BackendSwitcherPanel";
import AppTooltipLayer from "./components/AppTooltipLayer";
import CommandPalette from "./components/CommandPalette";
import McpServerPanel from "./components/McpServerPanel";
import MemoryModal from "./components/MemoryModal";
import ProjectDetail from "./components/ProjectDetail";
import ProjectSidebar, {
  type SessionActivity,
} from "./components/ProjectSidebar";
import SessionTabBar from "./components/SessionTabBar";
import SessionView from "./components/SessionView";
import SettingsModal, { type SettingsTab } from "./components/SettingsModal";
import UsageReportModal from "./components/UsageReportModal";
import TitleBar, { type LayoutMode } from "./components/TitleBar";
import { usePwaInstallPrompt } from "./pwa";
import { checkForAppUpdate, type UpdateInfo } from "./updater";
import {
  clearPersistedWorkspace,
  DEFAULT_SETTINGS,
  loadPersistedWorkspace,
  loadSettings,
  savePersistedWorkspace,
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
  const [btwDrafts, setBtwDrafts] = useState<
    Record<
      string,
      { quote?: string; parentTitle?: string; parentContext?: string }
    >
  >({});

  const [showBackends, setShowBackends] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [showMcpServers, setShowMcpServers] = useState(false);
  const [showMemory, setShowMemory] = useState(false);
  const [showUsageReport, setShowUsageReport] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] =
    useState<SettingsTab>("chat");
  const openSettings = (tab: SettingsTab = "chat") => {
    setSettingsInitialTab(tab);
    setShowSettings(true);
  };
  const [availableUpdate, setAvailableUpdate] = useState<UpdateInfo | null>(
    null,
  );
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [isInstallingUpdate, setIsInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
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
  const tilesContainerRef = useRef<HTMLDivElement>(null);
  const [splitColRatio, setSplitColRatio] = useState<number>(() => {
    if (typeof window === "undefined") return 50;
    const saved = Number(localStorage.getItem("helix_split_col_ratio"));
    return Number.isFinite(saved) && saved >= 20 && saved <= 80 ? saved : 50;
  });
  const [splitRowRatio, setSplitRowRatio] = useState<number>(() => {
    if (typeof window === "undefined") return 50;
    const saved = Number(localStorage.getItem("helix_split_row_ratio"));
    return Number.isFinite(saved) && saved >= 20 && saved <= 80 ? saved : 50;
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

  useEffect(() => {
    localStorage.setItem("helix_split_col_ratio", String(splitColRatio));
  }, [splitColRatio]);

  useEffect(() => {
    localStorage.setItem("helix_split_row_ratio", String(splitRowRatio));
  }, [splitRowRatio]);

  const [draggedTileId, setDraggedTileId] = useState<string | null>(null);
  const [dragOverTileId, setDragOverTileId] = useState<string | null>(null);
  const [tileDragCursor, setTileDragCursor] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const dragOverTileIdRef = useRef<string | null>(null);
  const pendingTileDragRef = useRef<{
    sessionId: string;
    title: string;
    startX: number;
    startY: number;
  } | null>(null);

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

  const startSplitColResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startRatio = splitColRatio;
    const rect = tilesContainerRef.current?.getBoundingClientRect();
    const totalWidth = rect && rect.width > 0 ? rect.width : 1000;
    const onMove = (ev: MouseEvent) => {
      const deltaPct = ((ev.clientX - startX) / totalWidth) * 100;
      setSplitColRatio(Math.min(80, Math.max(20, startRatio + deltaPct)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startSplitRowResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startRatio = splitRowRatio;
    const rect = tilesContainerRef.current?.getBoundingClientRect();
    const totalHeight = rect && rect.height > 0 ? rect.height : 800;
    const onMove = (ev: MouseEvent) => {
      const deltaPct = ((ev.clientY - startY) / totalHeight) * 100;
      setSplitRowRatio(Math.min(80, Math.max(20, startRatio + deltaPct)));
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

  const hasRestoredWorkspaceRef = useRef(false);
  const rememberOpenSessionsRef = useRef(settings.rememberOpenSessions);
  rememberOpenSessionsRef.current = settings.rememberOpenSessions;

  useEffect(() => {
    if (needsWebPairing || !hasRestoredWorkspaceRef.current) return;
    if (!settings.rememberOpenSessions) {
      clearPersistedWorkspace(activeBackendId);
      return;
    }
    savePersistedWorkspace(activeBackendId, {
      openSessionIds: openSessions.map((s) => s.id),
      focusedSessionId,
      layoutMode,
    });
  }, [
    openSessions,
    focusedSessionId,
    layoutMode,
    settings.rememberOpenSessions,
    activeBackendId,
    needsWebPairing,
  ]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    let active = true;
    checkForAppUpdate()
      .then((info) => {
        if (active && info) setAvailableUpdate(info);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleInstallUpdate = () => {
    if (!availableUpdate || isInstallingUpdate) return;
    setIsInstallingUpdate(true);
    setUpdateError(null);
    setUpdateProgress(null);
    availableUpdate
      .install((pct) => setUpdateProgress(pct))
      .catch((err) => {
        setUpdateError(String(err));
        setIsInstallingUpdate(false);
      });
  };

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
    hasRestoredWorkspaceRef.current = false;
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
      const projectSessionMap: Record<string, Session[]> =
        Object.fromEntries(entries);
      setSessionsByProject(projectSessionMap);
      let standaloneList: Session[] = [];
      try {
        standaloneList = await listStandaloneSessions();
        setStandaloneSessions(standaloneList);
      } catch {
        setStandaloneSessions([]);
      }
      if (!hasRestoredWorkspaceRef.current) {
        hasRestoredWorkspaceRef.current = true;
        if (rememberOpenSessionsRef.current) {
          const saved = loadPersistedWorkspace(activeBackendId);
          if (saved && saved.openSessionIds.length > 0) {
            const sessionMap = new Map<string, Session>();
            for (const list of Object.values(projectSessionMap)) {
              for (const s of list) sessionMap.set(s.id, s);
            }
            for (const s of standaloneList) {
              sessionMap.set(s.id, s);
            }
            const restored = saved.openSessionIds
              .map((id) => sessionMap.get(id))
              .filter((s): s is Session => Boolean(s));
            if (restored.length > 0) {
              setOpenSessions(restored);
              const focused =
                restored.find((s) => s.id === saved.focusedSessionId) ??
                restored[0];
              setFocusedSessionId(focused.id);
              setSelectedProjectId(focused.project_id);
              setLayoutMode(
                restored.length <= 1 ? "single" : saved.layoutMode,
              );
            }
          }
        }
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

  const handleBtwQuestion = async (
    parentSession: Session,
    opts: {
      question: string;
      agentConnectionId: string | null;
      context?: string;
      quote?: string;
    },
  ) => {
    const question = opts.question.trim();
    const quote = opts.quote?.trim() ?? "";
    const titleSource = question || quote;
    const words = titleSource.split(/\s+/).filter(Boolean).slice(0, 6).join(" ");
    const shortTitle = words
      ? `BTW: ${words.length > 36 ? `${words.slice(0, 35)}…` : words}`
      : "BTW: Side question";
    const agentId =
      opts.agentConnectionId ?? parentSession.agent_connection_id ?? undefined;
    const child = await createSession(
      parentSession.project_id,
      shortTitle,
      agentId,
    );
    if (question) {
      await createMessage(child.id, "user", question);
    }
    if (parentSession.project_id) {
      await refreshProjectSessions(parentSession.project_id);
    } else {
      try {
        const standalone = await listStandaloneSessions();
        setStandaloneSessions(standalone);
      } catch {
        setStandaloneSessions((prev) => [child, ...prev]);
      }
    }
    if (!question && quote) {
      setBtwDrafts((prev) => ({
        ...prev,
        [child.id]: {
          quote,
          parentTitle: parentSession.title,
          parentContext: opts.context?.trim() || undefined,
        },
      }));
      openSession(child, "tile");
      return;
    }
    openSession(child, "tile");
    if (question) {
      const promptToSend = opts.context?.trim()
        ? `Context from the parent conversation "${parentSession.title}" (read-only background for this side question):\n\n${opts.context.trim()}\n\nSide question:\n${question}`
        : question;
      void sendPrompt(child.id, promptToSend).catch(() => {});
    }
  };

  const reorderSessions = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    setOpenSessions((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const swapSessions = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    setOpenSessions((prev) => {
      const fromIdx = prev.findIndex((s) => s.id === sourceId);
      const toIdx = prev.findIndex((s) => s.id === targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const temp = next[fromIdx];
      next[fromIdx] = next[toIdx];
      next[toIdx] = temp;
      return next;
    });
  };

  const handleTileHeaderPointerDown = (
    sess: Session,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (e.button !== 0 || visibleSessions.length <= 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, [role="menu"]')) return;
    pendingTileDragRef.current = {
      sessionId: sess.id,
      title: sess.title,
      startX: e.clientX,
      startY: e.clientY,
    };
  };

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const pending = pendingTileDragRef.current;
      let activeId = draggedTileId;

      if (pending && !activeId) {
        const dx = e.clientX - pending.startX;
        const dy = e.clientY - pending.startY;
        if (Math.hypot(dx, dy) <= 5) return;
        activeId = pending.sessionId;
        dragOverTileIdRef.current = pending.sessionId;
        setDraggedTileId(pending.sessionId);
        setDragOverTileId(pending.sessionId);
        setTileDragCursor({ x: e.clientX, y: e.clientY });
      } else if (activeId) {
        setTileDragCursor({ x: e.clientX, y: e.clientY });
      }

      if (!activeId) return;
      const container = tilesContainerRef.current;
      if (!container) return;
      const tileEls = Array.from(
        container.querySelectorAll<HTMLElement>("[data-tile-session-id]"),
      );
      let matchedId: string | null = null;
      for (const el of tileEls) {
        const idAttr = el.getAttribute("data-tile-session-id");
        if (!idAttr) continue;
        const rect = el.getBoundingClientRect();
        if (
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom
        ) {
          matchedId = idAttr;
          break;
        }
      }
      if (matchedId) {
        dragOverTileIdRef.current = matchedId;
        setDragOverTileId(matchedId);
      }
    };

    const handlePointerEnd = () => {
      const activeId = draggedTileId;
      const targetId = dragOverTileIdRef.current;
      if (activeId && targetId && targetId !== activeId) {
        swapSessions(activeId, targetId);
        setFocusedSessionId(activeId);
      }
      pendingTileDragRef.current = null;
      dragOverTileIdRef.current = null;
      setDraggedTileId(null);
      setDragOverTileId(null);
      setTileDragCursor(null);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
    };
  }, [draggedTileId]);

  useEffect(() => {
    if (!draggedTileId) return;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
    };
  }, [draggedTileId]);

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

  const closeManySessions = (sessionIds: string[]) => {
    if (sessionIds.length === 0) return;
    const toClose = new Set(sessionIds);
    setOpenSessions((prev) => {
      const next = prev.filter((s) => !toClose.has(s.id));
      if (focusedSessionId && toClose.has(focusedSessionId)) {
        setFocusedSessionId(next[next.length - 1]?.id ?? null);
      }
      if (next.length <= 1 && layoutMode !== "single") {
        setLayoutMode("single");
      }
      return next;
    });
  };

  const selectedProject = projects.find((p) => p.id === selectedProjectId);
  const allSessions = [
    ...Object.values(sessionsByProject).flat(),
    ...standaloneSessions,
  ];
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
        <AppTooltipLayer />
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
        openSettings("agents");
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
      onOpenUsageReport={() => {
        closeSidebarOnMobile();
        setShowUsageReport(true);
      }}
      onOpenSettings={() => {
        closeSidebarOnMobile();
        openSettings("chat");
      }}
      activeBackendLabel={activeBackendLabel}
      darkMode={darkMode}
      onToggleDarkMode={() => setDarkMode((d) => !d)}
    />
  );

  const { canInstall: canInstallPwa, promptInstall: promptPwaInstall } =
    usePwaInstallPrompt();

  return (
    <div className="fixed inset-0 flex flex-col h-dvh w-full overflow-hidden bg-background text-foreground pb-[env(safe-area-inset-bottom)]">
      <AppTooltipLayer />
      <TitleBar
        layoutMode={layoutMode}
        onChangeLayoutMode={setLayoutMode}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onOpenCommandPalette={() => setShowPalette(true)}
        availableUpdate={availableUpdate}
        isInstallingUpdate={isInstallingUpdate}
        updateProgress={updateProgress}
        onInstallUpdate={handleInstallUpdate}
        canInstallPwa={canInstallPwa}
        onInstallPwa={() => {
          void promptPwaInstall();
        }}
      />
      {availableUpdate && !updateBannerDismissed && (
        <div
          role="status"
          className="px-3 py-1.5 bg-primary/10 border-b border-primary/30 text-xs flex items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Download className="h-3.5 w-3.5 text-primary shrink-0" />
            <span className="font-medium text-foreground truncate">
              Helix v{availableUpdate.version} is available
            </span>
            {updateError && (
              <span className="text-destructive truncate">{updateError}</span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              size="xs"
              disabled={isInstallingUpdate}
              onClick={handleInstallUpdate}
            >
              {isInstallingUpdate
                ? updateProgress !== null
                  ? `Updating… ${updateProgress}%`
                  : "Updating…"
                : "Update & Restart"}
            </Button>
            <button
              type="button"
              aria-label="Dismiss update notification"
              onClick={() => setUpdateBannerDismissed(true)}
              className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {sidebarOpen &&
          (isMobile ? (
            <div className="fixed inset-0 z-40 flex">
              <div className="relative z-10 h-full bg-background shadow-2xl">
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

      <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full overflow-hidden">
        {(visibleSessions.length <= 1 ||
          openSessions.length > visibleSessions.length) && (
          <SessionTabBar
            openSessions={openSessions}
            focusedSessionId={focusedSessionId}
            projects={projects}
            agentConnections={agentConnections}
            sessionActivity={sessionActivity}
            onSelectSession={(s) => {
              setSelectedProjectId(s.project_id);
              setFocusedSessionId(s.id);
            }}
            onCloseSession={closeSession}
            onCloseManySessions={closeManySessions}
            onReorderSessions={reorderSessions}
            onNewTab={handleCreateStandaloneSession}
          />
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
          ) : visibleSessions.length > 0 ? (() => {
            const renderSessionPane = (
              sess: Session,
              style?: React.CSSProperties,
              extraClass?: string,
            ) => {
              const isFocused = focusedSessionId === sess.id;
              const isDraggingThisTile = draggedTileId === sess.id;
              const isTileDropTarget =
                draggedTileId !== null &&
                dragOverTileId === sess.id &&
                draggedTileId !== sess.id;
              return (
                <div
                  key={sess.id}
                  data-tile-session-id={sess.id}
                  onClick={() => setFocusedSessionId(sess.id)}
                  onFocusCapture={() => setFocusedSessionId(sess.id)}
                  style={style}
                  className={cn(
                    "relative min-h-0 min-w-0 bg-background overflow-hidden flex flex-col",
                    visibleSessions.length > 1 &&
                      (isFocused
                        ? "relative z-10 border border-blue-500/45 shadow-[0_0_0_1px_rgba(59,130,246,0.12),0_0_18px_-4px_rgba(59,130,246,0.22),inset_0_1px_0_0_rgba(147,197,253,0.12)] transition-[border-color,box-shadow] duration-150"
                        : "border border-transparent transition-[border-color,box-shadow] duration-150"),
                    isDraggingThisTile && "opacity-50",
                    extraClass,
                  )}
                >
                  {isTileDropTarget && (
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 z-30 pointer-events-none bg-blue-500/10 border-2 border-dashed border-blue-500/70 flex items-center justify-center"
                    >
                      <span className="px-3 py-1 rounded-full bg-background/95 border border-blue-500/40 text-xs font-medium text-blue-400 shadow-lg">
                        Swap with {sess.title}
                      </span>
                    </div>
                  )}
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
                    isFocused={isFocused}
                    onTileHeaderPointerDown={
                      visibleSessions.length > 1
                        ? (e) => handleTileHeaderPointerDown(sess, e)
                        : undefined
                    }
                    onExpandTile={
                      visibleSessions.length > 1
                        ? () => {
                            setFocusedSessionId(sess.id);
                            setLayoutMode("single");
                          }
                        : undefined
                    }
                    settings={settings}
                    onDelegateToAgent={(opts) =>
                      handleDelegateToAgent(sess, opts)
                    }
                    onBtwQuestion={(opts) => handleBtwQuestion(sess, opts)}
                    onNewSession={() =>
                      sess.project_id
                        ? handleQuickCreateSession(sess.project_id)
                        : handleCreateStandaloneSession()
                    }
                    resumableSessions={allSessions}
                    onResumeSession={(target) => {
                      if (target.project_id) {
                        const pid = target.project_id;
                        setSessionsByProject((prev) => {
                          const existing = prev[pid] ?? [];
                          if (existing.some((s) => s.id === target.id)) {
                            return prev;
                          }
                          return { ...prev, [pid]: [target, ...existing] };
                        });
                      } else {
                        setStandaloneSessions((prev) =>
                          prev.some((s) => s.id === target.id)
                            ? prev
                            : [target, ...prev],
                        );
                      }
                      openSession(target, "focus");
                    }}
                    initialQuote={btwDrafts[sess.id]?.quote ?? null}
                    initialParentContext={
                      btwDrafts[sess.id]?.parentContext
                        ? {
                            title:
                              btwDrafts[sess.id]?.parentTitle ?? "Parent chat",
                            context: btwDrafts[sess.id]!.parentContext!,
                          }
                        : null
                    }
                    onConsumeInitialDraft={() =>
                      setBtwDrafts((prev) => {
                        if (!prev[sess.id]) return prev;
                        const next = { ...prev };
                        delete next[sess.id];
                        return next;
                      })
                    }
                    onClose={() => closeSession(sess.id)}
                    onOpenAgents={() => openSettings("agents")}
                    onActivityChange={(status) =>
                      setSessionActivity((prev) => ({
                        ...prev,
                        [sess.id]: status,
                      }))
                    }
                  />
                </div>
              );
            };

            const colSeparator = (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize chat panes"
                title="Drag to resize (double-click to reset)"
                onMouseDown={startSplitColResize}
                onDoubleClick={() => setSplitColRatio(50)}
                className="w-1 cursor-col-resize bg-border hover:bg-primary/60 active:bg-primary transition-colors shrink-0"
              />
            );

            const rowSeparator = (
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize chat rows"
                title="Drag to resize (double-click to reset)"
                onMouseDown={startSplitRowResize}
                onDoubleClick={() => setSplitRowRatio(50)}
                className="h-1 cursor-row-resize bg-border hover:bg-primary/60 active:bg-primary transition-colors shrink-0"
              />
            );

            return (
              <div
                ref={tilesContainerRef}
                className={cn(
                  "h-full w-full flex flex-col min-h-0 min-w-0 bg-background",
                  layoutMode !== "single" &&
                    visibleSessions.length > 1 &&
                    "p-0.5",
                )}
              >
                {layoutMode === "single" || visibleSessions.length === 1 ? (
                  renderSessionPane(visibleSessions[0], undefined, "flex-1")
                ) : visibleSessions.length === 2 ? (
                  <div className="flex-1 flex min-h-0 min-w-0">
                    {renderSessionPane(
                      visibleSessions[0],
                      { width: `${splitColRatio}%` },
                      "shrink-0",
                    )}
                    {colSeparator}
                    {renderSessionPane(visibleSessions[1], undefined, "flex-1")}
                  </div>
                ) : (
                  <>
                    <div
                      style={{ height: `${splitRowRatio}%` }}
                      className="shrink-0 flex min-h-0 min-w-0"
                    >
                      {renderSessionPane(
                        visibleSessions[0],
                        { width: `${splitColRatio}%` },
                        "shrink-0",
                      )}
                      {colSeparator}
                      {renderSessionPane(
                        visibleSessions[1],
                        undefined,
                        "flex-1",
                      )}
                    </div>
                    {rowSeparator}
                    <div className="flex-1 flex min-h-0 min-w-0">
                      {visibleSessions.length >= 4 ? (
                        <>
                          {renderSessionPane(
                            visibleSessions[2],
                            { width: `${splitColRatio}%` },
                            "shrink-0",
                          )}
                          {colSeparator}
                          {renderSessionPane(
                            visibleSessions[3],
                            undefined,
                            "flex-1",
                          )}
                        </>
                      ) : (
                        renderSessionPane(
                          visibleSessions[2],
                          undefined,
                          "flex-1",
                        )
                      )}
                    </div>
                  </>
                )}
                {draggedTileId && tileDragCursor && (
                  <div
                    aria-hidden="true"
                    style={{
                      left: tileDragCursor.x + 12,
                      top: tileDragCursor.y + 12,
                    }}
                    className="fixed pointer-events-none z-50 px-3 py-1.5 rounded-lg bg-card/95 border border-blue-500/50 shadow-xl text-xs font-medium text-foreground flex items-center gap-1.5"
                  >
                    <GripVertical className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="truncate max-w-[180px]">
                      {openSessions.find((s) => s.id === draggedTileId)?.title ??
                        "Move tile"}
                    </span>
                  </div>
                )}
              </div>
            );
          })() : (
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
                <Button
                  variant="outline"
                  onClick={() => openSettings("agents")}
                >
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

      {showSettings && (
        <SettingsModal
          settings={settings}
          darkMode={darkMode}
          initialTab={settingsInitialTab}
          onAgentsChanged={() => {
            listAgentConnections()
              .then(setAgentConnections)
              .catch(() => {});
          }}
          onUpdateSettings={(patch) =>
            setSettings((prev) => ({ ...prev, ...patch }))
          }
          onResetSettings={() => setSettings({ ...DEFAULT_SETTINGS })}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onOpenMemoryExplorer={() => {
            setShowSettings(false);
            setShowMemory(true);
          }}
          availableUpdate={availableUpdate}
          isInstallingUpdate={isInstallingUpdate}
          updateProgress={updateProgress}
          updateError={updateError}
          onInstallUpdate={handleInstallUpdate}
          onUpdateFound={(info) => {
            setAvailableUpdate(info);
            setUpdateBannerDismissed(false);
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

      {showUsageReport && (
        <UsageReportModal
          onClose={() => setShowUsageReport(false)}
          onOpenSessionById={(sid) => {
            const target = allSessions.find((s) => s.id === sid);
            if (target) openSession(target, "focus");
          }}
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
            setBtwDrafts({});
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
          onOpenAgents={() => openSettings("agents")}
          onOpenBackends={() => setShowBackends(true)}
          onOpenMemory={() => setShowMemory(true)}
          onOpenMcpServers={() => setShowMcpServers(true)}
          onOpenSettings={() => openSettings("chat")}
          onClose={() => setShowPalette(false)}
        />
      )}
    </div>
  );
}

export default App;
