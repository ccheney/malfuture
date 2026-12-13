import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  BattleEnvelope,
  blastCue,
  collectBattleActivity,
  FOG_HEARING_RANGE,
  SHROUD_HEARING_RANGE,
} from '../src/engine/acoustics/battle.js';
import { measureTake } from '../src/engine/acoustics/transients.js';
import { Flybys } from '../src/engine/acoustics/flyby.js';
import { enqueueLocalSound } from '../src/game/sim/effectAudio.js';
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

test('small armor hits get a separate sound and simultaneous destruction keeps its full impact', () => {
  assert.equal(blastCue({ size: 'small', blastKind: 'heavy_armor' }), 'armor_hit');
  assert.equal(blastCue({ size: 'large', blastKind: 'heavy_armor' }), 'heavy_armor');
  assert.equal(blastCue({ size: 'small', blastKind: 'air_crash' }), 'air_crash');
  assert.equal(blastCue({ big: true }), true);
});

test('transient matching ignores silence, preserves attack detail, and does not level up ambient work', () => {
  const data = new Float32Array(48000);
  const buffer = {
    sampleRate: 48000,
    numberOfChannels: 1,
    getChannelData: () => data,
    length: data.length,
    duration: 1,
  };
  assert.equal(measureTake('shot_shell', buffer), undefined);
  for (let k = 9600; k < 14400; k++) data[k] = 0.12 * Math.sin(k * 0.13);
  const original = data.slice();
  const quiet = measureTake('shot_shell', buffer);
  assert.ok(quiet);
  assert.deepEqual(data, original);
  assert.ok(quiet.offset > 0.18 && quiet.offset < 0.2);
  assert.ok(quiet.duration > 0.2 && quiet.duration < 0.26);
  for (let k = 0; k < data.length; k++) data[k] *= 2;
  const loud = measureTake('shot_shell', buffer);
  assert.ok(loud);
  assert.ok(Math.abs(loud.gain * 2 - quiet.gain) < 1e-4);
  for (const key of ['harvest', 'scrap_sift', 'convoy', 'battle_rumble', 'order_move'])
    assert.equal(measureTake(key, buffer), undefined);
});

test('a close pass uses two visible observations, a single group sound, and no hidden endpoints', () => {
  const flight = new Flybys();
  const passes = Array.from({ length: 150 }, (_, i) => ({
    x: 144,
    z: 150 + i * 0.025,
    y: 5,
    type: 'missile',
    get tx(): never {
      throw new Error('read target');
    },
    get startZ(): never {
      throw new Error('read launch point');
    },
  }));
  const step = (t: number, x: number, canSee: boolean, zoom = 22) => {
    for (const p of passes) p.x = x;
    return flight.collect(
      passes,
      t,
      { ...ear, height: zoom },
      () => canSee,
      () => 1
    );
  };
  assert.equal(step(0, 144, false), undefined);
  assert.equal(step(0.05, 145.5, true), undefined);
  assert.equal(step(0.1, 147, false), undefined);
  assert.equal(step(0.15, 148.5, true), undefined);
  assert.equal(step(0.2, 150, true), undefined);
  assert.equal(step(1, 144, true), undefined);
  const pass = step(1.05, 145.5, true);
  assert.ok(pass && pass.vx > 29 && pass.vz === 0 && pass.level === 1 && pass.elevation === 4);
  assert.equal(step(1.1, 147, true), undefined);
  const other = { type: 'shell', x: 149, y: 6, z: 150 };
  assert.equal(
    flight.collect([other], 2, { ...ear, height: 90 }, yes, () => 0),
    undefined
  );
  assert.equal(
    flight.collect([other], 3, { ...ear, height: 90 }, yes, () => 0),
    undefined
  );
});

test('background effects cannot crowd an alert, major hit or fresh combat out of the local bus', () => {
  const events: SimBusAudioEvent[] = [];
  const alert = { kind: 'announce', cue: 'under_attack' };
  const loss = { kind: 'explosion', size: 'large', blastKind: 'heavy_armor' };
  enqueueLocalSound(events, alert);
  for (let i = 0; i < 270; i++) {
    enqueueLocalSound(events, { kind: 'repair_weld' });
    enqueueLocalSound(events, shot(i));
    if (i === 4) enqueueLocalSound(events, loss);
    enqueueLocalSound(events, { kind: 'scrap_sift' });
  }
  assert.equal(events.length, 64);
  assert.equal(events[0], alert);
  assert.equal(events[1], loss);
  assert.equal(events.filter((e) => e.kind === 'weapon').length, 62);
  assert.equal(events.at(-1)?.wx, ear.x + 269);
  enqueueLocalSound(events, { kind: 'orbital_impact' });
  assert.equal(events.length, 64);
  assert.equal(events[2].wx, ear.x + 209);
  assert.equal(events.at(-1)?.kind, 'orbital_impact');
});
