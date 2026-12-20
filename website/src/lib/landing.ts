import landingRaw from '../../content/landing.md?raw';

export const REPO_URL = 'https://github.com/toolsmith-dev/helix';
export const RELEASES_URL = 'https://github.com/toolsmith-dev/helix/releases/latest';
export const SITE_TITLE = 'Helix: One Unified Workspace for Every Coding Agent';
export const SITE_DESCRIPTION =
  'Connect Claude Code, Codex, Antigravity, Devin Cloud, Hermes, Gemini CLI, Jcode, and any ACP coding agent in one local-first workspace. Orchestrate multi-model Agent Teamwork and reconnect from anywhere.';

export type WhyHelixIconKey = 'terminal' | 'cpu' | 'wifi-off';

export type CapabilityIconKey =
  | 'folder-kanban'
  | 'git-branch'
  | 'database'
  | 'plug'
  | 'globe'
  | 'shield-check'
  | 'activity'
  | 'monitor';

export interface WhyHelixItem {
  title: string;
  description: string;
  icon: WhyHelixIconKey;
}

export interface PillarItem {
  id: string;
  badge: string;
  title: string;
  intro: string;
  bullets: { label: string; text: string }[];
  videoFilename: string;
  posterFilename: string;
  docSlug: string;
  guideLabel: string;
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface CapabilityRow {
  capability: string;
  description: string;
  icon: CapabilityIconKey;
}

export const HERO_DATA = {
  eyebrow: 'Local-First Desktop & Headless ACP Harness',
  headline: 'One workspace for every AI coding agent.',
  subheadline:
    'Connect Claude Code, Codex, Antigravity, Devin Cloud, Hermes, Gemini CLI, Jcode, and any ACP agent in one local-first workspace. Orchestrate multi-model Agent Teamwork and reconnect from any browser or phone.',
  primaryCta: { label: 'Get Started', slug: 'getting-started' },
  secondaryCta: { label: 'Watch Demos', href: '#demos' },
  tertiaryCta: { label: 'Star on GitHub', href: REPO_URL },
  videoFilename: 'helix-promo.mp4',
  posterFilename: 'helix-promo-poster.png',
  caption:
    'Watch the Helix launch promo: unified ACP agents, offline Parakeet v3 voice dictation, Tron Grid & AI custom themes, and multi-model Agent Teamwork.',
};

export const ACP_AGENTS = [
  'Antigravity',
  'Claude Code',
  'Codex',
  'Devin Cloud',
  'Devin CLI',
  'Hermes',
  'OpenCode',
  'Jcode',
  'Gemini CLI',
  'Oh My Pi (OMP)',
  'DeepSeek Harness',
  '+ Custom ACP',
];

export const WHY_HELIX_ITEMS: WhyHelixItem[] = [
  {
    title: 'Fragmented Interfaces & Context Loss',
    description:
      'One agent lives in a CLI, another in an IDE fork, another behind SSH, forcing you to re-configure MCP servers, memory, and copy-paste context across every handoff.',
    icon: 'terminal',
  },
  {
    title: 'Single-Model Bottlenecks',
    description:
      'Forcing one model to plan, implement, test, and review means either overpaying for frontier reasoning on routine edits or shipping missed edge cases.',
    icon: 'cpu',
  },
  {
    title: 'Fragile, Machine-Tethered Sessions',
    description:
      'Close a laptop lid or drop SSH and long-running refactors vanish, leaving you to reconstruct state and restart work from scratch.',
    icon: 'wifi-off',
  },
];

export const SOLUTION_PILLARS: PillarItem[] = [
  {
    id: 'unified-harness',
    badge: '01 / UNIFIED HARNESS',
    title: 'One Unified Multi-Harness Interface',
    intro:
      'Connect any ACP-compatible agent under Settings → ACP Agents and work across all of them in a single, consistent UI.',
    bullets: [
      {
        label: 'Five ACP Transports',
        text: 'Run agents over `stdio`, `http`, `websocket`, `hermes-gateway`, or `devin-cloud` (HTTP/REST v3 + ACP v2), local, remote, or cloud.',
      },
      {
        label: '14 Built-in Presets & Auto-Detect',
        text: 'Auto-detect installed agents in one click, authenticate in-app, or supply custom JSON configs with live connection tests.',
      },
      {
        label: 'Live Session Controls & Context Transfer',
        text: 'Switch agents mid-session with automatic context handoff, change `/model` and `/effort` on the fly, or resume sessions with `/resume`.',
      },
      {
        label: 'Rich Chat, Skills & Tiled Layouts',
        text: 'Stream Thinking blocks, tool cards, live `plan` checklists, `$` ACP Skills, `!` macros, `/btw` side questions, and pop-out windows.',
      },
    ],
    videoFilename: 'demo-unified-harness.mp4',
    posterFilename: 'demo-unified-harness-poster.png',
    docSlug: 'acp-agents',
    guideLabel: 'ACP Agents',
  },
  {
    id: 'agent-teamwork',
    badge: '02 / AGENT TEAMWORK',
    title: 'Multi-Model Agent Teamwork',
    intro:
      'Stop forcing one model to do everything. Enable Teamwork in the composer (or run `/team [goal]`) to orchestrate specialized roles in parallel.',
    bullets: [
      {
        label: 'Auto Team & Role-Based Routing',
        text: 'Start instantly with single-pass Auto Team role & plan generation, or route Planner, Implementer, Tester, and Reviewer roles to distinct ACP agents, models, and saved presets.',
      },
      {
        label: 'Visual Execution Graph (DAG)',
        text: 'Inspect the redesigned Execution Graph with stage lanes, live task cards, `completed` / `needs_rework` / `failed` loops, and crash-resilient Resume UI.',
      },
      {
        label: 'Worktree Isolation & Distributed Workers',
        text: 'Run parallel workers in isolated git worktrees locally, or pin roles to remote Linux, macOS, and Docker worker nodes over SSH or Remote Helix.',
      },
    ],
    videoFilename: 'demo-agent-teamwork.mp4',
    posterFilename: 'demo-agent-teamwork-poster.png',
    docSlug: 'agent-teamwork',
    guideLabel: 'Agent Teamwork',
  },
  {
    id: 'remote-headless',
    badge: '03 / HEADLESS & PWA',
    title: 'Remote Headless Server & Mobile PWA',
    intro:
      'Start a job at your desk, close your laptop, and check in from your phone or another browser without losing a single token.',
    bullets: [
      {
        label: 'Embedded or Standalone Server',
        text: 'Enable Remote Access in the desktop app or deploy `helix-server` on Linux, macOS, or Windows (`--host`, `--port`, `--db`, `--static-dir`).',
      },
      {
        label: 'One-Click & QR Pairing',
        text: 'Pair browsers and phones via `/?pair=<CODE>` or QR code with revocable device-scoped Bearer tokens.',
      },
      {
        label: 'Disconnect-Resilient Reconnect',
        text: 'Runs persist to SQLite on the server; reopen your browser or phone to hydrate live streams, Thinking blocks, plans, and pending approvals.',
      },
      {
        label: 'Installable Mobile PWA',
        text: 'Add Helix to your phone or tablet home screen with a responsive sticky header and compact mobile composer.',
      },
    ],
    videoFilename: 'demo-remote-headless.mp4',
    posterFilename: 'demo-remote-headless-poster.png',
    docSlug: 'remote-headless-pwa',
    guideLabel: 'Remote & PWA',
  },
];

export const CAPABILITIES: CapabilityRow[] = [
  {
    capability: 'Projects, Skills & Macros',
    description:
      'Per-project working_dir, custom instructions, $ ACP Agent Skills, global !macros, /link & /pr commands, and Quick Chats.',
    icon: 'folder-kanban',
  },
  {
    capability: 'Git Worktrees & Source Control',
    description:
      'Per-session git worktrees, Changes diff review, and GitHub / Azure DevOps PRs, Issues & helix-source-control MCP.',
    icon: 'git-branch',
  },
  {
    capability: 'Remote Workers & Multi-OS Fleet',
    description:
      'Dispatch builds & tests to SSH tunnels, Remote Helix servers, or Docker/Podman containers with zero-config git bundle sync.',
    icon: 'monitor',
  },
  {
    capability: 'Cross-Session Memory',
    description:
      'Local SQLite (built-in) or Hindsight (shared across Remote Workers) with MCP, auto-recall, and Memory Explorer.',
    icon: 'database',
  },
  {
    capability: 'MCP Servers & Runtime Secrets',
    description:
      'Global, project, and session MCP servers (stdio / http) plus encrypted Secrets vault with opt-in agent runtime access.',
    icon: 'plug',
  },
  {
    capability: 'Integrated Browser (CDP)',
    description:
      'CDP-powered Integrated Browser with /browse, headless viewport streaming, and browser_manual_login for OAuth/2FA.',
    icon: 'globe',
  },
  {
    capability: 'Local Voice & Custom Themes',
    description:
      'Offline Parakeet v3 voice dictation, Tron Grid default theme, glassmorphism, custom user themes, and AI Theme Designer.',
    icon: 'shield-check',
  },
  {
    capability: 'Pop-Out Windows, Stats & Storage',
    description:
      'Pop-out detached chat windows, TPS/TTFT/context Usage Reports, DB storage auto-retention, and GitHub Releases auto-updater.',
    icon: 'activity',
  },
];

export type InstallMode = 'server' | 'desktop';
export type InstallOs = 'macos' | 'linux' | 'windows';

export interface InstallCommandEntry {
  shellLabel: string;
  prompt: string;
  command: string;
  noAutoUpdateCommand?: string;
  note: string;
}

export const INSTALL_COMMANDS: Record<InstallMode, Record<InstallOs, InstallCommandEntry>> = {
  server: {
    linux: {
      shellLabel: 'helix-server · Linux (systemd)',
      prompt: '$ ',
      command: 'curl -fsSL https://toolsmith-dev.github.io/helix/install.sh | bash',
      noAutoUpdateCommand:
        'curl -fsSL https://toolsmith-dev.github.io/helix/install.sh | bash -s -- --no-auto-update',
      note: 'Installs helix-server + web UI, enables a systemd autostart service, and enables idle-only auto-updates by default. Run `helix-server service logs` for your pairing URL and QR code.',
    },
    macos: {
      shellLabel: 'helix-server · macOS (launchd)',
      prompt: '$ ',
      command: 'curl -fsSL https://toolsmith-dev.github.io/helix/install.sh | bash',
      noAutoUpdateCommand:
        'curl -fsSL https://toolsmith-dev.github.io/helix/install.sh | bash -s -- --no-auto-update',
      note: 'Installs helix-server + web UI (Apple Silicon or Intel), enables a launchd autostart agent, and enables idle-only auto-updates by default. Run `helix-server service logs` for your pairing URL and QR code.',
    },
    windows: {
      shellLabel: 'helix-server · Windows (PowerShell)',
      prompt: 'PS> ',
      command: 'irm https://toolsmith-dev.github.io/helix/install.ps1 | iex',
      noAutoUpdateCommand:
        '& ([scriptblock]::Create((irm https://toolsmith-dev.github.io/helix/install.ps1))) -NoAutoUpdate',
      note: 'Installs helix-server + web UI to %LOCALAPPDATA%\\helix-server, adds it to PATH, configures a Windows autostart task, and enables idle-only auto-updates by default.',
    },
  },
  desktop: {
    macos: {
      shellLabel: 'Helix Desktop · macOS',
      prompt: '$ ',
      command:
        'curl -fsSL https://toolsmith-dev.github.io/helix/install.sh | bash -s -- --desktop',
      note: 'Downloads the latest macOS .dmg (Apple Silicon or Intel), installs Helix.app to /Applications, and launches it. Future releases auto-update in-app.',
    },
    linux: {
      shellLabel: 'Helix Desktop · Linux',
      prompt: '$ ',
      command:
        'curl -fsSL https://toolsmith-dev.github.io/helix/install.sh | bash -s -- --desktop',
      note: 'Automatically installs the latest .deb (Debian/Ubuntu), .rpm (Fedora/RHEL), or .AppImage from GitHub Releases.',
    },
    windows: {
      shellLabel: 'Helix Desktop · Windows (PowerShell)',
      prompt: 'PS> ',
      command:
        '& ([scriptblock]::Create((irm https://toolsmith-dev.github.io/helix/install.ps1))) -Desktop',
      note: 'Downloads and launches the latest Windows x64 installer from GitHub Releases. Future releases auto-update in-app.',
    },
  },
};

export const QUICKSTART_SERVER_CMD = INSTALL_COMMANDS.server.linux.command;

export const QUICKSTART_DESKTOP_STEPS = [
  {
    step: '01',
    title: 'Download for macOS, Linux, or Windows',
    detail:
      'Grab the latest `.dmg` (Apple Silicon / Intel), `.deb` / `.AppImage` / `.rpm`, or `.exe` / `.msi` installer from GitHub Releases.',
  },
  {
    step: '02',
    title: 'Connect Your ACP Agents',
    detail: 'Pick from 14 built-in presets (or Auto-Detect installed agents) under Settings → ACP Agents and verify in one click.',
  },
  {
    step: '03',
    title: 'Auto-Updates & Remote Access',
    detail: 'Existing installs update automatically; toggle Remote Access anytime to pair your phone.',
  },
];

export const FAQS: FaqItem[] = [
  {
    question: 'Which AI coding agents work with Helix?',
    answer:
      'Any agent that speaks the Agent Client Protocol (ACP) over `stdio`, `http`, `websocket`, `hermes-gateway`, or `devin-cloud` (Devin Cloud HTTP/REST v3 + ACP v2). Helix includes 14 built-in presets: Antigravity, Claude Code, Codex, Hermes (Local, Remote HTTP Gateway, Remote SSH), OpenCode, Oh My Pi (OMP), Jcode, Devin Cloud, Devin CLI, Devin Desktop, Gemini CLI, and DeepSeek Harness.',
  },
  {
    question: 'Can I mix different models, agents, and remote machines inside Agent Teamwork?',
    answer:
      'Yes. By default, Auto Team generates a role roster and plan in a single pass, or you can customize Teamwork Setup so each role (Planner, Implementer, Tester, Reviewer, or custom roles) targets a different ACP agent, model, reasoning effort, and even a pinned Remote Worker node (SSH, Remote Helix, or Docker).',
  },
  {
    question: 'What happens if I close my browser, laptop, or restart during a long run?',
    answer:
      'When connected to `helix-server` (or the desktop app’s embedded remote server), prompts and Agent Teamwork runs keep executing on the server and persist to SQLite. Reconnecting automatically hydrates live output, tool calls, plans, and pending approvals, and Teamwork includes crash/restart reconciliation with an idempotent Resume UI.',
  },
  {
    question: 'Does Helix require a cloud account?',
    answer:
      'No. Helix is local-first. Your projects, sessions, SQLite database, encrypted secrets vault, offline voice dictation, and local memory stay on your machine or your own headless server.',
  },
  {
    question: 'Which memory backend should I use: SQLite or Hindsight?',
    answer:
      'By default, Helix uses Local SQLite for zero-setup cross-session memory on a single machine. If you use Remote Workers across multiple machines and want your local Helix instance and remote workers to share memory, switch to Hindsight under Settings → Memory and point each machine to the same Hindsight server and memory bank.',
  },
];

// Keep raw import referenced so Vite tracks content changes during HMR
export const LANDING_SOURCE_BYTES = landingRaw.length;
