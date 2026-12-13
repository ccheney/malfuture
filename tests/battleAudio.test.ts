import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  BattleEnvelope,
  collectBattleActivity,
  FOG_HEARING_RANGE,
  SHROUD_HEARING_RANGE,
} from '../src/engine/acoustics/battle.js';
import type { SimBusAudioEvent } from '../src/game/simulation.js';

const ear = { x: 150, z: 150, yaw: 0, height: 30 };
const yes = () => true;
const no = () => false;
const shot = (offset: number): SimBusAudioEvent => ({
  kind: 'weapon',
  wx: ear.x + offset,
  wz: ear.z,
  team: 1,
  faction: 'glassbone',
  weaponType: 'rail',
});
const silent = { shroud: 0, fog: 0, direction: 0, visible: 0 };

test('black terrain can produce only a delayed unlocated rumble for nearby combat', () => {
  const a = collectBattleActivity([shot(15), shot(12)], ear, no, no);
  const b = collectBattleActivity(
    Array.from({ length: 80 }, () => Object.freeze({ ...shot(-51), kind: 'explosion', team: 3, faction: 'chitin' })),
    { ...ear, yaw: Math.PI / 2 },
    no,
    no
  );
  assert.deepEqual(a, { ...silent, shroud: 2 });
  assert.deepEqual(b, a);
  const env = new BattleEnvelope();
  env.add(0, a);
  assert.equal(env.mix(0.1, 24).rumble, 0);
  const active = env.mix(0.75, 24);
  assert.ok(active.rumble > 0);
  assert.deepEqual({ ...active, rumble: 0 }, { rumble: 0, reports: 0, pan: 0, pressure: 0 });
  assert.deepEqual(env.mix(1.35, 100), active, 'zooming over a hidden fight cannot expose detail');
  assert.equal(env.mix(2.5, 24).rumble, 0);
  const boundary = shot(SHROUD_HEARING_RANGE);
  assert.deepEqual(collectBattleActivity([boundary, shot(125)], ear, no, no), silent);
});

test('isolated incidents, private work, secondary sparks and malformed events do not identify hidden units', () => {
  const env = new BattleEnvelope();
  const one = collectBattleActivity([shot(14)], ear, no, no);
  env.add(0, one);
  env.add(2, one);
  assert.equal(env.mix(2.65, 30).rumble, 0);
  env.add(2.8, one);
  assert.ok(env.mix(3.5, 30).rumble > 0, 'events split across two packets can still make a battle audible');
  const events = [
    'crater_impact',
    'repair_weld',
    'impact_metal',
    'scrap_sift',
    'unload',
    'unit_ready',
    'factory_bay_rollout',
    'announce',
    'harvest_spark',
    'rocket_launch',
    'drone_return',
  ].map((kind) => ({ ...shot(1), kind }));
  assert.deepEqual(
    collectBattleActivity([...events, shot(NaN), shot(Infinity), { kind: 'weapon' }], ear, no, no),
    silent
  );
  assert.deepEqual(collectBattleActivity(events, ear, no, yes), silent);
  assert.deepEqual(
    collectBattleActivity([{ ...shot(-15), tx: 175, tz: 155 }], ear, (x) => x > 150, yes),
    silent,
    'a visible beam endpoint is already played'
  );
});

test('explored fog has coarse direction and reach, without an exact emitter or team', () => {
  const hear = (offset: number, yaw = 0) => collectBattleActivity([shot(offset)], { ...ear, yaw }, no, yes);
  assert.deepEqual(hear(10), hear(30));
  assert.equal(hear(10).direction, 1);
  assert.equal(hear(10, Math.PI).direction, -1);
  assert.equal(hear(10, Math.PI / 2).direction, 0);
  assert.ok(hear(65).fog < hear(30).fog && hear(65).fog > 0);
  assert.deepEqual(hear(FOG_HEARING_RANGE), silent);
  const env = new BattleEnvelope();
  env.add(2, hear(-10));
  const mix = env.mix(2.3, 22);
  assert.ok(mix.pan < 0 && mix.pan >= -0.46 && mix.reports > 0);
  const visible = collectBattleActivity([shot(10)], ear, yes, () => {
    throw new Error('explored check for visible sound');
  });
  assert.equal(visible.fog + visible.shroud, 0);
  assert.ok(visible.visible > 0);
});
