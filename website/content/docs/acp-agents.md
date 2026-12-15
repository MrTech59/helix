# Configuring ACP Agents & Transports

Helix communicates with AI coding agents using the **Agent Client Protocol (ACP)**. Instead of maintaining separate integrations for each tool, you configure your agents once under **Settings → ACP Agents** (`Ctrl+,`) and use them across Projects, Quick Chats, and Agent Teamwork.

![Settings ACP Agents panel](media/shot-acp-agents-settings.png)

---

## Supported ACP Transports

Helix supports four transport types (`Transport` in `helix-core`):

1. **`stdio`**: Spawns a local subprocess (or `ssh` command) and communicates over standard input/output. Helix passes the project's `working_dir` as `cwd` to `StdioTransport::spawn` and ACP `session/new`.
2. **`http`**: Connects to an ACP agent exposed over HTTP + SSE.
3. **`websocket`**: Connects to an ACP agent over WebSocket.
4. **`hermes-gateway`**: Connects to a remote **Hermes** HTTP/WebSocket gateway with login/token authentication support.

---

## Built-in ACP Agent Presets

In **Settings → ACP Agents**, click a preset to pre-fill its transport, command, and arguments:

| Preset | Transport | Default Command / Mode |
|---|---|---|
| **Antigravity** | `stdio` | `agy acp` |
| **Claude Code** | `stdio` | `npx -y @agentclientprotocol/claude-agent-acp` |
| **Codex** | `stdio` | `npx -y @zed-industries/codex-acp` |
| **Hermes (Local)** | `stdio` | `hermes acp` |
| **Hermes (Remote HTTP Gateway)** | `hermes-gateway` | Gateway URL + token/login |
| **Hermes (Remote SSH)** | `stdio` | `ssh -T <target> hermes acp` |
| **OpenCode** | `stdio` | `opencode acp` |
| **Oh My Pi (OMP)** | `stdio` | `omp acp` |
| **Devin CLI** | `stdio` | `devin acp` |
| **Devin Desktop** | `stdio` | `<local binary> acp` |
| **Gemini CLI** | `stdio` | `npx -y @google/gemini-cli --acp` |
| **DeepSeek Harness** | `stdio` | `<local binary> --profile acp` |

You can also create a **Custom JSON** agent configuration with custom commands, arguments, environment variables, and working directory overrides.

---

## Environment Variables & Secrets Vault

When an ACP agent requires API keys or tokens in its environment:
1. Open **Settings → Secrets** to store sensitive values in Helix's encrypted **Secrets** vault (`SecretStore`).
2. Reference vault secrets in your agent's environment key-value rows instead of pasting plaintext keys into config files.

---

## Testing Connections & Setting Defaults

After configuring an agent:
1. Click **Test** to verify Helix can initialize the ACP handshake and list advertised `configOptions` (models, modes, reasoning levels).
2. Set a **Project Default Agent** under your Project's configuration tab, or pick an agent per session when starting a Quick Chat.
3. Configure default `configOptions` (such as default model or thinking effort) so every new session starts with your preferred settings.

---

## Live Session Controls & Resuming Sessions

### Dynamic `configOptions`
During an active session, Helix reads the agent's advertised `configOptions` and exposes them both in the UI and as slash commands:
- `/model [model]` — Switch models mid-conversation without restarting the session.
- `/effort [level]` or `/thinking [level]` — Adjust reasoning effort.
- `/mode [mode]` — Switch agent modes when supported.

### Resuming External Sessions (`/resume`)
If an ACP agent supports `session/list`, `session/resume`, or `session/load`, type `/resume` (or `/resume <query>`) in the composer to browse previous sessions from that agent and load them directly into Helix.

### Demo Video
- **Unified Multi-Harness Workspace**: `media/demo-unified-harness.mp4` (Poster: `media/demo-unified-harness-poster.png`)
