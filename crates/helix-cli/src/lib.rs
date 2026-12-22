pub mod runner;
pub mod schema;

use std::collections::HashMap;
use std::path::PathBuf;

use helix_core::service::HeadlessPermissionPolicy;

pub const EXIT_OK: i32 = 0;
pub const EXIT_RUNTIME_ERROR: i32 = 1;
pub const EXIT_USAGE_ERROR: i32 = 2;
pub const EXIT_SCHEMA_VALIDATION_FAILED: i32 = 3;
pub const EXIT_TIMEOUT: i32 = 4;
pub const EXIT_AGENT_NOT_FOUND: i32 = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OutputFormat {
    Text,
    Json,
    Ndjson,
}

impl OutputFormat {
    pub fn parse(raw: &str) -> Result<Self, String> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "text" | "plain" => Ok(Self::Text),
            "json" => Ok(Self::Json),
            "ndjson" | "jsonl" | "stream-json" => Ok(Self::Ndjson),
            other => Err(format!(
                "Invalid output format '{}'. Expected one of: text, json, ndjson",
                other
            )),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RunOptions {
    pub prompt: Option<String>,
    pub agent: Option<String>,
    pub cwd: Option<PathBuf>,
    pub db_path: Option<PathBuf>,
    pub server_url: Option<String>,
    pub server_token: Option<String>,
    pub session_id: Option<String>,
    pub format: OutputFormat,
    pub output_schema: Option<String>,
    pub permission_policy: HeadlessPermissionPolicy,
    pub config_overrides: HashMap<String, String>,
    pub timeout_secs: u64,
}

impl Default for RunOptions {
    fn default() -> Self {
        Self {
            prompt: None,
            agent: None,
            cwd: None,
            db_path: None,
            server_url: None,
            server_token: None,
            session_id: None,
            format: OutputFormat::Text,
            output_schema: None,
            permission_policy: HeadlessPermissionPolicy::DenyAll,
            config_overrides: HashMap::new(),
            timeout_secs: 300,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentsOptions {
    pub db_path: Option<PathBuf>,
    pub server_url: Option<String>,
    pub server_token: Option<String>,
    pub format: OutputFormat,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QuotaOptions {
    pub provider: Option<String>,
    pub force_refresh: bool,
    pub server_url: Option<String>,
    pub server_token: Option<String>,
    pub format: OutputFormat,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CliCommand {
    Help,
    Version,
    Run(RunOptions),
    Agents(AgentsOptions),
    Quota(QuotaOptions),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CliError {
    pub exit_code: i32,
    pub message: String,
    pub details: Option<serde_json::Value>,
}

impl CliError {
    pub fn usage(msg: impl Into<String>) -> Self {
        Self {
            exit_code: EXIT_USAGE_ERROR,
            message: msg.into(),
            details: None,
        }
    }

    pub fn runtime(msg: impl Into<String>) -> Self {
        Self {
            exit_code: EXIT_RUNTIME_ERROR,
            message: msg.into(),
            details: None,
        }
    }

    pub fn schema_failed(msg: impl Into<String>, errors: Vec<String>) -> Self {
        Self {
            exit_code: EXIT_SCHEMA_VALIDATION_FAILED,
            message: msg.into(),
            details: Some(serde_json::json!({ "validationErrors": errors })),
        }
    }

    pub fn timeout(msg: impl Into<String>) -> Self {
        Self {
            exit_code: EXIT_TIMEOUT,
            message: msg.into(),
            details: None,
        }
    }

    pub fn agent_not_found(msg: impl Into<String>) -> Self {
        Self {
            exit_code: EXIT_AGENT_NOT_FOUND,
            message: msg.into(),
            details: None,
        }
    }
}

pub fn help_text() -> String {
    format!(
        "Helix Headless CLI v{}\n\n\
         Run Helix-configured ACP agents non-interactively from scripts and CI/CD pipelines.\n\n\
         Usage:\n  \
           helix-cli [OPTIONS] -p <PROMPT>\n  \
           git diff | helix-cli -a codex -p \"Review this diff\"\n  \
           helix-cli agents [--db <PATH> | --server <URL>] [--format text|json]\n  \
           helix-cli quota [--provider <NAME>] [--refresh] [--format text|json]\n\n\
         Options:\n  \
           -p, --prompt <TEXT>            Prompt to send to the agent (combines with piped stdin)\n  \
           -a, --agent <ID_OR_NAME>       Configured agent ID or name (env: HELIX_AGENT)\n  \
               --cwd <DIR>                Working directory (default: current directory)\n  \
               --db <PATH>                Local Helix SQLite database path (env: HELIX_DB)\n  \
               --server <URL>             Attach to a running helix-server (env: HELIX_SERVER_URL)\n  \
               --token <TOKEN>            Bearer/admin token for --server (env: HELIX_SERVER_TOKEN)\n  \
               --session <ID>             Reuse an existing session ID on --server\n  \
               --format <FMT>             Output format: text, json, ndjson (default: text)\n  \
               --output-schema <PATH|JSON> Validate output JSON against a JSON Schema file or inline JSON\n  \
               --permission-policy <POL>  allow-all | read-only | deny-all | allow:tool1,tool2 (default: deny-all)\n  \
               --config <KEY=VALUE>       Set ACP config option (repeatable, e.g. --config model=...)\n  \
               --timeout <SECONDS>        Prompt timeout in seconds (default: 300)\n  \
           -V, --version                  Print version\n  \
           -h, --help                     Print help\n\n\
         Exit Codes:\n  \
           0  Success\n  \
           1  Runtime / agent / network error\n  \
           2  Invalid CLI usage or missing prompt\n  \
           3  --output-schema validation failed\n  \
           4  Prompt timed out\n  \
           5  Requested agent not found",
        env!("CARGO_PKG_VERSION")
    )
}

pub fn parse_args(args: &[String]) -> Result<CliCommand, CliError> {
    if args.is_empty() {
        return Ok(CliCommand::Run(RunOptions::default()));
    }

    match args[0].as_str() {
        "-h" | "--help" | "help" => return Ok(CliCommand::Help),
        "-V" | "--version" => return Ok(CliCommand::Version),
        "agents" => return parse_agents_args(&args[1..]),
        "quota" => return parse_quota_args(&args[1..]),
        "run" => return parse_run_args(&args[1..]),
        _ => {}
    }

    parse_run_args(args)
}

fn next_value(args: &[String], idx: &mut usize, flag: &str) -> Result<String, CliError> {
    *idx += 1;
    args.get(*idx)
        .cloned()
        .ok_or_else(|| CliError::usage(format!("Flag '{flag}' requires a value")))
}

fn parse_agents_args(args: &[String]) -> Result<CliCommand, CliError> {
    let mut opts = AgentsOptions {
        db_path: None,
        server_url: None,
        server_token: None,
        format: OutputFormat::Text,
    };
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "-h" | "--help" => return Ok(CliCommand::Help),
            "--db" => opts.db_path = Some(PathBuf::from(next_value(args, &mut i, "--db")?)),
            "--server" => opts.server_url = Some(next_value(args, &mut i, "--server")?),
            "--token" => opts.server_token = Some(next_value(args, &mut i, "--token")?),
            "--format" | "-f" => {
                let raw = next_value(args, &mut i, "--format")?;
                opts.format = OutputFormat::parse(&raw).map_err(CliError::usage)?;
            }
            other => return Err(CliError::usage(format!("Unknown argument for 'agents': {other}"))),
        }
        i += 1;
    }
    Ok(CliCommand::Agents(opts))
}

fn parse_quota_args(args: &[String]) -> Result<CliCommand, CliError> {
    let mut opts = QuotaOptions {
        provider: None,
        force_refresh: false,
        server_url: None,
        server_token: None,
        format: OutputFormat::Text,
    };
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "-h" | "--help" => return Ok(CliCommand::Help),
            "--provider" | "-P" => opts.provider = Some(next_value(args, &mut i, "--provider")?),
            "--refresh" => opts.force_refresh = true,
            "--server" => opts.server_url = Some(next_value(args, &mut i, "--server")?),
            "--token" => opts.server_token = Some(next_value(args, &mut i, "--token")?),
            "--format" | "-f" => {
                let raw = next_value(args, &mut i, "--format")?;
                opts.format = OutputFormat::parse(&raw).map_err(CliError::usage)?;
            }
            other => return Err(CliError::usage(format!("Unknown argument for 'quota': {other}"))),
        }
        i += 1;
    }
    Ok(CliCommand::Quota(opts))
}

fn parse_run_args(args: &[String]) -> Result<CliCommand, CliError> {
    let mut opts = RunOptions::default();
    let mut positional: Vec<String> = Vec::new();
    let mut i = 0;

    while i < args.len() {
        let arg = args[i].as_str();
        match arg {
            "-h" | "--help" => return Ok(CliCommand::Help),
            "-V" | "--version" => return Ok(CliCommand::Version),
            "-p" | "--prompt" => {
                opts.prompt = Some(next_value(args, &mut i, arg)?);
            }
            "-a" | "--agent" => {
                opts.agent = Some(next_value(args, &mut i, arg)?);
            }
            "--cwd" => {
                opts.cwd = Some(PathBuf::from(next_value(args, &mut i, "--cwd")?));
            }
            "--db" => {
                opts.db_path = Some(PathBuf::from(next_value(args, &mut i, "--db")?));
            }
            "--server" => {
                opts.server_url = Some(next_value(args, &mut i, "--server")?);
            }
            "--token" => {
                opts.server_token = Some(next_value(args, &mut i, "--token")?);
            }
            "--session" => {
                opts.session_id = Some(next_value(args, &mut i, "--session")?);
            }
            "-f" | "--format" => {
                let raw = next_value(args, &mut i, arg)?;
                opts.format = OutputFormat::parse(&raw).map_err(CliError::usage)?;
            }
            "--json" => {
                opts.format = OutputFormat::Json;
            }
            "--ndjson" => {
                opts.format = OutputFormat::Ndjson;
            }
            "--output-schema" => {
                opts.output_schema = Some(next_value(args, &mut i, "--output-schema")?);
            }
            "--permission-policy" | "--permissions" => {
                let raw = next_value(args, &mut i, arg)?;
                opts.permission_policy =
                    HeadlessPermissionPolicy::parse(&raw).map_err(CliError::usage)?;
            }
            "--config" | "-c" => {
                let raw = next_value(args, &mut i, arg)?;
                let Some((k, v)) = raw.split_once('=') else {
                    return Err(CliError::usage(format!(
                        "Invalid --config '{}'. Expected KEY=VALUE",
                        raw
                    )));
                };
                opts.config_overrides
                    .insert(k.trim().to_string(), v.trim().to_string());
            }
            "--timeout" => {
                let raw = next_value(args, &mut i, "--timeout")?;
                let secs = raw.parse::<u64>().map_err(|_| {
                    CliError::usage(format!("Invalid --timeout '{}': expected positive integer seconds", raw))
                })?;
                if secs == 0 {
                    return Err(CliError::usage("--timeout must be greater than 0"));
                }
                opts.timeout_secs = secs;
            }
            "--" => {
                positional.extend(args[i + 1..].iter().cloned());
                break;
            }
            other if other.starts_with('-') => {
                return Err(CliError::usage(format!("Unknown option: {other}")));
            }
            other => {
                positional.push(other.to_string());
            }
        }
        i += 1;
    }

    if opts.prompt.is_none() && !positional.is_empty() {
        opts.prompt = Some(positional.join(" "));
    }

    Ok(CliCommand::Run(opts))
}
