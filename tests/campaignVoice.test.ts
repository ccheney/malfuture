import { CAMPAIGN_CATALOG } from '../src/game/campaign/catalog.js';
import { resolveMissionOpeningDispatches } from '../src/game/campaign/narrative/liveRadioFeed.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { test } from 'vite-plus/test';
import { BCP47_SPEECH_LANG, SUPPORTED_LOCALES } from '../src/i18n/types.js';
import { getAssetRoot, setAssetRoot } from '../src/engine/assetUrl.js';
import { CATEGORY_LOUDNESS_BUDGETS } from '../src/engine/campaign/audioTypes.js';
import { CAMPAIGN_AUDIO_CUES } from '../src/engine/campaign/audioCueSheet.js';
import {
  ALL_PACKAGED_CAMPAIGN_VOICE_PATHS,
  CAMPAIGN_VOICE_CAST,
  CAMPAIGN_VOICE_FLOW_ID,
  CAMPAIGN_VOICE_LINES,
  MUSIC_VOICE_DUCK_NOTCH_HZ,
  SPEECH_INTELLIGIBILITY_POCKET_HZ,
  VOICE_CAST_BY_SPEAKER_ID,
  VOICE_IDENTITY_ACOUSTIC_CHECKS,
  VOICE_LINE_BY_ID,
  VOICE_MEDIUM_FILTER_PRESETS,
  listCampaignVoicesByCommission,
  listCampaignVoicesBySpeaker,
  resolveCampaignVoiceLocaleAsset,
  resolveCampaignVoiceUrl,
  type VoiceMedium,
} from '../src/engine/campaign/voiceCatalog.js';
import {
  CampaignVoiceController,
  buildSpatialFilterChainSpec,
  createDefaultVoiceNarrativeState,
  selectContextualVoiceEntry,
} from '../src/engine/campaign/voiceController.js';
import { CAST_BY_ID } from '../src/game/campaign/narrative/cast.js';
import { CAMPAIGN_SCRIPT_REGISTER } from '../src/game/campaign/narrative/register/index.js';
import { shouldCopyStaticAsset } from '../vite.config.js';

const ROOT = resolve(import.meta.dirname, '..');

interface VoiceProvenanceSource {
  sourceId: string;
  provider: string;
  speakerId: string;
  voiceId: string;
  voiceName: string;
  voiceCategory: string;
  sourcePermission: {
    status: string;
    licenseBasis: string;
    remotePlaybackRequired: boolean;
  };
  flowId: string;
  nodeId: string;
  sessionId: string;
  generationId: string;
  modelId: string;
  prompt: string;
  creditsSpent: number;
}

interface VoiceProvenanceFile {
  machineVoice?: { bands: number; send: number; endMs?: number };
  id: string;
  lineId: string;
  speakerId: string;
  voiceId: string;
  medium: VoiceMedium;
  path: string;
  sourceIds: string[];
  durationSec: number;
  durationMs: number;
  sampleRateHz: number;
  channels: number;
  bitRateKbps: number;
  sizeBytes: number;
  integratedLufs: number;
  truePeakDbfs: number;
  spectralCentroidHz: number;
  lowBandRatioPct: number;
  presenceBandRatioPct: number;
  highBandRatioPct: number;
}

interface VoiceProvenanceManifest {
  issue: string;
  elevenLabsFlowId: string;
  modelId: string;
  totalNewElevenLabsMasters: number;
  totalPackagedMp3Files: number;
  creditsSpent348: number;
  mcpSources: VoiceProvenanceSource[];
  files: VoiceProvenanceFile[];
}

function loadVoiceProvenance(): VoiceProvenanceManifest {
  const p = join(ROOT, 'assets/sfx/voices/en/campaign/provenance.json');
  assert.ok(existsSync(p), 'Missing assets/sfx/voices/en/campaign/provenance.json');
  return JSON.parse(readFileSync(p, 'utf8')) as VoiceProvenanceManifest;
}

function hasBinary(bin: string): boolean {
  const res = spawnSync(bin, ['-version'], { encoding: 'utf8' });
  return !res.error && res.status === 0;
}

function verifyMonoMp3Frame(absPath: string): { sampleRateHz: number; channels: number } {
  const buf = readFileSync(absPath);
  assert.ok(buf.length > 10_000, `Voice MP3 unexpectedly small: ${absPath} (${buf.length} B)`);
  let found = -1;
  const limit = Math.min(buf.length - 4, 4096);
  for (let i = 0; i < limit; i++) {
    const b0 = buf[i];
    const b1 = buf[i + 1];
    if (b0 === 0xff && (b1 & 0xe0) === 0xe0 && ((b1 >> 3) & 0x03) === 0x03 && ((b1 >> 1) & 0x03) === 0x01) {
      found = i;
      break;
    }
  }
  assert.ok(found >= 0, `No valid MPEG-1 Layer III frame found in ${absPath}`);
  const srTable = [44100, 48000, 32000, 0];
  const srIdx = (buf[found + 2] >> 2) & 0x03;
  const chMode = (buf[found + 3] >> 6) & 0x03;
  return { sampleRateHz: srTable[srIdx], channels: chMode === 3 ? 1 : 2 };
}

function measureBandRmsDb(absPath: string, filterExpr: string): number {
  const res = spawnSync(
    'ffmpeg',
    ['-v', 'info', '-i', absPath, '-af', `${filterExpr},volumedetect`, '-f', 'null', '-'],
    { encoding: 'utf8' }
  );
  const m = /mean_volume:\s*(-?[\d.]+)\s*dB/.exec(res.stderr ?? '');
  assert.ok(m, `Could not parse mean_volume from ffmpeg for ${absPath}`);
  return Number(m[1]);
}

function measureVoiceBandBalance(absPath: string): {
  lowDb: number;
  presenceDb: number;
  upperDb: number;
  presenceMinusLowDb: number;
} {
  const lowDb = measureBandRmsDb(absPath, 'lowpass=f=600:p=2');
  const presenceDb = measureBandRmsDb(absPath, 'highpass=f=1200:p=2,lowpass=f=3600:p=2');
  const upperDb = measureBandRmsDb(absPath, 'highpass=f=2800:p=2');
  return {
    lowDb,
    presenceDb,
    upperDb,
    presenceMinusLowDb: Number((presenceDb - lowDb).toFixed(2)),
  };
}

test('all 75 local voice MP3s exist on disk with valid ffprobe audio, voice LUFS budget, provenance, and zero remote URLs', () => {
  const prov = loadVoiceProvenance();
  assert.equal(prov.issue, '#348');
  assert.equal(prov.elevenLabsFlowId, CAMPAIGN_VOICE_FLOW_ID);
  assert.equal(prov.modelId, 'eleven_flash_v2_5');
  assert.ok(
    prov.creditsSpent348 > 0 && prov.creditsSpent348 <= 10_000,
    `Credit spend ${prov.creditsSpent348} exceeds cap`
  );
  assert.equal(prov.totalPackagedMp3Files, CAMPAIGN_VOICE_LINES.length);
  assert.equal(prov.files.length, ALL_PACKAGED_CAMPAIGN_VOICE_PATHS.length);
  assert.equal(prov.files.length, 75, 'Expected 75 packaged campaign voice MP3 files');

  const sourceMap = new Map(prov.mcpSources.map((s) => [s.sourceId, s]));
  for (const s of prov.mcpSources) {
    assert.ok(s.sourceId.startsWith('elevenlabs:'), `Source must be elevenlabs MCP: ${s.sourceId}`);
    assert.ok(s.flowId && s.nodeId && s.sessionId && s.generationId && s.voiceId && s.voiceName);
    assert.equal(s.sourcePermission.status, 'approved_local_synthesis');
    assert.equal(s.sourcePermission.remotePlaybackRequired, false);
  }

  const provByPath = new Map(prov.files.map((f) => [f.path, f]));
  const canProbe = hasBinary('ffprobe');
  const voiceBudget = CATEGORY_LOUDNESS_BUDGETS.voice;

  for (const entry of CAMPAIGN_VOICE_LINES) {
    assert.ok(!/^https?:\/\//i.test(entry.packagedPath), `Remote URL forbidden in catalog: ${entry.packagedPath}`);
    const absPath = join(ROOT, entry.packagedPath);
    assert.ok(existsSync(absPath), `Missing packaged voice MP3 on disk: ${entry.packagedPath}`);
    assert.ok(statSync(absPath).size > 10_000, `Voice MP3 too small: ${entry.packagedPath}`);

    const hdr = verifyMonoMp3Frame(absPath);
    assert.equal(hdr.sampleRateHz, 44100, `${entry.packagedPath}: expected 44100 Hz`);
    assert.equal(hdr.channels, 1, `${entry.packagedPath}: expected mono`);

    const pFile = provByPath.get(entry.packagedPath);
    assert.ok(pFile, `Missing provenance record for ${entry.packagedPath}`);
    assert.equal(pFile.durationMs, entry.durationMs, `${entry.id}: catalog durationMs must match provenance`);
    assert.equal(entry.voiceIds[0], pFile.voiceId, entry.id);
    if (['tik', 'long-mother'].includes(entry.speakerId) || entry.directorVoiceState === 'native_unfiltered') {
      assert.equal(pFile.machineVoice, undefined, entry.id);
    } else {
      assert.equal(pFile.machineVoice?.bands, 16, entry.id);
      assert.ok(pFile.machineVoice && pFile.machineVoice.send >= 0.2 && pFile.machineVoice.send <= 0.35, entry.id);
      if (entry.directorVoiceState === 'midbreath_shift') assert.ok(pFile.machineVoice.endMs! < entry.durationMs);
    }
    assert.equal(entry.modelId, sourceMap.get(entry.sourceIds[0])?.modelId, entry.id);
    for (const sid of entry.sourceIds) {
      assert.ok(sourceMap.has(sid), `Unknown sourceId ${sid} on ${entry.id}`);
    }

    assert.ok(
      pFile.integratedLufs >= voiceBudget.minLufs && pFile.integratedLufs <= voiceBudget.maxLufs,
      `${entry.packagedPath}: LUFS ${pFile.integratedLufs} outside [${voiceBudget.minLufs}, ${voiceBudget.maxLufs}]`
    );
    assert.ok(
      pFile.truePeakDbfs <= voiceBudget.truePeakCeilingDbfs,
      `${entry.packagedPath}: true peak ${pFile.truePeakDbfs} exceeds ${voiceBudget.truePeakCeilingDbfs}`
    );

    if (canProbe) {
      const probed = JSON.parse(
        execFileSync(
          'ffprobe',
          [
            '-v',
            'error',
            '-show_entries',
            'format=duration:stream=codec_name,sample_rate,channels',
            '-of',
            'json',
            absPath,
          ],
          { encoding: 'utf8' }
        )
      ) as {
        format: { duration: string };
        streams: Array<{ codec_name: string; sample_rate: string; channels: number }>;
      };
      assert.equal(probed.streams.length, 1, `${entry.packagedPath}: must be audio-only MP3`);
      assert.equal(probed.streams[0].codec_name, 'mp3');
      assert.equal(Number(probed.streams[0].sample_rate), 44100);
      assert.equal(probed.streams[0].channels, 1);
      const probedMs = Math.round(Number(probed.format.duration) * 1000);
      assert.ok(
        Math.abs(probedMs - entry.durationMs) <= 50,
        `${entry.id}: ffprobe duration ${probedMs}ms drifted from catalog ${entry.durationMs}ms`
      );
    }
  }

  // Verify runtime source files contain zero remote audio playback URLs
  for (const rel of ['src/engine/campaign/voiceCatalog.ts', 'src/engine/campaign/voiceController.ts']) {
    const code = readFileSync(join(ROOT, rel), 'utf8');
    assert.equal(/https?:\/\//i.test(code), false, `${rel} must not contain remote URLs`);
  }
});

test('cast bible covers Pell, Tik, Coil, Venn, Orris, June, Director, Gate 47, Tram Driver, Sweeper & Radio with source permissions and #327/#328 parity', () => {
  const requiredSpeakers = [
    'pell',
    'tik',
    'aunt-coil',
    'venn',
    'orris',
    'june',
    'orbital-director',
    'forge-marshal',
    'gate-scale',
    'nine-driver',
    'sweeper',
    'noreen-fruit',
    'radio-announcer',
  ];

  for (const speakerId of requiredSpeakers) {
    const cast = VOICE_CAST_BY_SPEAKER_ID.get(speakerId);
    assert.ok(cast, `Missing required cast speaker: ${speakerId}`);
    assert.ok(cast.voiceId.length >= 16, `${speakerId}: missing real ElevenLabs voiceId`);
    assert.equal(cast.sourcePermission.status, 'approved_local_synthesis');
    assert.equal(cast.sourcePermission.remotePlaybackAllowed, false);
    assert.ok(listCampaignVoicesBySpeaker(speakerId).length >= 1, `${speakerId}: must have >=1 packaged recording`);
  }

  // Every voice cast speakerId must exist in #327 audited narrative cast
  for (const cast of CAMPAIGN_VOICE_CAST) {
    assert.ok(CAST_BY_ID.has(cast.speakerId), `Voice cast speakerId "${cast.speakerId}" missing from #327 cast.ts`);
  }

  // Director explicitly documents both borrowed Gale voice and post-change native voice
  const directorCast = VOICE_CAST_BY_SPEAKER_ID.get('orbital-director')!;
  assert.ok(directorCast.alternateVoiceId && directorCast.alternateVoiceId !== directorCast.voiceId);

  // All 10 #348 voice commissions from #328 audioCueSheet.ts must be backed by packaged recordings
  const commissioned348 = CAMPAIGN_AUDIO_CUES.filter((c) => c.commissionIssue === '#348');
  assert.equal(commissioned348.length, 10, 'Expected 10 #348 voice commission packs in audioCueSheet.ts');
  for (const cue of commissioned348) {
    assert.ok(
      listCampaignVoicesByCommission(cue.cueId).length >= 1,
      `#348 commission pack ${cue.cueId} has no packaged recordings in voiceCatalog.ts`
    );
  }

  // Every non-null narrativeRegisterId must match a real #327 script entry or conditional variant ID
  const validRegisterIds = new Set<string>();
  for (const entry of CAMPAIGN_SCRIPT_REGISTER) {
    validRegisterIds.add(entry.id);
    for (const v of entry.variants) validRegisterIds.add(v.id);
  }
  for (const line of CAMPAIGN_VOICE_LINES) {
    if (line.narrativeRegisterId !== null) {
      assert.ok(
        validRegisterIds.has(line.narrativeRegisterId),
        `${line.id}: narrativeRegisterId "${line.narrativeRegisterId}" not found in #327 register`
      );
    }
  }

  // Casting bible doc exists and documents all required cast members + Director change
  const docText = readFileSync(join(ROOT, 'docs/campaign/voice-casting.md'), 'utf8');
  for (const needle of [
    'Pell',
    'Tik',
    'Aunt Coil',
    'Chair Venn',
    'Orris',
    'June',
    'Orbital Director',
    'Gate 47',
    CAMPAIGN_VOICE_FLOW_ID,
  ]) {
    assert.ok(docText.includes(needle), `docs/campaign/voice-casting.md missing "${needle}"`);
  }
});

test('locale-variant resolver supports all 8 SUPPORTED_LOCALES with en fallback, resolveAssetUrl boot root, and slim desktop filter compatibility', () => {
  assert.equal(SUPPORTED_LOCALES.length, 8);
  const prevRoot = getAssetRoot();
  try {
    setAssetRoot('https://malfuture.com/play/');
    const enAsset = resolveCampaignVoiceLocaleAsset('voice:pell:gb05-confession', 'en');
    assert.ok(enAsset);
    assert.equal(enAsset.requestedLocale, 'en');
    assert.equal(enAsset.resolvedLocale, 'en');
    assert.equal(enAsset.fallbackUsed, false);
    assert.equal(enAsset.subtitleLangTag, 'en-US');
    assert.equal(enAsset.url, 'https://malfuture.com/play/assets/sfx/voices/en/campaign/pell_gb05_confession.mp3');

    for (const locale of SUPPORTED_LOCALES) {
      if (locale === 'en') continue;
      const locAsset = resolveCampaignVoiceLocaleAsset('voice:pell:gb05-confession', locale);
      assert.ok(locAsset);
      assert.equal(locAsset.requestedLocale, locale);
      assert.equal(locAsset.resolvedLocale, 'en');
      assert.equal(locAsset.fallbackUsed, true);
      assert.equal(locAsset.subtitleLangTag, BCP47_SPEECH_LANG[locale]);
      assert.equal(locAsset.expectedLocalePath, `assets/sfx/voices/${locale}/campaign/pell_gb05_confession.mp3`);
      assert.equal(locAsset.url, 'https://malfuture.com/play/assets/sfx/voices/en/campaign/pell_gb05_confession.mp3');
    }

    assert.equal(
      resolveCampaignVoiceUrl('assets/sfx/voices/en/campaign/gate47_ib09_pleasant_day.mp3'),
      'https://malfuture.com/play/assets/sfx/voices/en/campaign/gate47_ib09_pleasant_day.mp3'
    );
  } finally {
    setAssetRoot(prevRoot);
  }

  // Verify vite.config.ts per-locale Tauri desktop static filter includes en campaign voices for en builds and prunes them for other locales
  const assetsDir = join(ROOT, 'assets');
  const enSample = join(assetsDir, 'sfx/voices/en/campaign/pell_gb05_confession.mp3');
  assert.equal(shouldCopyStaticAsset(enSample, assetsDir, null, false, true), true);
  assert.equal(shouldCopyStaticAsset(enSample, assetsDir, 'en', false, true), true);
  assert.equal(shouldCopyStaticAsset(enSample, assetsDir, 'ja', false, true), false);
});

test('every mandatory and optional voice entry carries strictly ordered, bounded timed transcripts and spatial filter presets', () => {
  const mandatory = CAMPAIGN_VOICE_LINES.filter((e) => e.priority === 'mandatory' || e.priority === 'urgent_order');
  const optional = CAMPAIGN_VOICE_LINES.filter((e) => e.priority === 'optional_bark' || e.priority === 'ambient_radio');
  assert.ok(mandatory.length >= 25, 'Expected >=25 mandatory/urgent campaign voice lines');
  assert.ok(optional.length >= 6, 'Expected >=6 optional barks / radio air-checks');

  for (const entry of CAMPAIGN_VOICE_LINES) {
    assert.ok(entry.timedTranscript.length >= 1, `${entry.id}: missing timedTranscript cues`);
    let prevEnd = -1;
    for (const cue of entry.timedTranscript) {
      assert.ok(
        cue.startMs >= 0 && cue.startMs < cue.endMs,
        `${entry.id}: invalid cue window ${cue.startMs}-${cue.endMs}`
      );
      assert.ok(
        cue.endMs <= entry.durationMs,
        `${entry.id}: cue endMs ${cue.endMs} exceeds durationMs ${entry.durationMs}`
      );
      assert.ok(cue.startMs > prevEnd, `${entry.id}: overlapping or unsorted timedTranscript cues`);
      assert.ok(
        cue.text.trim().length > 0 && cue.speaker.trim().length > 0 && cue.audioCueDescription.trim().length >= 12
      );
      prevEnd = cue.endMs;
    }
    assert.ok(entry.silentEquivalent.fullText.length > 0);
    assert.doesNotMatch(entry.silentEquivalent.fullText, /\[.*?\]/, entry.id);
    assert.ok(entry.silentEquivalent.audioDescription.length >= 15);
  }

  // All 6 spatial/medium presets enforce 2.7 kHz speech pocket & 2.35 kHz music ducking notch
  for (const medium of [
    'private_close',
    'orbital_telemetry',
    'public_tannoy',
    'gate_megaphone',
    'radio_unreliable',
    'street_witness',
  ] as const) {
    const preset = VOICE_MEDIUM_FILTER_PRESETS[medium];
    assert.equal(preset.intelligibilityPocketHz, SPEECH_INTELLIGIBILITY_POCKET_HZ);
    assert.equal(preset.sfxDuckNotchHz, SPEECH_INTELLIGIBILITY_POCKET_HZ);
    assert.equal(preset.musicDuckNotchHz, MUSIC_VOICE_DUCK_NOTCH_HZ);
    assert.ok(preset.highpassHz < preset.lowpassHz);
    assert.ok(preset.duckSfxDb <= -5 && preset.duckMusicDb <= -5);
  }

  // Public/orbital feeds force center pan (zero FoW bearing leak), while street/gate preserve spatial pan & distance attenuation
  const orrisChain = buildSpatialFilterChainSpec(VOICE_LINE_BY_ID.get('voice:orris:b3-hearing-clear')!, {
    panHint: 0.9,
    distanceWu: 45,
  });
  assert.equal(orrisChain.pan, 0);
  assert.equal(orrisChain.distanceGain, 1);

  const tackChain = buildSpatialFilterChainSpec(VOICE_LINE_BY_ID.get('voice:tack:ib01-hello-47')!, {
    panHint: -0.75,
    distanceWu: 30,
    maxRangeWu: 60,
  });
  assert.equal(tackChain.pan, -0.75);
  assert.ok(
    tackChain.distanceGain < 0.7 && tackChain.effectiveLowpassHz < VOICE_MEDIUM_FILTER_PRESETS.street_witness.lowpassHz
  );
});

test('interrupted barks preempt cleanly on urgent orders with truncated transcripts, zero orphan handles, and zero stale captions', () => {
  const ctrl = new CampaignVoiceController({ locale: 'en' });

  // Start optional bark from Tack (duration 7288 ms; cues at 0-3042, 3694-4847, 5317-7015)
  const barkStart = ctrl.playEntry('voice:tack:optional-weld-bark', 1000);
  assert.equal(barkStart.admitted, true);
  assert.equal(barkStart.reason, 'started');
  assert.equal(ctrl.getTelemetry(1000).activeAudioHandleCount, 1);

  // Mid-bark at t=2500ms (elapsed=1500ms -> only first cue spoken; cues 2 & 3 must be dropped!)
  const urgent = ctrl.interruptWithUrgentOrder(2500, 'voice:yard-clerk:day12-helios-away');
  assert.equal(urgent.admitted, true);
  assert.equal(urgent.reason, 'preempted_bark');
  assert.ok(urgent.interrupted);
  assert.equal(urgent.interrupted.entryId, 'voice:tack:optional-weld-bark');
  assert.equal(urgent.interrupted.elapsedMs, 1500);
  assert.equal(urgent.interrupted.supersededByEntryId, 'voice:yard-clerk:day12-helios-away');
  assert.equal(urgent.interrupted.spokenCues.length, 1);
  assert.equal(urgent.interrupted.droppedCues.length, 2);

  // Strict single-voice concurrency: interrupted bark handle released immediately, only urgent order handle alive
  assert.equal(ctrl.getTelemetry(2500).activeAudioHandleCount, 1);
  assert.equal(ctrl.getTelemetry(2500).interruptedCount, 1);

  // Active caption immediately shows Joint Yard Clerk, NEVER stale cues from Tack's preempted bark
  const snap = ctrl.getReadableCaptionSnapshot(2600);
  assert.ok(snap);
  assert.equal(snap.entryId, 'voice:yard-clerk:day12-helios-away');
  assert.equal(snap.activeCue?.text, 'Helios away.');

  // An optional bark arriving during active urgent/mandatory speech is dropped without disrupting priority speech
  const droppedBark = ctrl.playEntry('voice:tik:optional-spoon-bark', 3000);
  assert.equal(droppedBark.admitted, false);
  assert.equal(droppedBark.reason, 'dropped_during_priority_speech');
  assert.equal(ctrl.getActivePlayback()?.entry.id, 'voice:yard-clerk:day12-helios-away');

  // A mandatory line arriving during active urgent speech queues cleanly and starts on update() after urgent finishes
  const queued = ctrl.playEntry('voice:pell:gb05-confession', 3200);
  assert.equal(queued.admitted, true);
  assert.equal(queued.reason, 'queued');
  assert.equal(queued.queuedDepth, 1);

  const urgentEndMs = 2500 + VOICE_LINE_BY_ID.get('voice:yard-clerk:day12-helios-away')!.durationMs;
  ctrl.update(urgentEndMs + 10);
  assert.equal(ctrl.getActivePlayback()?.entry.id, 'voice:pell:gb05-confession');
  assert.equal(ctrl.getTelemetry(urgentEndMs + 10).activeAudioHandleCount, 1);

  // Stopping a standalone optional bark with no replacement leaves zero orphan handles and null caption
  ctrl.stopAll();
  ctrl.playEntry('voice:pell:optional-route-bark', 20_000);
  const stopOnly = ctrl.interruptWithUrgentOrder(21_000);
  assert.equal(stopOnly.admitted, true);
  assert.equal(stopOnly.active, null);
  assert.equal(ctrl.getTelemetry(21_000).activeAudioHandleCount, 0);
  assert.equal(ctrl.getReadableCaptionSnapshot(21_100), null);
});

test('missed visits and contextual world state select exact alternate readings across all factions', () => {
  // Aurelia Visit 2 missed vs completed
  const missedState = createDefaultVoiceNarrativeState({ completedHomeVisits: new Set() });
  const visitedState = createDefaultVoiceNarrativeState({
    completedHomeVisits: new Set(['aurelia-visit-2', 'ironbloom-visit-3', 'glassbone-visit-1', 'rustborn-visit-2']),
  });

  const sweeperMissed = selectContextualVoiceEntry('shared-b3-very-big-car', missedState);
  const sweeperVisited = selectContextualVoiceEntry('shared-b3-very-big-car', visitedState);
  assert.equal(sweeperMissed?.id, 'voice:sweeper:b3-missed-visit');
  assert.equal(sweeperVisited?.id, 'voice:sweeper:b3-visited-by-june');
  assert.equal(sweeperMissed?.speakerId, 'sweeper');
  assert.equal(sweeperVisited?.speakerId, 'sweeper');
  assert.ok(sweeperMissed?.silentEquivalent.fullText.includes('hotel attendant'));
  assert.ok(sweeperVisited?.silentEquivalent.fullText.includes('know your voice from the viaduct'));

  // Missed-visit optional barks fire when visit skipped and skip cleanly when visit completed
  const ctrlMissed = new CampaignVoiceController({ narrativeState: missedState });
  assert.equal(ctrlMissed.playContextualLine('au-bark-june-missed-visit', 100).admitted, true);
  ctrlMissed.stopAll();
  assert.equal(ctrlMissed.playContextualLine('ib-bark-tack-weld', 200).admitted, true);
  ctrlMissed.stopAll();
  assert.equal(ctrlMissed.playContextualLine('gb-bark-pell-route', 300).admitted, true);
  ctrlMissed.stopAll();
  assert.equal(ctrlMissed.playContextualLine('rb-bark-coil-missed-visit', 400).admitted, true);

  const ctrlVisited = new CampaignVoiceController({ narrativeState: visitedState });
  for (const barkId of [
    'au-bark-june-missed-visit',
    'ib-bark-tack-weld',
    'gb-bark-pell-route',
    'rb-bark-coil-missed-visit',
  ]) {
    const res = ctrlVisited.playContextualLine(barkId, 500);
    assert.equal(res.admitted, false);
    assert.equal(res.reason, 'skipped_visit_completed');
  }

  // Spire Stage 3 radio breakup vs clear hearing, Venn cab mic vs open speaker, Pell brass relay vs witness
  assert.equal(
    selectContextualVoiceEntry(
      'shared-b3-how-many-in-sunday',
      createDefaultVoiceNarrativeState({ aureliaSpireStage3Complete: false })
    )?.id,
    'voice:orris:b3-hearing-spire-breakup'
  );
  assert.equal(
    selectContextualVoiceEntry(
      'shared-b3-how-many-in-sunday',
      createDefaultVoiceNarrativeState({ aureliaSpireStage3Complete: true })
    )?.id,
    'voice:orris:b3-hearing-clear'
  );
  assert.equal(
    selectContextualVoiceEntry('ib-08-you-had-the-floor', createDefaultVoiceNarrativeState({ vennInsideCab: true }))
      ?.id,
    'voice:venn:ib08-cab-thin'
  );
  assert.equal(
    selectContextualVoiceEntry(
      'gb-09-witness-handover-chitin',
      createDefaultVoiceNarrativeState({ chitinPerspectiveOnHandover: true })
    )?.id,
    'voice:pell:gb09-radio-relay'
  );
});

test('gate voices preserve Ironbloom Gate 47 acoustic horn identity across Day 1 scale, Day 12 present, and decades-apart archival tape', () => {
  const ctrl = new CampaignVoiceController();
  const scale = ctrl.playGateVoice('scale', 0, { panHint: -0.2, distanceWu: 8 });
  assert.equal(scale.admitted, true);
  assert.equal(scale.active?.entry.medium, 'gate_megaphone');
  assert.equal(scale.active?.filterChain.earlyReflectionDelaysMs.length, 3);
  assert.deepEqual(scale.active?.filterChain.earlyReflectionDelaysMs, [54, 122, 210]);

  ctrl.stopAll();
  const present = ctrl.playGateVoice('present', 5000, { panHint: 0.1, distanceWu: 10 });
  assert.equal(present.admitted, true);
  assert.equal(present.active?.entry.speakerId, 'forge-marshal');
  assert.equal(present.active?.entry.medium, 'gate_megaphone');

  ctrl.stopAll();
  const archival = ctrl.playGateVoice('archival', 15_000, { panHint: 0.1, distanceWu: 10 });
  assert.equal(archival.admitted, true);
  assert.equal(archival.active?.entry.speakerId, 'forge-marshal');
  assert.equal(archival.active?.entry.medium, 'gate_megaphone');
  assert.equal(archival.active?.entry.voiceIds[0], present.active?.entry.voiceIds[0]);

  const gateChecks = VOICE_IDENTITY_ACOUSTIC_CHECKS.gateVoices;
  assert.ok(gateChecks.archival.spectralCentroidHz < gateChecks.present.spectralCentroidHz);

  if (hasBinary('ffmpeg')) {
    const mPresent = measureVoiceBandBalance(join(ROOT, present.active!.entry.packagedPath));
    const mArchival = measureVoiceBandBalance(join(ROOT, archival.active!.entry.packagedPath));
    assert.ok(
      mArchival.upperDb < mPresent.upperDb - 2.0,
      `Expected archival Gate 47 upper band (${mArchival.upperDb} dB) rolled off vs present (${mPresent.upperDb} dB)`
    );
  }
});

test('the change in the Director’s voice preserves speakerId while measurably shifting acoustic profile, voiceId, and transcript medium', () => {
  const ctrl = new CampaignVoiceController();

  // Pre-change: borrowed Grandmother Gale voice on orbital_telemetry
  const before = ctrl.getDirectorVoiceProfile();
  assert.equal(before.speakerId, 'orbital-director');
  assert.equal(before.changed, false);
  assert.equal(before.state, 'borrowed_gale');
  assert.equal(before.medium, 'orbital_telemetry');
  assert.equal(before.activeVoiceId, 'hpp4J3VqNfWAUOO0d1Us');

  const preLine = ctrl.playContextualLine('au-08-act-of-nature', 1000, { speakerId: 'orbital-director' });
  assert.equal(preLine.admitted, true);
  assert.equal(preLine.active?.entry.id, 'voice:director:au08-pre-change-gale');
  assert.equal(preLine.active?.entry.medium, 'orbital_telemetry');

  // Trigger the canonical Aurelia M8 mid-breath voice revocation
  const changeEvt = ctrl.triggerDirectorVoiceChange(9000);
  assert.equal(changeEvt.speakerId, 'orbital-director');
  assert.equal(changeEvt.previousVoiceId, 'hpp4J3VqNfWAUOO0d1Us');
  assert.equal(changeEvt.nextVoiceId, 'lx89UDneDIMTZMGHnvS1');
  assert.equal(changeEvt.previousMedium, 'orbital_telemetry');
  assert.equal(changeEvt.nextMedium, 'private_close');
  assert.ok(changeEvt.centroidDeltaHz >= 500, `Expected strong centroid shift, got ${changeEvt.centroidDeltaHz} Hz`);
  assert.ok(
    changeEvt.presenceBandDeltaPct >= 20,
    `Expected presence release >=20 pp, got ${changeEvt.presenceBandDeltaPct}`
  );
  assert.equal(changeEvt.midBreathDispatch.active?.entry.directorVoiceState, 'midbreath_shift');

  // Verify the mid-breath timed transcript itself shifts from orbital_telemetry to private_close mid-clip!
  const midCues = changeEvt.midBreathDispatch.active!.entry.timedTranscript;
  assert.equal(midCues[0].medium, 'orbital_telemetry');
  assert.equal(midCues[midCues.length - 1].medium, 'private_close');
  assert.equal(ctrl.getReadableCaptionSnapshot(9500)?.medium, 'orbital_telemetry');
  assert.equal(ctrl.getReadableCaptionSnapshot(12_500)?.medium, 'private_close');

  // Post-change: subsequent Director lines resolve automatically to native_unfiltered voice while preserving speakerId
  const after = ctrl.getDirectorVoiceProfile();
  assert.equal(after.speakerId, 'orbital-director');
  assert.equal(after.changed, true);
  assert.equal(after.state, 'native_unfiltered');
  assert.equal(after.medium, 'private_close');
  assert.equal(after.activeVoiceId, 'lx89UDneDIMTZMGHnvS1');

  const postLine = ctrl.playContextualLine('au-08-act-of-nature', 25_000, { speakerId: 'orbital-director' });
  assert.equal(postLine.admitted, true);
  assert.equal(postLine.active?.entry.id, 'voice:director:au08-post-change-native');
  assert.equal(postLine.active?.entry.speakerId, 'orbital-director');
  assert.equal(postLine.active?.entry.medium, 'private_close');

  // Real ffmpeg band-balance verification on disk confirming measurable acoustic shift between pre-change and post-change MP3s
  if (hasBinary('ffmpeg')) {
    const preSpec = measureVoiceBandBalance(join(ROOT, preLine.active!.entry.packagedPath));
    const postSpec = measureVoiceBandBalance(join(ROOT, postLine.active!.entry.packagedPath));
    assert.ok(
      preSpec.presenceMinusLowDb - postSpec.presenceMinusLowDb >= 6.0,
      `Expected real orbital faceplate presence drop >=6 dB (pre=${preSpec.presenceMinusLowDb} dB, post=${postSpec.presenceMinusLowDb} dB)`
    );
  }
});

test('sound-disabled mode emits an identical readable transcript feed with zero audio handles', () => {
  const runScenario = (soundDisabled: boolean) => {
    const ctrl = new CampaignVoiceController({
      locale: 'en',
      soundDisabled,
      narrativeState: { completedHomeVisits: new Set() },
    });

    const snapshots: Array<ReturnType<CampaignVoiceController['getReadableCaptionSnapshot']>> = [];

    // 1. Optional bark interrupted by urgent order
    ctrl.playEntry('voice:tack:optional-weld-bark', 0);
    snapshots.push(ctrl.getReadableCaptionSnapshot(1200));
    ctrl.interruptWithUrgentOrder(2000, 'voice:yard-clerk:day12-helios-away');
    snapshots.push(ctrl.getReadableCaptionSnapshot(2400));

    // 2. Missed-visit Sweeper line
    ctrl.playContextualLine('shared-b3-very-big-car', 10_000);
    snapshots.push(ctrl.getReadableCaptionSnapshot(12_000));

    // 3. Gate 47 greeting
    ctrl.playGateVoice('present', 20_000);
    snapshots.push(ctrl.getReadableCaptionSnapshot(24_000));

    // 4. Aurelia M8 Director voice change (mid-breath cue check before and after breath!)
    ctrl.triggerDirectorVoiceChange(30_000);
    snapshots.push(ctrl.getReadableCaptionSnapshot(30_800));
    snapshots.push(ctrl.getReadableCaptionSnapshot(34_500));

    const telemetry = ctrl.getTelemetry(45_000);
    const feed = ctrl.renderSilentVoiceFeed(45_000);
    return { snapshots, telemetry, feed };
  };

  const audioOn = runScenario(false);
  const soundOff = runScenario(true);

  // Zero audio handles or ducking ever allocated when soundDisabled: true
  assert.equal(soundOff.telemetry.soundDisabled, true);
  assert.equal(soundOff.telemetry.activeAudioHandleCount, 0);
  assert.equal(soundOff.telemetry.activeDuckSfxDb, 0);
  assert.equal(soundOff.telemetry.activeDuckMusicDb, 0);

  // Exact readable parity: every active caption snapshot and the complete transcript feed match 1-to-1!
  assert.deepEqual(soundOff.snapshots, audioOn.snapshots);
  assert.deepEqual(soundOff.feed, audioOn.feed);
  assert.equal(soundOff.feed.length, 5);
  assert.equal(soundOff.feed[0].status, 'interrupted');
  assert.equal(soundOff.feed[0].spokenCues.length, 1);
  assert.equal(soundOff.feed[1].status, 'completed');
  assert.equal(soundOff.feed[2].speakerId, 'sweeper');
  assert.equal(soundOff.feed[3].mediumBadge, '[GATE 47 MEGAPHONE]');
  assert.equal(soundOff.feed[4].directorVoiceState, 'midbreath_shift');
});

test('all 45 live missions open with a playable lead and no gate greeting before the rescue', () => {
  for (const cmd of Object.values(CAMPAIGN_CATALOG.commands)) {
    for (const mission of cmd.missions) {
      const [lead] = resolveMissionOpeningDispatches(mission.commandId, mission.id);
      const recording = VOICE_LINE_BY_ID.get(lead.voiceCueId ?? '');
      assert.ok(recording, mission.id);
      assert.ok(recording.silentEquivalent.fullText.trim(), mission.id);
      if (mission.id === 'ironbloom-01') assert.equal(lead.speaker, 'Chair Venn');
    }
  }
});
