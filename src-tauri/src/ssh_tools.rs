use serde::Serialize;
use std::ffi::OsString;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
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

/// Where ssh finds one wanted identity that FleetDeck has located: a file
/// to give `-i` (a private key, or a `.pub` whose key the agent holds), or a
/// key only the agent holds, whose public half is written out for `-i`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Identity {
    File(String),
    Agent(String),
}

/// A `~/.ssh/*.pub` file, and the private key beside it if there is one.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PubKeyFile {
    pub path: String,
    pub key: String,
    pub private: Option<String>,
}

/// Everything FleetDeck can find a key in, without passphrases.
#[derive(Debug, Clone, Default)]
pub struct KeySources {
    /// `~/.ssh/*.pub` files.
    pub pub_files: Vec<PubKeyFile>,
    /// `~/.ssh` private keys with no `.pub` beside them: (path, public key).
    pub private_only: Vec<(String, String)>,
    /// The agent's keys (`ssh-add -L`).
    pub agent: Vec<String>,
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

/// The identities FleetDeck can actually offer for the wanted keys, in the
/// wanted order, without duplicates. A key is located as: its private key in
/// `~/.ssh` (beside its `.pub`, or alone with its public key readable), or a
/// key the agent holds. Keys found nowhere are dropped, so ssh is never asked
/// for an identity it can't use (with none left, plain ssh runs).
pub fn locate_identities(wanted: &[String], src: &KeySources) -> Vec<Identity> {
    let same = |a: &str, id: &(String, String)| key_identity(a).as_ref() == Some(id);
    let mut seen = Vec::new();
    let mut out = Vec::new();
    for line in wanted {
        let Some(id) = key_identity(line) else {
            continue;
        };
        if seen.contains(&id) {
            continue;
        }
        seen.push(id.clone());
        let pub_file = src.pub_files.iter().find(|f| same(&f.key, &id));
        if let Some(private) = pub_file.and_then(|f| f.private.clone()) {
            out.push(Identity::File(private));
        } else if let Some((path, _)) = src.private_only.iter().find(|(_, k)| same(k, &id)) {
            out.push(Identity::File(path.clone()));
        } else if src.agent.iter().any(|k| same(k, &id)) {
            out.push(match pub_file {
                Some(f) => Identity::File(f.path.clone()),
                None => Identity::Agent(line.trim().to_string()),
            });
        }
    }
    out
}

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn base64_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (u32::from(chunk[0]) << 16)
            | (u32::from(*chunk.get(1).unwrap_or(&0)) << 8)
            | u32::from(*chunk.get(2).unwrap_or(&0));
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(B64[((n >> (18 - 6 * i)) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

fn base64_decode(text: &str) -> Option<Vec<u8>> {
    let text = text.trim_end_matches('=');
    let mut out = Vec::with_capacity(text.len() * 3 / 4);
    let mut acc: u32 = 0;
    let mut bits = 0;
    for c in text.bytes() {
        let v = B64.iter().position(|&b| b == c)? as u32;
        acc = (acc << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    Some(out)
}

/// One SSH wire-format string at `pos`, advancing it.
fn read_ssh_string<'a>(bytes: &'a [u8], pos: &mut usize) -> Option<&'a [u8]> {
    let len_bytes: [u8; 4] = bytes.get(*pos..*pos + 4)?.try_into().ok()?;
    let len = u32::from_be_bytes(len_bytes) as usize;
    let start = *pos + 4;
    let s = bytes.get(start..start.checked_add(len)?)?;
    *pos = start + len;
    Some(s)
}

/// The public key line (`type base64`) of an OpenSSH (`openssh-key-v1`)
/// private key file, read from its unencrypted header: no passphrase is
/// needed or asked for. `None` for any other file or format.
fn openssh_private_public_key(text: &str) -> Option<String> {
    const BEGIN: &str = "-----BEGIN OPENSSH PRIVATE KEY-----";
    const END: &str = "-----END OPENSSH PRIVATE KEY-----";
    let start = text.find(BEGIN)? + BEGIN.len();
    let end = start + text[start..].find(END)?;
    let body: String = text[start..end].split_whitespace().collect();
    let raw = base64_decode(&body)?;
    let rest = raw.strip_prefix(b"openssh-key-v1\0")?;
    let mut pos = 0;
    read_ssh_string(rest, &mut pos)?; // cipher
    read_ssh_string(rest, &mut pos)?; // kdf
    read_ssh_string(rest, &mut pos)?; // kdf options
    let count: [u8; 4] = rest.get(pos..pos + 4)?.try_into().ok()?;
    if u32::from_be_bytes(count) == 0 {
        return None;
    }
    pos += 4;
    let blob = read_ssh_string(rest, &mut pos)?;
    let mut blob_pos = 0;
    let kind = std::str::from_utf8(read_ssh_string(blob, &mut blob_pos)?).ok()?;
    let line = format!("{kind} {}", base64_encode(blob));
    key_identity(&line).map(|_| line)
}

/// The private key beside a `.pub`, if that file exists.
fn private_sibling(pub_path: &str) -> Option<String> {
    let private = pub_path.strip_suffix(".pub")?;
    Path::new(private).is_file().then(|| private.to_string())
}

/// Private keys in `dir` with no `.pub` beside them whose public key can be
/// read (OpenSSH format): (path, public key line).
fn read_private_only_keys(dir: &Path) -> Vec<(String, String)> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        // fs::metadata follows symlinks (DirEntry::metadata doesn't).
        let is_small_file = fs::metadata(&path).is_ok_and(|m| m.is_file() && m.len() < 64 * 1024);
        if !is_small_file || path.extension().is_some_and(|e| e == "pub") {
            continue;
        }
        let mut sibling = path.clone().into_os_string();
        sibling.push(".pub");
        if Path::new(&sibling).exists() {
            continue;
        }
        let Ok(text) = fs::read_to_string(&path) else {
            continue;
        };
        if let Some(key) = openssh_private_public_key(&text) {
            found.push((path.display().to_string(), key));
        }
    }
    found.sort();
    found
}

/// The key lines of an `ssh-add -L` listing.
fn parse_agent_listing(out: &str) -> Vec<String> {
    out.lines()
        .filter(|l| key_identity(l).is_some())
        .map(|l| l.trim().to_string())
        .collect()
}

/// How long FleetDeck waits for `ssh -G` or `ssh-add -L` before treating the
/// agent as unavailable.
const AGENT_LOOKUP_TIMEOUT: Duration = Duration::from_secs(3);

/// The environment's Unicode variables (`std::env::vars` panics on any
/// other). Only the Windows path uses it: on Unix `child_env_fixes` cleans
/// every variable as bytes, Unicode or not.
#[cfg_attr(unix, allow(dead_code))]
fn unicode_vars(
    vars: impl IntoIterator<Item = (std::ffi::OsString, std::ffi::OsString)>,
) -> Vec<(String, String)> {
    vars.into_iter()
        .filter_map(|(k, v)| Some((k.into_string().ok()?, v.into_string().ok()?)))
        .collect()
}

/// A console program run without a window (Windows), without stdin, and with
/// the same AppImage environment fixes as the terminal, so it sees what the
/// terminal's ssh will.
fn quiet_command(program: &str) -> Command {
    quiet_command_in(program, child_env_fixes(std::env::vars_os()))
}

fn quiet_command_in(
    program: &str,
    fixes: Vec<(std::ffi::OsString, Option<std::ffi::OsString>)>,
) -> Command {
    let mut cmd = Command::new(program);
    cmd.stdin(Stdio::null()).stderr(Stdio::null());
    for (name, value) in fixes {
        match value {
            Some(v) => cmd.env(name, v),
            None => cmd.env_remove(name),
        };
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// A helper command that finished: how, and its standard output.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Finished {
    success: bool,
    code: Option<i32>,
    stdout: String,
}

/// Runs the command for at most `limit`. `Err` if it can't start or
/// overruns (it is then killed).
fn output_within(mut cmd: Command, limit: Duration) -> Result<Finished, String> {
    cmd.stdout(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let mut stdout = child.stdout.take().ok_or("no stdout")?;
    // A read error (including output that isn't UTF-8) fails the lookup,
    // never reads as success with empty output.
    let reader = std::thread::spawn(move || {
        let mut out = String::new();
        std::io::Read::read_to_string(&mut stdout, &mut out)
            .map(|_| out)
            .map_err(|e| format!("reading output: {e}"))
    });
    let deadline = Instant::now() + limit;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(20));
            }
            other => {
                let _ = child.kill();
                let _ = child.wait();
                // The reader isn't joined: a grandchild may still hold the
                // pipe open, so it is left to finish on its own (detached).
                drop(reader);
                return Err(match other {
                    Err(e) => e.to_string(),
                    _ => format!("timed out after {}s", limit.as_secs_f32()),
                });
            }
        }
    };
    let stdout = reader.join().map_err(|_| "reading output failed")??;
    Ok(Finished {
        success: status.success(),
        code: status.code(),
        stdout,
    })
}

/// What the user's ssh config says about the agent for a target (`ssh -G`).
#[derive(Debug, Clone, PartialEq, Eq)]
enum AgentConfig {
    /// No `IdentityAgent`: ssh uses `SSH_AUTH_SOCK`.
    Unset,
    /// `IdentityAgent none`: ssh uses no agent.
    Disabled,
    /// `IdentityAgent SSH_AUTH_SOCK`.
    FromEnv,
    /// A socket path, as ssh printed it.
    Socket(String),
}

/// Reads the `identityagent` line of `ssh -G` output.
fn parse_identity_agent(ssh_g: &str) -> AgentConfig {
    for line in ssh_g.lines() {
        let Some((key, value)) = line.trim().split_once(' ') else {
            continue;
        };
        if !key.eq_ignore_ascii_case("identityagent") {
            continue;
        }
        let value = value.trim();
        return match value {
            "none" => AgentConfig::Disabled,
            "SSH_AUTH_SOCK" => AgentConfig::FromEnv,
            "" => AgentConfig::Unset,
            path => AgentConfig::Socket(path.to_string()),
        };
    }
    AgentConfig::Unset
}

/// Expands an `IdentityAgent` path as ssh does: a leading `~`, `%d` (home),
/// `%%`, `${VAR}`, and the legacy whole-value `$VAR`. `None` when a variable
/// or the home is unknown. (Recent `ssh -G` prints it expanded already; older
/// ones may not.)
fn expand_agent_path(
    value: &str,
    home: Option<&Path>,
    env: impl Fn(&str) -> Option<OsString>,
) -> Option<OsString> {
    // The legacy form: a value starting with `$` (not `${`) names an
    // environment variable holding the socket path; ssh -G prints it raw.
    if let Some(name) = value.strip_prefix('$').filter(|n| !n.starts_with('{')) {
        return env(name);
    }
    let mut out = OsString::new();
    let mut rest = value;
    if rest == "~" || rest.starts_with("~/") {
        out.push(home?.as_os_str());
        rest = &rest[1..];
    }
    while let Some(i) = rest.find(['%', '$']) {
        out.push(&rest[..i]);
        let tail = &rest[i..];
        if let Some(after) = tail.strip_prefix("%d") {
            out.push(home?.as_os_str());
            rest = after;
        } else if let Some(after) = tail.strip_prefix("%%") {
            out.push("%");
            rest = after;
        } else if let Some(after) = tail.strip_prefix("${") {
            let end = after.find('}')?;
            out.push(env(&after[..end])?);
            rest = &after[end + 1..];
        } else {
            out.push(&tail[..1]);
            rest = &tail[1..];
        }
    }
    out.push(rest);
    Some(out)
}

/// The agent socket ssh will use: its config's `IdentityAgent`, else
/// `SSH_AUTH_SOCK`. `None` for no agent. Paths are `OsString`s, so a socket
/// path that isn't UTF-8 still works.
fn agent_socket(
    config: &AgentConfig,
    env_sock: Option<OsString>,
    home: Option<&Path>,
    env: impl Fn(&str) -> Option<OsString>,
) -> Option<OsString> {
    match config {
        AgentConfig::Unset | AgentConfig::FromEnv => env_sock.filter(|s| !s.is_empty()),
        AgentConfig::Disabled => None,
        AgentConfig::Socket(path) => expand_agent_path(path, home, env),
    }
}

/// The agent setting from `ssh -G`; a failure or timeout is an error.
fn agent_config_from(ssh_g: Result<Finished, String>) -> Result<AgentConfig, String> {
    let out = ssh_g.map_err(|e| format!("ssh -G: {e}"))?;
    if !out.success {
        return Err(format!("ssh -G exited with {:?}", out.code));
    }
    Ok(parse_identity_agent(&out.stdout))
}

/// The agent's keys from `ssh-add -L`: exit 0 lists them, exit 1 with "no
/// identities" is an empty agent; anything else (2: agent unreachable, a
/// timeout) is an error.
fn agent_listing_from(ssh_add: Result<Finished, String>) -> Result<Vec<String>, String> {
    let out = ssh_add.map_err(|e| format!("ssh-add -L: {e}"))?;
    if out.success {
        return Ok(parse_agent_listing(&out.stdout));
    }
    if out.code == Some(1) && out.stdout.contains("no identities") {
        return Ok(Vec::new());
    }
    Err(format!("ssh-add -L exited with {:?}", out.code))
}

/// The keys held by the agent ssh will use for `target`: the socket named by
/// `IdentityAgent` in the user's ssh config (`ssh -G`), else `SSH_AUTH_SOCK`,
/// asked with `ssh-add -L` (that socket set for that child only). Windows'
/// OpenSSH agent needs no socket. No agent configured is no keys; a failed or
/// timed-out lookup (3 s each) is an error, so the caller runs plain ssh
/// rather than hide the agent's keys behind IdentitiesOnly.
fn agent_keys(target: &str) -> Result<Vec<String>, String> {
    let mut ssh_g = quiet_command("ssh");
    ssh_g.arg("-G").arg(target);
    let config = agent_config_from(output_within(ssh_g, AGENT_LOOKUP_TIMEOUT))?;
    let socket = agent_socket(
        &config,
        std::env::var_os("SSH_AUTH_SOCK"),
        dirs::home_dir().as_deref(),
        |name: &str| std::env::var_os(name),
    );
    let mut ssh_add = quiet_command("ssh-add");
    ssh_add.arg("-L");
    match socket {
        Some(sock) => {
            ssh_add.env("SSH_AUTH_SOCK", sock);
            agent_listing_from(output_within(ssh_add, AGENT_LOOKUP_TIMEOUT))
        }
        // Windows' default agent pipe: no socket was named, so an agent that
        // isn't running means no agent, not a failure.
        None if cfg!(windows) && config != AgentConfig::Disabled => Ok(agent_listing_from(
            output_within(ssh_add, AGENT_LOOKUP_TIMEOUT),
        )
        .unwrap_or_default()),
        None => Ok(Vec::new()),
    }
}

/// Reads every key source: `~/.ssh` and the agent ssh will use for `target`.
fn key_sources(target: &str) -> Result<KeySources, String> {
    let pub_files = read_local_ssh_keys()
        .into_iter()
        .map(|k| PubKeyFile {
            private: private_sibling(&k.path),
            path: k.path,
            key: k.public_key,
        })
        .collect();
    let private_only = dirs::home_dir()
        .map(|h| read_private_only_keys(&h.join(".ssh")))
        .unwrap_or_default();
    Ok(KeySources {
        pub_files,
        private_only,
        agent: agent_keys(target)?,
    })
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

/// ssh's arguments: the identity options, then the target (validated not
/// to start with `-`, so no `--` is needed).
fn ssh_args(paths: &[String], target: &str) -> Vec<String> {
    let mut args = identity_args(paths);
    args.push(target.to_string());
    args
}

/// The identities a platform's terminal can be given: on Windows cmd expands
/// `%VAR%` even inside quotes (and paths can't be quoted around a `"`), so if
/// any path holds one, none is passed and ssh runs as it did before.
fn usable_paths(quoting: Quoting, paths: &[String]) -> &[String] {
    let unquotable = |p: &String| p.contains(['%', '"']);
    if quoting == Quoting::Windows && paths.iter().any(unquotable) {
        &[]
    } else {
        paths
    }
}

/// ssh's arguments as both Open SSH and Copy SSH command use them.
fn ssh_invocation(quoting: Quoting, paths: &[String], target: &str) -> Vec<String> {
    ssh_args(usable_paths(quoting, paths), target)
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
/// `,` is quoted (PowerShell splits on it). A `$` is left as is although
/// PowerShell expands it inside double quotes: such paths are rare.
fn win_quote(s: &str) -> String {
    let safe = !s.is_empty()
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || r"\/._-=@:+~".contains(c));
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

/// The ssh command a user can paste into their own terminal: the same
/// arguments Open SSH runs, quoted for the platform's shells.
pub fn ssh_command_line_for(quoting: Quoting, paths: &[String], target: &str) -> String {
    let mut words = vec!["ssh".to_string()];
    words.extend(
        ssh_invocation(quoting, paths, target)
            .iter()
            .map(|a| quoting.quote(a)),
    );
    words.join(" ")
}

/// The command line Open SSH hands to `cmd /K` on Windows, which cmd parses
/// once: exactly the command Copy SSH command gives, so the two match. Paths
/// with `&`, `|`, `<`, `>` or `^` are double-quoted, which keeps them literal.
#[cfg_attr(not(windows), allow(dead_code))]
fn windows_console_command(paths: &[String], target: &str) -> String {
    format!(
        "title FleetDeck SSH& {}",
        ssh_command_line_for(Quoting::Windows, paths, target)
    )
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

/// The `-i` paths for the wanted public keys: each located identity's file,
/// with agent-only keys' public halves written to `cache`.
fn resolve_identity_paths_with(
    public_keys: &[String],
    src: &KeySources,
    cache: Option<&Path>,
) -> Result<Vec<String>, String> {
    let mut paths = Vec::new();
    for identity in locate_identities(public_keys, src) {
        match identity {
            Identity::File(path) => paths.push(path),
            Identity::Agent(key) => {
                let dir = cache.ok_or("no cache folder for SSH identities")?;
                paths.push(write_agent_key(dir, &key)?.display().to_string());
            }
        }
    }
    Ok(paths)
}

/// The `-i` paths for the wanted public keys, from `~/.ssh` and the agent.
pub fn resolve_identity_paths(public_keys: &[String], target: &str) -> Result<Vec<String>, String> {
    if public_keys.is_empty() {
        return Ok(Vec::new());
    }
    resolve_identity_paths_with(
        public_keys,
        &key_sources(target)?,
        agent_key_dir().as_deref(),
    )
}

/// The resolved paths, or none (plain ssh, logged) if they couldn't be
/// prepared: a missing cache folder never stops Open SSH or Copy.
fn paths_or_plain(resolved: Result<Vec<String>, String>) -> Vec<String> {
    resolved.unwrap_or_else(|err| {
        eprintln!("FleetDeck SSH: couldn't prepare key identities ({err}); using plain ssh");
        Vec::new()
    })
}

/// `user@host` after checking both hold only safe characters.
fn validate_target(host: &str, user: &str) -> Result<String, String> {
    if host.is_empty()
        || host.starts_with('-')
        || !host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == ':' || c == '-')
    {
        return Err("invalid host".to_string());
    }
    if user.is_empty()
        || user.starts_with('-')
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
    let paths = paths_or_plain(resolve_identity_paths(public_keys, &target));
    Ok(ssh_command_line_for(Quoting::native(), &paths, &target))
}

/// Environment changes that stop an AppImage's variables leaking into a child
/// terminal: `None` removes the variable, `Some(v)` sets it to `v`. Colon lists
/// (PATH, LD_LIBRARY_PATH, ...) lose only their AppImage entries. Empty when
/// not running in an AppImage.
/// Windows (and tests) only: Unix cleans the variables as bytes.
#[cfg_attr(unix, allow(dead_code))]
fn appimage_env_fixes(vars: &[(String, String)]) -> Vec<(String, Option<String>)> {
    let bytes: Vec<(Vec<u8>, Vec<u8>)> = vars
        .iter()
        .map(|(k, v)| (k.clone().into_bytes(), v.clone().into_bytes()))
        .collect();
    appimage_fixes_bytes(&bytes)
        .into_iter()
        .filter_map(|(k, v)| {
            let k = String::from_utf8(k).ok()?;
            Some((k, v.map(String::from_utf8).transpose().ok()?))
        })
        .collect()
}

/// `appimage_env_fixes` on raw bytes, so variables that aren't Unicode are
/// cleaned too.
fn appimage_fixes_bytes(vars: &[(Vec<u8>, Vec<u8>)]) -> Vec<(Vec<u8>, Option<Vec<u8>>)> {
    let Some((_, appdir)) = vars
        .iter()
        .find(|(k, v)| k.as_slice() == b"APPDIR" && !v.is_empty())
    else {
        return Vec::new();
    };
    // An entry belongs to the AppImage when it is APPDIR or under it
    // (APPDIR + "/"): /tmp/.mount_abcd is not inside /tmp/.mount_abc.
    let root: &[u8] = match appdir.as_slice() {
        [rest @ .., b'/'] if !rest.is_empty() => rest,
        whole => whole,
    };
    let under = |entry: &[u8]| {
        entry == root || (entry.starts_with(root) && entry.get(root.len()) == Some(&b'/'))
    };
    let mentions = |value: &[u8]| value.split(|b| *b == b':').any(under);
    let mut fixes: Vec<(Vec<u8>, Option<Vec<u8>>)> = ["APPDIR", "APPIMAGE", "ARGV0", "OWD"]
        .iter()
        .map(|s| (s.as_bytes().to_vec(), None))
        .collect();
    for (k, v) in vars {
        if !mentions(v) || fixes.iter().any(|(n, _)| n == k) {
            continue;
        }
        let fixed = if v.contains(&b':') {
            let kept: Vec<&[u8]> = v
                .split(|b| *b == b':')
                .filter(|e| !e.is_empty() && !under(e))
                .collect();
            if kept.is_empty() {
                None
            } else {
                Some(kept.join(&b':'))
            }
        } else {
            None
        };
        fixes.push((k.clone(), fixed));
    }
    fixes
}

/// The AppImage fixes for a child's environment. On Unix variables are
/// cleaned as bytes, so non-Unicode ones are fixed too; on Windows only
/// Unicode variables are looked at (AppImages don't exist there).
fn child_env_fixes(
    vars: impl IntoIterator<Item = (std::ffi::OsString, std::ffi::OsString)>,
) -> Vec<(std::ffi::OsString, Option<std::ffi::OsString>)> {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::{OsStrExt, OsStringExt};
        let bytes: Vec<(Vec<u8>, Vec<u8>)> = vars
            .into_iter()
            .map(|(k, v)| (k.as_bytes().to_vec(), v.as_bytes().to_vec()))
            .collect();
        appimage_fixes_bytes(&bytes)
            .into_iter()
            .map(|(k, v)| {
                (
                    std::ffi::OsString::from_vec(k),
                    v.map(std::ffi::OsString::from_vec),
                )
            })
            .collect()
    }
    #[cfg(not(unix))]
    {
        appimage_env_fixes(&unicode_vars(vars))
            .into_iter()
            .map(|(k, v)| (k.into(), v.map(Into::into)))
            .collect()
    }
}

/// Opens the OS default terminal running ssh to `<user>@<host>`, offering
/// only the given public keys' identities when any are given.
pub fn open_ssh_terminal(host: &str, user: &str, public_keys: &[String]) -> Result<(), String> {
    let target = validate_target(host, user)?;
    let paths = paths_or_plain(resolve_identity_paths(public_keys, &target));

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
        let args = ssh_invocation(Quoting::Posix, &paths, &target);
        let fixes = child_env_fixes(std::env::vars_os());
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

    const ED: &str = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEd me@laptop";
    const RSA: &str = "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQ work@laptop";
    const AGENT: &str = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOnePassword 1password";

    fn pub_file(path: &str, key: &str, private: Option<&str>) -> PubKeyFile {
        PubKeyFile {
            path: path.to_string(),
            key: key.to_string(),
            private: private.map(str::to_string),
        }
    }

    fn wanted(keys: &[&str]) -> Vec<String> {
        keys.iter().map(|k| (*k).to_string()).collect()
    }

    #[test]
    fn a_pub_with_its_private_key_beside_it_uses_the_private_key() {
        let src = KeySources {
            pub_files: vec![pub_file(
                "/h/.ssh/id_ed25519.pub",
                "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEd other-comment",
                Some("/h/.ssh/id_ed25519"),
            )],
            ..KeySources::default()
        };
        assert_eq!(
            locate_identities(&wanted(&[ED]), &src),
            vec![Identity::File("/h/.ssh/id_ed25519".to_string())]
        );
    }

    #[test]
    fn a_pub_without_a_private_key_needs_the_agent() {
        let lone = KeySources {
            pub_files: vec![pub_file("/h/.ssh/op.pub", AGENT, None)],
            ..KeySources::default()
        };
        assert!(locate_identities(&wanted(&[AGENT]), &lone).is_empty());
        let with_agent = KeySources {
            agent: vec![AGENT.to_string()],
            ..lone
        };
        assert_eq!(
            locate_identities(&wanted(&[AGENT]), &with_agent),
            vec![Identity::File("/h/.ssh/op.pub".to_string())]
        );
    }

    #[test]
    fn a_private_only_file_is_located_by_its_public_key() {
        let src = KeySources {
            private_only: vec![("/h/.ssh/id_ed25519".to_string(), ED.to_string())],
            ..KeySources::default()
        };
        assert_eq!(
            locate_identities(&wanted(&[ED]), &src),
            vec![Identity::File("/h/.ssh/id_ed25519".to_string())]
        );
    }

    #[test]
    fn a_key_only_the_agent_holds_is_written_out() {
        let src = KeySources {
            agent: vec![format!("{AGENT}-from-agent")],
            ..KeySources::default()
        };
        let src = KeySources {
            agent: vec![AGENT.to_string()],
            ..src
        };
        assert_eq!(
            locate_identities(&wanted(&[AGENT]), &src),
            vec![Identity::Agent(AGENT.to_string())]
        );
    }

    #[test]
    fn keys_that_cannot_be_located_are_dropped() {
        let src = KeySources {
            agent: vec![AGENT.to_string()],
            ..KeySources::default()
        };
        assert_eq!(
            locate_identities(&wanted(&[ED, RSA, AGENT]), &src),
            vec![Identity::Agent(AGENT.to_string())]
        );
        assert!(locate_identities(&wanted(&[ED, RSA]), &src).is_empty());
    }

    #[test]
    fn duplicate_and_malformed_wanted_keys_are_dropped() {
        let src = KeySources {
            agent: vec![ED.to_string()],
            ..KeySources::default()
        };
        let keys = vec![
            ED.to_string(),
            format!("  {ED}  "),
            "not a key".to_string(),
            "ssh-ed25519 AAAA\nInjected".to_string(),
            String::new(),
        ];
        assert_eq!(
            locate_identities(&keys, &src),
            vec![Identity::Agent(ED.to_string())]
        );
    }

    /// An `openssh-key-v1` file around `blob`, its private part sealed with `cipher`.
    fn openssh_private_key(blob: &[u8], cipher: &str) -> String {
        fn string(out: &mut Vec<u8>, b: &[u8]) {
            out.extend_from_slice(&(b.len() as u32).to_be_bytes());
            out.extend_from_slice(b);
        }
        let mut raw = b"openssh-key-v1\0".to_vec();
        string(&mut raw, cipher.as_bytes());
        string(&mut raw, if cipher == "none" { b"none" } else { b"bcrypt" });
        string(
            &mut raw,
            if cipher == "none" {
                b""
            } else {
                b"salt-and-rounds"
            },
        );
        raw.extend_from_slice(&1u32.to_be_bytes());
        string(&mut raw, blob);
        string(&mut raw, b"opaque private section");
        let body = base64_encode(&raw);
        let lines: Vec<&str> = body
            .as_bytes()
            .chunks(70)
            .map(|c| std::str::from_utf8(c).unwrap())
            .collect();
        format!(
            "-----BEGIN OPENSSH PRIVATE KEY-----\n{}\n-----END OPENSSH PRIVATE KEY-----\n",
            lines.join("\n")
        )
    }

    fn ed25519_blob() -> Vec<u8> {
        let mut blob = Vec::new();
        blob.extend_from_slice(&11u32.to_be_bytes());
        blob.extend_from_slice(b"ssh-ed25519");
        blob.extend_from_slice(&32u32.to_be_bytes());
        blob.extend_from_slice(&[7u8; 32]);
        blob
    }

    #[test]
    fn base64_round_trips() {
        for data in [&b""[..], b"f", b"fo", b"foo", b"foob", b"fooba", b"foobar"] {
            assert_eq!(base64_decode(&base64_encode(data)).unwrap(), data);
        }
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
        assert!(base64_decode("not*base64").is_none());
    }

    #[test]
    fn an_openssh_private_key_reveals_its_public_key_without_a_passphrase() {
        let blob = ed25519_blob();
        let expected = format!("ssh-ed25519 {}", base64_encode(&blob));
        assert_eq!(
            openssh_private_public_key(&openssh_private_key(&blob, "none")),
            Some(expected.clone())
        );
        // Encrypted: the public key is still in the clear header.
        assert_eq!(
            openssh_private_public_key(&openssh_private_key(&blob, "aes256-ctr")),
            Some(expected)
        );
    }

    #[test]
    fn other_files_have_no_readable_public_key() {
        assert_eq!(openssh_private_public_key("Host *\n  User me\n"), None);
        assert_eq!(
            openssh_private_public_key(
                "-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----\n"
            ),
            None
        );
        assert_eq!(
            openssh_private_public_key(
                "-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----\n"
            ),
            None
        );
    }

    #[test]
    fn private_only_files_are_found_and_paired_ones_skipped() {
        let dir = std::env::temp_dir().join(format!("fd-ssh-scan-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let blob = ed25519_blob();
        fs::write(dir.join("lonely"), openssh_private_key(&blob, "none")).unwrap();
        fs::write(dir.join("paired"), openssh_private_key(&blob, "none")).unwrap();
        fs::write(dir.join("paired.pub"), ED).unwrap();
        fs::write(dir.join("config"), "Host *\n").unwrap();
        let found = read_private_only_keys(&dir);
        assert_eq!(
            found,
            vec![(
                dir.join("lonely").display().to_string(),
                format!("ssh-ed25519 {}", base64_encode(&blob))
            )]
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn private_only_keys_behind_symlinks_are_found() {
        let dir = std::env::temp_dir().join(format!("fd-ssh-link-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("real")).unwrap();
        let blob = ed25519_blob();
        fs::write(dir.join("real/key"), openssh_private_key(&blob, "none")).unwrap();
        fs::create_dir_all(dir.join("ssh")).unwrap();
        std::os::unix::fs::symlink(dir.join("real/key"), dir.join("ssh/id_ed25519")).unwrap();
        assert_eq!(
            read_private_only_keys(&dir.join("ssh")),
            vec![(
                dir.join("ssh/id_ed25519").display().to_string(),
                format!("ssh-ed25519 {}", base64_encode(&blob))
            )]
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_pub_file_knows_its_private_sibling() {
        let dir = std::env::temp_dir().join(format!("fd-ssh-sib-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("a.pub"), ED).unwrap();
        fs::write(dir.join("a"), "private").unwrap();
        fs::write(dir.join("b.pub"), AGENT).unwrap();
        assert_eq!(
            private_sibling(&dir.join("a.pub").display().to_string()),
            Some(dir.join("a").display().to_string())
        );
        assert_eq!(
            private_sibling(&dir.join("b.pub").display().to_string()),
            None
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    fn ssh_g(lines: &[&str]) -> String {
        let mut out = String::from("user root\nhostname 1.2.3.4\nport 22\n");
        for l in lines {
            out.push_str(l);
            out.push('\n');
        }
        out
    }

    #[test]
    fn ssh_g_without_identityagent_leaves_the_choice_to_the_environment() {
        assert_eq!(parse_identity_agent(&ssh_g(&[])), AgentConfig::Unset);
    }

    #[test]
    fn ssh_g_identityagent_values_are_read() {
        assert_eq!(
            parse_identity_agent(&ssh_g(&["identityagent none"])),
            AgentConfig::Disabled
        );
        assert_eq!(
            parse_identity_agent(&ssh_g(&["identityagent SSH_AUTH_SOCK"])),
            AgentConfig::FromEnv
        );
        assert_eq!(
            parse_identity_agent(&ssh_g(&["identityagent /home/u/.1password/agent.sock"])),
            AgentConfig::Socket("/home/u/.1password/agent.sock".to_string())
        );
        // ssh -G prints a quoted path unquoted, spaces included.
        assert_eq!(
            parse_identity_agent(&ssh_g(&["IdentityAgent /a dir/agent.sock"])),
            AgentConfig::Socket("/a dir/agent.sock".to_string())
        );
    }

    #[test]
    fn agent_paths_expand_like_ssh() {
        let env =
            |name: &str| (name == "XDG_RUNTIME_DIR").then(|| OsString::from("/run/user/1000"));
        let home = Some(Path::new("/home/u"));
        assert_eq!(
            expand_agent_path("~/.1password/agent.sock", home, env),
            Some(OsString::from("/home/u/.1password/agent.sock"))
        );
        assert_eq!(
            expand_agent_path("%d/agent.sock", home, env),
            Some(OsString::from("/home/u/agent.sock"))
        );
        assert_eq!(
            expand_agent_path("${XDG_RUNTIME_DIR}/a.sock", home, env),
            Some(OsString::from("/run/user/1000/a.sock"))
        );
        assert_eq!(
            expand_agent_path("/tmp/100%%.sock", home, env),
            Some(OsString::from("/tmp/100%.sock"))
        );
        // An unset variable or an unknown home can't be expanded.
        assert_eq!(expand_agent_path("${NOPE}/a.sock", home, env), None);
        assert_eq!(expand_agent_path("~/a.sock", None, env), None);
    }

    #[test]
    fn the_legacy_dollar_var_form_names_an_environment_variable() {
        let env = |name: &str| (name == "MY_AGENT").then(|| OsString::from("/run/my.sock"));
        let home = Some(Path::new("/home/u"));
        assert_eq!(
            expand_agent_path("$MY_AGENT", home, env),
            Some(OsString::from("/run/my.sock"))
        );
        assert_eq!(expand_agent_path("$UNSET_AGENT", home, env), None);
    }

    #[cfg(unix)]
    #[test]
    fn non_unicode_socket_paths_from_the_environment_still_work() {
        use std::os::unix::ffi::OsStringExt;
        let odd = OsString::from_vec(b"/run/\xff/agent.sock".to_vec());
        let env = {
            let odd = odd.clone();
            move |name: &str| (name == "SOCK").then(|| odd.clone())
        };
        let home = Some(Path::new("/home/u"));
        assert_eq!(expand_agent_path("$SOCK", home, &env), Some(odd.clone()));
        assert_eq!(expand_agent_path("${SOCK}", home, &env), Some(odd.clone()));
        assert_eq!(
            agent_socket(&AgentConfig::Unset, Some(odd.clone()), home, &env),
            Some(odd)
        );
    }

    #[test]
    fn the_agent_socket_follows_ssh_config_then_the_environment() {
        let env_sock = Some(OsString::from("/tmp/env.sock"));
        let home = Some(Path::new("/home/u"));
        let no_env = |_: &str| None;
        let pick = |cfg: AgentConfig, env: Option<OsString>| agent_socket(&cfg, env, home, no_env);
        assert_eq!(
            pick(AgentConfig::Unset, env_sock.clone()),
            Some(OsString::from("/tmp/env.sock"))
        );
        assert_eq!(pick(AgentConfig::Unset, None), None);
        assert_eq!(pick(AgentConfig::Disabled, env_sock.clone()), None);
        assert_eq!(
            pick(AgentConfig::FromEnv, env_sock.clone()),
            Some(OsString::from("/tmp/env.sock"))
        );
        assert_eq!(
            pick(
                AgentConfig::Socket("~/.1password/agent.sock".to_string()),
                None
            ),
            Some(OsString::from("/home/u/.1password/agent.sock"))
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_command_that_overruns_its_timeout_is_given_up() {
        let started = std::time::Instant::now();
        let mut slow = Command::new("sleep");
        slow.arg("5");
        let err = output_within(slow, Duration::from_millis(200)).unwrap_err();
        assert!(err.contains("timed out"), "{err}");
        assert!(started.elapsed() < Duration::from_secs(2));
        let mut quick = Command::new("echo");
        quick.arg("hi");
        assert_eq!(
            output_within(quick, Duration::from_secs(3)),
            Ok(Finished {
                success: true,
                code: Some(0),
                stdout: "hi\n".to_string()
            })
        );
        let failing = Command::new("false");
        assert_eq!(
            output_within(failing, Duration::from_secs(3)).map(|f| f.success),
            Ok(false)
        );
        assert!(output_within(Command::new("no-such-program-fd"), Duration::from_secs(1)).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn a_grandchild_holding_the_pipe_does_not_block_a_timeout() {
        let started = std::time::Instant::now();
        let mut cmd = Command::new("sh");
        cmd.args(["-c", "sleep 4 & sleep 4"]);
        assert!(output_within(cmd, Duration::from_millis(200)).is_err());
        assert!(
            started.elapsed() < Duration::from_secs(2),
            "took {:?}",
            started.elapsed()
        );
    }

    #[cfg(unix)]
    #[test]
    fn unreadable_helper_output_is_a_failed_lookup() {
        // Not UTF-8: never read as success with empty output.
        let mut cmd = Command::new("printf");
        cmd.arg("\\377\\n");
        assert!(output_within(cmd, Duration::from_secs(3)).is_err());
    }

    fn finished(code: i32, stdout: &str) -> Result<Finished, String> {
        Ok(Finished {
            success: code == 0,
            code: Some(code),
            stdout: stdout.to_string(),
        })
    }

    #[test]
    fn a_failed_or_timed_out_ssh_g_is_an_error() {
        assert_eq!(
            agent_config_from(finished(0, "user root\nidentityagent none\n")),
            Ok(AgentConfig::Disabled)
        );
        assert_eq!(
            agent_config_from(finished(0, "user root\n")),
            Ok(AgentConfig::Unset)
        );
        assert!(agent_config_from(finished(255, "")).is_err());
        assert!(agent_config_from(Err("timed out after 3s".to_string())).is_err());
    }

    #[test]
    fn an_agent_listing_tells_no_keys_from_failure() {
        assert_eq!(
            agent_listing_from(finished(0, &format!("{ED}\n"))),
            Ok(vec![ED.to_string()])
        );
        assert_eq!(
            agent_listing_from(finished(1, "The agent has no identities.\n")),
            Ok(vec![])
        );
        // 2: ssh-add can't reach the agent; other failures and timeouts too.
        assert!(agent_listing_from(finished(2, "")).is_err());
        assert!(agent_listing_from(finished(1, "")).is_err());
        assert!(agent_listing_from(Err("timed out after 3s".to_string())).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn a_non_unicode_environment_variable_does_not_panic() {
        use std::ffi::OsString;
        use std::os::unix::ffi::OsStringExt;
        let vars = vec![
            (OsString::from("HOME"), OsString::from("/home/u")),
            (
                OsString::from("ODD"),
                OsString::from_vec(vec![0x66, 0xff, 0x6f]),
            ),
            (OsString::from_vec(vec![0xfe]), OsString::from("x")),
        ];
        assert_eq!(
            unicode_vars(vars),
            vec![("HOME".to_string(), "/home/u".to_string())]
        );
    }

    #[cfg(unix)]
    #[test]
    fn non_unicode_appimage_variables_are_still_cleaned() {
        use std::ffi::OsString;
        use std::os::unix::ffi::OsStringExt;
        let os = |b: &[u8]| OsString::from_vec(b.to_vec());
        let vars = vec![
            (os(b"APPDIR"), os(b"/tmp/.mount_\xff")),
            (
                os(b"LD_LIBRARY_PATH"),
                os(b"/tmp/.mount_\xff/usr/lib:/home/\xfe/lib"),
            ),
            (os(b"PATH"), os(b"/tmp/.mount_\xff/usr/bin:/usr/bin")),
            (os(b"HOME"), os(b"/home/\xfe")),
        ];
        let fixes = child_env_fixes(vars);
        let fix = |name: &str| {
            fixes
                .iter()
                .find(|(n, _)| n == name)
                .map(|(_, v)| v.clone())
        };
        assert_eq!(fix("APPDIR"), Some(None));
        assert_eq!(fix("LD_LIBRARY_PATH"), Some(Some(os(b"/home/\xfe/lib"))));
        assert_eq!(fix("PATH"), Some(Some(os(b"/usr/bin"))));
        assert_eq!(fix("HOME"), None);
    }

    #[test]
    fn appdir_matches_on_path_boundaries_only() {
        let vars = env(&[
            ("APPDIR", "/tmp/.mount_abc"),
            (
                "PATH",
                "/tmp/.mount_abcd/bin:/tmp/.mount_abc/usr/bin:/tmp/.mount_abc:/usr/bin",
            ),
            ("OTHER", "/tmp/.mount_abcd/x"),
            ("SINGLE", "/tmp/.mount_abc/usr/share"),
        ]);
        let fixes = appimage_env_fixes(&vars);
        assert_eq!(
            fix_for(&fixes, "PATH"),
            Some(&Some("/tmp/.mount_abcd/bin:/usr/bin".to_string()))
        );
        assert_eq!(fix_for(&fixes, "OTHER"), None, "another mount is not ours");
        assert_eq!(fix_for(&fixes, "SINGLE"), Some(&None));
    }

    #[test]
    fn helper_commands_get_the_appimage_environment_fixes() {
        let vars = env(&[
            ("APPDIR", "/tmp/.mount_x"),
            ("PATH", "/tmp/.mount_x/usr/bin:/usr/bin"),
        ]);
        let os_vars = vars.iter().map(|(k, v)| (k.into(), v.into()));
        let cmd = quiet_command_in("ssh", child_env_fixes(os_vars));
        let envs: Vec<(String, Option<String>)> = cmd
            .get_envs()
            .map(|(k, v)| {
                (
                    k.to_string_lossy().into_owned(),
                    v.map(|v| v.to_string_lossy().into_owned()),
                )
            })
            .collect();
        assert!(envs.contains(&("APPDIR".to_string(), None)));
        assert!(envs.contains(&("PATH".to_string(), Some("/usr/bin".to_string()))));
    }

    #[test]
    fn agent_listing_keeps_key_lines_only() {
        assert_eq!(
            parse_agent_listing(&format!("{ED}\n{AGENT}\n")),
            vec![ED.to_string(), AGENT.to_string()]
        );
        assert!(parse_agent_listing("The agent has no identities.\n").is_empty());
    }

    #[test]
    fn a_cache_folder_that_cannot_be_made_is_an_error() {
        let dir = std::env::temp_dir().join(format!("fd-ssh-nocache-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let blocker = dir.join("not-a-dir");
        fs::write(&blocker, "file").unwrap();
        let src = KeySources {
            agent: vec![AGENT.to_string()],
            ..KeySources::default()
        };
        let wanted = vec![AGENT.to_string()];
        assert!(resolve_identity_paths_with(&wanted, &src, Some(&blocker.join("cache"))).is_err());
        assert!(resolve_identity_paths_with(&wanted, &src, None).is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn identities_that_cannot_be_prepared_fall_back_to_plain_ssh() {
        assert!(paths_or_plain(Err("no cache folder".to_string())).is_empty());
        assert_eq!(
            paths_or_plain(Ok(vec!["/k".to_string()])),
            vec!["/k".to_string()]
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
    fn ssh_args_end_with_the_target() {
        let paths = vec!["/a/id.pub".to_string()];
        assert_eq!(
            ssh_args(&paths, "root@1.2.3.4"),
            vec![
                "-i",
                "/a/id.pub",
                "-o",
                "IdentitiesOnly=yes",
                "root@1.2.3.4"
            ]
        );
        assert_eq!(ssh_args(&[], "root@1.2.3.4"), vec!["root@1.2.3.4"]);
    }

    #[test]
    fn open_and_copy_use_the_same_arguments() {
        let paths = vec!["/home/John Smith/.ssh/id".to_string()];
        let argv = ssh_invocation(Quoting::Posix, &paths, "root@1.2.3.4");
        let open = linux_terminal_argv(&["-e"], &argv);
        assert_eq!(&open[5..], &argv[..]);
        assert_eq!(
            ssh_command_line_for(Quoting::Posix, &paths, "root@1.2.3.4"),
            format!(
                "ssh {}",
                argv.iter()
                    .map(|a| shell_quote(a))
                    .collect::<Vec<_>>()
                    .join(" ")
            )
        );
    }

    #[test]
    fn windows_open_runs_exactly_the_copied_command() {
        for paths in [
            vec![],
            vec![r"C:\Users\R&D\.ssh\id".to_string()],
            vec![r"C:\Users\100%off\.ssh\id".to_string()],
        ] {
            assert_eq!(
                windows_console_command(&paths, "root@1.2.3.4"),
                format!(
                    "title FleetDeck SSH& {}",
                    ssh_command_line_for(Quoting::Windows, &paths, "root@1.2.3.4")
                )
            );
        }
    }

    #[test]
    fn windows_copy_drops_identities_open_cannot_pass() {
        let paths = vec![
            r"C:\Users\ann\.ssh\ok".to_string(),
            r"C:\Users\100%off\.ssh\id".to_string(),
        ];
        assert_eq!(
            ssh_command_line_for(Quoting::Windows, &paths, "root@1.2.3.4"),
            "ssh root@1.2.3.4"
        );
        // POSIX shells don't expand %, so nothing is dropped there.
        assert_eq!(
            ssh_invocation(Quoting::Posix, &paths, "root@1.2.3.4").len(),
            7
        );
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
    fn windows_quotes_paths_with_commas() {
        // PowerShell reads an unquoted comma as an array separator.
        assert_eq!(win_quote(r"C:\a,b\id"), r#""C:\a,b\id""#);
        assert_eq!(win_quote(r"C:\ab\id"), r"C:\ab\id");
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
            r#"title FleetDeck SSH& ssh -i "C:\Users\R&D\.ssh\id_ed25519" -o IdentitiesOnly=yes root@1.2.3.4"#
        );
        let paths = vec![r"C:\Users\a|b^c<d>e\.ssh\k".to_string()];
        assert_eq!(
            windows_console_command(&paths, "root@1.2.3.4"),
            r#"title FleetDeck SSH& ssh -i "C:\Users\a|b^c<d>e\.ssh\k" -o IdentitiesOnly=yes root@1.2.3.4"#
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
            "title FleetDeck SSH& ssh root@1.2.3.4"
        );
    }

    #[test]
    fn windows_console_without_identities_is_plain_ssh() {
        assert_eq!(
            windows_console_command(&[], "root@1.2.3.4"),
            "title FleetDeck SSH& ssh root@1.2.3.4"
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
        // A leading `-` would read as an ssh option (no `--` is passed).
        assert!(validate_target("-oProxyCommand", "root").is_err());
        assert!(validate_target("1.2.3.4", "-v").is_err());
    }

    #[test]
    fn empty_appdir_means_no_changes() {
        let vars = env(&[("APPDIR", ""), ("PATH", "/usr/bin")]);
        assert!(appimage_env_fixes(&vars).is_empty());
    }
}
