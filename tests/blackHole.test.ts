import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { handleDisasterEvacuation } from '../src/game/ai/mapTactics.js';
import { FINISH } from '../src/game/destructionStyle.js';
import { finishAt, HOLE_CLOSE, HOLE_NOVA, HOLE_OPEN, VORTEX_MAX_RADIUS } from '../src/game/sim/blackHole.js';
import { vortex, VORTEX_RADIUS } from '../src/game/sim/fieldDisasters.js';
import { breakupSeconds, GRAVITY_SECONDS } from '../src/game/sim/structuralDebris.js';
import { Simulation } from '../src/game/simulation.js';
import { jetSites } from '../src/engine/render/acidFx.js';
import { holeOf, infall, infallScale, lensOf, updateHole } from '../src/engine/render/blackHole.js';
import type { RendererContext, RenderSimulationLike } from '../src/engine/render/programsAndBuffers.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { disastersOf } from './simBatchHelpers.js';

const SECONDS = 20;
function game(seed = 522, guest = false) {
  return new Simulation({ mapId: 'rustbasin', enableAI: false, seed, isNetClient: guest });
}
/** A match with a vortex on the best city site its own search finds. */
function open(sim = game()) {
  const d = disastersOf(sim);
  d.triggerDisaster('gravity_vortex', { duration: SECONDS });
  return { sim, d, event: d.activeDisaster! };
}
function put(sim: Simulation, type: string, x: number, z: number, hp = 0) {
  const u = sim.spawnUnit(0, type, x, z)!;
  u.x = x;
  u.z = z;
  if (hp) u.hp = u.maxHp = hp;
  return u;
}

test('a vortex tears down the city in its path and spares the yards', () => {
  const { sim, d, event } = open();
  const start = vortex(event, HOLE_OPEN);
  const doomed = put(sim, 'tank', start.x + 2, start.z);
  const yards = sim.buildings.filter((b) => b.type === 'yard').map((b) => [b, b.hp] as const);
  const standing = sim.destructibleProps.filter((p) => p.state === 'intact').length;
  const run = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-6; t += 0.05) sim.step(0.05);
  };
  run(SECONDS * HOLE_OPEN - 0.1);
  assert.equal(doomed.hp, doomed.maxHp, 'nothing happens before it opens');
  const seen = new Set<number>();
  for (let t = 0; t < 12; t += 0.05) {
    run(0.05);
    for (const b of sim.structuralBreakups) {
      if (b.finish !== FINISH.gravity) continue;
      seen.add(b.id);
      assert.equal(b.impacts, 0);
      assert.equal(breakupSeconds(b), GRAVITY_SECONDS);
    }
  }
  assert.ok(doomed.hp <= 0, String(doomed.hp));
  assert.ok(seen.size >= 20, String(seen.size));
  run(SECONDS);
  assert.equal(d.activeDisaster, null);
  assert.ok(standing - sim.destructibleProps.filter((p) => p.state === 'intact').length >= 40);
  for (const [yard, hp] of yards) assert.equal(yard.hp, hp);
});

test('the hole keeps what it kills: no salvage, no wreck and no crash site', () => {
  const left = ['shell', 'singularity'].map((projectile) => {
    const sim = game();
    const { x, z } = sim.buildings[0];
    const tank = sim.spawnUnit(0, 'tank', x + 9, z + 9)!,
      jet = sim.spawnUnit(0, 'interceptor', x + 24, z + 9)!;
    const scrap = () => sim.scrapFields.reduce((n, f) => n + f.amount, 0);
    const before = scrap();
    for (const u of [tank, jet]) sim.damageUnit(u, 1e6, null, { projectile });
    const crashes = sim.structuralBreakups.filter((b) => b.unit && b.crash).length;
    return { salvage: scrap() - before, crashes };
  });
  assert.ok(left[0].salvage > 0 && left[0].crashes === 1, JSON.stringify(left[0]));
  assert.deepEqual(left[1], { salvage: 0, crashes: 0 });
});

test('live units are dragged around and into the hole, and thrown out when it collapses', () => {
  const { sim, d, event } = open();
  d.update(SECONDS * HOLE_OPEN + 1);
  const hole = vortex(event);
  const near = put(sim, 'interceptor', hole.x + 6, hole.z, 1e7),
    far = put(sim, 'interceptor', hole.x + VORTEX_MAX_RADIUS + 12, hole.z, 1e7);
  const gap = (u: { x: number; z: number }) => Math.hypot(u.x - vortex(event).x, u.z - vortex(event).z);
  const rest = { x: far.x, z: far.z };
  d.update(1);
  assert.ok(gap(near) < 4.5, String(gap(near)));
  assert.ok(near.hp < near.maxHp);
  assert.ok((near.empTimer ?? 0) > 0);
  assert.deepEqual({ x: far.x, z: far.z }, rest);
  d.update(event.timeLeft - SECONDS * (1 - HOLE_CLOSE));
  const last = vortex(event);
  const late = put(sim, 'interceptor', last.x + 4, last.z, 1e9);
  d.update(event.timeLeft - SECONDS * (1 - HOLE_NOVA) + 0.02);
  const held = gap(late);
  d.update(0.5);
  assert.ok(gap(late) > held + 2, String(gap(late)));
});

test('its reach grows with what it swallows and reaches saves and guests', () => {
  const { sim, d, event } = open();
  d.update(9);
  assert.ok(event.radius > VORTEX_RADIUS + 0.5 && event.radius <= VORTEX_MAX_RADIUS, String(event.radius));
  const restored = game(1);
  assert.ok(restored.restoreState(JSON.parse(JSON.stringify(sim.serializeState()))));
  assert.equal(disastersOf(restored).activeDisaster!.radius, event.radius);
  const guest = game(522, true);
  const snap = decodeBinarySnapshot(encodeBinarySnapshot(sim.packNetSnapshot(0))!);
  assert.ok(guest.applyNetSnapshot(snap!, sim.time * 1000));
  assert.ok(Math.abs(disastersOf(guest).activeDisaster!.radius - event.radius) < 0.01);
});

test('one long tick does the same damage as many short ones', () => {
  const runs = [[9], Array<number>(180).fill(0.05)].map((ticks) => {
    const { sim, d, event } = open();
    const at = vortex(event, HOLE_OPEN);
    const u = put(sim, 'interceptor', at.x + 5, at.z + 1, 1e6);
    for (const dt of ticks) d.update(dt);
    const down = sim.destructibleProps.filter((p) => p.state !== 'intact').map((p) => p.id);
    return { down, reach: event.radius, x: u.x, z: u.z };
  });
  assert.deepEqual(runs[0].down, runs[1].down);
  assert.ok(Math.abs(runs[0].reach - runs[1].reach) < 0.01);
  assert.ok(Math.hypot(runs[0].x - runs[1].x, runs[0].z - runs[1].z) < 0.5);
});

test('the path never crosses a construction yard', () => {
  for (const seed of [3, 17, 91, 204]) {
    const { sim, event } = open(game(seed));
    for (const b of sim.buildings.filter((b) => b.type === 'yard')) {
      for (let t = HOLE_OPEN; t <= 1; t += 0.02) {
        const p = vortex(event, t);
        assert.ok(Math.hypot(p.x - b.x, p.z - b.z) > VORTEX_MAX_RADIUS, 'seed ' + seed);
      }
    }
  }
});

test('a neighbour that burns down beside the hole falls into it as well', () => {
  const { sim, d, event } = open();
  const at = () => vortex(event);
  assert.equal(finishAt(sim, at().x, at().z, 'shell'), FINISH.explosive);
  d.update(5);
  assert.equal(finishAt(sim, at().x + 4, at().z, 'shell'), FINISH.gravity);
  assert.equal(finishAt(sim, at().x + 40, at().z, 'shell'), FINISH.explosive);
  d.update(event.timeLeft - SECONDS * (1 - HOLE_NOVA) + 0.01);
  assert.equal(finishAt(sim, at().x + 4, at().z, 'shell'), FINISH.explosive);
});

test('AI units leave the path of the hole and the rest keep their orders', () => {
  const { sim, d, event } = open();
  d.update(4);
  const soon = vortex(event, 0.4);
  const near = put(sim, 'tank', soon.x + 3, soon.z),
    far = put(sim, 'tank', soon.x > 200 ? 40 : 360, soon.z > 200 ? 40 : 360);
  const moved = handleDisasterEvacuation(sim as never, [near, far] as never);
  assert.deepEqual(moved.evacuatedIds, [near.id]);
});

function view(progress: number, still = false) {
  const { sim, d, event } = open();
  d.update(progress * SECONDS);
  const ctx = { sampleTerrainHeight: () => 2 } as unknown as RendererContext;
  updateHole(ctx, sim as unknown as RenderSimulationLike, 0, 0, still);
  return { ctx, sim, d, event, hole: holeOf(ctx)! };
}

test('torn pieces start where they stood, circle the hole and end inside it', () => {
  const { hole } = view(0.5);
  const from = { x: hole.x + 8, y: 5, z: hole.z - 3 };
  const at = (t: number) => infall(hole, from, t, 0.4, { x: 0, y: 0, z: 0 });
  const gap = (p: { x: number; y: number; z: number }) => Math.hypot(p.x - hole.x, p.y - hole.y, p.z - hole.z);
  const start = at(0);
  assert.ok(Math.hypot(start.x - from.x, start.y - from.y, start.z - from.z) < 1e-6);
  assert.ok(gap(at(1)) < hole.horizon);
  assert.equal(infallScale(1), 0);
  let turned = 0;
  let last = Math.atan2(start.z - hole.z, start.x - hole.x);
  for (let t = 0.01; t <= 0.95; t += 0.01) {
    const p = at(t),
      angle = Math.atan2(p.z - hole.z, p.x - hole.x);
    turned += Math.atan2(Math.sin(angle - last), Math.cos(angle - last));
    last = angle;
  }
  assert.ok(Math.abs(turned) > Math.PI * 2, String(turned));
});

test('the picture of the hole ends with the event, and reduced motion bends no light', () => {
  const { ctx, sim, d, hole } = view(0.5);
  const camera = {
    viewProj: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -hole.x, -hole.y, -hole.z, 30],
    view: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    eye: [hole.x, hole.y + 30, hole.z],
  };
  const lens = new Float32Array(4);
  assert.equal(lensOf(hole, camera, 1.5, lens), 30);
  assert.ok(lens[2] > 0 && lens[3] === 1.5);
  assert.equal(lensOf({ ...hole, still: true }, camera, 1.5, lens), 0);
  assert.deepEqual([...lens], [0, 0, 0, 0]);
  d.update(SECONDS);
  updateHole(ctx, sim as unknown as RenderSimulationLike, 0.02, 0, false);
  assert.equal(holeOf(ctx), null);
});

test('acid erupts from open pools and never through a deck or a bank', () => {
  // A pool 30 wide with a bridge 6 wide across its middle.
  const pool = (x: number, z: number) => Math.hypot(x, z) < 15 && Math.abs(x) > 3;
  const sites = jetSites({ x: 0, z: 0 }, pool);
  assert.ok(sites.length >= 6);
  for (const s of sites) assert.ok(pool(s.x, s.z) && Math.abs(s.x) > 4, JSON.stringify(s));
  assert.deepEqual(
    jetSites({ x: 0, z: 0 }, () => false),
    []
  );
});
