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
            .args(["/C", "start", "ssh", &target])
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }

    #[cfg(target_os = "linux")]
    {
        let terminals: [(&str, &[&str]); 6] = [
            ("ghostty", &["-e", "ssh"]),
            ("kitty", &["ssh"]),
            ("alacritty", &["-e", "ssh"]),
            ("wezterm", &["start", "--", "ssh"]),
            ("gnome-terminal", &["--", "ssh"]),
            ("xterm", &["-e", "ssh"]),
        ];
        for (bin, args) in terminals {
            let mut cmd = Command::new(bin);
            cmd.args(args).arg(&target);
            if cmd.spawn().is_ok() {
                return Ok(());
            }
        }
        Err("no supported terminal emulator found (tried ghostty, kitty, alacritty, wezterm, gnome-terminal, xterm)".to_string())
    }
}
