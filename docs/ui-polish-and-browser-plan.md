# Helix UI Polish & Integrated Browser Plan

## Part 1: UI Review & Polish Improvements

1. **Tiled Session Header Crowding (`src/components/SessionView.tsx`)**
   - In 2×2 **Grid** mode, `Worktree`, `Delegate`, and `Console (N)` labels can squeeze the chat title.
   - **Fix**: When `compact` is true (split/grid), render `Worktree`, `Delegate`, and `Console` as compact icon buttons with tooltips so the title stays readable.

2. **Side Panel Tab Bar Overflow (`src/components/SessionView.tsx`)**
   - With `Console`, `ACP Log`, `Changes`, `Subagents`, and `Browser`, 5 text tabs in a `w-96` panel will wrap or cramp.
   - **Fix**: Make the side-panel tab strip horizontally scrollable (`whitespace-nowrap overflow-x-auto`) with compact icon + count pills.

3. **Per-Project Memory Override UI (`src/components/ProjectDetail.tsx`)**
   - Expose `projects.memory_provider` (`Global default` / `Local SQLite` / `Hindsight` / `Disabled`), optional `projects.memory_bank_id`, and a **View Project Memory** button in `ProjectDetail`.

4. **Memory Explorer Safety & Clarity (`src/components/MemoryModal.tsx`)**
   - Add a two-click confirmation (`Clear all` → `Confirm clear?`) to prevent accidental memory wipes, and display an active provider badge (`Local SQLite` vs `Hindsight`).

5. **Empty Landing Screen & Command Palette (`src/App.tsx`, `src/components/CommandPalette.tsx`)**
   - Add a primary **`New quick chat`** button on the welcome screen.
   - Add **`Open Memory Explorer`**, **`Open Settings`**, and **`Open Browser`** actions to the `Ctrl+K` Command Palette.

---

## Part 2: Integrated Browser + Browser MCP Server Plan

### Why CDP + Live Viewport Panel (instead of an `<iframe>`)
Most real websites (`github.com`, `google.com`, authenticated apps) block `<iframe>` embedding via `X-Frame-Options` / `CSP frame-ancestors`.
Instead, Helix will drive a real Chromium/Edge/Chrome instance via **Chrome DevTools Protocol (CDP)** over WebSocket (`tokio-tungstenite`, already in `helix-core`) and stream a live interactive viewport into Helix's right-hand **Browser** tab — with a **"Pop out / Interactive window"** toggle for manual login or CAPTCHA completion.

### Architecture

1. **Browser Engine (`crates/helix-core/src/browser/`)**
   - **Auto-detect Chromium/Edge/Chrome** across Windows/macOS/Linux, plus a custom executable path option in Settings → Browser.
   - **Isolated Profile**: Launches with `--user-data-dir=~/.helix/browser-profile --remote-debugging-port=0` so it never touches the user's personal browser profile.
   - **CDP Client (`cdp.rs`)**: Manages navigation, DOM/accessibility snapshots (assigning short stable refs like `@e1`, `@e2` to interactive elements), clicking, typing, scrolling, JS evaluation, and PNG screenshots.
   - **Live Events**: Emits `browser-update` events (current URL, title, latest screenshot, and action log) to the frontend whenever the agent performs an action.

2. **Built-in Browser MCP Server (`crates/helix-core/src/browser/mcp.rs`)**
   - Lightweight local HTTP JSON-RPC server (`http://127.0.0.1:<port>/mcp`), automatically passed in ACP `session/new.mcpServers` alongside `helix-memory` when enabled.
   - Works uniformly across all ACP agents (Antigravity, Claude Code, Codex, OMP, DeepSeek, Devin).
   - **Tools exposed**:
     - `browser_open(url)` — navigate and return title, URL, and compact interactive element snapshot
     - `browser_snapshot()` — list visible interactive elements (`@e1`, `@e2`, …) and page text
     - `browser_click(target)` — click by `@ref` or CSS selector
     - `browser_type(target, text, submit?)` — fill input and optionally press Enter
     - `browser_scroll(direction, amount?)` — scroll page
     - `browser_screenshot()` — capture viewport PNG (updates UI panel & returns image/path)
     - `browser_back()` / `browser_forward()` / `browser_wait(ms_or_selector)`
     - `browser_eval(script)` — evaluate JS expression

3. **Frontend UI (`src/components/BrowserPanel.tsx`, `src/components/SettingsModal.tsx`, `src/components/SessionView.tsx`)**
   - **Right-hand `Browser` tab** in `SessionView`:
     - Address bar (`URL` + Go, Back, Forward, Reload, Screenshot, and **Show/Pop-out Window** toggle).
     - Live viewport preview (updates automatically as the agent navigates/clicks) + collapsible action log below.
   - **Settings → Browser tab**:
     - Enable/disable Browser MCP tools, Headless vs Visible window mode, custom Chrome/Edge path (with auto-detect), and optional domain allowlist/confirmation setting.

### Phased Rollout & Testing
- **Phase 1 (UI Polish)**: Apply the 5 UI improvements above + Vitest component tests.
- **Phase 2 (Browser Engine + CDP)**: Implement `crates/helix-core/src/browser/` (`cdp.rs`, Chromium detection, isolated profile) + Rust tests with a mock CDP WebSocket server.
- **Phase 3 (Browser MCP Server + ACP Wiring)**: Implement `browser/mcp.rs`, register `helix-browser` in `session/new.mcpServers`, add Tauri commands (`browser_open`, `browser_back`, `browser_forward`, `browser_reload`, `browser_screenshot`, `browser_close`) + full Rust MCP integration tests covering both `MemoryMcpServer` and `BrowserMcpServer`.
- **Phase 4 (BrowserPanel + Settings → Browser)**: Build `BrowserPanel.tsx`, wire live `browser-update` events in `SessionView.tsx`, add Settings → Browser tab + full React/Vitest tests.
