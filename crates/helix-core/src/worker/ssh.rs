use std::collections::HashMap;
use std::net::TcpListener;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::process::{Child, Command};
use tokio::sync::Mutex as TokioMutex;
use uuid::Uuid;

pub const DEFAULT_SSH_BINARY: &str = "ssh";
pub const DEFAULT_SSH_REMOTE_BINARY: &str = "helix-server";
pub const DEFAULT_SSH_REMOTE_PORT: u16 = 7878;

fn default_remote_binary() -> String {
    DEFAULT_SSH_REMOTE_BINARY.to_string()
}

fn default_remote_port() -> u16 {
    DEFAULT_SSH_REMOTE_PORT
}

fn default_auto_start_server() -> bool {
    true
}

/// Parsed representation of `worker_nodes.config_json` for `kind = "ssh_remote"`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SshWorkerConfig {
    /// SSH destination (`user@host` or `~/.ssh/config` Host alias).
    pub destination: String,
    /// Optional SSH port (`-p <port>`).
    #[serde(default)]
    pub port: Option<u16>,
    /// Optional SSH private key path (`-i <identity_file>`).
    #[serde(default)]
    pub identity_file: Option<String>,
    /// Remote `helix-server` executable path (defaults to `"helix-server"`).
    #[serde(default = "default_remote_binary")]
    pub remote_binary: String,
    /// Remote loopback port where `helix-server` listens on `127.0.0.1` (defaults to `7878`).
    #[serde(default = "default_remote_port")]
    pub remote_port: u16,
    /// Optional remote SQLite DB path for auto-launched `helix-server`.
    #[serde(default)]
    pub remote_db_path: Option<String>,
    /// Optional default working directory on the remote host.
    #[serde(default)]
    pub working_dir: Option<String>,
    /// Optional extra SSH `-o Key=Value` options (validated to prevent option/command injection).
    #[serde(default)]
    pub ssh_options: Vec<String>,
    /// Whether to auto-launch `helix-server` on the remote host when nothing is listening
    /// on `127.0.0.1:<remote_port>`. Defaults to `true`.
    #[serde(default = "default_auto_start_server")]
    pub auto_start_server: bool,
}

impl Default for SshWorkerConfig {
    fn default() -> Self {
        Self {
            destination: String::new(),
            port: None,
            identity_file: None,
            remote_binary: default_remote_binary(),
            remote_port: default_remote_port(),
            remote_db_path: None,
            working_dir: None,
            ssh_options: Vec::new(),
            auto_start_server: default_auto_start_server(),
        }
    }
}

/// Disallowed SSH `-o` option keys that could execute arbitrary local or remote commands.
const BLOCKED_SSH_OPTION_KEYS: &[&str] = &[
    "proxycommand",
    "localcommand",
    "permitlocalcommand",
    "remotecommand",
    "knownhostscommand",
    "match",
];

fn has_control_chars(s: &str) -> bool {
    s.chars().any(|c| c.is_control())
}

fn validate_destination(raw: &str) -> Result<String, String> {
    let dest = raw.trim();
    if dest.is_empty() {
        return Err("SSH worker config requires a non-empty 'destination'.".to_string());
    }
    if dest.starts_with('-') {
        return Err(
            "SSH destination must not start with '-' (option injection rejected).".to_string(),
        );
    }
    if has_control_chars(dest) {
        return Err("SSH destination must not contain control characters.".to_string());
    }
    let valid = dest.chars().all(|c| {
        c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | '@' | ':' | '[' | ']')
    });
    if !valid {
        return Err(format!(
            "SSH destination '{}' contains disallowed characters. Expected 'user@host' or an SSH config alias.",
            dest
        ));
    }
    Ok(dest.to_string())
}

fn validate_identity_file(raw: Option<&str>) -> Result<Option<String>, String> {
    let Some(path) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    if path.starts_with('-') {
        return Err("SSH identityFile must not start with '-'.".to_string());
    }
    if has_control_chars(path) {
        return Err("SSH identityFile must not contain control characters.".to_string());
    }
    Ok(Some(path.to_string()))
}

fn validate_remote_path(field: &str, raw: &str) -> Result<String, String> {
    let val = raw.trim();
    if val.is_empty() {
        return Err(format!("SSH '{}' cannot be empty.", field));
    }
    if has_control_chars(val) {
        return Err(format!(
            "SSH '{}' must not contain control characters.",
            field
        ));
    }
    let valid = val.chars().all(|c| {
        c.is_ascii_alphanumeric()
            || matches!(c, '/' | '\\' | '.' | '-' | '_' | ':' | '~' | '+' | '@')
    });
    if !valid {
        return Err(format!(
            "SSH '{}' value '{}' contains disallowed characters.",
            field, val
        ));
    }
    Ok(val.to_string())
}

fn validate_ssh_option(raw: &str) -> Result<String, String> {
    let opt = raw.trim();
    if opt.is_empty() {
        return Err("SSH option cannot be empty.".to_string());
    }
    if opt.starts_with('-') || has_control_chars(opt) {
        return Err(format!("Invalid SSH option '{}'.", opt));
    }
    let Some((key, val)) = opt.split_once('=') else {
        return Err(format!(
            "SSH option '{}' must use 'Key=Value' syntax.",
            opt
        ));
    };
    let key_trimmed = key.trim();
    let val_trimmed = val.trim();
    if key_trimmed.is_empty()
        || val_trimmed.is_empty()
        || !key_trimmed.chars().all(|c| c.is_ascii_alphanumeric())
    {
        return Err(format!(
            "SSH option '{}' has an invalid key or empty value.",
            opt
        ));
    }
    if BLOCKED_SSH_OPTION_KEYS.contains(&key_trimmed.to_ascii_lowercase().as_str()) {
        return Err(format!(
            "SSH option '{}' is disallowed for security reasons.",
            key_trimmed
        ));
    }
    if val_trimmed
        .chars()
        .any(|c| c.is_whitespace() || matches!(c, ';' | '&' | '|' | '`' | '$' | '\'' | '"'))
    {
        return Err(format!(
            "SSH option '{}' value contains disallowed characters.",
            opt
        ));
    }
    Ok(format!("{}={}", key_trimmed, val_trimmed))
}

fn validate_token_like(field: &str, raw: &str) -> Result<String, String> {
    let val = raw.trim();
    if val.is_empty() {
        return Err(format!("{} cannot be empty.", field));
    }
    if !val
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    {
        return Err(format!("{} contains disallowed characters.", field));
    }
    Ok(val.to_string())
}

impl SshWorkerConfig {
    /// Parse and validate an `SshWorkerConfig` from `worker_nodes.config_json`.
    pub fn from_json(raw: &str) -> Result<Self, String> {
        let trimmed = raw.trim();
        let mut cfg: Self = if trimmed.is_empty() {
            Self::default()
        } else {
            serde_json::from_str(trimmed)
                .map_err(|e| format!("Invalid SSH worker config JSON: {}", e))?
        };

        cfg.destination = validate_destination(&cfg.destination)?;

        if let Some(p) = cfg.port {
            if p == 0 {
                return Err("SSH port must be between 1 and 65535.".to_string());
            }
        }

        cfg.identity_file = validate_identity_file(cfg.identity_file.as_deref())?;

        let bin = cfg.remote_binary.trim();
        cfg.remote_binary = if bin.is_empty() {
            DEFAULT_SSH_REMOTE_BINARY.to_string()
        } else {
            validate_remote_path("remoteBinary", bin)?
        };

        if cfg.remote_port == 0 {
            cfg.remote_port = DEFAULT_SSH_REMOTE_PORT;
        }

        cfg.remote_db_path = match cfg
            .remote_db_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(p) => Some(validate_remote_path("remoteDbPath", p)?),
            None => None,
        };

        cfg.working_dir = cfg
            .working_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());

        let mut cleaned_opts = Vec::with_capacity(cfg.ssh_options.len());
        for raw_opt in &cfg.ssh_options {
            let trimmed_opt = raw_opt.trim();
            if !trimmed_opt.is_empty() {
                cleaned_opts.push(validate_ssh_option(trimmed_opt)?);
            }
        }
        cfg.ssh_options = cleaned_opts;

        Ok(cfg)
    }
}

/// POSIX single-quote escaping for remote shell arguments.
pub fn shell_single_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

/// Allocate an ephemeral free TCP port on `127.0.0.1` for an SSH `-L` tunnel.
pub fn allocate_local_loopback_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Failed to allocate local loopback port for SSH tunnel: {}", e))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to inspect allocated local port: {}", e))?
        .port();
    Ok(port)
}

/// Build safe `ssh` argv for a non-interactive `-L` local port-forward tunnel
/// (`127.0.0.1:<local_port>` -> `127.0.0.1:<cfg.remote_port>`).
pub fn build_ssh_tunnel_args(cfg: &SshWorkerConfig, local_port: u16) -> Result<Vec<String>, String> {
    if local_port == 0 {
        return Err("Local tunnel port must be non-zero.".to_string());
    }
    let dest = validate_destination(&cfg.destination)?;
    let remote_port = if cfg.remote_port == 0 {
        DEFAULT_SSH_REMOTE_PORT
    } else {
        cfg.remote_port
    };

    let mut args = vec![
        "-o".to_string(),
        "BatchMode=yes".to_string(),
        "-o".to_string(),
        "ExitOnForwardFailure=yes".to_string(),
        "-o".to_string(),
        "ServerAliveInterval=15".to_string(),
        "-o".to_string(),
        "ServerAliveCountMax=3".to_string(),
        "-o".to_string(),
        "ConnectTimeout=10".to_string(),
        "-N".to_string(),
        "-T".to_string(),
    ];

    if let Some(port) = cfg.port {
        if port == 0 {
            return Err("SSH port must be between 1 and 65535.".to_string());
        }
        args.push("-p".to_string());
        args.push(port.to_string());
    }

    if let Some(ref id_file) = validate_identity_file(cfg.identity_file.as_deref())? {
        args.push("-i".to_string());
        args.push(id_file.clone());
    }

    for opt in &cfg.ssh_options {
        let valid_opt = validate_ssh_option(opt)?;
        args.push("-o".to_string());
        args.push(valid_opt);
    }

    args.push("-L".to_string());
    args.push(format!("127.0.0.1:{}:127.0.0.1:{}", local_port, remote_port));
    args.push("--".to_string());
    args.push(dest);

    Ok(args)
}

/// Build the remote shell command that starts `helix-server` bound to `127.0.0.1:<remote_port>`
/// with a pre-seeded `HELIX_WORKER_TOKEN` and `HELIX_WORKER_DEVICE_ID`.
pub fn build_ssh_remote_launch_command(
    cfg: &SshWorkerConfig,
    worker_token: &str,
    device_id: &str,
) -> Result<String, String> {
    let bin = validate_remote_path(
        "remoteBinary",
        if cfg.remote_binary.trim().is_empty() {
            DEFAULT_SSH_REMOTE_BINARY
        } else {
            &cfg.remote_binary
        },
    )?;
    let token = validate_token_like("HELIX_WORKER_TOKEN", worker_token)?;
    let dev_id = validate_token_like("HELIX_WORKER_DEVICE_ID", device_id)?;
    let remote_port = if cfg.remote_port == 0 {
        DEFAULT_SSH_REMOTE_PORT
    } else {
        cfg.remote_port
    };

    let mut cmd_parts = vec![
        "nohup".to_string(),
        "env".to_string(),
        "HELIX_HOST=127.0.0.1".to_string(),
        format!("HELIX_PORT={}", remote_port),
        format!("HELIX_WORKER_TOKEN={}", shell_single_quote(&token)),
        format!("HELIX_WORKER_DEVICE_ID={}", shell_single_quote(&dev_id)),
        shell_single_quote(&bin),
        "--host".to_string(),
        "127.0.0.1".to_string(),
        "--port".to_string(),
        remote_port.to_string(),
    ];

    if let Some(ref db_path) = cfg
        .remote_db_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let valid_db = validate_remote_path("remoteDbPath", db_path)?;
        cmd_parts.push("--db".to_string());
        cmd_parts.push(shell_single_quote(&valid_db));
    }

    Ok(format!("{} >/dev/null 2>&1 </dev/null &", cmd_parts.join(" ")))
}

/// Build safe `ssh` argv for launching `helix-server` on the remote host.
pub fn build_ssh_launch_args(
    cfg: &SshWorkerConfig,
    worker_token: &str,
    device_id: &str,
) -> Result<Vec<String>, String> {
    let dest = validate_destination(&cfg.destination)?;
    let remote_cmd = build_ssh_remote_launch_command(cfg, worker_token, device_id)?;

    let mut args = vec![
        "-o".to_string(),
        "BatchMode=yes".to_string(),
        "-o".to_string(),
        "ConnectTimeout=10".to_string(),
        "-T".to_string(),
    ];

    if let Some(port) = cfg.port {
        if port == 0 {
            return Err("SSH port must be between 1 and 65535.".to_string());
        }
        args.push("-p".to_string());
        args.push(port.to_string());
    }

    if let Some(ref id_file) = validate_identity_file(cfg.identity_file.as_deref())? {
        args.push("-i".to_string());
        args.push(id_file.clone());
    }

    for opt in &cfg.ssh_options {
        let valid_opt = validate_ssh_option(opt)?;
        args.push("-o".to_string());
        args.push(valid_opt);
    }

    args.push("--".to_string());
    args.push(dest);
    args.push(remote_cmd);

    Ok(args)
}

/// Health metadata returned by `GET /api/health` through an SSH tunnel.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SshHealthInfo {
    pub environment_id: Option<String>,
    pub os: Option<String>,
    pub arch: Option<String>,
    pub version: Option<String>,
}

/// Active SSH tunnel handle tracked by `SshTunnelManager`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SshTunnelHandle {
    pub tunnel_id: String,
    pub local_port: u16,
    pub base_url: String,
    pub token: String,
    pub device_id: String,
    pub environment_id: Option<String>,
    pub os: Option<String>,
    pub arch: Option<String>,
    pub version: Option<String>,
}

/// Abstraction over the underlying `ssh` CLI so unit/integration tests can verify
/// tunnel lifecycle and health polling without a live SSH daemon.
#[async_trait]
pub trait SshTransport: Send + Sync {
    /// Open an SSH `-L` tunnel forwarding `127.0.0.1:<local_port>` to `127.0.0.1:<cfg.remote_port>`.
    /// Returns an opaque `tunnel_id` used to close the tunnel later.
    async fn open_tunnel(&self, cfg: &SshWorkerConfig, local_port: u16) -> Result<String, String>;

    /// Launch `helix-server` on the remote host with a pre-seeded `HELIX_WORKER_TOKEN` and `HELIX_WORKER_DEVICE_ID`.
    async fn launch_remote_server(
        &self,
        cfg: &SshWorkerConfig,
        worker_token: &str,
        device_id: &str,
    ) -> Result<(), String>;

    /// Tear down an open SSH tunnel cleanly.
    async fn close_tunnel(&self, tunnel_id: &str) -> Result<(), String>;
}

/// Real CLI-backed `SshTransport` using the system `ssh` binary.
pub struct CliSshTransport {
    pub ssh_binary: String,
    children: Arc<TokioMutex<HashMap<String, Child>>>,
}

impl Default for CliSshTransport {
    fn default() -> Self {
        Self {
            ssh_binary: DEFAULT_SSH_BINARY.to_string(),
            children: Arc::new(TokioMutex::new(HashMap::new())),
        }
    }
}

#[async_trait]
impl SshTransport for CliSshTransport {
    async fn open_tunnel(&self, cfg: &SshWorkerConfig, local_port: u16) -> Result<String, String> {
        let args = build_ssh_tunnel_args(cfg, local_port)?;
        let mut cmd = Command::new(&self.ssh_binary);
        cmd.args(&args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let child = cmd.spawn().map_err(|e| {
            format!(
                "Failed to spawn SSH tunnel via '{}' to '{}': {}",
                self.ssh_binary, cfg.destination, e
            )
        })?;

        let tunnel_id = format!("ssh-tunnel-{}", Uuid::new_v4().simple());
        self.children.lock().await.insert(tunnel_id.clone(), child);
        Ok(tunnel_id)
    }

    async fn launch_remote_server(
        &self,
        cfg: &SshWorkerConfig,
        worker_token: &str,
        device_id: &str,
    ) -> Result<(), String> {
        let args = build_ssh_launch_args(cfg, worker_token, device_id)?;
        let mut cmd = Command::new(&self.ssh_binary);
        cmd.args(&args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let output = tokio::time::timeout(Duration::from_secs(20), cmd.output())
            .await
            .map_err(|_| {
                format!(
                    "Timed out launching remote helix-server on '{}' via SSH",
                    cfg.destination
                )
            })?
            .map_err(|e| {
                format!(
                    "Failed to execute remote launch command on '{}': {}",
                    cfg.destination, e
                )
            })?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(format!(
                "Remote helix-server launch failed on '{}' (exit {}): {}",
                cfg.destination, output.status, stderr
            ));
        }

        Ok(())
    }

    async fn close_tunnel(&self, tunnel_id: &str) -> Result<(), String> {
        let child = self.children.lock().await.remove(tunnel_id);
        if let Some(mut c) = child {
            let _ = c.kill().await;
            let _ = c.wait().await;
        }
        Ok(())
    }
}

/// Poll `GET {base_url}/api/health` until HTTP 200 OK or `timeout` expires.
pub async fn poll_ssh_health(
    base_url: &str,
    poll_interval: Duration,
    timeout: Duration,
) -> Result<SshHealthInfo, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .map_err(|e| format!("Failed to build HTTP client for SSH health polling: {}", e))?;

    let health_url = format!("{}/api/health", base_url.trim().trim_end_matches('/'));
    let deadline = tokio::time::Instant::now() + timeout;

    loop {
        let last_err = match client.get(&health_url).send().await {
            Ok(resp) if resp.status().is_success() => {
                let body = resp.json::<Value>().await.unwrap_or(Value::Null);
                return Ok(SshHealthInfo {
                    environment_id: body
                        .get("environmentId")
                        .and_then(|v| v.as_str())
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty()),
                    os: body
                        .get("os")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string()),
                    arch: body
                        .get("arch")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string()),
                    version: body
                        .get("version")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string()),
                });
            }
            Ok(resp) => format!("HTTP {}", resp.status()),
            Err(e) => e.to_string(),
        };

        if tokio::time::Instant::now() >= deadline {
            return Err(format!(
                "Timed out waiting for SSH-tunneled helix-server health at {} after {:?} (last error: {})",
                health_url, timeout, last_err
            ));
        }

        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        tokio::time::sleep(poll_interval.min(remaining)).await;
    }
}

/// Manages active SSH `-L` tunnels to remote `helix-server` workers, verifying `/api/health`,
/// optionally auto-launching `helix-server` with a pre-seeded `HELIX_WORKER_TOKEN`,
/// and tearing down tunnels cleanly on completion or cancellation.
pub struct SshTunnelManager {
    transport: Arc<dyn SshTransport>,
    active_tunnels: Arc<TokioMutex<HashMap<String, SshTunnelHandle>>>,
    health_poll_interval: Duration,
    health_timeout: Duration,
    initial_probe_timeout: Duration,
    /// Optional fixed local port override (used by unit tests with a pre-bound mock server).
    local_port_override: Option<u16>,
}

impl Default for SshTunnelManager {
    fn default() -> Self {
        Self {
            transport: Arc::new(CliSshTransport::default()),
            active_tunnels: Arc::new(TokioMutex::new(HashMap::new())),
            health_poll_interval: Duration::from_millis(250),
            health_timeout: Duration::from_secs(30),
            initial_probe_timeout: Duration::from_secs(2),
            local_port_override: None,
        }
    }
}

impl SshTunnelManager {
    pub fn with_transport(
        transport: Arc<dyn SshTransport>,
        health_poll_interval: Duration,
        health_timeout: Duration,
        initial_probe_timeout: Duration,
    ) -> Self {
        Self {
            transport,
            active_tunnels: Arc::new(TokioMutex::new(HashMap::new())),
            health_poll_interval,
            health_timeout,
            initial_probe_timeout,
            local_port_override: None,
        }
    }

    pub fn with_local_port_override(mut self, port: u16) -> Self {
        self.local_port_override = Some(port);
        self
    }

    /// Open (or reuse an existing healthy) SSH `-L` tunnel keyed by `key` (typically a `task_id`
    /// or `node_id`).
    ///
    /// 1. Opens the SSH `-L 127.0.0.1:<local_port>:127.0.0.1:<remote_port>` tunnel.
    /// 2. Probes `GET /api/health` briefly to check whether a `helix-server` is already listening.
    /// 3. If not listening and `cfg.auto_start_server` is enabled, launches `helix-server` on the
    ///    remote host with a pre-seeded `HELIX_WORKER_TOKEN` and polls `/api/health` until ready.
    /// 4. On any failure, closes the SSH tunnel cleanly before returning `Err`.
    pub async fn ensure_tunnel(
        &self,
        key: &str,
        cfg: &SshWorkerConfig,
        existing_token: Option<String>,
        existing_device_id: Option<String>,
    ) -> Result<SshTunnelHandle, String> {
        // Reuse an already-open tunnel for this key if it is still healthy.
        if let Some(existing) = self.active_tunnels.lock().await.get(key).cloned() {
            if poll_ssh_health(
                &existing.base_url,
                self.health_poll_interval,
                Duration::from_secs(1),
            )
            .await
            .is_ok()
            {
                return Ok(existing);
            }
            let _ = self.close_tunnel(key).await;
        }

        let local_port = match self.local_port_override {
            Some(p) => p,
            None => allocate_local_loopback_port()?,
        };
        let base_url = format!("http://127.0.0.1:{}", local_port);

        let token = existing_token
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple()));
        let device_id = existing_device_id
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("helix-ssh-{}", Uuid::new_v4().simple()));

        let tunnel_id = self.transport.open_tunnel(cfg, local_port).await?;

        // Check if an existing helix-server is already listening on the remote loopback port.
        let health = match poll_ssh_health(
            &base_url,
            self.health_poll_interval,
            self.initial_probe_timeout,
        )
        .await
        {
            Ok(info) => info,
            Err(initial_err) => {
                if !cfg.auto_start_server {
                    let _ = self.transport.close_tunnel(&tunnel_id).await;
                    return Err(format!(
                        "No helix-server reachable via SSH tunnel to '{}' (autoStartServer is disabled): {}",
                        cfg.destination, initial_err
                    ));
                }

                if let Err(launch_err) = self
                    .transport
                    .launch_remote_server(cfg, &token, &device_id)
                    .await
                {
                    let _ = self.transport.close_tunnel(&tunnel_id).await;
                    return Err(launch_err);
                }

                match poll_ssh_health(&base_url, self.health_poll_interval, self.health_timeout)
                    .await
                {
                    Ok(info) => info,
                    Err(poll_err) => {
                        let _ = self.transport.close_tunnel(&tunnel_id).await;
                        return Err(poll_err);
                    }
                }
            }
        };

        let handle = SshTunnelHandle {
            tunnel_id,
            local_port,
            base_url,
            token,
            device_id,
            environment_id: health.environment_id,
            os: health.os,
            arch: health.arch,
            version: health.version,
        };

        self.active_tunnels
            .lock()
            .await
            .insert(key.to_string(), handle.clone());
        Ok(handle)
    }

    pub async fn get_active(&self, key: &str) -> Option<SshTunnelHandle> {
        self.active_tunnels.lock().await.get(key).cloned()
    }

    pub async fn close_tunnel(&self, key: &str) -> Result<(), String> {
        let removed = self.active_tunnels.lock().await.remove(key);
        if let Some(handle) = removed {
            self.transport.close_tunnel(&handle.tunnel_id).await?;
        }
        Ok(())
    }

    pub async fn close_all(&self) {
        let drained: Vec<SshTunnelHandle> = self
            .active_tunnels
            .lock()
            .await
            .drain()
            .map(|(_, h)| h)
            .collect();
        for handle in drained {
            let _ = self.transport.close_tunnel(&handle.tunnel_id).await;
        }
    }
}
