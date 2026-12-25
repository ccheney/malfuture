import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { DISASTER_TYPES } from '../src/game/disasterSystem.js';
import { FACTION_ORDER, getMapsForMode, SIM_DT } from '../src/game/config.js';
import { MAP_SEEDS } from '../src/game/map/constants.js';
import { Pathfinder } from '../src/game/pathfinding.js';
import { Simulation } from '../src/game/simulation.js';
import type { GameModeId } from '../src/game/types.js';
import { checkEveryRoute, unsettle } from './routeCheckHelpers.js';
import { computeCheckpointHash } from './simBatchHelpers.js';

const MODES = [
  'skirmish',
  'siege_protocol',
  'monolith_siege',
  'nomadic_mcv',
  'tactical_gauntlet',
  'superweapon_race',
] as const satisfies readonly GameModeId[];

/** Each map in the first mode that lists it, so that every map is played once. */
function everyMap(): Array<[string, GameModeId]> {
  const maps = new Map<string, GameModeId>();
  for (const mode of MODES) for (const { id } of getMapsForMode(mode)) if (!maps.has(id)) maps.set(id, mode);
  for (const id of Object.keys(MAP_SEEDS)) assert.ok(maps.has(id), `no mode lists ${id}`);
  return [...maps];
}

function start(mapId: string, gameMode: GameModeId, seed: number, isNetClient = false) {
  return new Simulation({
    mapId,
    gameMode,
    seed,
    isNetClient,
    mutators: { disasters: 'chaos' },
    procedural: { players: 3 },
    slots: Array.from({ length: 3 }, (_, i) => ({
      faction: FACTION_ORDER[(i + seed) % FACTION_ORDER.length],
      allianceTeam: i + 1,
      isHuman: false,
      difficulty: 'brutal' as const,
    })),
  });
}

// A remembered route is only safe while every edit of the ground announces itself. A new map
// feature, power or disaster that forgets to do so should fail here, on the map that has it.
test('no remembered route goes stale while the ground keeps changing, on every map', { timeout: 600000 }, () => {
  const did = new Set<string>();
  const total = { searches: 0, repeats: 0, edits: 0 };
  everyMap().forEach(([mapId, mode], seed) => {
    const sim = start(mapId, mode, seed);
    const guest = seed % 2 ? start(mapId, mode, seed, true) : null;
    const checks = [sim, guest].filter((s) => s !== null).map((s) => checkEveryRoute(s, Pathfinder, 8));
    const trouble = unsettle(sim, seed);
    const run = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        trouble.act();
        sim.step(SIM_DT);
        if (!guest || sim.tick % 20) continue;
        assert.ok(guest.applyNetSnapshot(sim.packNetSnapshot(sim.tick)), mapId);
        const goal = sim.units[sim.tick % sim.units.length];
        for (const u of guest.units.slice(0, 6)) if (!u.flying) guest._computePathForUnit(u, goal.x, goal.z);
      }
    };
    run(100);
    // A load over the running match, then a jump back in a replay.
    assert.ok(sim.restoreState(JSON.parse(JSON.stringify(sim.serializeState()))), mapId);
    run(90);
    const frame = sim.captureKeyframe();
    const replay = () => {
      for (let i = 0; i < 40; i++) sim.step(SIM_DT);
      return computeCheckpointHash(sim);
    };
    const first = replay();
    assert.ok(sim.restoreKeyframe(frame), mapId);
    checks[0].watch();
    assert.equal(replay(), first, `${mapId}: a jump back changed the match`);

    for (const { stats } of checks) {
      total.searches += stats.searches;
      total.repeats += stats.repeats;
      total.edits += stats.edits;
    }
    for (const what of trouble.did) did.add(what);
  });
  assert.ok(total.repeats > 1000 && total.edits > 500, JSON.stringify(total));
  const buildings = ['wallgate', 'wall', 'sale', 'razed building', 'fallen prop', 'ally', 'war'];
  const crossings = ['fallen bridge', 'hacked bridge', 'collapsed passage', 'cleared passage'];
  const strikes = [...Object.values(DISASTER_TYPES), 'emp_shockwave', 'catalyst_strike'];
  for (const what of [...buildings, ...crossings, ...strikes]) assert.ok(did.has(what), `no match had a ${what}`);
});
