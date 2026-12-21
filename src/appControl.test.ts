import { describe, expect, it, vi } from "vitest";
import {
  APP_CONTROL_CHANGED_EVENT,
  APP_CONTROL_REQUEST_EVENT,
  AppControlActionError,
  createDefaultAppControlDispatcher,
  SessionControlRegistry,
  validateSafeWorkspacePath,
  type AppModalName,
  type AppShellControlContext,
  type SessionControlHandle,
} from "./appControl";
import { DEFAULT_SETTINGS, type AppSettings } from "./settings";
import type { Project, Session } from "./types";
import {
  DEFAULT_APPEARANCE,
  resolvePolarity,
  type AppearanceSettings,
  type CustomTheme,
} from "./themes";

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    id: "sess-1",
    project_id: "proj-1",
    title: "Main Chat",
    agent_connection_id: "agent-1",
    acp_session_id: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: "proj-1",
    name: "Helix",
    description: "",
    instructions: "",
    working_dir: "C:/dev/helix-acp",
    default_agent_connection_id: "agent-1",
    default_config_options: "{}",
    permission_policy: "ask",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function createMockShellContext() {
  let darkMode = true;
  let appearance: AppearanceSettings = { ...DEFAULT_APPEARANCE };
  let customThemes: CustomTheme[] = [];
  let sidebarOpen = true;
  let sidebarWidth = 288;
  let layoutMode: "single" | "split" | "grid" = "single";
  let splitColRatio = 50;
  let splitRowRatio = 50;
  let activeModal: AppModalName = "none";
  let lastSettingsTab: string | undefined;
  let selectedProjectId: string | null = "proj-1";
  let focusedSessionId: string | null = "sess-1";
  let settings: AppSettings = { ...DEFAULT_SETTINGS };

  const session1 = makeSession();
  const session2 = makeSession({ id: "sess-2", title: "Second Chat" });
  const projects = [makeProject()];
  let openSessions: Session[] = [session1];
  const allSessions: Session[] = [session1, session2];

  const sidePanelState = {
    sessionId: "sess-1",
    open: false,
    activeTab: "launcher" as const,
    openTabs: [] as Array<"files" | "changes" | "browser" | "console" | "log" | "subagents">,
    width: 420,
  };

  const sessionHandle: SessionControlHandle = {
    getSidePanelState: vi.fn(() => ({ ...sidePanelState, openTabs: [...sidePanelState.openTabs] })),
    setSidePanel: vi.fn((params) => {
      if (params.width !== undefined) sidePanelState.width = params.width;
      if (params.tab) {
        (sidePanelState as { activeTab: string }).activeTab = params.tab;
        if (params.tab !== "launcher" && !sidePanelState.openTabs.includes(params.tab)) {
          sidePanelState.openTabs.push(params.tab);
        }
        if (params.open === undefined && !params.toggle) {
          sidePanelState.open = true;
        }
      }
      if (params.closeTab) {
        sidePanelState.openTabs = sidePanelState.openTabs.filter((t) => t !== params.closeTab);
      }
      if (params.open !== undefined) sidePanelState.open = params.open;
      else if (params.toggle) sidePanelState.open = !sidePanelState.open;
      return { ...sidePanelState, openTabs: [...sidePanelState.openTabs] };
    }),
    openFile: vi.fn(({ path, startLine, endLine }) => ({
      sessionId: "sess-1",
      path,
      ...(startLine !== undefined ? { startLine } : {}),
      ...(endLine !== undefined ? { endLine } : {}),
    })),
    openDiff: vi.fn(({ path }) => ({
      sessionId: "sess-1",
      ...(path !== undefined ? { path } : {}),
    })),
    setTeamworkView: vi.fn(({ drawerOpen, drawerTab, canvasTab }) => ({
      sessionId: "sess-1",
      drawerOpen: drawerOpen ?? false,
      drawerTab: drawerTab ?? "board",
      canvasTab: canvasTab ?? "chat",
    })),
  };

  const registry = new SessionControlRegistry();
  registry.register("sess-1", sessionHandle);

  const ctx: AppShellControlContext = {
    getDarkMode: () => darkMode,
    getAppearance: () => appearance,
    getCustomThemes: () => customThemes,
    reloadCustomThemes: vi.fn(async () => customThemes),
    getSidebarOpen: () => sidebarOpen,
    getSidebarWidth: () => sidebarWidth,
    getLayoutMode: () => layoutMode,
    getSplitColRatio: () => splitColRatio,
    getSplitRowRatio: () => splitRowRatio,
    getActiveModal: () => activeModal,
    getSelectedProjectId: () => selectedProjectId,
    getFocusedSessionId: () => focusedSessionId,
    getOpenSessions: () => openSessions,
    getAllSessions: () => allSessions,
    getProjects: () => projects,
    getSettings: () => settings,
    getSessionHandle: (id) => registry.get(id),

    setDarkMode: vi.fn((d) => {
      darkMode = d;
    }),
    setAppearance: vi.fn((patch: Partial<AppearanceSettings>) => {
      appearance = { ...appearance, ...patch };
      darkMode = resolvePolarity(appearance) === "dark";
    }),
    setSidebarOpen: vi.fn((o) => {
      sidebarOpen = o;
    }),
    setSidebarWidth: vi.fn((w) => {
      sidebarWidth = w;
    }),
    setLayoutMode: vi.fn((m) => {
      layoutMode = m;
    }),
    setSplitColRatio: vi.fn((r) => {
      splitColRatio = r;
    }),
    setSplitRowRatio: vi.fn((r) => {
      splitRowRatio = r;
    }),
    openModal: vi.fn((modal, tab) => {
      activeModal = modal;
      lastSettingsTab = tab;
    }),
    updateSettings: vi.fn((patch) => {
      settings = { ...settings, ...patch };
      return settings;
    }),
    resetSettings: vi.fn((patch) => {
      settings = { ...DEFAULT_SETTINGS, ...patch };
      return settings;
    }),
    focusSession: vi.fn((sess) => {
      if (!openSessions.some((s) => s.id === sess.id)) {
        openSessions = [...openSessions, sess];
      }
      focusedSessionId = sess.id;
      selectedProjectId = sess.project_id;
    }),
    tileSession: vi.fn((sess) => {
      if (!openSessions.some((s) => s.id === sess.id)) {
        openSessions = [...openSessions, sess];
      }
      focusedSessionId = sess.id;
      layoutMode = "split";
    }),
    closeSession: vi.fn((id) => {
      openSessions = openSessions.filter((s) => s.id !== id);
      if (focusedSessionId === id) {
        focusedSessionId = openSessions[openSessions.length - 1]?.id ?? null;
      }
    }),
    selectProject: vi.fn((pid) => {
      selectedProjectId = pid;
      focusedSessionId = null;
    }),
    createQuickChat: vi.fn(async (title) => {
      const created = makeSession({
        id: "sess-quick",
        project_id: null,
        title: title ?? "Quick chat",
      });
      openSessions = [...openSessions, created];
      focusedSessionId = created.id;
      return created;
    }),
    createProjectSession: vi.fn(async (projectId, title) => {
      const created = makeSession({
        id: "sess-proj",
        project_id: projectId,
        title: title ?? "New chat",
      });
      openSessions = [...openSessions, created];
      focusedSessionId = created.id;
      return created;
    }),
    renameSession: vi.fn(async (sessionId, title) => {
      const target = allSessions.find((s) => s.id === sessionId)!;
      target.title = title;
      return { ...target };
    }),
  };

  return {
    ctx,
    sessionHandle,
    registry,
    getLastSettingsTab: () => lastSettingsTab,
    setCustomThemes: (themes: CustomTheme[]) => {
      customThemes = themes;
    },
  };
}

describe("appControl dispatcher & registry", () => {
  it("exports the expected event name and registers all 12 built-in tools", () => {
    expect(APP_CONTROL_REQUEST_EVENT).toBe("app-control-request");
    expect(APP_CONTROL_CHANGED_EVENT).toBe("app-control-changed");
    const dispatcher = createDefaultAppControlDispatcher();
    expect(dispatcher.listActions()).toEqual([
      "app_get_state",
      "app_set_theme",
      "app_set_sidebar",
      "app_set_layout",
      "app_set_side_panel",
      "app_open_file",
      "app_open_diff",
      "app_set_teamwork_view",
      "app_navigate",
      "app_open_modal",
      "app_get_settings",
      "app_update_settings",
    ]);
  });

  it("handles app_get_state and app_set_theme (light, dark, toggle, system)", async () => {
    const dispatcher = createDefaultAppControlDispatcher();
    const { ctx } = createMockShellContext();

    const stateRes = await dispatcher.execute(
      { requestId: "r1", sessionId: "sess-1", action: "app_get_state", params: {} },
      ctx,
    );
    expect(stateRes.ok).toBe(true);
    expect(stateRes.result).toMatchObject({
      theme: "dark",
      sidebarOpen: true,
      sidebarWidth: 288,
      layoutMode: "single",
      focusedSessionId: "sess-1",
      sidePanel: { sessionId: "sess-1", open: false, activeTab: "launcher" },
    });

    const lightRes = await dispatcher.execute(
      {
        requestId: "r2",
        sessionId: "sess-1",
        action: "app_set_theme",
        params: { theme: "light" },
      },
      ctx,
    );
    expect(lightRes).toEqual({
      ok: true,
      result: { theme: "light", requested: "light", colorMode: "light" },
      errorCode: null,
      errorMessage: null,
    });
    expect(ctx.getDarkMode()).toBe(false);

    const toggleRes = await dispatcher.execute(
      {
        requestId: "r3",
        sessionId: "sess-1",
        action: "app_set_theme",
        params: { theme: "toggle" },
      },
      ctx,
    );
    expect(toggleRes.ok).toBe(true);
    expect(toggleRes.result).toEqual({
      theme: "dark",
      requested: "toggle",
      colorMode: "dark",
    });

    const invalidRes = await dispatcher.execute(
      {
        requestId: "r4",
        sessionId: "sess-1",
        action: "app_set_theme",
        params: { theme: "sepia" },
      },
      ctx,
    );
    expect(invalidRes.ok).toBe(false);
    expect(invalidRes.errorCode).toBe("INVALID_PARAMS");
  });

  it("app_set_theme persists system mode and accepts preset/accent/font/radius params", async () => {
    const dispatcher = createDefaultAppControlDispatcher();
    const { ctx } = createMockShellContext();

    const systemRes = await dispatcher.execute(
      {
        requestId: "s1",
        sessionId: "sess-1",
        action: "app_set_theme",
        params: { theme: "system" },
      },
      ctx,
    );
    expect(systemRes.ok).toBe(true);
    expect(systemRes.result).toMatchObject({
      requested: "system",
      colorMode: "system",
    });
    expect(ctx.getAppearance().colorMode).toBe("system");

    const presetRes = await dispatcher.execute(
      {
        requestId: "s2",
        sessionId: "sess-1",
        action: "app_set_theme",
        params: {
          theme: "dark",
          preset: "tokyo-night",
          accentColor: "violet",
          fontSize: "comfortable",
          cornerRadius: "sharp",
        },
      },
      ctx,
    );
    expect(presetRes.ok).toBe(true);
    expect(presetRes.result).toMatchObject({
      theme: "dark",
      colorMode: "dark",
    });
    expect(ctx.getAppearance()).toMatchObject({
      darkPreset: "tokyo-night",
      accentColor: "violet",
      fontSize: "comfortable",
      cornerRadius: "sharp",
    });

    const lightPresetRes = await dispatcher.execute(
      {
        requestId: "s3",
        sessionId: "sess-1",
        action: "app_set_theme",
        params: { theme: "light", preset: "warm-alabaster" },
      },
      ctx,
    );
    expect(lightPresetRes.ok).toBe(true);
    expect(lightPresetRes.result).toMatchObject({
      theme: "light",
      colorMode: "light",
    });
    expect(ctx.getAppearance()).toMatchObject({
      lightPreset: "warm-alabaster",
    });

    for (const badParams of [
      { theme: "dark", preset: "gruvbox" },
      { theme: "dark", accentColor: "chartreuse" },
      { theme: "dark", fontSize: "huge" },
      { theme: "dark", cornerRadius: "pill" },
    ]) {
      const badRes = await dispatcher.execute(
        {
          requestId: "s4",
          sessionId: "sess-1",
          action: "app_set_theme",
          params: badParams,
        },
        ctx,
      );
      expect(badRes.ok).toBe(false);
      expect(badRes.errorCode).toBe("INVALID_PARAMS");
    }
  });

  it("app_set_theme applies customThemeId, reloads custom themes when missing, and validates IDs", async () => {
    const dispatcher = createDefaultAppControlDispatcher();
    const { ctx, setCustomThemes } = createMockShellContext();

    const darkCustom: CustomTheme = {
      id: "custom-midnight-neon",
      name: "Midnight Neon",
      polarity: "dark",
      basePresetId: "tron-grid",
      overrides: {},
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };
    const lightCustom: CustomTheme = {
      id: "custom-paper-mint",
      name: "Paper Mint",
      polarity: "light",
      basePresetId: "helix-paper",
      overrides: {},
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };

    setCustomThemes([darkCustom]);

    // Apply existing dark custom theme without specifying theme polarity
    const darkRes = await dispatcher.execute(
      {
        requestId: "ct-1",
        sessionId: "sess-1",
        action: "app_set_theme",
        params: { customThemeId: darkCustom.id },
      },
      ctx,
    );
    expect(darkRes.ok).toBe(true);
    expect(darkRes.result).toEqual({
      theme: "dark",
      requested: "dark",
      colorMode: "dark",
      customThemeId: darkCustom.id,
    });
    expect(ctx.getAppearance().darkPreset).toBe(darkCustom.id);
    expect(ctx.reloadCustomThemes).not.toHaveBeenCalled();

    // Apply a newly saved light custom theme that requires reloading from backend
    vi.mocked(ctx.reloadCustomThemes!).mockImplementationOnce(async () => {
      setCustomThemes([darkCustom, lightCustom]);
      return [darkCustom, lightCustom];
    });
    const lightRes = await dispatcher.execute(
      {
        requestId: "ct-2",
        sessionId: "sess-1",
        action: "app_set_theme",
        params: { customThemeId: lightCustom.id },
      },
      ctx,
    );
    expect(lightRes.ok).toBe(true);
    expect(lightRes.result).toEqual({
      theme: "light",
      requested: "light",
      colorMode: "light",
      customThemeId: lightCustom.id,
    });
    expect(ctx.reloadCustomThemes).toHaveBeenCalledTimes(1);
    expect(ctx.getAppearance()).toMatchObject({
      colorMode: "light",
      lightPreset: lightCustom.id,
    });

    // Invalid customThemeId format -> INVALID_PARAMS
    const badFormatRes = await dispatcher.execute(
      {
        requestId: "ct-3",
        sessionId: "sess-1",
        action: "app_set_theme",
        params: { customThemeId: "not-a-custom-id" },
      },
      ctx,
    );
    expect(badFormatRes.ok).toBe(false);
    expect(badFormatRes.errorCode).toBe("INVALID_PARAMS");

    // Non-existent customThemeId even after reload -> NOT_FOUND
    const missingRes = await dispatcher.execute(
      {
        requestId: "ct-4",
        sessionId: "sess-1",
        action: "app_set_theme",
        params: { customThemeId: "custom-does-not-exist" },
      },
      ctx,
    );
    expect(missingRes.ok).toBe(false);
    expect(missingRes.errorCode).toBe("NOT_FOUND");
  });

  it("handles app_set_sidebar and app_set_layout with range validation", async () => {
    const dispatcher = createDefaultAppControlDispatcher();
    const { ctx } = createMockShellContext();

    const sbRes = await dispatcher.execute(
      {
        requestId: "r1",
        sessionId: null,
        action: "app_set_sidebar",
        params: { open: false, width: 320 },
      },
      ctx,
    );
    expect(sbRes.ok).toBe(true);
    expect(sbRes.result).toEqual({ open: false, width: 320 });

    const badWidth = await dispatcher.execute(
      {
        requestId: "r2",
        sessionId: null,
        action: "app_set_sidebar",
        params: { width: 999 },
      },
      ctx,
    );
    expect(badWidth.ok).toBe(false);
    expect(badWidth.errorCode).toBe("INVALID_PARAMS");

    const layoutRes = await dispatcher.execute(
      {
        requestId: "r3",
        sessionId: null,
        action: "app_set_layout",
        params: { layoutMode: "split", splitColRatio: 60 },
      },
      ctx,
    );
    expect(layoutRes.ok).toBe(true);
    expect(layoutRes.result).toEqual({
      layoutMode: "split",
      splitColRatio: 60,
      splitRowRatio: 50,
    });

    const badRatio = await dispatcher.execute(
      {
        requestId: "r4",
        sessionId: null,
        action: "app_set_layout",
        params: { splitRowRatio: 95 },
      },
      ctx,
    );
    expect(badRatio.ok).toBe(false);
    expect(badRatio.errorCode).toBe("INVALID_PARAMS");
  });

  it("handles per-session actions (app_set_side_panel, app_open_file, app_open_diff, app_set_teamwork_view)", async () => {
    const dispatcher = createDefaultAppControlDispatcher();
    const { ctx, sessionHandle } = createMockShellContext();

    const spRes = await dispatcher.execute(
      {
        requestId: "r1",
        sessionId: "sess-1",
        action: "app_set_side_panel",
        params: { tab: "files", width: 520 },
      },
      ctx,
    );
    expect(spRes.ok).toBe(true);
    expect(spRes.result).toMatchObject({
      sessionId: "sess-1",
      open: true,
      activeTab: "files",
      width: 520,
    });

    const fileRes = await dispatcher.execute(
      {
        requestId: "r2",
        sessionId: "sess-1",
        action: "app_open_file",
        params: { path: "src/App.tsx", startLine: 10, endLine: 25 },
      },
      ctx,
    );
    expect(fileRes.ok).toBe(true);
    expect(fileRes.result).toEqual({
      sessionId: "sess-1",
      path: "src/App.tsx",
      startLine: 10,
      endLine: 25,
    });
    expect(sessionHandle.openFile).toHaveBeenCalledWith({
      path: "src/App.tsx",
      startLine: 10,
      endLine: 25,
    });

    const diffRes = await dispatcher.execute(
      {
        requestId: "r3",
        sessionId: "sess-1",
        action: "app_open_diff",
        params: { path: "src/settings.ts" },
      },
      ctx,
    );
    expect(diffRes.ok).toBe(true);
    expect(diffRes.result).toEqual({
      sessionId: "sess-1",
      path: "src/settings.ts",
    });

    const twRes = await dispatcher.execute(
      {
        requestId: "r4",
        sessionId: "sess-1",
        action: "app_set_teamwork_view",
        params: { drawerOpen: true, drawerTab: "workers", canvasTab: "dag" },
      },
      ctx,
    );
    expect(twRes.ok).toBe(true);
    expect(twRes.result).toEqual({
      sessionId: "sess-1",
      drawerOpen: true,
      drawerTab: "workers",
      canvasTab: "dag",
    });

    const missingSession = await dispatcher.execute(
      {
        requestId: "r5",
        sessionId: "sess-unknown",
        action: "app_open_file",
        params: { path: "src/App.tsx", sessionId: "sess-unknown" },
      },
      ctx,
    );
    expect(missingSession.ok).toBe(false);
    expect(missingSession.errorCode).toBe("NOT_FOUND");

    vi.mocked(sessionHandle.openFile).mockRejectedValueOnce(
      new AppControlActionError("NOT_FOUND", "File 'src/missing.ts' not found"),
    );
    const missingFile = await dispatcher.execute(
      {
        requestId: "r6",
        sessionId: "sess-1",
        action: "app_open_file",
        params: { path: "src/missing.ts" },
      },
      ctx,
    );
    expect(missingFile.ok).toBe(false);
    expect(missingFile.errorCode).toBe("NOT_FOUND");
    expect(missingFile.errorMessage).toContain("src/missing.ts");
  });

  it("blocks unsafe workspace file paths and invalid line ranges", async () => {
    expect(() => validateSafeWorkspacePath("../secret.txt")).toThrow(
      AppControlActionError,
    );
    expect(() => validateSafeWorkspacePath("\\\\server\\share\\file.txt")).toThrow(
      AppControlActionError,
    );
    expect(() => validateSafeWorkspacePath("file:///etc/passwd")).toThrow(
      AppControlActionError,
    );
    expect(() => validateSafeWorkspacePath("src/bad\0file.ts")).toThrow(
      AppControlActionError,
    );
    expect(validateSafeWorkspacePath("src/App.tsx")).toBe("src/App.tsx");

    const dispatcher = createDefaultAppControlDispatcher();
    const { ctx } = createMockShellContext();
    const badRange = await dispatcher.execute(
      {
        requestId: "r1",
        sessionId: "sess-1",
        action: "app_open_file",
        params: { path: "src/App.tsx", startLine: 20, endLine: 10 },
      },
      ctx,
    );
    expect(badRange.ok).toBe(false);
    expect(badRange.errorCode).toBe("INVALID_PARAMS");
  });

  it("handles app_navigate, app_open_modal, app_get_settings, and app_update_settings", async () => {
    const dispatcher = createDefaultAppControlDispatcher();
    const { ctx, getLastSettingsTab } = createMockShellContext();

    const navFocus = await dispatcher.execute(
      {
        requestId: "r1",
        sessionId: null,
        action: "app_navigate",
        params: { action: "focus_session", sessionId: "sess-2" },
      },
      ctx,
    );
    expect(navFocus.ok).toBe(true);
    expect(navFocus.result).toMatchObject({
      action: "focus_session",
      focusedSessionId: "sess-2",
    });

    const navRename = await dispatcher.execute(
      {
        requestId: "r2",
        sessionId: "sess-1",
        action: "app_navigate",
        params: { action: "rename_session", title: "Renamed Chat" },
      },
      ctx,
    );
    expect(navRename.ok).toBe(true);
    expect(navRename.result).toMatchObject({
      action: "rename_session",
      session: { id: "sess-1", title: "Renamed Chat" },
    });

    const modalRes = await dispatcher.execute(
      {
        requestId: "r3",
        sessionId: null,
        action: "app_open_modal",
        params: { modal: "settings", settingsTab: "chat" },
      },
      ctx,
    );
    expect(modalRes.ok).toBe(true);
    expect(getLastSettingsTab()).toBe("chat");

    const updateSettingsRes = await dispatcher.execute(
      {
        requestId: "r4",
        sessionId: null,
        action: "app_update_settings",
        params: { compactMessages: true, showThinking: false },
      },
      ctx,
    );
    expect(updateSettingsRes.ok).toBe(true);
    expect(updateSettingsRes.result).toEqual({
      settings: {
        ...DEFAULT_SETTINGS,
        compactMessages: true,
        showThinking: false,
      },
    });

    const forbiddenSetting = await dispatcher.execute(
      {
        requestId: "r5",
        sessionId: null,
        action: "app_update_settings",
        params: { appControlEnabled: true },
      },
      ctx,
    );
    expect(forbiddenSetting.ok).toBe(false);
    expect(forbiddenSetting.errorCode).toBe("INVALID_PARAMS");

    const resetWithOverrideRes = await dispatcher.execute(
      {
        requestId: "r6a",
        sessionId: null,
        action: "app_update_settings",
        params: { resetToDefaults: true, compactMessages: true },
      },
      ctx,
    );
    expect(resetWithOverrideRes.ok).toBe(true);
    expect(resetWithOverrideRes.result).toEqual({
      settings: {
        ...DEFAULT_SETTINGS,
        compactMessages: true,
      },
    });
    expect(ctx.resetSettings).toHaveBeenCalledWith({ compactMessages: true });

    const resetRes = await dispatcher.execute(
      {
        requestId: "r6",
        sessionId: null,
        action: "app_update_settings",
        params: { resetToDefaults: true },
      },
      ctx,
    );
    expect(resetRes.ok).toBe(true);
    expect(resetRes.result).toEqual({ settings: DEFAULT_SETTINGS });

    const getSettingsRes = await dispatcher.execute(
      {
        requestId: "r7",
        sessionId: null,
        action: "app_get_settings",
        params: {},
      },
      ctx,
    );
    expect(getSettingsRes.ok).toBe(true);
    expect(getSettingsRes.result).toEqual({
      theme: "dark",
      settings: DEFAULT_SETTINGS,
    });
  });

  it("returns UNKNOWN_TOOL for unsupported actions, supports extensibility, and isolates errors in handleEvent", async () => {
    const dispatcher = createDefaultAppControlDispatcher();
    const { ctx } = createMockShellContext();
    const respond = vi.fn().mockResolvedValue(undefined);

    const unknownRes = await dispatcher.handleEvent(
      {
        requestId: "req-unknown",
        sessionId: null,
        action: "app_delete_everything",
        params: {},
      },
      ctx,
      respond,
    );
    expect(unknownRes.ok).toBe(false);
    expect(unknownRes.errorCode).toBe("UNKNOWN_TOOL");
    expect(respond).toHaveBeenCalledWith(
      "req-unknown",
      false,
      null,
      "UNKNOWN_TOOL",
      expect.stringContaining("app_delete_everything"),
    );

    dispatcher.register("custom_boom", () => {
      throw new Error("boom");
    });
    expect(dispatcher.has("custom_boom")).toBe(true);

    const boomRes = await dispatcher.handleEvent(
      {
        requestId: "req-boom",
        sessionId: null,
        action: "custom_boom",
        params: {},
      },
      ctx,
      respond,
    );
    expect(boomRes.ok).toBe(false);
    expect(boomRes.errorCode).toBe("ACTION_FAILED");
    expect(boomRes.errorMessage).toBe("boom");
  });
});
