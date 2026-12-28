//! Installers that earlier updates left behind on Windows.
//!
//! The updater writes an installer of 500 MB to a new folder in the temp folder of the player,
//! starts it and quits, so nothing removes it afterwards. The game does that at its next start.

use std::io;
use std::path::Path;
use std::time::Duration;

use semver::Version;

/// The installer that started this game can still be running, so there are several attempts.
const ATTEMPTS: [Duration; 4] = [
    Duration::from_secs(5),
    Duration::from_secs(20),
    Duration::from_secs(60),
    Duration::from_secs(300),
];

pub fn remove_in_background(name: String, current: Version) {
    std::thread::spawn(move || {
        for wait in ATTEMPTS {
            std::thread::sleep(wait);
            if remove(&std::env::temp_dir(), &name, &current).is_ok() {
                return;
            }
        }
    });
}

/// Remove `MALFUTURE-1.2.3-updater-…` folders up to the `current` version. A newer one belongs
/// to an update that is about to start. An error means that something is still in use.
fn remove(temp: &Path, name: &str, current: &Version) -> io::Result<()> {
    let mut result = Ok(());
    for entry in std::fs::read_dir(temp)?.flatten() {
        let folder = entry.file_name();
        let Some(version) = folder.to_str().and_then(|folder| version(folder, name)) else {
            continue;
        };
        let old = Version::parse(version).is_ok_and(|version| version <= *current);
        if !old || !entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            continue;
        }
        for suffix in ["exe", "msi"] {
            let installer = format!("{name}-{version}-installer.{suffix}");
            match std::fs::remove_file(entry.path().join(installer)) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => result = Err(error),
                _ => {}
            }
        }
        // Only an empty folder goes. Anything else in it is not ours.
        let _ = std::fs::remove_dir(entry.path());
    }
    result
}

fn version<'a>(folder: &'a str, name: &str) -> Option<&'a str> {
    let (version, _) = folder
        .strip_prefix(name)?
        .strip_prefix('-')?
        .rsplit_once("-updater-")?;
    Some(version)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_installers_of_finished_updates_are_removed() {
        let temp = tempfile::tempdir().unwrap();
        let add = |folder: &str, file: &str| {
            let folder = temp.path().join(folder);
            std::fs::create_dir_all(&folder).unwrap();
            std::fs::write(folder.join(file), "x").unwrap();
        };
        add("Game-1.9.14-updater-a1B2c3", "Game-1.9.14-installer.exe");
        add("Game-1.10.1-updater-x", "Game-1.10.1-installer.msi");
        add("Game-1.10.2-updater-x", "Game-1.10.2-installer.exe");
        add("Game-1.10.0-updater-x", "Game-1.10.0-installer.exe");
        add("Game-1.10.0-updater-x", "notes.txt");
        add("Game-1.10.0-updater-y", "Game-1.10.1-installer.exe");
        add("Game-x-updater-x", "Game-x-installer.exe");
        add("Games-1.0.0-updater-x", "Games-1.0.0-installer.exe");
        add("Game-1.0.0", "Game-1.0.0-installer.exe");
        std::fs::create_dir(temp.path().join("Game-1.0.0-updater-empty")).unwrap();
        std::fs::write(temp.path().join("Game-1.0.0-updater-file"), "x").unwrap();

        remove(temp.path(), "Game", &Version::new(1, 10, 1)).unwrap();

        let mut left: Vec<_> = walk(temp.path(), temp.path());
        left.sort();
        assert_eq!(
            left,
            [
                "Game-1.0.0-updater-file",
                "Game-1.0.0/Game-1.0.0-installer.exe",
                "Game-1.10.0-updater-x/notes.txt",
                "Game-1.10.0-updater-y/Game-1.10.1-installer.exe",
                "Game-1.10.2-updater-x/Game-1.10.2-installer.exe",
                "Game-x-updater-x/Game-x-installer.exe",
                "Games-1.0.0-updater-x/Games-1.0.0-installer.exe",
            ]
        );
        assert!(!temp.path().join("Game-1.0.0-updater-empty").exists());
        assert!(!temp.path().join("Game-1.9.14-updater-a1B2c3").exists());
        assert!(remove(&temp.path().join("none"), "Game", &Version::new(1, 0, 0)).is_err());
    }

    fn walk(root: &Path, dir: &Path) -> Vec<String> {
        let entries = std::fs::read_dir(dir).unwrap().flatten();
        entries
            .flat_map(|entry| {
                let path = entry.path();
                if path.is_dir() {
                    return walk(root, &path);
                }
                let path = path.strip_prefix(root).unwrap().to_str().unwrap();
                vec![path.replace('\\', "/")]
            })
            .collect()
    }

    /// Windows refuses to delete a program that runs. The next attempt gets it.
    #[cfg(windows)]
    #[test]
    fn an_installer_in_use_is_reported() {
        use std::os::windows::fs::OpenOptionsExt;
        let temp = tempfile::tempdir().unwrap();
        let folder = temp.path().join("Game-1.0.0-updater-x");
        let installer = folder.join("Game-1.0.0-installer.exe");
        std::fs::create_dir(&folder).unwrap();
        std::fs::write(&installer, "x").unwrap();
        let current = Version::new(1, 0, 0);
        let open = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(&installer)
            .unwrap();
        assert!(remove(temp.path(), "Game", &current).is_err());
        drop(open);
        remove(temp.path(), "Game", &current).unwrap();
        assert!(!folder.exists());
    }
}
