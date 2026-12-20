# Helix: One Unified Harness for Every ACP Coding Agent

<!-- Page Metadata -->
- **Product**: Helix (ACP Agent Harness)
- **Repository**: https://github.com/toolsmith-dev/helix
- **Stack**: Tauri v2 · React 19 · TypeScript · Rust (`helix-core` / `helix-server`) · SQLite
- **Tagline**: Stop juggling incompatible AI coding tools. Orchestrate every ACP agent, run multi-model Agent Teamwork, and reconnect from anywhere.

---

## Hero Section

- **Eyebrow**: Local-First Desktop & Headless ACP Harness
- **Headline**: One workspace for every AI coding agent.
- **Subheadline**: Connect Claude Code, Codex, Antigravity, Devin Cloud, Hermes, Gemini CLI, Jcode, and any ACP agent in one local-first workspace. Orchestrate multi-model Agent Teamwork and reconnect from any browser or phone.
- **Primary CTA**: Get Started (`docs/getting-started`)
- **Secondary CTA**: Watch Demos (`#demos`)
- **Tertiary Link**: Star on GitHub (`https://github.com/toolsmith-dev/helix`)

### Hero Media
- **Video**: `media/helix-promo.mp4`
- **Poster**: `media/helix-promo-poster.png`
- **Caption**: Watch the Helix launch promo: unified ACP agents, offline Parakeet v3 voice dictation, Tron Grid & AI custom themes, and multi-model Agent Teamwork.

### Supported ACP Agents (14 Built-in Presets)
`Antigravity` · `Claude Code` · `Codex` · `Devin Cloud` · `Devin CLI` · `Hermes` · `OpenCode` · `Jcode` · `Gemini CLI` · `Oh My Pi (OMP)` · `DeepSeek Harness` · `+ Custom ACP`

---

## Why Helix: Stop Fighting Fragmented Agent Tooling

Every AI coding tool ships its own terminal, config format, and ephemeral session state. Helix eliminates the tax:

- **Fragmented Interfaces & Context Loss**: One agent lives in a CLI, another in an IDE fork, another behind SSH, forcing you to re-configure MCP servers, memory, and copy-paste context across every handoff.
- **Single-Model Bottlenecks**: Forcing one model to plan, implement, test, and review means either overpaying for frontier reasoning on routine edits or shipping missed edge cases.
- **Fragile, Machine-Tethered Sessions**: Close a laptop lid or drop SSH and long-running refactors vanish, leaving you to reconstruct state and restart work from scratch.

---

## The Architecture: Three Pillars. One Local-First Harness.

SQLite-backed, ACP-native, and built for real engineering workflows, from solo edits to autonomous teams.

### 01 / Unified Harness: One Unified Multi-Harness Interface
Connect any ACP-compatible agent under **Settings → ACP Agents** and work across all of them in a single, consistent UI.

- **Five ACP Transports**: Run agents over `stdio`, `http`, `websocket`, `hermes-gateway`, or `devin-cloud` (Devin Cloud HTTP/REST v3 + ACP v2), local, remote, or cloud.
- **14 Built-in Presets & Auto-Detect**: Auto-detect installed agents in one click, authenticate in-app, or supply custom JSON configs with live connection tests.
- **Live Session Controls & Context Transfer**: Switch agents mid-session with automatic context handoff, change `/model` and `/effort` dynamically, or resume sessions with `/resume`.
- **Rich Chat, Skills & Tiled Layouts**: Stream collapsible Thinking blocks, tool cards, live `plan` checklists, `$` ACP Skills, `!` macros, `/btw` side questions, pop-out windows, and up to 4 tiled panes.
- **Media**: `media/demo-unified-harness.mp4` (`media/demo-unified-harness-poster.png`)

### 02 / Agent Teamwork: Multi-Model Agent Teamwork
Stop forcing one model to do everything. Enable **Teamwork** in the composer (or run `/team [goal]`) to orchestrate specialized roles in parallel.

- **Auto Team & Role-Based Routing**: Start immediately with single-pass Auto Team role & plan generation, or assign distinct ACP agents, models, and reasoning levels to Planner, Implementer, Tester, and Reviewer roles and save custom Team Presets.
- **Visual Execution Graph (DAG)**: Inspect the redesigned Execution Graph with stage lanes, live task cards, `completed` / `needs_rework` / `failed` feedback loops, and crash/restart Resume UI.
- **Parallel Git Worktrees & Distributed Workers**: Run parallel workers in isolated git worktrees locally, or pin roles to remote Linux, macOS, and Docker worker nodes over SSH or Remote Helix.
- **Media**: `media/demo-agent-teamwork.mp4` (`media/demo-agent-teamwork-poster.png`)

### 03 / Headless & PWA: Remote Headless Server & Mobile PWA
Start a job at your desk, close your laptop, and check in from your phone or another browser without losing a single token.

- **Embedded or Standalone Server**: Enable Remote Access in the desktop app or deploy `helix-server` on Linux, macOS, or Windows (`--host`, `--port`, `--db`, `--static-dir`).
- **One-Click & QR Pairing**: Pair browsers and phones via `/?pair=<CODE>` or QR code with revocable device-scoped Bearer tokens.
- **Disconnect-Resilient Reconnect**: Runs persist to SQLite on the server; reopen your browser or phone to hydrate live streams, Thinking blocks, plans, and pending approvals.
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
| **Granular Permissions** | Approve tool calls `once`, per session, per project, or globally, plus configurable **Preferred shell** |
| **Usage & Performance Stats** | Persistent per-session TPS, TTFT, token counts, cache hit %, and context window % + global **Usage Report** (`24h`, `7d`, `30d`, `All`) |
| **Desktop & Tray Integration** | Windows auto-start (**Settings → Chat → Start with Windows**), close-to-tray, single-instance focus, and GitHub Releases auto-updater |

---

## Quickstart

Install the precompiled Helix desktop app from GitHub Releases or run the standalone `helix-server` archive on any headless Linux, macOS, or Windows host:

```bash
# Desktop App (macOS, Linux, Windows)
# Download .dmg, .deb / .AppImage / .rpm, or .exe / .msi from GitHub Releases
# https://github.com/toolsmith-dev/helix/releases/latest

# Standalone Headless Server (Linux x64, includes pre-built dist/ web UI)
curl -LO https://github.com/toolsmith-dev/helix/releases/latest/download/helix-server-linux-x64.tar.gz
tar -xzf helix-server-linux-x64.tar.gz && cd helix-server-linux-x64
./helix-server --host 0.0.0.0 --port 7878
```

Open the printed `http://<host>:7878/?pair=<CODE>` URL or scan the QR code in your terminal to pair any browser or phone.

- **Read the Docs**: [Getting Started & Installation](docs/getting-started)
- **Explore All Guides**: [Documentation Hub](docs/getting-started)

---

## Frequently Asked Questions

### Which AI coding agents work with Helix?
Any agent that speaks the **Agent Client Protocol (ACP)** over `stdio`, `http`, `websocket`, `hermes-gateway`, or `devin-cloud` (Devin Cloud HTTP/REST v3 + ACP v2). Helix includes 14 built-in presets: Antigravity, Claude Code, Codex, Hermes (Local, Remote HTTP Gateway, Remote SSH), OpenCode, Oh My Pi (OMP), Jcode, Devin Cloud, Devin CLI, Devin Desktop, Gemini CLI, and DeepSeek Harness.

### Can I mix different models and agents inside Agent Teamwork?
Yes. In **Teamwork Setup**, each role (**Planner**, **Implementer**, **Tester**, **Reviewer**, or custom roles) can target a different ACP agent connection, model, and reasoning effort level.

### What happens if I close my browser or laptop during a long run?
When connected to `helix-server` (or the desktop app's embedded remote server), prompts and Agent Teamwork runs keep executing on the server and persist to SQLite. When you reconnect from desktop or mobile, Helix automatically hydrates live streaming output, tool calls, plans, and pending permission requests.

### Does Helix require a cloud account?
No. Helix is local-first. Your projects, sessions, SQLite database, encrypted secrets vault, and local memory stay on your machine or your own headless server.

### Which memory backend should I use: SQLite or Hindsight?
By default, Helix uses **Local SQLite** for zero-setup cross-session memory on a single machine. If you plan to use **Remote Workers** across multiple machines and want your local Helix instance and remote workers to share memory, switch to **Hindsight** under **Settings → Memory** and point each machine to the same Hindsight server and memory bank.
