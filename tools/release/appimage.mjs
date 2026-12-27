// The bundler compresses the whole AppImage, so one changed script gives new bytes for all
// media around it, and a small update would save nothing. This packs the same files again
// with the game program left as it is. That costs 3% in size, as its media is compressed
// already, and small-update.mjs finds that media in the next release.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { signedBundle, signPackage } from './signed-bundle.mjs';

const ELF = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);

/** An AppImage is a small program that mounts the file system right behind it. */
export function repackAppImage(path, run = (command, args) => execFileSync(command, args, { stdio: 'inherit' })) {
  const work = mkdtempSync(join(dirname(resolve(path)), '.appimage-'));
  try {
    const old = readFileSync(path);
    const [mounter] = programs(old);
    if (mounter?.start !== 0) throw new Error('Not an AppImage: ' + path);
    const [root, files, done] = ['root', 'files', 'done'].map((name) => join(work, name));
    run('unsquashfs', ['-no-progress', '-no-xattrs', '-offset', String(mounter.end), '-dest', root, path]);
    run('mksquashfs', [
      ...[root, files, '-noappend', '-root-owned', '-no-xattrs', '-no-progress', '-quiet'],
      ...['-comp', 'zstd', '-Xcompression-level', '19', '-b', '128K'],
      ...['-action', 'uncompressed@name(malfuture)'],
    ]);
    writeFileSync(done, Buffer.concat([old.subarray(0, mounter.end), readFileSync(files)]), { mode: 0o755 });
    renameSync(done, path);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** The 64-bit programs that lie uncompressed in `data`, each up to the end of its section table. */
export function programs(data) {
  const found = [];
  for (let start = data.indexOf(ELF); start >= 0 && start + 64 <= data.length; start = data.indexOf(ELF, start + 1)) {
    const table = Number(data.readBigUInt64LE(start + 40));
    const end = start + table + data.readUInt16LE(start + 58) * data.readUInt16LE(start + 60);
    if (end <= data.length) found.push({ start, end });
  }
  return found;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const folder = process.argv[2];
  const files = readdirSync(folder, { recursive: true }).map((file) => join(folder, file));
  const path = signedBundle(files, '.AppImage');
  repackAppImage(path);
  signPackage(path);
  console.log('Repacked ' + path);
}
