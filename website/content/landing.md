# Helix — One Unified Harness for Every ACP Coding Agent

<!-- Page Metadata -->
- **Product**: Helix (ACP Agent Harness)
- **Repository**: https://github.com/jodendaal/helix-acp-harness
- **Stack**: Tauri v2 · React 19 · TypeScript · Rust (`helix-core` / `helix-server`) · SQLite
- **Tagline**: Stop juggling incompatible AI coding tools. Orchestrate every ACP agent, run multi-model Agent Teamwork, and reconnect from anywhere.

---

## Hero Section

- **Eyebrow**: Local-First Desktop & Headless ACP Agent Harness
- **Headline**: One Workspace for Every AI Coding Agent—From Solo Edits to Multi-Model Teams
- **Subheadline**: Connect Antigravity, Claude Code, Codex, Hermes, OpenCode, Gemini CLI, and Oh My Pi (OMP) over ACP in a single desktop or web workspace. Delegate complex goals to specialized multi-model teams, and step away while `helix-server` keeps running—ready to resume on your phone or browser.
- **Primary CTA**: Get Started (`docs/getting-started`)
- **Secondary CTA**: Watch Demos (`#demos`)
- **Tertiary Link**: View on GitHub (`https://github.com/jodendaal/helix-acp-harness`)

### Hero Media
- **Video**: `media/demo-unified-harness.mp4`
- **Poster**: `media/demo-unified-harness-poster.png`
- **Caption**: Switching ACP agents, streaming tool calls, and inspecting live task plans in Helix's unified workspace.

---

## The Problem: Fragmented AI Coding Harnesses

Every AI coding agent ships its own terminal UI, its own config format, its own session history, and its own quirks. When your workflow spans multiple models and harnesses, your tools work against you:

- **Incompatible Interfaces**: One agent lives in a raw CLI, another in a custom IDE fork, and another behind a remote SSH or HTTP gateway.
- **No Shared Workspace**: Projects, instructions, MCP servers, permissions, and memory have to be re-explained and re-configured for every single tool.
- **Locked to One Terminal**: Kick off a long refactor on your workstation and you are tethered to that machine until it finishes.

---

## Agitation: Where Your Time Actually Goes

Fragmentation is not just an annoyance—it quietly taxes every engineering task:

- **Context-Switching & Copy-Paste Fatigue**: You prompt one agent to plan, copy the output into another CLI to implement, and paste diffs into a third to review—losing tool output, file references, and reasoning context at every handoff.
- **Single-Model Bottlenecks**: Forcing one model to act as architect, implementer, tester, and reviewer means you either overpay for frontier reasoning on routine edits or settle for weaker planning and missed edge cases.
- **Fragile, Ephemeral Sessions**: Close a laptop lid, lose SSH, or step away from your desk, and a long-running agent session vanishes—forcing you to reconstruct state and re-run work from scratch.

---

## The Solution: Helix's Three Core Pillars

Helix replaces scattered CLIs and one-off wrappers with a **local-first, SQLite-backed ACP (Agent Client Protocol) harness** built for real engineering workflows.

### Pillar 1: One Unified Multi-Harness Interface
Connect any ACP-compatible agent under **Settings → ACP Agents** and work across all of them in a single, consistent UI.

- **Four ACP Transports**: Run agents over `stdio` (local subprocess or SSH), `http`, `websocket`, or `hermes-gateway`.
- **12 Built-in Presets**: Configure **Antigravity**, **Claude Code**, **Codex**, **Hermes (Local)**, **Hermes (Remote HTTP Gateway)**, **Hermes (Remote SSH)**, **OpenCode**, **Oh My Pi (OMP)**, **Devin CLI**, **Devin Desktop**, **Gemini CLI**, and **DeepSeek Harness**—or define custom JSON configs and test connections in one click.
- **Live Session Controls**: Switch models (`/model`) and reasoning effort (`/effort` or `/thinking`) dynamically via ACP `configOptions`, or browse and resume external sessions with `/resume`.
- **Rich Chat & Tiled Layouts**: Stream Markdown with collapsible **Thinking** blocks, expandable tool call cards, live **ACP `plan` task checklists** (`Tasks x/y completed`), `@file` mentions, `Ctrl+L` quote-to-composer, `/btw` (`Ctrl+E`) **Side Questions**, and **Single**, **Split**, or **Grid** (up to 4 panes) layouts.
- **Media**: `media/demo-unified-harness.mp4` (`media/demo-unified-harness-poster.png`)

### Pillar 2: Multi-Model Agent Teamwork
Stop forcing one model to do everything. Enable **Teamwork** in the composer (or run `/team [goal]`) to orchestrate specialized roles in parallel.

- **Role-Based Model Routing**: Assign different ACP agents, models, and reasoning levels to **Planner**, **Implementer**, **Tester**, and **Reviewer** roles—or generate and save custom **Team Presets**.
- **DAG Task Graph & Shared Board**: The Planner decomposes your goal into a dependency-aware DAG. Workers coordinate via `teamwork_get_board`, `teamwork_post_note`, `teamwork_update_task_progress`, and `teamwork_report_task_result` (supporting `completed`, `needs_rework`, and `failed` feedback loops).
- **Parallel Execution & Git Worktree Isolation**: Configure **Max parallel** workers, **Max retries**, and **Auto-approve worker tool calls after Plan Approval**. Inspect live worker streams in the **Workers** tab, review notes in the **Feed**, and merge per-task git worktrees cleanly.
- **Media**: `media/demo-agent-teamwork.mp4` (`media/demo-agent-teamwork-poster.png`)

### Pillar 3: Remote Headless Server & Mobile PWA
Start a job at your desk, close your laptop, and check in from your phone or another browser without losing a single token.

- **Embedded or Standalone Server**: Toggle **Remote Access (This Machine)** inside the desktop app under **Backends & Paired Devices**, or deploy the headless `helix-server` binary on Linux, macOS, or Windows (`--host`, `--port`, `--db`, `--static-dir`).
- **One-Click & QR Pairing**: Pair browsers and phones using a one-time `/?pair=<CODE>` URL or terminal/UI QR code, backed by device-scoped Bearer tokens you can revoke anytime.
- **Disconnect-Resilient Execution & Live Reconnect**: Prompts and Agent Teamwork runs continue executing on the server and persist every message, tool call, plan, and subagent output to SQLite. Reopening your browser or phone automatically reconnects the WebSocket and hydrates in-progress streams, **Thinking** blocks, `Working` indicators, and pending permission prompts.
- **Installable Mobile PWA**: Add Helix to your phone or tablet home screen with a responsive sticky header and compact mobile composer.
- **Media**: `media/demo-remote-headless.mp4` (`media/demo-remote-headless-poster.png`)

---

## Built for Deep Engineering Workflows

| Capability | What Helix Gives You |
|---|---|
| **Projects & Quick Chats** | Per-project `working_dir`, custom instructions, reusable skills, and standalone Quick Chats |
| **Git Worktrees & Diffs** | Per-session git worktrees and a **Changes** panel to review and commit modified files |
| **Cross-Session Memory** | **Local SQLite (built-in)** or **Hindsight (Vectorize)** with MCP, auto-recall, or manual retrieval + **Memory Explorer** |
| **MCP Servers & Secrets** | Global, per-project, and per-session MCP servers (`stdio` / `http`) + encrypted **Secrets** vault |
| **Integrated Browser** | CDP-powered **Integrated Browser** (`helix-browser` MCP tools), `/browse <url>`, headless viewport streaming, and `browser_manual_login` |
| **Granular Permissions** | Approve tool calls `once`, per session, per project, or globally—plus configurable **Preferred shell** |
| **Usage & Performance Stats** | Persistent per-session TPS, TTFT, token counts, cache hit %, and context window % + global **Usage Report** (`24h`, `7d`, `30d`, `All`) |
| **Desktop & Tray Integration** | Windows auto-start (**Settings → Chat → Start with Windows**), close-to-tray, single-instance focus, and GitHub Releases auto-updater |

---

## Quickstart

Install the precompiled Helix desktop app from GitHub Releases or start the standalone `helix-server` binary:

```bash
# 1. Desktop App (Windows Installer)
# Download the latest Helix_*_x64-setup.exe or .msi from:
# https://github.com/jodendaal/helix-acp-harness/releases/latest
# Run the installer — existing installations update automatically.

# 2. Standalone Headless Server (precompiled binary + Web/PWA UI)
helix-server --host 0.0.0.0 --port 7878 --static-dir ./dist
```

Open the printed `http://<host>:7878/?pair=<CODE>` URL or scan the QR code in your terminal to pair any browser or phone.

- **Read the Docs**: [Getting Started & Installation](docs/getting-started)
- **Explore All Guides**: [Documentation Hub](docs/getting-started)

---

## Frequently Asked Questions

### Which AI coding agents work with Helix?
Any agent that speaks the **Agent Client Protocol (ACP)** over `stdio`, `http`, `websocket`, or `hermes-gateway`. Helix includes built-in presets for Antigravity, Claude Code, Codex, Hermes (Local, Remote HTTP Gateway, Remote SSH), OpenCode, Oh My Pi (OMP), Devin CLI, Devin Desktop, Gemini CLI, and DeepSeek Harness.

### Can I mix different models and agents inside Agent Teamwork?
Yes. In **Teamwork Setup**, each role (**Planner**, **Implementer**, **Tester**, **Reviewer**, or custom roles) can target a different ACP agent connection, model, and reasoning effort level.

### What happens if I close my browser or laptop during a long run?
When connected to `helix-server` (or the desktop app's embedded remote server), prompts and Agent Teamwork runs keep executing on the server and persist to SQLite. When you reconnect from desktop or mobile, Helix automatically hydrates live streaming output, tool calls, plans, and pending permission requests.

### Does Helix require a cloud account?
No. Helix is local-first. Your projects, sessions, SQLite database, encrypted secrets vault, and local memory stay on your machine or your own headless server.
