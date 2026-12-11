#!/usr/bin/env bun
/**
 * Splits a batched ElevenLabs `creative_get_flow_run_status` response into individual
 * 64 kbps 44.1 kHz mono MP3 voice clips using exact character/word alignment timestamps
 * from `media[0].words` (with automatic pause-gap fallback if a line has minor text drift,
 * and automatic `ffmpeg silencedetect` fallback when `words` is omitted for CJK locales).
 *
 * Usage:
 *   bun tools/split-voice-batch.mjs <statusJsonPath> <manifestJsonPath> [mediaIndex]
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

function probeDurationSec(filePath) {
  const res = spawnSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
    { encoding: 'utf8' }
  );
  const val = Number((res.stdout || '').trim());
  return Number.isFinite(val) && val > 0 ? val : 0;
}

function detectSilences(filePath, noiseDb, minDur) {
  const res = spawnSync(
    'ffmpeg',
    ['-v', 'info', '-i', filePath, '-af', `silencedetect=noise=${noiseDb}dB:d=${minDur}`, '-f', 'null', '-'],
    { encoding: 'utf8' }
  );
  const stderr = res.stderr || '';
  const silences = [];
  let curStart = null;
  for (const line of stderr.split('\n')) {
    const sm = /silence_start:\s*([\d.]+)/.exec(line);
    if (sm) {
      curStart = Number(sm[1]);
      continue;
    }
    const em = /silence_end:\s*([\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/.exec(line);
    if (em && curStart !== null) {
      silences.push({ start: curStart, end: Number(em[1]), duration: Number(em[2]) });
      curStart = null;
    }
  }
  return silences;
}

function alignBySilenceDetect(entries, audioPath, totalDur) {
  const n = entries.length;
  const dur = totalDur > 0 ? totalDur : probeDurationSec(audioPath);
  if (n === 1) {
    return [{ entry: entries[0], start: 0, end: dur }];
  }
  const needed = n - 1;
  const charWeights = entries.map((e) => Math.max(4, normalizeToken(e.text).length));
  const totalWeight = charWeights.reduce((a, b) => a + b, 0);
  const expectedDurs = charWeights.map((w) => (dur * w) / totalWeight);

  const attempts = [
    [-35, 0.25, 1.35, 10.5],
    [-32, 0.16, 1.35, 10.5],
    [-28, 0.1, 1.3, 10.5],
    [-24, 0.06, 1.2, 11.0],
  ];

  // Use 1D DP to pick `n - 1` interior pauses maximizing pause duration while
  // matching expected character-proportional durations and enforcing [minSegDur, maxSegDur].
  let chosen = null;
  for (const [noiseDb, minSilenceDur, minSegDur, maxSegDur] of attempts) {
    const raw = detectSilences(audioPath, noiseDb, minSilenceDur);
    const interior = raw.filter((s) => s.start >= minSegDur * 0.75 && s.end <= dur - minSegDur * 0.75);
    if (interior.length < needed) continue;

    // Nodes: 0 = file start (end=0), 1..M = interior silences, M+1 = file end (start=dur)
    const M = interior.length;
    const NEG_INF = -1e9;
    // dp[k][j] = best score placing the k-th split (1..needed) at silence index j (0..M-1)
    const dp = Array.from({ length: needed + 1 }, () => new Float64Array(M).fill(NEG_INF));
    const prevIdx = Array.from({ length: needed + 1 }, () => new Int32Array(M).fill(-1));

    for (let j = 0; j < M; j++) {
      const segDur = interior[j].start;
      if (segDur < minSegDur || segDur > maxSegDur) continue;
      dp[1][j] = interior[j].duration * 2.0 - Math.abs(segDur - expectedDurs[0]) * 0.35;
    }

    for (let k = 2; k <= needed; k++) {
      for (let j = k - 1; j < M; j++) {
        let best = NEG_INF;
        let bestP = -1;
        for (let p = k - 2; p < j; p++) {
          if (dp[k - 1][p] <= NEG_INF / 2) continue;
          const segDur = interior[j].start - interior[p].end;
          if (segDur < minSegDur || segDur > maxSegDur) continue;
          const score = dp[k - 1][p] + interior[j].duration * 2.0 - Math.abs(segDur - expectedDurs[k - 1]) * 0.35;
          if (score > best) {
            best = score;
            bestP = p;
          }
        }
        dp[k][j] = best;
        prevIdx[k][j] = bestP;
      }
    }

    let bestFinal = NEG_INF;
    let lastJ = -1;
    for (let j = needed - 1; j < M; j++) {
      if (dp[needed][j] <= NEG_INF / 2) continue;
      const tailDur = dur - interior[j].end;
      if (tailDur < minSegDur || tailDur > maxSegDur) continue;
      const score = dp[needed][j] - Math.abs(tailDur - expectedDurs[n - 1]) * 0.35;
      if (score > bestFinal) {
        bestFinal = score;
        lastJ = j;
      }
    }

    if (lastJ >= 0) {
      const idxs = new Array(needed);
      let cur = lastJ;
      for (let k = needed; k >= 1; k--) {
        idxs[k - 1] = cur;
        cur = prevIdx[k][cur];
      }
      chosen = idxs.map((idx) => interior[idx]);
      break;
    }
  }

  if (!chosen || chosen.length < needed) {
    throw new Error(`silencedetect DP could not find ${needed} spaced interior pauses in ${audioPath}`);
  }
  const spans = [];
  for (let i = 0; i < n; i++) {
    const start = i === 0 ? 0 : chosen[i - 1].end;
    const end = i < needed ? chosen[i].start : dur;
    spans.push({
      entry: entries[i],
      start,
      end: Math.max(start + 0.35, end),
    });
  }
  return spans;
}

const [statusPath, manifestPath, mediaIndexArg] = process.argv.slice(2);
if (!statusPath || !manifestPath) {
  console.error('Usage: bun tools/split-voice-batch.mjs <statusJsonPath> <manifestJsonPath> [mediaIndex]');
  process.exit(1);
}

const status = JSON.parse(readFileSync(resolve(statusPath), 'utf8'));
const manifest = JSON.parse(readFileSync(resolve(manifestPath), 'utf8'));
const mediaIdx = mediaIndexArg !== undefined ? Number(mediaIndexArg) : 0;
const media = status.media?.[mediaIdx];
if (!media?.url) {
  console.error(`Status JSON missing media[${mediaIdx}].url`);
  process.exit(1);
}

const tmpSrc = join(tmpdir(), `mf_voice_batch_${Date.now()}_${Math.random().toString(36).slice(2)}.mp3`);
const dl = spawnSync('curl', ['-fsSL', media.url, '-o', tmpSrc], { stdio: 'inherit' });
if (dl.status !== 0) {
  console.error('Failed to download batch audio');
  process.exit(1);
}

try {
  const probedDur = probeDurationSec(tmpSrc);
  const totalDur = probedDur || Number(media.duration_secs || status.generations?.[mediaIdx]?.duration_secs || 0);
  const hasWords = Array.isArray(media.words) && media.words.length > 0;
  const spans = hasWords
    ? alignLinesToWords(manifest.entries, media.words)
    : alignBySilenceDetect(manifest.entries, tmpSrc, totalDur);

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
    // Trim inside the filter graph (`atrim` -> `asetpts=PTS-STARTPTS` -> `afade`) so PTS always
    // resets to 0 before fading; output `-ss` after `-i` runs AFTER `-af` and silences clips!
    const baseFilter = [
      `atrim=start=${ss.toFixed(3)}:duration=${dur.toFixed(3)}`,
      'asetpts=PTS-STARTPTS',
      'afade=t=in:st=0:d=0.012',
      `afade=t=out:st=${fadeOutStart.toFixed(3)}:d=0.025`,
    ].join(',');
    const probeVol = spawnSync(
      'ffmpeg',
      ['-v', 'info', '-i', tmpSrc, '-af', `${baseFilter},volumedetect`, '-f', 'null', '-'],
      { encoding: 'utf8' }
    );
    const rawMaxMatch = /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(probeVol.stderr || '');
    const rawMeanMatch = /mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(probeVol.stderr || '');
    const rawMaxDb = rawMaxMatch ? Number(rawMaxMatch[1]) : -91;
    const rawMeanDb = rawMeanMatch ? Number(rawMeanMatch[1]) : -91;
    if (!Number.isFinite(rawMaxDb) || rawMaxDb < -45) {
      throw new Error(`Silent clip detected for ${cur.entry.outPath} (max_volume=${rawMaxDb} dB)`);
    }
    // Linearly lift quiet ElevenLabs voices toward English broadcast level (-20 dB mean)
    // while strictly capping peaks at -1.5 dB to avoid clipping or loudnorm pumping.
    let boostDb = 0;
    if (Number.isFinite(rawMeanDb) && rawMeanDb < -22.5) {
      boostDb = Math.max(0, Math.min(-20.0 - rawMeanDb, -1.5 - rawMaxDb, 18.0));
    }
    const afParts = [baseFilter];
    if (boostDb > 0.4) {
      afParts.push(`volume=${boostDb.toFixed(2)}dB`);
    }
    afParts.push('aresample=44100', 'aformat=sample_fmts=fltp:channel_layouts=mono');
    const af = afParts.join(',');
    const ff = spawnSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-i',
        tmpSrc,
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
    const vol = spawnSync('ffmpeg', ['-v', 'info', '-i', outAbs, '-af', 'volumedetect', '-f', 'null', '-'], {
      encoding: 'utf8',
    });
    const maxVolMatch = /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(vol.stderr || '');
    const maxVolDb = maxVolMatch ? Number(maxVolMatch[1]) : -91;
    if (!Number.isFinite(maxVolDb) || maxVolDb < -45) {
      throw new Error(`Silent clip detected after encode for ${cur.entry.outPath} (max_volume=${maxVolDb} dB)`);
    }
    const bytes = statSync(outAbs).size;
    console.log(
      `OK ${cur.entry.outPath} (${dur.toFixed(2)}s, ${bytes} B, peak ${maxVolDb.toFixed(1)} dB${boostDb > 0.4 ? `, +${boostDb.toFixed(1)}dB` : ''})`
    );
  }
} finally {
  try {
    unlinkSync(tmpSrc);
  } catch {}
}
