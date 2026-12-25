import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const portArgIdx = process.argv.indexOf("--port");
const PORT = Number(
  (portArgIdx !== -1 && process.argv[portArgIdx + 1]) ||
    process.env.QA_PORT ||
    4177,
);
const DIST_DIR = fileURLToPath(new URL("../dist", import.meta.url));
if (!fs.existsSync(path.join(DIST_DIR, "index.html"))) {
  console.error(
    `Missing built frontend at ${DIST_DIR}. Run \`npm run build\` before \`npm run qa:serve\`.`,
  );
  process.exit(1);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};

const nowIso = new Date().toISOString();

let uiSettings = {
  uiMode: "advanced",
  onboardingCompleted: false,
};

const projects = [
  {
    id: "proj-1",
    name: "helix-acp",
    description: "Helix ACP desktop & web harness",
    instructions: "",
    working_dir: "C:\\dev\\helix-acp",
    default_agent_connection_id: "agent-claude",
    default_config_options: "{}",
    permission_policy: "ask",
    lifecycle_status: "active",
    pinned: true,
    sort_order: 0,
    created_at: nowIso,
    updated_at: nowIso,
  },
  {
    id: "proj-2",
    name: "cloud-workers",
    description: "Distributed remote worker nodes",
    instructions: "",
    working_dir: "C:\\dev\\cloud-workers",
    default_agent_connection_id: "agent-claude",
    default_config_options: "{}",
    permission_policy: "ask",
    lifecycle_status: "active",
    pinned: false,
    sort_order: 1,
    created_at: nowIso,
    updated_at: nowIso,
  },
];

let agents = [
  {
    id: "agent-claude",
    name: "Claude Code",
    transport: "stdio",
    config: JSON.stringify({
      command: "npx",
      args: ["-y", "@agentclientprotocol/claude-agent-acp"],
      presetId: "claude-code",
    }),
    is_default: true,
    default_config_options: JSON.stringify({ model: "claude-sonnet-4-5" }),
    created_at: nowIso,
  },
];

const detectedAgents = [
  {
    presetId: "claude-code",
    label: "Claude Code",
    command: "npx",
    args: ["-y", "@agentclientprotocol/claude-agent-acp"],
    source: "binary",
    version: "1.0.34",
    alreadyConfigured: true,
    authHint: "Anthropic login or API key",
  },
  {
    presetId: "antigravity",
    label: "Antigravity",
    command: "agy",
    args: ["acp"],
    source: "binary",
    version: "0.9.2",
    alreadyConfigured: false,
    authHint: "Sign in with Google",
  },
  {
    presetId: "codex",
    label: "Codex",
    command: "npx",
    args: ["-y", "@agentclientprotocol/codex-acp"],
    source: "npx",
    version: "0.15.0",
    alreadyConfigured: false,
    authHint: "OpenAI login or API key",
  },
  {
    presetId: "opencode",
    label: "OpenCode",
    command: "opencode",
    args: ["acp"],
    source: "binary",
    version: null,
    alreadyConfigured: false,
    authHint: "Provider API key",
  },
];

let sessions = [
  {
    id: "cap-ws-active",
    project_id: null,
    title: "Workspace Captain",
    agent_connection_id: "agent-claude",
    acp_session_id: "acp-cap-1",
    session_kind: "captain",
    created_at: nowIso,
    updated_at: nowIso,
  },
  {
    id: "cap-ws-empty",
    project_id: null,
    title: "Workspace Captain",
    agent_connection_id: "agent-claude",
    acp_session_id: null,
    session_kind: "captain",
    created_at: nowIso,
    updated_at: nowIso,
  },
  {
    id: "cap-proj-empty",
    project_id: "proj-1",
    title: "Captain · helix-acp",
    agent_connection_id: "agent-claude",
    acp_session_id: null,
    session_kind: "captain",
    created_at: nowIso,
    updated_at: nowIso,
  },
  {
    id: "ws-1",
    project_id: "proj-1",
    title: "Review PR #59",
    agent_connection_id: "agent-claude",
    acp_session_id: "acp-ws-1",
    session_kind: "chat",
    parent_session_id: "cap-ws-active",
    worktree_branch: "fix/pr-59-review",
    created_at: nowIso,
    updated_at: nowIso,
  },
  {
    id: "ws-2",
    project_id: "proj-1",
    title: "Fix dark mode contrast",
    agent_connection_id: "agent-claude",
    acp_session_id: "acp-ws-2",
    session_kind: "chat",
    parent_session_id: "cap-ws-active",
    worktree_branch: "feat/contrast-polish",
    created_at: nowIso,
    updated_at: nowIso,
  },
  {
    id: "ws-3",
    project_id: "proj-2",
    title: "Migrate auth middleware",
    agent_connection_id: "agent-claude",
    acp_session_id: "acp-ws-3",
    session_kind: "chat",
    parent_session_id: "cap-ws-active",
    worktree_branch: "refactor/auth-v2",
    created_at: nowIso,
    updated_at: nowIso,
  },
];

const messagesBySession = {
  "cap-ws-active": [
    {
      id: "m1",
      session_id: "cap-ws-active",
      role: "user",
      content: "Review PR #59, polish dark mode contrast, and migrate auth middleware in parallel.",
      created_at: nowIso,
    },
    {
      id: "m2",
      session_id: "cap-ws-active",
      role: "assistant",
      content:
        "I've spun up **3 isolated workstreams** across `helix-acp` and `cloud-workers`:\n\n- **Review PR #59** — completed review on `fix/pr-59-review` (ready to approve).\n- **Fix dark mode contrast** — actively updating border tokens and running tests.\n- **Migrate auth middleware** — paused waiting for your approval to run `cargo test --workspace`.\n\nOpen the **Workstreams** drawer above to inspect or jump into any branch.",
      created_at: nowIso,
    },
  ],
  "cap-ws-empty": [],
  "cap-proj-empty": [],
  "ws-1": [
    {
      id: "w1-m1",
      session_id: "ws-1",
      role: "user",
      content: "Review PR #59 and summarize verdict.",
      created_at: nowIso,
    },
    {
      id: "w1-m2",
      session_id: "ws-1",
      role: "assistant",
      content:
        "## Verdict: **Ready to Approve** *(pending Frontend CI green)*\n\nCommit `b081573` cleans up the workstream drawer and passes all unit tests.",
      created_at: nowIso,
    },
  ],
  "ws-2": [
    {
      id: "w2-m1",
      session_id: "ws-2",
      role: "assistant",
      content: "Updating border tokens in `SessionView.tsx` and verifying contrast ratios.",
      created_at: nowIso,
    },
  ],
  "ws-3": [
    {
      id: "w3-m1",
      session_id: "ws-3",
      role: "assistant",
      content: "Refactored auth middleware. Waiting for approval to run `cargo test --workspace`.",
      created_at: nowIso,
    },
  ],
};

const workstreamsByCaptain = {
  "cap-ws-active": [
    {
      sessionId: "ws-1",
      title: "Review PR #59",
      projectId: "proj-1",
      projectName: "helix-acp",
      agentConnectionId: "agent-claude",
      worktreePath: "C:\\dev\\helix-acp\\.worktrees\\pr-59",
      worktreeBranch: "fix/pr-59-review",
      isRunning: false,
      hasPendingPermission: false,
      hasPendingQuestion: false,
      lastMessagePreview:
        "## Verdict: **Ready to Approve** *(pending Frontend CI green)* Commit `b081573` cleans up the [workstream drawer](https://example.com) and passes all checks.",
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      sessionId: "ws-2",
      title: "Fix dark mode contrast",
      projectId: "proj-1",
      projectName: "helix-acp",
      agentConnectionId: "agent-claude",
      worktreePath: "C:\\dev\\helix-acp\\.worktrees\\contrast",
      worktreeBranch: "feat/contrast-polish",
      isRunning: true,
      hasPendingPermission: false,
      hasPendingQuestion: false,
      lastMessagePreview:
        "### Progress\n- Updated **border tokens** in `SessionView.tsx`\n- Running *Vitest* suite now...",
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      sessionId: "ws-3",
      title: "Migrate auth middleware",
      projectId: "proj-2",
      projectName: "cloud-workers",
      agentConnectionId: "agent-claude",
      worktreePath: "C:\\dev\\cloud-workers\\.worktrees\\auth-v2",
      worktreeBranch: "refactor/auth-v2",
      isRunning: false,
      hasPendingPermission: true,
      hasPendingQuestion: false,
      lastMessagePreview:
        "Waiting for approval to run `cargo test --workspace` before pushing.",
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ],
};

const pendingPermissions = [
  {
    requestId: "perm-1",
    sessionId: "ws-3",
    toolCallId: "tc-1",
    title: "Run cargo test --workspace",
    kind: "execute",
    rawInput: { command: "cargo test --workspace" },
    options: [
      { optionId: "allow_once", name: "Allow Once", kind: "allow_once" },
      { optionId: "reject_once", name: "Deny", kind: "reject_once" },
    ],
    createdAt: nowIso,
  },
];

function handleRpc(cmd, args) {
  switch (cmd) {
    case "get_ui_preferences":
      return {
        settings: uiSettings,
        hasSavedSettings: true,
        appearance: {
          mode: "dark",
          darkPreset: "helix-dark",
          lightPreset: "helix-light",
          accent: "default",
          customAccentHex: null,
          fontFamily: "system",
          codeFontFamily: "system",
          fontSize: "medium",
          density: "comfortable",
        },
        hasSavedAppearance: false,
        customThemes: [],
        hasSavedCustomThemes: false,
        pinnedSessionIds: [],
        hasSavedPinnedSessions: false,
      };
    case "get_ui_settings":
      return uiSettings;
    case "update_ui_settings":
    case "save_ui_settings":
    case "save_ui_preferences":
    case "set_ui_preferences":
      uiSettings = { ...uiSettings, ...(args?.settings ?? args?.preferences ?? args ?? {}) };
      return uiSettings;
    case "list_projects":
      return projects;
    case "get_project":
      return projects.find((p) => p.id === args?.id) ?? projects[0];
    case "create_project": {
      const p = {
        id: `proj-${Date.now()}`,
        name: args?.name || "new-project",
        description: args?.description || "",
        instructions: "",
        working_dir: args?.workingDir || "C:\\dev\\new-project",
        default_agent_connection_id: args?.defaultAgentConnectionId ?? "agent-claude",
        default_config_options: "{}",
        permission_policy: "ask",
        lifecycle_status: "active",
        pinned: false,
        sort_order: projects.length,
        created_at: nowIso,
        updated_at: nowIso,
      };
      projects.push(p);
      return p;
    }
    case "list_agent_connections":
      return agents;
    case "detect_installed_agents":
      return detectedAgents;
    case "bulk_create_agent_connections": {
      const created = [];
      for (const a of args?.agents ?? []) {
        const next = {
          id: `agent-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
          name: a.name,
          transport: a.transport || "stdio",
          config: a.config || "{}",
          is_default: Boolean(a.isDefault),
          default_config_options: "{}",
          created_at: nowIso,
        };
        agents.push(next);
        created.push(next);
      }
      return created;
    }
    case "set_default_agent_connection": {
      agents = agents.map((a) => ({ ...a, is_default: a.id === args?.id }));
      return agents.find((a) => a.id === args?.id) ?? agents[0];
    }
    case "update_agent_connection": {
      agents = agents.map((a) =>
        a.id === args?.id
          ? {
              ...a,
              default_config_options:
                args?.defaultConfigOptions ?? a.default_config_options,
            }
          : a,
      );
      return agents.find((a) => a.id === args?.id) ?? agents[0];
    }
    case "probe_agent_config_options":
      return [
        {
          id: "model",
          name: "Model",
          category: "model",
          type: "select",
          currentValue: "claude-sonnet-4-5",
          options: [
            { value: "claude-sonnet-4-5", name: "Claude Sonnet 4.5" },
            { value: "claude-opus-4-1", name: "Claude Opus 4.1" },
            { value: "gemini-2.5-pro", name: "Gemini 2.5 Pro" },
            { value: "gpt-5-codex", name: "GPT-5 Codex" },
          ],
        },
      ];
    case "list_sessions_for_project":
      return sessions.filter((s) => s.project_id === args?.projectId);
    case "list_standalone_sessions":
      return sessions.filter((s) => s.project_id === null);
    case "get_session":
      return sessions.find((s) => s.id === args?.id) ?? null;
    case "create_session": {
      const s = {
        id: `sess-${Date.now()}`,
        project_id: args?.projectId ?? null,
        title: args?.title || "Workspace Captain",
        agent_connection_id: args?.agentConnectionId ?? "agent-claude",
        acp_session_id: null,
        session_kind: args?.sessionKind ?? "chat",
        created_at: nowIso,
        updated_at: nowIso,
      };
      sessions.unshift(s);
      messagesBySession[s.id] = [];
      return s;
    }
    case "list_messages":
    case "list_messages_for_session":
      return messagesBySession[args?.sessionId] ?? [];
    case "connect_acp_session":
      return [
        {
          id: "model",
          name: "Model",
          category: "model",
          type: "select",
          currentValue: "claude-sonnet-4-5",
          options: [
            { value: "claude-sonnet-4-5", name: "Claude Sonnet 4.5" },
            { value: "claude-opus-4-1", name: "Claude Opus 4.1" },
          ],
        },
      ];
    case "list_action_needed_items":
      return [
        {
          id: "act-1",
          kind: "permission",
          sessionId: "ws-3",
          sessionTitle: "Migrate auth middleware",
          projectId: "proj-2",
          projectName: "cloud-workers",
          title: "Run cargo test --workspace",
          summary: "Waiting for approval to execute cargo test --workspace",
          requestId: "perm-1",
          createdAt: nowIso,
        },
      ];
    case "get_project_activity_rollup":
      return [];
    case "get_global_task_queue_state":
      return { paused: false, activeCount: 0, queuedCount: 0 };
    case "session_supports_images":
      return true;
    case "get_session_git_branch":
      return args?.sessionId === "ws-1"
        ? "fix/pr-59-review"
        : args?.sessionId === "ws-2"
          ? "feat/contrast-polish"
          : "main";
    case "browser_get_state":
      return { open: false, visible: false, url: null };
    case "check_session_agent_auth":
      return { authenticated: true, needsAuth: false };
    case "list_captain_workstreams":
      return workstreamsByCaptain[args?.sessionId] ?? [];
    case "forget_memory":
      return null;
    case "rollover_captain_session": {
      const fromSess = sessions.find((s) => s.id === args?.fromSessionId);
      const newId = `cap-rollover-${Date.now()}`;
      const newSession = {
        id: newId,
        project_id: fromSess?.project_id ?? null,
        title: args?.newTitle || "Workspace Captain 2",
        agent_connection_id: fromSess?.agent_connection_id ?? "agent-claude",
        acp_session_id: null,
        session_kind: "captain",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      sessions.unshift(newSession);
      workstreamsByCaptain[newId] = (
        workstreamsByCaptain[args?.fromSessionId] ?? []
      ).filter((w) => w.isRunning || w.hasPendingPermission || w.hasPendingQuestion);
      return {
        session: newSession,
        reparentedWorkstreamIds: workstreamsByCaptain[newId].map((w) => w.sessionId),
        savedMemories: [
          {
            sessionId: newId,
            memoryId: "mem-qa-1",
            content: "Prefer slide-overs in Simple Mode instead of tabs",
            scope: { scope: "global" },
            source: "auto-flush",
            createdAt: new Date().toISOString(),
          },
          {
            sessionId: newId,
            memoryId: "mem-qa-2",
            content: "Always use SearchableConfigSelect instead of native select",
            scope: { scope: "global" },
            source: "auto-flush",
            createdAt: new Date().toISOString(),
          },
        ],
      };
    }
    case "get_captain_live_state":
      return {
        sessionId: args?.sessionId,
        state: "idle",
        summary: "3 active workstreams",
        activeChildCount: args?.sessionId === "cap-ws-active" ? 3 : 0,
        activeTurnKind: null,
        consecutiveWakeups: 0,
        loopGuardPaused: false,
        recentTraces: [],
        updatedAt: nowIso,
      };
    case "get_session_live_state":
      return {
        sessionId: args?.sessionId,
        isRunning: args?.sessionId === "ws-2",
        startedAtMs: args?.sessionId === "ws-2" ? Date.now() - 45000 : 0,
        streamingText: "",
        streamingThought: "",
        toolCalls: [],
        plan: [],
        subagents: [],
        compactions: [],
        pendingPermissions: pendingPermissions.filter(
          (p) => p.sessionId === args?.sessionId,
        ),
        consoleEntries: [],
        acpLogs: [],
      };
    case "get_session_stats":
      return args?.sessionId === "cap-ws-active"
        ? {
            sessionId: "cap-ws-active",
            turnCount: 20,
            stepCount: 123,
            totalTokens: 6600000,
            inputTokens: 4800000,
            outputTokens: 1800000,
            cacheReadTokens: 4800000,
            cacheHitRate: 1.0,
            estimatedCostUsd: 0.42,
          }
        : {
            sessionId: args?.sessionId,
            turnCount: 0,
            stepCount: 0,
            totalTokens: 0,
            inputTokens: 0,
            outputTokens: 0,
            cacheReadTokens: 0,
            cacheHitRate: 0,
            estimatedCostUsd: 0,
          };
    case "list_active_sessions":
      return {
        promptSessionIds: ["ws-2"],
        teamworkSessionIds: [],
        taskSessionIds: [],
        pendingPermissionSessionIds: ["ws-3"],
      };
    case "read_swarm_members":
      return [];
    case "list_pending_permissions":
      return pendingPermissions;
    case "list_pending_questions":
      return [];
    case "list_inbox_items":
    case "get_inbox_summary":
      return [];
    case "list_remote_directory":
      return {
        path: args?.path || "C:\\dev",
        parent: "C:\\",
        entries: [
          { name: "helix-acp", path: "C:\\dev\\helix-acp", isDir: true },
          { name: "cloud-workers", path: "C:\\dev\\cloud-workers", isDir: true },
          { name: "docs-site", path: "C:\\dev\\docs-site", isDir: true },
        ],
      };
    case "list_skills_for_project":
    case "list_agent_skills":
    case "list_mcp_servers":
    case "list_worker_nodes":
    case "list_secrets":
    case "list_permission_rules":
    case "list_tasks":
    case "list_project_tasks":
    case "list_teamwork_runs":
    case "list_session_worktrees":
    case "get_pending_messages":
    case "get_session_git_diff":
    case "list_git_branches":
    case "list_pull_requests":
    case "list_issues":
    case "list_notifications":
    case "list_scheduled_tasks":
    case "list_custom_themes":
    case "list_provider_quotas":
      return [];
    case "get_git_status":
      return { branch: "main", dirty: false, ahead: 0, behind: 0, changedFiles: 0 };
    case "get_app_info":
    case "get_host_info":
      return { os: process.platform === "win32" ? "windows" : process.platform, version: "0.1.104", homeDir: os.homedir() };
    case "get_agent_skills_catalog_injection_enabled":
      return false;
    default:
      console.log("UNHANDLED_RPC:", cmd);
      if (cmd.startsWith("list_") || cmd.includes("_list")) return [];
      return null;
  }
}

const BOOTSTRAP_SCRIPT = `<script>
(function() {
  try {
    if (!localStorage.getItem("helix_active_backend")) {
      var backend = {
        id: "qa-local-mock",
        name: "QA Mock Server",
        url: "http://127.0.0.1:${PORT}",
        token: "qa-token",
        os: "windows",
        version: "0.1.104"
      };
      localStorage.setItem("helix_remote_backends", JSON.stringify([backend]));
      localStorage.setItem("helix_active_backend", backend.id);
    }
  } catch (e) {}
})();
</script>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);

  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (url.pathname === "/api/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, os: "windows", version: "0.1.104" }));
    return;
  }

  if (url.pathname.startsWith("/api/rpc/")) {
    const cmd = decodeURIComponent(url.pathname.slice("/api/rpc/".length));
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      let args = {};
      try {
        args = body ? JSON.parse(body) : {};
      } catch {}
      const result = handleRpc(cmd, args);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result === undefined ? null : result));
    });
    return;
  }

  let relPath = url.pathname === "/" ? "/index.html" : url.pathname;
  let filePath = path.join(DIST_DIR, relPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, "index.html");
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME[ext] || "application/octet-stream";
  let content = fs.readFileSync(filePath);
  if (filePath.endsWith("index.html")) {
    const html = content.toString("utf-8").replace("</head>", `${BOOTSTRAP_SCRIPT}</head>`);
    res.writeHead(200, { "Content-Type": mime });
    res.end(html);
    return;
  }
  res.writeHead(200, { "Content-Type": mime });
  res.end(content);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`QA_SERVER_READY http://127.0.0.1:${PORT}`);
});
