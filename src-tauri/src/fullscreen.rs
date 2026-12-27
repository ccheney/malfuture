//! Fullscreen, with the camera housing of newer MacBooks in mind.
//!
//! macOS lays a native fullscreen window out below the housing and leaves the strip beside it black.
//! On a display that has one, the game covers the whole screen with a borderless window instead, and
//! the page keeps its controls below `top_inset`.

use tauri::WebviewWindow;

pub fn is_on(window: &WebviewWindow) -> tauri::Result<bool> {
    #[cfg(target_os = "macos")]
    if mac::covers_screen(window) {
        return Ok(true);
    }
    window.is_fullscreen()
}

pub fn set(window: &WebviewWindow, on: bool) -> tauri::Result<()> {
    #[cfg(target_os = "macos")]
    if !window.is_fullscreen()?
        && (mac::covers_screen(window) || on && mac::housing_height(window) > 0.0)
    {
        window.set_simple_fullscreen(on)?;
        // The shadow comes with a light rim, which would run along the edges of the screen
        return window.set_shadow(!on);
    }
    window.set_fullscreen(on)
}

/// How far the camera housing reaches into the page, in CSS pixels.
pub fn top_inset(window: &WebviewWindow) -> f64 {
    #[cfg(target_os = "macos")]
    if mac::covers_screen(window) {
        return mac::housing_height(window);
    }
    let _ = window;
    0.0
}

#[cfg(target_os = "macos")]
pub use mac::{menu, own_the_start, refit, MENU_ITEM};

#[cfg(target_os = "macos")]
mod mac {
    use objc2::runtime::NSObjectProtocol;
    use objc2::sel;
    use objc2_app_kit::{NSWindow, NSWindowStyleMask};
    use tauri::menu::{Menu, MenuItem};
    use tauri::{AppHandle, Config, WebviewWindow, Wry};

    pub const MENU_ITEM: &str = "fullscreen";

    /// `None` off the main thread, where AppKit must not be asked.
    fn ns_window(window: &WebviewWindow) -> Option<&NSWindow> {
        objc2::MainThreadMarker::new()?;
        // SAFETY: Tauri hands out its live NSWindow, and `window` keeps it alive.
        unsafe { window.ns_window().ok()?.cast::<NSWindow>().as_ref() }
    }

    /// Only the borderless fullscreen has no title bar: a native one keeps its style.
    pub fn covers_screen(window: &WebviewWindow) -> bool {
        ns_window(window).is_some_and(|w| !w.styleMask().contains(NSWindowStyleMask::Titled))
    }

    pub fn housing_height(window: &WebviewWindow) -> f64 {
        // For working on this without such a display: MALFUTURE_TOP_INSET=32
        #[cfg(debug_assertions)]
        if let Some(height) = std::env::var("MALFUTURE_TOP_INSET")
            .ok()
            .and_then(|v| v.parse().ok())
        {
            return height;
        }
        ns_window(window)
            .and_then(|w| w.screen())
            // New in macOS 12. No Mac on an older system has a housing.
            .filter(|screen| screen.respondsToSelector(sel!(safeAreaInsets)))
            .map_or(0.0, |screen| screen.safeAreaInsets().top)
    }

    /// Call before the app is built: a window that starts in native fullscreen cannot be changed over.
    pub fn own_the_start(config: &mut Config) {
        for window in &mut config.app.windows {
            window.fullscreen = false;
        }
    }

    /// The borderless window keeps its size when it lands on another display. Fit it to that one.
    pub fn refit(window: &WebviewWindow) -> tauri::Result<()> {
        let fits = ns_window(window)
            .and_then(|w| Some(w.frame() == w.screen()?.frame()))
            .unwrap_or(true);
        if fits || !covers_screen(window) {
            return Ok(());
        }
        super::set(window, false)?;
        super::set(window, true)
    }

    /// The default menu, with a fullscreen item that knows about the borderless window.
    pub fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
        let menu = Menu::default(app)?;
        for item in menu.items()? {
            if let Some(view) = item
                .as_submenu()
                .filter(|m| m.text().is_ok_and(|t| t == "View"))
            {
                view.remove_at(0)?;
                view.append(&MenuItem::with_id(
                    app,
                    MENU_ITEM,
                    "Toggle Full Screen",
                    true,
                    Some("Ctrl+Cmd+F"),
                )?)?;
            }
        }
        Ok(menu)
    }
}
