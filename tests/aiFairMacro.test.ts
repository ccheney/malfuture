import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { AI_DIFFICULTIES, BUILDINGS, SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { AIPerception } from '../src/game/ai/perception.js';
import { AIUtilityBrain } from '../src/game/ai/utilityBrain.js';

function mockBld(id: number, type: string, tx: number, tz: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    team: 1,
    type,
    hp: 1000,
    maxHp: 1000,
    buildProgress: 1,
    x: tx * TILE_SIZE,
    z: tz * TILE_SIZE,
    tx,
    tz,
    w: 4,
    h: 4,
    ...extra,
  };
}

function placeValid(sim: Simulation, solver: AIEconomicSolver, team: number, type: string, instant = true) {
  const myBuildings = sim.buildings.filter((b) => b.team === team && b.hp > 0);
  const spot = solver.findBuildSpot(type, myBuildings);
  assert.ok(spot, `could not find valid build spot for ${type}`);
  const b = sim.placeBuilding(team, type, spot.tx, spot.tz, { free: true, instant });
  assert.ok(b, `failed to place ${type} at (${spot.tx}, ${spot.tz})`);
  return b;
}

test('geotap search skips unreachable vents but keeps tangent centers and unrestricted placement', () => {
  const sources = [
    { tx: 1, tz: 1, radiusTiles: 12 },
    { tx: 46.49, tz: 48.5, radiusTiles: 2 },
  ];
  let checks = 0;
  const solver = new AIEconomicSolver(
    {
      getInfluenceSources: () => sources,
      canPlaceBuilding: (_team, _type, x, z) => {
        checks++;
        return x === 47 && z === 47;
      },
    },
    1
  );
  const vent = {
    id: 1,
    x: 50 * TILE_SIZE,
    z: 50 * TILE_SIZE,
    tx: 50,
    tz: 50,
    radius: 5,
    suppressed: false,
    tappedByTeam: -1,
    lastSeen: 0,
  };
  const search = () => solver._findUntappedGeoVentSpot([], { knownGeoVents: [vent] });
  assert.equal(search(), null);
  assert.equal(checks, 0);
  sources[1].tx = 46.5;
  assert.deepEqual(search(), { tx: 47, tz: 47 });
  sources.length = 0;
  assert.deepEqual(search(), { tx: 47, tz: 47 });
});

test('AI scans overlapping influence disks once in row order at the map edge', () => {
  const yard = mockBld(1, 'yard', 0, MAP_SIZE - 4);
  const sources = [
    { tx: 2, tz: MAP_SIZE - 2, radiusTiles: 4 },
    { tx: 6, tz: MAP_SIZE - 4, radiusTiles: 3.5 },
  ];
  const visits: number[] = [];
  const solver = new AIEconomicSolver(
    {
      getInfluenceSources: () => sources,
      canPlaceBuilding: (_team, _type, x, z) => {
        visits.push(z * MAP_SIZE + x);
        return false;
      },
    },
    1
  );
  const expected = new Set<number>();
  const { w, h } = BUILDINGS.power;
  for (const { tx, tz, radiusTiles } of sources) {
    const radius = Math.ceil(radiusTiles);
    for (let z = tz - radius; z <= tz + radius; z++) {
      for (let x = tx - radius; x <= tx + radius; x++) {
        if (x < 0 || z < 0 || x + w > MAP_SIZE || z + h > MAP_SIZE) continue;
        if (Math.hypot(x - tx, z - tz) <= radius + 0.5) expected.add(z * MAP_SIZE + x);
      }
    }
  }
  assert.equal(solver.findBuildSpot('power', [yard]), null);
  assert.deepEqual(visits, [...expected]);
});

test('AI building margin excludes the footprint, includes corners and never wraps at map edges', () => {
  const grid = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const solver = new AIEconomicSolver({ pathfinder: { buildingGrid: grid } });
  for (const x of [0, 23, MAP_SIZE - 3]) {
    for (const z of [0, 16, MAP_SIZE - 2]) {
      for (let dz = -1; dz <= 2; dz++) {
        for (let dx = -1; dx <= 3; dx++) {
          const idx = (z + dz) * MAP_SIZE + x + dx;
          grid[idx] = 1;
          const inBounds = x + dx >= 0 && x + dx < MAP_SIZE && z + dz >= 0 && z + dz < MAP_SIZE;
          const margin = dx === -1 || dx === 3 || dz === -1 || dz === 2;
          assert.equal(solver.hasOneTileMargin(x, z, 3, 2), !(inBounds && margin));
          grid[idx] = 0;
        }
      }
    }
  }
});

test('wall placement allows straight lines and perimeter corners but rejects blocks and junctions', () => {
  const yard = mockBld(1, 'yard', 40, 40);
  const solver = new AIEconomicSolver({
    getInfluenceSources: () => [
      { tx: 100, tz: 100, radiusTiles: 10, kind: 'salvage' },
      { tx: 42, tz: 42, radiusTiles: 20 },
    ],
    canPlaceBuilding: (_team, _type, x, z) => x === 53 && z === 53,
  });
  const walls = [
    [53, 52],
    [52, 53],
    [52, 52],
    [54, 53],
  ].map(([x, z], i) => mockBld(i + 2, 'wall', x, z, { w: 1, h: 1 }));
  const [north, west, diagonal, east] = walls;
  const spot = { tx: 53, tz: 53 };
  assert.deepEqual(solver.findBuildSpot('wall', [yard, north, west]), spot);
  assert.deepEqual(solver.findBuildSpot('wall', [yard, west, east]), spot);
  assert.equal(solver.findBuildSpot('wall', [yard, north, west, diagonal]), null);
  assert.equal(solver.findBuildSpot('wall', [yard, north, west, east]), null);
});

test('AI_DIFFICULTIES keeps fair tiers strictly 1.0x with tuned Hard/Brutal trainer caps and harass timers', () => {
  for (const diff of ['easy', 'normal', 'hard', 'brutal'] as const) {
    const cfg = AI_DIFFICULTIES[diff];
    assert.equal(cfg.incomeMult, 1.0, `${diff} must keep 1.0x income`);
    assert.equal(cfg.buildRateMult, 1.0, `${diff} must keep 1.0x build speed`);
  }
  assert.equal(AI_DIFFICULTIES.unfair.incomeMult, 1.4);
  assert.equal(AI_DIFFICULTIES.unfair.buildRateMult, 1.4);

  // Easy stays forgiving
  assert.equal(AI_DIFFICULTIES.easy.maxFactories, 1);
  assert.equal(AI_DIFFICULTIES.easy.maxCombatUnits, 18);
  assert.equal(AI_DIFFICULTIES.easy.attackGraceSec, 240);
  assert.equal(AI_DIFFICULTIES.easy.allowTech, false);
  assert.equal(AI_DIFFICULTIES.easy.allowEarlyHarass, false);

  // Normal stays 1-factory slower macro
  assert.equal(AI_DIFFICULTIES.normal.maxFactories, 1);
  assert.equal(AI_DIFFICULTIES.normal.unitProdCooldown, 3.0);
  assert.equal(AI_DIFFICULTIES.normal.allowEarlyHarass, false);

  // Hard & Brutal multi-production & tempo tuning
  assert.equal(AI_DIFFICULTIES.hard.unitProdCooldown, 0);
  assert.equal(AI_DIFFICULTIES.hard.maxFactories, 2);
  assert.equal(AI_DIFFICULTIES.hard.maxDroidBays, 2);
  assert.equal(AI_DIFFICULTIES.hard.maxHelipads, 1);
  assert.equal(AI_DIFFICULTIES.hard.allowEarlyHarass, true);
  assert.equal(AI_DIFFICULTIES.hard.earlyHarassSec, 65);
  assert.equal(AI_DIFFICULTIES.hard.attackGraceSec, 85);

  assert.equal(AI_DIFFICULTIES.brutal.unitProdCooldown, 0);
  assert.equal(AI_DIFFICULTIES.brutal.maxFactories, 3);
  assert.equal(AI_DIFFICULTIES.brutal.maxDroidBays, 2);
  assert.equal(AI_DIFFICULTIES.brutal.maxHelipads, 2);
  assert.equal(AI_DIFFICULTIES.brutal.allowEarlyHarass, true);
  assert.equal(AI_DIFFICULTIES.brutal.earlyHarassSec, 50);
  assert.equal(AI_DIFFICULTIES.brutal.attackGraceSec, 60);
});

test('Brutal AI scales fairly at 1.0x economy to >= 2 War Foundries within a 6-minute match', () => {
  const sim = new Simulation({
    mapId: 'quadrant_megaplex',
    difficulty: 'brutal',
    enableAI: true,
    seed: 741287,
  });
  let peakFactories = 0;
  for (let t = 0; t < 7200; t++) {
    sim.step(SIM_DT);
    if (t % 120 === 0 || t === 7199) {
      const fCount = sim.buildings.filter((b) => b.team === 1 && b.hp > 0 && b.type === 'factory').length;
      if (fCount > peakFactories) peakFactories = fCount;
    }
  }
  assert.ok(
    peakFactories >= 2,
    `Brutal 1.0x AI must scale to >= 2 War Foundries within 6 minutes (peak got ${peakFactories})`
  );
});

test('A defended base keeps refinery savings through an attack when raw Vitrix backs up', () => {
  const difficulty = AI_DIFFICULTIES.brutal;
  const solver = new AIEconomicSolver({ time: 270 }, 1, { ...difficulty, maxWalls: 0 });
  solver.findBuildSpot = () => ({ tx: 14, tz: 15 });
  const brain = new AIUtilityBrain(1, 'glassbone', difficulty).lastGoal;
  brain.shouldDefend = true;
  const types = ['yard', 'power', 'refinery', 'extractor', 'droidbay', 'factory', 'turret', 'turret'];
  const buildings = types.map((type, i) => mockBld(i, type, i * 4, 20));
  const team = { faction: 'glassbone', powerProduced: 200, credits: 1500, rawVtx: 720, rawVtxCap: 800 };
  const choose = () => solver.chooseNextBuilding(team, buildings, [], { underAttack: true }, null, brain)?.type;
  assert.equal(choose(), 'radar', 'No refinery commitment yet');
  solver._savingForBuilding = { type: 'refinery', credits: BUILDINGS.refinery.cost, alloy: 0 };
  assert.equal(choose(), 'refinery');
  team.rawVtx = 100;
  assert.equal(choose(), 'radar', 'Processing has caught up');
  team.rawVtx = 720;
  buildings.pop();
  assert.equal(choose(), 'turret', 'An exposed base still gets urgent defenses');
});

test('Same-tick building placement places a newly queued structure in the same update() tick without 1-tick lag', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'hard',
    enableAI: false,
    seed: 1337,
  });
  const ts = sim.teams[1];
  ts.credits = 2500;
  ts.alloy = 800;
  ts.readyBuilding = null;

  const beforeCount = sim.buildings.filter((b) => b.team === 1 && b.hp > 0).length;
  const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.hard);
  solver.update(0.5, null, null, null);

  const afterCount = sim.buildings.filter((b) => b.team === 1 && b.hp > 0).length;
  assert.equal(afterCount, beforeCount + 1, 'building must be placed in the same update() tick it was queued');
  assert.equal(ts.readyBuilding, null, 'readyBuilding must be consumed in the same tick');
});

test('2-item per-lane queue buffer keeps Hard/Brutal factories and droid bays busy while Easy stays single-queued', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'brutal',
    enableAI: false,
    seed: 2026,
  });
  const ts = sim.teams[1];
  ts.credits = 6000;
  ts.alloy = 2000;

  const brutalSolver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.brutal);
  placeValid(sim, brutalSolver, 1, 'power');
  placeValid(sim, brutalSolver, 1, 'power');
  placeValid(sim, brutalSolver, 1, 'droidbay');
  placeValid(sim, brutalSolver, 1, 'refinery');
  placeValid(sim, brutalSolver, 1, 'factory');

  brutalSolver.update(0.4, null, null, null);

  assert.equal(
    ts.queues.vehicle.length,
    2,
    `Brutal factory lane should maintain a 2-item queue buffer (got ${ts.queues.vehicle.length})`
  );
  assert.equal(
    ts.queues.droid.length,
    2,
    `Brutal droidbay lane should maintain a 2-item queue buffer (got ${ts.queues.droid.length})`
  );

  // Easy stays single-queued (depth 1)
  ts.queues.vehicle.length = 0;
  ts.queues.droid.length = 0;
  const easySolver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.easy);
  easySolver._unitProdTimer = 20;
  easySolver.update(0.5, null, null, null);
  assert.ok(ts.queues.vehicle.length <= 1, `Easy vehicle queue must stay <= 1 (got ${ts.queues.vehicle.length})`);
  assert.ok(ts.queues.droid.length <= 1, `Easy droid queue must stay <= 1 (got ${ts.queues.droid.length})`);
});

test('Brownout power triage sheds non-essential structures via toggleBuildingPower and restores them on surplus', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'hard',
    enableAI: false,
    seed: 4242,
  });
  const ts = sim.teams[1];
  ts.credits = 200; // cannot immediately build a power plant
  ts.alloy = 0;

  const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.hard);
  // Team 1 starts with Yard (+40) + Refinery (-35) = +5 surplus.
  // Adding Power (+100), Superweapon (-80), Radar (-25), Silo (-10), AlloySilo (-10) => -20 deficit (lowPower).
  placeValid(sim, solver, 1, 'power');
  placeValid(sim, solver, 1, 'superweapon');
  const radar = placeValid(sim, solver, 1, 'radar');
  const silo = placeValid(sim, solver, 1, 'silo');
  const alloySilo = placeValid(sim, solver, 1, 'alloysilo');
  sim.recalculateEconomy();
  assert.equal(ts.lowPower, true, 'setup must start in brownout');

  solver.update(0.5, null, null, null);

  assert.equal(ts.lowPower, false, 'power triage must shed non-essential structures to restore positive power');
  assert.ok(
    alloySilo.poweredOff || silo.poweredOff,
    'non-essential silo/alloysilo should be powered down during brownout'
  );
  assert.equal(radar.poweredOff, false, 'radar should remain online when shedding silos is enough');

  // Adding a Power Plant restores surplus -> shed buildings turn back on
  placeValid(sim, solver, 1, 'power');
  sim.recalculateEconomy();
  solver.update(0.5, null, null, null);

  assert.equal(silo.poweredOff, false, 'silo must be powered back on after surplus returns');
  assert.equal(alloySilo.poweredOff, false, 'alloysilo must be powered back on after surplus returns');
});

test('Crisis mobilization clears saving reserves, suppresses alloy freeze, skips passive buildings, and enables emergency market trade', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'normal',
    enableAI: false,
    seed: 9001,
  });
  const ts = sim.teams[1];
  ts.credits = 450;
  ts.alloy = 500;

  const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.normal);
  placeValid(sim, solver, 1, 'power');
  placeValid(sim, solver, 1, 'power');
  placeValid(sim, solver, 1, 'droidbay');
  placeValid(sim, solver, 1, 'factory');
  placeValid(sim, solver, 1, 'radar');
  placeValid(sim, solver, 1, 'refinery');
  sim.recalculateEconomy();

  solver._savingForBuilding = { type: 'tech', credits: 1400, alloy: 400 };
  solver._savingForResearch = { id: 'upg_armor_hp', credits: 500, alloy: 200 };
  solver._savingForYard = { type: 'yard_upgrade', tier: 2, credits: 1200, alloy: 300 };

  const crisisBrainState = {
    topGoal: 'launchAttack',
    scores: {
      defendHome: 0.2,
      expandEconomy: 0.2,
      techUp: 0.2,
      captureObjectives: 0.5,
      launchAttack: 1.4,
      harassHarvesters: 0.1,
      advanceWonder: 0,
      buildSuperweapon: 0,
    },
    personality: 'boom' as const,
    shouldAttackWave: true,
    shouldDefend: false,
    shouldExpand: false,
    shouldTech: false,
    allInPush: true,
    contestKind: 'relic' as const,
    crisisStage: 'mobilize' as const,
    crisisTimeLeft: 95,
    crisisTargetPos: { x: 20, z: 20 },
    crisisTargetBuildingId: 99,
    targetWaveSize: 10,
    readyCombatCount: 4,
    harvRaidTarget: null,
  };

  // Non-power passive structures (walls/silos/tech/wonders) must be skipped during mobilize crisis
  const plan = solver.chooseNextBuilding(
    ts,
    sim.buildings.filter((b) => b.team === 1 && b.hp > 0),
    sim.units.filter((u) => u.team === 1 && u.hp > 0),
    null,
    null,
    crisisBrainState
  );
  assert.equal(
    plan,
    null,
    'crisis mobilize must skip non-essential walls/silos/tech/wonders when power & trainers exist'
  );

  // Even on Normal (unitProdCooldown: 3.0) with _unitProdTimer = 0, crisis forces cooldown = 0 and clears reserves
  solver._unitProdTimer = 0;
  const res = solver.update(0.25, null, null, crisisBrainState);
  assert.equal(res?.savingForBuilding, null, 'crisis mobilize must clear non-power building saving reserve');
  assert.equal(res?.savingForResearch, null, 'crisis mobilize must clear research saving reserve');
  assert.equal(solver._savingForYard, null, 'crisis mobilize must clear yard upgrade reserve');
  assert.ok(
    ts.queues.vehicle.length > 0 || ts.queues.droid.length > 0,
    'crisis mobilize on Normal must override unitProdCooldown and queue combat/sapper units immediately'
  );

  // UtilityBrain skips advanceWonder during crisis and performs emergency market alloy sell when credits are low
  const brain = new AIUtilityBrain(1, 'ironbloom', AI_DIFFICULTIES.normal, 100);
  const marketCalls: Array<{ cmd: string; payload?: Record<string, unknown> }> = [];
  const fakeSim: any = {
    time: 200,
    teams: [
      { allianceTeam: 0, faction: 'ironbloom' },
      { allianceTeam: 1, faction: 'ironbloom', credits: 300, alloy: 450, storageCap: 2000, alloyStorageCap: 1000 },
    ],
    buildings: [mockBld(1, 'yard', 20, 20), mockBld(2, 'wonder', 25, 20, { wonderStage: 1 })],
    units: [],
    strategy: { doctrines: {}, directives: {}, wonderStages: { 2: 1 } },
    executeNetCommand: (_team: number, cmd: string, payload?: Record<string, unknown>) => {
      marketCalls.push({ cmd, payload });
      return true;
    },
  };
  const actions = brain.executeStrategicDecisions(fakeSim, {}, crisisBrainState);
  assert.equal(actions.advancedWonder, undefined, 'must skip advanceWonder during active enemy countdown crisis');
  assert.equal(
    actions.marketTrade?.action,
    'sell_alloy',
    'must trigger emergency sell_alloy during crisis cash crunch'
  );
  assert.ok(marketCalls.some((c) => c.cmd === 'tradeMarket'));
});

test('AIUtilityBrain respects getWonderStageCost, picks shortest-timeLeft contestKind, transitions crisisStage, and ramps waves by time only', () => {
  const brain = new AIUtilityBrain(1, 'ironbloom', AI_DIFFICULTIES.hard, 777);

  // 1. Custom getWonderStageCost (cheaper than hardcoded 2200/750) is respected
  const wonderCalls: number[] = [];
  const customWonderSim: any = {
    time: 300,
    teams: [
      { allianceTeam: 0, faction: 'ironbloom' },
      { allianceTeam: 1, faction: 'ironbloom', credits: 1600, alloy: 500, storageCap: 4000, alloyStorageCap: 2000 },
    ],
    buildings: [
      mockBld(1, 'yard', 20, 20),
      mockBld(2, 'tech', 24, 20, { hp: 800, maxHp: 800, w: 3, h: 3 }),
      mockBld(3, 'wonder', 28, 20, { hp: 2000, maxHp: 2000, wonderStage: 1 }),
    ],
    units: [],
    strategy: {
      doctrines: { 1: 'ironbloom_bastion' },
      directives: {},
      wonderStages: { 3: 1 },
      getWonderStageCost: () => ({ vtx: 1500, alloy: 400 }),
    },
    executeNetCommand: (_team: number, cmd: string, payload?: Record<string, unknown>) => {
      if (cmd === 'advanceWonder') wonderCalls.push(Number(payload?.buildingId));
      return true;
    },
  };
  const stateW = brain.evaluate(customWonderSim, {}, null, 2.0);
  const actionsW = brain.executeStrategicDecisions(customWonderSim, {}, stateW);
  assert.equal(
    actionsW.advancedWonder,
    3,
    'AI must advance Wonder when credits/alloy satisfy custom getWonderStageCost'
  );
  assert.deepEqual(wonderCalls, [3]);

  // 2. contestKind chooses shortest timeLeft across relic / wonder / sacred, and crisisStage matches thresholds
  const multiCountdownSim: any = {
    time: 260,
    teams: [
      { allianceTeam: 0, faction: 'glassbone' },
      { allianceTeam: 1, faction: 'ironbloom', credits: 1000, alloy: 300 },
    ],
    buildings: [{ id: 1, team: 1, type: 'yard', hp: 1000, maxHp: 1000, x: 40, z: 40, tx: 20, tz: 20, w: 4, h: 4 }],
    units: [],
    strategy: { wonderVictory: { active: true, team: 0, buildingId: 55, timeLeft: 140 } },
    worldMechanics: { sacredVictory: { active: true, team: 0, timeLeft: 110 } },
    relics: {
      ascendance: { active: true, team: 0, timeLeft: 45 },
      relics: [{ id: 1, x: 100, z: 100, socketTeam: 0, socketBuildingId: 77 }],
    },
  };
  const hidden = brain.evaluate(multiCountdownSim, {}, null, 2.0);
  assert.equal(hidden.crisisTargetBuildingId, null, 'a countdown alone must not reveal a hidden socket');
  multiCountdownSim.relics.relics[0].exposed = true;
  const intel = new AIPerception(multiCountdownSim, 1, AI_DIFFICULTIES.hard);
  const crisisDesp = brain.evaluate(multiCountdownSim, intel.perceive(true)!, null, 2.0);
  assert.equal(
    crisisDesp.contestKind,
    'relic',
    'contestKind must pick shortest timeLeft (45s relic < 110s sacred < 140s wonder)'
  );
  assert.equal(crisisDesp.crisisStage, 'desperation', 'timeLeft <= 60s must enter desperation stage');
  assert.equal(crisisDesp.crisisTargetBuildingId, 77);

  // Easy stays at crisisStage === 'none' even during enemy countdown
  const easyBrain = new AIUtilityBrain(1, 'ironbloom', AI_DIFFICULTIES.easy, 777);
  const easyCrisis = easyBrain.evaluate(multiCountdownSim, {}, null, 2.0);
  assert.equal(easyCrisis.crisisStage, 'none', 'Easy AI must keep crisisStage at none');

  // 3. Wave size ramps strictly by time (not prematurely jumping when many units exist) and excludes garrisoned units
  const unitsWithGarrison = Array.from({ length: 18 }, (_, i) => ({
    id: 100 + i,
    type: 'tank',
    team: 1,
    x: 40,
    z: 40,
    hp: 300,
    maxHp: 300,
    garrisonedIn: i < 4 ? 500 : null,
  }));
  const calmSim: any = {
    time: 100,
    teams: [{ allianceTeam: 0 }, { allianceTeam: 1, faction: 'ironbloom', credits: 1000, alloy: 300 }],
    buildings: [{ id: 1, team: 1, type: 'yard', hp: 1000, maxHp: 1000, x: 40, z: 40, tx: 20, tz: 20, w: 4, h: 4 }],
    units: unitsWithGarrison,
  };
  const hardBrain = new AIUtilityBrain(1, 'ironbloom', AI_DIFFICULTIES.hard, 100);
  const earlyState = hardBrain.evaluate(calmSim, {}, null, 2.0);
  assert.equal(earlyState.readyCombatCount, 14, 'readyCombatCount must exclude garrisoned units (18 - 4 = 14)');
  calmSim.time = 250;
  const midState = hardBrain.evaluate(calmSim, {}, null, 2.0);
  calmSim.time = 400;
  const lateState = hardBrain.evaluate(calmSim, {}, null, 2.0);
  assert.ok(
    earlyState.targetWaveSize < midState.targetWaveSize && midState.targetWaveSize < lateState.targetWaveSize,
    `Hard wave size must ramp strictly by time (${earlyState.targetWaveSize} < ${midState.targetWaveSize} < ${lateState.targetWaveSize})`
  );
});

test('Faction macro fixes & player commands: Aurelia 1.15x pendingPower, Ironbloom research/slag safety, rally & emergency salvage', () => {
  // 1. Aurelia 1.15x powerOutputMult in pendingPower
  const auSim = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'hard',
    enableAI: false,
    seed: 5150,
    faction: 'ironbloom',
    aiFaction: 'aurelia',
  });
  const auSolver = new AIEconomicSolver(auSim, 1, AI_DIFFICULTIES.hard);
  const auPower = placeValid(auSim, auSolver, 1, 'power', false);
  assert.ok((auPower.buildProgress ?? 1) < 1);
  const auRates = auSolver.computeEconomyRates(
    auSim.teams[1],
    auSim.buildings.filter((b) => b.team === 1 && b.hp > 0),
    auSim.units.filter((u) => u.team === 1 && u.hp > 0)
  );
  assert.equal(
    auRates.pendingPower,
    Math.round((BUILDINGS.power.power || 100) * 1.15),
    'Aurelia pendingPower must account for 1.15x powerOutputMult'
  );

  // 2. Ironbloom research priority activates even when wallCount < 2
  const ibSim = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'hard',
    enableAI: false,
    seed: 5151,
    faction: 'aurelia',
    aiFaction: 'ironbloom',
  });
  const ibYard = ibSim.buildings.find((b) => b.team === 1 && b.type === 'yard')!;
  const ibTs = ibSim.teams[1];
  ibTs.credits = 2000;
  ibTs.alloy = 800;
  const ibSolver = new AIEconomicSolver(ibSim, 1, AI_DIFFICULTIES.hard);
  placeValid(ibSim, ibSolver, 1, 'power');
  placeValid(ibSim, ibSolver, 1, 'refinery');
  placeValid(ibSim, ibSolver, 1, 'extractor');
  const fac = placeValid(ibSim, ibSolver, 1, 'factory');
  ibTs.research.add('upg_harv_boost');
  const nextRes = ibSolver.chooseNextResearch(
    ibTs,
    ibSim.buildings.filter((b) => b.team === 1 && b.hp > 0),
    ibSim.units.filter((u) => u.team === 1 && u.hp > 0)
  );
  assert.equal(
    nextRes,
    'upg_scrap_smelting',
    'Ironbloom should follow IRONBLOOM_RESEARCH_PRIORITY (upg_scrap_smelting before upg_crystal_cracking) even with 0 walls'
  );

  // 3. Rally point update and emergency salvage (< 15% HP under fire)
  const doomedTurbine = placeValid(ibSim, ibSolver, 1, 'turret');
  const doomedFoundation = placeValid(ibSim, ibSolver, 1, 'silo', false);
  doomedTurbine.hp = Math.max(1, Math.floor(doomedTurbine.maxHp * 0.1));
  doomedTurbine.hitFlash = 0.4;
  doomedFoundation.hp = Math.max(1, Math.floor(doomedFoundation.maxHp * 0.1));
  doomedFoundation.hitFlash = 0.4;

  ibSolver.update(6.5, null, null, null);
  assert.ok(fac.rallyPoint, 'factory rally point must be configured toward forward staging');
  assert.ok(
    Math.hypot(fac.rallyPoint!.x - ibYard.x, fac.rallyPoint!.z - ibYard.z) >= 4 * TILE_SIZE,
    'rally point should sit forward from the Construction Yard'
  );
  assert.ok(
    !ibSim.buildings.some((b) => b.id === doomedTurbine.id),
    'fatally exposed turret (<15% HP under fire) must be sold'
  );
  assert.ok(
    !ibSim.buildings.some((b) => b.id === doomedFoundation.id),
    'fatally exposed foundation (<15% HP under fire) must be cancelled'
  );
});
