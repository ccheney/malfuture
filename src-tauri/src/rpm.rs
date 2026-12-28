//! Installing an update from an .rpm.
//!
//! RPM 6, which Fedora has since version 43, installs only packages with an OpenPGP signature
//! by a key that is in its own list. This one is signed with the key of the updater instead.
//! The updater checks that, but then calls `rpm -U`, which refuses the package.

use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;

use tauri_plugin_updater::Error;

/// Install a package that has passed the check of its signature.
pub fn install(package: &[u8]) -> Result<(), Error> {
    let (_folder, path) = write_down(package, &folders())?;
    as_administrator(|program| {
        let status = Command::new(program)
            .args(["rpm", "-U", "--nosignature"])
            .arg(&path)
            .status()?;
        Ok(status.code())
    })
}

/// The temp folder is often in memory and can be too small.
fn folders() -> Vec<PathBuf> {
    let cache = std::env::var_os("XDG_CACHE_HOME")
        .map(PathBuf::from)
        .or_else(|| Some(Path::new(&std::env::var_os("HOME")?).join(".cache")));
    [Some(std::env::temp_dir()), cache]
        .into_iter()
        .flatten()
        .collect()
}

/// Write the package to a new folder that only this user can change, and that goes with the first value.
fn write_down(package: &[u8], folders: &[PathBuf]) -> io::Result<(tempfile::TempDir, PathBuf)> {
    let mut result = Err(io::ErrorKind::NotFound.into());
    for folder in folders {
        result = tempfile::tempdir_in(folder).and_then(|folder| {
            let path = folder.path().join("update.rpm");
            std::fs::write(&path, package)?;
            Ok((folder, path))
        });
        if result.is_ok() {
            break;
        }
    }
    result
}

/// `run` starts the installation through the given program and gives its exit code.
fn as_administrator(
    mut run: impl FnMut(&str) -> io::Result<Option<i32>>,
) -> Result<(), Error> {
    // The first asks in a window, the second in the terminal that the game was started from.
    for program in ["pkexec", "sudo"] {
        match (program, run(program)) {
            (_, Ok(Some(0))) => return Ok(()),
            // The player closed the window.
            ("pkexec", Ok(Some(126))) => return Err(Error::AuthenticationFailed),
            // Nothing here can show the window, or the program does not exist.
            ("pkexec", Ok(Some(127))) | (_, Err(_)) => {}
            _ => return Err(Error::PackageInstallFailed),
        }
    }
    Err(Error::AuthenticationFailed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_once_and_in_the_terminal_only_without_a_window() {
        let missing = || Err(io::ErrorKind::NotFound.into());
        let outcome = |pkexec: fn() -> io::Result<Option<i32>>, sudo: fn() -> _| {
            let mut asked = Vec::new();
            let result = as_administrator(|program| {
                asked.push(program.to_string());
                if program == "pkexec" {
                    pkexec()
                } else {
                    sudo()
                }
            });
            (result.map_err(|error| error.to_string()), asked.len())
        };
        let refused = || Err(Error::AuthenticationFailed.to_string());
        let failed = || Err(Error::PackageInstallFailed.to_string());
        assert_eq!(outcome(|| Ok(Some(0)), missing), (Ok(()), 1));
        assert_eq!(outcome(|| Ok(Some(126)), || Ok(Some(0))), (refused(), 1));
        assert_eq!(outcome(|| Ok(Some(1)), || Ok(Some(0))), (failed(), 1));
        assert_eq!(outcome(|| Ok(None), || Ok(Some(0))), (failed(), 1));
        assert_eq!(outcome(|| Ok(Some(127)), || Ok(Some(0))), (Ok(()), 2));
        assert_eq!(outcome(missing, || Ok(Some(0))), (Ok(()), 2));
        assert_eq!(outcome(missing, || Ok(Some(1))), (failed(), 2));
        assert_eq!(outcome(missing, missing), (refused(), 2));
    }

    #[test]
    fn takes_the_next_folder_when_one_cannot_hold_the_package() {
        let good = tempfile::tempdir().unwrap();
        let none = good.path().join("none");
        let folders = [none.clone(), good.path().to_path_buf()];
        let (folder, path) = write_down(b"package", &folders).unwrap();
        assert!(path.starts_with(good.path()));
        assert_eq!(std::fs::read(&path).unwrap(), b"package");
        drop(folder);
        assert!(!path.exists());
        assert!(write_down(b"package", &[none]).is_err());
        assert!(write_down(b"package", &[]).is_err());
        assert_eq!(self::folders()[0], std::env::temp_dir());
    }
}
