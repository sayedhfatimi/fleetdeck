use crate::keyring_store::KeyringStore;
use serde::{Deserialize, Serialize};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use thiserror::Error;

const INSTANCE_NAME: &str = "fleetdeck";

#[derive(Debug, Error)]
pub enum SidecarError {
    #[error("failed to locate convex-local-backend binary: {0}")]
    BinaryMissing(String),
    #[error("failed to allocate free local port: {0}")]
    PortAlloc(std::io::Error),
    #[error("failed to prepare data directory: {0}")]
    Io(#[from] std::io::Error),
    #[error("failed to generate admin key: {0}")]
    Keygen(String),
    #[error("convex-local-backend failed to become healthy within timeout")]
    HealthTimeout,
    #[error("failed to update backend environment variables: {0}")]
    EnvSync(String),
    #[error("failed to deploy bundled Convex functions: {0}")]
    Deploy(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendConfig {
    pub convex_url: String,
    pub convex_site_url: String,
    pub db_path: String,
    pub ready: bool,
    pub error: Option<String>,
}

pub struct ConvexSidecar {
    child: Arc<Mutex<Option<Child>>>,
    pub config: BackendConfig,
    #[allow(dead_code)]
    pub admin_key: String,
}

impl ConvexSidecar {
    pub fn stop(&self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

impl Drop for ConvexSidecar {
    fn drop(&mut self) {
        self.stop();
    }
}

fn free_loopback_port() -> Result<u16, SidecarError> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(SidecarError::PortAlloc)?;
    Ok(listener
        .local_addr()
        .map_err(SidecarError::PortAlloc)?
        .port())
}

fn target_triple() -> &'static str {
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        "x86_64-unknown-linux-gnu"
    }
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    {
        "aarch64-unknown-linux-gnu"
    }
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        "aarch64-apple-darwin"
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        "x86_64-apple-darwin"
    }
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        "x86_64-pc-windows-msvc"
    }
}

fn resolve_binary_path() -> Result<PathBuf, SidecarError> {
    let ext = if cfg!(target_os = "windows") {
        ".exe"
    } else {
        ""
    };
    let mut candidates = Vec::new();

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join(format!("convex-local-backend{ext}")));
            candidates.push(dir.join(format!("convex-local-backend-{}{ext}", target_triple())));
        }
    }

    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    candidates.push(
        manifest_dir
            .join("binaries")
            .join(format!("convex-local-backend-{}{ext}", target_triple())),
    );

    for path in &candidates {
        if path.exists() {
            return Ok(path.clone());
        }
    }

    Err(SidecarError::BinaryMissing(format!(
        "checked: {}",
        candidates
            .iter()
            .map(|p| p.display().to_string())
            .collect::<Vec<_>>()
            .join(", ")
    )))
}

fn resolve_bundle_path(resource_dir: Option<&Path>) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Some(res) = resource_dir {
        candidates.push(res.join("resources").join("convex-push.json"));
        candidates.push(res.join("convex-push.json"));
    }
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    candidates.push(manifest_dir.join("resources").join("convex-push.json"));

    candidates.into_iter().find(|p| p.exists())
}

fn deterministic_fingerprint(bytes: &[u8]) -> String {
    let mut h1: u64 = 0xcbf29ce484222325;
    let mut h2: u64 = 0x100000001b3;
    for &b in bytes {
        h1 ^= u64::from(b);
        h1 = h1.wrapping_mul(0x100000001b3);
        h2 = h2.wrapping_mul(0x9e3779b97f4a7c15) ^ u64::from(b);
    }
    format!("{:016x}{:016x}-{}", h1, h2, bytes.len())
}

fn get_or_create_instance_secret(
    keyring: &KeyringStore,
    data_dir: &Path,
) -> Result<String, SidecarError> {
    if let Ok(secret) = keyring.get_or_create_internal_secret("convex_instance_secret", 32) {
        return Ok(secret);
    }
    let fallback_path = data_dir.join(".instance_secret");
    if let Ok(existing) = std::fs::read_to_string(&fallback_path) {
        let trimmed = existing.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    let mut raw = [0u8; 32];
    rand::fill(&mut raw);
    let secret = hex::encode(raw);
    std::fs::write(&fallback_path, &secret)?;
    Ok(secret)
}

fn generate_admin_key(binary: &Path, instance_secret: &str) -> Result<String, SidecarError> {
    let output = Command::new(binary)
        .args([
            "keygen",
            "admin-key",
            "--instance-name",
            INSTANCE_NAME,
            "--instance-secret",
            instance_secret,
        ])
        .output()?;

    if !output.status.success() {
        return Err(SidecarError::Keygen(
            String::from_utf8_lossy(&output.stderr).trim().to_string(),
        ));
    }

    let key = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if key.is_empty() {
        return Err(SidecarError::Keygen("empty admin key output".to_string()));
    }
    Ok(key)
}

async fn wait_for_healthy(convex_url: &str) -> Result<(), SidecarError> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(800))
        .build()
        .map_err(|e| SidecarError::EnvSync(e.to_string()))?;

    let url = format!("{convex_url}/version");
    for _ in 0..60 {
        if let Ok(resp) = client.get(&url).send().await {
            if resp.status().is_success() {
                return Ok(());
            }
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    Err(SidecarError::HealthTimeout)
}

pub async fn push_runtime_env_vars(
    convex_url: &str,
    admin_key: &str,
    secrets_url: &str,
    secret_broker_token: &str,
) -> Result<(), SidecarError> {
    let client = reqwest::Client::new();
    let payload = serde_json::json!({
        "changes": [
            { "name": "SECRETS_URL", "value": secrets_url },
            { "name": "SECRET_BROKER_TOKEN", "value": secret_broker_token }
        ]
    });

    let resp = client
        .post(format!("{convex_url}/api/v1/update_environment_variables"))
        .header("Authorization", format!("Convex {admin_key}"))
        .json(&payload)
        .send()
        .await
        .map_err(|e| SidecarError::EnvSync(e.to_string()))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(SidecarError::EnvSync(format!("{status}: {body}")));
    }
    Ok(())
}

/// Pushes the pre-built `convex-push.json` deployment into the local sidecar via
/// Convex's `deploy2` HTTP protocol (`start_push` -> `wait_for_schema` -> `finish_push`)
/// whenever the bundle fingerprint changes (first run or app update).
pub async fn deploy_bundled_functions(
    convex_url: &str,
    admin_key: &str,
    convex_dir: &Path,
    resource_dir: Option<&Path>,
) -> Result<(), SidecarError> {
    let Some(bundle_path) = resolve_bundle_path(resource_dir) else {
        return Err(SidecarError::Deploy(
            "convex-push.json resource not found; run `bun run build:convex-bundle` first"
                .to_string(),
        ));
    };

    let bytes = std::fs::read(&bundle_path)?;
    let fingerprint = deterministic_fingerprint(&bytes);
    let stamp_path = convex_dir.join(".deployed_bundle_hash");
    if let Ok(existing) = std::fs::read_to_string(&stamp_path) {
        if existing.trim() == fingerprint {
            return Ok(());
        }
    }

    let mut start_req: serde_json::Value =
        serde_json::from_slice(&bytes).map_err(|e| SidecarError::Deploy(e.to_string()))?;
    if let Some(obj) = start_req.as_object_mut() {
        obj.insert(
            "adminKey".to_string(),
            serde_json::Value::String(admin_key.to_string()),
        );
        obj.insert("dryRun".to_string(), serde_json::Value::Bool(false));
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| SidecarError::Deploy(e.to_string()))?;
    let auth = format!("Convex {admin_key}");

    // 1. start_push
    let start_resp = client
        .post(format!("{convex_url}/api/deploy2/start_push"))
        .header("Authorization", &auth)
        .json(&start_req)
        .send()
        .await
        .map_err(|e| SidecarError::Deploy(format!("start_push network error: {e}")))?;

    if !start_resp.status().is_success() {
        let status = start_resp.status();
        let body = start_resp.text().await.unwrap_or_default();
        return Err(SidecarError::Deploy(format!(
            "start_push failed ({status}): {body}"
        )));
    }
    let start_push_json: serde_json::Value = start_resp
        .json()
        .await
        .map_err(|e| SidecarError::Deploy(format!("start_push invalid JSON: {e}")))?;

    // 2. wait_for_schema
    let schema_change = start_push_json
        .get("schemaChange")
        .cloned()
        .unwrap_or(serde_json::Value::Null);

    for _ in 0..30 {
        let wait_body = serde_json::json!({
            "adminKey": admin_key,
            "schemaChange": schema_change,
            "timeoutMs": 10_000,
            "dryRun": false,
        });
        let wait_resp = client
            .post(format!("{convex_url}/api/deploy2/wait_for_schema"))
            .header("Authorization", &auth)
            .json(&wait_body)
            .send()
            .await
            .map_err(|e| SidecarError::Deploy(format!("wait_for_schema error: {e}")))?;

        if !wait_resp.status().is_success() {
            let status = wait_resp.status();
            let body = wait_resp.text().await.unwrap_or_default();
            return Err(SidecarError::Deploy(format!(
                "wait_for_schema failed ({status}): {body}"
            )));
        }
        let status_json: serde_json::Value = wait_resp
            .json()
            .await
            .map_err(|e| SidecarError::Deploy(format!("wait_for_schema invalid JSON: {e}")))?;

        match status_json.get("type").and_then(|v| v.as_str()) {
            Some("complete") => break,
            Some("inProgress") => continue,
            Some("failed") => {
                let err_msg = status_json
                    .get("error")
                    .and_then(|v| v.as_str())
                    .unwrap_or("unknown schema validation error");
                return Err(SidecarError::Deploy(format!(
                    "schema validation failed: {err_msg}"
                )));
            }
            other => {
                return Err(SidecarError::Deploy(format!(
                    "unexpected wait_for_schema status: {other:?}"
                )));
            }
        }
    }

    // 3. finish_push
    let finish_body = serde_json::json!({
        "adminKey": admin_key,
        "startPush": start_push_json,
        "dryRun": false,
        "message": null,
    });
    let finish_resp = client
        .post(format!("{convex_url}/api/deploy2/finish_push"))
        .header("Authorization", &auth)
        .json(&finish_body)
        .send()
        .await
        .map_err(|e| SidecarError::Deploy(format!("finish_push network error: {e}")))?;

    if !finish_resp.status().is_success() {
        let status = finish_resp.status();
        let body = finish_resp.text().await.unwrap_or_default();
        return Err(SidecarError::Deploy(format!(
            "finish_push failed ({status}): {body}"
        )));
    }

    std::fs::write(&stamp_path, &fingerprint)?;
    Ok(())
}

pub async fn start_sidecar(
    app_data_dir: PathBuf,
    resource_dir: Option<PathBuf>,
    keyring: &KeyringStore,
    secrets_url: &str,
    secret_broker_token: &str,
) -> Result<ConvexSidecar, SidecarError> {
    let binary = resolve_binary_path()?;
    let convex_dir = app_data_dir.join("convex");
    let storage_dir = convex_dir.join("storage");
    std::fs::create_dir_all(&storage_dir)?;

    let db_path = convex_dir.join("fleetdeck.sqlite3");
    let instance_secret = get_or_create_instance_secret(keyring, &convex_dir)?;
    let admin_key = generate_admin_key(&binary, &instance_secret)?;

    let port = free_loopback_port()?;
    let site_port = free_loopback_port()?;
    let convex_url = format!("http://127.0.0.1:{port}");
    let convex_site_url = format!("http://127.0.0.1:{site_port}");

    let child = Command::new(&binary)
        .args([
            "-i",
            "127.0.0.1",
            "-p",
            &port.to_string(),
            "--site-proxy-port",
            &site_port.to_string(),
            "--convex-origin",
            &convex_url,
            "--convex-site",
            &convex_site_url,
            "--local-storage",
            &storage_dir.to_string_lossy(),
            "--instance-name",
            INSTANCE_NAME,
            "--instance-secret",
            &instance_secret,
            "--disable-beacon",
            &db_path.to_string_lossy(),
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;

    let sidecar = ConvexSidecar {
        child: Arc::new(Mutex::new(Some(child))),
        config: BackendConfig {
            convex_url: convex_url.clone(),
            convex_site_url: convex_site_url.clone(),
            db_path: db_path.display().to_string(),
            ready: true,
            error: None,
        },
        admin_key: admin_key.clone(),
    };

    wait_for_healthy(&convex_url).await?;
    push_runtime_env_vars(&convex_url, &admin_key, secrets_url, secret_broker_token).await?;

    deploy_bundled_functions(
        &convex_url,
        &admin_key,
        &convex_dir,
        resource_dir.as_deref(),
    )
    .await?;

    let dev_pointer = serde_json::json!({
        "url": convex_url,
        "siteUrl": convex_site_url,
        "adminKey": admin_key,
    });
    let _ = std::fs::write(
        convex_dir.join("runtime.json"),
        serde_json::to_string_pretty(&dev_pointer).unwrap_or_default(),
    );

    Ok(sidecar)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn boots_sidecar_deploys_bundle_and_serves_convex_and_sandbox() {
        let tmp_dir = std::env::temp_dir().join(format!(
            "fleetdeck-e2e-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_millis()
        ));
        // A test-only backend, so the test never reads or creates the real
        // `dev.fleetdeck.app` keyring's `internal:convex_instance_secret`.
        let backend = crate::keyring_store::test_support::MemoryBackend::new();
        let keyring = KeyringStore::with_backend(backend.clone());
        let sidecar = start_sidecar(
            tmp_dir.clone(),
            None,
            &keyring,
            "http://127.0.0.1:1",
            "test-token",
        )
        .await
        .expect("sidecar should start and deploy convex-push.json");
        assert!(
            backend.raw("internal:convex_instance_secret").is_some(),
            "the instance secret comes from the test backend"
        );

        let client = reqwest::Client::new();

        // 1. Call deployed Convex mutation `settings:ensureInitialized`
        let init_resp = client
            .post(format!("{}/api/mutation", sidecar.config.convex_url))
            .json(&serde_json::json!({
                "path": "settings:ensureInitialized",
                "args": {}
            }))
            .send()
            .await
            .expect("mutation request should succeed");
        assert!(
            init_resp.status().is_success(),
            "ensureInitialized HTTP failed"
        );
        let init_body: serde_json::Value = init_resp.json().await.unwrap();
        assert_eq!(
            init_body.get("status").and_then(|v| v.as_str()),
            Some("success")
        );
        let fleet_id = init_body
            .pointer("/value/fleetId")
            .and_then(|v| v.as_str())
            .expect("fleetId should be initialized");
        assert!(fleet_id.starts_with("fd"), "unexpected fleetId: {fleet_id}");

        // 2. Verify Sandbox HTTP route mounted on convex_site_url
        let sim_resp = client
            .get(format!(
                "{}/sim/hetzner/v1/server_types",
                sidecar.config.convex_site_url
            ))
            .send()
            .await
            .expect("sandbox HTTP route should answer");
        assert!(
            sim_resp.status().is_success(),
            "sandbox /server_types failed"
        );
        let sim_body: serde_json::Value = sim_resp.json().await.unwrap();
        let count = sim_body
            .pointer("/server_types")
            .and_then(|v| v.as_array())
            .map(|a| a.len())
            .unwrap_or(0);
        assert!(
            count >= 5,
            "expected >=5 simulated server types, got {count}"
        );

        // 3. Verify idempotency: second deploy call skips via fingerprint stamp
        deploy_bundled_functions(
            &sidecar.config.convex_url,
            &sidecar.admin_key,
            &tmp_dir.join("convex"),
            None,
        )
        .await
        .expect("idempotent re-deploy check should succeed");

        sidecar.stop();
        let _ = std::fs::remove_dir_all(&tmp_dir);
    }
}
