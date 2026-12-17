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
    fn the_fallback_waits_about_three_seconds() {
        assert_eq!(FALLBACK_DELAY, Duration::from_secs(3));
    }
}
