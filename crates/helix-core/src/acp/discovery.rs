use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::process::Command;

#[cfg(not(windows))]
use crate::acp::transports::default_posix_search_dirs;
use crate::acp::transports::resolve_command_in_dirs;
use crate::models::AgentConnection;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DetectedAcpAgent {
    pub preset_id: String,
    pub label: String,
    pub command: String,
    pub args: Vec<String>,
    /// `"binary"`, `"app_bundle"`, or `"npx"`
    pub source: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    pub already_configured: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auth_hint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BulkAgentSpec {
    pub name: String,
    #[serde(default = "default_stdio_transport")]
    pub transport: String,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
}

fn default_stdio_transport() -> String {
    "stdio".to_string()
}

#[cfg(windows)]
const PLATFORM_EXTENSIONS: &[&str] = &[".exe", ".cmd", ".bat", ".com"];
#[cfg(not(windows))]
const PLATFORM_EXTENSIONS: &[&str] = &[];

/// Extra tool directories commonly missed by GUI apps, systemd units, or Windows services.
pub fn platform_extra_tool_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();

    #[cfg(windows)]
    {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            let appdata = PathBuf::from(appdata);
            dirs.push(appdata.join("npm"));
            dirs.push(appdata.join("pnpm"));
        }
        if let Some(local_app) = std::env::var_os("LOCALAPPDATA") {
            let local_app = PathBuf::from(local_app);
            dirs.push(local_app.join("pnpm"));
            dirs.push(local_app.join("Yarn").join("bin"));
            dirs.push(local_app.join("Programs").join("opencode"));
            dirs.push(local_app.join("Programs").join("hermes"));
            dirs.push(local_app.join("Programs").join("Antigravity").join("bin"));
            dirs.push(local_app.join("jcode").join("bin"));
            dirs.push(local_app.join("Volta").join("bin"));
            dirs.push(local_app.join("fnm_multishells"));
        }
        if let Some(profile) = std::env::var_os("USERPROFILE") {
            let home = PathBuf::from(profile);
            dirs.push(home.join(".opencode").join("bin"));
            dirs.push(home.join(".bun").join("bin"));
            dirs.push(home.join(".local").join("bin"));
            dirs.push(home.join(".cargo").join("bin"));
            dirs.push(home.join(".volta").join("bin"));
            dirs.push(home.join(".antigravity").join("bin"));
            dirs.push(home.join("scoop").join("shims"));
            dirs.push(home.join("AppData").join("Roaming").join("npm"));
        }
        if let Some(pf) = std::env::var_os("ProgramFiles") {
            dirs.push(PathBuf::from(pf).join("nodejs"));
        }
    }

    #[cfg(not(windows))]
    {
        let home = std::env::var_os("HOME").map(PathBuf::from);
        dirs.extend(default_posix_search_dirs(home.as_deref()));
        dirs.push(PathBuf::from("/home/linuxbrew/.linuxbrew/bin"));
        if let Some(h) = home {
            dirs.push(h.join(".pnpm"));
            dirs.push(h.join(".local").join("share").join("pnpm"));
            dirs.push(h.join(".yarn").join("bin"));
            dirs.push(h.join(".antigravity").join("bin"));
            dirs.push(h.join(".jcode").join("bin"));
        }
    }

    dirs
}

/// Probe the user's shell / OS registry PATH once per process so GUI apps and
/// headless services see tools installed in user profiles (e.g., `omp`, `agy`, `bun`, `nvm`).
fn probe_shell_path_dirs() -> Vec<PathBuf> {
    static CACHED: OnceLock<Vec<PathBuf>> = OnceLock::new();
    CACHED
        .get_or_init(|| {
            #[cfg(windows)]
            {
                let mut cmd = std::process::Command::new("powershell.exe");
                cmd.args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    "(@([Environment]::GetEnvironmentVariable('PATH','User'),[Environment]::GetEnvironmentVariable('PATH','Machine')) | Where-Object { $_ }) -join ';'",
                ]);
                use std::os::windows::process::CommandExt;
                const CREATE_NO_WINDOW: u32 = 0x08000000;
                cmd.creation_flags(CREATE_NO_WINDOW);
                cmd.stdin(std::process::Stdio::null())
                    .stderr(std::process::Stdio::null());
                if let Ok(out) = cmd.output() {
                    if out.status.success() {
                        let raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
                        if !raw.is_empty() {
                            return std::env::split_paths(&raw)
                                .filter(|p| !p.as_os_str().is_empty())
                                .collect();
                        }
                    }
                }
                Vec::new()
            }

            #[cfg(not(windows))]
            {
                let shell = std::env::var("SHELL")
                    .ok()
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| {
                        if cfg!(target_os = "macos") {
                            "/bin/zsh".to_string()
                        } else {
                            "/bin/bash".to_string()
                        }
                    });
                let start_marker = "__HELIX_PATH_START__";
                let end_marker = "__HELIX_PATH_END__";
                let script = format!(
                    "printf '%s\\n%s\\n%s\\n' '{}' \"$PATH\" '{}'",
                    start_marker, end_marker
                );
                let mut cmd = std::process::Command::new(&shell);
                cmd.args(["-lc", &script])
                    .stdin(std::process::Stdio::null())
                    .stderr(std::process::Stdio::null());
                if let Ok(out) = cmd.output() {
                    if out.status.success() {
                        let raw = String::from_utf8_lossy(&out.stdout);
                        if let Some(after_start) = raw.split(start_marker).nth(1) {
                            if let Some(val) = after_start.split(end_marker).next() {
                                let trimmed = val.trim();
                                if !trimmed.is_empty() {
                                    return std::env::split_paths(trimmed)
                                        .filter(|p| !p.as_os_str().is_empty())
                                        .collect();
                                }
                            }
                        }
                    }
                }
                Vec::new()
            }
        })
        .clone()
}

/// Build the full deduplicated list of directories to search for CLI executables.
pub fn enriched_search_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    let mut push_unique = |p: PathBuf| {
        if p.as_os_str().is_empty() {
            return;
        }
        #[cfg(windows)]
        let key = p.to_string_lossy().to_ascii_lowercase();
        #[cfg(not(windows))]
        let key = p.to_string_lossy().to_string();
        if seen.insert(key) {
            dirs.push(p);
        }
    };

    if let Some(path_var) = std::env::var_os("PATH") {
        for d in std::env::split_paths(&path_var) {
            push_unique(d);
        }
    }
    for d in probe_shell_path_dirs() {
        push_unique(d);
    }
    for d in platform_extra_tool_dirs() {
        push_unique(d);
    }

    dirs
}

#[cfg(unix)]
fn is_executable_file(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path)
        .map(|m| m.is_file() && (m.permissions().mode() & 0o111 != 0))
        .unwrap_or(false)
}

#[cfg(not(unix))]
fn is_executable_file(path: &Path) -> bool {
    path.is_file()
}

/// Pure, testable executable resolution against explicit directories and extensions.
pub fn resolve_executable_in_dirs(
    command: &str,
    search_dirs: &[PathBuf],
    extensions: &[&str],
) -> Option<PathBuf> {
    let candidate = resolve_command_in_dirs(command, search_dirs, extensions)?;
    if is_executable_file(&candidate) {
        Some(candidate)
    } else {
        None
    }
}

/// Windows fallback using `where.exe` for shims or App Execution Aliases that
/// might live in directories not enumerated by standard PATH scans.
#[cfg(windows)]
fn where_exe_fallback(command: &str) -> Option<PathBuf> {
    let trimmed = command.trim();
    if trimmed.is_empty() || trimmed.contains(['/', '\\', ':', ' ']) {
        return None;
    }
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let out = std::process::Command::new("where.exe")
        .arg(trimmed)
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    let mut fallback_cmd: Option<PathBuf> = None;
    for line in stdout.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let path = PathBuf::from(line);
        if !path.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase());
        if matches!(ext.as_deref(), Some("exe")) {
            return Some(path);
        }
        if fallback_cmd.is_none()
            && matches!(ext.as_deref(), Some("cmd" | "bat" | "com"))
        {
            fallback_cmd = Some(path);
        }
    }
    fallback_cmd
}

/// Resolve a command name (e.g. `"omp"`, `"agy"`, `"npx"`) or explicit path
/// to a full absolute executable path on disk.
pub fn resolve_executable_path(command: &str) -> Option<PathBuf> {
    let dirs = enriched_search_dirs();
    if let Some(found) = resolve_executable_in_dirs(command, &dirs, PLATFORM_EXTENSIONS) {
        return Some(found);
    }
    #[cfg(windows)]
    {
        if let Some(found) = where_exe_fallback(command) {
            return Some(found);
        }
    }
    None
}

fn app_bundle_candidates(preset_id: &str) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    match preset_id {
        "deepseek-harness" => {
            if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
                candidates.push(
                    PathBuf::from(local_app_data)
                        .join("Programs")
                        .join("DeepSeek Harness")
                        .join("resources")
                        .join("runtime")
                        .join("cli")
                        .join("bin")
                        .join("dsh.cmd"),
                );
            }
            if let Ok(program_files) = std::env::var("PROGRAMFILES") {
                candidates.push(
                    PathBuf::from(program_files)
                        .join("DeepSeek Harness")
                        .join("resources")
                        .join("runtime")
                        .join("cli")
                        .join("bin")
                        .join("dsh.cmd"),
                );
            }
            candidates.push(PathBuf::from(
                "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh",
            ));
        }
        "devin-desktop" => {
            if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
                candidates.push(
                    PathBuf::from(local_app_data)
                        .join("Programs")
                        .join("Devin")
                        .join("resources")
                        .join("app")
                        .join("extensions")
                        .join("windsurf")
                        .join("devin")
                        .join("bin")
                        .join("devin.exe"),
                );
            }
            if let Ok(program_files) = std::env::var("PROGRAMFILES") {
                candidates.push(
                    PathBuf::from(program_files)
                        .join("Devin")
                        .join("resources")
                        .join("app")
                        .join("extensions")
                        .join("windsurf")
                        .join("devin")
                        .join("bin")
                        .join("devin.exe"),
                );
            }
            candidates.push(PathBuf::from(
                "/Applications/Devin.app/Contents/Resources/app/extensions/windsurf/devin/bin/devin",
            ));
        }
        _ => {}
    }
    candidates
}

/// Detect the full executable path for a specific ACP preset ID.
pub fn detect_agent_executable(preset_id: &str) -> Option<String> {
    for candidate in app_bundle_candidates(preset_id) {
        if is_executable_file(&candidate) {
            return Some(candidate.to_string_lossy().to_string());
        }
    }

    let binary_candidates: &[&str] = match preset_id {
        "antigravity" => &["agy"],
        "omp" => &["omp"],
        "jcode" => &["jcode"],
        "opencode" => &["opencode"],
        "hermes" => &["hermes"],
        "devin-cli" => &["devin"],
        "deepseek-harness" => &["dsh"],
        "claude-code" => &["claude-agent-acp", "npx"],
        "codex" => &["codex-acp", "npx"],
        "gemini-cli" => &["gemini", "npx"],
        _ => &[],
    };

    for bin in binary_candidates {
        if let Some(found) = resolve_executable_path(bin) {
            return Some(found.to_string_lossy().to_string());
        }
    }
    None
}

pub async fn probe_cli_version(executable: &str) -> Option<String> {
    let mut cmd = {
        #[cfg(windows)]
        {
            let lower = executable.to_ascii_lowercase();
            if lower.ends_with(".cmd") || lower.ends_with(".bat") {
                let mut c = Command::new("cmd.exe");
                c.args(["/C", executable, "--version"]);
                c
            } else {
                let mut c = Command::new(executable);
                c.arg("--version");
                c
            }
        }
        #[cfg(not(windows))]
        {
            let mut c = Command::new(executable);
            c.arg("--version");
            c
        }
    };
    cmd.stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = tokio::time::timeout(Duration::from_secs(4), cmd.output())
        .await
        .ok()?
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout_text = String::from_utf8_lossy(&output.stdout);
    let first_line = stdout_text
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .or_else(|| {
            let stderr_text = std::str::from_utf8(&output.stderr).ok()?;
            stderr_text.lines().map(str::trim).find(|l| !l.is_empty())
        })?
        .to_string();
    if first_line.len() > 80 {
        Some(format!("{}...", &first_line[..77]))
    } else {
        Some(first_line)
    }
}

fn normalized_command_stem(cmd: &str) -> String {
    let trimmed = cmd.trim().trim_end_matches(['/', '\\']);
    let base = trimmed
        .rsplit(['/', '\\'])
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or(trimmed);
    let lower = base.to_ascii_lowercase();
    for ext in [".exe", ".cmd", ".bat", ".com"] {
        if let Some(stripped) = lower.strip_suffix(ext) {
            return stripped.to_string();
        }
    }
    lower
}

/// Returns true if an existing `AgentConnection` already represents this detected preset.
pub fn is_preset_already_configured(
    preset_id: &str,
    detected_command: &str,
    detected_args: &[String],
    existing: &[AgentConnection],
) -> bool {
    let target_stem = normalized_command_stem(detected_command);
    for conn in existing {
        if conn.transport != "stdio" {
            continue;
        }
        let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&conn.config) else {
            continue;
        };
        let Some(cmd) = parsed.get("command").and_then(|v| v.as_str()) else {
            continue;
        };
        let args: Vec<String> = parsed
            .get("args")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(String::from))
                    .collect()
            })
            .unwrap_or_default();

        let existing_stem = normalized_command_stem(cmd);
        if existing_stem == "npx" && target_stem == "npx" {
            // Compare the npm package name inside args
            let target_pkg = detected_args.iter().find(|a| !a.starts_with('-'));
            let existing_pkg = args.iter().find(|a| !a.starts_with('-'));
            if target_pkg.is_some() && target_pkg == existing_pkg {
                return true;
            }
            if preset_id == "codex"
                && target_pkg.is_some_and(|p| p.contains("codex-acp"))
                && existing_pkg.is_some_and(|p| p.contains("codex-acp"))
            {
                return true;
            }
            continue;
        }

        if existing_stem == target_stem {
            return true;
        }

        // Cross-match dedicated binary vs npx preset (e.g. existing `npx @agentclientprotocol/claude-agent-acp` vs detected `claude-agent-acp`)
        let joined_args = args.join(" ").to_ascii_lowercase();
        match preset_id {
            "claude-code" if joined_args.contains("claude-agent-acp") => return true,
            "codex" if joined_args.contains("codex-acp") => return true,
            "gemini-cli" if joined_args.contains("gemini-cli") || existing_stem == "gemini" => {
                return true
            }
            _ => {}
        }
    }
    false
}

struct PresetScanSpec {
    preset_id: &'static str,
    label: &'static str,
    binary: &'static str,
    args: &'static [&'static str],
    npx_package: Option<&'static [&'static str]>,
    companion_cli: Option<&'static str>,
    auth_hint: Option<&'static str>,
    check_app_bundle: bool,
}

const PRESET_SCAN_SPECS: &[PresetScanSpec] = &[
    PresetScanSpec {
        preset_id: "antigravity",
        label: "Antigravity",
        binary: "agy",
        args: &["acp"],
        npx_package: None,
        companion_cli: None,
        auth_hint: Some("google_oauth"),
        check_app_bundle: false,
    },
    PresetScanSpec {
        preset_id: "omp",
        label: "Oh My Pi (OMP)",
        binary: "omp",
        args: &["acp"],
        npx_package: None,
        companion_cli: None,
        auth_hint: Some("cli_login"),
        check_app_bundle: false,
    },
    PresetScanSpec {
        preset_id: "jcode",
        label: "Jcode",
        binary: "jcode",
        args: &["acp"],
        npx_package: None,
        companion_cli: None,
        auth_hint: Some("cli_login"),
        check_app_bundle: false,
    },
    PresetScanSpec {
        preset_id: "opencode",
        label: "OpenCode",
        binary: "opencode",
        args: &["acp"],
        npx_package: None,
        companion_cli: None,
        auth_hint: Some("cli_login"),
        check_app_bundle: false,
    },
    PresetScanSpec {
        preset_id: "hermes",
        label: "Hermes (Local)",
        binary: "hermes",
        args: &["acp"],
        npx_package: None,
        companion_cli: None,
        auth_hint: Some("cli_login"),
        check_app_bundle: false,
    },
    PresetScanSpec {
        preset_id: "claude-code",
        label: "Claude Code",
        binary: "claude-agent-acp",
        args: &[],
        npx_package: Some(&["-y", "@agentclientprotocol/claude-agent-acp"]),
        companion_cli: Some("claude"),
        auth_hint: Some("claude_login"),
        check_app_bundle: false,
    },
    PresetScanSpec {
        preset_id: "codex",
        label: "Codex",
        binary: "codex-acp",
        args: &[],
        npx_package: Some(&["-y", "@agentclientprotocol/codex-acp"]),
        companion_cli: Some("codex"),
        auth_hint: Some("codex_login"),
        check_app_bundle: false,
    },
    PresetScanSpec {
        preset_id: "gemini-cli",
        label: "Gemini CLI",
        binary: "gemini",
        args: &["--acp"],
        npx_package: Some(&["-y", "@google/gemini-cli", "--acp"]),
        companion_cli: None,
        auth_hint: Some("google_oauth"),
        check_app_bundle: false,
    },
    PresetScanSpec {
        preset_id: "devin-cli",
        label: "Devin CLI",
        binary: "devin",
        args: &["acp"],
        npx_package: None,
        companion_cli: None,
        auth_hint: Some("cli_login"),
        check_app_bundle: false,
    },
    PresetScanSpec {
        preset_id: "devin-desktop",
        label: "Devin Desktop",
        binary: "",
        args: &["acp"],
        npx_package: None,
        companion_cli: None,
        auth_hint: Some("cli_login"),
        check_app_bundle: true,
    },
    PresetScanSpec {
        preset_id: "deepseek-harness",
        label: "DeepSeek Harness",
        binary: "dsh",
        args: &["--profile", "acp"],
        npx_package: None,
        companion_cli: None,
        auth_hint: Some("api_key"),
        check_app_bundle: true,
    },
];

/// Scan the host machine for all installed ACP-compatible agents and return them
/// with their full resolved executable paths.
pub async fn detect_installed_agents(existing: &[AgentConnection]) -> Vec<DetectedAcpAgent> {
    let search_dirs = enriched_search_dirs();
    let npx_path = resolve_executable_in_dirs("npx", &search_dirs, PLATFORM_EXTENSIONS)
        .or_else(|| {
            #[cfg(windows)]
            {
                where_exe_fallback("npx")
            }
            #[cfg(not(windows))]
            {
                None
            }
        });

    let mut handles = Vec::new();
    for spec in PRESET_SCAN_SPECS {
        let search_dirs = search_dirs.clone();
        let npx_path = npx_path.clone();
        let existing_clone = existing.to_vec();

        handles.push(tokio::spawn(async move {
            let mut found: Option<(String, Vec<String>, String, bool)> = None;

            if spec.check_app_bundle {
                for cand in app_bundle_candidates(spec.preset_id) {
                    if is_executable_file(&cand) {
                        found = Some((
                            cand.to_string_lossy().to_string(),
                            spec.args.iter().map(|s| s.to_string()).collect(),
                            "app_bundle".to_string(),
                            true,
                        ));
                        break;
                    }
                }
            }

            if found.is_none() && !spec.binary.is_empty() {
                let bin_path =
                    resolve_executable_in_dirs(spec.binary, &search_dirs, PLATFORM_EXTENSIONS)
                        .or_else(|| {
                            #[cfg(windows)]
                            {
                                where_exe_fallback(spec.binary)
                            }
                            #[cfg(not(windows))]
                            {
                                None
                            }
                        });
                if let Some(path) = bin_path {
                    found = Some((
                        path.to_string_lossy().to_string(),
                        spec.args.iter().map(|s| s.to_string()).collect(),
                        "binary".to_string(),
                        true,
                    ));
                }
            }

            if found.is_none() {
                if let (Some(npx_args), Some(npx_exe)) = (spec.npx_package, npx_path) {
                    // For npx-backed adapters, prefer showing them when the companion CLI is installed
                    // or as an npx option when npx is available.
                    let has_companion = spec.companion_cli.map_or(false, |cli| {
                        resolve_executable_in_dirs(cli, &search_dirs, PLATFORM_EXTENSIONS).is_some()
                    });
                    let source = if has_companion { "npx_companion" } else { "npx" };
                    found = Some((
                        npx_exe.to_string_lossy().to_string(),
                        npx_args.iter().map(|s| s.to_string()).collect(),
                        source.to_string(),
                        false,
                    ));
                }
            }

            let (command, args, source, should_probe_version) = found?;
            let version = if should_probe_version {
                probe_cli_version(&command).await
            } else {
                None
            };
            let already_configured =
                is_preset_already_configured(spec.preset_id, &command, &args, &existing_clone);

            Some(DetectedAcpAgent {
                preset_id: spec.preset_id.to_string(),
                label: spec.label.to_string(),
                command,
                args,
                source,
                version,
                already_configured,
                auth_hint: spec.auth_hint.map(String::from),
            })
        }));
    }

    let mut results = Vec::new();
    for handle in handles {
        if let Ok(Some(item)) = handle.await {
            results.push(item);
        }
    }
    results
}
