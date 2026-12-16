use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex as StdMutex};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::{query, query_as};
use tokio::io::AsyncReadExt;
use tokio::process::Command;
use tokio::sync::{oneshot, watch};
use uuid::Uuid;

use crate::db::Db;

const TERMINAL_CONFIG_KEY: &str = "terminal_config";
const DEFAULT_OUTPUT_BYTE_LIMIT: usize = 256 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DetectedShell {
    pub id: String,
    pub name: String,
    pub executable: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TerminalConfig {
    pub preferred_shell: String,
}

impl Default for TerminalConfig {
    fn default() -> Self {
        Self {
            preferred_shell: "auto".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TerminalExitStatus {
    pub exit_code: Option<i32>,
    pub signal: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TerminalOutput {
    pub output: String,
    pub truncated: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exit_status: Option<TerminalExitStatus>,
}

fn find_in_path(candidates: &[&str]) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        for cand in candidates {
            let full = dir.join(cand);
            if full.is_file() {
                return Some(full);
            }
        }
    }
    None
}

pub fn detect_available_shells() -> Vec<DetectedShell> {
    let mut shells = Vec::new();

    #[cfg(windows)]
    {
        if let Some(p) = find_in_path(&["pwsh.exe", "pwsh"]) {
            shells.push(DetectedShell {
                id: "pwsh".to_string(),
                name: "PowerShell 7".to_string(),
                executable: p.to_string_lossy().to_string(),
            });
        }

        if let Some(p) = find_in_path(&["powershell.exe", "powershell"]) {
            shells.push(DetectedShell {
                id: "powershell".to_string(),
                name: "Windows PowerShell".to_string(),
                executable: p.to_string_lossy().to_string(),
            });
        } else {
            let sys_ps = PathBuf::from(r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe");
            if sys_ps.is_file() {
                shells.push(DetectedShell {
                    id: "powershell".to_string(),
                    name: "Windows PowerShell".to_string(),
                    executable: sys_ps.to_string_lossy().to_string(),
                });
            }
        }

        if let Some(p) = find_in_path(&["cmd.exe", "cmd"]) {
            shells.push(DetectedShell {
                id: "cmd".to_string(),
                name: "Command Prompt".to_string(),
                executable: p.to_string_lossy().to_string(),
            });
        } else {
            let sys_cmd = PathBuf::from(r"C:\Windows\System32\cmd.exe");
            if sys_cmd.is_file() {
                shells.push(DetectedShell {
                    id: "cmd".to_string(),
                    name: "Command Prompt".to_string(),
                    executable: sys_cmd.to_string_lossy().to_string(),
                });
            }
        }

        let git_bash_candidates = [
            PathBuf::from(r"C:\Program Files\Git\bin\bash.exe"),
            PathBuf::from(r"C:\Program Files\Git\usr\bin\bash.exe"),
            PathBuf::from(r"C:\Program Files (x86)\Git\bin\bash.exe"),
        ];
        let mut git_bash = find_in_path(&["bash.exe", "bash"]).filter(|p| {
            let lower = p.to_string_lossy().to_ascii_lowercase();
            !lower.contains(r"\windows\system32\bash.exe")
        });
        if git_bash.is_none() {
            git_bash = git_bash_candidates.into_iter().find(|p| p.is_file());
        }
        if let Some(p) = git_bash {
            shells.push(DetectedShell {
                id: "bash".to_string(),
                name: "Git Bash".to_string(),
                executable: p.to_string_lossy().to_string(),
            });
        }
    }

    #[cfg(not(windows))]
    {
        for (id, name, bins, fallbacks) in [
            (
                "zsh",
                "Zsh",
                &["zsh"][..],
                &["/bin/zsh", "/usr/bin/zsh", "/opt/homebrew/bin/zsh", "/usr/local/bin/zsh"][..],
            ),
            (
                "bash",
                "Bash",
                &["bash"][..],
                &["/bin/bash", "/usr/bin/bash", "/opt/homebrew/bin/bash", "/usr/local/bin/bash"][..],
            ),
            ("sh", "POSIX sh", &["sh"][..], &["/bin/sh", "/usr/bin/sh"][..]),
            (
                "fish",
                "Fish",
                &["fish"][..],
                &["/opt/homebrew/bin/fish", "/usr/local/bin/fish", "/usr/bin/fish"][..],
            ),
            (
                "pwsh",
                "PowerShell",
                &["pwsh"][..],
                &["/opt/homebrew/bin/pwsh", "/usr/local/bin/pwsh", "/usr/bin/pwsh"][..],
            ),
        ] {
            let found = find_in_path(bins).or_else(|| {
                fallbacks
                    .iter()
                    .map(PathBuf::from)
                    .find(|p| p.is_file())
            });
            if let Some(p) = found {
                shells.push(DetectedShell {
                    id: id.to_string(),
                    name: name.to_string(),
                    executable: p.to_string_lossy().to_string(),
                });
            }
        }
    }

    shells
}

pub async fn load_terminal_config(db: &Db) -> TerminalConfig {
    let row: Option<(String,)> = query_as("SELECT value FROM app_settings WHERE key = ?")
        .bind(TERMINAL_CONFIG_KEY)
        .fetch_optional(db)
        .await
        .ok()
        .flatten();
    if let Some((json_str,)) = row {
        if let Ok(cfg) = serde_json::from_str::<TerminalConfig>(&json_str) {
            if !cfg.preferred_shell.trim().is_empty() {
                return cfg;
            }
        }
    }
    TerminalConfig::default()
}

pub async fn save_terminal_config(
    db: &Db,
    config: TerminalConfig,
) -> Result<TerminalConfig, String> {
    let normalized = TerminalConfig {
        preferred_shell: if config.preferred_shell.trim().is_empty() {
            "auto".to_string()
        } else {
            config.preferred_shell.trim().to_string()
        },
    };
    let json_str = serde_json::to_string(&normalized).map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();
    query(
        "INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    )
    .bind(TERMINAL_CONFIG_KEY)
    .bind(&json_str)
    .bind(&now)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;
    Ok(normalized)
}

pub fn resolve_preferred_shell<'a>(
    config: &TerminalConfig,
    shells: &'a [DetectedShell],
) -> Option<&'a DetectedShell> {
    if config.preferred_shell != "auto" {
        if let Some(found) = shells.iter().find(|s| s.id == config.preferred_shell) {
            return Some(found);
        }
    }
    shells.first()
}

pub fn build_terminal_context(config: &TerminalConfig, shells: &[DetectedShell]) -> String {
    let os_label = std::env::consts::OS;
    let available = if shells.is_empty() {
        "none detected".to_string()
    } else {
        shells
            .iter()
            .map(|s| format!("{} ({})", s.id, s.executable))
            .collect::<Vec<_>>()
            .join(", ")
    };

    let preferred = resolve_preferred_shell(config, shells)
        .map(|s| format!("{} ({})", s.id, s.name))
        .unwrap_or_else(|| config.preferred_shell.clone());

    #[cfg(windows)]
    let os_hint = " Note: Running on Windows — do not use Unix `bash` unless Git Bash is explicitly targeted; prefer the configured Windows shell. For GUI apps like `explorer.exe`, launch detached or via `Start-Process`.";
    #[cfg(not(windows))]
    let os_hint = "";

    format!(
        "[Host Environment]\nOS: {}\nPreferred shell: {}\nAvailable shells: {}{}\n\n",
        os_label, preferred, available, os_hint
    )
}

#[derive(Default)]
struct OutputBuffer {
    bytes: Vec<u8>,
    truncated: bool,
    limit: usize,
}

impl OutputBuffer {
    fn new(limit: usize) -> Self {
        Self {
            bytes: Vec::new(),
            truncated: false,
            limit: limit.max(1),
        }
    }

    fn append(&mut self, chunk: &[u8]) {
        if chunk.is_empty() {
            return;
        }
        self.bytes.extend_from_slice(chunk);
        if self.bytes.len() > self.limit {
            let excess = self.bytes.len() - self.limit;
            self.bytes.drain(..excess);
            self.truncated = true;
        }
    }
}

struct ManagedTerminal {
    buffer: Arc<StdMutex<OutputBuffer>>,
    exit_rx: watch::Receiver<Option<TerminalExitStatus>>,
    kill_tx: Option<oneshot::Sender<()>>,
}

#[derive(Default)]
pub struct TerminalManager {
    terminals: StdMutex<HashMap<String, ManagedTerminal>>,
}

fn looks_like_shell_command_line(command: &str) -> bool {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return false;
    }
    if Path::new(trimmed).exists() {
        return false;
    }
    trimmed.contains(char::is_whitespace)
        || trimmed.contains('|')
        || trimmed.contains('&')
        || trimmed.contains(';')
        || trimmed.contains('>')
        || trimmed.contains('<')
}

fn is_explorer_executable(exe: &str) -> bool {
    let name = Path::new(exe)
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    matches!(name.as_str(), "explorer" | "explorer.exe")
}

impl TerminalManager {
    pub fn create(
        &self,
        command: String,
        args: Vec<String>,
        env: Vec<(String, String)>,
        cwd: Option<String>,
        output_byte_limit: Option<usize>,
        preferred_shell: Option<&DetectedShell>,
    ) -> Result<String, String> {
        let (program, final_args): (String, Vec<String>) =
            if args.is_empty() && looks_like_shell_command_line(&command) {
                if let Some(shell) = preferred_shell {
                    match shell.id.as_str() {
                        "pwsh" | "powershell" => (
                            shell.executable.clone(),
                            vec!["-NoProfile".to_string(), "-Command".to_string(), command],
                        ),
                        "cmd" => (
                            shell.executable.clone(),
                            vec!["/C".to_string(), command],
                        ),
                        _ => (
                            shell.executable.clone(),
                            vec!["-c".to_string(), command],
                        ),
                    }
                } else {
                    #[cfg(windows)]
                    {
                        (
                            "cmd.exe".to_string(),
                            vec!["/C".to_string(), command],
                        )
                    }
                    #[cfg(not(windows))]
                    {
                        (
                            "sh".to_string(),
                            vec!["-c".to_string(), command],
                        )
                    }
                }
            } else {
                (command, args)
            };

        let mut cmd = Command::new(&program);
        cmd.args(&final_args)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());

        if let Some(dir) = cwd {
            if !dir.trim().is_empty() {
                cmd.current_dir(dir);
            }
        }
        let override_path = env
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case("PATH"))
            .map(|(_, v)| v.clone());
        for (k, v) in env {
            cmd.env(k, v);
        }
        if let Some(enriched_path) =
            crate::acp::transports::enriched_process_path(override_path.as_deref())
        {
            cmd.env("PATH", enriched_path);
        }

        #[cfg(windows)]
        {
            if !is_explorer_executable(&program) {
                const CREATE_NO_WINDOW: u32 = 0x08000000;
                cmd.creation_flags(CREATE_NO_WINDOW);
            }
        }

        let mut child = cmd.spawn().map_err(|e| format!("Failed to spawn '{}': {}", program, e))?;
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let limit = output_byte_limit.unwrap_or(DEFAULT_OUTPUT_BYTE_LIMIT);
        let buffer = Arc::new(StdMutex::new(OutputBuffer::new(limit)));
        let (exit_tx, exit_rx) = watch::channel(None);
        let (kill_tx, mut kill_rx) = oneshot::channel();

        if let Some(mut out) = stdout {
            let buf = buffer.clone();
            tokio::spawn(async move {
                let mut chunk = [0u8; 4096];
                while let Ok(n) = out.read(&mut chunk).await {
                    if n == 0 {
                        break;
                    }
                    if let Ok(mut guard) = buf.lock() {
                        guard.append(&chunk[..n]);
                    }
                }
            });
        }

        if let Some(mut err) = stderr {
            let buf = buffer.clone();
            tokio::spawn(async move {
                let mut chunk = [0u8; 4096];
                while let Ok(n) = err.read(&mut chunk).await {
                    if n == 0 {
                        break;
                    }
                    if let Ok(mut guard) = buf.lock() {
                        guard.append(&chunk[..n]);
                    }
                }
            });
        }

        tokio::spawn(async move {
            let status = tokio::select! {
                res = child.wait() => res.ok(),
                _ = &mut kill_rx => {
                    let _ = child.kill().await;
                    child.wait().await.ok()
                }
            };
            let exit_status = match status {
                Some(s) => {
                    #[cfg(unix)]
                    let signal = {
                        use std::os::unix::process::ExitStatusExt;
                        s.signal().map(|sig| sig.to_string())
                    };
                    #[cfg(not(unix))]
                    let signal = None;
                    TerminalExitStatus {
                        exit_code: s.code(),
                        signal,
                    }
                }
                None => TerminalExitStatus {
                    exit_code: None,
                    signal: None,
                },
            };
            let _ = exit_tx.send(Some(exit_status));
        });

        let id = Uuid::new_v4().to_string();
        if let Ok(mut map) = self.terminals.lock() {
            map.insert(
                id.clone(),
                ManagedTerminal {
                    buffer,
                    exit_rx,
                    kill_tx: Some(kill_tx),
                },
            );
        }
        Ok(id)
    }

    pub fn output(&self, terminal_id: &str) -> Result<TerminalOutput, String> {
        let map = self
            .terminals
            .lock()
            .map_err(|_| "Terminal lock poisoned".to_string())?;
        let term = map
            .get(terminal_id)
            .ok_or_else(|| format!("Unknown terminalId: {}", terminal_id))?;
        let buf = term
            .buffer
            .lock()
            .map_err(|_| "Terminal buffer lock poisoned".to_string())?;
        let exit_status = term.exit_rx.borrow().clone();
        Ok(TerminalOutput {
            output: String::from_utf8_lossy(&buf.bytes).to_string(),
            truncated: buf.truncated,
            exit_status,
        })
    }

    pub async fn wait_for_exit(&self, terminal_id: &str) -> Result<TerminalExitStatus, String> {
        let mut rx = {
            let map = self
                .terminals
                .lock()
                .map_err(|_| "Terminal lock poisoned".to_string())?;
            let term = map
                .get(terminal_id)
                .ok_or_else(|| format!("Unknown terminalId: {}", terminal_id))?;
            term.exit_rx.clone()
        };

        if let Some(status) = rx.borrow().clone() {
            return Ok(status);
        }
        while rx.changed().await.is_ok() {
            if let Some(status) = rx.borrow().clone() {
                return Ok(status);
            }
        }
        Err(format!("Terminal {} closed unexpectedly", terminal_id))
    }

    pub async fn kill(&self, terminal_id: &str) -> Result<(), String> {
        let kill_tx = {
            let mut map = self
                .terminals
                .lock()
                .map_err(|_| "Terminal lock poisoned".to_string())?;
            let term = map
                .get_mut(terminal_id)
                .ok_or_else(|| format!("Unknown terminalId: {}", terminal_id))?;
            term.kill_tx.take()
        };
        if let Some(tx) = kill_tx {
            let _ = tx.send(());
        }
        Ok(())
    }

    pub async fn release(&self, terminal_id: &str) -> Result<(), String> {
        let removed = {
            let mut map = self
                .terminals
                .lock()
                .map_err(|_| "Terminal lock poisoned".to_string())?;
            map.remove(terminal_id)
        };
        let Some(mut term) = removed else {
            return Err(format!("Unknown terminalId: {}", terminal_id));
        };
        if let Some(tx) = term.kill_tx.take() {
            let _ = tx.send(());
        }
        Ok(())
    }
}
