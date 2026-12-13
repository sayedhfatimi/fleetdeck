use serde::Serialize;
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Emitter, Runtime};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WakePayload {
    pub slept_seconds: u64,
}

const POLL_INTERVAL_SECS: u64 = 5;
const WAKE_GAP_THRESHOLD_SECS: u64 = 35;

/// Cross-platform OS sleep/wake monitor.
///
/// Compares wall-clock progress across fixed sleep intervals: during laptop suspend
/// or hibernate (macOS, Linux, Windows), the system clock advances while the task is
/// frozen, producing a wall-clock jump far larger than `POLL_INTERVAL_SECS`. When that
/// jump exceeds `WAKE_GAP_THRESHOLD_SECS`, emits `fleetdeck://system-woke` so FleetDeck
/// triggers catch-up `tick` + `sweep` reconciliation even while minimized to the tray.
pub fn spawn_wake_monitor<R: Runtime>(app: AppHandle<R>) {
    tauri::async_runtime::spawn(async move {
        let mut last_wall = SystemTime::now();
        loop {
            tokio::time::sleep(Duration::from_secs(POLL_INTERVAL_SECS)).await;
            let now_wall = SystemTime::now();
            if let Ok(elapsed) = now_wall.duration_since(last_wall) {
                if elapsed.as_secs() >= WAKE_GAP_THRESHOLD_SECS {
                    let slept_seconds = elapsed.as_secs().saturating_sub(POLL_INTERVAL_SECS);
                    let _ = app.emit(
                        "fleetdeck://system-woke",
                        WakePayload { slept_seconds },
                    );
                }
            }
            last_wall = now_wall;
        }
    });
}
