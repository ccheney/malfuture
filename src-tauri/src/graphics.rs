//! Asks WebView2 for the fast graphics chip on PCs that have two.
//!
//! WebView2 draws in its own process (`msedgewebview2.exe`), on the chip Windows lists first,
//! and Chromium on Windows does not act on WebGL's `powerPreference`. A setting for this app's
//! own .exe does not reach that process either. The browser argument does.
//!
//! PCs with one chip keep the arguments they always had: there is nothing to choose, and the
//! argument has been reported to disturb animations there (WebView2Feedback #5788).

/// What wry passes when nobody sets arguments. Setting any replaces them all, so they are
/// repeated here. Compare with `wry/src/webview2/mod.rs` when wry is updated.
#[cfg(any(windows, test))]
const WRY_DEFAULT_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection \
     --autoplay-policy=no-user-gesture-required";

#[cfg(any(windows, test))]
const FAST_CHIP_ARG: &str = "--force_high_performance_gpu";

/// Vendor and device number of a chip.
#[cfg(any(windows, test))]
type ChipId = (u32, u32);

/// Microsoft's vendor number: its adapters draw in software.
#[cfg(any(windows, test))]
const MICROSOFT: u32 = 0x1414;

/// The browser arguments for a PC with these chips, or `None` to leave them alone. Windows can
/// list one chip several times, once for each screen, so only different chips count.
#[cfg(any(windows, test))]
fn browser_args(chips: &[ChipId]) -> Option<String> {
    let mut hardware = chips.iter().filter(|(vendor, _)| *vendor != MICROSOFT);
    let first = hardware.next()?;
    hardware
        .any(|chip| chip != first)
        .then(|| format!("{WRY_DEFAULT_ARGS} {FAST_CHIP_ARG}"))
}

#[cfg(windows)]
fn graphics_chips() -> windows::core::Result<Vec<ChipId>> {
    use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1};

    let factory: IDXGIFactory1 = unsafe { CreateDXGIFactory1()? };
    let mut chips = Vec::new();
    // The list ends with an error.
    while let Ok(adapter) = unsafe { factory.EnumAdapters1(chips.len() as u32) } {
        let desc = unsafe { adapter.GetDesc1()? };
        chips.push((desc.VendorId, desc.DeviceId));
    }
    Ok(chips)
}

/// Call before the first window is made.
#[cfg(windows)]
pub fn prefer_fast_chip(config: &mut tauri::Config) {
    let args = graphics_chips().ok().and_then(|chips| browser_args(&chips));
    if let Some(args) = args {
        for window in &mut config.app.windows {
            window.additional_browser_args = Some(args.clone());
        }
    }
}

#[cfg(not(windows))]
pub fn prefer_fast_chip(_config: &mut tauri::Config) {}

#[cfg(test)]
mod tests {
    use super::*;

    const INTEL_UHD: ChipId = (0x8086, 0xa780);
    const RTX_5080: ChipId = (0x10de, 0x2c02);
    const BASIC_RENDER_DRIVER: ChipId = (MICROSOFT, 0x008c);

    #[test]
    fn asks_for_the_fast_chip_only_when_there_are_two() {
        assert!(browser_args(&[INTEL_UHD, RTX_5080, BASIC_RENDER_DRIVER]).is_some());
        assert!(browser_args(&[RTX_5080, INTEL_UHD]).is_some());
        assert_eq!(browser_args(&[RTX_5080, BASIC_RENDER_DRIVER]), None);
        assert_eq!(browser_args(&[INTEL_UHD, INTEL_UHD, BASIC_RENDER_DRIVER]), None);
        assert_eq!(browser_args(&[BASIC_RENDER_DRIVER]), None);
        assert_eq!(browser_args(&[]), None);
    }

    #[test]
    fn keeps_the_arguments_the_window_had_before() {
        let args = browser_args(&[INTEL_UHD, RTX_5080]).unwrap();
        assert_eq!(
            args,
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection \
             --autoplay-policy=no-user-gesture-required --force_high_performance_gpu"
        );
    }
}
