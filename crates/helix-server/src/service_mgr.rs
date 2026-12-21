use std::path::{Path, PathBuf};
use std::process::Command;

pub const SYSTEMD_SERVICE_NAME: &str = "helix-server.service";
pub const LAUNCHD_LABEL: &str = "com.toolsmith.helix-server";
pub const WINDOWS_TASK_NAME: &str = "HelixServer";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SystemdScope {
    User,
    System,
}

#[derive(Debug, Clone, Default)]
pub struct ServiceInstallOptions {
    pub exe_path: PathBuf,
    pub host: String,
    pub port: u16,
    pub db_path: Option<PathBuf>,
    pub static_dir: Option<PathBuf>,
    pub auto_update: bool,
    pub system_wide: bool,
    /// Optional OS user for system-wide Linux systemd services (`User=<name>`).
    pub run_as_user: Option<String>,
    /// Optional HOME directory for system-wide Linux systemd services (`Environment=HOME=<dir>`).
    pub run_as_home: Option<PathBuf>,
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

    let user_line = if opts.system_wide {
        opts.run_as_user
            .as_deref()
            .map(str::trim)
            .filter(|u| !u.is_empty())
            .map(|u| format!("User={u}\n"))
            .unwrap_or_default()
    } else {
        String::new()
    };

    let home_env_line = if opts.system_wide {
        opts.run_as_home
            .as_ref()
            .filter(|p| !p.as_os_str().is_empty())
            .map(|p| {
                let assignment = format!("HOME={}", p.to_string_lossy());
                format!("Environment={}\n", quote_systemd_arg(&assignment))
            })
            .unwrap_or_default()
    } else {
        String::new()
    };

    format!(
        "[Unit]\n\
         Description=Helix ACP Headless Server\n\
         After=network-online.target\n\
         Wants=network-online.target\n\
         \n\
         [Service]\n\
         Type=simple\n\
         {user_line}\
         WorkingDirectory={working_dir}\n\
         ExecStart={exec_start}\n\
         Restart=always\n\
         RestartSec=2\n\
         Environment=HELIX_MANAGED_SERVICE=systemd\n\
         {home_env_line}\
         \n\
         [Install]\n\
         WantedBy={wanted_by}\n"
    )
}

/// Parse the effective UID from Linux `/proc/self/status` contents.
pub fn parse_effective_uid_from_proc_status(proc_status: &str) -> Option<u32> {
    for line in proc_status.lines() {
        if let Some(rest) = line.strip_prefix("Uid:") {
            let mut fields = rest.split_whitespace();
            let _real = fields.next()?;
            let effective = fields.next()?;
            return effective.parse::<u32>().ok();
        }
    }
    None
}

/// Look up a user's home directory from `/etc/passwd` contents.
pub fn parse_passwd_home(passwd_contents: &str, username: &str) -> Option<PathBuf> {
    let target = username.trim();
    if target.is_empty() {
        return None;
    }
    for line in passwd_contents.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let mut parts = line.split(':');
        let name = parts.next()?;
        if name == target {
            let _passwd = parts.next()?;
            let _uid = parts.next()?;
            let _gid = parts.next()?;
            let _gecos = parts.next()?;
            let home = parts.next()?;
            if !home.is_empty() {
                return Some(PathBuf::from(home));
            }
        }
    }
    None
}

/// Decide whether `service install` on Linux should target system-wide or user systemd.
pub fn resolve_systemd_install_scope(explicit_system: bool, is_root: bool) -> SystemdScope {
    if explicit_system || is_root {
        SystemdScope::System
    } else {
        SystemdScope::User
    }
}

/// Decide whether `service status|logs|restart|uninstall` on Linux should target
/// system-wide or user systemd.
pub fn resolve_systemd_manage_scope(
    explicit_system: bool,
    is_root: bool,
    user_unit_exists: bool,
    system_unit_exists: bool,
    user_bus_available: bool,
) -> SystemdScope {
    if explicit_system || is_root {
        return SystemdScope::System;
    }
    if system_unit_exists && (!user_unit_exists || !user_bus_available) {
        return SystemdScope::System;
    }
    SystemdScope::User
}

/// Determine whether a `systemctl --user` failure indicates the user D-Bus session is unavailable.
pub fn is_systemd_user_bus_error(stderr: &str) -> bool {
    let lower = stderr.to_ascii_lowercase();
    lower.contains("failed to connect to bus")
        || lower.contains("no medium found")
        || lower.contains("dbus_session_bus_address")
        || lower.contains("xdg_runtime_dir")
        || lower.contains("no such file or directory")
        || lower.contains("connection refused")
}

/// Return any missing user D-Bus environment variables when `/run/user/<uid>/bus` exists.
pub fn resolve_systemd_user_bus_env(
    uid: u32,
    current_xdg_runtime_dir: Option<&str>,
    current_dbus_addr: Option<&str>,
    bus_socket_exists: bool,
) -> Vec<(&'static str, String)> {
    if uid == 0 || !bus_socket_exists {
        return Vec::new();
    }
    let runtime_dir = format!("/run/user/{uid}");
    let mut extra = Vec::new();
    if current_xdg_runtime_dir.map(str::trim).unwrap_or("").is_empty() {
        extra.push(("XDG_RUNTIME_DIR", runtime_dir.clone()));
    }
    if current_dbus_addr.map(str::trim).unwrap_or("").is_empty() {
        extra.push((
            "DBUS_SESSION_BUS_ADDRESS",
            format!("unix:path={runtime_dir}/bus"),
        ));
    }
    extra
}

/// Resolve `(run_as_user, run_as_home)` for a Linux system-wide systemd unit.
pub fn resolve_system_service_identity(
    explicit_user: Option<&str>,
    sudo_user: Option<&str>,
    exe_path: &Path,
    current_home: Option<&Path>,
    passwd_contents: Option<&str>,
) -> (Option<String>, Option<PathBuf>) {
    if let Some(user) = explicit_user.map(str::trim).filter(|u| !u.is_empty()) {
        if user == "root" {
            let home = passwd_contents
                .and_then(|p| parse_passwd_home(p, "root"))
                .or_else(|| Some(PathBuf::from("/root")));
            return (None, home);
        }
        let home = passwd_contents
            .and_then(|p| parse_passwd_home(p, user))
            .or_else(|| current_home.map(PathBuf::from));
        return (Some(user.to_string()), home);
    }

    if let Some(su) = sudo_user
        .map(str::trim)
        .filter(|u| !u.is_empty() && *u != "root")
    {
        if !exe_path.starts_with("/root") {
            if let Some(su_home) = passwd_contents.and_then(|p| parse_passwd_home(p, su)) {
                if exe_path.starts_with(&su_home) {
                    return (Some(su.to_string()), Some(su_home));
                }
            }
        }
    }

    let root_home = current_home
        .filter(|p| !p.as_os_str().is_empty())
        .map(PathBuf::from)
        .or_else(|| passwd_contents.and_then(|p| parse_passwd_home(p, "root")))
        .or_else(|| Some(PathBuf::from("/root")));
    (None, root_home)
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
           --system             (Linux) Install as system-wide systemd service (requires root/sudo)\n  \
           --user <NAME>        (Linux --system) Run the system-wide service as this OS user"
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
            let run_as_user = parse_flag_value(rest, "--user");

            let opts = ServiceInstallOptions {
                exe_path,
                host,
                port,
                db_path,
                static_dir,
                auto_update,
                system_wide,
                run_as_user,
                run_as_home: None,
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
fn linux_effective_uid() -> Option<u32> {
    if let Ok(status) = std::fs::read_to_string("/proc/self/status") {
        if let Some(uid) = parse_effective_uid_from_proc_status(&status) {
            return Some(uid);
        }
    }
    run_cmd("id", &["-u"])
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| String::from_utf8_lossy(&o.stdout).trim().parse::<u32>().ok())
}

#[cfg(target_os = "linux")]
fn linux_is_root() -> bool {
    linux_effective_uid() == Some(0)
}

#[cfg(target_os = "linux")]
fn linux_has_systemd_pid1() -> bool {
    Path::new("/run/systemd/system").is_dir()
}

#[cfg(target_os = "linux")]
fn run_systemd_cmd(
    program: &str,
    args: &[&str],
    user_scope: bool,
) -> Result<std::process::Output, String> {
    let mut cmd = Command::new(program);
    cmd.args(args);
    if user_scope {
        if let Some(uid) = linux_effective_uid() {
            let bus_socket = PathBuf::from(format!("/run/user/{uid}/bus"));
            let cur_xdg = std::env::var("XDG_RUNTIME_DIR").ok();
            let cur_dbus = std::env::var("DBUS_SESSION_BUS_ADDRESS").ok();
            for (k, v) in resolve_systemd_user_bus_env(
                uid,
                cur_xdg.as_deref(),
                cur_dbus.as_deref(),
                bus_socket.exists(),
            ) {
                cmd.env(k, v);
            }
        }
    }
    cmd.output()
        .map_err(|e| format!("failed to run `{program}`: {e}"))
}

#[cfg(target_os = "linux")]
fn linux_user_bus_available() -> bool {
    if linux_is_root() {
        return false;
    }
    run_systemd_cmd("systemctl", &["--user", "show-environment"], true)
        .map(|o| o.status.success())
        .unwrap_or(false)
}

#[cfg(target_os = "linux")]
fn linux_manage_system_wide(explicit_system: bool) -> bool {
    if explicit_system {
        return true;
    }
    let is_root = linux_is_root();
    if is_root {
        return true;
    }
    let user_unit_exists = systemd_unit_path(false).map(|p| p.exists()).unwrap_or(false);
    let system_unit_exists = systemd_unit_path(true).map(|p| p.exists()).unwrap_or(false);
    let user_bus_available = if system_unit_exists && user_unit_exists {
        linux_user_bus_available()
    } else {
        true
    };
    resolve_systemd_manage_scope(
        explicit_system,
        is_root,
        user_unit_exists,
        system_unit_exists,
        user_bus_available,
    ) == SystemdScope::System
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
    if !linux_has_systemd_pid1() {
        return Err(format!(
            "systemd is not running as PID 1 on this host (missing /run/systemd/system), \
             so an autostart systemd service cannot be installed.\n\
             Run helix-server directly instead:\n  \
             {} --host {} --port {}",
            opts.exe_path.display(),
            opts.host,
            opts.port
        ));
    }

    let is_root = linux_is_root();
    let effective_system =
        resolve_systemd_install_scope(opts.system_wide, is_root) == SystemdScope::System;

    let mut effective_opts = opts.clone();
    effective_opts.system_wide = effective_system;
    if effective_system {
        let sudo_user = std::env::var("SUDO_USER").ok();
        let current_home = std::env::var_os("HOME").map(PathBuf::from);
        let passwd = std::fs::read_to_string("/etc/passwd").ok();
        let (user, home) = resolve_system_service_identity(
            effective_opts.run_as_user.as_deref(),
            sudo_user.as_deref(),
            &effective_opts.exe_path,
            current_home.as_deref(),
            passwd.as_deref(),
        );
        effective_opts.run_as_user = user;
        if effective_opts.run_as_home.is_none() {
            effective_opts.run_as_home = home;
        }
    }

    if !effective_system {
        let probe = run_systemd_cmd("systemctl", &["--user", "show-environment"], true)?;
        if !probe.status.success() {
            let stderr = String::from_utf8_lossy(&probe.stderr).trim().to_string();
            let user_flag = std::env::var("USER")
                .ok()
                .filter(|u| !u.trim().is_empty() && u != "root")
                .map(|u| format!(" --user {u}"))
                .unwrap_or_default();
            let auto_flag = if effective_opts.auto_update {
                " --auto-update"
            } else {
                ""
            };
            if is_systemd_user_bus_error(&stderr) {
                return Err(format!(
                    "systemd user bus is unavailable ({stderr}).\n\
                     On headless Linux servers, Proxmox containers, or su/root shells, install as a system-wide systemd service instead:\n  \
                     sudo {} service install --system{user_flag} --host {} --port {}{auto_flag}",
                    effective_opts.exe_path.display(),
                    effective_opts.host,
                    effective_opts.port
                ));
            }
            return Err(format!("systemctl --user failed: {stderr}"));
        }
    } else if !is_root {
        let user_flag = effective_opts
            .run_as_user
            .as_deref()
            .map(|u| format!(" --user {u}"))
            .unwrap_or_default();
        let auto_flag = if effective_opts.auto_update {
            " --auto-update"
        } else {
            ""
        };
        return Err(format!(
            "Installing a system-wide systemd service requires root privileges. Run:\n  \
             sudo {} service install --system{user_flag} --host {} --port {}{auto_flag}",
            effective_opts.exe_path.display(),
            effective_opts.host,
            effective_opts.port
        ));
    }

    let unit_path = systemd_unit_path(effective_system)?;
    if let Some(parent) = unit_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("failed to create {}: {e}", parent.display()))?;
    }
    let content = render_systemd_unit(&effective_opts);
    std::fs::write(&unit_path, content)
        .map_err(|e| format!("failed to write {}: {e}", unit_path.display()))?;

    let user_scope = !effective_system;
    let scope_args: &[&str] = if effective_system { &[] } else { &["--user"] };
    let mut reload = scope_args.to_vec();
    reload.push("daemon-reload");
    let out = run_systemd_cmd("systemctl", &reload, user_scope)?;
    if !out.status.success() {
        return Err(format!(
            "systemctl daemon-reload failed: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }

    let mut enable = scope_args.to_vec();
    enable.extend(["enable", SYSTEMD_SERVICE_NAME]);
    let out = run_systemd_cmd("systemctl", &enable, user_scope)?;
    if !out.status.success() {
        return Err(format!(
            "systemctl enable failed: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }

    let mut restart = scope_args.to_vec();
    restart.extend(["restart", SYSTEMD_SERVICE_NAME]);
    let out = run_systemd_cmd("systemctl", &restart, user_scope)?;
    if !out.status.success() {
        return Err(format!(
            "systemctl restart failed: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }

    if user_scope {
        if let Ok(user) = std::env::var("USER") {
            let _ = run_cmd("loginctl", &["enable-linger", &user]);
        }
    }

    let scope_label = if effective_system {
        "system-wide systemd service"
    } else {
        "systemd user service"
    };
    println!("Installed and started {scope_label}: {}", unit_path.display());
    println!("Listening on: http://{}:{}", effective_opts.host, effective_opts.port);
    println!("View pairing code & logs: helix-server service logs");
    Ok(())
}

#[cfg(target_os = "linux")]
fn uninstall_service(system_wide: bool) -> Result<(), String> {
    let system_wide = linux_manage_system_wide(system_wide);
    let user_scope = !system_wide;
    let scope_args: &[&str] = if system_wide { &[] } else { &["--user"] };
    let mut disable = scope_args.to_vec();
    disable.extend(["disable", "--now", SYSTEMD_SERVICE_NAME]);
    let _ = run_systemd_cmd("systemctl", &disable, user_scope);

    let unit_path = systemd_unit_path(system_wide)?;
    if unit_path.exists() {
        std::fs::remove_file(&unit_path).map_err(|e| {
            let sudo_hint = if system_wide && !linux_is_root() {
                " (Try running with sudo: `sudo helix-server service uninstall --system`)"
            } else {
                ""
            };
            format!("failed to remove {}: {e}{sudo_hint}", unit_path.display())
        })?;
    }

    let mut reload = scope_args.to_vec();
    reload.push("daemon-reload");
    let _ = run_systemd_cmd("systemctl", &reload, user_scope);

    println!("Uninstalled systemd service: {}", unit_path.display());
    Ok(())
}

#[cfg(target_os = "linux")]
fn service_status(system_wide: bool) -> Result<(), String> {
    let system_wide = linux_manage_system_wide(system_wide);
    let user_scope = !system_wide;
    let mut args: Vec<&str> = if system_wide { vec![] } else { vec!["--user"] };
    args.extend(["status", "--no-pager", SYSTEMD_SERVICE_NAME]);
    let out = run_systemd_cmd("systemctl", &args, user_scope)?;
    print!("{}", String::from_utf8_lossy(&out.stdout));
    eprint!("{}", String::from_utf8_lossy(&out.stderr));
    Ok(())
}

#[cfg(target_os = "linux")]
fn restart_service(system_wide: bool) -> Result<(), String> {
    let system_wide = linux_manage_system_wide(system_wide);
    let user_scope = !system_wide;
    let mut args: Vec<&str> = if system_wide { vec![] } else { vec!["--user"] };
    args.extend(["restart", SYSTEMD_SERVICE_NAME]);
    let out = run_systemd_cmd("systemctl", &args, user_scope)?;
    if !out.status.success() {
        let sudo_hint = if system_wide && !linux_is_root() {
            "\nTry running with sudo: sudo helix-server service restart --system"
        } else {
            ""
        };
        return Err(format!(
            "systemctl restart failed: {}{sudo_hint}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    println!("Restarted {}", SYSTEMD_SERVICE_NAME);
    Ok(())
}

#[cfg(target_os = "linux")]
fn service_logs(system_wide: bool) -> Result<(), String> {
    let system_wide = linux_manage_system_wide(system_wide);
    let user_scope = !system_wide;
    let mut args: Vec<&str> = if system_wide { vec![] } else { vec!["--user"] };
    args.extend(["-u", SYSTEMD_SERVICE_NAME, "-n", "60", "--no-pager"]);
    let out = run_systemd_cmd("journalctl", &args, user_scope)?;
    print!("{}", String::from_utf8_lossy(&out.stdout));
    eprint!("{}", String::from_utf8_lossy(&out.stderr));
    if system_wide && !linux_is_root() && !out.status.success() {
        eprintln!("Hint: run `sudo helix-server service logs --system` if journal access is restricted.");
    }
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
