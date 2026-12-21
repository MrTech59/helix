# Getting Started & Installation

Helix is a local-first desktop and mobile/web harness for orchestrating **ACP (Agent Client Protocol)** coding agents. It combines a **Tauri v2** desktop app, a **React 19 + TypeScript** UI, and a **Rust + SQLite** backend (`helix-core` and `helix-server`).

![Helix main workspace](media/shot-getting-started-workspace.png)

---

## Quick Install (One Command)

### Desktop App

**macOS & Linux** (installs `.dmg` on macOS, or `.deb` / `.rpm` / `.AppImage` on Linux):

```bash
curl -fsSL https://toolsmith-dev.github.io/helix/install.sh | bash -s -- --desktop
```

**Windows (PowerShell)**:

```powershell
& ([scriptblock]::Create((irm https://toolsmith-dev.github.io/helix/install.ps1))) -Desktop
```

Or download installers manually from [GitHub Releases](https://github.com/toolsmith-dev/helix/releases/latest):

- **macOS**: `Helix_<version>_aarch64.dmg` (Apple Silicon) or `Helix_<version>_x64.dmg` (Intel)
- **Linux**: `Helix_<version>_amd64.deb`, `Helix_<version>_amd64.AppImage`, or `Helix-<version>-1.x86_64.rpm`
- **Windows**: `Helix_<version>_x64-setup.exe` (NSIS) or `Helix_<version>_x64_en-US.msi` (MSI)

Future releases are delivered automatically through the built-in updater (**Settings → About**).

> **Note (Unsigned Releases):** Desktop installers are not currently code-signed.
> - **macOS:** If Gatekeeper reports that Helix cannot be verified or is damaged, run `xattr -cr /Applications/Helix.app` in Terminal (or allow it under **System Settings → Privacy & Security → Open Anyway**).
> - **Windows:** If Windows Defender SmartScreen appears on first run, click **More info → Run anyway**.

> **Tip:** Want Helix ready when you sign in on Windows? Enable **Start with Windows** under **Settings → Chat**.

---

## Run the Headless Web Server (Optional)

If you want to access Helix from another browser or phone, you have two options:

1. **Embedded Remote Access (zero CLI setup)**: Inside the desktop app, open **Backends & Paired Devices → Remote Access (This Machine)** and toggle **Enable remote access server** on.
2. **Standalone `helix-server` (with autostart on reboot)**:

**Linux & macOS** (installs `helix-server` + web UI and sets up a `systemd` / `launchd` autostart service):

```bash
curl -fsSL https://toolsmith-dev.github.io/helix/install.sh | bash
```

**Windows (PowerShell)** (installs `helix-server` + web UI and registers a Windows autostart task):

```powershell
irm https://toolsmith-dev.github.io/helix/install.ps1 | iex
```

> Idle-only automatic updates and autostart on reboot are enabled by default (pass `--no-auto-update` on Linux/macOS or `-NoAutoUpdate` on Windows to opt out). You can also trigger updates anytime from **Settings → About** in the web UI.

### Next Steps: Pair Your Browser, Phone, or Desktop App

At the end of the install, the script automatically prints your **Server URL**, one-time **Pairing code**, clickable **Pairing URL**, and a **terminal QR code**:

1. **Connect from a Browser or Phone**: Open the printed `http://<server-ip>:7878/?pair=<CODE>` URL or scan the QR code with your phone camera.
2. **Connect from the Helix Desktop App**: Open **Backends & Paired Devices → Pair a remote Helix server**, paste the **Server URL** (`http://<server-ip>:7878`) and **Pairing code** (e.g. `ABCD-1234`), and click **Pair & Connect**.
3. **Pair another device anytime later**: Run `helix-server pair` on the server to mint a fresh 10-minute pairing code and QR code without restarting the server (or `helix-server pair --url http://<tailscale-ip>:7878` to customize the URL).

See [Remote Access, Headless Server & Mobile PWA](remote-headless-pwa) for service commands, updates, environment variables, and PWA installation.

---

## Your First Workspace: Projects vs. Quick Chats

Helix organizes sessions in two ways from the left sidebar:

1. **Projects**: Ideal for repositories and recurring work. Each project defines:
   - **Working Directory (`working_dir`)**: Passed as `cwd` to ACP `session/new` and `StdioTransport::spawn` (falling back to the agent's `working_dir` or app directory if unset).
   - **Instructions**: Project-wide system instructions injected into sessions.
   - **Skills**: Reusable prompt/instruction snippets scoped to the project.
   - **Default Agent & Config Options**: Default ACP agent connection, model, and permission policy.
2. **Quick Chats**: Standalone sessions not tied to a project, great for one-off questions or quick experiments. Configure their default approval policy under **Settings → Chat → Quick Chats → Quick chat tool permissions**.

### Sidebar Navigation & Filtering
- Toggle between **Grouped** and **Recent** views.
- **Pin** important chats to keep them at the top.
- Filter sessions by status: **All**, **Working**, or **Needs approval**.
- Press `Ctrl+K` to open the **Command Palette** and jump to any project, session, or action.

---

## Mastering the Chat Composer

### File Mentions, Skills, Macros & Attachments
- Type `@` to autocomplete workspace files directly into your prompt.
- Type `$` to insert **ACP Agent Skills** as compact chat chips (`Settings → Skills`).
- Type `!` to expand **Global Chat Macros** (`Settings → Macros`).
- Attach, paste, or drag-and-drop **images, code/text files, audio, PDFs, and binaries** (up to **20 MB** per file) with inline preview lightbox.
- Queue follow-up prompts while an agent is working using the **Pending Messages Queue** (with **Send Now** and remove controls).
- On desktop, click the microphone button for offline **Local Voice Dictation (Parakeet v3)** with microphone picker and quick switcher.

### Slash Commands
Type `/` in the composer to open the slash command picker:

| Command | Action |
|---|---|
| `/model [model]` | Switch the active model via ACP `configOptions` |
| `/effort [level]` / `/thinking [level]` | Adjust reasoning / thought level |
| `/mode [mode]` | Switch agent mode (when advertised by ACP `configOptions`) |
| `/resume [session]` | Browse and resume external agent sessions (`session/list`, `session/resume`, `session/load`) |
| `/btw <question>` | Open a **Side Question** (`Ctrl+E`) in a tiled pane with parent context |
| `/browse <url>` | Open a URL in the **Integrated Browser** panel |
| `/team [goal]` | Enable **Agent Teamwork** (Auto Team or custom roster) |
| `/link` / `/pr` | Link GitHub or Azure DevOps issues and pull requests to the session |
| `/rename [title]` | Rename the current session |
| `/new` | Start a new session |
| `/copy` | Copy the last assistant reply |

Agent-advertised ACP commands also appear automatically in the `/` menu.

### Quotes, Side Questions, Tiled Layouts & Pop-Out Windows
- **Quote to Composer (`Ctrl+L`)**: Highlight any text in a reply to quote it into your next prompt.
- **Side Question (`Ctrl+E` or `/btw`)**: Ask a quick follow-up in a separate session without interrupting the main thread.
- **Tiled Layouts & Pop-Out Windows**: Switch between **Single**, **Split** (2 panes), and **Grid** (up to 4 panes) with draggable splitters, or pop any chat session out into its own native window and dock it back anytime.

---

## Keyboard Shortcuts, Themes & Desktop Features

Open **Settings** (`Ctrl+,`) to customize:
- **Appearance & Themes**: Switch between built-in themes (**Tron Grid** default, and more), build **Custom User Themes** with in-app **glassmorphism**, or describe a look in the **AI Theme Designer**.
- **Chat**: Configure **Preferred shell**, **Quick chat tool permissions**, and **Start with Windows** (on Windows desktop).
- **Storage**: Manage SQLite database size with preventive caps and **Auto-Retention** policies under **Settings → Storage**.
- **Desktop Tray & Updates**: Closing the desktop window minimizes to the system tray (double-click or right-click **Open Helix** / **Quit**). Check for updates under **Settings → About**.

| Shortcut | Action |
|---|---|
| `Ctrl+K` | Open command palette / search |
| `Ctrl+,` | Open Settings |
| `Ctrl+L` | Quote highlighted text into composer |
| `Ctrl+E` | Open Side Question (`/btw`) |
| `Enter` | Send message |
| `Shift+Enter` | Insert new line in message |
| `/` | Trigger slash command picker |
| `@` | Mention workspace files |

### Watch It in Action
- **Demo Video**: `media/demo-unified-harness.mp4` (Poster: `media/demo-unified-harness-poster.png`)
