# Helix ACP Harness — Agent Guidelines

## Project Structure
- `src/`: React + TypeScript + Vite + Tailwind CSS frontend (`src/backend.ts` abstracts Tauri local vs. remote HTTP/WebSocket transport; `src/api.ts` wraps RPC calls; `src/components/` contains UI components).
- `crates/helix-core/`: Shared Rust library (`src/acp/` ACP transports/protocol/client, `src/db.rs`, `src/models.rs`, `src/auth.rs` pairing/device tokens, `src/events.rs`, `src/service.rs`, `migrations/`).
- `crates/helix-server/`: Headless multi-OS Axum HTTP/WebSocket server binary (`--host`, `--port`, `--db`, `--static-dir`) that serves remote desktop clients and mobile/web browsers.
- `src-tauri/`: Tauri v2 desktop wrapper around `helix-core`.

## Testing Policy
- **Always add tests for any new feature or bug fix as we go**:
  - Backend / ACP / database / command changes must include Rust tests.
  - Frontend / API / component changes must include React / TypeScript tests.
- **Rust test placement**:
  - Always place Rust tests in separate files under `tests/` (`crates/helix-core/tests/`, `crates/helix-server/tests/`, `src-tauri/tests/`).
  - Do **not** add `#[cfg(test)] mod tests` blocks inside main Rust source files.
- **Verification commands**:
  - Frontend tests: `npm test`
  - Frontend typecheck + build: `npm run build`
  - Rust workspace tests: `cargo test --workspace`

## Key Conventions
- **Tauri v2 `invoke` arguments**: Tauri v2 automatically converts Rust `snake_case` command parameter names to `camelCase` on the JS side (`projectId`, `sessionId`, `agentConnectionId`, `workingDir`, `configId`, etc.). Always match `camelCase` in `src/api.ts`.
- **Project `working_dir`**: Working directory is configured per project (falling back to agent `working_dir`/`cwd` or the app working directory) and passed as `cwd` to ACP `session/new` and `StdioTransport::spawn`.
- **ACP sessions & config options**: `AcpSessionManager` caches active `AcpClient` instances per session, streams `session/update` notifications (`agent_message_chunk`), and exposes `session/new` `configOptions` and `session/set_config_option` to the chat UI.
- **Settings CRUD UI pattern**: Never place inline create/edit forms directly above or inside item lists in Settings panels (it is cluttered and confusing). Follow the `SecretsPanel` pattern: display the list of existing items with an **Add** button (and per-item Edit/Delete actions) that opens a dedicated modal dialog (`createPortal` to `document.body`) for creating or editing items.
- **Custom dropdowns (`SearchableConfigSelect`)**: Never use native HTML `<select>` elements for dropdowns in the UI. Always use `SearchableConfigSelect` (`src/components/SearchableConfigSelect.tsx`) so dropdowns match the app's themed popover styling, keyboard handling, and search behavior. When rendering `SearchableConfigSelect` inside a portaled modal, keep the modal backdrop below `z-[100]` (e.g., `z-[60]` or `z-[70]`) so the `z-[100]` select popover always renders above the modal.
- **Closing GitHub issues**: When committing or opening a PR that completes a GitHub issue, include a closing keyword (`Closes #<number>` or `Fixes #<number>`) in the commit message or PR body—repeating the keyword for each issue (e.g., `Closes #44, Closes #52`, not `Closes #44, #52`)—so GitHub auto-closes the issues when merged/pushed to `main`.
