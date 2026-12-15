import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { AICommander } from '../src/game/ai.js';
import { TILE_SIZE } from '../src/engine/math.js';
import type { AIBuildingState, AISimulationLike, AIUnitState } from '../src/game/ai/perception.js';
import { MAX_TOTAL_POP_CAP, SIM_DT, UNITS } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';

test('a tier 4 AI reaches 340 through two trained MCVs, even when the resource picker repeats a claimed basin', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 2925, enableAI: false });
  const team = 1;
  const ai = new AICommander(sim, team, { difficulty: 'hard' });
  const ownedYards = () => sim.buildings.filter((b) => b.hp > 0 && b.team === team && b.type === 'yard');
  const main = ownedYards()[0];
  main.yardTier = 4;
  assert.ok(placeNearSpawn(sim, team, 'power'));
  const factory = placeNearSpawn(sim, team, 'factory');
  assert.ok(factory);
  const snapshot = () => {
    const snap = ai.perception.perceive(true)!;
    ai.influenceMap.update(sim, team, snap);
    return snap;
  };
  for (const cap of [310, 340]) {
    sim.teams[team].credits = 5000;
    sim.teams[team].alloy = 1200;
    assert.ok(sim.queueProduction(team, 'vehicle', 'mcv'));
    sim._updateProduction(UNITS.mcv.buildTime * 2);
    const mcv = sim.units.find((u) => u.team === team && u.type === 'mcv');
    assert.ok(mcv);
    const prior = ownedYards();
    Object.assign(ai.influenceMap, {
      findBestExpansionSpot: () => prior.at(-1),
      findSafestTile: () => prior.at(-1),
    });
    const start = { x: mcv.x, z: mcv.z };
    for (let tick = 0; tick < 45 / SIM_DT && sim.getPopCap(team) < cap; tick++) {
      if (tick % 20 === 0) ai._handleMcvDeploy(snapshot());
      sim.step(SIM_DT);
    }
    assert.equal(sim.getPopCap(team), cap, 'paid MCV must actually deploy and finish building');
    assert.ok(!sim.unitById.has(mcv.id));
    const added = ownedYards().find((y) => !prior.includes(y))!;
    assert.ok(prior.every((y) => Math.hypot(added.x - y.x, added.z - y.z) >= 22));
    assert.ok(Math.hypot(start.x - added.x, start.z - added.z) > TILE_SIZE);
  }
  assert.equal(sim.getPopCap(team), MAX_TOTAL_POP_CAP);
  assert.equal(ownedYards().length, 3);
  assert.ok(!sim.buildings.some((b) => b.team === team && b.type === 'relay_pylon'));
});

test('capacity deployment rejects partial routes, danger and partially shrouded footprints and retries alternate sites', () => {
  const unit: AIUnitState = { id: 12, type: 'mcv', team: 1, x: 80, z: 80, state: 'IDLE', hp: 3000, maxHp: 3000 };
  const yard: AIBuildingState = {
    id: 11,
    type: 'yard',
    team: 1,
    x: 80,
    z: 80,
    tx: 38,
    tz: 38,
    w: 4,
    h: 4,
    hp: 4000,
    maxHp: 4000,
    yardTier: 4,
  };
  const goals: number[] = [];
  const probes: number[] = [];
  const routes: number[] = [];
  const sim: AISimulationLike = {
    teams: [{}, { allianceTeam: 3 }],
    buildings: [yard],
    units: [unit],
    canDeployMcvAt: (_team, tx, tz) => {
      const x = (tx + 2) * TILE_SIZE;
      probes.push(x);
      return tz === 38 && x > 80;
    },
    pathfinder: {
      findPathWorld: (_x, _z, x, z, options) => {
        assert.equal(options?.teamId, 1);
        assert.equal(options?.teamAlliance, 3);
        assert.equal(options?.allowPartial, false);
        routes.push(x);
        return [{ x: x < 132 ? x - 4 : x, z }];
      },
    },
    issueMove: (_ids, x) => goals.push(x),
  };
  const ai = new AICommander(sim, 1);
  const fog = {
    isVisible: (tx: number, tz: number) => tx >= 38 && tx < 80 && tz >= 38 && tz < 42 && !(tx === 49 && tz === 38),
  };
  ai.influenceMap.sample = (layer, x) => (layer === 'threat' && x === 104 ? 20 : 0);
  const run = () => ai._handleMcvDeploy({ myBuildings: [yard], myUnits: [unit], fog });
  for (let i = 0; i < 10 && !goals.length; i++) run();
  assert.ok(!probes.includes(102), 'reject the site when a corner is hidden');
  assert.ok(!routes.includes(104), 'avoid the high-threat site');
  assert.ok(
    routes.some((x) => x < 132),
    'exercise paths ending short of the selected footprint'
  );
  assert.equal(goals.length, 1);
  assert.ok(goals[0] >= 132);
});

test('a nomadic yard limit and a monolith defender both suppress capacity expansion', () => {
  const yard: AIBuildingState = {
    id: 1,
    type: 'yard',
    team: 1,
    x: 42,
    z: 36,
    tx: 19,
    tz: 16,
    w: 4,
    h: 4,
    hp: 4000,
    maxHp: 4000,
    yardTier: 4,
  };
  const mcv: AIUnitState = { id: 2, type: 'mcv', team: 1, x: 88, z: 36, state: 'IDLE', hp: 3000, maxHp: 3000 };
  const sim: AISimulationLike = {
    teams: [{}, { siegeRole: 'defender' }],
    gameMode: 'nomadic_mcv',
    nomadic: { active: true, config: { maxYardCount: 1 } },
    canDeployMcvAt: () => assert.fail('unexpected site probe'),
    deployMcv: () => assert.fail('unexpected deployment'),
    issueMove: () => assert.fail('unexpected move'),
  };
  const ai = new AICommander(sim, 1);
  const run = () => ai._handleMcvDeploy({ myBuildings: [yard], myUnits: [mcv], fog: { isVisible: () => true } });
  run();
  sim.nomadic = null;
  sim.gameMode = 'monolith_siege';
  run();
});
