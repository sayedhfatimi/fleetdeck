//! Self-update via Tauri's signed static GitHub Releases manifest (`latest.json`).
//! Checks periodically in the background and lets the user apply verified updates on demand.

use serde::Serialize;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;
use url::Url;

const UPDATE_CHECK_INITIAL_DELAY_SECS: u64 = 15;
const UPDATE_CHECK_INTERVAL_SECS: u64 = 30 * 60;

#[derive(Default)]
pub struct UpdaterState {
    pub downloaded_version: Option<String>,
    pub downloaded_notes: Option<String>,
    pub downloaded_bytes: Option<Vec<u8>>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    pub current_version: String,
    pub available_version: Option<String>,
    pub notes: Option<String>,
    pub ready_to_install: bool,
}

fn env_var_non_empty(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

fn env_updater_endpoints() -> Result<Option<Vec<Url>>, String> {
    let Some(raw) = env_var_non_empty("FLEETDECK_UPDATER_ENDPOINTS") else {
        return Ok(None);
    };

    let mut endpoints = Vec::new();
    for candidate in raw
        .split([',', '\n', '\r'])
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        let parsed = Url::parse(candidate).map_err(|err| {
            format!("Invalid updater endpoint in FLEETDECK_UPDATER_ENDPOINTS ({candidate}): {err}")
        })?;
        endpoints.push(parsed);
    }

    if endpoints.is_empty() {
        Ok(None)
    } else {
        Ok(Some(endpoints))
    }
}

fn configured_updater(app: &AppHandle) -> Result<tauri_plugin_updater::Updater, String> {
    let mut builder = app.updater_builder();

    if let Some(pubkey) = env_var_non_empty("FLEETDECK_UPDATER_PUBKEY") {
        builder = builder.pubkey(pubkey);
    }

    if let Some(endpoints) = env_updater_endpoints()? {
        builder = builder
            .endpoints(endpoints)
            .map_err(|err| format!("Invalid updater endpoints: {err}"))?;
    }

    builder
        .build()
        .map_err(|err| format!("Updater unavailable: {err}"))
}

pub fn current_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

pub async fn check_and_download(
    app: &AppHandle,
    updater_state: &Arc<Mutex<UpdaterState>>,
) -> Result<UpdateStatus, String> {
    let current = current_version();
    let updater = configured_updater(app)?;
    let maybe_update = updater
        .check()
        .await
        .map_err(|err| format!("Update check failed: {err}"))?;

    let cached = updater_state
        .lock()
        .ok()
        .map(|g| {
            (
                g.downloaded_version.clone(),
                g.downloaded_notes.clone(),
                g.downloaded_bytes.is_some(),
            )
        })
        .unwrap_or((None, None, false));

    let Some(update) = maybe_update else {
        if cached.2 {
            let status = UpdateStatus {
                current_version: current,
                available_version: cached.0,
                notes: cached.1,
                ready_to_install: true,
            };
            let _ = app.emit("fleetdeck://update-available", &status);
            return Ok(status);
        }
        return Ok(UpdateStatus {
            current_version: current,
            available_version: None,
            notes: None,
            ready_to_install: false,
        });
    };

    let version = update.version.clone();
    let notes = update.body.clone();

    if cached.2 && cached.0.as_deref() == Some(version.as_str()) {
        let status = UpdateStatus {
            current_version: current,
            available_version: Some(version),
            notes,
            ready_to_install: true,
        };
        let _ = app.emit("fleetdeck://update-available", &status);
        return Ok(status);
    }

    let bytes = update
        .download(|_, _| {}, || {})
        .await
        .map_err(|err| format!("Update download failed: {err}"))?;

    if let Ok(mut guard) = updater_state.lock() {
        guard.downloaded_version = Some(version.clone());
        guard.downloaded_notes = notes.clone();
        guard.downloaded_bytes = Some(bytes);
    }

    let status = UpdateStatus {
        current_version: current,
        available_version: Some(version),
        notes,
        ready_to_install: true,
    };
    let _ = app.emit("fleetdeck://update-available", &status);
    Ok(status)
}

pub async fn install_pending_update(
    app: &AppHandle,
    updater_state: &Arc<Mutex<UpdaterState>>,
) -> Result<(), String> {
    let updater = configured_updater(app)?;
    let update = updater
        .check()
        .await
        .map_err(|err| format!("Update check failed: {err}"))?
        .ok_or_else(|| "No update available to install".to_string())?;

    let version = update.version.clone();
    let cached_bytes = updater_state.lock().ok().and_then(|mut g| {
        if g.downloaded_version.as_deref() == Some(version.as_str()) {
            g.downloaded_version = None;
            g.downloaded_notes = None;
            g.downloaded_bytes.take()
        } else {
            None
        }
    });

    let bytes = match cached_bytes {
        Some(bytes) => bytes,
        None => update
            .download(|_, _| {}, || {})
            .await
            .map_err(|err| format!("Update download failed: {err}"))?,
    };

    if let Err(err) = update.install(&bytes) {
        if let Ok(mut guard) = updater_state.lock() {
            guard.downloaded_version = Some(version);
            guard.downloaded_bytes = Some(bytes);
        }
        return Err(format!("Failed to install update: {err}"));
    }

    if let Ok(mut guard) = updater_state.lock() {
        guard.downloaded_version = None;
        guard.downloaded_notes = None;
        guard.downloaded_bytes = None;
    }

    Ok(())
}

pub fn spawn_periodic_updater(app: AppHandle, updater_state: Arc<Mutex<UpdaterState>>) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(UPDATE_CHECK_INITIAL_DELAY_SECS)).await;
        loop {
            if let Err(err) = check_and_download(&app, &updater_state).await {
                // Silent in offline/dev environments; logged to stderr only.
                eprintln!("FleetDeck background update check: {err}");
            }
            tokio::time::sleep(Duration::from_secs(UPDATE_CHECK_INTERVAL_SECS)).await;
        }
    });
}
