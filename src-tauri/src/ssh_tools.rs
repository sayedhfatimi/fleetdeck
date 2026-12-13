use serde::Serialize;
use std::fs;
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
/// error can be read. The target arrives as `$1`, never interpolated.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
const SSH_WRAPPER: &str = r#"ssh -- "$1"; code=$?; if [ "$code" -ne 0 ]; then printf '\nssh exited with code %s. Press Enter to close.' "$code"; read -r _; fi"#;

/// Terminal argv: the emulator's own prefix, then `sh -c <wrapper> fleetdeck-ssh <target>`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn linux_terminal_argv(prefix: &[&str], target: &str) -> Vec<String> {
    prefix
        .iter()
        .copied()
        .chain(["sh", "-c", SSH_WRAPPER, "fleetdeck-ssh", target])
        .map(String::from)
        .collect()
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

/// Opens the OS default terminal running `ssh <user>@<host>`.
pub fn open_ssh_terminal(host: &str, user: &str) -> Result<(), String> {
    // Reject anything other than clean IP/hostname + username characters
    if !host
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == ':' || c == '-')
    {
        return Err("invalid host".to_string());
    }
    if !user
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err("invalid username".to_string());
    }

    let target = format!("{user}@{host}");

    #[cfg(target_os = "macos")]
    {
        let script = format!("tell application \"Terminal\" to do script \"ssh {target}\"");
        Command::new("osascript")
            .args(["-e", &script])
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", "FleetDeck SSH", "cmd", "/K", "ssh", &target])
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
        let env: Vec<(String, String)> = std::env::vars().collect();
        let fixes = appimage_env_fixes(&env);
        for (bin, prefix) in terminals {
            let mut cmd = Command::new(bin);
            cmd.args(linux_terminal_argv(prefix, &target));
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
        assert_eq!(
            linux_terminal_argv(&["-e"], "root@1.2.3.4"),
            vec![
                "-e",
                "sh",
                "-c",
                SSH_WRAPPER,
                "fleetdeck-ssh",
                "root@1.2.3.4"
            ]
        );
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

    #[test]
    fn empty_appdir_means_no_changes() {
        let vars = env(&[("APPDIR", ""), ("PATH", "/usr/bin")]);
        assert!(appimage_env_fixes(&vars).is_empty());
    }
}
