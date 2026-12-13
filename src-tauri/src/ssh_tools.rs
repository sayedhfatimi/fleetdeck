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

/// Names of environment variables an AppImage injected (so a child terminal
/// does not load the image's libraries). Empty when not running in an AppImage.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn appimage_env_to_remove(vars: &[(String, String)]) -> Vec<String> {
    let Some((_, appdir)) = vars.iter().find(|(k, v)| k == "APPDIR" && !v.is_empty()) else {
        return Vec::new();
    };
    let mut names: Vec<String> = ["APPDIR", "APPIMAGE", "ARGV0", "OWD"]
        .iter()
        .map(|s| (*s).to_string())
        .collect();
    for (k, v) in vars {
        if v.contains(appdir.as_str()) && !names.contains(k) {
            names.push(k.clone());
        }
    }
    names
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
        let removals = appimage_env_to_remove(&env);
        for (bin, prefix) in terminals {
            let mut cmd = Command::new(bin);
            cmd.args(linux_terminal_argv(prefix, &target));
            for name in &removals {
                cmd.env_remove(name);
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

    #[test]
    fn no_appimage_no_removals() {
        let vars = vec![
            ("HOME".to_string(), "/home/u".to_string()),
            ("PATH".to_string(), "/usr/bin".to_string()),
        ];
        assert!(appimage_env_to_remove(&vars).is_empty());
    }

    #[test]
    fn appimage_vars_removed() {
        let vars = vec![
            ("APPDIR".to_string(), "/tmp/.mount_x".to_string()),
            (
                "LD_LIBRARY_PATH".to_string(),
                "/tmp/.mount_x/usr/lib:/usr/lib".to_string(),
            ),
            ("HOME".to_string(), "/home/u".to_string()),
        ];
        let removed = appimage_env_to_remove(&vars);
        assert!(removed.contains(&"APPDIR".to_string()));
        assert!(removed.contains(&"LD_LIBRARY_PATH".to_string()));
        assert!(!removed.contains(&"HOME".to_string()));
    }
}
