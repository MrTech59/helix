import landingRaw from '../../content/landing.md?raw';

export const REPO_URL = 'https://github.com/jodendaal/helix-acp-harness';
export const RELEASES_URL = 'https://github.com/jodendaal/helix-acp-harness/releases/latest';
export const SITE_TITLE = 'Helix — One Unified Harness for Every ACP Coding Agent';
export const SITE_DESCRIPTION =
  'Stop juggling incompatible AI coding tools. Orchestrate every ACP agent, run multi-model Agent Teamwork, and reconnect from anywhere with Helix.';

export interface PillarItem {
  id: string;
  badge: string;
  title: string;
  intro: string;
  bullets: { label: string; text: string }[];
  videoFilename: string;
  posterFilename: string;
  docSlug: string;
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface CapabilityRow {
  capability: string;
  description: string;
}

export const HERO_DATA = {
  eyebrow: 'Local-First Desktop & Headless ACP Agent Harness',
  headline: 'One Workspace for Every AI Coding Agent—From Solo Edits to Multi-Model Teams',
  subheadline:
    'Connect Antigravity, Claude Code, Codex, Hermes, OpenCode, Gemini CLI, and Oh My Pi (OMP) over ACP in a single desktop or web workspace. Delegate complex goals to specialized multi-model teams, and step away while helix-server keeps running—ready to resume on your phone or browser.',
  primaryCta: { label: 'Get Started', slug: 'getting-started' },
  secondaryCta: { label: 'Watch Demos', href: '#demos' },
  tertiaryCta: { label: 'View on GitHub', href: REPO_URL },
  videoFilename: 'demo-unified-harness.mp4',
  posterFilename: 'demo-unified-harness-poster.png',
  caption:
    'Switching ACP agents, streaming tool calls, and inspecting live task plans in Helix’s unified workspace.',
  stackBadges: ['Tauri v2', 'React 19', 'TypeScript', 'Rust (helix-core / helix-server)', 'SQLite'],
};

export const PROBLEM_ITEMS = [
  {
    title: 'Incompatible Interfaces',
    description:
      'One agent lives in a raw CLI, another in a custom IDE fork, and another behind a remote SSH or HTTP gateway.',
  },
  {
    title: 'No Shared Workspace',
    description:
      'Projects, instructions, MCP servers, permissions, and memory have to be re-explained and re-configured for every single tool.',
  },
  {
    title: 'Locked to One Terminal',
    description:
      'Kick off a long refactor on your workstation and you are tethered to that machine until it finishes.',
  },
];

export const AGITATION_ITEMS = [
  {
    title: 'Context-Switching & Copy-Paste Fatigue',
    description:
      'You prompt one agent to plan, copy the output into another CLI to implement, and paste diffs into a third to review—losing tool output, file references, and reasoning context at every handoff.',
  },
  {
    title: 'Single-Model Bottlenecks',
    description:
      'Forcing one model to act as architect, implementer, tester, and reviewer means you either overpay for frontier reasoning on routine edits or settle for weaker planning and missed edge cases.',
  },
  {
    title: 'Fragile, Ephemeral Sessions',
    description:
      'Close a laptop lid, lose SSH, or step away from your desk, and a long-running agent session vanishes—forcing you to reconstruct state and re-run work from scratch.',
  },
];

export const SOLUTION_PILLARS: PillarItem[] = [
  {
    id: 'unified-harness',
    badge: 'Pillar 1',
    title: 'One Unified Multi-Harness Interface',
    intro:
      'Connect any ACP-compatible agent under Settings → ACP Agents and work across all of them in a single, consistent UI.',
    bullets: [
      {
        label: 'Four ACP Transports',
        text: 'Run agents over stdio (local subprocess or SSH), http, websocket, or hermes-gateway.',
      },
      {
        label: '12 Built-in Presets',
        text: 'Configure Antigravity, Claude Code, Codex, Hermes (Local, Remote HTTP Gateway, Remote SSH), OpenCode, Oh My Pi (OMP), Devin CLI, Devin Desktop, Gemini CLI, and DeepSeek Harness—or define custom JSON configs and test connections in one click.',
      },
      {
        label: 'Live Session Controls',
        text: 'Switch models (/model) and reasoning effort (/effort or /thinking) dynamically via ACP configOptions, or browse and resume external sessions with /resume.',
      },
      {
        label: 'Rich Chat & Tiled Layouts',
        text: 'Stream Markdown with collapsible Thinking blocks, expandable tool call cards, live ACP plan task checklists (Tasks x/y completed), @file mentions, Ctrl+L quote-to-composer, /btw (Ctrl+E) Side Questions, and Single, Split, or Grid (up to 4 panes) layouts.',
      },
    ],
    videoFilename: 'demo-unified-harness.mp4',
    posterFilename: 'demo-unified-harness-poster.png',
    docSlug: 'acp-agents',
  },
  {
    id: 'agent-teamwork',
    badge: 'Pillar 2',
    title: 'Multi-Model Agent Teamwork',
    intro:
      'Stop forcing one model to do everything. Enable Teamwork in the composer (or run /team [goal]) to orchestrate specialized roles in parallel.',
    bullets: [
      {
        label: 'Role-Based Model Routing',
        text: 'Assign different ACP agents, models, and reasoning levels to Planner, Implementer, Tester, and Reviewer roles—or generate and save custom Team Presets.',
      },
      {
        label: 'DAG Task Graph & Shared Board',
        text: 'The Planner decomposes your goal into a dependency-aware DAG. Workers coordinate via teamwork_get_board, teamwork_post_note, teamwork_update_task_progress, and teamwork_report_task_result (supporting completed, needs_rework, and failed feedback loops).',
      },
      {
        label: 'Parallel Execution & Git Worktree Isolation',
        text: 'Configure Max parallel workers, Max retries, and Auto-approve worker tool calls after Plan Approval. Inspect live worker streams in the Workers tab, review notes in the Feed, and merge per-task git worktrees cleanly.',
      },
    ],
    videoFilename: 'demo-agent-teamwork.mp4',
    posterFilename: 'demo-agent-teamwork-poster.png',
    docSlug: 'agent-teamwork',
  },
  {
    id: 'remote-headless',
    badge: 'Pillar 3',
    title: 'Remote Headless Server & Mobile PWA',
    intro:
      'Start a job at your desk, close your laptop, and check in from your phone or another browser without losing a single token.',
    bullets: [
      {
        label: 'Embedded or Standalone Server',
        text: 'Toggle Remote Access (This Machine) inside the desktop app under Backends & Paired Devices, or deploy the headless helix-server binary on Linux, macOS, or Windows (--host, --port, --db, --static-dir).',
      },
      {
        label: 'One-Click & QR Pairing',
        text: 'Pair browsers and phones using a one-time /?pair=<CODE> URL or terminal/UI QR code, backed by device-scoped Bearer tokens you can revoke anytime.',
      },
      {
        label: 'Disconnect-Resilient Execution & Live Reconnect',
        text: 'Prompts and Agent Teamwork runs continue executing on the server and persist every message, tool call, plan, and subagent output to SQLite. Reopening your browser or phone automatically reconnects the WebSocket and hydrates in-progress streams, Thinking blocks, Working indicators, and pending permission prompts.',
      },
      {
        label: 'Installable Mobile PWA',
        text: 'Add Helix to your phone or tablet home screen with a responsive sticky header and compact mobile composer.',
      },
    ],
    videoFilename: 'demo-remote-headless.mp4',
    posterFilename: 'demo-remote-headless-poster.png',
    docSlug: 'remote-headless-pwa',
  },
];

export const CAPABILITIES: CapabilityRow[] = [
  {
    capability: 'Projects & Quick Chats',
    description:
      'Per-project working_dir, custom instructions, reusable skills, and standalone Quick Chats',
  },
  {
    capability: 'Git Worktrees & Diffs',
    description:
      'Per-session git worktrees and a Changes panel to review and commit modified files',
  },
  {
    capability: 'Cross-Session Memory',
    description:
      'Local SQLite (built-in) or Hindsight (Vectorize) with MCP, auto-recall, or manual retrieval + Memory Explorer',
  },
  {
    capability: 'MCP Servers & Secrets',
    description:
      'Global, per-project, and per-session MCP servers (stdio / http) + encrypted Secrets vault',
  },
  {
    capability: 'Integrated Browser',
    description:
      'CDP-powered Integrated Browser (helix-browser MCP tools), /browse <url>, headless viewport streaming, and browser_manual_login',
  },
  {
    capability: 'Granular Permissions',
    description:
      'Approve tool calls once, per session, per project, or globally—plus configurable Preferred shell',
  },
  {
    capability: 'Usage & Performance Stats',
    description:
      'Persistent per-session TPS, TTFT, token counts, cache hit %, and context window % + global Usage Report (24h, 7d, 30d, All)',
  },
  {
    capability: 'Desktop & Tray Integration',
    description:
      'Windows auto-start (Settings → Chat → Start with Windows), close-to-tray, single-instance focus, and GitHub Releases auto-updater',
  },
];

export const QUICKSTART_CODE = `# 1. Desktop App (Windows Installer)
# Download the latest Helix_*_x64-setup.exe or .msi from:
# https://github.com/jodendaal/helix-acp-harness/releases/latest
# Run the installer — existing installations update automatically.

# 2. Standalone Headless Server (precompiled binary + Web/PWA UI)
helix-server --host 0.0.0.0 --port 7878 --static-dir ./dist`;

export const FAQS: FaqItem[] = [
  {
    question: 'Which AI coding agents work with Helix?',
    answer:
      'Any agent that speaks the Agent Client Protocol (ACP) over stdio, http, websocket, or hermes-gateway. Helix includes built-in presets for Antigravity, Claude Code, Codex, Hermes (Local, Remote HTTP Gateway, Remote SSH), OpenCode, Oh My Pi (OMP), Devin CLI, Devin Desktop, Gemini CLI, and DeepSeek Harness.',
  },
  {
    question: 'Can I mix different models and agents inside Agent Teamwork?',
    answer:
      'Yes. In Teamwork Setup, each role (Planner, Implementer, Tester, Reviewer, or custom roles) can target a different ACP agent connection, model, and reasoning effort level.',
  },
  {
    question: 'What happens if I close my browser or laptop during a long run?',
    answer:
      'When connected to helix-server (or the desktop app’s embedded remote server), prompts and Agent Teamwork runs keep executing on the server and persist to SQLite. When you reconnect from desktop or mobile, Helix automatically hydrates live streaming output, tool calls, plans, and pending permission requests.',
  },
  {
    question: 'Does Helix require a cloud account?',
    answer:
      'No. Helix is local-first. Your projects, sessions, SQLite database, encrypted secrets vault, and local memory stay on your machine or your own headless server.',
  },
];

// Keep raw import referenced so Vite tracks content changes during HMR
export const LANDING_SOURCE_BYTES = landingRaw.length;
