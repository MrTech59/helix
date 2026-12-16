# Remote Access, Headless Server & Mobile PWA

Helix is built to survive disconnects, sleep cycles, and device switches. You can expose your desktop Helix instance over your LAN/Tailscale or run the standalone **`helix-server`** binary on Linux, macOS, or Windows.

![Backends and Paired Devices modal](media/shot-backends-remote-access.png)

---

## Option 1: Embedded Remote Access (Inside Desktop App)

If you already run the Helix desktop app and want to check in from your phone or another browser:

1. Open **Backends & Paired Devices**.
2. Under **Remote Access (This Machine)**, toggle **Enable remote access server** on.
3. Choose the **Bind address**:
   - `127.0.0.1` — Localhost only
   - `0.0.0.0` — All interfaces / LAN (use with Tailscale or a trusted local network)
4. Set the **Port** (default: `7878`) and click **Apply bind & port**.
5. Click **Generate pairing code** to get a one-time pairing URL and QR code, or copy the **Local URL**.

You can view and revoke **Paired devices** at any time from the same panel.

---

## Option 2: Standalone Headless Server (`helix-server`)

For headless Linux boxes, home servers, or cloud VMs (no GUI libraries, Rust, or Node toolchain required), download the standalone archive from [GitHub Releases](https://github.com/jodendaal/helix-acp-harness/releases/latest):

- **Linux (x64)**: `helix-server-linux-x64.tar.gz`
- **macOS (Apple Silicon)**: `helix-server-macos-arm64.tar.gz`
- **macOS (Intel)**: `helix-server-macos-x64.tar.gz`
- **Windows (x64)**: `helix-server-windows-x64.zip`

Each archive includes the `helix-server` binary and the pre-built `dist/` web UI. `helix-server` automatically detects `./dist` next to the binary (or in the current working directory), so no `--static-dir` flag is needed:

```bash
# Quick start on a headless Linux box
curl -LO https://github.com/jodendaal/helix-acp-harness/releases/latest/download/helix-server-linux-x64.tar.gz
tar -xzf helix-server-linux-x64.tar.gz
cd helix-server-linux-x64
./helix-server --host 0.0.0.0 --port 7878

# Or configure via environment variables
HELIX_HOST=0.0.0.0 HELIX_PORT=7878 HELIX_DB=/var/lib/helix/helix-server.db ./helix-server
```

On startup, `helix-server` prints the listening URL, database path, secret store backend, a one-time **Pairing code**, a **Pairing URL** (`http://<host>:7878/?pair=<CODE>`), and a **terminal QR code**.

### CLI Flags & Environment Variables

| Flag | Environment Variable | Default | Description |
|---|---|---|---|
| `--host` | `HELIX_HOST` | `127.0.0.1` | Bind address (`0.0.0.0` for LAN / Tailscale access) |
| `--port` | `HELIX_PORT` | `7878` | HTTP & WebSocket server port |
| `--db` | `HELIX_DB` | `helix-server.db` | SQLite database path |
| `--static-dir` | `HELIX_STATIC_DIR` | *(auto-detects `dist/`)* | Path to built web UI directory (`dist`) |
| `-h`, `--help` | — | — | Print CLI help |
| `-V`, `--version` | — | — | Print `helix-server` version |

---

## Pairing Browsers, Desktop Clients & Phones

Helix uses one-time pairing codes to issue **device-scoped Bearer tokens** for HTTP and WebSocket authentication:

- **QR Code / Pairing Link**: Scan the QR code or open `http://<host>:7878/?pair=<CODE>` in any mobile or desktop browser.
- **Manual Pairing**: In **Backends & Paired Devices → Pair a remote Helix server**, enter the Server URL, Pairing code (e.g. `ABCD-1234`), Device name, and optional Server name, then click **Pair & Connect**.
- **Switching Backends**: Desktop users can switch between **Local (This machine)** and any paired remote server from **Backends & Paired Devices**.

---

## Disconnect-Resilient Execution & Live Reconnect

When running against `helix-server` (or the embedded remote server):
- **Background Execution**: Chat prompts and **Agent Teamwork** runs continue executing on the server even if you close the browser tab or put your laptop to sleep. All messages, tool calls, plans, subagent outputs, and Teamwork runs are persisted to SQLite.
- **Automatic Live-State Hydration**: Reopening the browser or waking from sleep automatically reconnects the WebSocket and restores:
  - In-progress streaming text and **Thinking** blocks
  - Active tool call cards and subagent outputs
  - Live **ACP `plan` checklists** and **Teamwork** board snapshots
  - Sidebar `Working` indicators and any pending **permission approval** prompts

---

## Installing the Mobile PWA

![Helix Mobile PWA view](media/shot-mobile-pwa-chat.png)

Helix serves a web app manifest, service worker, and icons from `--static-dir` with full feature parity:
1. Open the paired Helix URL in Safari (iOS) or Chrome (Android).
2. Choose **Add to Home Screen** / **Install App**.
3. Launch Helix as a standalone mobile app with a sticky header, compact mobile composer, and responsive sidebar/drawers.

### Demo Video
- **Remote Headless Server & Mobile PWA Reconnect**: `media/demo-remote-headless.mp4` (Poster: `media/demo-remote-headless-poster.png`)
