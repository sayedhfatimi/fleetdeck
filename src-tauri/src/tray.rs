use crate::launch_reveal::LaunchReveal;
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Runtime};

pub const TRAY_ID: &str = "fleetdeck-tray";
pub const MENU_STATUS_ID: &str = "tray-status";
pub const MENU_OPEN_ID: &str = "tray-open";
pub const MENU_RECONCILE_ID: &str = "tray-reconcile";
pub const MENU_QUIT_ID: &str = "tray-quit";

pub struct TrayHandles<R: Runtime> {
    pub status_item: MenuItem<R>,
}

/// Shows and focuses the main window at the user's request (tray, second
/// launch). Also counts as the launch reveal, so the launch fallback won't
/// show the window again after the user hides it.
pub fn show_main_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(reveal) = app.try_state::<Arc<LaunchReveal>>() {
        reveal.mark_revealed();
    }
    focus_main_window(app);
}

/// Shows, unminimises and focuses the main window.
pub fn focus_main_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn setup_tray<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<TrayHandles<R>> {
    let status_item = MenuItem::with_id(
        app,
        MENU_STATUS_ID,
        "FleetDeck · Starting…",
        false,
        None::<&str>,
    )?;
    let open_item = MenuItem::with_id(app, MENU_OPEN_ID, "Open FleetDeck", true, None::<&str>)?;
    let reconcile_item =
        MenuItem::with_id(app, MENU_RECONCILE_ID, "Reconcile Now", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT_ID, "Quit FleetDeck", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &status_item,
            &sep1,
            &open_item,
            &reconcile_item,
            &sep2,
            &quit_item,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("FleetDeck — Multi-cloud compute")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            MENU_OPEN_ID => show_main_window(app),
            MENU_RECONCILE_ID => {
                let _ = app.emit("fleetdeck://reconcile-requested", ());
            }
            MENU_QUIT_ID => {
                let _ = app.emit("fleetdeck://quitting", ());
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(TrayHandles { status_item })
}
