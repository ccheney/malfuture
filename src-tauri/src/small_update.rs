//! Small updates: rebuild the next signed package from the app that is already here.
//!
//! `tools/release/small-update.mjs` writes one file per release. It describes the new
//! package as runs of old data, each found by the length and CRC-32 of one piece inside
//! it, and carries only the data that the release before it lacks. The runs are looked up
//! in this app's own files, so its version does not matter as long as all are found.
//!
//! Nothing in that file is trusted. The rebuilt package goes through the updater's own
//! `install`, which checks it against the public key in the app before it touches
//! anything. On any error the caller downloads the full package instead.

use std::collections::HashMap;
use std::fs::File;
use std::io::{self, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Duration;

use sha2::{Digest, Sha256};
use tauri::{AppHandle, Url};
use tauri_plugin_updater::{Update, UpdaterExt};

const MAGIC: &[u8; 8] = b"MFSMALL1";
const MIN_PIECE: usize = 64;
const MAX_PIECE: usize = 64 * 1024;
const CUT_BITS: u32 = 12;
const COPY: u32 = 1 << 31;
const BUFFER: usize = 1024 * 1024;
const MAX_SMALL_UPDATE: usize = 64 * 1024 * 1024;
const MAX_RECIPE: u64 = 16 * 1024 * 1024;
const SMALL_SUFFIX: &str = ".small-update";
/// Packages by the end of their name, and what the small update has there instead.
/// `smallUpdateName` in desktop.mjs gives the same names.
const PACKAGES: [(&str, &str); 6] = [
    (".app.tar.gz", ""),
    ("-setup.exe", ""),
    (".AppImage", ""),
    (".msi", ".msi"),
    (".deb", ".deb"),
    (".rpm", ".rpm"),
];

type BoxError = Box<dyn std::error::Error + Send + Sync>;

pub enum Failure {
    /// Nothing changed on disk. Download the full package.
    UseFullPackage(BoxError),
    /// The player refused the administrator prompt, the folder of the app cannot be written,
    /// the system could not install the package, or the old app could not be put back. Another
    /// download would not help.
    Stop(tauri_plugin_updater::Error),
}

impl<E: Into<BoxError>> From<E> for Failure {
    fn from(error: E) -> Self {
        Failure::UseFullPackage(error.into())
    }
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

fn gear() -> &'static [u32; 256] {
    static GEAR: OnceLock<[u32; 256]> = OnceLock::new();
    GEAR.get_or_init(|| {
        std::array::from_fn(|byte| {
            let hash = Sha256::digest([byte as u8]);
            u32::from_le_bytes([hash[0], hash[1], hash[2], hash[3]])
        })
    })
}

/// Length of the first piece of `data`: cut where the last 32 bytes hash to a chosen value.
fn piece_len(data: &[u8]) -> usize {
    let gear = gear();
    let limit = data.len().min(MAX_PIECE);
    let start = (MIN_PIECE - 32).min(limit);
    let mut hash = 0u32;
    for (i, &byte) in data[start..limit].iter().enumerate() {
        hash = (hash << 1).wrapping_add(gear[byte as usize]);
        if start + i + 1 >= MIN_PIECE && hash >> (32 - CUT_BITS) == 0 {
            return start + i + 1;
        }
    }
    limit
}

#[derive(Debug)]
enum Step {
    /// `len` bytes that start `back` bytes before the piece called `piece`, or behind it
    /// when `back` is negative.
    Copy {
        len: u32,
        piece: Piece,
        back: i32,
        crc: u32,
    },
    Fresh {
        len: u32,
    },
}

/// Length and CRC-32.
type Piece = (u32, u32);

#[derive(Debug)]
struct Recipe {
    signature: String,
    size: u32,
    steps: Vec<Step>,
}

impl Recipe {
    fn parse(packed: &[u8]) -> io::Result<Self> {
        let mut data = Vec::new();
        brotli_decompressor::Decompressor::new(packed, 4096)
            .take(MAX_RECIPE)
            .read_to_end(&mut data)?;
        let mut rest = data.as_slice();
        let signature_len = take_u32(&mut rest)? as usize;
        if signature_len > rest.len() {
            return Err(invalid("recipe is cut short"));
        }
        let (signature, after) = rest.split_at(signature_len);
        rest = after;
        let signature = std::str::from_utf8(signature)
            .map_err(|_| invalid("signature is not text"))?
            .to_string();
        let size = take_u32(&mut rest)?;
        let mut steps = Vec::new();
        let mut total = 0u64;
        while !rest.is_empty() {
            let word = take_u32(&mut rest)?;
            let len = word & !COPY;
            total += u64::from(len);
            steps.push(if word & COPY == 0 {
                Step::Fresh { len }
            } else {
                let piece = (take_u32(&mut rest)?, take_u32(&mut rest)?);
                Step::Copy {
                    len,
                    piece,
                    back: take_u32(&mut rest)? as i32,
                    crc: take_u32(&mut rest)?,
                }
            });
        }
        if total != u64::from(size) || size == 0 {
            return Err(invalid("recipe does not add up"));
        }
        Ok(Self {
            signature,
            size,
            steps,
        })
    }
}

fn take_u32(data: &mut &[u8]) -> io::Result<u32> {
    let mut word = [0; 4];
    data.read_exact(&mut word)?;
    Ok(u32::from_le_bytes(word))
}

/// Where each piece of the installed app is, as file and offset. The data stays on disk.
/// A piece that occurs twice could lead to the wrong place, so it has none.
struct Installed {
    files: Vec<File>,
    pieces: HashMap<Piece, Option<(usize, u64)>>,
}

impl Installed {
    /// Read a file, or all files in a folder.
    fn read(app: &Path) -> io::Result<Self> {
        let mut installed = Self {
            files: Vec::new(),
            pieces: HashMap::new(),
        };
        if app.is_file() {
            installed.add(File::open(app)?)?;
            return Ok(installed);
        }
        let mut dirs = vec![app.to_path_buf()];
        while let Some(dir) = dirs.pop() {
            for entry in std::fs::read_dir(dir)? {
                let entry = entry?;
                let kind = entry.file_type()?;
                if kind.is_dir() {
                    dirs.push(entry.path());
                } else if kind.is_file() {
                    installed.add(File::open(entry.path())?)?;
                }
            }
        }
        Ok(installed)
    }

    fn add(&mut self, file: File) -> io::Result<()> {
        let mut buffer = vec![0; BUFFER];
        let (mut start, mut filled, mut offset) = (0, 0, 0u64);
        loop {
            let read = (&file).read(&mut buffer[filled..])?;
            filled += read;
            // A piece is certain once the longest one would fit, or at the end of the file.
            while filled - start >= MAX_PIECE || (read == 0 && filled > start) {
                let len = piece_len(&buffer[start..filled]);
                let piece = &buffer[start..start + len];
                self.pieces
                    .entry((len as u32, crc32fast::hash(piece)))
                    .and_modify(|place| *place = None)
                    .or_insert(Some((self.files.len(), offset)));
                start += len;
                offset += len as u64;
            }
            if read == 0 {
                break;
            }
            buffer.copy_within(start..filled, 0);
            filled -= start;
            start = 0;
        }
        self.files.push(file);
        Ok(())
    }

    /// Hand the run to `out` in parts and check it.
    fn copy(
        &self,
        (len, piece, back, crc): (u32, Piece, i32, u32),
        buffer: &mut [u8],
        mut out: impl FnMut(&[u8]) -> io::Result<()>,
    ) -> io::Result<()> {
        let missing = || invalid("this app lacks a part of the update");
        let (file, at) = self
            .pieces
            .get(&piece)
            .copied()
            .flatten()
            .ok_or_else(missing)?;
        let mut file = &self.files[file];
        file.seek(SeekFrom::Start(
            at.checked_add_signed(-i64::from(back))
                .ok_or_else(missing)?,
        ))?;
        let mut left = len as usize;
        let mut found = crc32fast::Hasher::new();
        while left > 0 {
            let part = left.min(buffer.len());
            let part = &mut buffer[..part];
            file.read_exact(part)?;
            found.update(part);
            out(part)?;
            left -= part.len();
        }
        if found.finalize() == crc {
            Ok(())
        } else {
            Err(missing())
        }
    }

    /// Whether this app has all runs. Reads them, but not the fresh data.
    fn check(&self, recipe: &Recipe) -> io::Result<()> {
        let mut buffer = vec![0; BUFFER];
        for step in &recipe.steps {
            if let Step::Copy {
                len,
                piece,
                back,
                crc,
            } = *step
            {
                self.copy((len, piece, back, crc), &mut buffer, |_| Ok(()))?;
            }
        }
        Ok(())
    }

    fn rebuild(&self, recipe: &Recipe, fresh: &[u8], out: &mut impl Write) -> io::Result<()> {
        let mut fresh = brotli_decompressor::Decompressor::new(fresh, 64 * 1024);
        let mut buffer = vec![0; BUFFER];
        for step in &recipe.steps {
            match *step {
                Step::Copy {
                    len,
                    piece,
                    back,
                    crc,
                } => {
                    self.copy((len, piece, back, crc), &mut buffer, |part| out.write_all(part))?;
                }
                Step::Fresh { len } => {
                    let mut left = len as usize;
                    while left > 0 {
                        let part = left.min(BUFFER);
                        fresh.read_exact(&mut buffer[..part])?;
                        out.write_all(&buffer[..part])?;
                        left -= part;
                    }
                }
            }
        }
        if fresh.read(&mut buffer[..1])? != 0 {
            return Err(invalid("more data than the recipe uses"));
        }
        out.flush()
    }

    /// Rebuild the package in the form that the release signed.
    fn package(&self, recipe: &Recipe, fresh: &[u8], out: &mut impl Write) -> io::Result<()> {
        if cfg!(target_os = "macos") {
            let mut archive = StoredGzip::new(out, recipe.size)?;
            self.rebuild(recipe, fresh, &mut archive)?;
            archive.finish()
        } else {
            self.rebuild(recipe, fresh, out)
        }
    }
}

/// Gzip without compression, byte for byte as `storedGzip` in small-update.mjs signs it.
struct StoredGzip<'a, W: Write> {
    out: &'a mut W,
    block: Vec<u8>,
    crc: crc32fast::Hasher,
    size: u32,
    left: u32,
}

impl<'a, W: Write> StoredGzip<'a, W> {
    const BLOCK: usize = 0xffff;

    fn new(out: &'a mut W, size: u32) -> io::Result<Self> {
        out.write_all(&[0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 255])?;
        let block = Vec::with_capacity(Self::BLOCK);
        Ok(Self {
            out,
            block,
            crc: crc32fast::Hasher::new(),
            size,
            left: size,
        })
    }

    fn finish(self) -> io::Result<()> {
        self.out.write_all(&self.crc.finalize().to_le_bytes())?;
        self.out.write_all(&self.size.to_le_bytes())?;
        self.out.flush()
    }
}

impl<W: Write> Write for StoredGzip<'_, W> {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        let data = &data[..data.len().min(Self::BLOCK - self.block.len())];
        self.crc.update(data);
        self.block.extend_from_slice(data);
        self.left -= data.len() as u32;
        if self.block.len() == Self::BLOCK || self.left == 0 {
            let len = self.block.len() as u16;
            self.out.write_all(&[u8::from(self.left == 0)])?;
            self.out.write_all(&len.to_le_bytes())?;
            self.out.write_all(&(!len).to_le_bytes())?;
            self.out.write_all(&self.block)?;
            self.block.clear();
        }
        Ok(data.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        self.out.flush()
    }
}

/// `…/MALFUTURE-macos-arm64.app.tar.gz` has its small update beside it.
fn small_update_url(package: &Url) -> Option<Url> {
    let path = PACKAGES.iter().find_map(|(suffix, kept)| {
        let name = package.path().strip_suffix(suffix)?;
        Some(format!("{name}{kept}{SMALL_SUFFIX}"))
    })?;
    let mut url = package.clone();
    url.set_path(&path);
    Some(url)
}

/// What the release compares: the contents of the app on a Mac, and the program on Windows
/// and Linux. Someone who plays from an AppImage has only that file.
#[cfg_attr(not(target_os = "linux"), allow(unused_variables))]
fn installed_app(app: &AppHandle) -> io::Result<PathBuf> {
    #[cfg(target_os = "linux")]
    return match tauri::Manager::env(app).appimage {
        Some(path) => Ok(PathBuf::from(path)),
        None => std::env::current_exe(),
    };

    #[cfg(windows)]
    return std::env::current_exe();

    #[cfg(target_os = "macos")]
    return std::env::current_exe()?
        .ancestors()
        .nth(2)
        .filter(|dir| dir.ends_with("Contents"))
        .map(Path::to_path_buf)
        .ok_or_else(|| invalid("not running from an app bundle"));
}

struct Download<'a, P: FnMut(usize, Option<u64>)> {
    response: reqwest::Response,
    data: Vec<u8>,
    total: Option<u64>,
    on_chunk: &'a mut P,
}

impl<P: FnMut(usize, Option<u64>)> Download<'_, P> {
    /// Read until `len` bytes are here, or to the end. Returns whether they are.
    async fn fill(&mut self, len: usize) -> Result<bool, BoxError> {
        while self.data.len() < len {
            let Some(chunk) = self.response.chunk().await? else {
                return Ok(false);
            };
            if self.data.len() + chunk.len() > MAX_SMALL_UPDATE {
                return Err(invalid("small update is too large").into());
            }
            self.data.try_reserve(chunk.len())?;
            self.data.extend_from_slice(&chunk);
            (self.on_chunk)(chunk.len(), self.total);
        }
        Ok(true)
    }
}

pub async fn install<P: FnMut(usize, Option<u64>)>(
    app: &AppHandle,
    update: &Update,
    mut on_chunk: P,
    on_download_finish: impl FnOnce(),
) -> Result<(), Failure> {
    let path = installed_app(app)?;
    let url = small_update_url(&update.download_url)
        .ok_or_else(|| invalid("the package has another name"))?;
    let response = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(15))
        .build()?
        .get(url)
        .send()
        .await?
        .error_for_status()?;
    let total = response.content_length();
    let mut download = Download {
        response,
        data: Vec::new(),
        total,
        on_chunk: &mut on_chunk,
    };

    if !download.fill(12).await? || &download.data[..8] != MAGIC {
        return Err(invalid("not a small update").into());
    }
    let head_end = 12 + take_u32(&mut &download.data[8..12])? as usize;
    if head_end > MAX_SMALL_UPDATE || !download.fill(head_end).await? {
        return Err(invalid("small update is cut short").into());
    }
    let recipe = Recipe::parse(&download.data[12..head_end])?;

    // Look for the runs before downloading the rest, which may be of no use here.
    let (installed, recipe) = tauri::async_runtime::spawn_blocking(move || {
        let installed = Installed::read(&path)?;
        installed.check(&recipe)?;
        Ok::<_, io::Error>((installed, recipe))
    })
    .await??;
    download.fill(usize::MAX).await?;
    let data = download.data;
    on_download_finish();

    // The same release, but only a signature that names its version is accepted.
    let mut rebuilt = app
        .updater()?
        .restore_update(update.raw_json.clone())?
        .ok_or_else(|| invalid("the release is no longer an update"))?;
    rebuilt.signature = recipe.signature.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        // Nothing else can open this file, and the system removes it with its last user.
        let mut file = tempfile::tempfile()?;
        let mut out = BufWriter::with_capacity(1024 * 1024, &mut file);
        installed.package(&recipe, &data[head_end..], &mut out)?;
        drop(out);
        drop((installed, data));
        // SAFETY: only this function can reach the file, and it does not write to it again.
        let package = unsafe { memmap2::Mmap::map(&file)? };
        Ok::<_, BoxError>(install_package(&rebuilt, &package))
    })
    .await??;
    result.map_err(after_install)
}

/// Check the signature of a package and install it.
pub fn install_package(
    update: &Update,
    package: &[u8],
) -> Result<(), tauri_plugin_updater::Error> {
    #[cfg(target_os = "linux")]
    if update.download_url.path().ends_with(".rpm") {
        update.verify(package)?;
        return crate::rpm::install(package);
    }
    update.install(package)
}

fn after_install(error: tauri_plugin_updater::Error) -> Failure {
    use io::ErrorKind::{NotFound, PermissionDenied};
    use tauri_plugin_updater::Error;
    match error {
        Error::PreviousAppNotRestored(_) | Error::TempDirNotOnSameMountPoint => {}
        // A .deb or .rpm: the prompt was cancelled, or dpkg or rpm failed.
        Error::AuthenticationFailed | Error::PackageInstallFailed => {}
        // `NotFound` is a system without sudo.
        Error::Io(ref io) if matches!(io.kind(), PermissionDenied | NotFound) => {}
        _ => return Failure::UseFullPackage(error.into()),
    }
    Failure::Stop(error)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Written by tools/release/small-update.mjs. Its test makes the same data and knows the digest.
    const FIXTURE: &[u8] = include_bytes!("../tests/small-update.bin");
    const DIGEST: &str = "eb69e26b4171bde8b36646e101a10a8062beb431ff1cdbd31a539bc453167598";

    /// 32 bytes per number that do not compress, like media.
    fn noise(range: std::ops::Range<u32>) -> Vec<u8> {
        range
            .flat_map(|i| Sha256::digest(i.to_le_bytes()))
            .collect()
    }

    fn installed(files: &[Vec<u8>]) -> Installed {
        let dir = tempfile::tempdir().unwrap();
        for (i, data) in files.iter().enumerate() {
            let sub = dir.path().join(i.to_string());
            std::fs::create_dir(&sub).unwrap();
            std::fs::write(sub.join("file"), data).unwrap();
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink("/", dir.path().join("link")).unwrap();
        Installed::read(dir.path()).unwrap()
    }

    fn rebuild(installed: &Installed, update: &[u8]) -> io::Result<Vec<u8>> {
        let head_end = 12 + take_u32(&mut &update[8..12])? as usize;
        let head = update.get(12..head_end).ok_or_else(|| invalid("cut"))?;
        let recipe = Recipe::parse(head)?;
        let mut out = Vec::new();
        installed.rebuild(&recipe, &update[head_end..], &mut out)?;
        Ok(out)
    }

    /// The digest of the package in the form that a Mac installs.
    fn digest(package: &[u8]) -> String {
        let mut archive = Vec::new();
        let mut out = StoredGzip::new(&mut archive, package.len() as u32).unwrap();
        out.write_all(package).unwrap();
        out.finish().unwrap();
        Sha256::digest(archive)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect()
    }

    fn fixture() -> (Recipe, &'static [u8]) {
        let head_end = 12 + take_u32(&mut &FIXTURE[8..12]).unwrap() as usize;
        (
            Recipe::parse(&FIXTURE[12..head_end]).unwrap(),
            &FIXTURE[head_end..],
        )
    }

    #[test]
    fn rebuilds_the_package_the_release_signed() {
        assert_eq!(&FIXTURE[..8], MAGIC);
        assert_eq!(fixture().0.signature, "test signature");
        let app = installed(&[noise(0..12_000), noise(20_000..21_000)]);
        assert_eq!(digest(&rebuild(&app, FIXTURE).unwrap()), DIGEST);
        // An older release, with the same media in another order between other files.
        let mut mixed = noise(50_000..51_000);
        mixed.extend(noise(20_000..21_000));
        mixed.extend(noise(60_000..60_100));
        mixed.extend(noise(0..12_000));
        mixed.extend(noise(70_000..70_001));
        assert_eq!(
            digest(&rebuild(&installed(&[mixed]), FIXTURE).unwrap()),
            DIGEST
        );
    }

    #[test]
    fn rebuilds_an_msi_from_the_program_that_it_installed() {
        let update = include_bytes!("../tests/small-update-msi.bin");
        let head_end = 12 + take_u32(&mut &update[8..12]).unwrap() as usize;
        let recipe = Recipe::parse(&update[12..head_end]).unwrap();
        let after = |step: &Step| matches!(step, Step::Copy { back, .. } if *back < 0);
        assert!(recipe.steps.iter().any(after));
        let app = installed(&[noise(0..12_000), noise(20_000..21_000)]);
        app.check(&recipe).unwrap();
        let hex: String = Sha256::digest(rebuild(&app, update).unwrap())
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        assert_eq!(
            hex,
            "de61a8e1757d1eb60bdc6e7c476da6ab543256f22b327b97ee4c34ad757d48d7"
        );
    }

    #[test]
    fn one_file_is_enough_and_the_package_has_the_form_of_this_system() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("game");
        let mut data = noise(0..12_000);
        data.extend(noise(20_000..21_000));
        std::fs::write(&path, data).unwrap();
        let app = Installed::read(&path).unwrap();
        let plain = rebuild(&app, FIXTURE).unwrap();
        assert_eq!(digest(&plain), DIGEST);
        let (recipe, fresh) = fixture();
        let mut package = Vec::new();
        app.package(&recipe, fresh, &mut package).unwrap();
        let archive = package.starts_with(&[0x1f, 0x8b]);
        assert_eq!(archive, cfg!(target_os = "macos"));
        assert_eq!(package == plain, !archive);
        assert!(Installed::read(&dir.path().join("none")).is_err());
    }

    #[test]
    fn finds_pieces_in_large_files_wherever_reads_end() {
        let data = noise(0..120_000);
        assert!(data.len() > 3 * BUFFER);
        let app = installed(&[data.clone(), vec![0; 700_000]]);
        let (mut at, mut count) = (0, 0);
        while at < data.len() {
            let piece = &data[at..at + piece_len(&data[at..])];
            let key = (piece.len() as u32, crc32fast::hash(piece));
            assert_eq!(app.pieces[&key].map(|(_, offset)| offset), Some(at as u64));
            at += piece.len();
            count += 1;
        }
        assert!(count > 500);
        // Ten equal pieces of zeros lead nowhere.
        assert_eq!(
            app.pieces.values().filter(|place| place.is_none()).count(),
            1
        );
    }

    #[test]
    fn an_app_that_lacks_a_run_is_noticed_before_the_download() {
        let (recipe, _) = fixture();
        let whole = [noise(0..12_000), noise(20_000..21_000)];
        installed(&whole).check(&recipe).unwrap();
        assert!(installed(&whole[..1]).check(&recipe).is_err());
        for at in [0, 5_000, 200_000, 383_000] {
            let mut changed = whole.clone();
            changed[0][at..at + 600].fill(7);
            let app = installed(&changed);
            assert!(app.check(&recipe).is_err(), "{at}");
            assert!(rebuild(&app, FIXTURE).is_err());
        }
    }

    #[test]
    fn damaged_files_fail_or_give_another_package_but_never_panic() {
        let app = installed(&[noise(0..12_000), noise(20_000..21_000)]);
        for at in 8..FIXTURE.len() {
            if at > 600 && at % 37 != 0 {
                continue;
            }
            let mut damaged = FIXTURE.to_vec();
            damaged[at] ^= 0x5a;
            if let Ok(package) = rebuild(&app, &damaged) {
                // The signature check refuses this one, or accepts the right one.
                assert!(package.len() < 64 * 1024 * 1024);
            }
            assert!(rebuild(&app, &FIXTURE[..at.max(12)]).is_err());
        }
    }

    #[test]
    fn a_full_disk_is_an_error() {
        struct Full(usize);
        impl Write for Full {
            fn write(&mut self, data: &[u8]) -> io::Result<usize> {
                self.0 = self
                    .0
                    .checked_sub(data.len())
                    .ok_or(io::ErrorKind::StorageFull)?;
                Ok(data.len())
            }
            fn flush(&mut self) -> io::Result<()> {
                Ok(())
            }
        }
        let app = installed(&[noise(0..12_000), noise(20_000..21_000)]);
        let (recipe, fresh) = fixture();
        let mut out = BufWriter::new(Full(300_000));
        let error = app.rebuild(&recipe, fresh, &mut out).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::StorageFull);
    }

    #[test]
    fn the_small_update_sits_beside_the_package() {
        let url = |s: &str| small_update_url(&Url::parse(s).unwrap()).map(String::from);
        assert_eq!(
            url("https://example.com/v2/MALFUTURE-macos-arm64.app.tar.gz").as_deref(),
            Some("https://example.com/v2/MALFUTURE-macos-arm64.small-update")
        );
        assert_eq!(
            url("https://example.com/MALFUTURE-windows-x64-setup.exe").as_deref(),
            Some("https://example.com/MALFUTURE-windows-x64.small-update")
        );
        assert_eq!(
            url("https://example.com/MALFUTURE-linux-x64.AppImage").as_deref(),
            Some("https://example.com/MALFUTURE-linux-x64.small-update")
        );
        for package in ["windows-x64.msi", "linux-x64.deb", "linux-x64.rpm"] {
            assert_eq!(
                url(&format!("https://example.com/MALFUTURE-{package}")),
                Some(format!(
                    "https://example.com/MALFUTURE-{package}.small-update"
                ))
            );
        }
        assert_eq!(url("https://example.com/MALFUTURE.dmg"), None);
    }

    #[test]
    fn only_a_refusal_or_a_lost_app_stops_the_full_download() {
        use tauri_plugin_updater::Error;
        let stops = |error| matches!(after_install(error), Failure::Stop(_));
        assert!(stops(Error::PreviousAppNotRestored(PathBuf::new())));
        assert!(stops(Error::TempDirNotOnSameMountPoint));
        assert!(stops(Error::Io(io::ErrorKind::PermissionDenied.into())));
        assert!(stops(Error::Io(io::ErrorKind::NotFound.into())));
        assert!(stops(Error::PackageInstallFailed));
        assert!(stops(Error::AuthenticationFailed));
        assert!(!stops(Error::Io(io::ErrorKind::StorageFull.into())));
        assert!(!stops(Error::MissingSignedVersion));
        assert!(!stops(Error::BinaryNotFoundInArchive));
    }
}
