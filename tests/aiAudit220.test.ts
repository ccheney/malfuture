import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { AI_DIFFICULTIES, BUILDINGS, LAUNCHPAD_CONFIG } from '../src/game/config.js';
import { GEOTAP_SUPPRESS_RADIUS } from '../src/game/hazardSystem.js';
import { Simulation } from '../src/game/simulation.js';
import { AICommander } from '../src/game/ai.js';
import { AIPerception } from '../src/game/ai/perception.js';
import { AIInfluenceMap, GRID_SIZE } from '../src/game/ai/influenceMap.js';
import { AIUtilityBrain } from '../src/game/ai/utilityBrain.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { AISquadCommander } from '../src/game/ai/squadCommander.js';

function createFogStub(
  visibleFn: (wx: number, wz: number) => boolean,
  exploredFn?: (wx: number, wz: number) => boolean
) {
  return {
    isWorldVisible: visibleFn,
    isWorldExplored: exploredFn || visibleFn,
  };
}

function makeInfluenceMapSim(extra: Record<string, unknown> = {}): any {
  return {
    map: {
      size: MAP_SIZE,
      terrain: new Float32Array(MAP_SIZE * MAP_SIZE),
      waterGrid: new Uint8Array(MAP_SIZE * MAP_SIZE),
    },
    teams: [{}, { allianceTeam: 1 }],
    buildings: [],
    units: [],
    ...extra,
  };
}

function makeIdleCombatSquad(leadType: string, tankCount: number): any[] {
  const units: any[] = [
    {
      id: 10,
      type: leadType,
      team: 1,
      x: 45,
      z: 45,
      hp: 100,
      maxHp: 100,
      state: 'IDLE',
      weapon: {},
    },
  ];
  for (let i = 0; i < tankCount; i++) {
    units.push({
      id: 11 + i,
      type: 'tank',
      team: 1,
      x: 47 + i * 2,
      z: 45,
      hp: 300,
      maxHp: 300,
      state: 'IDLE',
      weapon: {},
    });
  }
  return units;
}

test('#220 item 1: readyBuilding refunds via cancelProduction when obstructed, and power plans non-null spot + reuses _plannedSpot', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'brutal',
    enableAI: false,
    seed: 1337,
  });
  const yard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(yard, 'expected team 1 yard');

  const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.brutal);
  const ts = sim.teams[1];
  ts.credits = 2000;
  ts.alloy = 500;
  ts.lowPower = true;
  ts.powerProduced = 100;
  ts.powerConsumed = 120;

  const myBuildings = sim.buildings.filter((b) => b.team === 1 && b.hp > 0);
  const myUnits = sim.units.filter((u) => u.team === 1 && u.hp > 0);
  const powerPlan = solver.chooseNextBuilding(ts, myBuildings, myUnits, null, null, null);
  assert.ok(powerPlan, 'expected power plan when lowPower is true');
  assert.equal(powerPlan.type, 'power');
  assert.ok(
    powerPlan.spot && Number.isFinite(powerPlan.spot.tx) && Number.isFinite(powerPlan.spot.tz),
    'power plan must return a valid non-null spot instead of queuing blind'
  );

  // When placement of readyBuilding fails, cancelProduction must be invoked to refund instead of draining treasury
  const cancelled: Array<{ team: number; cat: string; idx: number | undefined }> = [];
  const origPlace = sim.placeBuilding.bind(sim);
  const origCancel = sim.cancelProduction.bind(sim);
  sim.canPlaceBuilding = () => false;
  sim.placeBuilding = () => null;
  sim.cancelProduction = (team, cat, idx) => {
    cancelled.push({ team, cat, idx });
    return origCancel(team, cat, idx);
  };
  ts.readyBuilding = 'turret';
  solver._plannedSpot = { type: 'turret', tx: yard.tx + 4, tz: yard.tz };
  solver.update(0.5, null, null, null);
  assert.deepEqual(cancelled, [{ team: 1, cat: 'building', idx: 0 }]);
  assert.equal(ts.readyBuilding, null);
  assert.equal(solver._plannedSpot, null);

  // Reuses _plannedSpot when still valid
  sim.canPlaceBuilding = () => true;
  let placedAt = null;
  sim.placeBuilding = (team, type, tx, tz) => {
    placedAt = { team, type, tx, tz };
    return origPlace(team, type, tx, tz, { free: true, instant: true });
  };
  ts.readyBuilding = 'power';
  solver._plannedSpot = { type: 'power', tx: powerPlan.spot.tx, tz: powerPlan.spot.tz };
  solver.update(0.5, null, null, null);
  assert.deepEqual(placedAt, {
    team: 1,
    type: 'power',
    tx: powerPlan.spot.tx,
    tz: powerPlan.spot.tz,
  });
});

test('#220 item 2: Orbital Launchpad threat/control, sabotage/focus priority, and build_rocket -> build_sat -> launch', () => {
  const imap = new AIInfluenceMap(WORLD_SIZE);
  const fakeSimThreat = makeInfluenceMapSim();
  const px = 180;
  const pz = 180;
  imap.update(
    fakeSimThreat,
    1,
    {
      myBuildings: [{ id: 1, type: 'yard', team: 1, x: 40, z: 40, hp: 1000, maxHp: 1000 }] as any,
      myUnits: [],
      knownEnemyBuildings: new Map([
        [99, { id: 99, type: 'launchpad', team: 0, x: px, z: pz, hp: 900, maxHp: 900 }],
      ]) as any,
      knownEnemyUnits: new Map(),
    },
    true
  );
  assert.ok(imap.sample('threat', px, pz) > 0, 'enemy launchpad must register on threat layer');

  imap.update(
    fakeSimThreat,
    1,
    {
      myBuildings: [
        { id: 1, type: 'yard', team: 1, x: 40, z: 40, hp: 1000, maxHp: 1000 },
        { id: 2, type: 'launchpad', team: 1, x: px, z: pz, hp: 900, maxHp: 900 },
      ] as any,
      myUnits: [],
      knownEnemyBuildings: new Map(),
      knownEnemyUnits: new Map(),
    },
    true
  );
  assert.ok(imap.sample('control', px, pz) > 0, 'friendly launchpad must register on control layer');

  // Launchpad progression through _manageLaunchpads while obeying maxOrbitPasses cap
  const actions: Array<{ team: number; type: string; payload: Record<string, unknown> }> = [];
  const pad: any = {
    id: 77,
    type: 'launchpad',
    team: 1,
    x: 50,
    z: 50,
    hp: 900,
    maxHp: 900,
    buildProgress: 1.0,
    rocketStage: 'empty',
  };
  const launchSim: any = {
    time: 300,
    teams: {
      1: {
        credits: 5000,
        alloy: 2000,
        lowPower: false,
        queues: { building: [], vehicle: [], droid: [], research: [] },
      },
    },
    orbitalSats: { 1: { passesRemaining: 0, launchingRockets: [] } },
    executeNetCommand: (team: number, type: string, payload: Record<string, unknown>) => {
      actions.push({ team, type, payload });
      if (payload.action === 'build_rocket') pad.rocketStage = 'rocket_ready';
      else if (payload.action === 'build_sat') pad.rocketStage = 'ready_to_launch';
      else if (payload.action === 'launch') pad.rocketStage = 'launching';
      return true;
    },
  };
  const solver = new AIEconomicSolver(launchSim, 1, AI_DIFFICULTIES.brutal);
  solver._manageLaunchpads(launchSim.teams[1], [pad]);
  assert.equal(actions.at(-1)?.payload?.action, 'build_rocket');
  solver._manageLaunchpads(launchSim.teams[1], [pad]);
  assert.equal(actions.at(-1)?.payload?.action, 'build_sat');
  solver._manageLaunchpads(launchSim.teams[1], [pad]);
  assert.equal(actions.at(-1)?.payload?.action, 'launch');

  // Cap check: when passesRemaining >= maxOrbitPasses, do not trigger another launch
  pad.rocketStage = 'ready_to_launch';
  launchSim.orbitalSats[1].passesRemaining = LAUNCHPAD_CONFIG.maxOrbitPasses;
  const countBefore = actions.length;
  solver._manageLaunchpads(launchSim.teams[1], [pad]);
  assert.equal(actions.length, countBefore, 'must respect maxOrbitPasses limit');

  // Sabotage & Lockdown wiring for launchpad in AISquadCommander
  const cmdOrders: Array<{
    team?: number;
    type: string;
    payload?: Record<string, unknown>;
    ids?: number[];
    x?: number;
    z?: number;
  }> = [];
  const sqSim: any = {
    time: 200,
    teams: [{ allianceTeam: 1 }, { allianceTeam: 2 }],
    units: [
      {
        id: 10,
        type: 'engineer',
        isEngineer: true,
        team: 1,
        x: 109.5,
        z: 100,
        hp: 120,
        maxHp: 120,
        state: 'IDLE',
      },
    ],
    buildings: [
      { id: 1, type: 'yard', team: 1, x: 40, z: 40, hp: 1000, maxHp: 1000, buildProgress: 1 },
      { id: 2, type: 'launchpad', team: 1, x: 48, z: 40, hp: 900, maxHp: 900, buildProgress: 1 },
    ],
    strategy: { isBuildingLockedDown: () => false },
    executeNetCommand: (team: number, type: string, payload: Record<string, unknown>) => {
      cmdOrders.push({ team, type, payload });
      return true;
    },
    issueMove: (ids: number[], x: number, z: number) => cmdOrders.push({ type: 'move', ids, x, z }),
  };
  const sq = new AISquadCommander(sqSim, 1, AI_DIFFICULTIES.brutal);
  sq._handleSappers(
    { allianceTeam: 2 } as any,
    sqSim.buildings,
    sqSim.units,
    {
      knownEnemyBuildings: new Map([
        [
          500,
          {
            id: 500,
            type: 'launchpad',
            team: 0,
            x: 112,
            z: 100,
            tx: 27,
            tz: 24,
            w: 3,
            h: 3,
            hp: 900,
            maxHp: 900,
          },
        ],
      ]),
    } as any,
    null,
    { x: 40, z: 40 }
  );
  assert.ok(
    cmdOrders.some((o) => o.type === 'sabotageFactory' && o.payload?.buildingId === 500),
    'Sapper must target enemy launchpad for sabotage'
  );
});

test('#220 item 3: Sacred Sites, Maglev Waystations/CargoDrops (FoW-gated) & enemy KOTH/Wonder/Relic countdowns trigger allInPush', () => {
  const explored = new Set<string>();
  const fog = createFogStub(
    (wx, wz) => explored.has(`${Math.round(wx)},${Math.round(wz)}`),
    (wx, wz) => explored.has(`${Math.round(wx)},${Math.round(wz)}`)
  );
  const sim: any = {
    time: 150,
    teamFogs: { 1: fog },
    teams: [{ allianceTeam: 1 }, { allianceTeam: 2 }],
    buildings: [{ id: 1, type: 'yard', team: 1, x: 40, z: 40, hp: 1000, maxHp: 1000, buildProgress: 1 }],
    units: makeIdleCombatSquad('droid', 4),
    salvageNodes: [],
    worldMechanics: {
      sacredSites: [{ id: 1, x: 180, z: 180, owner: 0, radius: 14 }],
      sacredVictory: { active: true, team: 0, remaining: 40 },
      maglev: {
        active: true,
        waystations: [{ id: 1, x: 200, z: 200, owner: -1 }],
        cargoDrops: [{ id: 1, x: 75, z: 75, collected: false, amount: 80 }],
      },
      techLandmarks: [],
      fortifiedRuins: [],
      bridges: [],
      chokes: [],
    },
    strategy: { wonderVictory: { active: false, team: -1, remaining: 0 } },
    relics: { ascendance: { active: false, team: -1, remaining: 0 }, relics: [] },
  };

  const perc = new AIPerception(sim, 1, AI_DIFFICULTIES.brutal);
  let snap = perc.update(1.0)!;
  assert.equal(snap.knownSacredSites.length, 0, 'unexplored sacred site must not leak in FoW');
  assert.equal(snap.knownWaystations.length, 0, 'unexplored waystation must not leak in FoW');
  assert.equal(snap.knownCargoDrops.length, 0, 'unexplored cargo drop must not leak in FoW');

  explored.add('180,180');
  explored.add('200,200');
  explored.add('75,75');
  snap = perc.update(1.0)!;
  assert.equal(snap.knownSacredSites.length, 1);
  assert.equal(snap.knownWaystations.length, 1);
  assert.equal(snap.knownCargoDrops.length, 1);

  const brain = new AIUtilityBrain(1, 'ironbloom', AI_DIFFICULTIES.brutal, 42);
  const imap = new AIInfluenceMap(WORLD_SIZE);
  const kothState = brain.evaluate(sim, snap, imap, 1.5);
  assert.equal(kothState.allInPush, true);
  assert.equal(kothState.contestKind, 'sacred');
  assert.equal(kothState.shouldAttackWave, true);

  sim.worldMechanics.sacredVictory.active = false;
  sim.strategy.wonderVictory = { active: true, team: 0, remaining: 30 };
  const wonderState = brain.evaluate(sim, snap, imap, 1.5);
  assert.equal(wonderState.allInPush, true);
  assert.equal(wonderState.contestKind, 'wonder');

  sim.strategy.wonderVictory.active = false;
  sim.relics.ascendance = { active: true, team: 0, remaining: 25 };
  const relicState = brain.evaluate(sim, snap, imap, 1.5);
  assert.equal(relicState.allInPush, true);
  assert.equal(relicState.contestKind, 'relic');

  // Verify AISquadCommander assigns units to explored sacred sites & cargo drops
  const moves: Array<{ ids: number[]; x: number; z: number; opts?: unknown }> = [];
  sim.issueMove = (ids: number[], x: number, z: number, opts?: unknown) => moves.push({ ids, x, z, opts });
  const sq = new AISquadCommander(sim, 1, AI_DIFFICULTIES.brutal);
  sq._handleSacredSites(sim.teams[1], sim.units, [], snap, imap, kothState, { x: 40, z: 40 });
  assert.ok(sq.sacredCaptureAssignments.size >= 1, 'should assign units to contest known sacred site');
  assert.ok(
    moves.some((m) => Math.hypot(m.x - 180, m.z - 180) < 1),
    'should move units toward contested sacred site'
  );
});

test('#220 item 4: expansion MCV escapes IDLE deadlock via _findLocalDeploySpot / fail escalation', () => {
  const moves: Array<{ ids: number[]; x: number; z: number; opts?: unknown }> = [];
  const mcv = {
    id: 91,
    type: 'mcv',
    team: 1,
    x: 200,
    z: 200,
    hp: 1200,
    maxHp: 1200,
    state: 'IDLE',
  };
  const targetWx = 220;
  const targetWz = 200;
  const targetTx = Math.round(targetWx / TILE_SIZE - 2);
  const targetTz = Math.round(targetWz / TILE_SIZE - 2);
  const sim: any = {
    time: 320,
    teams: {
      1: {
        team: 1,
        faction: 'ironbloom',
        allianceTeam: 2,
        queues: { building: [], vehicle: [], droid: [], research: [] },
      },
    },
    buildings: [{ id: 1, type: 'yard', team: 1, x: 40, z: 40, hp: 1000, maxHp: 1000, buildProgress: 1 }],
    units: [mcv],
    deployMcv: () => false,
    canDeployMcvAt: (_team: number, tx: number, tz: number) => tx === targetTx && tz === targetTz,
    issueMove: (ids: number[], x: number, z: number, opts?: unknown) => {
      moves.push({ ids, x, z, opts });
    },
  };
  const ai = new AICommander(sim, 1, { difficulty: 'brutal' });
  const snap: any = { myBuildings: sim.buildings, myUnits: sim.units, fog: createFogStub(() => true) };
  ai._handleMcvDeploy(snap);

  assert.equal(moves.length, 1, 'stalled expansion MCV must receive a reposition move');
  assert.equal(ai._mcvFailCounts.get(91), 1);
  assert.ok(Math.hypot(moves[0].x - (targetTx + 2) * TILE_SIZE, moves[0].z - (targetTz + 2) * TILE_SIZE) < 0.01);

  // When no local deploy spot exists and no expansion spot exists, deterministic nudge still prevents IDLE deadlock
  sim.canDeployMcvAt = () => false;
  (ai.influenceMap as any).findBestExpansionSpot = () => null;
  (ai.influenceMap as any).findSafestTile = () => null;
  ai._handleMcvDeploy(snap);
  assert.equal(moves.length, 2, 'MCV must still receive fallback nudge rather than staying deadlocked IDLE');
  assert.equal(ai._mcvFailCounts.get(91), 2);
});

test('#220 item 5: _handleTacticalChokes sorts collapsed chokes by 2D distance to home', () => {
  const attacks: Array<{ ids: number[]; target: unknown }> = [];
  const sim: any = {
    time: 200,
    mutators: { sceneRules: true, bridges: true },
    teams: { 1: { allianceTeam: 2 } },
    buildings: [{ id: 1, type: 'yard', team: 1, x: 100, z: 100, hp: 1000, maxHp: 1000 }],
    units: [
      {
        id: 15,
        type: 'tank',
        team: 1,
        x: 100,
        z: 100,
        hp: 300,
        maxHp: 300,
        state: 'IDLE',
        weapon: {},
      },
    ],
    issueAttack: (ids: number[], target: unknown) => attacks.push({ ids, target }),
  };
  const sq = new AISquadCommander(sim, 1, AI_DIFFICULTIES.brutal);
  // Choke A has smaller |x - home.x| (15) but huge |z - home.z| (90 -> dist ~91.2);
  // Choke B has larger |x - home.x| (30) but small |z - home.z| (5 -> dist ~30.4).
  const snap: any = {
    underAttack: false,
    knownBridges: [],
    knownChokes: [
      { id: 'far_x_close', x: 115, z: 190, state: 'collapsed' },
      { id: 'truly_closer', x: 130, z: 105, state: 'collapsed' },
    ],
  };
  sq._handleTacticalChokes(sim.units, [], snap, null, { x: 100, z: 100 });
  assert.deepEqual(attacks, [{ ids: [15], target: 'choke:truly_closer' }]);
});

test('#220 item 6: Zero FoW leaks across perception, utilityBrain, economicSolver, and squadCommander', () => {
  const visibleSet = new Set<string>();
  const exploredSet = new Set<string>();
  const fog = createFogStub(
    (wx, wz) => visibleSet.has(`${Math.round(wx)},${Math.round(wz)}`),
    (wx, wz) => exploredSet.has(`${Math.round(wx)},${Math.round(wz)}`)
  );
  const sim: any = {
    time: 100,
    teamFogs: { 1: fog },
    teams: [
      { team: 0, allianceTeam: 1 },
      { team: 1, allianceTeam: 2 },
      { team: 2, allianceTeam: 2 }, // ally team 2
    ],
    isAllyTeam: (a: number, b: number) => (a === 1 && b === 2) || (a === 2 && b === 1) || a === b,
    buildings: [
      { id: 1, type: 'yard', team: 1, x: 40, z: 40, hp: 1000, maxHp: 1000, buildProgress: 1 },
      { id: 20, type: 'geotap', team: 0, x: 250, z: 250, hp: 500, maxHp: 500 },
    ],
    units: [
      ...makeIdleCombatSquad('scout', 3),
      {
        id: 21,
        type: 'droid',
        team: 0,
        x: 240,
        z: 240,
        hp: 80,
        maxHp: 80,
        stealthed: true,
        relicExposed: false,
      },
      { id: 22, type: 'tank', team: 0, x: 260, z: 260, hp: 300, maxHp: 300, stealthed: false },
    ],
    salvageNodes: [
      { id: 1, x: 120, z: 120, owner: 2 }, // explored ally relay
      { id: 2, x: 220, z: 220, owner: -1 }, // unexplored neutral relay
    ],
    hazards: {
      scrapFields: [{ id: 1, x: 230, z: 230, tx: 57, tz: 57, amount: 400 }],
      wreckage: [{ id: 1, x: 235, z: 235, scrapped: false }],
      crashedHulks: [{ id: 1, x: 238, z: 238, scrapped: false }],
      cryoLeaks: [{ id: 1, x: 242, z: 242, sealed: false }],
      stealthParks: [{ id: 1, x: 245, z: 245, radius: 12 }],
      geoVents: [{ x: 250, z: 250, tx: 62, tz: 62, suppressed: true, tappedByTeam: 0 }],
    },
    caches: {
      caches: [{ id: 1, x: 255, z: 255, collected: false }],
      vaults: [{ id: 1, x: 265, z: 265, cracked: false }],
      neutralEntities: [{ id: 1, x: 268, z: 268, hp: 300 }],
    },
    relics: {
      relics: [{ id: 1, x: 260, z: 260, carrierId: 22, carrierTeam: 0, exposed: true }],
    },
    worldMechanics: { techLandmarks: [], fortifiedRuins: [], bridges: [], chokes: [] },
  };

  // Explore & reveal only the ally relay (120, 120); everything at 220..268 stays in unexplored fog
  visibleSet.add('120,120');
  exploredSet.add('120,120');

  const perc = new AIPerception(sim, 1, AI_DIFFICULTIES.brutal);
  const snap = perc.update(1.0)!;
  assert.equal(snap.knownRelays.length, 1, 'unexplored relay must not leak');
  assert.equal(snap.knownRelays[0].owner, 2);
  assert.equal(snap.knownScrapFields.length, 0);
  assert.equal(snap.knownWreckage.length, 0);
  assert.equal(snap.knownCrashedHulks.length, 0);
  assert.equal(snap.knownCryoLeaks.length, 0);
  assert.equal(snap.knownStealthParks.length, 0);
  assert.equal(snap.knownCaches.length, 0);
  assert.equal(snap.knownVaults.length, 0);
  assert.equal(snap.knownNeutralGuards.size, 0);
  assert.equal(snap.knownEnemyUnits.size, 0);
  assert.equal(snap.knownEnemyBuildings.size, 0);

  // Allied relay must NOT count as neutral/enemy capturable in utilityBrain
  const brain = new AIUtilityBrain(1, 'ironbloom', AI_DIFFICULTIES.brutal, 7);
  const bState = brain.evaluate(sim, snap, null, 0.5);
  assert.ok(bState.scores.captureObjectives < 0.35, 'ally-owned relay must not trigger unowned relay capture urge');

  // economicSolver must see 0 scrap fields from unexplored map hazards
  const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.brutal);
  assert.equal(solver._getActiveScrapFields(snap).length, 0);
  assert.equal(solver._getKnownGeoVents(sim.buildings, snap).length, 0);

  // squadCommander must not leak sim.salvageNodes in explore landmarks, must hide stealthed unless relicExposed,
  // and must not direct issueAttack against fogged relic carrier
  const sq = new AISquadCommander(sim, 1, AI_DIFFICULTIES.brutal);
  const landmarks = sq._ensureExploreLandmarks(40, 40);
  assert.ok(!landmarks.some((l) => l.kind === 'relay'), '_ensureExploreLandmarks must not leak sim.salvageNodes');
  visibleSet.add('240,240');
  assert.equal(
    sq._isVisibleEnemyUnit(sim.units[4], fog as any),
    false,
    'stealthed unit without relicExposed stays hidden'
  );
  sim.units[4].relicExposed = true;
  assert.equal(sq._isVisibleEnemyUnit(sim.units[4], fog as any), true, 'relicExposed overrides stealth concealment');

  const attackIds: Array<{ ids: number[]; tid: unknown }> = [];
  const moveTargets: Array<{ ids: number[]; x: number; z: number }> = [];
  sim.issueAttack = (ids: number[], tid: unknown) => attackIds.push({ ids, tid });
  sim.issueMove = (ids: number[], x: number, z: number) => moveTargets.push({ ids, x, z });
  const snapWithRelic = perc.update(1.0)!;
  sq._handleRelicReturnAndIntercept(sim.buildings, sim.units, [], snapWithRelic);
  assert.equal(attackIds.length, 0, 'must not call issueAttack on fogged relic carrier');
  assert.ok(
    moveTargets.some((m) => m.x === 260 && m.z === 260),
    'must attackMove toward exposed relic beacon when carrier is not in live vision'
  );
});

test('#220 item 7: geotap 3x3 math, peaceful Compound Lockdown suppression, dynamic crossing _walkable, and snapshot cache', () => {
  // 1. geotap 3x3 footprint placement within GEOTAP_SUPPRESS_RADIUS
  const ventTx = 25;
  const ventTz = 25;
  const ventX = (ventTx + 0.5) * TILE_SIZE;
  const ventZ = (ventTz + 0.5) * TILE_SIZE;
  const sim: any = {
    time: 50,
    teams: { 1: { team: 1, credits: 2000, alloy: 500, lowPower: false } },
    buildings: [
      {
        id: 1,
        type: 'yard',
        team: 1,
        tx: 20,
        tz: 20,
        x: 88,
        z: 88,
        hp: 1000,
        maxHp: 1000,
        buildProgress: 1,
      },
    ],
    units: [],
    hazards: {
      geoVents: [{ x: ventX, z: ventZ, tx: ventTx, tz: ventTz, suppressed: false, tappedByTeam: -1 }],
    },
    canPlaceBuilding: (_team: number, type: string, tx: number, tz: number) => {
      if (type !== 'geotap') return true;
      const gw = BUILDINGS.geotap.w || 3;
      const gh = BUILDINGS.geotap.h || 3;
      return tx >= 0 && tz >= 0 && tx + gw <= MAP_SIZE && tz + gh <= MAP_SIZE;
    },
  };
  const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.brutal);
  const spot = solver._findUntappedGeoVentSpot(sim.buildings, {
    knownGeoVents: [{ id: '25,25', x: ventX, z: ventZ, suppressed: false, tappedByTeam: -1 }],
    knownEnemyBuildings: new Map(),
  } as any);
  assert.ok(spot, 'should find 3x3 geotap spot near untapped geoVent');
  const cx = (spot.tx + (BUILDINGS.geotap.w || 3) * 0.5) * TILE_SIZE;
  const cz = (spot.tz + (BUILDINGS.geotap.h || 3) * 0.5) * TILE_SIZE;
  const halfW = (BUILDINGS.geotap.w || 3) * TILE_SIZE * 0.5;
  const halfH = (BUILDINGS.geotap.h || 3) * TILE_SIZE * 0.5;
  const edgeDist = Math.hypot(Math.max(0, Math.abs(ventX - cx) - halfW), Math.max(0, Math.abs(ventZ - cz) - halfH));
  assert.ok(
    edgeDist <= GEOTAP_SUPPRESS_RADIUS,
    `3x3 geotap edge distance (${edgeDist}) must be <= ${GEOTAP_SUPPRESS_RADIUS}`
  );

  // 2. Compound Lockdown must NOT trigger during peaceful build-up with zero close threats or recent hits
  const lockdownCalls: Array<{ type: string; payload: unknown }> = [];
  const ldSim: any = {
    time: 120,
    teams: [{ allianceTeam: 1 }, { allianceTeam: 2 }],
    buildings: [
      {
        id: 1,
        type: 'yard',
        team: 1,
        x: 40,
        z: 40,
        hp: 1000,
        maxHp: 1000,
        buildProgress: 1,
        selfRepairCooldown: 0,
        hitFlash: 0,
      },
    ],
    units: [],
    strategy: { isBuildingLockedDown: () => false },
    executeNetCommand: (_team: number, type: string, payload: unknown) => {
      lockdownCalls.push({ type, payload });
      return true;
    },
  };
  const sq = new AISquadCommander(ldSim, 1, AI_DIFFICULTIES.brutal);
  sq._handleTacticalAbilitiesAndPowers(ldSim.teams[0], ldSim.buildings, [], null, { recentDamageEvents: [] } as any, {
    x: 40,
    z: 40,
  });
  assert.equal(lockdownCalls.length, 0, 'Compound Lockdown must stay inactive in peace');

  // With a close visible enemy, Lockdown fires
  sq._handleTacticalAbilitiesAndPowers(
    ldSim.teams[0],
    ldSim.buildings,
    [{ id: 99, team: 0, x: 46, z: 40, hp: 100 }] as any,
    null,
    { recentDamageEvents: [] } as any,
    { x: 40, z: 40 }
  );
  assert.equal(lockdownCalls.length, 1);
  assert.equal(lockdownCalls[0].type, 'triggerLockdown');

  // 3. AIInfluenceMap._walkable dynamically updates when bridge/choke state changes
  const imap = new AIInfluenceMap(WORLD_SIZE);
  const mapSim = makeInfluenceMapSim({
    worldMechanics: {
      bridges: [{ id: 1, tiles: [{ tx: 20, tz: 20 }] }],
    },
  });
  const cell = imap.worldToCell(20.5 * TILE_SIZE, 20.5 * TILE_SIZE);
  const cIdx = cell.gz * GRID_SIZE + cell.gx;
  imap.update(
    mapSim,
    1,
    {
      myBuildings: [],
      myUnits: [],
      knownBridges: [{ id: 1, x: 82, z: 82, state: 'intact' }],
      knownChokes: [],
    } as any,
    true
  );
  assert.ok(imap._walkable[cIdx] >= 0.85, 'intact bridge cell must be walkable');
  imap.update(
    mapSim,
    1,
    {
      myBuildings: [],
      myUnits: [],
      knownBridges: [{ id: 1, x: 82, z: 82, state: 'destroyed' }],
      knownChokes: [],
    } as any,
    true
  );
  assert.equal(imap._walkable[cIdx], 0, 'destroyed bridge cell must flip _walkable to 0');

  // 4. AIPerception.getSnapshot caches between 0.5s ticks and updates .time
  const snapSim: any = {
    time: 1.0,
    teamFogs: { 1: createFogStub(() => true) },
    teams: [{ allianceTeam: 1 }, { allianceTeam: 2 }],
    buildings: [],
    units: [],
    salvageNodes: [],
  };
  const perc = new AIPerception(snapSim, 1, AI_DIFFICULTIES.brutal);
  const s1 = perc.update(0.6)!;
  snapSim.time = 1.25;
  const s2 = perc.getSnapshot()!;
  assert.equal(s2, s1, 'getSnapshot() must return cached snapshot between 0.5s ticks');
  assert.equal(s2.time, 1.25, 'cached snapshot must update .time in place');
  const s3 = perc.update(0.1);
  assert.equal(s3, null, 'sub-0.5s update(dt) must defer full perception scan');
  assert.equal(perc.getSnapshot(), s1, 'getSnapshot() stays cached after sub-0.5s update(dt)');
  assert.equal(perc.perceive(false), s1, 'perceive(false) inside interval returns cached snapshot');
});
