use std::path::{Path, PathBuf};
use std::process::Command;

pub const SYSTEMD_SERVICE_NAME: &str = "helix-server.service";
pub const LAUNCHD_LABEL: &str = "com.toolsmith.helix-server";
pub const WINDOWS_TASK_NAME: &str = "HelixServer";

#[derive(Debug, Clone)]
pub struct ServiceInstallOptions {
    pub exe_path: PathBuf,
    pub host: String,
    pub port: u16,
    pub db_path: Option<PathBuf>,
    pub static_dir: Option<PathBuf>,
    pub auto_update: bool,
    pub system_wide: bool,
}

impl ServiceInstallOptions {
    pub fn server_args(&self) -> Vec<String> {
        let mut args = vec![
            "--host".to_string(),
            self.host.clone(),
            "--port".to_string(),
            self.port.to_string(),
        ];
        if let Some(db) = &self.db_path {
            args.push("--db".to_string());
            args.push(db.to_string_lossy().to_string());
        }
        if let Some(dir) = &self.static_dir {
            args.push("--static-dir".to_string());
            args.push(dir.to_string_lossy().to_string());
        }
        if self.auto_update {
            args.push("--auto-update".to_string());
        }
        args
    }
}

fn quote_systemd_arg(arg: &str) -> String {
    if arg.chars().any(|c| c.is_whitespace() || c == '"' || c == '\\') {
        let escaped = arg.replace('\\', "\\\\").replace('"', "\\\"");
        format!("\"{}\"", escaped)
    } else {
        arg.to_string()
    }
}

fn xml_escape(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// Render a Linux `systemd` unit file for `helix-server`.
pub fn render_systemd_unit(opts: &ServiceInstallOptions) -> String {
    let mut exec_parts = vec![quote_systemd_arg(&opts.exe_path.to_string_lossy())];
    for arg in opts.server_args() {
        exec_parts.push(quote_systemd_arg(&arg));
    }
    let exec_start = exec_parts.join(" ");
    let wanted_by = if opts.system_wide {
        "multi-user.target"
    } else {
        "default.target"
    };
    let working_dir = opts
        .exe_path
        .parent()
        .map(|p| quote_systemd_arg(&p.to_string_lossy()))
        .unwrap_or_else(|| ".".to_string());

    format!(
        "[Unit]\n\
         Description=Helix ACP Headless Server\n\
         After=network-online.target\n\
         Wants=network-online.target\n\
         \n\
         [Service]\n\
         Type=simple\n\
         WorkingDirectory={working_dir}\n\
         ExecStart={exec_start}\n\
         Restart=always\n\
         RestartSec=2\n\
         Environment=HELIX_MANAGED_SERVICE=systemd\n\
         \n\
         [Install]\n\
         WantedBy={wanted_by}\n"
    )
}

/// Render a macOS `launchd` LaunchAgent plist for `helix-server`.
pub fn render_launchd_plist(opts: &ServiceInstallOptions, log_dir: &Path) -> String {
    let mut program_args = vec![opts.exe_path.to_string_lossy().to_string()];
    program_args.extend(opts.server_args());
    let args_xml: String = program_args
        .iter()
        .map(|a| format!("        <string>{}</string>\n", xml_escape(a)))
        .collect();
    let stdout_log = log_dir.join("helix-server.out.log");
    let stderr_log = log_dir.join("helix-server.err.log");
    let working_dir = opts
        .exe_path
        .parent()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| ".".to_string());

    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n\
         <plist version=\"1.0\">\n\
         <dict>\n\
             <key>Label</key>\n\
             <string>{label}</string>\n\
             <key>ProgramArguments</key>\n\
             <array>\n\
         {args_xml}\
             </array>\n\
             <key>WorkingDirectory</key>\n\
             <string>{working_dir}</string>\n\
             <key>EnvironmentVariables</key>\n\
             <dict>\n\
                 <key>HELIX_MANAGED_SERVICE</key>\n\
                 <string>launchd</string>\n\
             </dict>\n\
             <key>RunAtLoad</key>\n\
             <true/>\n\
             <key>KeepAlive</key>\n\
             <true/>\n\
             <key>ThrottleInterval</key>\n\
             <integer>2</integer>\n\
             <key>StandardOutPath</key>\n\
             <string>{stdout_log}</string>\n\
             <key>StandardErrorPath</key>\n\
             <string>{stderr_log}</string>\n\
         </dict>\n\
         </plist>\n",
        label = xml_escape(LAUNCHD_LABEL),
        args_xml = args_xml,
        working_dir = xml_escape(&working_dir),
        stdout_log = xml_escape(&stdout_log.to_string_lossy()),
        stderr_log = xml_escape(&stderr_log.to_string_lossy()),
    )
}

/// Render a Windows Task Scheduler XML definition for `helix-server`.
pub fn render_windows_task_xml(opts: &ServiceInstallOptions) -> String {
    let exe = opts.exe_path.to_string_lossy().to_string();
    let args = opts
        .server_args()
        .into_iter()
        .map(|a| {
            if a.contains(' ') {
                format!("\"{}\"", a.replace('"', "\\\""))
            } else {
                a
            }
        })
        .collect::<Vec<_>>()
        .join(" ");
    let working_dir = opts
        .exe_path
        .parent()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| ".".to_string());

    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-16\"?>\n\
         <Task version=\"1.2\" xmlns=\"http://schemas.microsoft.com/windows/2004/02/mit/task\">\n\
           <RegistrationInfo>\n\
             <Description>Helix ACP Headless Server</Description>\n\
           </RegistrationInfo>\n\
           <Triggers>\n\
             <LogonTrigger>\n\
               <Enabled>true</Enabled>\n\
             </LogonTrigger>\n\
           </Triggers>\n\
           <Principals>\n\
             <Principal id=\"Author\">\n\
               <LogonType>InteractiveToken</LogonType>\n\
               <RunLevel>LeastPrivilege</RunLevel>\n\
             </Principal>\n\
           </Principals>\n\
           <Settings>\n\
             <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>\n\
             <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>\n\
             <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>\n\
             <AllowHardTerminate>true</AllowHardTerminate>\n\
             <StartWhenAvailable>true</StartWhenAvailable>\n\
             <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>\n\
             <IdleSettings>\n\
               <StopOnIdleEnd>false</StopOnIdleEnd>\n\
               <RestartOnIdle>false</RestartOnIdle>\n\
             </IdleSettings>\n\
             <AllowStartOnDemand>true</AllowStartOnDemand>\n\
             <Enabled>true</Enabled>\n\
             <Hidden>true</Hidden>\n\
             <RunOnlyIfIdle>false</RunOnlyIfIdle>\n\
             <WakeToRun>false</WakeToRun>\n\
             <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>\n\
             <Priority>7</Priority>\n\
             <RestartOnFailure>\n\
               <Interval>PT1M</Interval>\n\
               <Count>999</Count>\n\
             </RestartOnFailure>\n\
           </Settings>\n\
           <Actions Context=\"Author\">\n\
             <Exec>\n\
               <Command>{exe}</Command>\n\
               <Arguments>{args}</Arguments>\n\
               <WorkingDirectory>{working_dir}</WorkingDirectory>\n\
             </Exec>\n\
           </Actions>\n\
         </Task>\n",
        exe = xml_escape(&exe),
        args = xml_escape(&args),
        working_dir = xml_escape(&working_dir),
    )
}

fn parse_flag_value(args: &[String], flag: &str) -> Option<String> {
    for i in 0..args.len() {
        if args[i] == flag {
            return args.get(i + 1).cloned();
        }
    }
    None
}

fn has_flag(args: &[String], flag: &str) -> bool {
    args.iter().any(|a| a == flag)
}

pub fn print_service_help() {
    println!(
        "Manage helix-server as an OS autostart service (systemd / launchd / Windows Task Scheduler)\n\n\
         Usage: helix-server service <COMMAND> [OPTIONS]\n\n\
         Commands:\n  \
           install      Install and start helix-server as a background service\n  \
           uninstall    Stop and remove the helix-server background service\n  \
           status       Show current service status\n  \
           restart      Restart the background service\n  \
           logs         Show recent service logs\n\n\
         Install Options:\n  \
           --host <ADDR>        Bind address (default: 0.0.0.0)\n  \
           --port <PORT>        HTTP & WebSocket port (default: 7878)\n  \
           --db <PATH>          SQLite database path\n  \
           --static-dir <DIR>   Web UI dist directory\n  \
           --auto-update        Enable automatic updates when server is idle\n  \
           --system             (Linux) Install as system-wide systemd service (requires sudo)"
    );
}

pub fn run_service_cli(args: &[String]) -> Result<(), String> {
    let Some(subcmd) = args.first().map(String::as_str) else {
        print_service_help();
        return Ok(());
    };

    if matches!(subcmd, "-h" | "--help" | "help") {
        print_service_help();
        return Ok(());
    }

    let rest = &args[1..];
    let system_wide = has_flag(rest, "--system");

    match subcmd {
        "install" => {
            let exe_path = std::env::current_exe()
                .map_err(|e| format!("failed to resolve current executable path: {e}"))?;
            let host = parse_flag_value(rest, "--host")
                .or_else(|| std::env::var("HELIX_HOST").ok())
                .unwrap_or_else(|| "0.0.0.0".to_string());
            let port: u16 = parse_flag_value(rest, "--port")
                .or_else(|| std::env::var("HELIX_PORT").ok())
                .and_then(|v| v.parse().ok())
                .unwrap_or(7878);
            let db_path = parse_flag_value(rest, "--db")
                .or_else(|| std::env::var("HELIX_DB").ok())
                .map(PathBuf::from);
            let static_dir = parse_flag_value(rest, "--static-dir")
                .or_else(|| std::env::var("HELIX_STATIC_DIR").ok())
                .map(PathBuf::from);
            let auto_update = has_flag(rest, "--auto-update")
                || matches!(
                    std::env::var("HELIX_AUTO_UPDATE").ok().as_deref(),
                    Some("1" | "true" | "yes" | "on")
                );

            let opts = ServiceInstallOptions {
                exe_path,
                host,
                port,
                db_path,
                static_dir,
                auto_update,
                system_wide,
            };
            install_service(&opts)
        }
        "uninstall" => uninstall_service(system_wide),
        "status" => service_status(system_wide),
        "restart" => restart_service(system_wide),
        "logs" => service_logs(system_wide),
        other => Err(format!(
            "Unknown service command '{other}'. Run `helix-server service --help` for usage."
        )),
    }
}

fn run_cmd(program: &str, args: &[&str]) -> Result<std::process::Output, String> {
    Command::new(program)
        .args(args)
        .output()
        .map_err(|e| format!("failed to run `{program}`: {e}"))
}

#[cfg(target_os = "linux")]
fn systemd_unit_path(system_wide: bool) -> Result<PathBuf, String> {
    if system_wide {
        return Ok(PathBuf::from("/etc/systemd/system").join(SYSTEMD_SERVICE_NAME));
    }
    let home = std::env::var_os("HOME")
        .filter(|v| !v.is_empty())
        .ok_or_else(|| "HOME environment variable is not set".to_string())?;
    Ok(PathBuf::from(home)
        .join(".config")
        .join("systemd")
        .join("user")
        .join(SYSTEMD_SERVICE_NAME))
}

#[cfg(target_os = "linux")]
fn install_service(opts: &ServiceInstallOptions) -> Result<(), String> {
    let unit_path = systemd_unit_path(opts.system_wide)?;
    if let Some(parent) = unit_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("failed to create {}: {e}", parent.display()))?;
    }
    let content = render_systemd_unit(opts);
    std::fs::write(&unit_path, content)
        .map_err(|e| format!("failed to write {}: {e}", unit_path.display()))?;

    let scope_args: &[&str] = if opts.system_wide { &[] } else { &["--user"] };
    let mut reload = scope_args.to_vec();
    reload.push("daemon-reload");
    let out = run_cmd("systemctl", &reload)?;
    if !out.status.success() {
        return Err(format!(
            "systemctl daemon-reload failed: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }

    let mut enable = scope_args.to_vec();
    enable.extend(["enable", SYSTEMD_SERVICE_NAME]);
    let out = run_cmd("systemctl", &enable)?;
    if !out.status.success() {
        return Err(format!(
            "systemctl enable failed: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }

    let mut restart = scope_args.to_vec();
    restart.extend(["restart", SYSTEMD_SERVICE_NAME]);
    let out = run_cmd("systemctl", &restart)?;
    if !out.status.success() {
        return Err(format!(
            "systemctl restart failed: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }

    if !opts.system_wide {
        if let Ok(user) = std::env::var("USER") {
            let _ = run_cmd("loginctl", &["enable-linger", &user]);
        }
    }

    println!("Installed and started systemd service: {}", unit_path.display());
    println!("Listening on: http://{}:{}", opts.host, opts.port);
    println!("View pairing code & logs: helix-server service logs");
    Ok(())
}

#[cfg(target_os = "linux")]
fn uninstall_service(system_wide: bool) -> Result<(), String> {
    let scope_args: &[&str] = if system_wide { &[] } else { &["--user"] };
    let mut disable = scope_args.to_vec();
    disable.extend(["disable", "--now", SYSTEMD_SERVICE_NAME]);
    let _ = run_cmd("systemctl", &disable);

    let unit_path = systemd_unit_path(system_wide)?;
    if unit_path.exists() {
        std::fs::remove_file(&unit_path)
            .map_err(|e| format!("failed to remove {}: {e}", unit_path.display()))?;
    }

    let mut reload = scope_args.to_vec();
    reload.push("daemon-reload");
    let _ = run_cmd("systemctl", &reload);

    println!("Uninstalled systemd service: {}", unit_path.display());
    Ok(())
}

#[cfg(target_os = "linux")]
fn service_status(system_wide: bool) -> Result<(), String> {
    let mut args: Vec<&str> = if system_wide { vec![] } else { vec!["--user"] };
    args.extend(["status", "--no-pager", SYSTEMD_SERVICE_NAME]);
    let out = run_cmd("systemctl", &args)?;
    print!("{}", String::from_utf8_lossy(&out.stdout));
    eprint!("{}", String::from_utf8_lossy(&out.stderr));
    Ok(())
}

#[cfg(target_os = "linux")]
fn restart_service(system_wide: bool) -> Result<(), String> {
    let mut args: Vec<&str> = if system_wide { vec![] } else { vec!["--user"] };
    args.extend(["restart", SYSTEMD_SERVICE_NAME]);
    let out = run_cmd("systemctl", &args)?;
    if !out.status.success() {
        return Err(format!(
            "systemctl restart failed: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    println!("Restarted {}", SYSTEMD_SERVICE_NAME);
    Ok(())
}

#[cfg(target_os = "linux")]
fn service_logs(system_wide: bool) -> Result<(), String> {
    let mut args: Vec<&str> = if system_wide { vec![] } else { vec!["--user"] };
    args.extend(["-u", SYSTEMD_SERVICE_NAME, "-n", "60", "--no-pager"]);
    let out = run_cmd("journalctl", &args)?;
    print!("{}", String::from_utf8_lossy(&out.stdout));
    eprint!("{}", String::from_utf8_lossy(&out.stderr));
    Ok(())
}

#[cfg(target_os = "macos")]
fn launchd_paths() -> Result<(PathBuf, PathBuf), String> {
    let home = std::env::var_os("HOME")
        .filter(|v| !v.is_empty())
        .ok_or_else(|| "HOME environment variable is not set".to_string())?;
    let home = PathBuf::from(home);
    let plist = home
        .join("Library")
        .join("LaunchAgents")
        .join(format!("{LAUNCHD_LABEL}.plist"));
    let log_dir = home.join("Library").join("Logs");
    Ok((plist, log_dir))
}

#[cfg(target_os = "macos")]
fn install_service(opts: &ServiceInstallOptions) -> Result<(), String> {
    let (plist_path, log_dir) = launchd_paths()?;
    if let Some(parent) = plist_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("failed to create {}: {e}", parent.display()))?;
    }
    std::fs::create_dir_all(&log_dir)
        .map_err(|e| format!("failed to create {}: {e}", log_dir.display()))?;

    let plist_str = plist_path.to_string_lossy().to_string();
    let _ = run_cmd("launchctl", &["unload", "-w", &plist_str]);

    let content = render_launchd_plist(opts, &log_dir);
    std::fs::write(&plist_path, content)
        .map_err(|e| format!("failed to write {}: {e}", plist_path.display()))?;

    let out = run_cmd("launchctl", &["load", "-w", &plist_str])?;
    if !out.status.success() {
        return Err(format!(
            "launchctl load failed: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }

    println!("Installed and started launchd agent: {}", plist_path.display());
    println!("Listening on: http://{}:{}", opts.host, opts.port);
    println!("View pairing code & logs: helix-server service logs");
    Ok(())
}

#[cfg(target_os = "macos")]
fn uninstall_service(_system_wide: bool) -> Result<(), String> {
    let (plist_path, _) = launchd_paths()?;
    let plist_str = plist_path.to_string_lossy().to_string();
    let _ = run_cmd("launchctl", &["unload", "-w", &plist_str]);
    if plist_path.exists() {
        std::fs::remove_file(&plist_path)
            .map_err(|e| format!("failed to remove {}: {e}", plist_path.display()))?;
    }
    println!("Uninstalled launchd agent: {}", plist_path.display());
    Ok(())
}

#[cfg(target_os = "macos")]
fn service_status(_system_wide: bool) -> Result<(), String> {
    let out = run_cmd("launchctl", &["list", LAUNCHD_LABEL])?;
    if out.status.success() {
        print!("{}", String::from_utf8_lossy(&out.stdout));
    } else {
        println!("Service {LAUNCHD_LABEL} is not loaded.");
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn restart_service(_system_wide: bool) -> Result<(), String> {
    let (plist_path, _) = launchd_paths()?;
    let plist_str = plist_path.to_string_lossy().to_string();
    let _ = run_cmd("launchctl", &["unload", &plist_str]);
    let out = run_cmd("launchctl", &["load", "-w", &plist_str])?;
    if !out.status.success() {
        return Err(format!(
            "launchctl reload failed: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    println!("Restarted {}", LAUNCHD_LABEL);
    Ok(())
}

#[cfg(target_os = "macos")]
fn service_logs(_system_wide: bool) -> Result<(), String> {
    let (_, log_dir) = launchd_paths()?;
    let out_log = log_dir.join("helix-server.out.log");
    let err_log = log_dir.join("helix-server.err.log");
    if out_log.exists() {
        if let Ok(text) = std::fs::read_to_string(&out_log) {
            let lines: Vec<&str> = text.lines().collect();
            let start = lines.len().saturating_sub(60);
            println!("{}", lines[start..].join("\n"));
        }
    } else {
        println!("No log file found at {}", out_log.display());
    }
    if err_log.exists() {
        if let Ok(text) = std::fs::read_to_string(&err_log) {
            if !text.trim().is_empty() {
                let lines: Vec<&str> = text.lines().collect();
                let start = lines.len().saturating_sub(30);
                eprintln!("{}", lines[start..].join("\n"));
            }
        }
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn install_service(opts: &ServiceInstallOptions) -> Result<(), String> {
    let xml = render_windows_task_xml(opts);
    let temp_xml = std::env::temp_dir().join("helix-server-task.xml");
    // Windows schtasks expects UTF-16LE with BOM for XML files declaring UTF-16
    let mut utf16_bytes = Vec::with_capacity(xml.len() * 2 + 2);
    utf16_bytes.extend_from_slice(&[0xFF, 0xFE]);
    for unit in xml.encode_utf16() {
        utf16_bytes.extend_from_slice(&unit.to_le_bytes());
    }
    std::fs::write(&temp_xml, &utf16_bytes)
        .map_err(|e| format!("failed to write temporary task XML: {e}"))?;

    let xml_str = temp_xml.to_string_lossy().to_string();
    let out = run_cmd(
        "schtasks",
        &["/Create", "/TN", WINDOWS_TASK_NAME, "/XML", &xml_str, "/F"],
    )?;
    let _ = std::fs::remove_file(&temp_xml);

    if !out.status.success() {
        return Err(format!(
            "schtasks /Create failed: {} {}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        ));
    }

    let _ = run_cmd("schtasks", &["/Run", "/TN", WINDOWS_TASK_NAME]);
    println!("Installed and started Windows Scheduled Task: {WINDOWS_TASK_NAME}");
    println!("Listening on: http://{}:{}", opts.host, opts.port);
    Ok(())
}

#[cfg(target_os = "windows")]
fn uninstall_service(_system_wide: bool) -> Result<(), String> {
    let _ = run_cmd("schtasks", &["/End", "/TN", WINDOWS_TASK_NAME]);
    let out = run_cmd("schtasks", &["/Delete", "/TN", WINDOWS_TASK_NAME, "/F"])?;
    if !out.status.success() {
        return Err(format!(
            "schtasks /Delete failed: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    println!("Uninstalled Windows Scheduled Task: {WINDOWS_TASK_NAME}");
    Ok(())
}

#[cfg(target_os = "windows")]
fn service_status(_system_wide: bool) -> Result<(), String> {
    let out = run_cmd(
        "schtasks",
        &["/Query", "/TN", WINDOWS_TASK_NAME, "/V", "/FO", "LIST"],
    )?;
    if out.status.success() {
        print!("{}", String::from_utf8_lossy(&out.stdout));
    } else {
        println!("Scheduled Task '{WINDOWS_TASK_NAME}' is not installed.");
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn restart_service(_system_wide: bool) -> Result<(), String> {
    let _ = run_cmd("schtasks", &["/End", "/TN", WINDOWS_TASK_NAME]);
    std::thread::sleep(std::time::Duration::from_millis(500));
    let out = run_cmd("schtasks", &["/Run", "/TN", WINDOWS_TASK_NAME])?;
    if !out.status.success() {
        return Err(format!(
            "schtasks /Run failed: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    println!("Restarted Windows Scheduled Task: {WINDOWS_TASK_NAME}");
    Ok(())
}

#[cfg(target_os = "windows")]
fn service_logs(_system_wide: bool) -> Result<(), String> {
    println!(
        "Windows Scheduled Task '{WINDOWS_TASK_NAME}' runs in the background. \
         Check status with `helix-server service status` or inspect http://127.0.0.1:7878/api/health."
    );
    Ok(())
}
