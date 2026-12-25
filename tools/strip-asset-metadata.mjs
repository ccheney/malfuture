#!/usr/bin/env node
/**
 * Removes descriptive and provenance metadata (ID3 tags, C2PA / Content Credentials, EXIF, XMP,
 * comments) from .mp3, .png, .jpg and .webp files, in place. Nothing is re-encoded.
 *
 * Kept, because they change what is heard or seen: the Xing/Info/LAME frame, ICC profiles,
 * colour, density, transparency and animation data, and EXIF that rotates the picture.
 *
 * Run it on new files before recording their size or hash in a provenance.json.
 *
 * It does not edit video. For an H.264 .mp4 without sound, let ffmpeg copy the picture data as it is:
 *   ffmpeg -i in.mp4 -c copy -map_metadata -1 -fflags +bitexact -flags:v +bitexact \
 *     -bsf:v filter_units=remove_types=6 -movflags +faststart out.mp4
 *
 * Usage:
 *   node tools/strip-asset-metadata.mjs <file or folder>...
 */

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const latin = (buf, start, end) => buf.toString('latin1', start, end);

/** EXIF data is worth keeping only when it says to rotate or mirror the picture. */
function rotates(exif) {
  const tiff = latin(exif, 0, 6) === 'Exif\0\0' ? exif.subarray(6) : exif;
  if (tiff.length < 10) return false;
  const little = latin(tiff, 0, 2) === 'II';
  const u16 = (o) => (little ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
  const ifd = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  if (ifd + 2 > tiff.length) return false;
  for (let i = 0, o = ifd + 2; i < u16(ifd) && o + 12 <= tiff.length; i++, o += 12) {
    if (u16(o) === 0x0112) return u16(o + 8) > 1;
  }
  return false;
}

function stripMp3(buf) {
  let start = 0;
  let end = buf.length;
  while (latin(buf, start, start + 3) === 'ID3') {
    const [a, b, c, d] = buf.subarray(start + 6, start + 10);
    const footer = buf[start + 5] & 0x10 ? 10 : 0;
    start += 10 + ((a << 21) | (b << 14) | (c << 7) | d) + footer;
  }
  if (end - start >= 128 && latin(buf, end - 128, end - 125) === 'TAG') end -= 128;
  // A cut that does not land on an MPEG frame means the tag size was misread: refuse rather than damage the file.
  if (start > 0 && (buf[start] !== 0xff || (buf[start + 1] & 0xe0) !== 0xe0)) {
    throw new Error('no MPEG frame directly after the ID3 tag');
  }
  return [buf.subarray(start, end)];
}

function stripPng(buf) {
  const keep = [buf.subarray(0, 8)];
  for (let o = 8; o < buf.length; ) {
    const end = o + 12 + buf.readUInt32BE(o);
    const type = latin(buf, o + 4, o + 8);
    const drop =
      ['tEXt', 'zTXt', 'iTXt', 'tIME', 'caBX'].includes(type) ||
      (type === 'eXIf' && !rotates(buf.subarray(o + 8, end - 4)));
    if (!drop) keep.push(buf.subarray(o, end));
    o = end;
  }
  return keep;
}

function stripJpeg(buf) {
  const keep = [buf.subarray(0, 2)];
  let o = 2;
  // Metadata segments all come before the first scan (0xda); everything from there on is picture data.
  while (buf[o] === 0xff && buf[o + 1] !== 0xda) {
    const marker = buf[o + 1];
    const end = o + 2 + buf.readUInt16BE(o + 2);
    // APP1 is EXIF or XMP, APP11 is C2PA, APP13 is Photoshop/IPTC, 0xfe is a comment.
    const drop = [0xeb, 0xed, 0xfe].includes(marker) || (marker === 0xe1 && !rotates(buf.subarray(o + 4, end)));
    if (!drop) keep.push(buf.subarray(o, end));
    o = end;
  }
  keep.push(buf.subarray(o));
  return keep;
}

function stripWebp(buf) {
  const keep = [];
  let flags = 0;
  for (let o = 12; o + 8 <= buf.length; ) {
    const size = buf.readUInt32LE(o + 4);
    const end = o + 8 + size + (size & 1);
    const type = latin(buf, o, o + 4);
    const drop =
      type === 'XMP ' || type === 'C2PA' || (type === 'EXIF' && !rotates(buf.subarray(o + 8, o + 8 + size)));
    if (!drop) keep.push(buf.subarray(o, end));
    else if (type === 'EXIF') flags |= 0x08;
    else if (type === 'XMP ') flags |= 0x04;
    o = end;
  }
  const header = Buffer.from(buf.subarray(0, 12));
  header.writeUInt32LE(4 + keep.reduce((n, chunk) => n + chunk.length, 0), 4);
  if (flags && latin(keep[0], 0, 4) === 'VP8X') {
    keep[0] = Buffer.from(keep[0]);
    keep[0][8] &= ~flags;
  }
  return [header, ...keep];
}

const STRIPPERS = { '.mp3': stripMp3, '.png': stripPng, '.jpg': stripJpeg, '.jpeg': stripJpeg, '.webp': stripWebp };

/** Returns the file's bytes without metadata. Formats this tool does not know come back unchanged. */
export function stripMetadata(bytes, name) {
  const strip = STRIPPERS[extname(name).toLowerCase()];
  return strip ? Buffer.concat(strip(bytes)) : bytes;
}

function* filesUnder(path) {
  if (!statSync(path).isDirectory()) yield path;
  else for (const name of readdirSync(path)) yield* filesUnder(join(path, name));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const paths = process.argv.slice(2);
  if (!paths.length) {
    console.error('Usage: node tools/strip-asset-metadata.mjs <file or folder>...');
    process.exit(1);
  }
  let files = 0;
  let removed = 0;
  for (const file of paths.flatMap((path) => [...filesUnder(path)])) {
    const before = readFileSync(file);
    let after;
    try {
      after = stripMetadata(before, file);
    } catch (error) {
      console.error(`${file}: ${error.message}`);
      process.exitCode = 1;
      continue;
    }
    if (after.length === before.length) continue;
    writeFileSync(file, after);
    files++;
    removed += before.length - after.length;
  }
  console.log(`Stripped ${files} files, ${(removed / 1e6).toFixed(2)} MB of metadata removed.`);
}
