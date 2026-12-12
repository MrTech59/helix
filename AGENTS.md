# Helix ACP Harness — Agent Guidelines

## Project Structure
- `src/`: React + TypeScript + Vite + Tailwind CSS frontend (`src/api.ts` wraps Tauri v2 `invoke` calls; `src/components/` contains UI components).
- `src-tauri/`: Rust + Tauri v2 backend (`src/acp/` handles ACP JSON-RPC transports, protocol, and client; `src/db.rs` and `migrations/` manage SQLite; `src/commands.rs` exposes Tauri commands).

## Testing Policy
- **Always add tests for any new feature or bug fix as we go**:
  - Backend / ACP / database / command changes must include Rust tests.
  - Frontend / API / component changes must include React / TypeScript tests.
- **Rust test placement**:
  - Always place Rust tests in separate files under `src-tauri/tests/` (e.g., `acp_protocol_tests.rs`, `acp_client_tests.rs`, `db_migrations_tests.rs`, `commands_helpers_tests.rs`).
  - Do **not** add `#[cfg(test)] mod tests` blocks inside main Rust source files in `src-tauri/src/`.
- **Verification commands**:
  - Frontend tests: `npm test`
  - Frontend typecheck + build: `npm run build`
  - Rust tests: `cargo test --manifest-path src-tauri/Cargo.toml`

## Key Conventions
- **Tauri v2 `invoke` arguments**: Tauri v2 automatically converts Rust `snake_case` command parameter names to `camelCase` on the JS side (`projectId`, `sessionId`, `agentConnectionId`, `workingDir`, `configId`, etc.). Always match `camelCase` in `src/api.ts`.
- **Project `working_dir`**: Working directory is configured per project (falling back to agent `working_dir`/`cwd` or the app working directory) and passed as `cwd` to ACP `session/new` and `StdioTransport::spawn`.
- **ACP sessions & config options**: `AcpSessionManager` caches active `AcpClient` instances per session, streams `session/update` notifications (`agent_message_chunk`), and exposes `session/new` `configOptions` and `session/set_config_option` to the chat UI.
