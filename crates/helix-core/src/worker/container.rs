use std::collections::HashMap;
use std::process::Stdio;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use tokio::process::Command;

pub const DEFAULT_CONTAINER_RUNTIME: &str = "docker";
pub const DEFAULT_CONTAINER_PORT: u16 = 7878;

fn default_container_runtime() -> String {
    DEFAULT_CONTAINER_RUNTIME.to_string()
}

fn default_container_port() -> u16 {
    DEFAULT_CONTAINER_PORT
}

/// Parsed representation of `worker_nodes.config_json` for `kind = "container_profile"`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ContainerProfileConfig {
    #[serde(default = "default_container_runtime")]
    pub runtime: String,
    #[serde(default)]
    pub image: String,
    #[serde(default)]
    pub env: HashMap<String, String>,
    #[serde(default)]
    pub volumes: Vec<String>,
    #[serde(default)]
    pub network: Option<String>,
    #[serde(default = "default_container_port")]
    pub port: u16,
    #[serde(default)]
    pub extra_args: Vec<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
}

impl Default for ContainerProfileConfig {
    fn default() -> Self {
        Self {
            runtime: default_container_runtime(),
            image: String::new(),
            env: HashMap::new(),
            volumes: Vec::new(),
            network: None,
            port: default_container_port(),
            extra_args: Vec::new(),
            working_dir: None,
        }
    }
}

impl ContainerProfileConfig {
    /// Parse and validate a `ContainerProfileConfig` from `worker_nodes.config_json`.
    pub fn from_json(raw: &str) -> Result<Self, String> {
        let trimmed = raw.trim();
        let mut cfg: Self = if trimmed.is_empty() {
            Self::default()
        } else {
            serde_json::from_str(trimmed)
                .map_err(|e| format!("Invalid container profile config JSON: {}", e))?
        };

        cfg.runtime = {
            let r = cfg.runtime.trim().to_ascii_lowercase();
            if r.is_empty() {
                DEFAULT_CONTAINER_RUNTIME.to_string()
            } else {
                r
            }
        };
        match cfg.runtime.as_str() {
            "docker" | "podman" => {}
            other => {
                return Err(format!(
                    "Unsupported container runtime '{}'. Expected 'docker' or 'podman'.",
                    other
                ));
            }
        }

        cfg.image = cfg.image.trim().to_string();
        if cfg.image.is_empty() {
            return Err("Container profile requires a non-empty 'image'.".to_string());
        }

        if cfg.port == 0 {
            cfg.port = DEFAULT_CONTAINER_PORT;
        }

        cfg.network = cfg
            .network
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());

        cfg.working_dir = cfg
            .working_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());

        cfg.volumes = cfg
            .volumes
            .into_iter()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .collect();

        cfg.extra_args = cfg
            .extra_args
            .into_iter()
            .map(|a| a.trim().to_string())
            .filter(|a| !a.is_empty())
            .collect();

        Ok(cfg)
    }
}

/// Parameters passed to `ContainerRuntime::start` to boot an ephemeral `helix-server` worker.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ContainerLaunchRequest {
    pub runtime: String,
    pub image: String,
    pub container_name: String,
    pub internal_port: u16,
    pub env: HashMap<String, String>,
    pub volumes: Vec<String>,
    pub network: Option<String>,
    pub extra_args: Vec<String>,
    pub command: Vec<String>,
}

/// Handle returned by `ContainerRuntime::start`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StartedContainer {
    pub container_id: String,
    /// Reachable base URL for the container's `helix-server`, e.g. `http://127.0.0.1:49152`.
    pub base_url: String,
}

/// Active container metadata tracked per task on `AcpSessionManager` so cancellation can
/// both cancel the remote task and remove the container.
#[derive(Debug, Clone)]
pub struct ActiveWorkerContainer {
    pub runtime: String,
    pub container_id: String,
    pub base_url: String,
    pub token: String,
    pub device_id: String,
}

#[async_trait]
pub trait ContainerRuntime: Send + Sync {
    async fn start(&self, req: &ContainerLaunchRequest) -> Result<StartedContainer, String>;
    async fn remove(&self, runtime: &str, container_id: &str) -> Result<(), String>;
}

/// Build CLI arguments for `<docker|podman> run ...`.
pub fn build_run_args(req: &ContainerLaunchRequest) -> Vec<String> {
    let mut args = vec![
        "run".to_string(),
        "-d".to_string(),
        "--name".to_string(),
        req.container_name.clone(),
    ];

    let is_host_network = req
        .network
        .as_deref()
        .map(|n| n.eq_ignore_ascii_case("host"))
        .unwrap_or(false);

    if !is_host_network {
        args.push("-p".to_string());
        args.push(format!("127.0.0.1:0:{}", req.internal_port));
    }

    if let Some(ref net) = req.network {
        args.push("--network".to_string());
        args.push(net.clone());
    }

    let mut env_pairs: Vec<(&String, &String)> = req.env.iter().collect();
    env_pairs.sort_by(|a, b| a.0.cmp(b.0));
    for (k, v) in env_pairs {
        args.push("-e".to_string());
        args.push(format!("{}={}", k, v));
    }

    for vol in &req.volumes {
        if !vol.trim().is_empty() {
            args.push("-v".to_string());
            args.push(vol.trim().to_string());
        }
    }

    for extra in &req.extra_args {
        if !extra.trim().is_empty() {
            args.push(extra.trim().to_string());
        }
    }

    args.push(req.image.clone());
    args.extend(req.command.iter().cloned());
    args
}

/// Parse the host port from `<docker|podman> port <id> <port>/tcp` output.
/// Handles outputs like `127.0.0.1:49152`, `0.0.0.0:49152`, or `[::]:49152`.
pub fn parse_mapped_port(output: &str) -> Result<u16, String> {
    let first_line = output
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .ok_or_else(|| "Container port mapping output was empty".to_string())?;

    let port_str = first_line
        .rsplit(':')
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("Could not parse mapped port from '{}'", first_line))?;

    port_str
        .parse::<u16>()
        .map_err(|e| format!("Invalid mapped port '{}' in '{}': {}", port_str, first_line, e))
}

/// Sanitize a string into a valid Docker/Podman container name.
pub fn sanitize_container_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_start_matches(|c: char| !c.is_ascii_alphanumeric());
    if trimmed.is_empty() {
        "helix-worker".to_string()
    } else {
        trimmed.chars().take(63).collect()
    }
}

/// CLI-backed `ContainerRuntime` supporting both `docker` and `podman`.
#[derive(Debug, Default, Clone)]
pub struct CliContainerRuntime;

impl CliContainerRuntime {
    fn build_command(runtime: &str) -> Command {
        let mut cmd = Command::new(runtime);
        cmd.stdin(Stdio::null());
        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        cmd
    }
}

#[async_trait]
impl ContainerRuntime for CliContainerRuntime {
    async fn start(&self, req: &ContainerLaunchRequest) -> Result<StartedContainer, String> {
        let args = build_run_args(req);
        let output = Self::build_command(&req.runtime)
            .args(&args)
            .output()
            .await
            .map_err(|e| format!("Failed to spawn '{} run': {}", req.runtime, e))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
            let detail = if !stderr.is_empty() { stderr } else { stdout };
            return Err(format!(
                "'{} run' failed (exit {:?}): {}",
                req.runtime,
                output.status.code(),
                detail
            ));
        }

        let container_id = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if container_id.is_empty() {
            return Err(format!(
                "'{} run' succeeded but returned an empty container ID",
                req.runtime
            ));
        }

        let is_host_network = req
            .network
            .as_deref()
            .map(|n| n.eq_ignore_ascii_case("host"))
            .unwrap_or(false);

        let base_url = if is_host_network {
            format!("http://127.0.0.1:{}", req.internal_port)
        } else {
            let port_arg = format!("{}/tcp", req.internal_port);
            let port_output = Self::build_command(&req.runtime)
                .args(["port", &container_id, &port_arg])
                .output()
                .await;

            match port_output {
                Ok(out) if out.status.success() => {
                    let stdout = String::from_utf8_lossy(&out.stdout);
                    match parse_mapped_port(&stdout) {
                        Ok(host_port) => format!("http://127.0.0.1:{}", host_port),
                        Err(e) => {
                            let _ = self.remove(&req.runtime, &container_id).await;
                            return Err(e);
                        }
                    }
                }
                Ok(out) => {
                    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    let _ = self.remove(&req.runtime, &container_id).await;
                    return Err(format!(
                        "'{} port {} {}' failed: {}",
                        req.runtime, container_id, port_arg, stderr
                    ));
                }
                Err(e) => {
                    let _ = self.remove(&req.runtime, &container_id).await;
                    return Err(format!("Failed to query mapped port via '{}': {}", req.runtime, e));
                }
            }
        };

        Ok(StartedContainer {
            container_id,
            base_url,
        })
    }

    async fn remove(&self, runtime: &str, container_id: &str) -> Result<(), String> {
        let id = container_id.trim();
        if id.is_empty() {
            return Ok(());
        }
        let output = Self::build_command(runtime)
            .args(["rm", "-f", id])
            .output()
            .await
            .map_err(|e| format!("Failed to spawn '{} rm -f {}': {}", runtime, id, e))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(format!(
                "'{} rm -f {}' failed (exit {:?}): {}",
                runtime,
                id,
                output.status.code(),
                stderr
            ));
        }
        Ok(())
    }
}
