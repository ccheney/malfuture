#!/usr/bin/env node
// Measure durations, EBU R128 integrated loudness (LUFS), LRA, true peak (dBTP),
// RMS mean volume, and stream integrity for all campaign audition MP3s (#328).
// Usage:
//   node tools/measure-campaign-audio.mjs          # verify files and loudness budgets
//   node tools/measure-campaign-audio.mjs --write  # write measurements.json and verify
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const AUDITION_DIR = join(ROOT, 'docs/campaign/audio-auditions');
const PROVENANCE_PATH = join(AUDITION_DIR, 'provenance.json');
const MEASUREMENTS_PATH = join(AUDITION_DIR, 'measurements.json');

const BUDGETS = {
  faction_2note_chime: { minDur: 4.0, maxDur: 8.5, minLufs: -21.0, maxLufs: -14.0, maxTruePeak: -0.5 },
  fracture_3note_chime: { minDur: 5.5, maxDur: 9.0, minLufs: -20.0, maxLufs: -13.5, maxTruePeak: -0.5 },
  scored_street_audition: { minDur: 20.0, maxDur: 35.0, minLufs: -18.5, maxLufs: -13.5, maxTruePeak: -0.5 },
};

function runTool(bin, args) {
  const res = spawnSync(bin, args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`${bin} exited with ${res.status}: ${res.stderr.trim()}`);
  }
  return { stdout: res.stdout, stderr: res.stderr };
}

function probeStream(absPath) {
  const { stdout } = runTool('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration,size,bit_rate:stream=codec_name,sample_rate,channels',
    '-of',
    'json',
    absPath,
  ]);
  const parsed = JSON.parse(stdout);
  const audioStream = (parsed.streams || []).find((s) => s.codec_name === 'mp3');
  assert.ok(audioStream, `No MP3 audio stream found in ${absPath}`);
  assert.equal(parsed.streams.length, 1, `Expected audio-only MP3 without attached cover streams in ${absPath}`);
  return {
    codec: audioStream.codec_name,
    sampleRateHz: Number(audioStream.sample_rate),
    channels: Number(audioStream.channels),
    durationSec: Number(Number(parsed.format.duration).toFixed(2)),
    sizeBytes: Number(parsed.format.size),
    bitRateKbps: Math.round(Number(parsed.format.bit_rate) / 1000),
  };
}

function extractMetric(text, re, label, absPath) {
  const matches = [...text.matchAll(re)];
  assert.ok(matches.length > 0, `Could not parse ${label} from ffmpeg output for ${absPath}`);
  return Number(matches[matches.length - 1][1]);
}

function measureAudio(absPath) {
  const { stderr } = runTool('ffmpeg', [
    '-nostats',
    '-i',
    absPath,
    '-filter_complex',
    'ebur128=peak=true,volumedetect',
    '-f',
    'null',
    '-',
  ]);
  const integratedLufs = extractMetric(stderr, /^\s*I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/gm, 'integrated LUFS', absPath);
  const loudnessRangeLu = extractMetric(stderr, /^\s*LRA:\s*(-?\d+(?:\.\d+)?)\s*LU/gm, 'LRA', absPath);
  const truePeakDbfs = extractMetric(stderr, /^\s*Peak:\s*(-?\d+(?:\.\d+)?)\s*dBFS/gm, 'true peak', absPath);
  const meanVolumeDbfs = extractMetric(stderr, /mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/gm, 'mean RMS volume', absPath);
  return { integratedLufs, loudnessRangeLu, truePeakDbfs, meanVolumeDbfs };
}

function main() {
  const shouldWrite = process.argv.includes('--write');
  assert.ok(existsSync(PROVENANCE_PATH), `Missing provenance manifest: ${PROVENANCE_PATH}`);
  const provenance = JSON.parse(readFileSync(PROVENANCE_PATH, 'utf8'));
  const files = provenance.auditionFiles || [];
  assert.ok(files.length >= 7, `Expected at least 7 audition files in provenance.json, found ${files.length}`);

  const rows = [];
  for (const entry of files) {
    const absPath = join(ROOT, entry.path);
    assert.ok(existsSync(absPath), `Missing audition file: ${entry.path}`);
    assert.ok(statSync(absPath).size > 8192, `Audition file unexpectedly small: ${entry.path}`);

    const stream = probeStream(absPath);
    const loudness = measureAudio(absPath);
    const budget = BUDGETS[entry.role];
    assert.ok(budget, `Unknown audition role "${entry.role}" for ${entry.id}`);

    assert.equal(stream.sampleRateHz, 44100, `${entry.id}: expected 44100 Hz`);
    assert.equal(stream.channels, 2, `${entry.id}: expected stereo (2 channels)`);
    assert.ok(
      stream.durationSec >= budget.minDur && stream.durationSec <= budget.maxDur,
      `${entry.id}: duration ${stream.durationSec}s outside [${budget.minDur}, ${budget.maxDur}]s`
    );
    assert.ok(
      loudness.integratedLufs >= budget.minLufs && loudness.integratedLufs <= budget.maxLufs,
      `${entry.id}: integrated loudness ${loudness.integratedLufs} LUFS outside [${budget.minLufs}, ${budget.maxLufs}] LUFS`
    );
    assert.ok(
      loudness.truePeakDbfs <= budget.maxTruePeak,
      `${entry.id}: true peak ${loudness.truePeakDbfs} dBFS exceeds ${budget.maxTruePeak} dBFS ceiling`
    );

    rows.push({
      id: entry.id,
      path: entry.path,
      role: entry.role,
      command: entry.command,
      noteCount: entry.noteCount,
      unlockGate: entry.unlockGate,
      ...stream,
      ...loudness,
    });
  }

  console.table(
    rows.map((r) => ({
      id: r.id,
      notes: r.noteCount,
      gate: r.unlockGate,
      durS: r.durationSec,
      lufs: r.integratedLufs,
      lra: r.loudnessRangeLu,
      peakDb: r.truePeakDbfs,
      rmsDb: r.meanVolumeDbfs,
      kbps: r.bitRateKbps,
    }))
  );

  if (shouldWrite) {
    const payload = {
      schemaVersion: 1,
      issue: '#328',
      measuredWith: 'ffprobe + ffmpeg ebur128=peak=true,volumedetect',
      budgets: BUDGETS,
      files: rows,
    };
    writeFileSync(MEASUREMENTS_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    console.log(`Wrote ${MEASUREMENTS_PATH}`);
  } else if (existsSync(MEASUREMENTS_PATH)) {
    const recorded = JSON.parse(readFileSync(MEASUREMENTS_PATH, 'utf8'));
    assert.equal(recorded.files.length, rows.length, 'measurements.json entry count out of date (re-run with --write)');
    for (let i = 0; i < rows.length; i++) {
      assert.equal(recorded.files[i].id, rows[i].id, `measurements.json mismatch at index ${i}`);
      assert.equal(recorded.files[i].integratedLufs, rows[i].integratedLufs, `${rows[i].id}: LUFS drift vs measurements.json`);
      assert.equal(recorded.files[i].truePeakDbfs, rows[i].truePeakDbfs, `${rows[i].id}: peak drift vs measurements.json`);
    }
  }
  console.log(`Verified ${rows.length} campaign audition files cleanly.`);
}

main();
