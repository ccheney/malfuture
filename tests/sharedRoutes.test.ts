import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { beginNavigationTick } from '../src/game/sim/pathRequests.js';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { MAP_CATALOG, SIM_DT } from '../src/game/config.js';
import { BIOME } from '../src/game/mapGen.js';
import { Pathfinder, type PathOptions, type WorldCoord } from '../src/game/pathfinding.js';
import { ARMY_SIZE } from '../src/game/sim/commands.js';
import { Simulation } from '../src/game/simulation.js';
import { forgetfulFinder } from './routeCheckHelpers.js';
import { must, pathfinderOf, worldMech } from './simBatchHelpers.js';

const at = (tile: number) => (tile + 0.5) * TILE_SIZE;

function random(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function field(mapId: string, seed = 5) {
  return new Simulation({
    mapId,
    seed,
    procedural: { players: 2 },
    enableAI: false,
    slots: [0, 1].map((i) => ({ faction: 'ironbloom' as const, allianceTeam: i + 1, isHuman: true })),
  });
}

function walked(path: WorldCoord[], x: number, z: number): number {
  let total = 0;
  for (const p of path) {
    total += Math.hypot(p.x - x, p.z - z);
    ({ x, z } = p);
  }
  return total;
}

/** Tanks beside the first base, and a building of the other to send them to. */
function army(sim: Simulation, size: number) {
  const home = must(sim.buildings.find((b) => b.team === 0));
  const target = must(sim.buildings.find((b) => b.team === 1));
  const ids = Array.from({ length: size }, (_, i) => {
    const spot = must(
      pathfinderOf(sim).findNearestWalkable(Math.floor(home.x / 2) + (i % 10), Math.floor(home.z / 2) + 6, 30)
    );
    return must(sim.spawnUnit(0, 'tank', at(spot.tx), at(spot.tz) + (i % 3) * 0.3)).id;
  });
  return { ids, target };
}

/** Block some ground, and cross one side of the board with a wall that has gates of both teams. */
function clutter(pf: Pathfinder, rnd: () => number) {
  const tile = (n = MAP_SIZE) => Math.floor(rnd() * n);
  for (let i = 0; i < 40; i++) pf.setBuildingFootprint(tile(), tile(), 1 + tile(4), 1 + tile(4), 1);
  const x = 20 + tile(150);
  const top = tile(100);
  for (let z = top; z < top + 60; z++) {
    const idx = z * MAP_SIZE + x;
    pf.buildingGrid[idx] = Number(z % 15 !== 7);
    if (z % 15 !== 7) continue;
    pf.gateOwnerGrid[idx] = z & 1;
    pf.gateTeamGrid[idx] = (z & 1) + 1;
  }
  pf.invalidateReachabilityCache();
}

/** Orders for one column with a place for each unit, and for a few stragglers from anywhere. */
function orders(pf: Pathfinder, rnd: () => number, options: PathOptions) {
  const anywhere = () => 2 + rnd() * (WORLD_SIZE - 4);
  const open = () => {
    for (;;) {
      const [x, z] = [anywhere(), anywhere()];
      if (pf.isWorldWalkable(x, z, options)) return [x, z];
    }
  };
  const inside = (v: number) => Math.min(WORLD_SIZE - 2, Math.max(2, v));
  const [hx, hz] = open();
  const [gx, gz] = rnd() < 0.7 ? open() : [anywhere(), anywhere()];
  return Array.from({ length: 36 }, (_, i) => {
    const [dx, dz] = [((i % 6) - 2.5) * 1.9, (Math.floor(i / 6) - 2.5) * 1.9];
    const [x, z] = i < 28 ? [inside(hx + dx + rnd()), inside(hz + dz + rnd())] : open();
    return [x, z, inside(gx + dx), inside(gz + dz)] as const;
  });
}

test('the steps worked out for the whole board are the ones a single search finds', () => {
  for (const mapId of ['bridgehead', 'sunken_harbor', 'terrace_mesa', 'fourway_overpass']) {
    const sim = field(mapId);
    const pf = pathfinderOf(sim);
    for (const wreck of [false, true]) {
      if (wreck) {
        for (const span of worldMech(sim).bridges) worldMech(sim).destroyBridge(span.id);
        clutter(pf, random(3));
      }
      for (const moveCode of [0, 1]) {
        const options = { teamAlliance: 1, teamId: 0, moveCode, moves: new Uint16Array(MAP_SIZE * MAP_SIZE) };
        pf['fillMoves'](options);
        for (let idx = 0; idx < options.moves.length; idx++) {
          const x = idx % MAP_SIZE;
          if (!pf._isTileWalkableFast(x, (idx - x) / MAP_SIZE, 1, moveCode, 0)) continue;
          const one = pf['legalMoves'](idx, { ...options, movementClass: moveCode ? 'hover' : 'ground' });
          assert.equal(options.moves[idx] & 255, one, `${mapId} tile ${idx} mover ${moveCode}`);
        }
      }
    }
  }
});

test('shared routes reach what a search of its own reaches, by a way no longer to notice', { timeout: 120000 }, () => {
  const rnd = random(11);
  let routes = 0;
  let alone = 0;
  let together = 0;
  let blocked = 0;
  for (const { id } of MAP_CATALOG.filter((_, i) => i % 3 === 0)) {
    const pf = pathfinderOf(field(id));
    for (let round = 0; round < 3; round++) {
      if (round) clutter(pf, rnd);
      const movementClass = round === 2 ? 'hover' : 'ground';
      const mine = { teamAlliance: 1, teamId: 0, movementClass };
      const order = orders(pf, rnd, mine);
      const landmarks: number[] = [];
      for (const [x, z, gx, gz] of order) {
        const own = pf.findPathWorld(x, z, gx, gz, mine);
        for (const extra of [{ shared: true }, { shared: true, landmarks }]) {
          const route = pf.findPathWorld(x, z, gx, gz, { ...mine, ...extra });
          const where = `${id} ${movementClass} ${JSON.stringify(extra)} ${[x, z, gx, gz]}`;
          assert.equal(route.length > 0, own.length > 0, where);
          if (!own.length) {
            blocked++;
            const reach = (o: PathOptions) => {
              const end = pf.findPathWorld(x, z, gx, gz, { ...o, allowPartial: true }).at(-1) ?? { x, z };
              return Math.hypot(end.x - gx, end.z - gz);
            };
            assert.ok(reach({ ...mine, ...extra }) <= reach(mine) + 1.5 * TILE_SIZE, where);
            continue;
          }
          assert.deepEqual(route.at(-1), own.at(-1), where);
          const [before, after] = [walked(own, x, z), walked(route, x, z)];
          // Two tiles either side of the shared tile, and the 8% by which tile steps misjudge a slant.
          assert.ok(
            after <= before * 1.09 + ('landmarks' in extra ? 4 : 1) * TILE_SIZE,
            `${where}: ${before} ${after}`
          );
          routes++;
          alone += before;
          together += after;
        }
      }
    }
  }
  assert.ok(routes > 1500 && blocked > 20, `${routes} ${blocked}`);
  assert.ok(together < alone * 1.005, `${together / alone}`);
});

test('what was asked before never shows in a shared route', { timeout: 60000 }, () => {
  for (const mapId of ['rustbasin', 'bridgehead', 'sunken_harbor']) {
    const pf = pathfinderOf(field(mapId));
    const fresh = forgetfulFinder(pf);
    const rnd = random(23);
    clutter(pf, rnd);
    const asked: Array<{ order: readonly [number, number, number, number]; options: PathOptions; path: WorldCoord[] }> =
      [];
    for (let i = 0; i < 4; i++) {
      const group = orders(pf, rnd, { teamAlliance: 1, teamId: 0 });
      const landmarks: number[] = [];
      for (const order of group) {
        for (const allowPartial of [false, true]) {
          const options: PathOptions = { teamAlliance: 1, teamId: 0, shared: true, allowPartial };
          // The landmarks as they were when this unit's turn came.
          const known = landmarks.slice();
          if (asked.length % 3) options.landmarks = landmarks;
          const path = pf.findPathWorld(...order, options);
          asked.push({ order, options: options.landmarks ? { ...options, landmarks: known } : options, path });
        }
      }
    }
    asked.reverse();
    pf.forgetSearches();
    asked.forEach(({ order, options, path }, i) => {
      const copy = () => (options.landmarks ? { ...options, landmarks: options.landmarks.slice() } : options);
      assert.deepEqual(pf.findPathWorld(...order, copy()), path);
      if (i % 5 === 0) assert.deepEqual(fresh.findPathWorld(...order, copy()), path);
    });
  }
});

test('one click sends a whole army without a search per unit', () => {
  const sim = field('rustbasin');
  const pf = pathfinderOf(sim);
  const { ids, target } = army(sim, 100);
  const own = pf._stamp;
  let rounds = 0;
  const mover = pf['sharedRoutes']({ teamAlliance: 1, teamId: 0, movementClass: 'ground', moveCode: 0 });
  const aim = mover['field'].bind(mover);
  const goals = new Set<number>();
  mover['field'] = (goal: number) => (rounds++, goals.add(goal), aim(goal));
  sim.issueMove(ids, target.x, target.z);
  const drain = () => {
    // Exercise only the scheduled searches. Advancing combat here would
    // include unrelated worker routes in the search counter.
    for (let n = 0; sim.pathRequests.pending.size && n < 10; n++) {
      sim.tick++;
      beginNavigationTick(sim);
    }
    assert.equal(sim.pathRequests.pending.size, 0);
    assert.ok(ids.every((id) => sim.unitById.get(id)!.path.length > 1));
  };
  drain();
  assert.ok(rounds >= 90, `${rounds}`);
  assert.ok(goals.size <= 24, `${goals.size} searches for a move`);
  goals.clear();
  sim.issueAttack(ids, target.id);
  drain();
  assert.ok(goals.size > 0 && goals.size <= 8, `${goals.size} searches for an attack`);
  assert.equal(pf._stamp, own, 'nobody searches alone');
});

test('only an army shares: on the click, and again close to its target', () => {
  for (const size of [ARMY_SIZE - 1, ARMY_SIZE]) {
    const sim = field('rustbasin');
    const pf = pathfinderOf(sim);
    const { ids, target } = army(sim, size);
    const big = size >= ARMY_SIZE;
    let shared = 0;
    let own = 0;
    const search = pf.findPathWorld.bind(pf);
    pf.findPathWorld = (x, z, gx, gz, options) => {
      if (options?.shared) shared++;
      else own++;
      return search(x, z, gx, gz, options);
    };
    const count = (what: () => void) => {
      shared = own = 0;
      what();
      return [shared, own];
    };
    const steps = (n: number) => () => {
      for (let i = 0; i < n; i++) sim.step(SIM_DT);
    };
    assert.deepEqual(
      count(() => sim.issueMove(ids, target.x, target.z)),
      big ? [size, 0] : [0, size]
    );
    assert.deepEqual(
      count(() => sim.issueAttack(ids, target.id)),
      big ? [size, 0] : [0, size]
    );
    // Far away an army keeps its ways for a while. A small group looks again every half second.
    const [sharedFar, ownFar] = count(steps(100));
    assert.equal(sharedFar, 0);
    if (big) assert.ok(ownFar >= size && ownFar < size * 3, `${ownFar}`);
    else assert.ok(ownFar >= size * 9, `${ownFar}`);
    for (const [i, id] of ids.entries()) {
      const spot = must(pf.findNearestWalkable(Math.floor(target.x / 2) - 16 + (i % 5), Math.floor(target.z / 2), 30));
      Object.assign(must(sim.unitById.get(id)), { x: at(spot.tx), z: at(spot.tz) });
    }
    const [sharedNear, ownNear] = count(steps(10));
    assert.equal(sharedNear > 0, big, `${size} units: ${sharedNear} ${ownNear}`);
    if (!big) assert.ok(ownNear > 0);
  }
});

test('a shared route wades only where the way itself does', () => {
  const pf = pathfinderOf(field('rustbasin'));
  const map = pf.map;
  map.biomes!.fill(BIOME.DIRT);
  map.walkGrid.fill(1);
  map.heights!.fill(0);
  pf.buildingGrid.fill(0);
  pf.propGrid.fill(0);
  // Wading costs more than the step aside to the dry gap.
  for (let z = 0; z < MAP_SIZE; z++)
    if (z !== 61) for (let x = 90; x < 96; x++) map.biomes![z * MAP_SIZE + x] = BIOME.FORD;
  pf['_crossings'] = undefined;
  pf.invalidateReachabilityCache();
  for (const landmarks of [undefined, [56 * MAP_SIZE + 126]]) {
    const path = pf.findPathWorld(at(60), at(60), at(130), at(60), {
      teamAlliance: 1,
      teamId: 0,
      shared: true,
      landmarks,
    });
    let [x, z] = [at(60), at(60)];
    for (const p of path) {
      assert.ok(pf.canMoveWorldFast(x, z, p.x, p.z, 1, 0, 0, true), JSON.stringify(path));
      ({ x, z } = p);
    }
  }
});
