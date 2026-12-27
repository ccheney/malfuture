//! Fullscreen, with the camera housing of newer MacBooks in mind.
//!
//! macOS lays a native fullscreen window out below the housing and leaves the strip beside it black.
//! On a display that has one, the game covers the whole screen with a borderless window instead, and
//! the page lays its bars out around the `housing`.

use serde::Serialize;
use tauri::WebviewWindow;

/// The camera housing over the middle of the page's top edge, in CSS pixels.
#[derive(Clone, Copy, Serialize)]
pub struct Housing {
    width: f64,
    height: f64,
}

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
        && (mac::covers_screen(window) || on && mac::housing(window).is_some())
    {
        window.set_simple_fullscreen(on)?;
        if on {
            mac::hide_menu_bar();
        }
        // The shadow comes with a light rim, which would run along the edges of the screen
        return window.set_shadow(!on);
    }
    window.set_fullscreen(on)
}

/// `None` unless the page reaches beside it.
pub fn housing(window: &WebviewWindow) -> Option<Housing> {
    #[cfg(target_os = "macos")]
    if mac::covers_screen(window) {
        return mac::housing(window);
    }
    let _ = window;
    None
}

#[cfg(target_os = "macos")]
pub use mac::{menu, own_the_start, refit, MENU_ITEM};

#[cfg(target_os = "macos")]
mod mac {
    use objc2::runtime::NSObjectProtocol;
    use objc2::sel;
    use objc2_app_kit::{
        NSApplication, NSApplicationPresentationOptions, NSWindow, NSWindowStyleMask,
    };
    use tauri::menu::{Menu, MenuItem};
    use tauri::{AppHandle, Config, WebviewWindow, Wry};

    use super::Housing;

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

    pub fn housing(window: &WebviewWindow) -> Option<Housing> {
        // For working on this without such a display: MALFUTURE_HOUSING=185x32
        #[cfg(debug_assertions)]
        if let Some((width, height)) = std::env::var("MALFUTURE_HOUSING")
            .ok()
            .as_deref()
            .and_then(|v| v.split_once('x'))
            .and_then(|(w, h)| Some((w.parse().ok()?, h.parse().ok()?)))
        {
            return Some(Housing { width, height });
        }
        let screen = ns_window(window)?.screen()?;
        // New in macOS 12. No Mac on an older system has a housing.
        if !screen.respondsToSelector(sel!(safeAreaInsets)) {
            return None;
        }
        let height = screen.safeAreaInsets().top;
        let (left, right) = (screen.auxiliaryTopLeftArea(), screen.auxiliaryTopRightArea());
        let width = right.origin.x - left.origin.x - left.size.width;
        (height > 0.0 && width > 0.0).then_some(Housing { width, height })
    }

    /// Tao lets the menu bar drop down whenever the pointer meets the top edge, where a player scrolls the
    /// map and reaches for the buttons of the game's own bar. Its shortcuts work without it, and Tao puts
    /// the old options back when the window leaves fullscreen.
    pub fn hide_menu_bar() {
        if let Some(mtm) = objc2::MainThreadMarker::new() {
            NSApplication::sharedApplication(mtm).setPresentationOptions(
                NSApplicationPresentationOptions::HideDock
                    | NSApplicationPresentationOptions::HideMenuBar,
            );
        }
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
