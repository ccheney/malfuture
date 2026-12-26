import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { SIM_DT } from '../src/game/config.js';
import { PovViewCache, createPovSimView } from '../src/game/observerGate.js';
import { computeSimCheckpointHash, type ReplaySimLike } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';
import { drawSwarmTrails, prepareSwarmFlight } from '../src/engine/render/swarmFlight.js';
import type { RenderSimulationLike, RendererContext } from '../src/engine/render/programsAndBuffers.js';

type Swarm = Simulation['activeSwarms'][number];

const VIEWER = 0;
const ENEMY = 1;

function match(seed = 1337): Simulation {
  const sim = new Simulation({ mapId: 'rustbasin', seed, enableAI: false });
  sim.step(SIM_DT);
  return sim;
}

/** Count how often `prop` is read from the simulation while `run` works. */
function countReads(sim: Simulation, prop: 'units', run: () => void): number {
  const list = sim[prop];
  let reads = 0;
  Object.defineProperty(sim, prop, {
    configurable: true,
    enumerable: true,
    get: () => {
      reads++;
      return list;
    },
  });
  try {
    run();
  } finally {
    Object.defineProperty(sim, prop, { configurable: true, enumerable: true, writable: true, value: list });
  }
  return reads;
}

test('population for a team view filters the units once, however many there are', () => {
  const sim = match();
  const { view } = createPovSimView(sim, VIEWER);
  for (const more of [0, 40]) {
    for (let i = 0; i < more; i++) sim.spawnUnit(i % 2, 'droid', 60 + (i % 8), 60 + (i >> 3));
    const direct = [VIEWER, ENEMY].map((team) => sim.getPopUsage(team));
    assert.equal(
      countReads(sim, 'units', () => {
        assert.deepEqual(view.getPopUsage(VIEWER), direct[VIEWER]);
      }),
      1
    );
    assert.deepEqual(view.getPopUsage(ENEMY), direct[ENEMY]);
  }
});

test('population for a team view leaves out a cloaked enemy, and counts it again once it is seen', () => {
  const sim = match();
  const { view } = createPovSimView(sim, VIEWER);
  const before = view.getPopUsage(ENEMY).used;
  const ghost = sim.spawnUnit(ENEMY, 'tank', 60, 60)!;
  const cost = view.getPopUsage(ENEMY).used - before;
  assert.ok(cost > 0);
  ghost.stealthed = true;
  assert.equal(view.getPopUsage(ENEMY).used, before);
  assert.equal(sim.getPopUsage(ENEMY).used, before + cost);
  ghost.exposedTimer = 1;
  assert.equal(view.getPopUsage(ENEMY).used, before + cost);
});

test('drone trails for a team view filter the units once per pass, and a hidden carrier stays hidden', () => {
  const sim = match();
  const { view } = createPovSimView(sim, VIEWER);
  const carriers = Array.from({ length: 12 }, (_, i) => sim.spawnUnit(ENEMY, 'swarmer', 60 + i * 2, 60)!);
  sim.activeSwarms = carriers.map(
    (c, i) =>
      ({
        id: i + 1,
        team: ENEMY,
        launcherId: c.id,
        launcherIsBuilding: false,
        count: 3,
        maxCount: 24,
        phase: 'returning',
        timer: 0,
        x: c.x + 2,
        z: c.z + 2,
        targetX: c.x + 9,
        targetZ: c.z + 9,
      }) as unknown as Swarm
  );
  let glows: number[] = [];
  const ctx = {
    _isFriendlyTeam: () => true,
    _isWorldVisible: () => true,
    sampleTerrainHeight: () => 0,
    _getFactionFxPalette: () => ({ primary: [1, 1, 1], trail: [1, 1, 1] }),
    _pushBillboardQuad: (x: number) => glows.push(x),
    _pushTaperedBeam: () => {},
  } as unknown as RendererContext;
  const scene = view as unknown as RenderSimulationLike;
  const draw = () => {
    glows = [];
    drawSwarmTrails.call(ctx, scene, {} as never, 0, 1);
    return glows.length;
  };
  assert.equal(
    countReads(sim, 'units', () => void prepareSwarmFlight(ctx, scene, 1, null)),
    1
  );
  assert.equal(
    countReads(sim, 'units', () => void draw()),
    1
  );
  assert.equal(draw(), carriers.length, 'every carrier in sight glows where its drones dock');
  carriers[4].stealthed = true;
  assert.equal(draw(), carriers.length - 1);
  assert.ok(!glows.includes(carriers[4].x));
});

test('a team view invalidates cached membership on a same-tick change', () => {
  const sim = match();
  const pov = createPovSimView(sim, VIEWER);
  const { view } = pov;
  const mine = sim.spawnUnit(VIEWER, 'tank', 60, 60)!;
  const foe = sim.spawnUnit(ENEMY, 'tank', 64, 60)!;
  const sees = (id: number) => {
    const listed = view.units.some((u) => u.id === id);
    assert.equal(view.unitById.has(id), listed);
    assert.equal(view.unitById.get(id) !== undefined, listed);
    return listed;
  };
  const tick = sim.tick;
  assert.ok(sees(mine.id) && sees(foe.id));

  // Cloaked and revealed between two reads of one frame, on the same tick and with the same list length.
  foe.stealthed = true;
  assert.equal(sees(foe.id), false);
  foe.firingRevealTimer = 1;
  assert.equal(sees(foe.id), true);
  foe.firingRevealTimer = 0;
  // Captured: the new owner sees its own cloaked unit, and losing it hides it again.
  foe.team = VIEWER;
  assert.equal(sees(foe.id), true);
  foe.team = ENEMY;
  assert.equal(sees(foe.id), false);
  // Another point of view, side by side.
  assert.ok(createPovSimView(sim, ENEMY).view.units.includes(foe));

  // One unit replaced by another: the array and its length stay the same.
  const count = sim.units.length;
  sim.units.splice(sim.units.indexOf(mine), 1);
  sim.unitById.delete(mine.id);
  const late = sim.spawnUnit(VIEWER, 'droid', 60, 62)!;
  assert.equal(sim.units.length, count);
  assert.equal(sees(mine.id), false);
  assert.equal(sees(late.id), true);
  assert.equal(sim.tick, tick, 'all of this happened inside one tick');

  // Enemy crates and links follow the fog of the last refresh, also inside one tick.
  const fog = sim.teamFogs[VIEWER];
  sim.scrapCrates = [{ id: 1, x: 60, z: 60 }] as unknown as Simulation['scrapCrates'];
  sim.photonicLinks = [{ team: ENEMY, x0: 60, z0: 60, x1: 62, z1: 60 }] as unknown as Simulation['photonicLinks'];
  for (const lit of [2, 0, 2, 1]) {
    fog.grid.fill(lit);
    fog.version++;
    pov.refresh();
    assert.equal(view.scrapCrates.length, lit === 2 ? 1 : 0);
    assert.equal(view.photonicLinks.length, lit === 2 ? 1 : 0);
  }
});

test('a jump in a replay and a new match show their own units at once', () => {
  const sim = match();
  const views = new PovViewCache<Simulation>();
  const foe = sim.spawnUnit(ENEMY, 'tank', 64, 60)!;
  foe.stealthed = true;
  const hidden = sim.captureKeyframe();
  foe.stealthed = false;
  const { view } = views.get(sim, VIEWER);
  assert.ok(view.units.some((u) => u.id === foe.id));
  const { length } = sim.units;
  const { tick } = sim;
  assert.ok(sim.restoreKeyframe(hidden));
  assert.equal(sim.units.length, length);
  assert.equal(sim.tick, tick);
  assert.ok(sim.unitById.has(foe.id));
  assert.ok(!view.units.some((u) => u.id === foe.id));
  assert.equal(view.unitById.get(foe.id), undefined);

  const next = match(7);
  const nextView = views.get(next, VIEWER).view;
  assert.ok(nextView.units.length > 0 && nextView.units.every((u) => next.units.includes(u)));
});

test('a frame reuses read-only rosters and consumers can sort their own copy', () => {
  const sim = match();
  const { view } = createPovSimView(sim, VIEWER);
  const raw = sim.units.slice();
  const kept = view.units;
  assert.equal(kept, view.units);
  assert.equal(view.buildings, view.buildings);
  assert.throws(() => view.units.reverse(), TypeError);
  const sorted = view.units.slice().reverse();
  sorted.length = 0;
  assert.deepEqual(kept, raw, 'nothing is cloaked here, so the team sees every unit');
  assert.deepEqual(view.units, raw);
  assert.deepEqual(sim.units, raw);
});

test('watching from a team never changes the match', () => {
  const run = (watch: boolean) => {
    const sim = match();
    const views = new PovViewCache<Simulation>();
    const armies = [0, 1].map((team) => {
      const units = Array.from({ length: 10 }, (_, i) =>
        sim.spawnUnit(team, i % 3 ? 'droid' : 'swarmer', 60 + i, 60 + team * 9)!
      );
      return units.map((u) => u.id);
    });
    armies.forEach((ids, team) => sim.issueMove(ids, 64, team ? 60 : 69, { attackMove: true }));
    for (let i = 0; i < 200; i++) {
      sim.step(SIM_DT);
      if (!watch) continue;
      const pov = views.get(sim, i % 2);
      pov.refresh();
      for (const team of [0, 1]) pov.view.getPopUsage(team);
      assert.equal(pov.view.units.length, pov.view.unitById.size);
    }
    return computeSimCheckpointHash(sim as unknown as ReplaySimLike);
  };
  assert.equal(run(true), run(false));
});
