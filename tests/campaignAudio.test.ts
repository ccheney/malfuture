import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  CAMPAIGN_AUDIO_CUES,
  CAMPAIGN_AUDIO_CUE_MAP,
  CAMPAIGN_AUDIO_SCENES,
  CAMPAIGN_COMMANDS,
  SHARED_ENDING_SCENE_ID,
  STREET_SCORE_AUDITION_CUE,
  buildRequiredCampaignSceneIds,
  isThreeNoteFractureCue,
  resolveCampaignCueUrl,
  resolveDepartureChimeForScene,
  validateCampaignAudioSheet,
} from '../src/engine/campaign/index.js';

const ROOT = resolve(import.meta.dirname, '..');

function repoFileExists(relPath: string): boolean {
  return existsSync(join(ROOT, relPath));
}

test('campaign audio cue sheet validates cleanly with zero issues and every packaged/audition file exists on disk', () => {
  const report = validateCampaignAudioSheet({ fileExists: repoFileExists });
  assert.deepEqual(report.issues, [], `Unexpected audio validation issues: ${JSON.stringify(report.issues, null, 2)}`);
  assert.equal(report.ok, true);
  assert.ok(
    report.stats.existingCues >= 114,
    `Expected >=114 existing packaged cues, got ${report.stats.existingCues}`
  );
  assert.equal(
    report.stats.auditionCues,
    7,
    'Expected exactly 7 #328 audition files (5 chimes + Fracture + street mix)'
  );
  assert.ok(
    report.stats.commissionCues >= 49,
    `Expected >=49 commissioned cues (#346/#347/#348), got ${report.stats.commissionCues}`
  );
  assert.equal(report.stats.totalScenes, 83, 'Expected 83 total scenes covering the entire campaign');
});

test('every italicized packaged music/stinger/SFX ref across all 50 operation sheets and last-lift.md is matched in CAMPAIGN_AUDIO_CUES', () => {
  const musicSet = new Set(
    readdirSync(join(ROOT, 'assets/music'))
      .filter((f) => f.endsWith('.mp3'))
      .map((f) => f.slice(0, -4))
  );
  const stingerSet = new Set(
    readdirSync(join(ROOT, 'assets/music/stingers'))
      .filter((f) => f.endsWith('.mp3'))
      .map((f) => f.slice(0, -4))
  );
  const sfxSet = new Set(
    readdirSync(join(ROOT, 'assets/sfx'))
      .filter((f) => f.endsWith('.mp3'))
      .map((f) => f.slice(0, -4))
  );

  const missing: string[] = [];
  const sheets: string[] = ['docs/campaign/operations/last-lift.md'];
  for (const cmd of CAMPAIGN_COMMANDS) {
    sheets.push(`docs/campaign/operations/${cmd}/home.md`);
    for (let m = 1; m <= 9; m++) {
      sheets.push(`docs/campaign/operations/${cmd}/${String(m).padStart(2, '0')}.md`);
    }
  }

  for (const rel of sheets) {
    const text = readFileSync(join(ROOT, rel), 'utf8');
    for (const match of text.matchAll(/\*([a-z0-9][a-z0-9_-]*)\*/g)) {
      const token = match[1];
      if (musicSet.has(token) && !CAMPAIGN_AUDIO_CUE_MAP.has(`music:${token}`)) {
        missing.push(`${rel} -> music:${token}`);
      } else if (stingerSet.has(token) && !CAMPAIGN_AUDIO_CUE_MAP.has(`stinger:${token}`)) {
        missing.push(`${rel} -> stinger:${token}`);
      } else if (sfxSet.has(token) && !CAMPAIGN_AUDIO_CUE_MAP.has(`sfx:${token}`)) {
        missing.push(`${rel} -> sfx:${token}`);
      }
    }
  }
  assert.deepEqual(missing, [], `Unmatched packaged audio references in campaign prose: ${missing.join(', ')}`);
});

test('three-note departure chime is strictly reserved for the Fracture and rejected everywhere else', () => {
  const fractureCue = CAMPAIGN_AUDIO_CUE_MAP.get('chime:3note:fracture');
  assert.ok(fractureCue && isThreeNoteFractureCue(fractureCue));
  assert.equal(fractureCue.chime?.noteCount, 3);
  assert.equal(fractureCue.chime?.unlockGate, 'fracture_only');

  for (const scene of CAMPAIGN_AUDIO_SCENES) {
    const containsThreeNote = scene.cueIds.some((id) => {
      const cue = CAMPAIGN_AUDIO_CUE_MAP.get(id);
      return cue ? isThreeNoteFractureCue(cue) : false;
    });
    if (scene.sceneId === SHARED_ENDING_SCENE_ID) {
      assert.equal(scene.allowThreeNoteChime, true);
      assert.equal(containsThreeNote, true);
    } else {
      assert.equal(scene.allowThreeNoteChime, false, `${scene.sceneId} must not allow 3-note chime`);
      assert.equal(containsThreeNote, false, `${scene.sceneId} must not reference 3-note chime`);
    }
  }

  // Runtime resolver enforces two-note faction perspectives everywhere prior to the Fracture.
  for (const cmd of CAMPAIGN_COMMANDS) {
    const opening = resolveDepartureChimeForScene('broadcast-1-missing-note', cmd);
    const mission9 = resolveDepartureChimeForScene(`${cmd}-09`, cmd);
    const home = resolveDepartureChimeForScene(`${cmd}-home`, cmd);
    const transfer = resolveDepartureChimeForScene('transfer-0455-ironbloom-to-joint-yard', cmd);
    for (const c of [opening, mission9, home, transfer]) {
      assert.ok(c, `Expected 2-note chime for ${cmd}`);
      assert.equal(c.chime?.noteCount, 2);
      assert.equal(c.chime?.unlockGate, 'campaign_open');
      assert.equal(c.chime?.perspective, cmd);
    }
    const atFracture = resolveDepartureChimeForScene(SHARED_ENDING_SCENE_ID, cmd);
    assert.equal(atFracture?.cueId, 'chime:3note:fracture');
  }

  // Negative test: validator must reject a leaked 3-note chime in Mission 1 or Broadcast 1.
  const leakedScenes = CAMPAIGN_AUDIO_SCENES.map((s) =>
    s.sceneId === 'ironbloom-01' ? { ...s, cueIds: [...s.cueIds, 'chime:3note:fracture'] } : s
  );
  const badReport = validateCampaignAudioSheet({ scenes: leakedScenes });
  assert.equal(badReport.ok, false);
  assert.ok(badReport.issues.some((i) => i.code === 'THREE_NOTE_CHIME_LEAK'));
});

test('validator enforces FoW spatial purity, required scenes, and runtime URL resolution boundaries', () => {
  const required = buildRequiredCampaignSceneIds();
  assert.equal(required.length, 83);

  // Shroud diffuse must never leak voices or chimes.
  const leakyCues = CAMPAIGN_AUDIO_CUES.map((c) =>
    c.cueId === 'chime:2note:glassbone' ? { ...c, spatialVisibility: 'shroud_diffuse' as const } : c
  );
  const badSight = validateCampaignAudioSheet({ cues: leakyCues });
  assert.equal(badSight.ok, false);
  assert.ok(badSight.issues.some((i) => i.code === 'SPATIAL_SIGHT_VIOLATION'));

  // Packaged runtime assets resolve to ./assets/... while docs/ auditions and commissions return null.
  const quietFoundry = CAMPAIGN_AUDIO_CUE_MAP.get('music:quiet-foundry');
  assert.ok(quietFoundry);
  assert.ok(resolveCampaignCueUrl(quietFoundry)?.endsWith('assets/music/quiet-foundry.mp3'));
  assert.equal(resolveCampaignCueUrl(STREET_SCORE_AUDITION_CUE), null);
  const commCue = CAMPAIGN_AUDIO_CUE_MAP.get('comm:score:ironbloom-hall-march');
  assert.ok(commCue);
  assert.equal(resolveCampaignCueUrl(commCue), null);
});

test('audition MP3s, provenance.json, and measured loudness in measurements.json are complete and within budget', () => {
  const audDir = join(ROOT, 'docs/campaign/audio-auditions');
  const provenance = JSON.parse(readFileSync(join(audDir, 'provenance.json'), 'utf8')) as {
    mcpSources: Array<{ sourceId: string; provider: string }>;
    auditionFiles: Array<{ id: string; path: string; noteCount: number; unlockGate: string; sources: string[] }>;
  };
  const measurements = JSON.parse(readFileSync(join(audDir, 'measurements.json'), 'utf8')) as {
    files: Array<{
      id: string;
      path: string;
      role: string;
      noteCount: number;
      unlockGate: string;
      durationSec: number;
      integratedLufs: number;
      truePeakDbfs: number;
      sampleRateHz: number;
      channels: number;
    }>;
  };

  assert.ok(provenance.mcpSources.some((s) => s.provider === 'suno_mcp' && s.sourceId.startsWith('suno:')));
  assert.ok(provenance.mcpSources.some((s) => s.provider === 'elevenlabs_mcp' && s.sourceId.startsWith('elevenlabs:')));
  assert.equal(provenance.auditionFiles.length, 7);
  assert.equal(measurements.files.length, 7);

  for (const m of measurements.files) {
    const abs = join(ROOT, m.path);
    assert.ok(existsSync(abs), `Missing audition MP3 on disk: ${m.path}`);
    assert.ok(statSync(abs).size > 32_000, `Audition MP3 too small: ${m.path}`);
    assert.equal(m.sampleRateHz, 44100);
    assert.equal(m.channels, 2);
    assert.ok(m.truePeakDbfs <= -1.0, `${m.id} true peak ${m.truePeakDbfs} dBFS must stay <= -1.0 dBFS`);
    assert.ok(m.integratedLufs >= -21.0 && m.integratedLufs <= -14.0, `${m.id} LUFS ${m.integratedLufs} out of range`);
    if (m.role === 'fracture_3note_chime') {
      assert.equal(m.noteCount, 3);
      assert.equal(m.unlockGate, 'fracture_only');
    } else {
      assert.equal(m.noteCount, 2);
      assert.equal(m.unlockGate, 'campaign_open');
    }
  }
});
