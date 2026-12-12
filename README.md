# Helix — ACP Agent Harness

A local-first desktop harness for chatting with and orchestrating ACP (Agent Client Protocol) agents. Built with Tauri v2, React + TypeScript, Tailwind CSS, and SQLite.

## What it does

Helix lets you:

- Create **projects** that group related work.
- Attach **skills** and **instructions** to a project so every session inherits context.
- Start multiple **chat sessions** inside a project.
- Connect any ACP-compatible agent over **stdio**, **WebSocket**, or **HTTP + SSE**.
- Stream agent responses live into the chat view.

## Project status

### Implemented ✅

- [x] Tauri v2 + React/TS desktop shell
- [x] Tailwind CSS theming
- [x] SQLite schema & migrations (`projects`, `skills`, `sessions`, `messages`, `agent_connections`)
- [x] Project CRUD
- [x] Skill CRUD (per-project)
- [x] Session CRUD (per-project)
- [x] Message persistence (per-session)
- [x] Agent connection config panel (name, transport, JSON config)
- [x] ACP transport layer: stdio, WebSocket, HTTP+SSE
- [x] `initialize` / `sessions/new` / `sessions/prompt` JSON-RPC flow
- [x] Streaming prompt responses via Tauri events (`prompt-update`)
- [x] Session-agent assignment
- [x] GitHub Actions CI producing Ubuntu (`.deb`, `.AppImage`) and Windows (`.msi`, `.exe`) artifacts

### In progress / known gaps 🚧

- [ ] Debug and harden the "New chat" flow (error handling improved; needs runtime verification)
- [ ] Actually exercise ACP protocol against a real agent
- [ ] Graceful transport shutdown & reconnection
- [ ] Cancel in-flight prompts
- [ ] Edit/delete messages
- [ ] Memory / Hindsight integration
- [ ] Project-level default agent selection
- [ ] Import/export projects
- [ ] Auto-update / releases page
- [ ] macOS CI target

### Not started yet 📋

- [ ] Tool calling support (ACP `tools/list`, `tools/call`)
- [ ] File / resource attachments
- [ ] Persistent user preferences
- [ ] Search across sessions
- [ ] Theming / dark mode polish
- [ ] Keyboard shortcuts

## Local development

### Prerequisites (Ubuntu/Debian)

```bash
sudo apt update
sudo apt install -y \
  libwebkit2gtk-4.1-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev \
  patchelf \
  pkg-config \
  libssl-dev \
  libgtk-3-dev
```

Install Rust stable:

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

### Install dependencies

```bash
npm install
```

### Run in dev mode

```bash
npm run tauri dev
```

### Build release bundles

```bash
npm run tauri build
```

## Adding an ACP agent

In the app, open **Configure ACP agents**, then create a connection:

- **Transport**: `stdio`, `websocket`, or `http`
- **Config JSON** examples:

### stdio

```json
{
  "command": "C:\\Users\\justi\\AppData\\Local\\Programs\\antigravity\\Antigravity.exe",
  "args": []
}
```

### WebSocket

```json
{
  "url": "ws://localhost:3000/ws"
}
```

### HTTP + SSE

```json
{
  "url": "http://localhost:3000/acp"
}
```

Then select that agent in a session and start chatting.

## CI / artifacts

The `.github/workflows/build.yml` workflow is currently **manual-only** (`workflow_dispatch`).

To produce installable artifacts:

1. Go to **Actions → Build** in the GitHub repo.
2. Click **Run workflow**.
3. Choose the branch and run.
4. Download `helix-bundle-ubuntu-22.04` or `helix-bundle-windows-latest` from the run summary.

## Repo

https://github.com/jodendaal/helix-acp-harness
