import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { AcousticField, type AcousticView } from '../src/engine/acoustics/field.js';
import { propagation, doppler } from '../src/engine/acoustics/propagation.js';
import { CombatClusters, groupGain, groupWidth } from '../src/engine/acoustics/clusters.js';
import { selectAmbienceSlotAssignments } from '../src/engine/ambienceAudio.js';
import { MovementAudio, type Motor } from '../src/engine/movementAudio.js';
import type { Simulation } from '../src/game/simulation.js';
import { BIOME } from '../src/game/map/constants.js';

const ear = { x: 5, z: 5, height: 22, yaw: 0 };
const air = { transmission: 1, cutoff: 18000, hardness: 0.25, detour: 0 };
const source = { x: 30, z: 5, heavy: true, range: 190 };

test('distance shifts energy toward reflections before the impact fades out of range', () => {
  const [near, mid, far] = [4, 42, 115].map((x) => propagation(ear, { ...source, x: ear.x + x }, air));
  assert.ok(near.direct > mid.direct && mid.direct > far.direct);
  assert.ok(near.direct > near.wet * 5 && far.direct < far.wet);
  assert.ok(far.gain > near.gain * 0.2);
  assert.ok(near.delay === 0 && mid.delay > 0.12 && far.delay > 0.4);
  assert.ok(near.cutoff > 12000 && far.cutoff < 2200);
  const edge = propagation(ear, { ...source, x: ear.x + source.range }, air);
  assert.equal(edge.audible, false);
  const global = propagation(ear, { ...source, x: 400, floor: 1 }, air);
  assert.ok(global.audible && global.delay <= 0.48);
});

test('camera yaw, height and source height place sounds relative to the view', () => {
  const ground = propagation(ear, source, air);
  const rotated = (yaw: number) => propagation({ ...ear, yaw }, source, air);
  assert.ok(ground.pan > 0 && rotated(Math.PI).pan < 0);
  assert.ok(rotated(Math.PI / 2).back < 0 && rotated(-Math.PI / 2).back > 0);
  const high = propagation({ ...ear, height: 95 }, source, air);
  assert.ok(high.pan < ground.pan && high.gain < ground.gain && high.cutoff < ground.cutoff);
  assert.ok(ground.y < 0 && propagation(ear, { ...source, elevation: 7 }, air).y > 0);
  assert.ok(doppler(-14) > 1 && doppler(14) < 1 && doppler(0) === 1);
  assert.ok(doppler(-10000) < 1.1 && doppler(10000) > 0.9);
});

test('visible ridges, structures and props have distinct losses, edges and probe budgets', () => {
  const field = new AcousticField();
  const size = 40;
  const heights = new Float32Array(size * size);
  const biomes = new Uint8Array(size * size);
  const buildingGrid = new Uint8Array(size * size);
  const propGrid = new Uint8Array(size * size);
  let hidden = false;
  const view = {
    map: { size, heights, biomes },
    localTeam: 0,
    pathfinder: { buildingGrid, propGrid },
    fog: { isWorldVisible: (x: number) => !hidden || x < 12 || x > 18 },
  } as unknown as AcousticView;
  let time = 0;
  function probe() {
    field.begin(view, false, ear, ++time, 0);
    return field.trace(ear, source.x, source.z, 0);
  }
  const clear = probe();
  const i = 2 * size + 7;
  propGrid[i] = 1;
  const prop = probe();
  buildingGrid[i] = 1;
  const edge = probe();
  buildingGrid[i - size] = buildingGrid[i + 2 * size] = 1;
  const wall = probe();
  heights[i] = 6;
  biomes[i] = BIOME.CLIFF;
  const ridge = probe();
  assert.ok(clear.transmission > prop.transmission && prop.transmission > edge.transmission);
  assert.ok(edge.transmission > wall.transmission && wall.transmission > ridge.transmission);
  assert.ok(edge.cutoff > wall.cutoff && ridge.cutoff < wall.cutoff);
  assert.ok(wall.detour > edge.detour && edge.detour > 0);
  hidden = true;
  assert.deepEqual(probe(), clear, 'a hidden change cannot color a visible source');
  field.begin(view, true, ear, time, 0);
  assert.deepEqual(field.trace(ear, source.x, source.z, 0), ridge);
  for (let n = 0; n < 100; n++) field.trace(ear, source.x, source.z, 0);
  assert.equal(field.queries, 1);
  for (const [shed, limit] of [
    [0, 8],
    [1, 3],
    [2, 0],
  ]) {
    field.begin(view, true, ear, ++time, shed);
    for (let n = 0; n < 500; n++) field.trace(ear, 20 + (n % 50), 5 + (n % 70), 0);
    assert.equal(field.queries, limit);
  }
});

test('500 simultaneous events collapse into directional groups and retain close transients', () => {
  const volley = new CombatClusters(ear);
  for (let i = 0; i < 500; i++)
    volley.add('weapon', 'shell', ear.x + (i % 2 ? -1 : 1) * (20 + (i % 5)), ear.z, 'ironbloom');
  volley.add('weapon', 'tracer', ear.x + 99, ear.z, 'chitin');
  volley.add('explosion', true, ear.x + 2, ear.z, 'chitin');
  const loudest = volley.drain(12);
  assert.equal(loudest.length, 3);
  assert.equal(loudest[0].kind, 'explosion');
  const [left, right] = loudest.slice(1).sort((a, b) => a.x - b.x);
  assert.equal(left.count, 250);
  assert.equal(right.count, 250);
  assert.ok(left.x < ear.x && right.x > ear.x);
  assert.ok(groupGain(250) < 1.4 && groupGain(250) > groupGain(1));
  assert.deepEqual(volley.drain(6), []);
});

test('a district spans its tile footprint, stays centered within it and only localizes once explored', () => {
  const map = { tileSize: 2, urbanDistricts: [{ id: 'port', kind: 'harbor', cx: 100, cz: 90, radius: 10 }] };
  const district = (x: number, seen = true) =>
    selectAmbienceSlotAssignments({
      map,
      camera: { targetX: x, targetZ: 181, height: 30, yaw: 0 },
      isExplored: () => seen,
    }).find((d) => d.sourceType === 'district');
  const hidden = district(201, false);
  assert.ok(hidden);
  assert.equal(hidden.x, null);
  assert.equal(hidden.oneShotKind, null);
  assert.deepEqual(hidden, district(22, false));
  assert.equal(district(190)?.spatial.pan, 0);
  assert.equal(district(217)?.spatial.dist, 0);
  assert.equal(district(175)?.spatial.dist, 6);
  assert.ok((district(175)?.spatial.pan ?? 0) > 0);
  assert.ok((district(228)?.spatial.pan ?? 0) < 0);
});

test('moving groups interpolate pitch through a flyby, virtualize under fog and never edit units', () => {
  const motion = new MovementAudio();
  const units = Array.from({ length: 400 }, (_, i) => ({
    id: i,
    team: 1,
    x: 72 + (i % 7),
    z: 80 + (i % 3),
    speed: 10,
    category: 'vehicle',
    flying: false,
    hp: 10,
  }));
  const view = { units, localTeam: 0, time: 0, teams: [] } as unknown as Simulation;
  let motors: readonly Motor[] = [];
  function tick(visible = true) {
    view.time += 0.2;
    const before = JSON.stringify(units);
    motion.update(view, false, () => visible, 90, 80, {
      playExpansionSfx: () => true,
      setMotors: (ms) => {
        motors = ms;
      },
    });
    assert.equal(JSON.stringify(units), before);
  }
  tick();
  for (const u of units) u.x += 2;
  tick();
  const approach = motors[0].rate;
  assert.ok(motors.length <= 3 && approach > 1);
  for (let step = 0; step < 12; step++) {
    for (const u of units) u.x += 2;
    tick();
  }
  assert.ok(motors[0].rate < approach);
  tick(false);
  assert.equal(motors.length, 0);
  tick();
  assert.equal(motors.length, 0, 'standing still does not allocate a loop');
});

test('worker starts and stops never sound a vehicle acceleration and recede with zoom', () => {
  const motion = new MovementAudio();
  const units = ['harvester', 'salvager'].map((type, i) => ({
    type,
    category: 'vehicle',
    x: 154 + i * 3,
    z: 150,
    id: i + 1,
    team: 0,
    hp: 10,
    speed: 4,
  }));
  const view = { localTeam: 0, units, teams: [], time: 0 } as unknown as Simulation;
  const motors: Motor[] = [];
  for (let i = 0; i < 160; i++) {
    view.time += 0.15;
    if (i % 20 < 5) for (const u of units) u.x += i % 40 < 5 ? 0.6 : -0.6;
    motion.update(view, false, () => true, 150, 150, {
      playExpansionSfx: (cue) => assert.fail('unexpected worker cue ' + cue),
      setMotors: (targets) => motors.push(...targets),
    });
  }
  assert.ok(motors.length > 0 && motors.every((m) => m.worker && m.level < 0.33));
  const path = { transmission: 1, cutoff: 18000, detour: 0, hardness: 0.5 };
  const worker = { x: ear.x + 4, z: ear.z, range: 28, work: true };
  assert.ok(propagation({ ...ear, height: 95 }, worker, path).gain < 0.12 * propagation(ear, worker, path).gain);
});

test('volley width follows apparent size and a full mix makes room for nearby impacts', () => {
  const near = { ...source, x: ear.x + 11, heavy: false };
  const clean = propagation(ear, near, air);
  const wide = propagation(ear, { ...near, width: groupWidth(16) }, air);
  assert.ok(wide.pan < clean.pan && wide.wet > clean.wet);
  const crowd = (extra: Partial<typeof source>) =>
    propagation(ear, { ...near, ...extra }, air, 1).gain / propagation(ear, { ...near, ...extra }, air).gain;
  assert.ok(crowd({ heavy: true }) > crowd({ heavy: false }));
  const volley = new CombatClusters(ear);
  for (let i = 0; i < 8; i++) volley.add('weapon', 'shell', ear.x + 8 + i * 5, ear.z, 'ironbloom');
  volley.add('weapon', 'tracer', ear.x + 48, ear.z, 'glassbone');
  assert.deepEqual(
    volley.drain(2).map((g) => g.cue),
    ['shell', 'tracer']
  );
});

test('wind shifts arrival while wet streets and accumulated snow change reflected energy', () => {
  const weather = { enabled: true, windX: 0, windZ: 0, snowDepth: 0, wetness: 0 };
  const hear = (change: Partial<typeof weather>) => propagation(ear, source, air, 0, { ...weather, ...change });
  const calm = hear({});
  const toward = hear({ windX: -14 });
  const against = hear({ windX: 14 });
  assert.ok(toward.delay < calm.delay && calm.delay < against.delay);
  assert.equal(hear({ windX: 14, enabled: false }).delay, calm.delay);
  const wet = hear({ wetness: 1 }),
    snow = hear({ snowDepth: 1 });
  assert.ok(snow.wet < calm.wet && calm.wet < wet.wet);
  assert.ok(snow.airFreq < calm.airFreq && wet.stone > calm.stone);
  assert.ok(calm.canyon > 0 && propagation(ear, { ...source, x: 120 }, air).canyon === 0);
});

test('a pair of hard walls provides opposing echoes and one second return, subject to visibility and openings', () => {
  const size = 32;
  const grid = new Uint8Array(size * size);
  for (let i = 0; i < size; i++) {
    grid[i * size + 6] = 1;
    grid[i * size + 16] = 1;
  }
  let visibleTo = 64;
  const view = {
    localTeam: 0,
    fog: { isWorldVisible: (x: number) => x < visibleTo },
    map: { size, heights: new Float32Array(grid.length), biomes: new Uint8Array(grid.length) },
    pathfinder: { buildingGrid: grid, propGrid: new Uint8Array(grid.length) },
  } as unknown as AcousticView;
  const field = new AcousticField();
  const listener = { ...ear, x: 23, z: 23 };
  const listen = (time: number, yaw = 0) => {
    const here = { ...listener, yaw };
    field.begin(view, false, here, time, 0);
    return field.reflections(here, 23, 33);
  };
  const [first, second, cross] = listen(0);
  assert.ok(first.pan * second.pan < 0);
  assert.equal(cross.order, 2);
  assert.ok(cross.delay > first.delay && cross.cutoff < second.cutoff && cross.gain < second.gain);
  assert.ok(Math.abs(listen(0.1, Math.PI)[0].pan + first.pan) < 0.00001);
  grid[14 * size + 16] = 0;
  const throughOpening = listen(0.3);
  assert.equal(throughOpening.filter((e) => e.order === 1).length, 1);
  grid[14 * size + 16] = 1;
  visibleTo = 30;
  const obscured = listen(0.6);
  assert.equal(obscured.length, 1);
  assert.ok(obscured[0].pan < 0);
  grid.fill(0);
  assert.deepEqual(listen(0.9), []);
});
