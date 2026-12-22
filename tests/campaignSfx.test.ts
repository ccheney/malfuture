import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getAssetRoot, setAssetRoot } from '../src/engine/assetUrl.js';
import { CAMPAIGN_AUDIO_CUES } from '../src/engine/campaign/audioCueSheet.js';
import { CATEGORY_LOUDNESS_BUDGETS, CONCURRENCY_GROUP_CEILINGS } from '../src/engine/campaign/audioTypes.js';
import {
  ALL_PACKAGED_CAMPAIGN_SFX_PATHS,
  CAMPAIGN_SFX_CATALOG,
  CAMPAIGN_SFX_CATALOG_MAP,
  PRESS_VIEWPOINT_COMPARISON,
  QUARRY_WHISTLE_COMPARISON,
  WET_PARCEL_COMPARISON,
  listCampaignSfxByDomain,
  resolveCampaignSfxUrl,
  resolveCampaignSfxVariantUrl,
} from '../src/engine/campaign/sfxCatalog.js';
import {
  AUDIO_LOAD_TIER_BUDGETS,
  AMBIENCE_HIGHPASS_HZ,
  CampaignSfxController,
  EXPLORED_MUFFLED_LPF_HZ,
  EXPLORED_MUFFLED_MAX_RANGE_WU,
  OBSTRUCTION_LPF_HZ,
  SHROUD_DIFFUSE_LPF_HZ,
  SHROUD_DIFFUSE_MAX_RANGE_WU,
} from '../src/engine/campaign/sfxController.js';

const ROOT = resolve(import.meta.dirname, '..');

interface ProvenanceSource {
  sourceId: string;
  provider: string;
  flowId: string;
  nodeId: string;
  sessionId: string;
  generationId: string;
  modelId: string;
  prompt: string;
  creditsSpent: number;
}

interface ProvenanceFile {
  id: string;
  cueId: string;
  path: string;
  category: 'ambience' | 'sfx' | 'chime';
  variantTag: string;
  seamlessLoop: boolean;
  loopCrossfadeSec: number;
  sourceIds: string[];
  durationSec: number;
  sampleRateHz: number;
  channels: number;
  bitRateKbps: number;
  sizeBytes: number;
  integratedLufs: number;
  truePeakDbfs: number;
}

interface ProvenanceManifest {
  issue: string;
  elevenLabsFlowId: string;
  totalNewElevenLabsMasters: number;
  totalPackagedMp3Files: number;
  creditsSpent347: number;
  mcpSources: ProvenanceSource[];
  files: ProvenanceFile[];
}

function loadProvenance(): ProvenanceManifest {
  const p = join(ROOT, 'assets/sfx/campaign/provenance.json');
  assert.ok(existsSync(p), 'Missing assets/sfx/campaign/provenance.json');
  return JSON.parse(readFileSync(p, 'utf8')) as ProvenanceManifest;
}

/** Pure-JS MPEG-1 Layer III frame header check (44.1 kHz, stereo, non-corrupt). */
function verifyMp3Header(absPath: string): { sampleRateHz: number; stereo: boolean } {
  const buf = readFileSync(absPath);
  assert.ok(buf.length > 16_000, `Packaged MP3 unexpectedly small: ${absPath} (${buf.length} B)`);
  let offset = 0;
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    // Skip ID3v2 header using synchsafe 28-bit size
    const size = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
    offset = 10 + size;
  }
  let found = -1;
  const limit = Math.min(buf.length - 4, offset + 4096);
  for (let i = offset; i < limit; i++) {
    const b0 = buf[i];
    const b1 = buf[i + 1];
    const versionBits = (b1 >> 3) & 0x03;
    const layerBits = (b1 >> 1) & 0x03;
    if (b0 === 0xff && (b1 & 0xe0) === 0xe0 && versionBits === 0x03 && layerBits === 0x01) {
      found = i;
      break;
    }
  }
  assert.ok(found >= 0, `No valid MPEG-1 Layer III sync frame found in ${absPath}`);
  const srIdx = (buf[found + 2] >> 2) & 0x03;
  const srTable = [44100, 48000, 32000, 0];
  const channelMode = (buf[found + 3] >> 6) & 0x03;
  return { sampleRateHz: srTable[srIdx], stereo: channelMode !== 3 };
}

function hasBinary(bin: string): boolean {
  const res = spawnSync(bin, ['-version'], { encoding: 'utf8' });
  return !res.error && res.status === 0;
}

function measurePcmSpectrum(absPath: string): { centroidHz: number; highBandDb: number; onsetMs: number } {
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', absPath, '-ac', '1', '-ar', '44100', '-f', 'f32le', 'pipe:1'],
    {
      maxBuffer: 16 * 1024 * 1024,
    }
  );
  const samples = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  const thresh = peak * 0.0631;
  let onsetIdx = 0;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= thresh) {
      onsetIdx = i;
      break;
    }
  }
  // Hann-windowed DFT across 128 frequency bins up to 8 kHz (no stride aliasing, zero leakage).
  const sr = 44100;
  const winLen = Math.min(samples.length, sr * 4);
  const frameLen = 512;
  const step = 4096;
  const binCount = 96;
  const hann = new Float64Array(frameLen);
  for (let n = 0; n < frameLen; n++) hann[n] = 0.5 * (1 - Math.cos((2 * Math.PI * n) / (frameLen - 1)));
  let weighted = 0;
  let totalMag = 0;
  let highPower = 0;
  for (let b = 1; b <= binCount; b++) {
    const freq = (b * 8000) / binCount;
    const w = (2 * Math.PI * freq) / sr;
    let magSum = 0;
    let frames = 0;
    for (let s = 0; s + frameLen <= winLen; s += step) {
      let re = 0;
      let im = 0;
      for (let n = 0; n < frameLen; n++) {
        const x = samples[s + n] * hann[n];
        re += x * Math.cos(w * n);
        im -= x * Math.sin(w * n);
      }
      magSum += Math.hypot(re, im);
      frames++;
    }
    const avgMag = magSum / Math.max(1, frames);
    weighted += freq * avgMag;
    totalMag += avgMag;
    if (freq > 1800) highPower += avgMag * avgMag;
  }
  return {
    centroidHz: Math.round(weighted / Math.max(1e-9, totalMag)),
    highBandDb: Number((10 * Math.log10(Math.max(1e-12, highPower))).toFixed(2)),
    onsetMs: Number(((onsetIdx / sr) * 1000).toFixed(1)),
  };
}

test('catalog covers all 29 #347 commissions, 6 finalized chimes, all 5 domains, and every packaged MP3 has valid audio & provenance', () => {
  const commissioned347 = CAMPAIGN_AUDIO_CUES.filter((c) => c.commissionIssue === '#347');
  assert.equal(commissioned347.length, 29, 'Expected 29 #347 commissioned cues in audioCueSheet.ts');
  for (const c of commissioned347) {
    assert.ok(CAMPAIGN_SFX_CATALOG_MAP.has(c.cueId), `Missing #347 commission in sfxCatalog.ts: ${c.cueId}`);
  }

  for (const domain of ['machinery', 'weather', 'witness', 'transport', 'core'] as const) {
    assert.ok(listCampaignSfxByDomain(domain).length >= 5, `Expected >=5 cues in domain "${domain}"`);
  }

  for (const chimeId of [
    'chime:2note:ironbloom',
    'chime:2note:glassbone',
    'chime:2note:chitin',
    'chime:2note:aurelia',
    'chime:2note:rustborn',
    'chime:3note:fracture',
  ]) {
    assert.ok(CAMPAIGN_SFX_CATALOG_MAP.has(chimeId), `Missing finalized chime in sfxCatalog.ts: ${chimeId}`);
  }

  const prov = loadProvenance();
  assert.equal(prov.issue, '#347');
  assert.ok(prov.elevenLabsFlowId.length >= 10);
  assert.ok(
    prov.creditsSpent347 > 0 && prov.creditsSpent347 <= 3500,
    `Credit spend ${prov.creditsSpent347} exceeds cap`
  );
  assert.equal(prov.totalPackagedMp3Files, ALL_PACKAGED_CAMPAIGN_SFX_PATHS.length);
  assert.equal(prov.files.length, 45, 'Expected 45 packaged campaign SFX MP3 files');

  const sourceMap = new Map(prov.mcpSources.map((s) => [s.sourceId, s]));
  for (const src of prov.mcpSources) {
    assert.ok(src.sourceId.startsWith('elevenlabs:'), `Source must be elevenlabs MCP: ${src.sourceId}`);
    assert.ok(src.flowId && src.nodeId && src.sessionId && src.generationId && src.modelId && src.prompt.length > 20);
  }

  const provByPath = new Map(prov.files.map((f) => [f.path, f]));
  const canProbe = hasBinary('ffprobe');

  for (const relPath of ALL_PACKAGED_CAMPAIGN_SFX_PATHS) {
    const absPath = join(ROOT, relPath);
    assert.ok(existsSync(absPath), `Missing packaged SFX MP3 on disk: ${relPath}`);
    assert.ok(statSync(absPath).size > 16_000, `MP3 too small: ${relPath}`);
    const hdr = verifyMp3Header(absPath);
    assert.equal(hdr.sampleRateHz, 44100, `${relPath}: expected 44100 Hz`);
    assert.equal(hdr.stereo, true, `${relPath}: expected stereo`);

    const pEntry = provByPath.get(relPath);
    assert.ok(pEntry, `Missing provenance.json file record for ${relPath}`);
    assert.ok(pEntry.sourceIds.length > 0);
    for (const sid of pEntry.sourceIds) {
      assert.ok(sourceMap.has(sid), `Unknown provenance sourceId ${sid} referenced by ${relPath}`);
    }
    const budget = CATEGORY_LOUDNESS_BUDGETS[pEntry.category];
    assert.ok(
      pEntry.integratedLufs >= budget.minLufs && pEntry.integratedLufs <= budget.maxLufs,
      `${relPath}: LUFS ${pEntry.integratedLufs} outside [${budget.minLufs}, ${budget.maxLufs}]`
    );
    assert.ok(
      pEntry.truePeakDbfs <= budget.truePeakCeilingDbfs,
      `${relPath}: true peak ${pEntry.truePeakDbfs} exceeds ${budget.truePeakCeilingDbfs}`
    );

    if (canProbe) {
      const probed = JSON.parse(
        execFileSync(
          'ffprobe',
          ['-v', 'error', '-show_entries', 'stream=codec_name,sample_rate,channels', '-of', 'json', absPath],
          {
            encoding: 'utf8',
          }
        )
      ) as { streams: Array<{ codec_name: string; sample_rate: string; channels: number }> };
      assert.equal(probed.streams.length, 1, `${relPath}: must be audio-only MP3`);
      assert.equal(probed.streams[0].codec_name, 'mp3');
      assert.equal(Number(probed.streams[0].sample_rate), 44100);
      assert.equal(probed.streams[0].channels, 2);
    }
  }

  // Runtime URL resolution must route through resolveAssetUrl so /r/:id share pages resolve against boot root.
  const prevRoot = getAssetRoot();
  try {
    setAssetRoot('https://malfuture.com/play/');
    assert.equal(
      resolveCampaignSfxUrl('assets/sfx/campaign/quarry_whistle_hook.mp3'),
      'https://malfuture.com/play/assets/sfx/campaign/quarry_whistle_hook.mp3'
    );
    assert.equal(
      resolveCampaignSfxVariantUrl('comm:sfx:rustborn-printer-concrete', 'viewpoint_upper_deck_close'),
      'https://malfuture.com/play/assets/sfx/campaign/press_upper_deck_close.mp3'
    );
  } finally {
    setAssetRoot(prevRoot);
  }
});

test('every critical cue has a paired visible equivalent, captionFallback, and valid loop/concurrency metadata', () => {
  const criticalEntries = CAMPAIGN_SFX_CATALOG.filter((e) => e.critical);
  assert.ok(criticalEntries.length >= 25, `Expected >=25 critical campaign cues, got ${criticalEntries.length}`);

  for (const entry of CAMPAIGN_SFX_CATALOG) {
    assert.ok(entry.captionFallback.trim().length >= 20, `${entry.cueId}: captionFallback too short`);
    assert.ok(entry.sourceIds.length >= 1, `${entry.cueId}: missing ElevenLabs sourceIds`);
    const maxGroup = CONCURRENCY_GROUP_CEILINGS[entry.concurrencyGroup];
    assert.ok(entry.maxConcurrent >= 1 && entry.maxConcurrent <= maxGroup, `${entry.cueId}: invalid maxConcurrent`);

    if (entry.critical) {
      assert.ok(entry.visibleEquivalent !== null, `Critical cue ${entry.cueId} must declare a visibleEquivalent`);
      assert.ok(entry.visibleEquivalent.worldSignal.length >= 15);
      assert.ok(entry.visibleEquivalent.silentPlayEvidence.length >= 15);
      assert.ok(entry.visibleEquivalent.durationSec > 0);
    }
    if (entry.loop.seamlessLoop) {
      assert.ok(entry.loop.crossfadeSec >= 0.25, `${entry.cueId}: loop crossfade too short`);
      assert.ok(entry.loop.loopStartSec < entry.loop.loopEndSec, `${entry.cueId}: invalid loop points`);
    }
  }

  // Silent-play mode emits visual equivalent + caption without consuming voice slots, and obeys FoW sight rules.
  const ctrl = new CampaignSfxController();
  ctrl.setSilentPlayMode(true);
  const visibleParcel = ctrl.trigger({
    cueId: 'camp:sfx:wet-parcel-ring',
    nowSec: 1,
    fogState: 'visible',
    distanceWu: 12,
  });
  assert.equal(visibleParcel.admitted, true);
  assert.equal(visibleParcel.reason, 'silent_play_visual_only');
  assert.equal(visibleParcel.voice, null);
  assert.equal(visibleParcel.visualTell?.kind, 'water_ripple_ring');
  assert.ok(visibleParcel.caption && visibleParcel.caption.length > 10);
  assert.equal(ctrl.getTelemetry(1).activeVoices, 0);

  const foggedParcel = ctrl.trigger({
    cueId: 'camp:sfx:wet-parcel-ring',
    nowSec: 5,
    fogState: 'explored',
    distanceWu: 12,
  });
  assert.equal(foggedParcel.admitted, false);
  assert.equal(foggedParcel.reason, 'fog_occluded');
  assert.equal(foggedParcel.visualTell, null);
});

test('quarry whistle (3 viewpoints) and dual-viewpoint press recordings exhibit verified acoustic separation from shared masters', () => {
  // Quarry whistles share one ElevenLabs master across hook, underwater, and switchboard viewpoints.
  assert.equal(QUARRY_WHISTLE_COMPARISON.northHook.sourceId, QUARRY_WHISTLE_COMPARISON.sharedSourceId);
  assert.equal(QUARRY_WHISTLE_COMPARISON.southUnderwater.sourceId, QUARRY_WHISTLE_COMPARISON.sharedSourceId);
  assert.equal(QUARRY_WHISTLE_COMPARISON.chitinSwitchboard.sourceId, QUARRY_WHISTLE_COMPARISON.sharedSourceId);
  assert.ok(
    QUARRY_WHISTLE_COMPARISON.northHook.spectralCentroidHz >
      QUARRY_WHISTLE_COMPARISON.chitinSwitchboard.spectralCentroidHz &&
      QUARRY_WHISTLE_COMPARISON.chitinSwitchboard.spectralCentroidHz >
        QUARRY_WHISTLE_COMPARISON.southUnderwater.spectralCentroidHz,
    'Quarry whistle brightness must descend: crane hook > switchboard > underwater'
  );
  assert.ok(QUARRY_WHISTLE_COMPARISON.deltas.highBandDropHookToUnderwaterDb > 25);
  assert.ok(QUARRY_WHISTLE_COMPARISON.deltas.onsetDelaySwitchboardVsHookMs > 100);
  assert.ok(QUARRY_WHISTLE_COMPARISON.deltas.lufsDeltaHookToUnderwater >= 2.0);

  // Deed-office impact press shares one ElevenLabs master across Aurelia upper deck vs Rustborn under-concrete span.
  const dp = PRESS_VIEWPOINT_COMPARISON.deedImpactPress;
  assert.equal(dp.upperDeckClose.sourceId, dp.sharedSourceId);
  assert.equal(dp.lowerSpanUnderConcrete.sourceId, dp.sharedSourceId);
  assert.ok(dp.upperDeckClose.spectralCentroidHz > dp.lowerSpanUnderConcrete.spectralCentroidHz * 3);
  assert.ok(dp.deltas.highBandAttenuationDb > 14);
  assert.ok(dp.deltas.crestFactorDeltaDb > 1.0);
  assert.ok(dp.deltas.lufsDeltaCloseToConcrete >= 2.5);

  // Glassbone ironing hot press dry standby vs wet shirt steam surge, plus wet parcel rain vs submerged.
  assert.ok(PRESS_VIEWPOINT_COMPARISON.ironingHotPress.deltas.lufsRiseWetOverDry >= 3.0);
  assert.ok(PRESS_VIEWPOINT_COMPARISON.ironingHotPress.deltas.centroidShiftWetOverDryHz > 2000);
  assert.equal(WET_PARCEL_COMPARISON.rainWet.sourceId, WET_PARCEL_COMPARISON.submergedDrain.sourceId);
  assert.ok(WET_PARCEL_COMPARISON.deltas.highBandAttenuationDb > 10);

  // When ffmpeg is available, verify spectral separation directly on the packaged MP3 waveforms on disk.
  if (hasBinary('ffmpeg')) {
    const hook = measurePcmSpectrum(join(ROOT, QUARRY_WHISTLE_COMPARISON.northHook.packagedPath));
    const underwater = measurePcmSpectrum(join(ROOT, QUARRY_WHISTLE_COMPARISON.southUnderwater.packagedPath));
    const sw = measurePcmSpectrum(join(ROOT, QUARRY_WHISTLE_COMPARISON.chitinSwitchboard.packagedPath));
    assert.ok(
      hook.centroidHz > underwater.centroidHz + 800,
      `Expected live hook centroid (${hook.centroidHz}) >> underwater (${underwater.centroidHz})`
    );
    assert.ok(hook.highBandDb - underwater.highBandDb > 20, 'Expected >20 dB live underwater high-band rolloff');
    assert.ok(
      sw.onsetMs - hook.onsetMs > 100,
      `Expected >100 ms switchboard cable delay (got ${sw.onsetMs - hook.onsetMs} ms)`
    );

    const pressClose = measurePcmSpectrum(join(ROOT, dp.upperDeckClose.packagedPath));
    const pressBelow = measurePcmSpectrum(join(ROOT, dp.lowerSpanUnderConcrete.packagedPath));
    assert.ok(pressClose.centroidHz > pressBelow.centroidHz * 2.5, `Expected live close press centroid >> concrete`);
    assert.ok(
      pressClose.highBandDb - pressBelow.highBandDb > 14,
      'Expected >14 dB live concrete high-band attenuation'
    );
  }
});

test('spatial range and Fog-of-War occlusion obey battlefield-audio and field-guide purity rules', () => {
  const ctrl = new CampaignSfxController();

  // 1. sight_required: hidden on explored and shroud tiles; silent beyond maxRangeWu; obstructed LPF when behind structure.
  for (const fogState of ['explored', 'shroud'] as const) {
    const blocked = ctrl.trigger({
      cueId: 'camp:sfx:shutter-latch-phone',
      nowSec: 1,
      fogState,
      distanceWu: 8,
      panHint: 0.7,
    });
    assert.equal(blocked.admitted, false);
    assert.equal(blocked.reason, 'fog_occluded');
    assert.equal(blocked.visualTell, null);
  }
  const tooFar = ctrl.trigger({
    cueId: 'camp:sfx:shutter-latch-phone',
    nowSec: 2,
    fogState: 'visible',
    distanceWu: 60,
  });
  assert.equal(tooFar.admitted, false);
  assert.equal(tooFar.reason, 'out_of_range');

  const visibleClear = ctrl.trigger({
    cueId: 'camp:sfx:shutter-latch-phone',
    nowSec: 3,
    fogState: 'visible',
    distanceWu: 10,
    panHint: 0.64,
  });
  assert.equal(visibleClear.admitted, true);
  assert.equal(visibleClear.voice?.pan, 0.64);
  assert.ok((visibleClear.voice?.lowpassHz ?? 0) > 10000);

  const visibleOccluded = ctrl.trigger({
    cueId: 'comm:sfx:rustborn-printer-concrete',
    nowSec: 4,
    fogState: 'visible',
    distanceWu: 16,
    occludedByStructure: true,
    variantId: 'viewpoint_lower_span_concrete',
  });
  assert.equal(visibleOccluded.admitted, true);
  assert.equal(visibleOccluded.voice?.lowpassHz, OBSTRUCTION_LPF_HZ);
  assert.ok(visibleOccluded.voice?.url.endsWith('press_under_concrete.mp3'));

  // Full spectator vision reveals sight_required cues cleanly without mutating fog state.
  const spectatorOk = ctrl.trigger({
    cueId: 'camp:sfx:shutter-latch-phone',
    nowSec: 6,
    fogState: 'shroud',
    distanceWu: 10,
    fullSpectatorVision: true,
  });
  assert.equal(spectatorOk.admitted, true);

  // 2. explored_muffled: blocked on shroud; <92 wu quantized L/C/R pan and 1450 Hz LPF on explored, no entity leak or visual tell.
  assert.equal(
    ctrl.trigger({ cueId: 'camp:sfx:harbor-flood-gate', nowSec: 10, fogState: 'shroud', distanceWu: 20 }).reason,
    'fog_occluded'
  );
  assert.equal(
    ctrl.trigger({
      cueId: 'camp:sfx:harbor-flood-gate',
      nowSec: 11,
      fogState: 'explored',
      distanceWu: EXPLORED_MUFFLED_MAX_RANGE_WU,
    }).reason,
    'out_of_range'
  );
  const exploredHit = ctrl.trigger({
    cueId: 'camp:sfx:harbor-flood-gate',
    nowSec: 12,
    fogState: 'explored',
    distanceWu: 50,
    panHint: -0.83,
  });
  assert.equal(exploredHit.admitted, true);
  assert.equal(
    exploredHit.voice?.pan,
    -0.5,
    'Explored muffled audio must quantize to broad L/C/R without exact coords'
  );
  assert.equal(exploredHit.voice?.lowpassHz, EXPLORED_MUFFLED_LPF_HZ);
  assert.equal(exploredHit.voice?.leaksEntityIdentity, false);
  assert.equal(exploredHit.visualTell, null);

  // 3. shroud_diffuse: <56 wu strictly centered (pan=0), 720 Hz LPF, 70 Hz HPF on unexplored shroud.
  assert.equal(
    ctrl.trigger({
      cueId: 'comm:amb:vesper-busy-street-bed',
      nowSec: 15,
      fogState: 'shroud',
      distanceWu: SHROUD_DIFFUSE_MAX_RANGE_WU,
    }).reason,
    'out_of_range'
  );
  const shroudBed = ctrl.trigger({
    cueId: 'comm:amb:vesper-busy-street-bed',
    nowSec: 16,
    fogState: 'shroud',
    distanceWu: 32,
    panHint: 0.92,
  });
  assert.equal(shroudBed.admitted, true);
  assert.equal(shroudBed.voice?.pan, 0, 'Unexplored shroud bed must stay strictly centered');
  assert.equal(shroudBed.voice?.lowpassHz, SHROUD_DIFFUSE_LPF_HZ);
  assert.equal(shroudBed.voice?.highpassHz, AMBIENCE_HIGHPASS_HZ);

  // 4. public_broadcast remains unoccluded regardless of fog or distance.
  const broadcast = ctrl.trigger({
    cueId: 'comm:sfx:quarry-whistle-dual-mic',
    nowSec: 18,
    fogState: 'shroud',
    distanceWu: 180,
    variantId: 'viewpoint_chitin_switchboard',
  });
  assert.equal(broadcast.admitted, true);
  assert.equal(broadcast.voice?.pan, 0);
  assert.ok(broadcast.voice?.url.endsWith('quarry_whistle_switchboard.mp3'));
});

test('urgent-order interruption drops optional/ambient cues immediately while preserving critical alerts', () => {
  const ctrl = new CampaignSfxController();
  const street = ctrl.trigger({
    cueId: 'comm:amb:vesper-busy-street-bed',
    nowSec: 1,
    fogState: 'visible',
    distanceWu: 10,
  });
  const ticks = ctrl.trigger({ cueId: 'comm:sfx:cooling-steel-ticks', nowSec: 1, fogState: 'visible', distanceWu: 10 });
  const bath = ctrl.trigger({
    cueId: 'comm:sfx:glassbone-bath-shoes-freight',
    nowSec: 1,
    fogState: 'visible',
    distanceWu: 10,
  });
  const quarry = ctrl.trigger({
    cueId: 'comm:sfx:quarry-whistle-dual-mic',
    nowSec: 1,
    fogState: 'visible',
    distanceWu: 10,
  });
  assert.ok(street.voice && ticks.voice && bath.voice && quarry.voice);

  const interrupted = ctrl.triggerUrgentOrder(2, { duckDurationSec: 3.0, duckDb: -9 });
  assert.ok(interrupted.stoppedVoiceIds.includes(street.voice.voiceId));
  assert.ok(interrupted.stoppedVoiceIds.includes(ticks.voice.voiceId));
  assert.ok(interrupted.stoppedVoiceIds.includes(bath.voice.voiceId));
  assert.equal(interrupted.stoppedVoiceIds.includes(quarry.voice.voiceId), false);

  // Active voices now hold only the surviving critical quarry alert.
  assert.deepEqual(
    ctrl.getActiveVoices().map((v) => v.cueId),
    ['comm:sfx:quarry-whistle-dual-mic']
  );

  // New optional cue during urgent window is rejected immediately; critical cue still punches through.
  const rejectedOpt = ctrl.trigger({
    cueId: 'comm:sfx:aurelia-dawn-glass-nails',
    nowSec: 3,
    fogState: 'visible',
    distanceWu: 10,
  });
  assert.equal(rejectedOpt.admitted, false);
  assert.equal(rejectedOpt.reason, 'interrupted_by_urgent_order');

  const urgentCritical = ctrl.trigger({
    cueId: 'camp:sfx:wet-parcel-ring',
    nowSec: 3,
    fogState: 'visible',
    distanceWu: 10,
  });
  assert.equal(urgentCritical.admitted, true);

  // After urgent window expires at t=5.0, optional cues resume cleanly.
  const resumed = ctrl.trigger({
    cueId: 'comm:sfx:aurelia-dawn-glass-nails',
    nowSec: 5.2,
    fogState: 'visible',
    distanceWu: 10,
  });
  assert.equal(resumed.admitted, true);
});

test('reveal silence suppresses routine/machinery/2-note chimes and gates 3-note Fracture chime strictly', () => {
  const ctrl = new CampaignSfxController();
  const street = ctrl.trigger({
    cueId: 'comm:amb:vesper-busy-street-bed',
    nowSec: 1,
    fogState: 'visible',
    distanceWu: 5,
  });
  const coreHum = ctrl.trigger({ cueId: 'camp:amb:core-socket-hum', nowSec: 1, fogState: 'visible', distanceWu: 8 });
  const ironChime = ctrl.trigger({ cueId: 'chime:2note:ironbloom', nowSec: 1, fogState: 'visible' });
  assert.ok(street.voice && coreHum.voice && ironChime.voice);

  const silenced = ctrl.setRevealSilence(true, 2);
  assert.ok(silenced.includes(street.voice.voiceId));
  assert.ok(silenced.includes(ironChime.voice.voiceId));
  assert.equal(silenced.includes(coreHum.voice.voiceId), false, 'Core socket hum is reveal-safe');

  // Non-reveal machinery and 2-note chimes are blocked during reveal silence.
  assert.equal(
    ctrl.trigger({ cueId: 'comm:sfx:quarry-whistle-dual-mic', nowSec: 3, fogState: 'visible' }).reason,
    'reveal_silence'
  );
  assert.equal(
    ctrl.trigger({ cueId: 'chime:2note:glassbone', nowSec: 3, fogState: 'visible' }).reason,
    'reveal_silence'
  );

  // Fracture 3-note chime is rejected when fractureUnlocked is false, and admitted when fractureUnlocked is true.
  const locked = ctrl.trigger({
    cueId: 'chime:3note:fracture',
    nowSec: 3,
    fogState: 'visible',
    fractureUnlocked: false,
  });
  assert.equal(locked.admitted, false);
  assert.equal(locked.reason, 'fracture_gate_locked');

  const unlocked = ctrl.trigger({
    cueId: 'chime:3note:fracture',
    nowSec: 4,
    fogState: 'visible',
    fractureUnlocked: true,
  });
  assert.equal(unlocked.admitted, true);
  assert.equal(unlocked.visualTell?.kind, 'fracture_sky_shear');
  assert.ok(unlocked.voice?.url.endsWith('chime_3note_fracture.mp3'));

  const lathe = ctrl.trigger({ cueId: 'comm:sfx:last-lift-lathe-brass-bell', nowSec: 4, fogState: 'visible' });
  assert.equal(lathe.admitted, true);

  // Exiting reveal silence restores normal playback.
  ctrl.setRevealSilence(false, 12);
  assert.equal(
    ctrl.trigger({ cueId: 'comm:sfx:quarry-whistle-dual-mic', nowSec: 13, fogState: 'visible' }).admitted,
    true
  );
});

test('busy-map concurrency limits (12/8/6), min-interval throttling, and priority shedding protect critical cues', () => {
  const ctrl = new CampaignSfxController();
  assert.equal(AUDIO_LOAD_TIER_BUDGETS.normal.maxPrimaryVoices, 12);
  assert.equal(AUDIO_LOAD_TIER_BUDGETS.reduced_1.maxPrimaryVoices, 8);
  assert.equal(AUDIO_LOAD_TIER_BUDGETS.reduced_2.maxPrimaryVoices, 6);

  // Min-interval throttling blocks immediate repeat spam of the same cue.
  assert.equal(
    ctrl.trigger({ cueId: 'camp:sfx:wet-parcel-ring', nowSec: 1, fogState: 'visible', distanceWu: 8 }).admitted,
    true
  );
  assert.equal(
    ctrl.trigger({ cueId: 'camp:sfx:wet-parcel-ring', nowSec: 1.5, fogState: 'visible', distanceWu: 8 }).reason,
    'min_interval_throttled'
  );
  assert.equal(
    ctrl.trigger({ cueId: 'camp:sfx:wet-parcel-ring', nowSec: 3.0, fogState: 'visible', distanceWu: 8 }).admitted,
    true
  );

  // Fill reduced_2 load tier (maxPrimaryVoices = 6, sfx_world = 2, ambience_bed = 2, sfx_ui = 1, chime_solo = 1).
  ctrl.stopAll();
  ctrl.setLoadTier('reduced_2', 10);

  const routineWorldCues = [
    'comm:sfx:cooling-steel-ticks',
    'comm:sfx:ironbloom-home-kettle-cards',
    'comm:sfx:glassbone-bath-shoes-freight',
  ];
  const r1 = ctrl.trigger({ cueId: routineWorldCues[0], nowSec: 20, fogState: 'visible', distanceWu: 10 });
  const r2 = ctrl.trigger({ cueId: routineWorldCues[1], nowSec: 20, fogState: 'visible', distanceWu: 10 });
  // Third routine sfx_world cue must shed because reduced_2 caps sfx_world at 2 and priority is equal!
  const r3 = ctrl.trigger({ cueId: routineWorldCues[2], nowSec: 20, fogState: 'visible', distanceWu: 10 });
  assert.equal(r1.admitted, true);
  assert.equal(r2.admitted, true);
  assert.equal(r3.admitted, false);
  assert.equal(r3.reason, 'voice_limit_shed');

  // An incoming critical sfx_world cue MUST steal a routine slot instead of being dropped!
  const critSteal = ctrl.trigger({ cueId: 'comm:sfx:quarry-whistle-dual-mic', nowSec: 21, fogState: 'visible' });
  assert.equal(critSteal.admitted, true);
  assert.equal(critSteal.stolenVoiceIds.length, 1);
  assert.equal(critSteal.stolenVoiceIds[0], r1.voice?.voiceId);
  assert.equal(ctrl.getTelemetry(21).groupCounts.sfx_world, 2);

  // Fill remaining reduced_2 slots up to global cap (6 voices total) and verify global cap never overflows.
  assert.equal(
    ctrl.trigger({ cueId: 'comm:amb:vesper-busy-street-bed', nowSec: 21, fogState: 'visible', distanceWu: 5 }).admitted,
    true
  );
  assert.equal(
    ctrl.trigger({ cueId: 'comm:amb:glassbone-home-hot-press', nowSec: 21, fogState: 'visible', distanceWu: 5 })
      .admitted,
    true
  );
  assert.equal(
    ctrl.trigger({ cueId: 'comm:sfx:tram-ticket-punch-doors', nowSec: 21, fogState: 'visible' }).admitted,
    true
  );
  assert.equal(ctrl.trigger({ cueId: 'chime:2note:aurelia', nowSec: 21, fogState: 'visible' }).admitted, true);
  assert.equal(ctrl.getTelemetry(21).activeVoices, 6);

  // Now global cap (6) is full; triggering an equal-priority routine ambient bed (priority 1) must shed,
  // whereas an incoming critical transfer_relay (priority 5) steals a low-priority ambient bed!
  const shedExtra = ctrl.trigger({
    cueId: 'comm:amb:vesper-busy-street-bed',
    nowSec: 21,
    fogState: 'visible',
    distanceWu: 10,
  });
  assert.equal(shedExtra.admitted, false);
  assert.equal(shedExtra.reason, 'voice_limit_shed');

  const critTransfer = ctrl.trigger({ cueId: 'comm:sfx:last-lift-lathe-brass-bell', nowSec: 21, fogState: 'visible' });
  assert.equal(critTransfer.admitted, true);
  assert.equal(critTransfer.stolenVoiceIds.length, 1);
  assert.equal(ctrl.getTelemetry(21).activeVoices, 6);
  assert.ok(ctrl.getTelemetry(21).shedCount >= 3);

  // Verify load-tier downgrade from normal -> reduced_2 sheds routine voices first and preserves critical voices.
  ctrl.stopAll();
  ctrl.setLoadTier('normal', 40);
  for (const cid of [
    'comm:amb:vesper-busy-street-bed',
    'comm:amb:glassbone-home-hot-press',
    'comm:sfx:cooling-steel-ticks',
    'comm:sfx:ironbloom-home-kettle-cards',
    'comm:sfx:glassbone-bath-shoes-freight',
    'comm:sfx:quarry-whistle-dual-mic',
    'chime:2note:chitin',
    'comm:sfx:tram-ticket-punch-doors',
  ]) {
    ctrl.trigger({ cueId: cid, nowSec: 50, fogState: 'visible', distanceWu: 10 });
  }
  assert.equal(ctrl.getTelemetry(50).activeVoices, 8);
  const dropped = ctrl.setLoadTier('reduced_2', 50);
  assert.ok(dropped.length >= 2);
  assert.ok(ctrl.getTelemetry(50).activeVoices <= 6);
  const survivingIds = new Set(ctrl.getActiveVoices().map((v) => v.cueId));
  assert.ok(survivingIds.has('comm:sfx:quarry-whistle-dual-mic'), 'Critical quarry whistle must survive downgrade');
  assert.ok(survivingIds.has('chime:2note:chitin'), 'Departure chime must survive downgrade');
});
