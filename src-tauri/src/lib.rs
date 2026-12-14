mod convex_sidecar;
mod keyring_store;
mod power_events;
mod secret_broker;
mod ssh_tools;
mod tray;
mod updater;

use convex_sidecar::{BackendConfig, ConvexSidecar};
use keyring_store::{CredentialStatus, KeyringStore, ProviderCredentials};
use ssh_tools::LocalSshKey;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, Theme, WindowEvent};
use tray::{TrayHandles, TRAY_ID};
use updater::{UpdateStatus, UpdaterState};

struct AppState {
    keyring: KeyringStore,
    sidecar: Arc<Mutex<Option<ConvexSidecar>>>,
    backend_config: Arc<Mutex<BackendConfig>>,
    close_to_tray: Arc<AtomicBool>,
    tray: Arc<Mutex<Option<TrayHandles<tauri::Wry>>>>,
    updater: Arc<Mutex<UpdaterState>>,
}

#[tauri::command]
fn get_backend_config(state: State<'_, AppState>) -> BackendConfig {
    state
        .backend_config
        .lock()
        .map(|g| g.clone())
        .unwrap_or(BackendConfig {
            convex_url: String::new(),
            convex_site_url: String::new(),
            db_path: String::new(),
            ready: false,
            error: Some("backend state lock failed".to_string()),
        })
}

#[tauri::command]
fn set_provider_credential(
    state: State<'_, AppState>,
    account: String,
    credentials: ProviderCredentials,
) -> Result<CredentialStatus, String> {
    state
        .keyring
        .set_provider(&account, credentials)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_provider_credential(state: State<'_, AppState>, account: String) -> Result<(), String> {
    state
        .keyring
        .delete_provider(&account)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_credential_status(state: State<'_, AppState>, force: Option<bool>) -> Vec<CredentialStatus> {
    state.keyring.list_status(force.unwrap_or(false))
}

#[tauri::command]
fn set_close_to_tray(state: State<'_, AppState>, enabled: bool) {
    state.close_to_tray.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn update_tray_summary(app: AppHandle, state: State<'_, AppState>, summary: String, tooltip: String) {
    if let Ok(guard) = state.tray.lock() {
        if let Some(handles) = guard.as_ref() {
            let _ = handles.status_item.set_text(&summary);
        }
    }
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_tooltip(Some(&tooltip));
    }
}

#[tauri::command]
fn set_window_theme(app: AppHandle, mode: String) {
    if let Some(window) = app.get_webview_window("main") {
        let theme = match mode.as_str() {
            "light" => Some(Theme::Light),
            "dark" => Some(Theme::Dark),
            _ => None, // Follow OS system theme
        };
        let _ = window.set_theme(theme);
    }
}

#[tauri::command]
fn read_local_ssh_keys() -> Vec<LocalSshKey> {
    ssh_tools::read_local_ssh_keys()
}

#[tauri::command]
async fn probe_tcp_port(host: String, port: u16) -> bool {
    ssh_tools::probe_tcp_port(&host, port, 1800).await
}

#[tauri::command]
fn open_ssh_terminal(
    host: String,
    user: Option<String>,
    public_keys: Option<Vec<String>>,
) -> Result<(), String> {
    ssh_tools::open_ssh_terminal(
        &host,
        user.as_deref().unwrap_or("root"),
        &public_keys.unwrap_or_default(),
    )
}

#[tauri::command]
fn ssh_command(
    host: String,
    user: Option<String>,
    public_keys: Option<Vec<String>>,
) -> Result<String, String> {
    ssh_tools::ssh_command(
        &host,
        user.as_deref().unwrap_or("root"),
        &public_keys.unwrap_or_default(),
    )
}

#[tauri::command]
fn get_app_version() -> String {
    updater::current_version()
}

#[tauri::command]
async fn check_for_update(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<UpdateStatus, String> {
    updater::check_and_download(&app, &state.updater).await
}

#[tauri::command]
async fn install_update(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    updater::install_pending_update(&app, &state.updater).await?;
    // Flush and shut down the local Convex SQLite sidecar cleanly before restarting.
    if let Ok(mut guard) = state.sidecar.lock() {
        if let Some(sidecar) = guard.take() {
            sidecar.stop();
        }
    }
    app.restart();
}

#[tauri::command]
fn quit_app(app: AppHandle, state: State<'_, AppState>) {
    if let Ok(mut guard) = state.sidecar.lock() {
        if let Some(sidecar) = guard.take() {
            sidecar.stop();
        }
    }
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let keyring = KeyringStore::new();
    let sidecar_holder: Arc<Mutex<Option<ConvexSidecar>>> = Arc::new(Mutex::new(None));
    let backend_config: Arc<Mutex<BackendConfig>> = Arc::new(Mutex::new(BackendConfig {
        convex_url: String::new(),
        convex_site_url: String::new(),
        db_path: String::new(),
        ready: false,
        error: None,
    }));
    let close_to_tray = Arc::new(AtomicBool::new(true));
    let tray_handles: Arc<Mutex<Option<TrayHandles<tauri::Wry>>>> = Arc::new(Mutex::new(None));
    let updater_state: Arc<Mutex<UpdaterState>> = Arc::new(Mutex::new(UpdaterState::default()));

    let sidecar_for_setup = sidecar_holder.clone();
    let config_for_setup = backend_config.clone();
    let keyring_for_setup = keyring.clone();
    let close_to_tray_for_window = close_to_tray.clone();
    let tray_for_setup = tray_handles.clone();
    let updater_for_setup = updater_state.clone();
    let sidecar_for_exit = sidecar_holder.clone();

    let app = tauri::Builder::default()
        // First, so a second process exits before setup starts the Convex sidecar.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            tray::show_main_window(app);
        }))
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(AppState {
            keyring,
            sidecar: sidecar_holder,
            backend_config,
            close_to_tray,
            tray: tray_handles,
            updater: updater_state,
        })
        .invoke_handler(tauri::generate_handler![
            get_backend_config,
            set_provider_credential,
            delete_provider_credential,
            list_credential_status,
            set_close_to_tray,
            update_tray_summary,
            set_window_theme,
            read_local_ssh_keys,
            probe_tcp_port,
            open_ssh_terminal,
            ssh_command,
            get_app_version,
            check_for_update,
            install_update,
            quit_app,
        ])
        .setup(move |app| {
            if let Ok(handles) = tray::setup_tray(app.handle()) {
                if let Ok(mut guard) = tray_for_setup.lock() {
                    *guard = Some(handles);
                }
            }

            power_events::spawn_wake_monitor(app.handle().clone());
            updater::spawn_periodic_updater(app.handle().clone(), updater_for_setup);

            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("fleetdeck"));
            let resource_dir = app.path().resource_dir().ok();

            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                match secret_broker::start_broker(keyring_for_setup.clone()).await {
                    Ok(broker) => {
                        match convex_sidecar::start_sidecar(
                            data_dir,
                            resource_dir,
                            &keyring_for_setup,
                            &broker.base_url,
                            &broker.launch_token,
                        )
                        .await
                        {
                            Ok(sidecar) => {
                                let cfg = sidecar.config.clone();
                                if let Ok(mut g) = config_for_setup.lock() {
                                    *g = cfg.clone();
                                }
                                if let Ok(mut g) = sidecar_for_setup.lock() {
                                    *g = Some(sidecar);
                                }
                                let _ = app_handle.emit("fleetdeck://backend-ready", cfg);
                            }
                            Err(err) => {
                                let cfg = BackendConfig {
                                    convex_url: String::new(),
                                    convex_site_url: String::new(),
                                    db_path: String::new(),
                                    ready: false,
                                    error: Some(err.to_string()),
                                };
                                if let Ok(mut g) = config_for_setup.lock() {
                                    *g = cfg.clone();
                                }
                                let _ = app_handle.emit("fleetdeck://backend-error", cfg);
                            }
                        }
                    }
                    Err(err) => {
                        let cfg = BackendConfig {
                            convex_url: String::new(),
                            convex_site_url: String::new(),
                            db_path: String::new(),
                            ready: false,
                            error: Some(format!("secret broker failed: {err}")),
                        };
                        if let Ok(mut g) = config_for_setup.lock() {
                            *g = cfg.clone();
                        }
                        let _ = app_handle.emit("fleetdeck://backend-error", cfg);
                    }
                }
            });

            Ok(())
        })
        .on_window_event(move |window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if close_to_tray_for_window.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building FleetDeck");

    app.run(move |_app_handle, event| {
        if let RunEvent::Exit = event {
            if let Ok(mut guard) = sidecar_for_exit.lock() {
                if let Some(sidecar) = guard.take() {
                    sidecar.stop();
                }
            }
        }
    });
}
