#!/usr/bin/env bun
/**
 * Splits a batched ElevenLabs `creative_get_flow_run_status` response into individual
 * 64 kbps 44.1 kHz mono MP3 voice clips using exact character/word alignment timestamps
 * from `media[0].words` (with automatic pause-gap fallback if a line has minor text drift).
 *
 * Usage:
 *   bun tools/split-voice-batch.mjs <statusJsonPath> <manifestJsonPath>
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

function normalizeToken(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

function findLargestGaps(normWords, countNeeded) {
  const gaps = [];
  for (let i = 0; i + 1 < normWords.length; i++) {
    const gap = normWords[i + 1].start - normWords[i].end;
    gaps.push({ afterIdx: i, gap });
  }
  gaps.sort((a, b) => b.gap - a.gap);
  return gaps
    .slice(0, countNeeded)
    .map((g) => g.afterIdx)
    .sort((a, b) => a - b);
}

function alignByPauseGaps(entries, normWords) {
  const n = entries.length;
  if (n === 1) {
    return [{ entry: entries[0], start: normWords[0].start, end: normWords[normWords.length - 1].end }];
  }
  const splitAfter = findLargestGaps(normWords, n - 1);
  if (splitAfter.length < n - 1) {
    throw new Error(`Not enough words (${normWords.length}) to split into ${n} lines`);
  }
  const spans = [];
  let startIdx = 0;
  for (let i = 0; i < n; i++) {
    const endIdx = i < splitAfter.length ? splitAfter[i] : normWords.length - 1;
    const safeStart = Math.min(startIdx, normWords.length - 1);
    const safeEnd = Math.max(safeStart, Math.min(endIdx, normWords.length - 1));
    spans.push({
      entry: entries[i],
      start: normWords[safeStart].start,
      end: normWords[safeEnd].end,
    });
    startIdx = safeEnd + 1;
  }
  return spans;
}

function alignLinesToWords(entries, words) {
  const normWords = words
    .map((w, idx) => ({
      idx,
      norm: normalizeToken(w.text),
      start: Number(w.start),
      end: Number(w.end),
    }))
    .filter((w) => w.norm.length > 0);

  if (normWords.length === 0) {
    throw new Error('No non-empty words returned in status JSON');
  }

  let fullStr = '';
  const charToWord = [];
  for (let wi = 0; wi < normWords.length; wi++) {
    const t = normWords[wi].norm;
    for (let ci = 0; ci < t.length; ci++) {
      fullStr += t[ci];
      charToWord.push(wi);
    }
  }

  let cursor = 0;
  const spans = [];
  let exactFailed = false;

  for (const entry of entries) {
    const target = normalizeToken(entry.text);
    if (!target) {
      exactFailed = true;
      break;
    }
    let pos = fullStr.indexOf(target, cursor);
    let endChar = pos >= 0 ? pos + target.length - 1 : -1;

    if (pos < 0) {
      const headLen = Math.min(5, Math.max(2, Math.floor(target.length * 0.4)));
      const tailLen = Math.min(5, Math.max(2, Math.floor(target.length * 0.4)));
      const head = target.slice(0, headLen);
      const tail = target.slice(target.length - tailLen);
      const headPos = fullStr.indexOf(head, cursor);
      if (headPos < 0) {
        exactFailed = true;
        break;
      }
      const searchFrom = Math.max(headPos, headPos + Math.floor(target.length * 0.5));
      const tailPos = fullStr.indexOf(tail, searchFrom);
      pos = headPos;
      endChar =
        tailPos >= 0 && tailPos - headPos <= target.length + 12
          ? tailPos + tail.length - 1
          : Math.min(fullStr.length - 1, headPos + target.length - 1);
    }

    const firstWord = normWords[charToWord[pos]];
    const lastWord = normWords[charToWord[endChar]];
    spans.push({ entry, start: firstWord.start, end: lastWord.end });
    cursor = endChar + 1;
  }

  if (exactFailed || spans.length !== entries.length) {
    console.warn(`Exact text alignment fell back to largest pause-gap splitting (${entries.length} lines)`);
    return alignByPauseGaps(entries, normWords);
  }
  return spans;
}

const [statusPath, manifestPath] = process.argv.slice(2);
if (!statusPath || !manifestPath) {
  console.error('Usage: bun tools/split-voice-batch.mjs <statusJsonPath> <manifestJsonPath>');
  process.exit(1);
}

const status = JSON.parse(readFileSync(resolve(statusPath), 'utf8'));
const manifest = JSON.parse(readFileSync(resolve(manifestPath), 'utf8'));
const media = status.media?.[0];
if (!media?.url || !Array.isArray(media.words) || media.words.length === 0) {
  console.error('Status JSON missing media[0].url or media[0].words');
  process.exit(1);
}

const totalDur = Number(media.duration_secs || status.generations?.[0]?.duration_secs || 0);
const spans = alignLinesToWords(manifest.entries, media.words);

const tmpSrc = join(tmpdir(), `mf_voice_batch_${Date.now()}_${Math.random().toString(36).slice(2)}.mp3`);
const dl = spawnSync('curl', ['-fsSL', media.url, '-o', tmpSrc], { stdio: 'inherit' });
if (dl.status !== 0) {
  console.error('Failed to download batch audio');
  process.exit(1);
}

try {
  for (let i = 0; i < spans.length; i++) {
    const cur = spans[i];
    const prev = i > 0 ? spans[i - 1] : null;
    const next = i + 1 < spans.length ? spans[i + 1] : null;

    const padBefore = prev ? Math.min(0.06, Math.max(0, (cur.start - prev.end) * 0.45)) : Math.min(0.04, cur.start);
    const padAfter = next
      ? Math.min(0.12, Math.max(0, (next.start - cur.end) * 0.45))
      : Math.min(0.15, Math.max(0, totalDur - cur.end));

    const ss = Math.max(0, cur.start - padBefore);
    const to = Math.min(totalDur > 0 ? totalDur : cur.end + padAfter, cur.end + padAfter);
    const dur = Math.max(0.35, to - ss);

    const outAbs = resolve(cur.entry.outPath);
    mkdirSync(dirname(outAbs), { recursive: true });

    const fadeOutStart = Math.max(0, dur - 0.025);
    const af = `afade=t=in:st=0:d=0.012,afade=t=out:st=${fadeOutStart.toFixed(3)}:d=0.025`;
    const ff = spawnSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-i',
        tmpSrc,
        '-ss',
        ss.toFixed(3),
        '-t',
        dur.toFixed(3),
        '-af',
        af,
        '-ac',
        '1',
        '-ar',
        '44100',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '64k',
        outAbs,
      ],
      { stdio: 'inherit' }
    );
    if (ff.status !== 0) {
      throw new Error(`ffmpeg failed for ${cur.entry.outPath}`);
    }
    const bytes = statSync(outAbs).size;
    console.log(`OK ${cur.entry.outPath} (${dur.toFixed(2)}s, ${bytes} B)`);
  }
} finally {
  try {
    unlinkSync(tmpSrc);
  } catch {}
}
