//! The main window starts hidden (`"visible": false` in `tauri.conf.json`) so
//! the native background never flashes before the page paints. The frontend
//! reveals it once it has painted; a fallback reveals it anyway if the page
//! never signals, so a broken frontend still shows a window.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::Duration;

/// How long the fallback waits for the frontend before showing the window.
pub const FALLBACK_DELAY: Duration = Duration::from_secs(3);

/// Whether the window has been revealed since launch, by any path.
#[derive(Default)]
pub struct LaunchReveal {
    revealed: AtomicBool,
}

impl LaunchReveal {
    /// Runs `show` only if nothing has revealed the window yet, and reports
    /// whether it ran. Later calls (a reloaded page, the fallback after the
    /// page signalled) do nothing, so a window the user has since hidden to
    /// the tray stays hidden.
    pub fn reveal_once(&self, show: impl FnOnce()) -> bool {
        if self.revealed.swap(true, Ordering::SeqCst) {
            return false;
        }
        show();
        true
    }

    /// Records that another path (tray, second launch) showed the window.
    pub fn mark_revealed(&self) {
        self.revealed.store(true, Ordering::SeqCst);
    }
}

/// The page's background as an opaque `#RRGGBB`, for the window and webview
/// background, so the frame shown before the page paints matches it. `None`
/// for anything else: a translucent value would make the window see-through.
pub fn parse_background(color: &str) -> Option<tauri::window::Color> {
    let hex = color.strip_prefix('#')?;
    if hex.len() != 6 || !hex.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let channel = |i: usize| u8::from_str_radix(&hex[i..i + 2], 16).ok();
    Some(tauri::window::Color(
        channel(0)?,
        channel(2)?,
        channel(4)?,
        0xFF,
    ))
}

/// After `delay`, runs `show` unless the window was revealed meanwhile.
/// The handle's result says whether the fallback showed it.
pub fn spawn_fallback(
    reveal: Arc<LaunchReveal>,
    delay: Duration,
    show: impl FnOnce() + Send + 'static,
) -> JoinHandle<bool> {
    std::thread::spawn(move || {
        std::thread::sleep(delay);
        reveal.reveal_once(show)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    fn counter() -> (Arc<AtomicUsize>, impl Fn() -> Box<dyn FnOnce() + Send>) {
        let shown = Arc::new(AtomicUsize::new(0));
        let for_show = shown.clone();
        let make = move || {
            let shown = for_show.clone();
            Box::new(move || {
                shown.fetch_add(1, Ordering::SeqCst);
            }) as Box<dyn FnOnce() + Send>
        };
        (shown, make)
    }

    #[test]
    fn the_first_reveal_shows_and_later_ones_do_not() {
        let reveal = LaunchReveal::default();
        let (shown, show) = counter();
        assert!(reveal.reveal_once(show()));
        assert!(!reveal.reveal_once(show()));
        assert_eq!(shown.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn the_fallback_shows_the_window_when_the_page_never_signals() {
        let reveal = Arc::new(LaunchReveal::default());
        let (shown, show) = counter();
        let fallback = spawn_fallback(reveal.clone(), Duration::from_millis(20), show());
        assert!(fallback.join().unwrap());
        assert_eq!(shown.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn the_fallback_does_nothing_after_the_page_signalled() {
        let reveal = Arc::new(LaunchReveal::default());
        let (shown, show) = counter();
        let fallback = spawn_fallback(reveal.clone(), Duration::from_millis(50), show());
        assert!(reveal.reveal_once(show()));
        assert!(!fallback.join().unwrap());
        assert_eq!(shown.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn the_fallback_does_nothing_after_the_tray_showed_the_window() {
        let reveal = Arc::new(LaunchReveal::default());
        let (shown, show) = counter();
        let fallback = spawn_fallback(reveal.clone(), Duration::from_millis(50), show());
        reveal.mark_revealed();
        assert!(!fallback.join().unwrap());
        assert_eq!(shown.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn parses_an_opaque_hex_background() {
        assert_eq!(
            parse_background("#F2F8F4"),
            Some(tauri::window::Color(0xF2, 0xF8, 0xF4, 0xFF))
        );
        assert_eq!(
            parse_background("#161d19"),
            Some(tauri::window::Color(0x16, 0x1D, 0x19, 0xFF))
        );
    }

    #[test]
    fn rejects_anything_but_an_opaque_hex_background() {
        for bad in [
            "",
            "#FFF",
            "F2F8F4",
            "#F2F8F400",
            "#GGGGGG",
            "rgb(1, 2, 3)",
            "#F2F8F",
        ] {
            assert_eq!(parse_background(bad), None, "{bad}");
        }
    }

    #[test]
    fn the_fallback_waits_about_three_seconds() {
        assert_eq!(FALLBACK_DELAY, Duration::from_secs(3));
    }
}
