// A small update rebuilds a signed package from files the player already has.
// Media keeps its bytes between releases but moves inside the executable, because the
// linker orders it anew each time. So the file describes the new package as runs of old
// data, each found by the length and CRC-32 of one piece inside it, and carries only the
// data that the previous release lacks. The app looks the runs up in its own files,
// whatever version it is, and checks the result against the updater key.
// src-tauri/src/small_update.rs reads this format. Both cut data at the same places.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, brotliDecompressSync, constants, crc32, gunzipSync } from 'node:zlib';
import { programs } from './appimage.mjs';
import { signPackage, verifyBundleSignature } from './signed-bundle.mjs';

const MAGIC = 'MFSMALL1';
const MIN_PIECE = 64;
const MAX_PIECE = 64 * 1024;
const CUT_BITS = 12;
const WINDOW = 32;
const COPY = 0x80000000;
// What follows a file can start with the same bytes in two releases by chance. A run gives
// up this much at its end, so that it suits older apps too: a little before the name of the
// next file, more where nothing marks the end.
const END_MARGIN = 16;
const OPEN_MARGIN = 256;
export const MAX_SMALL_UPDATE = 64 * 1024 * 1024;
// Compressing takes minutes per 100 MB, and scripts and media hardly shrink.
const MAX_FRESH = 2 * MAX_SMALL_UPDATE;

const GEAR = Uint32Array.from({ length: 256 }, (_, byte) =>
  createHash('sha256').update(Uint8Array.of(byte)).digest().readUInt32LE(0)
);

/** Cut where the last 32 bytes hash to a chosen value, so equal data gives equal pieces at any offset. */
export function* pieces(data) {
  for (let start = 0; start < data.length; ) {
    const limit = Math.min(start + MAX_PIECE, data.length);
    let end = Math.min(start + MIN_PIECE - WINDOW, limit);
    for (let hash = 0; end < limit; ) {
      hash = ((hash << 1) + GEAR[data[end++]]) | 0;
      if (end - start >= MIN_PIECE && hash >>> (32 - CUT_BITS) === 0) break;
    }
    yield data.subarray(start, end);
    start = end;
  }
}

const pieceKey = (piece) => piece.length * 2 ** 32 + crc32(piece);

/** Where each piece is. One that occurs twice could lead to the wrong place, so it is left out. */
function indexPieces(files) {
  const index = new Map();
  for (const file of files) {
    let at = 0;
    for (const piece of pieces(file)) {
      const key = pieceKey(piece);
      index.set(key, index.has(key) ? null : { file, at });
      at += piece.length;
    }
  }
  return index;
}

/** Gzip without compression. Compressed output depends on the library, this the app can rebuild exactly. */
export function storedGzip(tar) {
  const parts = [Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 255])];
  for (let start = 0; start < tar.length; start += 0xffff) {
    const block = tar.subarray(start, start + 0xffff);
    const head = Buffer.alloc(5);
    head[0] = start + block.length === tar.length ? 1 : 0;
    head.writeUInt16LE(block.length, 1);
    head.writeUInt16LE(block.length ^ 0xffff, 3);
    parts.push(head, block);
  }
  const tail = Buffer.alloc(8);
  tail.writeUInt32LE(crc32(tar), 0);
  tail.writeUInt32LE(tar.length, 4);
  return Buffer.concat([...parts, tail]);
}

/** The regular files of a tar archive. Names do not matter here. */
export function* tarFiles(tar) {
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0; ) {
    const size = parseInt(tar.toString('latin1', at + 124, at + 136), 8);
    if (!Number.isSafeInteger(size)) throw new Error('Unsupported tar entry');
    const type = tar[at + 156];
    if (type === 0 || type === 0x30) yield tar.subarray(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
  }
}

const u32 = (...values) => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => out.writeUInt32LE(value >>> 0, i * 4));
  return out;
};

// Tauri compiles the name of each embedded file in directly in front of its data. The last
// entry begins its list of script hashes. A run that crossed such a place would only suit
// apps in which the linker chose the same two neighbours.
const BOUNDARIES = [
  '/assets/',
  '/index.html',
  '/manifest.webmanifest',
  '/robots.txt',
  '/sitemap.xml',
  '/version.json',
  "'sha256-",
];
const SCRIPT = /\.(?:js|css|html|json)$/;

/**
 * Tauri embeds each file as a brotli stream, which marks its own end. The Linux linker keeps
 * names of 16 or 32 bytes elsewhere, so a file can follow another one without a name.
 */
function* streams(target, { name, data: start, end }) {
  let data = start;
  try {
    while (name && data < end) {
      const { buffer, engine } = brotliDecompressSync(target.subarray(data, end), { info: true });
      const size = engine.bytesWritten;
      yield { data, end: data + size, script: data === start ? SCRIPT.test(name) : size < buffer.length * 0.9 };
      data += size;
    }
  } catch {
    // Other data, up to the next name.
  }
  if (data < end) yield { data, end, script: data === start && SCRIPT.test(name) };
}

/**
 * The parts of a package that hold one embedded file each, without its name. An AppImage has
 * system libraries behind the game, which do not belong to its last file.
 */
function embeddedFiles(target) {
  const starts = programs(target).flatMap(({ start, end }) => [start, end]);
  for (const text of BOUNDARIES) {
    for (let at = target.indexOf(text); at >= 0; at = target.indexOf(text, at + 1)) starts.push(at);
  }
  starts.sort((a, b) => a - b);
  return [0, ...starts].flatMap((start, i) => {
    const end = starts[i] ?? target.length;
    const name = /^\/[\w@./-]+\.[a-z0-9]+/.exec(target.toString('latin1', start, Math.min(start + 256, end)))?.[0] ?? '';
    return [...streams(target, { name, data: start + name.length, end })];
  });
}

/**
 * Media stays the same for many releases, code for one or two at best. A run of code would
 * save little and would shut out every app older than the previous release. Scripts are
 * embedded compressed and show by their name, or without one by how much they shrank.
 * Machine code shows by the fact that it still compresses.
 */
const isMedia = ({ script }, run) =>
  !script &&
  brotliCompressSync(run, { params: { [constants.BROTLI_PARAM_QUALITY]: 1 } }).length > run.length * 0.98;

/** Runs of equal bytes, each inside one embedded file and grown from a piece that both releases have. */
function findRuns(oldFiles, target) {
  const index = indexPieces(oldFiles);
  const files = embeddedFiles(target);
  const runs = [];
  let at = 0;
  let current = 0;
  for (const piece of pieces(target)) {
    const pieceEnd = at + piece.length;
    while (files[current].end <= at) current++;
    const file = files[current];
    const last = runs.at(-1);
    // Cuts right behind the start of a file still depend on what the linker put before it.
    const inside = at >= file.data + WINDOW && pieceEnd <= file.end;
    const old = inside && index.get(pieceKey(piece));
    if (old && at < last?.end) {
      if (old.file === last.old && old.at - at === last.shift) last.marks.push({ piece, at });
    } else if (old && piece.equals(old.file.subarray(old.at, old.at + piece.length))) {
      const shift = old.at - at;
      const same = (i) => target[i] === old.file[i + shift];
      const floor = Math.max(file.data, last?.end ?? 0, -shift);
      const limit = Math.min(file.end, old.file.length - shift);
      let start = at;
      let end = pieceEnd;
      while (start > floor && same(start - 1)) start--;
      while (end < limit && same(end)) end++;
      runs.push({ old: old.file, shift, file, start, end, marks: [{ piece, at }] });
    }
    at = pieceEnd;
  }
  return runs.flatMap(({ file, start, end, marks }) => {
    if (!isMedia(file, target.subarray(start, end))) return [];
    if (start !== file.data) start += OPEN_MARGIN;
    end -= end === file.end ? END_MARGIN : OPEN_MARGIN;
    const inside = marks.filter((mark) => mark.at >= start && mark.at + mark.piece.length <= end);
    if (inside.length === 0) return [];
    const longest = inside.reduce((a, b) => (b.piece.length > a.piece.length ? b : a));
    return { ...longest, start, end };
  });
}

export function encodeSmallUpdate(oldFiles, target, signature) {
  const recipe = [u32(Buffer.byteLength(signature)), Buffer.from(signature), u32(target.length)];
  const fresh = [];
  let done = 0;
  const carry = (end) => {
    if (end === done) return;
    fresh.push(target.subarray(done, end));
    recipe.push(u32(end - done));
  };
  for (const { piece, at, start, end } of findRuns(oldFiles, target)) {
    carry(start);
    recipe.push(
      u32(COPY | (end - start), piece.length, crc32(piece), at - start, crc32(target.subarray(start, end)))
    );
    done = end;
  }
  carry(target.length);
  const amount = fresh.reduce((sum, data) => sum + data.length, 0);
  if (amount > MAX_FRESH) throw new Error('Too much changed: ' + amount + ' bytes');
  const pack = (data) =>
    brotliCompressSync(data, {
      params: { [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: data.length },
    });
  const head = pack(Buffer.concat(recipe));
  return Buffer.concat([Buffer.from(MAGIC), u32(head.length), head, pack(Buffer.concat(fresh))]);
}

/** Rebuild the package the way the app does. The release checks its own work with this before uploading. */
export function applySmallUpdate(oldFiles, update) {
  if (update.toString('latin1', 0, 8) !== MAGIC) throw new Error('Not a small update');
  const headEnd = 12 + update.readUInt32LE(8);
  const recipe = brotliDecompressSync(update.subarray(12, headEnd));
  const fresh = brotliDecompressSync(update.subarray(headEnd));
  const index = indexPieces(oldFiles);
  let at = 0;
  const next = () => recipe.readUInt32LE((at += 4) - 4);
  const signatureLength = next();
  const signature = recipe.toString('utf8', at, (at += signatureLength));
  const size = next();
  const parts = [];
  let used = 0;
  while (at < recipe.length) {
    const word = next();
    const length = word & ~COPY;
    if (word & COPY) {
      const old = index.get(next() * 2 ** 32 + next());
      const start = old && old.at - next();
      const run = old?.file.subarray(start, start + length);
      if (!run || crc32(run) !== next()) throw new Error('A part of the previous release is missing');
      parts.push(run);
    } else {
      parts.push(fresh.subarray(used, used + length));
      used += length;
    }
  }
  const target = Buffer.concat(parts);
  if (target.length !== size || used !== fresh.length) throw new Error('The rebuilt package has the wrong size');
  return { signature, target };
}

/** The app refuses a rebuilt package whose signature does not name the announced version. */
function signedVersion(signature) {
  const comment = Buffer.from(signature, 'base64').toString('utf8').split('\n')[2] ?? '';
  return /(?:^trusted comment: |\t)version:(\S+)/.exec(comment)?.[1];
}

/** The program that a Windows installer puts on the player's computer. The installer itself is not kept. */
function unpackSetup(path, folder) {
  execFileSync('7z', ['e', '-y', '-o' + folder, path, 'malfuture.exe'], { stdio: ['ignore', 'ignore', 'inherit'] });
  return readFileSync(join(folder, 'malfuture.exe'));
}

/**
 * What the app finds on the player's computer, what it rebuilds from that, and the signature
 * of the result. On Windows and Linux the result is the published package. A Mac package is
 * compressed, which the app cannot repeat exactly, so its uncompressed form is signed apart.
 */
async function readPackages({ oldPackage, newPackage, work, publicKey, sign, unpack }) {
  if (newPackage.endsWith('.app.tar.gz')) {
    const tar = gunzipSync(readFileSync(newPackage));
    const stored = join(work, basename(newPackage));
    writeFileSync(stored, storedGzip(tar));
    const signature = sign(stored);
    await verifyBundleSignature(stored, signature, publicKey);
    return { oldFiles: [...tarFiles(gunzipSync(readFileSync(oldPackage)))], target: tar, signature };
  }
  const signature = readFileSync(newPackage + '.sig', 'utf8').trim();
  await verifyBundleSignature(newPackage, signature, publicKey);
  const old = newPackage.endsWith('-setup.exe') ? unpack(oldPackage, work) : readFileSync(oldPackage);
  return { oldFiles: [old], target: readFileSync(newPackage), signature };
}

/** Write the small update from one package to the next, or throw and write nothing. */
export async function makeSmallUpdate({ output, version, unpack = unpackSetup, ...packages }) {
  const work = mkdtempSync(join(dirname(resolve(output)), '.small-update-'));
  try {
    const { oldFiles, target, signature } = await readPackages({ ...packages, work, unpack });
    if (signedVersion(signature) !== version) throw new Error('The signature does not name version ' + version);
    const update = encodeSmallUpdate(oldFiles, target, signature);
    if (update.length > MAX_SMALL_UPDATE) throw new Error('Too much changed: ' + update.length + ' bytes');
    const rebuilt = applySmallUpdate(oldFiles, update);
    if (rebuilt.signature !== signature || !rebuilt.target.equals(target)) throw new Error('The small update is wrong');
    const done = join(work, 'done');
    writeFileSync(done, update);
    renameSync(done, output);
    return update.length;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [oldPackage, newPackage, output] = process.argv.slice(2);
  const { version, plugins } = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
  const size = await makeSmallUpdate({
    oldPackage,
    newPackage,
    output,
    publicKey: plugins.updater.pubkey,
    version,
    sign: signPackage,
  });
  console.log('Small update: ' + size + ' bytes');
}
