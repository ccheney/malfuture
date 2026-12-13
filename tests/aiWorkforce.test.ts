import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { AIUtilityBrain } from '../src/game/ai/utilityBrain.js';
import { findRefineryBasin, hasClearScrapApproach, planWorkforce, vitrixRecovery } from '../src/game/ai/workforce.js';
import { AI_DIFFICULTIES, BUILDINGS, FACTION_ORDER, SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';

const yard = { id: 1, team: 1, type: 'yard', tx: 25, tz: 25, w: 4, h: 4, hp: 1, maxHp: 1, x: 54, z: 54 };

test('AI keeps the entire footprint off a known scrap pile and leaves a one-tile approach', () => {
  const pile = { id: 1, tx: 38, tz: 29, x: 38.5 * TILE_SIZE, z: 29.5 * TILE_SIZE, amount: 10000, lastSeen: 0 };
  const solver = new AIEconomicSolver({
    scrapFields: [pile],
    canPlaceBuilding: (_team, _type, tx, tz) => tx === 36 && tz === 28,
  });
  const plan = (type: string, fields = [pile], firstLegal = false) =>
    solver.findBuildSpot(type, [yard], { knownScrapFields: fields }, null, firstLegal);
  for (const firstLegal of [false, true]) {
    assert.equal(plan('extractor', [pile], firstLegal), null, 'far corner would cover the pile');
    assert.equal(plan('silo', [pile], firstLegal), null, 'edge would block the adjacent tile');
    assert.deepEqual(plan('extractor', [], firstLegal), { tx: 36, tz: 28 }, 'unexplored pile is unknown');
    assert.deepEqual(plan('extractor', [{ ...pile, amount: 0 }], firstLegal), { tx: 36, tz: 28 });
  }
});

test('Rustbasin smelter exit stays on the same side of the ridge as the starter scrap', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false });
  const fog = sim.updateTeamFog(1);
  const buildings = sim.buildings.filter((b) => b.team === 1);
  const pile = sim.scrapFields.find((f) => f.isStarter && fog.isVisible?.(f.tx, f.tz));
  assert.ok(pile);
  const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.hard);
  const spot = solver.findBuildSpot('extractor', buildings, { fog });
  assert.ok(spot);
  const dockZ = spot.tz + BUILDINGS.extractor.h;
  assert.ok(dockZ <= pile.tz, 'the route should not pass through the planned smelter');
  assert.ok(sim.pathfinder.hasLineOfSight(spot.tx, dockZ, pile.tx, pile.tz, { teamId: 1 }));
});

test('haul routes and refinery expansions use visible terrain, deposits and known facilities', () => {
  const fog = {
    isVisible: (x: number) => x !== 42,
    isWorldVisible: (x: number) => Math.floor(x / TILE_SIZE) !== 42,
  };
  const sim = { pathfinder: { hasLineOfSight: () => assert.fail('probe crossed hidden tile') } };
  assert.equal(hasClearScrapApproach(sim, 1, fog, 41, 30, { tx: 43, tz: 31 }), false);

  const amount = new Uint16Array(MAP_SIZE * MAP_SIZE);
  const tiles = Int32Array.from([42, 39, 25], (x) => 30 * MAP_SIZE + x);
  amount[tiles[0]] = 950; // Hidden.
  amount[tiles[1]] = 650;
  amount[tiles[2]] = 800; // Already served by the first refinery.
  const crystals = { amount, activeCrystalTiles: tiles, activeCrystalCount: tiles.length };
  const ref = { ...yard, type: 'refinery' };
  assert.deepEqual(findRefineryBasin(crystals, fog, [ref], 27, 27), { tx: 39, tz: 30 });
});

test('worker orders balance both resources and respond to raw input and committed workers', () => {
  const team = { rawVtx: 400, rawVtxCap: 800, rawScrap: 150, rawScrapCap: 1100 };
  const ref = { ...yard, type: 'refinery', yardTier: 1, buildProgress: 1 };
  const smelter = { ...ref, type: 'extractor' };
  const buildings = [ref, smelter];
  const plan = (harvesters: number, salvagers: number, fields = 1) =>
    planWorkforce(team, buildings, harvesters, salvagers, fields, 'hard', AI_DIFFICULTIES.hard.targetHarvesters, null);
  assert.equal(plan(1, 1).next, 'harvester');
  assert.equal(plan(2, 1).next, 'salvager', 'a single pile can support multiple crawlers');
  assert.equal(plan(2, 1, 0).next, null);
  assert.equal(plan(1, 0).next, 'salvager', 'restore a lost income source first');
  team.rawScrap = 1080;
  assert.equal(plan(2, 1).next, null, 'avoid crowding a full hopper');
  team.rawVtx = 0;
  assert.equal(plan(2, 1).next, 'harvester');
  buildings.push({ ...ref, buildProgress: 0.75 });
  assert.equal(plan(2, 1).next, null, 'a third harvester is on the way with the refinery');
  ref.yardTier = 2;
  assert.equal(plan(2, 1).next, 'harvester', 'scale up after an upgrade');
  team.rawVtx = 780;
  assert.equal(plan(2, 1).next, null, 'pause hiring while processing catches up');
});

test('an early harvester loss triggers a market sale and the cheapest available way to replace it', () => {
  for (const hasFactory of [false, true]) {
    const sim = new Simulation({ mapId: 'rustbasin', seed: 31781, aiFaction: 'chitin', enableAI: false });
    const ts = sim.teams[1];
    // The foundry case starts in a brownout. Turbine spending must not consume
    // the replacement's budget and leave the base without Vitrix income.
    assert.ok(placeNearSpawn(sim, 1, hasFactory ? 'factory' : 'power'));
    const harvester = sim.units.find((u) => u.team === 1 && u.type === 'harvester')!;
    harvester.hp = 0;
    sim._cleanupDead();
    ts.credits = hasFactory ? 500 : 1415;
    ts.alloy = 900;
    const brain = new AIUtilityBrain(1, ts.faction, AI_DIFFICULTIES.hard, 31781);
    const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.hard);
    const sale = brain.executeStrategicDecisions(sim, {}).marketTrade;
    assert.ok(sale && sale.action === 'sell_alloy');
    assert.equal(ts.alloy, 900 - sale.amount);
    solver.update(1);
    const owned = sim.buildings.filter((b) => b.team === 1);
    assert.equal(owned.filter((b) => b.type === 'refinery').length, hasFactory ? 1 : 2);
    assert.equal(ts.queues.vehicle.filter((q) => q.type === 'harvester').length, hasFactory ? 1 : 0);
    assert.equal(vitrixRecovery(sim, 1, owned, []), null, 'do not fund the same replacement again');
    for (let t = 0; t < 30 / SIM_DT; t++) sim.step(SIM_DT);
    assert.equal(sim.units.filter((u) => u.team === 1 && u.type === 'harvester').length, 1);
  }
});

test('six Hard commanders mine their own starter piles with the free smelter crawlers', () => {
  const sim = new Simulation({
    seed: 1337,
    mapId: 'helios_commons',
    procedural: { players: 6 },
    slots: Array.from({ length: 6 }, (_, i) => ({
      allianceTeam: i + 1,
      isHuman: false,
      difficulty: AI_DIFFICULTIES.hard.id,
      faction: FACTION_ORDER[i % FACTION_ORDER.length],
    })),
  });
  const starters = sim.scrapFields.filter((field) => field.isStarter);
  assert.equal(starters.length, 6);
  const homes = sim.teams.map((_, team) => {
    const yard = sim.buildings.find((b) => b.type === 'yard' && b.team === team)!;
    const distance = (p: (typeof starters)[number]) => Math.hypot(p.x - yard.x, p.z - yard.z);
    return starters.reduce((a, b) => (distance(a) < distance(b) ? a : b));
  });
  assert.equal(new Set(homes).size, 6);
  const mined = new Set<number>();
  for (let tick = 0; tick < 210 / SIM_DT && mined.size < homes.length; tick++) {
    sim.step(SIM_DT);
    for (const u of sim.units) {
      const pile = homes[u.team];
      if (u.type === 'salvager' && u.targetScrapId === pile?.id && u.cargo > 0 && pile.amount < pile.maxAmount) {
        mined.add(u.team);
      }
    }
  }
  assert.equal(mined.size, 6, `starter scrap remaining: ${homes.map((pile) => pile.amount)}`);
});
