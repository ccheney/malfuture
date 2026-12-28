// A small update rebuilds a signed package from files the player already has.
// Media keeps its bytes between releases but moves inside the executable, because the
// linker orders it anew each time. So the file describes the new package as runs of old
// data, each found by the length and CRC-32 of one piece inside it, and carries only the
// data that the previous release lacks. The app looks the runs up in its own files,
// whatever version it is, and checks the result against the updater key.
// src-tauri/src/small_update.rs reads this format. Both cut data at the same places.
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompressSync, brotliDecompressSync, constants, crc32, gunzipSync } from 'node:zlib';
import { programs } from './appimage.mjs';
import { platforms, smallUpdateName } from './desktop.mjs';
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
// An .msi interrupts the program every 32 KB with a header, and every 4 MB with a table.
const MSI = Buffer.from([0xd0, 0xcf, 0x11, 0xe0]);
const MSI_GAPS = [8, 4096];
const MIN_PART = 32;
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

/**
 * The bytes around an equal piece that are equal too, from `floor` to `limit`. This goes on
 * behind what an .msi puts in between, so that parts without a piece of their own are found.
 */
function grow(target, old, { start, end, shift }, floor, limit, gaps) {
  const back = (at, shift) => {
    while (at > floor && at + shift > 0 && target[at - 1] === old[at - 1 + shift]) at--;
    return at;
  };
  const ahead = (at, shift) => {
    while (at < limit && at + shift < old.length && target[at] === old[at + shift]) at++;
    return at;
  };
  const parts = [{ start: back(start, shift), end: ahead(end, shift), shift }];
  const long = (part) => part.end - part.start >= MIN_PART;
  const before = ({ start, shift }) =>
    gaps.map((gap) => ({ start: back(start - gap, shift + gap), end: start - gap, shift: shift + gap })).find(long);
  const behind = ({ end, shift }) =>
    gaps.map((gap) => ({ start: end + gap, end: ahead(end + gap, shift - gap), shift: shift - gap })).find(long);
  for (let part = parts[0]; (part = before(part)); ) parts.unshift(part);
  for (let part = parts.at(-1); (part = behind(part)); ) parts.push(part);
  return parts;
}

/** Runs of equal bytes, each inside one embedded file and grown from a piece that both releases have. */
function findRuns(oldFiles, target) {
  const index = indexPieces(oldFiles);
  const files = embeddedFiles(target);
  const gaps = target.subarray(0, MSI.length).equals(MSI) ? MSI_GAPS : [];
  const runs = [];
  let at = 0;
  let current = 0;
  for (const piece of pieces(target)) {
    const pieceEnd = at + piece.length;
    while (files[current].end <= at) current++;
    const file = files[current];
    const last = runs.at(-1);
    const done = last?.parts.at(-1).end ?? 0;
    // Cuts right behind the start of a file still depend on what the linker put before it.
    const inside = at >= file.data + WINDOW && pieceEnd <= file.end;
    const old = inside && index.get(pieceKey(piece));
    if (old && at < done) {
      if (old.file === last.old && last.parts.some((part) => old.at - at === part.shift && at < part.end)) {
        last.marks.push({ piece, at, oldAt: old.at });
      }
    } else if (old && piece.equals(old.file.subarray(old.at, old.at + piece.length))) {
      const found = { start: at, end: pieceEnd, shift: old.at - at };
      const parts = grow(target, old.file, found, Math.max(file.data, done), file.end, gaps);
      runs.push({ old: old.file, file, parts, marks: [{ piece, at, oldAt: old.at }] });
    }
    at = pieceEnd;
  }
  return runs.flatMap(({ file, parts, marks }) => {
    if (!isMedia(file, Buffer.concat(parts.map(({ start, end }) => target.subarray(start, end))))) return [];
    let start = parts[0].start;
    let end = parts.at(-1).end;
    if (start !== file.data) start += OPEN_MARGIN;
    end -= end === file.end ? END_MARGIN : OPEN_MARGIN;
    const inside = marks.filter((mark) => mark.at >= start && mark.at + mark.piece.length <= end);
    if (inside.length === 0) return [];
    const { piece, oldAt } = inside.reduce((a, b) => (b.piece.length > a.piece.length ? b : a));
    return parts
      .map((part) => ({ start: Math.max(part.start, start), end: Math.min(part.end, end), shift: part.shift }))
      .filter((part) => part.end > part.start)
      .map((part) => ({ piece, start: part.start, end: part.end, back: oldAt - part.start - part.shift }));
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
  for (const { piece, start, end, back } of findRuns(oldFiles, target)) {
    carry(start);
    recipe.push(u32(COPY | (end - start), piece.length, crc32(piece), back, crc32(target.subarray(start, end))));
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
      const start = old && old.at - (next() | 0);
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

/** The game inside an AppImage. A .deb or .rpm installs only this program, without the libraries around it. */
function gameProgram(appImage) {
  const { start, end } = programs(appImage).reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a));
  return appImage.subarray(start, end);
}

/**
 * What the app finds on the player's computer, what it rebuilds from that, and the signature
 * of the result. On Windows and Linux the result is the published package. A Mac package is
 * compressed, which the app cannot repeat exactly, so its uncompressed form is signed apart.
 * All packages of a system hold the same media, so one old package stands for the others.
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
  const old = oldPackage.endsWith('-setup.exe') ? unpack(oldPackage, work) : readFileSync(oldPackage);
  const oldFiles = [/\.(?:deb|rpm)$/.test(newPackage) ? gameProgram(old) : old];
  return { oldFiles, target: readFileSync(newPackage), signature };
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
  const [platform, oldPackage, folder, suffix] = process.argv.slice(2);
  const run = (suffix) => promisify(execFile)(process.execPath, [...process.argv.slice(1), suffix]);
  if (suffix) {
    const { version, plugins } = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
    const newPackage = join(folder, 'MALFUTURE-' + platform + suffix);
    const output = join(folder, smallUpdateName(platform, suffix));
    const publicKey = plugins.updater.pubkey;
    const size = await makeSmallUpdate({ oldPackage, newPackage, output, publicKey, version, sign: signPackage });
    console.log(basename(output) + ': ' + size + ' bytes');
  } else {
    // Each takes a minute or two on one core. One that fails does not keep the others back.
    for (const { value, reason } of await Promise.allSettled(Object.values(platforms[platform].updates).map(run))) {
      console.log((value ?? reason).stdout + (value ?? reason).stderr);
      if (reason) process.exitCode = 1;
    }
  }
}
