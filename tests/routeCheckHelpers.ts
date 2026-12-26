import assert from 'node:assert/strict';
import { mulberry32, WORLD_SIZE } from '../src/engine/math.js';
import { DISASTER_TYPES } from '../src/game/disasterSystem.js';
import { Pathfinder, type PathOptions } from '../src/game/pathfinding.js';
import type { Simulation } from '../src/game/simulation.js';
import { disastersOf, pathfinderOf, strat, worldMech } from './simBatchHelpers.js';

/** A finder over the same live grids that never remembers an earlier search. */
export function forgetfulFinder(live: Pathfinder, Finder = Pathfinder): Pathfinder {
  const fresh = new Finder(live.map);
  fresh.buildingGrid = live.buildingGrid;
  fresh.gateTeamGrid = live.gateTeamGrid;
  fresh.gateOwnerGrid = live.gateOwnerGrid;
  fresh.propGrid = live.propGrid;
  const search = fresh.findPathWorld.bind(fresh);
  fresh.findPathWorld = (...args) => {
    fresh.map = live.map;
    fresh.allyMatrix = live.allyMatrix;
    fresh['_crossings'] = live['_crossings'];
    fresh.invalidateReachabilityCache();
    return search(...args);
  };
  return fresh;
}

/** Everything a search reads, so an edit that skipped the invalidation is caught at the next search. */
function gridInputs(pf: Pathfinder): Array<Uint8Array | Int8Array | Float32Array | null | undefined> {
  const { map } = pf;
  return [
    map.walkGrid,
    map.biomes,
    map.heights,
    pf.buildingGrid,
    pf.gateTeamGrid,
    pf.gateOwnerGrid,
    pf.propGrid,
    pf.allyMatrix,
    pf['_crossings']?.tiles,
    pf['_crossings']?.edges,
  ];
}

const bytes = (a: Uint8Array | Int8Array | Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

/**
 * Compare the routes of a running match with searches that start from nothing: every remembered
 * one, every shared one, and one in `sample` of the others. Every search also checks that no grid
 * changed without notice. Call `watch` again after a replay seek, which replaces the pathfinder.
 */
export function checkEveryRoute(sim: Simulation, Finder = Pathfinder, sample = 1) {
  const stats = { searches: 0, repeats: 0, edits: 0 };
  let watched: Pathfinder | null = null;
  const watch = () => {
    const pf = pathfinderOf(sim);
    if (pf === watched) return;
    watched = pf;
    const fresh = forgetfulFinder(pf, Finder);
    const cached = Pathfinder.prototype.findPathWorld;
    let version = -1;
    let before: Array<Buffer | null> = [];
    const asked = new Set<string>();
    // Not enumerable: a keyframe must not copy the check into the restored finder.
    Object.defineProperty(pf, 'findPathWorld', {
      configurable: true,
      value: (x0: number, z0: number, x1: number, z1: number, options?: PathOptions) => {
        const inputs = gridInputs(pf);
        if (version === pf._gridVersion) {
          inputs.forEach((now, i) =>
            assert.ok(now ? before[i]?.equals(bytes(now)) : !before[i], `grid input ${i} changed without notice`)
          );
        } else {
          version = pf._gridVersion;
          before = inputs.map((now) => (now ? Buffer.from(bytes(now)) : null));
          asked.clear();
          stats.edits++;
        }
        // Work counters are outputs. Give the reference search a private
        // copy so it cannot accidentally correct a stale live path budget.
        const again = options && {
          ...options,
          landmarks: options.landmarks?.slice(),
          work: options.work && { ...options.work },
        };
        const route = cached.call(pf, x0, z0, x1, z1, options);
        const a = pf.map.worldToTile(x0, z0);
        const b = pf.map.worldToTile(x1, z1);
        // Repeated start/goal requests can have different node allowances
        // within a tick. Verify each one against its own exact allowance.
        const key = JSON.stringify([a, b, options && { ...options, work: undefined }]);
        const repeat = asked.has(key);
        // A shared route also reads distances that earlier orders worked out.
        if (repeat || options?.shared || stats.searches % sample === 0) {
          const expected = fresh.findPathWorld(x0, z0, x1, z1, again);
          assert.deepEqual(route, expected, `tick ${sim.tick}: ${x0},${z0} to ${x1},${z1} ${JSON.stringify(options)}`);
          assert.deepEqual(options?.landmarks, again?.landmarks);
          assert.deepEqual(options?.work, again?.work);
        }
        stats.searches++;
        if (repeat) stats.repeats++;
        asked.add(key);
        return route;
      },
    });
  };
  watch();
  return { stats, watch };
}

/**
 * Everything that changes the ground in a match, in quick succession: buildings, walls and gates
 * go up, are sold and are destroyed, bridges fall and are hacked, passages collapse and are
 * cleared, props fall, alliances change, powers strike and one disaster hits, chosen by the seed.
 * Call `act` before each tick. It records what it managed to do, because not every map has every feature.
 */
export function unsettle(sim: Simulation, seed: number) {
  const did = new Set<string>();
  const random = mulberry32(seed);
  const pick = <T>(from: T[]): T | undefined => from[Math.floor(random() * from.length)];
  // A search straight after each change. A later one may only pass because something else, such
  // as a crater, happened to announce itself in between.
  const note = (what: string, ok: unknown) => {
    if (!ok) return;
    did.add(what);
    for (let i = 0; i < 2; i++) {
      const [unit, goal] = [pick(sim.units), pick(sim.units)];
      if (unit && goal && !unit.flying) sim._computePathForUnit(unit, goal.x, goal.z);
    }
  };
  const disasters = Object.values(DISASTER_TYPES);
  const standing = (test: (b: Simulation['buildings'][number]) => boolean) =>
    sim.buildings.filter((b) => b.hp > 0 && test(b));

  const build = (team: number) => {
    const home = pick(standing((b) => b.team === team));
    if (!home) return;
    for (const type of ['wallgate', 'wall', 'radar', 'emptower', 'superweapon', 'droidbay']) {
      for (let tries = 0; tries < 12; tries++) {
        const tx = home.tx + Math.floor(random() * 24) - 12;
        const tz = home.tz + Math.floor(random() * 24) - 12;
        if (!sim.canPlaceBuilding(team, type, tx, tz)) continue;
        note(type, sim.placeBuilding(team, type, tx, tz, { free: true, instant: true }));
        break;
      }
    }
  };
  const march = (team: number) => {
    const home = pick(standing((b) => b.team === team));
    const target = pick(standing((b) => sim.isEnemyTeam(team, b.team)));
    if (!home || !target) return;
    for (const type of ['tank', 'droid', 'engineer', 'scout']) sim.spawnUnit(team, type, home.x, home.z + 8);
    sim.issueAttack(
      sim.units.filter((u) => u.team === team && u.hp > 0 && u.type !== 'harvester').map((u) => u.id),
      target.id
    );
  };
  const strike = (team: number) => {
    const { powerCooldowns } = sim.teams[team];
    sim.teams[team].lowPower = false;
    const target = pick(standing((b) => sim.isEnemyTeam(team, b.team)));
    if (!target) return;
    for (const power of ['recon_sweep', 'emp_shockwave', 'catalyst_strike']) {
      powerCooldowns[power] = 0;
      note(power, sim.castPower(team, power, target.x, target.z));
    }
  };
  const demolish = (team: number) => {
    const own = pick(standing((b) => b.team === team && b.type === 'wall'));
    if (own) note('sale', sim.sellBuilding(team, own.id));
    const gate = pick(standing((b) => b.type === 'wallgate' && b.team !== team));
    const engineer = sim.units.find((u) => u.team === team && u.hp > 0 && u.type === 'engineer');
    if (gate && engineer && sim.isEnemyTeam(team, gate.team)) {
      Object.assign(engineer, { x: gate.x + 2, z: gate.z });
      sim.issueAttack([engineer.id], gate.id);
    }
    const victim = pick(standing((b) => b.team !== team && b.type !== 'yard'));
    if (victim) note('razed building', (sim.damageBuilding(victim, 1e6, null), true));
  };
  const breakGround = () => {
    const wm = worldMech(sim);
    const bridge = pick(wm.bridges);
    if (bridge?.state === 'destroyed') {
      const engineer = sim.units.find((u) => u.hp > 0 && u.type === 'engineer');
      if (engineer) {
        Object.assign(engineer, { x: bridge.kioskX, z: bridge.kioskZ });
        note('hacked bridge', wm.hackBridge(engineer as never, bridge.id));
      }
    } else if (bridge) note('fallen bridge', wm.destroyBridge(bridge.id));
    const choke = pick(wm.collapsibleChokes);
    if (choke?.state === 'intact') note('collapsed passage', wm.collapseChoke(choke.id));
    else if (choke?.state === 'collapsed') note('cleared passage', wm.clearChoke(choke.id));
    const prop = pick(sim.destructibleProps.filter((p) => p.state === 'intact' && p.blocksPath));
    if (prop) note('fallen prop', (sim.damageProp(prop, 1e6, null), true));
    note('crater', (sim.createCrater(random() * WORLD_SIZE, random() * WORLD_SIZE, 5, 1), true));
  };
  const negotiate = () => {
    const a = Math.floor(random() * sim.teams.length);
    const b = (a + 1) % sim.teams.length;
    sim.teams[a].isHuman = sim.teams[b].isHuman = true;
    const stance = sim.isAllyTeam(a, b) ? 'war' : 'ally';
    note(stance, strat(sim).setDiplomacy(a, b, stance, { force: true }));
    sim.teams[a].isHuman = sim.teams[b].isHuman = false;
  };

  const act = () => {
    const { tick } = sim;
    const teams = sim.teams.map((_, i) => i);
    if (tick % 60 === 5) teams.forEach(build);
    if (tick % 60 === 15) teams.forEach(march);
    if (tick % 60 === 25) breakGround();
    if (tick % 60 === 35) teams.forEach(strike);
    if (tick % 60 === 45) teams.forEach(demolish);
    if (tick % 30 === 25) negotiate();
    // One disaster at a time, and a falling hull takes eight seconds to land.
    if (tick === 5) {
      const type = disasters[seed % disasters.length];
      note(type, disastersOf(sim).triggerDisaster(type));
    }
  };
  return { act, did };
}
