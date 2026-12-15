# Getting Started & Installation

Helix is a local-first desktop and mobile/web harness for orchestrating **ACP (Agent Client Protocol)** coding agents. It combines a **Tauri v2** desktop app, a **React 19 + TypeScript** UI, and a **Rust + SQLite** backend (`helix-core` and `helix-server`).

![Helix main workspace](media/shot-getting-started-workspace.png)

---

## Download & Install the Desktop App

Download the latest precompiled desktop installer from [GitHub Releases](https://github.com/jodendaal/helix-acp-harness/releases/latest):

1. Choose either the **NSIS installer** (`Helix_<version>_x64-setup.exe`) or the **MSI installer** (`Helix_<version>_x64_en-US.msi`).
2. Run the installer and launch **Helix** from the Start Menu.
3. Future releases are delivered automatically through the built-in updater (**Settings → About**).

> **Tip:** Want Helix ready when you sign in? Enable **Start with Windows** under **Settings → Chat**.

---

## Run the Headless Web Server (Optional)

If you want to access Helix from another browser or phone, you have two options:

1. **Embedded Remote Access (zero CLI setup)**: Inside the desktop app, open **Backends & Paired Devices → Remote Access (This Machine)** and toggle **Enable remote access server** on.
2. **Standalone `helix-server` Binary**: On an always-on host, run the precompiled `helix-server` binary with the bundled web UI directory:

```bash
helix-server --host 0.0.0.0 --port 7878 --static-dir ./dist
```

See [Remote Access, Headless Server & Mobile PWA](remote-headless-pwa) for pairing instructions, environment variables, and PWA installation.

---

## Your First Workspace: Projects vs. Quick Chats

Helix organizes sessions in two ways from the left sidebar:

1. **Projects**: Ideal for repositories and recurring work. Each project defines:
   - **Working Directory (`working_dir`)**: Passed as `cwd` to ACP `session/new` and `StdioTransport::spawn` (falling back to the agent's `working_dir` or app directory if unset).
   - **Instructions**: Project-wide system instructions injected into sessions.
   - **Skills**: Reusable prompt/instruction snippets scoped to the project.
   - **Default Agent & Config Options**: Default ACP agent connection, model, and permission policy.
2. **Quick Chats**: Standalone sessions not tied to a project—great for one-off questions or quick experiments. Configure their default approval policy under **Settings → Chat → Quick Chats → Quick chat tool permissions**.

### Sidebar Navigation & Filtering
- Toggle between **Grouped** and **Recent** views.
- **Pin** important chats to keep them at the top.
- Filter sessions by status: **All**, **Working**, or **Needs approval**.
- Press `Ctrl+K` to open the **Command Palette** and jump to any project, session, or action.

---

## Mastering the Chat Composer

### File Mentions & Attachments
- Type `@` to autocomplete workspace files directly into your prompt.
- Attach, paste, or drag-and-drop **images, code/text files, audio, PDFs, and binaries** (up to **20 MB** per file). Helix sends native image/audio blocks when supported by the agent, with automatic staged file or embedded resource fallbacks.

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
| `/team [goal]` | Enable **Agent Teamwork** and open the role roster |
| `/rename [title]` | Rename the current session |
| `/new` | Start a new session |
| `/copy` | Copy the last assistant reply |

Agent-advertised ACP commands also appear automatically in the `/` menu.

### Quotes, Side Questions & Tiled Layouts
- **Quote to Composer (`Ctrl+L`)**: Highlight any text in a reply to quote it into your next prompt.
- **Side Question (`Ctrl+E` or `/btw`)**: Ask a quick follow-up in a separate session without interrupting the main thread.
- **Tiled Layouts**: Switch between **Single**, **Split** (2 panes), and **Grid** (up to 4 panes) with draggable resize splitters.

---

## Keyboard Shortcuts & Desktop Features

Open **Settings** (`Ctrl+,`) to customize:
- **Appearance**: Toggle **Dark Mode** on or off.
- **Chat**: Configure **Preferred shell**, **Quick chat tool permissions**, and **Start with Windows** (on Windows desktop).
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
