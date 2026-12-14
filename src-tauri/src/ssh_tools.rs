use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;
use tokio::net::TcpStream;
use tokio::time::timeout;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSshKey {
    pub filename: String,
    pub path: String,
    pub public_key: String,
    pub comment: Option<String>,
}

/// Scans `~/.ssh/*.pub` for SSH public keys (never reads private keys).
pub fn read_local_ssh_keys() -> Vec<LocalSshKey> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    let ssh_dir = home.join(".ssh");
    let Ok(entries) = fs::read_dir(ssh_dir) else {
        return Vec::new();
    };

    let mut keys = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("pub") {
            continue;
        }
        let Ok(content) = fs::read_to_string(&path) else {
            continue;
        };
        let line = content.trim();
        if !line.starts_with("ssh-") && !line.starts_with("ecdsa-") && !line.starts_with("sk-") {
            continue;
        }
        let parts: Vec<&str> = line.split_whitespace().collect();
        let comment = parts.get(2).map(|s| (*s).to_string());
        keys.push(LocalSshKey {
            filename: entry.file_name().to_string_lossy().to_string(),
            path: path.display().to_string(),
            public_key: line.to_string(),
            comment,
        });
    }
    keys.sort_by(|a, b| a.filename.cmp(&b.filename));
    keys
}

/// Non-blocking TCP reachability probe (used for local Tier-1 SSH readiness check).
pub async fn probe_tcp_port(host: &str, port: u16, timeout_ms: u64) -> bool {
    let addr = format!("{host}:{port}");
    matches!(
        timeout(Duration::from_millis(timeout_ms), TcpStream::connect(addr)).await,
        Ok(Ok(_))
    )
}

/// Shell run inside the terminal: keeps the window open when ssh fails so its
/// error can be read. ssh's arguments arrive as `$@`, never interpolated.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
const SSH_WRAPPER: &str = r#"ssh "$@"; code=$?; if [ "$code" -ne 0 ]; then printf '\nssh exited with code %s. Press Enter to close.' "$code"; read -r _; fi"#;

/// Terminal argv: the emulator's own prefix, then `sh -c <wrapper> fleetdeck-ssh <ssh args...>`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn linux_terminal_argv(prefix: &[&str], ssh_args: &[String]) -> Vec<String> {
    prefix
        .iter()
        .copied()
        .chain(["sh", "-c", SSH_WRAPPER, "fleetdeck-ssh"])
        .map(String::from)
        .chain(ssh_args.iter().cloned())
        .collect()
}

/// Where ssh finds one wanted identity: a local `.pub` file whose private half
/// sits beside it or is held by the agent, or only the agent (no local file).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Identity {
    Local(String),
    AgentOnly(String),
}

/// A public key line's type and body (its comment ignored), or `None` for a
/// line that isn't a single-line OpenSSH public key.
fn key_identity(line: &str) -> Option<(String, String)> {
    let line = line.trim();
    if line.is_empty() || line.chars().any(|c| c.is_control()) {
        return None;
    }
    let mut parts = line.split_whitespace();
    let kind = parts.next()?;
    let body = parts.next()?;
    let known = kind.starts_with("ssh-") || kind.starts_with("ecdsa-") || kind.starts_with("sk-");
    let base64 = body
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '+' || c == '/' || c == '=');
    (known && base64).then(|| (kind.to_string(), body.to_string()))
}

/// Matches each wanted public key against the local `~/.ssh/*.pub` keys, in
/// the wanted order, without duplicates; malformed lines are dropped.
pub fn match_identities(wanted: &[String], local: &[LocalSshKey]) -> Vec<Identity> {
    let mut seen = Vec::new();
    let mut out = Vec::new();
    for line in wanted {
        let Some(id) = key_identity(line) else {
            continue;
        };
        if seen.contains(&id) {
            continue;
        }
        let found = local
            .iter()
            .find(|k| key_identity(&k.public_key).as_ref() == Some(&id));
        out.push(match found {
            Some(k) => Identity::Local(k.path.clone()),
            None => Identity::AgentOnly(line.trim().to_string()),
        });
        seen.push(id);
    }
    out
}

/// `-i <path>` per identity file and `-o IdentitiesOnly=yes`, so ssh offers
/// only these keys; nothing at all without identities (ssh's own defaults).
fn identity_args(paths: &[String]) -> Vec<String> {
    if paths.is_empty() {
        return Vec::new();
    }
    let mut args = Vec::new();
    for p in paths {
        args.push("-i".to_string());
        args.push(p.clone());
    }
    args.push("-o".to_string());
    args.push("IdentitiesOnly=yes".to_string());
    args
}

/// ssh's full argument list: the identity options, then `-- <target>`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn ssh_args(paths: &[String], target: &str) -> Vec<String> {
    let mut args = identity_args(paths);
    args.push("--".to_string());
    args.push(target.to_string());
    args
}

/// POSIX shell quoting for display and for macOS's `do script`.
fn shell_quote(s: &str) -> String {
    let safe = !s.is_empty()
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || "/._-=@:+,~".contains(c));
    if safe {
        s.to_string()
    } else {
        format!("'{}'", s.replace('\'', r"'\''"))
    }
}

/// Windows quoting for cmd.exe and PowerShell alike: double quotes (both
/// keep single quotes as part of the word). Windows paths can't hold `"`.
fn win_quote(s: &str) -> String {
    let safe = !s.is_empty()
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || r"\/._-=@:+,~".contains(c));
    if safe {
        s.to_string()
    } else {
        format!("\"{s}\"")
    }
}

/// How a pasted command line quotes its words.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Quoting {
    /// sh, bash, zsh (Linux, macOS).
    Posix,
    /// cmd.exe and PowerShell.
    Windows,
}

impl Quoting {
    /// This platform's shells.
    pub fn native() -> Self {
        if cfg!(windows) {
            Quoting::Windows
        } else {
            Quoting::Posix
        }
    }

    fn quote(self, s: &str) -> String {
        match self {
            Quoting::Posix => shell_quote(s),
            Quoting::Windows => win_quote(s),
        }
    }
}

/// The ssh command a user can paste into their own terminal.
pub fn ssh_command_line_for(quoting: Quoting, paths: &[String], target: &str) -> String {
    let mut words = vec!["ssh".to_string()];
    words.extend(identity_args(paths).iter().map(|a| quoting.quote(a)));
    words.push(target.to_string());
    words.join(" ")
}

/// The command line Open SSH hands to `cmd /K` on Windows, which cmd parses
/// once: every path is double-quoted, so `&`, `|`, `<`, `>` and `^` in it
/// stay literal. cmd still expands `%VAR%` inside quotes, so if any path
/// holds a `%` (or a `"`), no identity is passed at all and ssh runs as it
/// did before FleetDeck chose keys.
#[cfg_attr(not(windows), allow(dead_code))]
fn windows_console_command(paths: &[String], target: &str) -> String {
    let quotable = paths.iter().all(|p| !p.contains(['%', '"']));
    let paths: &[String] = if quotable { paths } else { &[] };
    let mut words = vec!["ssh".to_string()];
    for path in paths {
        words.push("-i".to_string());
        words.push(format!("\"{path}\""));
    }
    if !paths.is_empty() {
        words.push("-o".to_string());
        words.push("IdentitiesOnly=yes".to_string());
    }
    words.push("--".to_string());
    words.push(target.to_string());
    format!("title FleetDeck SSH& {}", words.join(" "))
}

/// The POSIX-shell command line (macOS's Terminal runs it through a shell).
pub fn ssh_command_line(paths: &[String], target: &str) -> String {
    ssh_command_line_for(Quoting::Posix, paths, target)
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn macos_terminal_script(paths: &[String], target: &str) -> String {
    let command = ssh_command_line(paths, target)
        .replace('\\', "\\\\")
        .replace('"', "\\\"");
    format!("tell application \"Terminal\" to do script \"{command}\"")
}

/// FNV-1a 64: a stable name for an agent-only key's file (std's hasher is
/// not stable across Rust releases).
fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        hash ^= u64::from(*b);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}

/// The file name an agent-only key is written under: one per key (its type
/// and body), whatever its comment.
fn agent_key_file_name(key: &str) -> Option<String> {
    let (kind, body) = key_identity(key)?;
    Some(format!(
        "fleetdeck-{:016x}.pub",
        fnv1a64(format!("{kind} {body}").as_bytes())
    ))
}

/// Writes an agent-only public key into `dir` (created 0700) as a 0600 file,
/// reusing the same file for the same key (left untouched when identical), so a copied command keeps working
/// and the folder holds at most one file per key.
fn write_agent_key(dir: &Path, key: &str) -> Result<PathBuf, String> {
    let name = agent_key_file_name(key).ok_or("invalid public key")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string())?;
    }
    let path = dir.join(name);
    let contents = format!("{}\n", key.trim());
    // Already written: leave it be, so an ssh reading it never sees it
    // truncated mid-rewrite. Only its mode is put right if needed.
    if fs::read_to_string(&path).is_ok_and(|c| c == contents) {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&path)
                .map_err(|e| e.to_string())?
                .permissions()
                .mode();
            if mode & 0o777 != 0o600 {
                fs::set_permissions(&path, fs::Permissions::from_mode(0o600))
                    .map_err(|e| e.to_string())?;
            }
        }
        return Ok(path);
    }
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts.open(&path).map_err(|e| e.to_string())?;
    file.write_all(contents.as_bytes())
        .map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).map_err(|e| e.to_string())?;
    }
    Ok(path)
}

/// Folder for agent-only keys' public files: the user's cache folder.
fn agent_key_dir() -> Option<PathBuf> {
    dirs::cache_dir().map(|d| d.join("fleetdeck").join("ssh-identities"))
}

/// The file to give `-i` for a local `.pub`: its private key beside it when
/// that exists (ssh can't load a private key from a `.pub` without an agent
/// holding the key), else the `.pub` itself (the agent signs).
fn identity_file(pub_path: &str) -> String {
    match pub_path.strip_suffix(".pub") {
        Some(private) if Path::new(private).is_file() => private.to_string(),
        _ => pub_path.to_string(),
    }
}

/// The `-i` paths for the wanted public keys: the local private key (or its
/// `.pub` when only that exists), else a written public file for the agent's
/// key.
pub fn resolve_identity_paths(public_keys: &[String]) -> Result<Vec<String>, String> {
    let identities = match_identities(public_keys, &read_local_ssh_keys());
    let mut paths = Vec::new();
    for identity in identities {
        match identity {
            Identity::Local(path) => paths.push(identity_file(&path)),
            Identity::AgentOnly(key) => {
                let dir = agent_key_dir().ok_or("no cache folder for SSH identities")?;
                paths.push(write_agent_key(&dir, &key)?.display().to_string());
            }
        }
    }
    Ok(paths)
}

/// `user@host` after checking both hold only safe characters.
fn validate_target(host: &str, user: &str) -> Result<String, String> {
    if host.is_empty()
        || !host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == ':' || c == '-')
    {
        return Err("invalid host".to_string());
    }
    if user.is_empty()
        || !user
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err("invalid username".to_string());
    }
    Ok(format!("{user}@{host}"))
}

/// The ssh command Open SSH runs, for Copy SSH command.
pub fn ssh_command(host: &str, user: &str, public_keys: &[String]) -> Result<String, String> {
    let target = validate_target(host, user)?;
    let paths = resolve_identity_paths(public_keys)?;
    Ok(ssh_command_line_for(Quoting::native(), &paths, &target))
}

/// Environment changes that stop an AppImage's variables leaking into a child
/// terminal: `None` removes the variable, `Some(v)` sets it to `v`. Colon lists
/// (PATH, LD_LIBRARY_PATH, ...) lose only their AppImage entries. Empty when
/// not running in an AppImage.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn appimage_env_fixes(vars: &[(String, String)]) -> Vec<(String, Option<String>)> {
    let Some((_, appdir)) = vars.iter().find(|(k, v)| k == "APPDIR" && !v.is_empty()) else {
        return Vec::new();
    };
    let mut fixes: Vec<(String, Option<String>)> = ["APPDIR", "APPIMAGE", "ARGV0", "OWD"]
        .iter()
        .map(|s| ((*s).to_string(), None))
        .collect();
    for (k, v) in vars {
        if !v.contains(appdir.as_str()) || fixes.iter().any(|(n, _)| n == k) {
            continue;
        }
        let fixed = if v.contains(':') {
            let kept: Vec<&str> = v
                .split(':')
                .filter(|e| !e.is_empty() && !e.starts_with(appdir.as_str()))
                .collect();
            if kept.is_empty() {
                None
            } else {
                Some(kept.join(":"))
            }
        } else {
            None
        };
        fixes.push((k.clone(), fixed));
    }
    fixes
}

/// Opens the OS default terminal running ssh to `<user>@<host>`, offering
/// only the given public keys' identities when any are given.
pub fn open_ssh_terminal(host: &str, user: &str, public_keys: &[String]) -> Result<(), String> {
    let target = validate_target(host, user)?;
    let paths = resolve_identity_paths(public_keys)?;

    #[cfg(target_os = "macos")]
    {
        let script = macos_terminal_script(&paths, &target);
        Command::new("osascript")
            .args(["-e", &script])
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // A new console running `cmd /K`, which keeps the window open after
        // ssh exits. The line is passed raw so cmd parses it exactly once.
        const CREATE_NEW_CONSOLE: u32 = 0x0000_0010;
        Command::new("cmd")
            .creation_flags(CREATE_NEW_CONSOLE)
            .raw_arg("/K")
            .raw_arg(windows_console_command(&paths, &target))
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }

    #[cfg(target_os = "linux")]
    {
        let terminals: [(&str, &[&str]); 6] = [
            ("ghostty", &["-e"]),
            ("kitty", &[]),
            ("alacritty", &["-e"]),
            ("wezterm", &["start", "--"]),
            ("gnome-terminal", &["--"]),
            ("xterm", &["-e"]),
        ];
        let args = ssh_args(&paths, &target);
        let env: Vec<(String, String)> = std::env::vars().collect();
        let fixes = appimage_env_fixes(&env);
        for (bin, prefix) in terminals {
            let mut cmd = Command::new(bin);
            cmd.args(linux_terminal_argv(prefix, &args));
            for (name, value) in &fixes {
                match value {
                    Some(v) => cmd.env(name, v),
                    None => cmd.env_remove(name),
                };
            }
            if cmd.spawn().is_ok() {
                return Ok(());
            }
        }
        Err("no supported terminal emulator found (tried ghostty, kitty, alacritty, wezterm, gnome-terminal, xterm)".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn linux_argv_wraps_ssh_in_a_shell() {
        let args = ssh_args(&["/a/id.pub".to_string()], "root@1.2.3.4");
        assert_eq!(
            linux_terminal_argv(&["-e"], &args),
            vec![
                "-e",
                "sh",
                "-c",
                SSH_WRAPPER,
                "fleetdeck-ssh",
                "-i",
                "/a/id.pub",
                "-o",
                "IdentitiesOnly=yes",
                "--",
                "root@1.2.3.4"
            ]
        );
    }

    #[test]
    fn wrapper_passes_all_arguments_to_ssh() {
        assert!(SSH_WRAPPER.starts_with(r#"ssh "$@";"#));
    }

    fn env(pairs: &[(&str, &str)]) -> Vec<(String, String)> {
        pairs
            .iter()
            .map(|(k, v)| ((*k).to_string(), (*v).to_string()))
            .collect()
    }

    fn fix_for<'a>(
        fixes: &'a [(String, Option<String>)],
        name: &str,
    ) -> Option<&'a Option<String>> {
        fixes.iter().find(|(n, _)| n == name).map(|(_, v)| v)
    }

    #[test]
    fn no_appimage_no_changes() {
        let vars = env(&[("HOME", "/home/u"), ("PATH", "/usr/bin")]);
        assert!(appimage_env_fixes(&vars).is_empty());
    }

    #[test]
    fn appimage_vars_removed() {
        let vars = env(&[
            ("APPDIR", "/tmp/.mount_x"),
            ("APPIMAGE", "/home/u/x.AppImage"),
            ("HOME", "/home/u"),
        ]);
        let fixes = appimage_env_fixes(&vars);
        assert_eq!(fix_for(&fixes, "APPDIR"), Some(&None));
        assert_eq!(fix_for(&fixes, "APPIMAGE"), Some(&None));
        assert_eq!(fix_for(&fixes, "HOME"), None);
    }

    #[test]
    fn path_keeps_user_entries() {
        let vars = env(&[
            ("APPDIR", "/tmp/.mount_x"),
            ("PATH", "/tmp/.mount_x/usr/bin:/usr/local/bin:/usr/bin"),
        ]);
        let fixes = appimage_env_fixes(&vars);
        assert_eq!(
            fix_for(&fixes, "PATH"),
            Some(&Some("/usr/local/bin:/usr/bin".to_string()))
        );
    }

    #[test]
    fn list_with_only_appimage_entries_is_removed() {
        let vars = env(&[
            ("APPDIR", "/tmp/.mount_x"),
            ("LD_LIBRARY_PATH", "/tmp/.mount_x/usr/lib:/tmp/.mount_x/lib"),
        ]);
        let fixes = appimage_env_fixes(&vars);
        assert_eq!(fix_for(&fixes, "LD_LIBRARY_PATH"), Some(&None));
    }

    fn local(filename: &str, path: &str, public_key: &str) -> LocalSshKey {
        LocalSshKey {
            filename: filename.to_string(),
            path: path.to_string(),
            public_key: public_key.to_string(),
            comment: None,
        }
    }

    const ED: &str = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEd me@laptop";
    const RSA: &str = "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQ work@laptop";
    const AGENT: &str = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOnePassword 1password";

    #[test]
    fn a_wanted_key_with_a_local_file_uses_that_file() {
        let locals = vec![
            local("id_rsa.pub", "/home/u/.ssh/id_rsa.pub", RSA),
            local("id_ed25519.pub", "/home/u/.ssh/id_ed25519.pub", ED),
        ];
        // The comment differs: only the type and key body are compared.
        let wanted = vec!["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEd other-comment".to_string()];
        assert_eq!(
            match_identities(&wanted, &locals),
            vec![Identity::Local("/home/u/.ssh/id_ed25519.pub".to_string())]
        );
    }

    #[test]
    fn a_wanted_key_without_a_local_file_is_agent_only() {
        let locals = vec![local("id_ed25519.pub", "/home/u/.ssh/id_ed25519.pub", ED)];
        let wanted = vec![AGENT.to_string(), ED.to_string()];
        assert_eq!(
            match_identities(&wanted, &locals),
            vec![
                Identity::AgentOnly(AGENT.to_string()),
                Identity::Local("/home/u/.ssh/id_ed25519.pub".to_string()),
            ]
        );
    }

    #[test]
    fn duplicate_and_malformed_wanted_keys_are_dropped() {
        let wanted = vec![
            ED.to_string(),
            format!("  {ED}  "),
            "not a key".to_string(),
            "ssh-ed25519 AAAA\nInjected".to_string(),
            "ssh-ed25519 AAAA bad\ncomment".to_string(),
            String::new(),
        ];
        assert_eq!(
            match_identities(&wanted, &[]),
            vec![Identity::AgentOnly(ED.to_string())]
        );
    }

    #[test]
    fn no_identities_means_no_extra_ssh_args() {
        assert!(identity_args(&[]).is_empty());
    }

    #[test]
    fn identities_add_i_flags_and_identities_only() {
        let paths = vec!["/a/id.pub".to_string(), "/b/k.pub".to_string()];
        assert_eq!(
            identity_args(&paths),
            vec![
                "-i",
                "/a/id.pub",
                "-i",
                "/b/k.pub",
                "-o",
                "IdentitiesOnly=yes"
            ]
        );
    }

    #[test]
    fn ssh_args_end_with_the_target_after_a_separator() {
        let paths = vec!["/a/id.pub".to_string()];
        assert_eq!(
            ssh_args(&paths, "root@1.2.3.4"),
            vec![
                "-i",
                "/a/id.pub",
                "-o",
                "IdentitiesOnly=yes",
                "--",
                "root@1.2.3.4"
            ]
        );
        assert_eq!(ssh_args(&[], "root@1.2.3.4"), vec!["--", "root@1.2.3.4"]);
    }

    #[test]
    fn command_line_matches_todays_without_identities() {
        assert_eq!(ssh_command_line(&[], "root@1.2.3.4"), "ssh root@1.2.3.4");
    }

    #[test]
    fn command_line_quotes_paths_that_need_it() {
        let paths = vec![
            "/home/u/.ssh/id_ed25519.pub".to_string(),
            "/home/John Smith/.ssh/it's.pub".to_string(),
        ];
        assert_eq!(
            ssh_command_line(&paths, "root@1.2.3.4"),
            "ssh -i /home/u/.ssh/id_ed25519.pub -i '/home/John Smith/.ssh/it'\\''s.pub' -o IdentitiesOnly=yes root@1.2.3.4"
        );
    }

    #[test]
    fn windows_command_line_double_quotes_paths() {
        let paths = vec![
            r"C:\Users\ann\.ssh\id_ed25519".to_string(),
            r"C:\Users\John Smith\.ssh\id_ed25519".to_string(),
        ];
        assert_eq!(
            ssh_command_line_for(Quoting::Windows, &paths, "root@1.2.3.4"),
            r#"ssh -i C:\Users\ann\.ssh\id_ed25519 -i "C:\Users\John Smith\.ssh\id_ed25519" -o IdentitiesOnly=yes root@1.2.3.4"#
        );
    }

    #[test]
    fn windows_command_line_never_uses_single_quotes() {
        let paths = vec![r"C:\Users\O'Neil\.ssh\id".to_string()];
        let line = ssh_command_line_for(Quoting::Windows, &paths, "root@1.2.3.4");
        assert_eq!(
            line,
            r#"ssh -i "C:\Users\O'Neil\.ssh\id" -o IdentitiesOnly=yes root@1.2.3.4"#
        );
    }

    #[test]
    fn posix_command_line_is_unchanged() {
        let paths = vec!["/home/u/.ssh/id_ed25519".to_string()];
        assert_eq!(
            ssh_command_line_for(Quoting::Posix, &paths, "root@1.2.3.4"),
            "ssh -i /home/u/.ssh/id_ed25519 -o IdentitiesOnly=yes root@1.2.3.4"
        );
    }

    #[test]
    fn windows_console_quotes_cmd_metacharacters() {
        let paths = vec![r"C:\Users\R&D\.ssh\id_ed25519".to_string()];
        assert_eq!(
            windows_console_command(&paths, "root@1.2.3.4"),
            r#"title FleetDeck SSH& ssh -i "C:\Users\R&D\.ssh\id_ed25519" -o IdentitiesOnly=yes -- root@1.2.3.4"#
        );
        let paths = vec![r"C:\Users\a|b^c<d>e\.ssh\k".to_string()];
        assert_eq!(
            windows_console_command(&paths, "root@1.2.3.4"),
            r#"title FleetDeck SSH& ssh -i "C:\Users\a|b^c<d>e\.ssh\k" -o IdentitiesOnly=yes -- root@1.2.3.4"#
        );
    }

    #[test]
    fn windows_console_drops_identities_it_cannot_quote() {
        // cmd expands %VAR% even inside quotes: fall back to plain ssh.
        let paths = vec![
            r"C:\Users\ann\.ssh\ok".to_string(),
            r"C:\Users\100%off\.ssh\id".to_string(),
        ];
        assert_eq!(
            windows_console_command(&paths, "root@1.2.3.4"),
            "title FleetDeck SSH& ssh -- root@1.2.3.4"
        );
    }

    #[test]
    fn windows_console_without_identities_is_plain_ssh() {
        assert_eq!(
            windows_console_command(&[], "root@1.2.3.4"),
            "title FleetDeck SSH& ssh -- root@1.2.3.4"
        );
    }

    #[test]
    fn agent_key_file_name_is_stable_and_ignores_the_comment() {
        let a = agent_key_file_name(AGENT).unwrap();
        let b = agent_key_file_name("ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOnePassword renamed")
            .unwrap();
        assert_eq!(a, b);
        assert!(a.starts_with("fleetdeck-") && a.ends_with(".pub"));
        assert_ne!(a, agent_key_file_name(ED).unwrap());
    }

    #[test]
    fn a_local_key_uses_its_private_file_when_it_exists() {
        let dir = std::env::temp_dir().join(format!("fd-ssh-priv-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let with_private = dir.join("id_ed25519.pub");
        fs::write(&with_private, ED).unwrap();
        fs::write(dir.join("id_ed25519"), "private").unwrap();
        let pub_only = dir.join("op.pub");
        fs::write(&pub_only, AGENT).unwrap();

        assert_eq!(
            identity_file(&with_private.display().to_string()),
            dir.join("id_ed25519").display().to_string()
        );
        assert_eq!(
            identity_file(&pub_only.display().to_string()),
            pub_only.display().to_string()
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_identical_agent_key_file_is_not_rewritten() {
        let dir = std::env::temp_dir().join(format!("fd-ssh-same-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let path = write_agent_key(&dir, AGENT).unwrap();
        let past = std::time::SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000);
        fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(past)
            .unwrap();
        write_agent_key(&dir, AGENT).unwrap();
        assert_eq!(fs::metadata(&path).unwrap().modified().unwrap(), past);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn agent_only_key_is_written_private_and_reused() {
        let dir = std::env::temp_dir().join(format!("fd-ssh-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let first = write_agent_key(&dir, AGENT).unwrap();
        let second = write_agent_key(&dir, AGENT).unwrap();
        assert_eq!(first, second);
        assert_eq!(fs::read_to_string(&first).unwrap(), format!("{AGENT}\n"));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&first).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600);
            let dir_mode = fs::metadata(&dir).unwrap().permissions().mode() & 0o777;
            assert_eq!(dir_mode, 0o700);
        }
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn macos_script_escapes_for_applescript() {
        let paths = vec!["/Users/a b/.ssh/k\"q.pub".to_string()];
        let script = macos_terminal_script(&paths, "root@1.2.3.4");
        assert_eq!(
            script,
            "tell application \"Terminal\" to do script \"ssh -i '/Users/a b/.ssh/k\\\"q.pub' -o IdentitiesOnly=yes root@1.2.3.4\""
        );
    }

    #[test]
    fn target_validation_rejects_injection() {
        assert_eq!(validate_target("1.2.3.4", "root").unwrap(), "root@1.2.3.4");
        assert!(validate_target("1.2.3.4;rm", "root").is_err());
        assert!(validate_target("1.2.3.4", "ro ot").is_err());
    }

    #[test]
    fn empty_appdir_means_no_changes() {
        let vars = env(&[("APPDIR", ""), ("PATH", "/usr/bin")]);
        assert!(appimage_env_fixes(&vars).is_empty());
    }
}
