# Helix GitHub Pages: Video & Screenshot Storyboards

> **Target Output Directory**: `website/public/media/`
> **Manifest Target**: `website/content/media-manifest.json`
> **Note for `demo_producer` (`T2`)**: All filenames below are referenced verbatim by `website/content/landing.md` and `website/content/docs/*.md`. Keep dark theme consistent (with one optional light/mobile contrast where noted), 1280×720 or 1440×900 for desktop captures, and 390×844 for mobile PWA captures. Use synthetic/safe demo data (no real API keys or private paths).

---

## Part 1: Flagship Demo Videos

### Video 1: Unified Multi-Harness Workspace
- **Video Filename**: `demo-unified-harness.mp4` (optional WebM fallback `demo-unified-harness.webm`)
- **Poster Filename**: `demo-unified-harness-poster.png`
- **Target Duration**: 45–55 seconds (16:9, 1280×720 or 1440×900)
- **Goal**: Show how Helix unifies multiple ACP agents in one workspace with live streaming, tool calls, `@file` mentions, slash commands (`/model`, `/effort`), and tiled layouts / `/btw` side questions.

| Scene | Time | Visual / UI Action | On-Screen Caption |
|---|---|---|---|
| 1. Problem Hook | 0:00–0:06 | Open Helix desktop workspace showing **Grouped** sidebar with multiple Projects & Quick Chats. | "Stop juggling separate CLIs for every AI coding agent." |
| 2. ACP Presets | 0:06–0:15 | Open **Settings** (`Ctrl+,`) → **ACP Agents**. Show presets (**Antigravity**, **Claude Code**, **Codex**, **Hermes (Local)**, **OpenCode**, **Oh My Pi (OMP)**) and click **Test Connection** on a configured agent. | "Connect any ACP agent over stdio, HTTP, WebSocket, or Hermes Gateway." |
| 3. Rich Prompt & @file | 0:15–0:26 | Close Settings. In a project chat, type `@` to autocomplete a workspace file, send a task, and show live Markdown streaming, collapsible **Thinking** block, expandable tool call card, and **ACP `plan` checklist** (`Tasks x/y completed`). | "Stream Thinking blocks, tool outputs, and live task checklists in one UI." |
| 4. Live Slash Controls | 0:26–0:36 | Type `/model` to switch the active model mid-session via ACP `configOptions`, then `/effort` to adjust reasoning level. | "Switch models and reasoning effort on the fly with `/model` and `/effort`." |
| 5. Side Question & Tiled View | 0:36–0:48 | Highlight text or press `Ctrl+E` (`/btw`) to open a **Side Question** in **Split** (2-pane) layout alongside the main session, plus show the **Stats Bar** (TPS, TTFT, context %). | "Branch `/btw` Side Questions in Split or Grid layouts without losing context." |

**Acceptance Notes**:
- Ensure **Settings → ACP Agents** tab label and preset names match `AgentConnectionPanel.tsx` exactly.
- Show at least one collapsible **Thinking** block or tool call card and the per-session stats bar.

---

### Video 2: Multi-Model Agent Teamwork
- **Video Filename**: `demo-agent-teamwork.mp4` (optional WebM fallback `demo-agent-teamwork.webm`)
- **Poster Filename**: `demo-agent-teamwork-poster.png`
- **Target Duration**: 50–65 seconds (16:9, 1280×720 or 1440×900)
- **Goal**: Demonstrate orchestrating specialized models for **Planner**, **Implementer**, **Tester**, and **Reviewer** roles, inspecting the DAG **Board**, live **Workers** streams, and git worktree review.

| Scene | Time | Visual / UI Action | On-Screen Caption |
|---|---|---|---|
| 1. Enable Teamwork | 0:00–0:08 | In the chat composer, click the **Enable agent teamwork** toggle (or type `/team`) to activate the **Teamwork** pill and open **Teamwork Setup**. | "One model shouldn't have to plan, code, test, and review alone." |
| 2. Role Routing | 0:08–0:20 | In **Teamwork Setup**, show **Planner**, **Implementer**, **Tester**, and **Reviewer** roles assigned to different ACP agents/models. Highlight **Max parallel**, **Max retries**, and **Auto-approve worker tool calls after Plan Approval**. | "Route each role to the best ACP agent, model, and effort level." |
| 3. Plan & DAG Board | 0:20–0:34 | Submit a feature goal. Show the Planner creating tasks and open the **Teamwork** drawer on the **Board** tab displaying the dependency **DAG** graph and task status pills. | "Planner decomposes goals into a dependency-aware task DAG." |
| 4. Live Workers & Feed | 0:34–0:48 | Switch to the **Workers** tab to show parallel worker streams executing, then click **Feed** to show `teamwork_post_note` handoff notes and `needs_rework` / `completed` updates. | "Watch parallel workers stream live and coordinate on the shared board." |
| 5. Worktree & Changes | 0:48–0:58 | Show task completion, git worktree merge action, and the **Changes** panel diff review. | "Isolated git worktrees keep parallel edits clean and merge-ready." |

**Acceptance Notes**:
- Role names must appear as **Planner**, **Implementer**, **Tester**, **Reviewer**.
- Drawer tabs must be **Board**, **Workers**, and **Feed**.

---

### Video 3: Remote Headless Server & Mobile PWA Reconnect
- **Video Filename**: `demo-remote-headless.mp4` (optional WebM fallback `demo-remote-headless.webm`)
- **Poster Filename**: `demo-remote-headless-poster.png`
- **Target Duration**: 45–55 seconds (16:9 composite or desktop-to-mobile split view)
- **Goal**: Show starting `helix-server` (or embedded Remote Access), pairing a mobile browser via QR / `/?pair=<CODE>`, running a job, disconnecting, and reconnecting with live-state hydration.

| Scene | Time | Visual / UI Action | On-Screen Caption |
|---|---|---|---|
| 1. Start Headless / Remote | 0:00–0:10 | Show terminal running `helix-server --host 0.0.0.0 --port 7878 --static-dir dist` printing the pairing URL & terminal QR code (or desktop **Backends & Paired Devices → Remote Access (This Machine)**). | "Run `helix-server` headless, or enable Remote Access right inside desktop Helix." |
| 2. Pair Phone / Browser | 0:10–0:20 | Open `http://<host>:7878/?pair=<CODE>` on a mobile viewport (390×844), showing device pairing and landing in the full Helix UI. | "Pair any browser or phone in seconds with a one-time code or QR." |
| 3. Kick Off & Disconnect | 0:20–0:32 | Start a prompt or Teamwork run (sidebar shows `Working` indicator). Close/refresh the browser tab to simulate stepping away. | "Close your laptop or step away; execution continues on the server in SQLite." |
| 4. Reconnect & Hydrate | 0:32–0:48 | Reopen the Mobile PWA view. Show automatic WebSocket reconnect hydrating in-progress streaming text, **Thinking** block, tool calls, and a pending permission approval prompt. | "Reconnect from desktop or Mobile PWA with full live-state hydration." |

**Acceptance Notes**:
- Terminal command must show exact flags `--host`, `--port`, `--static-dir` (and optionally `--db`).
- Mobile viewport must highlight the sticky header and compact mobile composer.

---

## Part 2: Help Documentation Screenshots

| Filename | Used In | Exact UI / View to Capture | Caption |
|---|---|---|---|
| `shot-getting-started-workspace.png` | `getting-started.md` | Main Helix desktop window: left sidebar (**Grouped** / **Recent**, Projects, Quick Chats), active chat with Markdown + **Plan** checklist, composer with `@file` / `/` hints, and bottom **Stats Bar**. | Helix main workspace with project sidebar, streaming chat, and session stats bar. |
| `shot-acp-agents-settings.png` | `acp-agents.md` | **Settings** (`Ctrl+,`) → **ACP Agents** tab showing built-in presets (**Antigravity**, **Claude Code**, **Codex**, **Hermes (Local)**, **Hermes (Remote HTTP Gateway)**, **Hermes (Remote SSH)**, **OpenCode**, **Oh My Pi (OMP)**), transport dropdown (`stdio`, `http`, `websocket`, `hermes-gateway`), and **Test** button. | Configuring ACP agent presets and transports in Settings → ACP Agents. |
| `shot-teamwork-setup.png` | `agent-teamwork.md` | **Teamwork** composer pill expanded into **Teamwork Setup** showing **Planner**, **Implementer**, **Tester**, **Reviewer** role cards, **Generate Team**, **Save Preset**, **Max parallel**, **Max retries**, and **Auto-approve worker tool calls after Plan Approval**. | Multi-model role routing and execution controls in Teamwork Setup. |
| `shot-teamwork-drawer-dag.png` | `agent-teamwork.md` | **Teamwork** drawer open on the **Board** tab showing the visual **DAG** task graph, task status badges, and **Workers** / **Feed** tab switcher. | Teamwork drawer Board tab displaying the dependency DAG and task statuses. |
| `shot-backends-remote-access.png` | `remote-headless-pwa.md` | **Backends & Paired Devices** modal showing **Local (This machine)**, **Remote Access (This Machine)** toggle, bind address (`0.0.0.0` / `127.0.0.1`), port (`7878`), **Generate pairing code** QR SVG, and **Paired devices** list. | Embedded Remote Access server and QR pairing in Backends & Paired Devices. |
| `shot-mobile-pwa-chat.png` | `remote-headless-pwa.md` | Mobile viewport (390×844) of the installable Helix PWA showing the sticky mobile header, compact composer, and active session stream. | Helix Mobile PWA view with sticky header and compact composer. |
| `shot-memory-settings.png` | `workspace-memory-mcp-browser.md` | **Settings → Memory** showing **Active Provider** (**Local SQLite (built-in)** / **Hindsight (Vectorize)**), **Retrieval Mode** (`mcp`, `auto_recall`, `both`, `manual`), and **Open Memory Explorer** button. | Cross-session memory configuration in Settings → Memory. |
| `shot-mcp-servers-panel.png` | `workspace-memory-mcp-browser.md` | **MCP Servers** panel showing presets (**Filesystem (npx)**, **GitHub (npx)**, **Playwright Browser (npx)**, **Context7 Docs (npx)**, **Sequential Thinking (npx)**) and `stdio` / `http` transport fields. | Managing global, project, and session MCP servers with built-in presets. |
| `shot-browser-permissions.png` | `workspace-memory-mcp-browser.md` | **Settings → Browser** showing **Auto-open Browser panel**, **Enable Browser MCP tools**, **Headless mode**, **Browser executable path**, and **Allowed domains**. | Integrated CDP browser settings in Settings → Browser. |
