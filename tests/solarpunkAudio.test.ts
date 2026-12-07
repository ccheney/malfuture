import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DISCOVERY_STINGERS,
  MAP_INTRO_STINGERS,
  MusicEngine,
  SOUNDTRACK_CATALOG,
  THEME_MUSIC_PACKS,
  TRACK_MAP,
  listAmbientSoundtrackTracks,
  resolveDiscoveryStinger,
  resolveIntroStinger,
} from '../src/engine/music.js';
import {
  AMBIENCE_BED_IDS,
  AMBIENCE_BED_MEASURED_RMS_DBFS,
  AMBIENCE_LOOP_CROSSFADE_SEC,
  AMBIENCE_ONESHOT_GAIN_TRIM,
  AMBIENCE_ONESHOT_IDS,
  AMBIENCE_ONESHOT_URLS,
  SOUND_BED_URLS,
  collectMapAmbienceBeds,
  resolveOneShotForBed,
  resolveSoundBedKind,
  resolveThemeAmbienceBed,
  selectAmbienceSlotAssignments,
} from '../src/engine/ambienceAudio.js';
import { mp3DurationSeconds } from './helpers.js';
import { overrideGlobals } from './uiBatchHelpers.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

const SOLARPUNK_TRACK_IDS = [
  'solarpunk-canopy-morning',
  'solarpunk-sunwell-stillness',
  'solarpunk-helios-vanguard',
  'solarpunk-solstice-surge',
  'solarpunk-equinox-reckoning',
] as const;

const SOLARPUNK_BED_IDS = ['solarpunk_breeze', 'solarpunk_canal', 'solarpunk_commons', 'solarpunk_turbine'] as const;

const SOLARPUNK_ONESHOT_IDS = ['sp_chime', 'sp_bird'] as const;

function withMockAudio<T>(fn: () => T): T {
  const restore = overrideGlobals({
    Audio: function SolarpunkStubAudio(this: Record<string, unknown>) {
      this.src = '';
      this.volume = 1;
      this.paused = true;
      this.dataset = {};
      this.addEventListener = () => {};
      this.pause = () => {
        this.paused = true;
      };
      this.play = () => {
        this.paused = false;
        return Promise.resolve();
      };
    },
  });
  try {
    return fn();
  } finally {
    restore();
  }
}

interface MusicEnginePriv {
  _resolvePool(mode: string, preferMapSlots?: boolean): string[];
  _resolveAllTracksPool(): string[];
  _clearErrorRetryTimer(): void;
}

const musicPriv = (m: MusicEngine): MusicEnginePriv => m as unknown as MusicEnginePriv;

test('Helios Commons soundtrack catalog, theme pack, intro stinger, and discovery stingers are wired', () => {
  for (const id of SOLARPUNK_TRACK_IDS) {
    const tr = TRACK_MAP[id];
    assert.ok(tr, `Missing Solarpunk track "${id}"`);
    assert.equal(tr.themeScope, 'solarpunk', `${id} must declare themeScope: 'solarpunk'`);
    assert.equal(tr.available, true, `${id} must be available`);
  }

  assert.equal(TRACK_MAP['solarpunk-canopy-morning'].mood, 'ambient');
  assert.equal(TRACK_MAP['solarpunk-canopy-morning'].bpm, 100);
  assert.equal(TRACK_MAP['solarpunk-sunwell-stillness'].mood, 'ambient');
  assert.equal(TRACK_MAP['solarpunk-sunwell-stillness'].beatless, true);
  assert.equal(TRACK_MAP['solarpunk-sunwell-stillness'].bpm, 76);
  assert.equal(TRACK_MAP['solarpunk-helios-vanguard'].mood, 'battle');
  assert.equal(TRACK_MAP['solarpunk-helios-vanguard'].bpm, 132);
  assert.equal(TRACK_MAP['solarpunk-solstice-surge'].mood, 'cataclysm');
  assert.equal(TRACK_MAP['solarpunk-solstice-surge'].bpm, 140);
  assert.equal(TRACK_MAP['solarpunk-equinox-reckoning'].mood, 'cataclysm');
  assert.equal(TRACK_MAP['solarpunk-equinox-reckoning'].bpm, 144);

  const mapSlot = SOUNDTRACK_CATALOG.maps.helios_commons;
  assert.ok(mapSlot, 'helios_commons must exist in SOUNDTRACK_CATALOG.maps');
  assert.equal(mapSlot.exclusivePool, true);
  assert.equal(mapSlot.ambient, 'solarpunk-canopy-morning');
  assert.equal(mapSlot.beatless, 'solarpunk-sunwell-stillness');
  assert.equal(mapSlot.battle, 'solarpunk-helios-vanguard');
  assert.deepEqual(mapSlot.cataclysm, ['solarpunk-solstice-surge', 'solarpunk-equinox-reckoning']);

  const pack = THEME_MUSIC_PACKS.solarpunk_commons;
  assert.ok(pack, 'solarpunk_commons must exist in THEME_MUSIC_PACKS');
  assert.equal(pack.exclusivePool, true);
  assert.equal(pack.ambient, 'solarpunk-canopy-morning');
  assert.equal(pack.beatless, 'solarpunk-sunwell-stillness');
  assert.equal(pack.battle, 'solarpunk-helios-vanguard');

  const intro = MAP_INTRO_STINGERS.helios_commons;
  assert.ok(intro, 'helios_commons must exist in MAP_INTRO_STINGERS');
  assert.equal(intro.id, 'intro-helios_commons');
  assert.equal(intro.ambientTrack, 'solarpunk-canopy-morning');
  assert.equal(intro.bpm, TRACK_MAP['solarpunk-canopy-morning'].bpm);
  assert.equal(resolveIntroStinger('helios_commons').id, 'intro-helios_commons');
  assert.equal(resolveIntroStinger('procedural', 'solarpunk_commons').id, 'intro-helios_commons');

  assert.equal(resolveDiscoveryStinger('sp_helios_conservatory')?.id, 'sp-supertree');
  assert.equal(resolveDiscoveryStinger('sp_waterwheel_aqueduct')?.id, 'sp-waterwheel');
  assert.equal(resolveDiscoveryStinger('sp_artisan_market')?.id, 'sp-market');
  for (const id of ['sp-supertree', 'sp-waterwheel', 'sp-market']) {
    assert.ok(
      DISCOVERY_STINGERS.some((s) => s.id === id),
      `DISCOVERY_STINGERS must include ${id}`
    );
  }
});

test('Solarpunk music pool is strictly isolated in both directions (zero cyberpunk on helios_commons, zero solarpunk elsewhere)', () => {
  withMockAudio(() => {
    const music = new MusicEngine();
    const priv = musicPriv(music);
    try {
      // 1. Default jukebox listing and menu pool exclude Solarpunk tracks
      const defaultAmbient = listAmbientSoundtrackTracks(true);
      assert.ok(
        defaultAmbient.every((t) => TRACK_MAP[t.id]?.themeScope !== 'solarpunk'),
        'listAmbientSoundtrackTracks() must exclude Solarpunk tracks by default'
      );
      const spOnlyAmbient = listAmbientSoundtrackTracks(true, 'solarpunk');
      assert.deepEqual(
        spOnlyAmbient.map((t) => t.id),
        ['solarpunk-canopy-morning', 'solarpunk-sunwell-stillness']
      );

      for (const mode of ['menu', 'ambient', 'beatless', 'battle', 'cataclysm'] as const) {
        const menuPool = priv._resolvePool(mode);
        assert.ok(
          menuPool.every((id) => TRACK_MAP[id]?.themeScope !== 'solarpunk'),
          `Menu/default pool (${mode}) must never include Solarpunk tracks`
        );
      }

      // 2. Every cyberpunk map + procedural map never receives Solarpunk tracks
      const nonSolarpunkMaps = [
        ...Object.keys(SOUNDTRACK_CATALOG.maps).filter((id) => id !== 'helios_commons'),
        'procedural',
      ];
      for (const mapId of nonSolarpunkMaps) {
        music.setContext({ mode: 'ambient', mapId, factionId: 'ironbloom', themeMusic: '' });
        for (const poolMode of ['ambient', 'beatless', 'battle', 'cataclysm'] as const) {
          const pool = priv._resolvePool(poolMode);
          assert.ok(pool.length > 0, `${mapId}:${poolMode} must be non-empty`);
          assert.ok(
            pool.every((id) => TRACK_MAP[id]?.themeScope !== 'solarpunk'),
            `${mapId}:${poolMode} must never leak Solarpunk tracks`
          );
        }
        assert.ok(
          priv._resolveAllTracksPool().every((id) => TRACK_MAP[id]?.themeScope !== 'solarpunk'),
          `${mapId} shuffle pool must never leak Solarpunk tracks`
        );
      }

      // 3. Helios Commons receives ONLY Solarpunk tracks across every mode, jukebox catalog, and next/prev track
      music.unlock();
      music.setContext({
        mode: 'ambient',
        mapId: 'helios_commons',
        factionId: 'ironbloom',
        themeMusic: 'solarpunk_commons',
      });

      const ambStartPool = priv._resolvePool('ambient', true);
      assert.deepEqual(ambStartPool, ['solarpunk-canopy-morning', 'solarpunk-sunwell-stillness']);
      const ambShuffled = priv._resolvePool('ambient', false);
      assert.deepEqual([...ambShuffled].sort(), ['solarpunk-canopy-morning', 'solarpunk-sunwell-stillness']);
      assert.deepEqual(priv._resolvePool('beatless'), ['solarpunk-sunwell-stillness']);

      const battleStartPool = priv._resolvePool('battle', true);
      assert.equal(battleStartPool[0], 'solarpunk-helios-vanguard');
      assert.equal(battleStartPool.length, 3);
      assert.ok(battleStartPool.every((id) => TRACK_MAP[id]?.themeScope === 'solarpunk'));

      const battleShuffled = priv._resolvePool('battle', false);
      assert.deepEqual([...battleShuffled].sort(), [
        'solarpunk-equinox-reckoning',
        'solarpunk-helios-vanguard',
        'solarpunk-solstice-surge',
      ]);

      const catPool = priv._resolvePool('cataclysm');
      assert.equal(catPool.length, 3);
      assert.equal(catPool[2], 'solarpunk-helios-vanguard');
      assert.ok(catPool.every((id) => TRACK_MAP[id]?.themeScope === 'solarpunk'));

      const spCatalog = music.getCatalog();
      assert.equal(spCatalog.length, 2);
      assert.ok(spCatalog.every((t) => TRACK_MAP[t.id]?.themeScope === 'solarpunk'));
      assert.equal(music.getState().totalTracks, 2);

      for (let i = 0; i < 6; i++) {
        music.nextTrack();
        assert.equal(
          TRACK_MAP[music.getState().trackId]?.themeScope,
          'solarpunk',
          'nextTrack() on helios_commons must stay inside Solarpunk pool'
        );
      }

      // Intro pad & hand-over stay strictly Solarpunk even if an unrelated themeMusic string is passed
      music.startIntroPad({ mapId: 'helios_commons', themeMusic: 'frontier_rust', factionId: 'ironbloom' });
      assert.equal(music.getState().trackId, 'solarpunk-sunwell-stillness');
      music.openIntroAmbient({ mapId: 'helios_commons', themeMusic: 'frontier_rust', factionId: 'ironbloom' });
      assert.equal(music.getState().trackId, 'solarpunk-canopy-morning');

      // 4. Leaving helios_commons back to menu restores cyberpunk catalog with zero Solarpunk leakage
      music.setContext({ mode: 'menu', factionId: 'ironbloom' });
      assert.ok(
        music.getCatalog().every((t) => TRACK_MAP[t.id]?.themeScope !== 'solarpunk'),
        'Returning to menu must restore non-Solarpunk catalog'
      );
      assert.ok(
        priv._resolveAllTracksPool().every((id) => TRACK_MAP[id]?.themeScope !== 'solarpunk'),
        'Returning to menu must reset all-tracks shuffle bag away from Solarpunk'
      );
    } finally {
      priv._clearErrorRetryTimer();
    }
  });
});

test('Solarpunk spatial ambience beds, kit mappings, district isolation, and one-shots are wired', () => {
  for (const bed of SOLARPUNK_BED_IDS) {
    assert.ok(AMBIENCE_BED_IDS.includes(bed), `Missing bed id ${bed}`);
    assert.ok(SOUND_BED_URLS[bed], `Missing bed URL for ${bed}`);
    assert.ok(Number.isFinite(AMBIENCE_BED_MEASURED_RMS_DBFS[bed]), `Missing measured RMS for ${bed}`);
  }
  for (const kind of SOLARPUNK_ONESHOT_IDS) {
    assert.ok(AMBIENCE_ONESHOT_IDS.includes(kind), `Missing one-shot id ${kind}`);
    assert.ok(AMBIENCE_ONESHOT_URLS[kind], `Missing one-shot URL for ${kind}`);
    assert.ok(AMBIENCE_ONESHOT_GAIN_TRIM[kind] > 0 && AMBIENCE_ONESHOT_GAIN_TRIM[kind] <= 1);
  }

  assert.equal(resolveThemeAmbienceBed('solarpunk_garden'), 'solarpunk_breeze');
  assert.equal(resolveSoundBedKind('amb_sp_conservatory'), 'solarpunk_commons');
  assert.equal(resolveSoundBedKind('amb_sp_waterwheel'), 'solarpunk_canal');
  assert.equal(resolveSoundBedKind('amb_sp_market'), 'solarpunk_commons');
  assert.equal(resolveSoundBedKind('amb_sp_turbine'), 'solarpunk_turbine');
  assert.equal(resolveSoundBedKind('amb_sp_garden'), 'solarpunk_breeze');
  assert.equal(resolveSoundBedKind('amb_sp_transit'), 'solarpunk_commons');

  assert.equal(resolveOneShotForBed('solarpunk_breeze'), 'sp_bird');
  assert.equal(resolveOneShotForBed('solarpunk_commons'), 'sp_chime');
  assert.equal(resolveOneShotForBed('solarpunk_canal'), null);
  assert.equal(resolveOneShotForBed('solarpunk_turbine'), null);

  const solarpunkMap = {
    seed: 24101,
    mapTheme: { ambience: 'solarpunk_garden' },
    ambientEmitters: [{ x: 100, z: 100, kind: 'solarpunk_canal', sound: 'amb_sp_waterwheel', intensity: 0.9 }],
    sceneSites: [
      { id: 's1', kitId: 'sp_helios_conservatory', x: 96, z: 96, sound: 'amb_sp_conservatory', state: 'intact' },
      { id: 's2', kitId: 'sp_wind_ridge', x: 112, z: 96, sound: 'amb_sp_turbine', state: 'intact' },
    ],
    urbanDistricts: [{ id: 'd1', kind: 'civic', cx: 102, cz: 104, radius: 18 }],
  };
  const beds = collectMapAmbienceBeds(solarpunkMap);
  assert.ok(
    beds.every((b) => b.startsWith('solarpunk_')),
    `Helios Commons must only load Solarpunk ambience beds, got: ${beds.join(', ')}`
  );

  const assigned = selectAmbienceSlotAssignments(
    {
      map: solarpunkMap,
      sim: { weather: { enabled: true, type: 'clear' } },
      camera: { targetX: 100, targetZ: 100, height: 42, yaw: 0 },
    },
    6
  );
  assert.ok(assigned.length >= 3);
  assert.ok(
    assigned.every((c) => c.bedKind.startsWith('solarpunk_')),
    `Helios Commons slots must never pick cyberpunk beds, got: ${assigned.map((c) => c.bedKind).join(', ')}`
  );
});

test('All 15 Solarpunk MP3 audio assets exist on disk and meet MALFUTURE size & duration constraints', () => {
  // 5 full music tracks (> 1 MB each)
  for (const id of SOLARPUNK_TRACK_IDS) {
    const rel = TRACK_MAP[id].url.replace(/^\.\//, '');
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing Solarpunk music track on disk: ${rel}`);
    const stat = fs.statSync(abs);
    assert.ok(stat.size > 1_000_000, `Music track ${rel} must be > 1 MB (got ${stat.size} bytes)`);
  }

  // 1 intro stinger (> 50 KB, 4.4 to 8.4 s)
  const introRel = MAP_INTRO_STINGERS.helios_commons.url.replace(/^\.\//, '');
  const introAbs = path.join(ROOT, introRel);
  assert.ok(fs.existsSync(introAbs), `Missing intro stinger on disk: ${introRel}`);
  const introStat = fs.statSync(introAbs);
  assert.ok(introStat.size > 50_000, `Intro stinger ${introRel} must be > 50 KB (got ${introStat.size} bytes)`);
  const introSec = mp3DurationSeconds(fs.readFileSync(introAbs));
  assert.ok(
    introSec >= 4.4 && introSec <= 8.4,
    `Intro stinger ${introRel} runs ${introSec.toFixed(2)} s (expected 4.4-8.4 s)`
  );

  // 3 discovery stingers (1.5 to 2.5 s)
  for (const id of ['sp-supertree', 'sp-waterwheel', 'sp-market']) {
    const spec = DISCOVERY_STINGERS.find((s) => s.id === id);
    assert.ok(spec);
    const rel = spec.url.replace(/^\.\//, '');
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing discovery stinger on disk: ${rel}`);
    const sec = mp3DurationSeconds(fs.readFileSync(abs));
    assert.ok(sec >= 1.5 && sec <= 2.5, `Discovery stinger ${rel} runs ${sec.toFixed(2)} s (expected 1.5-2.5 s)`);
  }

  // 4 ambience looping beds (20 to 30 s)
  for (const bed of SOLARPUNK_BED_IDS) {
    const rel = SOUND_BED_URLS[bed].replace(/^\.\//, '');
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing Solarpunk ambience bed on disk: ${rel}`);
    const sec = mp3DurationSeconds(fs.readFileSync(abs));
    assert.ok(sec >= 20 && sec <= 30, `Ambience bed ${rel} runs ${sec.toFixed(2)} s (expected 20-30 s)`);
    assert.ok(sec > 4 * AMBIENCE_LOOP_CROSSFADE_SEC, `Ambience bed ${rel} must exceed 4x crossfade duration`);
  }

  // 2 ambience one-shots (1.5 to 5 s)
  for (const kind of SOLARPUNK_ONESHOT_IDS) {
    const rel = AMBIENCE_ONESHOT_URLS[kind].replace(/^\.\//, '');
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing Solarpunk one-shot on disk: ${rel}`);
    const sec = mp3DurationSeconds(fs.readFileSync(abs));
    assert.ok(sec >= 1.5 && sec <= 5, `Ambience one-shot ${rel} runs ${sec.toFixed(2)} s (expected 1.5-5 s)`);
  }
});
