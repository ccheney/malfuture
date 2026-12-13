import { test } from 'vitest';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { SFX_MANIFEST } from '../src/engine/audio.js';
import { MovementAudio } from '../src/engine/movementAudio.js';
import { Simulation } from '../src/game/simulation.js';
import { CacheVaultSystem } from '../src/game/cacheVaultSystem.js';
import { emitWorldAudio } from '../src/game/worldSystemHelpers.js';

test('every registered effect asset ships, and literal simulation cues have a playback route', () => {
  const root = join(import.meta.dirname, '..');
  for (const [cue, entry] of Object.entries(SFX_MANIFEST)) {
    assert.ok(entry.urls.length, cue);
    for (const url of entry.urls) assert.ok(existsSync(join(root, url)), url);
  }
  const source = readFileSync(join(root, 'src/main.ts'), 'utf8');
  const dispatcher = source.slice(
    source.indexOf('const dispatchAudioCues'),
    source.indexOf('const sharedCueCallbacks')
  );
  const game = join(root, 'src/game');
  for (const file of readdirSync(game, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts')) continue;
    const code = readFileSync(join(game, file), 'utf8');
    for (const match of code.matchAll(
      /(?:_emitAudio|pushAudioEvent)(?:\?\.)?\('([\w_]+)'|_emitAudioEvent(?:\?\.)?\(\{\s*kind: '([\w_]+)'/g
    )) {
      const kind = match[1] ?? match[2];
      if (kind === 'bridge_destroyed') {
        assert.ok(code.includes("this._emitAudio('bridge_collapse'"), 'bridge destruction shares the collapse sound');
        continue;
      }
      assert.ok(dispatcher.includes("case '" + kind + "':"), file + ' emits unhandled ' + kind);
    }
  }
});

test('a cache reward cannot replace its sound with the loot type', () => {
  const sim = new Simulation({ enableAI: false, seed: 814 });
  const collector = sim.units[0];
  assert.ok(collector && sim.caches instanceof CacheVaultSystem);
  sim.drainAudioEvents();
  sim.caches._applyCacheReward(
    {
      id: 100,
      kind: 'alloy_pallet',
      amount: 5,
      x: collector.x,
      y: 0,
      z: collector.z,
      armed: false,
      isDropPod: false,
      dropAnim: 0,
      fuseTimer: 0,
      collected: false,
      phase: 0,
    },
    collector
  );
  assert.equal(
    sim.drainAudioEvents().filter((e) => e.kind === 'cache_pickup' && e.cacheKind === 'alloy_pallet').length,
    1
  );
  const seen: unknown[] = [];
  emitWorldAudio({ _emitAudioEvent: (ev) => seen.push(ev.kind) }, 'cache_pickup', { kind: 'nano_kit' });
  assert.deepEqual(seen, ['cache_pickup']);
});

test('shield absorption, break, repairs and projectile impacts have distinct sounds', () => {
  const sim = new Simulation({ enableAI: false, seed: 815 });
  const tank = sim.spawnUnit(0, 'tank', 100, 100);
  assert.ok(tank);
  sim.drainAudioEvents();
  tank.shieldHp = tank.maxShieldHp = 30;
  sim.damageUnit(tank, 5);
  sim.damageUnit(tank, 50);
  const seq = sim._netEventSeq;
  for (const type of ['repair_spark', 'impact', 'airlift', 'pounce_leap'])
    sim.pushEffect({ type, x: 10, y: 1, z: 12, life: 0.3, maxLife: 0.3 });
  const cues = sim.drainAudioEvents().map((e) => e.kind);
  for (const cue of ['aegis_pulse', 'shield_break', 'repair_weld', 'impact_metal', 'airlift', 'pounce'])
    assert.equal(cues.filter((k) => k === cue).length, 1, cue);
  assert.ok(
    !sim.packNetSnapshot(seq).events?.some((e) => e.k === 'aud'),
    'replicated effects need no second sound packet'
  );
});

test('movement follows visible acceleration once for a nearby group and stays quiet under fog or cloak', () => {
  const sim = new Simulation({ enableAI: false, seed: 816 });
  const tank = sim.spawnUnit(1, 'tank', 92, 92);
  const scout = sim.spawnUnit(1, 'scout', 96, 96);
  assert.ok(tank && scout);
  sim.units = [tank, scout];
  const audio = new MovementAudio();
  const played: string[] = [];
  const tick = (visible: boolean) => {
    sim.time += 0.15;
    audio.update(sim, false, () => visible, 90, 90, {
      playExpansionSfx: (cue) => {
        played.push(cue);
        return true;
      },
    });
  };
  tick(true);
  tank.x += 1;
  scout.x += 1;
  tick(false);
  tank.cloaked = scout.cloaked = true;
  tick(true);
  assert.deepEqual(played, []);
  tank.cloaked = scout.cloaked = false;
  tank.x += 1;
  scout.x += 1;
  tick(true);
  tank.x += 1;
  tick(true);
  assert.deepEqual(played, ['vehicle_move']);
});
