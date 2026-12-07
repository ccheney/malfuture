import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { AI_DIFFICULTIES, SIM_DT } from '../src/game/config.js';
import { Simulation, type SimUnitState } from '../src/game/simulation.js';
import { AIPerception, getMonolithSiegeContext, type KnownEnemyUnit } from '../src/game/ai/perception.js';
import { AIInfluenceMap } from '../src/game/ai/influenceMap.js';
import { AIUtilityBrain, selectPersonality, type AIBrainState } from '../src/game/ai/utilityBrain.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { AISquadCommander } from '../src/game/ai/squadCommander.js';
import { assertAllFinite, placeNearSpawn } from './helpers.js';
import {
  asAiSim,
  breachOuterBailey,
  checkpointHash,
  createFakeFog,
  getAiCommander,
  makeMonolithSim,
  type MonolithSimOpts,
} from './modeBatchHelpers.js';

function makeMonolithAiSim(opts: MonolithSimOpts = {}): Simulation {
  return makeMonolithSim({
    seed: 197,
    mapId: 'rustbasin',
    enableAI: true,
    slots: [
      {
        isHuman: false,
        faction: 'ironbloom',
        difficulty: 'brutal',
        siegeRole: 'defender',
        allianceTeam: 0,
      },
      {
        isHuman: false,
        faction: 'glassbone',
        difficulty: 'brutal',
        siegeRole: 'attacker',
        allianceTeam: 1,
      },
    ],
    ...opts,
  });
}

// =========================================================================
// 1. Zero-Cheat FoW Integrity, 1.0x Fair Economy & Skirmish Parity
// =========================================================================

test('Monolith Siege AI enforces strict 1.0x economy, zero tick-0 FoW intel, and HUD-only context', () => {
  for (const difficulty of ['easy', 'normal', 'hard', 'brutal']) {
    const sim = makeMonolithAiSim({
      seed: 197,
      slots: [
        {
          isHuman: false,
          faction: 'ironbloom',
          difficulty,
          siegeRole: 'defender',
          allianceTeam: 0,
        },
        {
          isHuman: false,
          faction: 'glassbone',
          difficulty,
          siegeRole: 'attacker',
          allianceTeam: 1,
        },
      ],
    });
    assert.equal(sim.teams[0].siegeRole, 'defender');
    assert.equal(sim.teams[1].siegeRole, 'attacker');

    const defCtrl = getAiCommander(sim, 0);
    const atkCtrl = getAiCommander(sim, 1);
    assert.ok(defCtrl && atkCtrl, 'both defender and attacker AI controllers exist');
    assert.equal(defCtrl.incomeMult, 1.0, `defender ${difficulty} incomeMult must be 1.0`);
    assert.equal(defCtrl.buildRateMult, 1.0, `defender ${difficulty} buildRateMult must be 1.0`);
    assert.equal(atkCtrl.incomeMult, 1.0, `attacker ${difficulty} incomeMult must be 1.0`);
    assert.equal(atkCtrl.buildRateMult, 1.0, `attacker ${difficulty} buildRateMult must be 1.0`);

    // Step 1 tick: attacker must have zero scouted knowledge of Defender Citadel
    sim.step(SIM_DT);
    assert.equal(atkCtrl.knownEnemyBuildings.size, 0, 'attacker must not see unscouted Citadel buildings');
    assert.equal(atkCtrl.knownEnemyUnits.size, 0, 'attacker must not see unscouted Citadel units');

    const atkCtx = getMonolithSiegeContext(sim, 1);
    assert.ok(atkCtx);
    assert.equal(atkCtx.role, 'attacker');
    assert.equal('citadelCenter' in atkCtx, false, 'HUD context must not leak citadelCenter coordinates');
  }
});

test('Attacker AI never Catalyst-Strikes or Sapper-captures unscouted Citadel, and acts only once FoW discovers it', () => {
  const sim = makeMonolithAiSim({ enableAI: false, seed: 305 });
  const atkTeam = 1;
  const defTeam = 0;

  const atkYard = sim.buildings.find((b) => b.team === atkTeam && b.type === 'yard');
  assert.ok(atkYard);
  const superBld = placeNearSpawn(sim, atkTeam, 'superweapon', { free: true, instant: true }, 5, 0);
  assert.ok(superBld);
  sim.teams[atkTeam].powerCooldowns.catalyst_strike = 0;
  sim.teams[atkTeam].credits = 2000;
  sim.teams[atkTeam].alloy = 600;
  sim.teams[atkTeam].powerProduced = 400;
  sim.teams[atkTeam].powerConsumed = 100;
  sim.teams[atkTeam].lowPower = false;
  sim.time = 120;

  const sapper = sim.spawnUnit(atkTeam, 'engineer', atkYard.x + 3, atkYard.z + 3, 0);
  assert.ok(sapper);

  const castCalls: Array<{ powerId: string; x: number; z: number }> = [];
  const engCalls: Array<{ unitIds: number[]; targetId: number | string }> = [];
  const origCast = sim.castPower.bind(sim);
  const origEng = sim.issueEngineerAction.bind(sim);
  sim.castPower = (team, powerId, x, z) => {
    if (team === atkTeam) castCalls.push({ powerId, x, z });
    return origCast(team, powerId, x, z);
  };
  sim.issueEngineerAction = (unitIds, targetId) => {
    engCalls.push({ unitIds: Array.isArray(unitIds) ? [...unitIds] : [unitIds], targetId });
    return origEng(unitIds, targetId);
  };

  const aiSim = asAiSim(sim);
  const perception = new AIPerception(aiSim, atkTeam, AI_DIFFICULTIES.brutal);
  const influence = new AIInfluenceMap();
  const squad = new AISquadCommander(aiSim, atkTeam, AI_DIFFICULTIES.brutal);

  // Blind fog: zero Defender buildings should be known or targeted (pass updateTeamFog null so teamFogs is used)
  (sim as unknown as { updateTeamFog: unknown }).updateTeamFog = null;
  (sim.teamFogs as unknown[])[atkTeam] = createFakeFog({ alwaysVisible: false });
  const blindSnap = perception.update(0.6);
  assert.ok(blindSnap);
  influence.update(aiSim, atkTeam, blindSnap, true);
  squad.update(1.0, blindSnap, influence, { goal: 'attack', scores: {} } as unknown as AIBrainState);

  assert.equal(blindSnap.knownEnemyBuildings.size, 0);
  assert.equal(castCalls.length, 0, 'attacker must never cast catalyst_strike into unscouted FoW');
  assert.equal(engCalls.length, 0, 'attacker sappers must never target unscouted Citadel buildings');

  // Now reveal a dense Citadel wall/turret cluster + refinery legitimately through FoW
  const defWalls = sim.buildings.filter((b) => b.team === defTeam && (b.type === 'wall' || b.type === 'turret'));
  const defRefinery =
    sim.buildings.find((b) => b.team === defTeam && b.type === 'refinery') ||
    sim.buildings.find((b) => b.team === defTeam);
  assert.ok(defWalls.length >= 3 && defRefinery);

  let clusterCenter = defWalls[0];
  let bestClusterCount = 0;
  for (const w of defWalls) {
    const cnt = defWalls.filter((o) => Math.hypot(o.x - w.x, o.z - w.z) <= 7.5).length;
    if (cnt > bestClusterCount) {
      bestClusterCount = cnt;
      clusterCenter = w;
    }
  }
  assert.ok(bestClusterCount >= 3);

  const visibleRadiusCheck = (x: number, z: number): boolean =>
    Math.hypot(x - clusterCenter.x, z - clusterCenter.z) <= 9.0 ||
    Math.hypot(x - defRefinery.x, z - defRefinery.z) <= 5.0;

  (sim.teamFogs as unknown[])[atkTeam] = {
    isWorldVisible: visibleRadiusCheck,
    isWorldExplored: visibleRadiusCheck,
    isEntityVisibleToTeam: (e: { x: number; z: number }) => visibleRadiusCheck(e.x, e.z),
    isBuildingVisibleToTeam: (b: { x: number; z: number }) => visibleRadiusCheck(b.x, b.z),
  };

  // Mark outer bailey breached (keeping revealed refinery & cluster alive) and provide nearby combat support
  const clusterIds = new Set(
    defWalls.filter((b) => Math.hypot(b.x - clusterCenter.x, b.z - clusterCenter.z) <= 9.0).map((b) => b.id)
  );
  const outerToBreach = (sim.monolithSiege?.outerBaileyBaseline || []).filter(
    (e) => e.id !== defRefinery.id && !clusterIds.has(e.id)
  );
  for (let i = 0; i < Math.ceil(outerToBreach.length * 0.65); i++) {
    const b = sim.buildingById?.get(outerToBreach[i].id);
    if (b) b.hp = 0;
  }
  sim._cleanupDead();
  // Ensure Attacking superweapon keeps power after _cleanupDead()'s recalculateEconomy()
  sim.teams[atkTeam].powerProduced = 400;
  sim.teams[atkTeam].powerConsumed = 100;
  sim.teams[atkTeam].lowPower = false;
  sim.spawnUnit(atkTeam, 'tank', defRefinery.x + 5, defRefinery.z, 0);
  const revealedSnap = perception.update(0.6);
  assert.ok(revealedSnap);
  influence.update(aiSim, atkTeam, revealedSnap, true);
  squad.update(1.0, revealedSnap, influence, { goal: 'attack', scores: {} } as unknown as AIBrainState);

  const strikes = castCalls.filter((c) => c.powerId === 'catalyst_strike');
  assert.equal(strikes.length, 1, 'attacker casts catalyst_strike once dense cluster is scouted');
  assert.ok(
    Math.hypot(strikes[0].x - clusterCenter.x, strikes[0].z - clusterCenter.z) <= 7.5,
    'catalyst_strike lands on dense scouted wall/defense cluster'
  );
  assert.ok(
    engCalls.some((c) => c.targetId === defRefinery.id || revealedSnap.knownEnemyBuildings.has(Number(c.targetId))),
    'attacker sapper targets scouted breached Citadel building'
  );
});

test('Skirmish AI remains 100% parity-identical (siegeContext === null)', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: true, seed: 808 });
  assert.equal(getMonolithSiegeContext(sim, 0), null);
  assert.equal(getMonolithSiegeContext(sim, 1), null);
  assert.equal(getAiCommander(sim, sim.aiControllers[0].team)?.incomeMult, 1.0);
  const p = selectPersonality(1, 'ironbloom', 'brutal', 808);
  assert.ok(['rusher', 'boom', 'turtle', 'siege', 'harass'].includes(p));
});

// =========================================================================
// 2. Attacker AI Profile: Urgency, Doctrine, Eco/Comp & Micro
// =========================================================================

test('Attacker Brain responds to Orbital Relief clock urgency, forbids turtle, and executes offensive strategy', () => {
  const sim = makeMonolithAiSim({ enableAI: false, seed: 197 });
  for (let s = 0; s < 20; s++) {
    assert.notEqual(selectPersonality(1, 'ironbloom', 'brutal', s, 'attacker'), 'turtle');
  }

  const aiSim = asAiSim(sim);
  const brain = new AIUtilityBrain(1, 'glassbone', AI_DIFFICULTIES.brutal, 197, 'attacker');
  const perception = new AIPerception(aiSim, 1, AI_DIFFICULTIES.brutal);
  const influence = new AIInfluenceMap();

  const atkYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(atkYard);
  placeNearSpawn(sim, 1, 'tech', { free: true, instant: true }, -5, 4);
  // Spawn 3 extra siege Striders (total ~6 combat units, below wave threshold when calm but sufficient on <=150s all-in)
  for (let i = 0; i < 3; i++) {
    sim.spawnUnit(1, 'siege', atkYard.x + (i % 3) * 2, atkYard.z + 2, 0);
  }
  const enemyYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(enemyYard);
  // Expose Defender armor + turrets so early powerRatio does not saturate the 1.5 utility clamp
  for (let i = 0; i < 8; i++) {
    sim.spawnUnit(0, 'tank', enemyYard.x + (i % 4) * 2 - 3, enemyYard.z + 3, 0);
  }
  (sim as unknown as { updateTeamFog: unknown }).updateTeamFog = null;
  (sim.teamFogs as unknown[])[1] = {
    isWorldVisible: (x: number, z: number) =>
      Math.hypot(x - enemyYard.x, z - enemyYard.z) <= 14 || Math.hypot(x - atkYard.x, z - atkYard.z) <= 20,
    isWorldExplored: () => true,
    isEntityVisibleToTeam: (e: { team: number; x: number; z: number }) =>
      e.team === 1 || Math.hypot(e.x - enemyYard.x, e.z - enemyYard.z) <= 14,
    isBuildingVisibleToTeam: (b: { team: number; id: number }) => b.team === 1 || b.id === enemyYard.id,
  };
  sim.time = 130;

  assert.ok(sim.monolithSiege);
  sim.monolithSiege.clockRemainingSec = 1000;
  let snap = perception.update(0.6);
  assert.ok(snap);
  influence.update(aiSim, 1, snap, true);
  const earlyEval = brain.evaluate(aiSim, snap, influence, 2.0);

  sim.monolithSiege.clockRemainingSec = 110;
  snap = perception.update(0.6);
  assert.ok(snap);
  const urgentEval = brain.evaluate(aiSim, snap, influence, 2.0);

  assert.ok(urgentEval.scores.launchAttack > earlyEval.scores.launchAttack, 'urgent clock raises launchAttack utility');
  assert.ok(urgentEval.targetWaveSize < earlyEval.targetWaveSize, 'urgent clock compresses attack wave threshold');
  assert.equal(urgentEval.allInPush, true, 'clock <= 150s triggers attacker allInPush');
  assert.equal(urgentEval.scores.advanceWonder, 0, 'attacker never wastes effort on advanceWonder');

  sim.teams[1].credits = 2000;
  const enemyTank = sim.spawnUnit(0, 'tank', enemyYard.x + 2, enemyYard.z, 0);
  assert.ok(enemyTank);
  snap.knownEnemyUnits.set(enemyTank.id, {
    id: enemyTank.id,
    x: enemyTank.x,
    z: enemyTank.z,
    type: 'tank',
    lastSeen: sim.time,
  } as unknown as KnownEnemyUnit);
  brain.executeStrategicDecisions(aiSim, snap, urgentEval);
  assert.ok((sim.strategy.doctrines as Record<number, unknown>)[1], 'attacker adopts offensive doctrine');
});

test('Attacker EconomicSolver builds recon/expansion/superweapon, zero walls, and siege-breaking comp', () => {
  const sim = makeMonolithAiSim({ enableAI: false, seed: 412 });
  const atkTeam = 1;
  sim.teams[atkTeam].credits = 3500;
  sim.teams[atkTeam].alloy = 900;
  sim.teams[atkTeam].powerProduced = 400;
  sim.teams[atkTeam].powerConsumed = 60;
  sim.time = 230;

  placeNearSpawn(sim, atkTeam, 'power', { free: true, instant: true }, -4, -4);
  placeNearSpawn(sim, atkTeam, 'refinery', { free: true, instant: true }, -6, 0);
  placeNearSpawn(sim, atkTeam, 'droidbay', { free: true, instant: true }, 5, -2);
  const factory = placeNearSpawn(sim, atkTeam, 'factory', { free: true, instant: true }, 0, 6);
  const radar = placeNearSpawn(sim, atkTeam, 'radar', { free: true, instant: true }, 6, 4);
  const tech = placeNearSpawn(sim, atkTeam, 'tech', { free: true, instant: true }, -6, 5);
  const helipad = placeNearSpawn(sim, atkTeam, 'helipad', { free: true, instant: true }, 6, -6);
  assert.ok(factory && radar && tech && helipad);

  // Reveal enemy Citadel walls & turrets so Attacker perception counters them legitimately
  const defWalls = sim.buildings.filter(
    (b) => b.team === 0 && (b.type === 'wall' || b.type === 'turret' || b.type === 'aegis_dome')
  );
  (sim as unknown as { updateTeamFog: unknown }).updateTeamFog = null;
  (sim.teamFogs as unknown[])[atkTeam] = {
    isWorldVisible: (x: number, z: number) => defWalls.some((w) => Math.hypot(x - w.x, z - w.z) <= 6),
    isWorldExplored: () => true,
    isEntityVisibleToTeam: () => false,
    isBuildingVisibleToTeam: (b: { team: number; id: number }) =>
      b.team === atkTeam || defWalls.some((w) => w.id === b.id),
  };

  const aiSim = asAiSim(sim);
  const perception = new AIPerception(aiSim, atkTeam, AI_DIFFICULTIES.brutal);
  const influence = new AIInfluenceMap();
  const solver = new AIEconomicSolver(aiSim, atkTeam, AI_DIFFICULTIES.brutal);
  const snap = perception.update(0.6);
  assert.ok(snap);
  influence.update(aiSim, atkTeam, snap, true);

  const teamState = sim.teams[atkTeam];
  const brainGoal = { goal: 'expand', targetWaveSize: 8 } as unknown as AIBrainState;
  const nextChoice = solver.chooseNextBuilding(teamState, snap.myBuildings, snap.myUnits, snap, influence, brainGoal);
  assert.ok(!['wall', 'wallturret', 'aegis_dome', 'sleeper', 'obelisk'].includes(nextChoice?.type ?? ''));

  const atkYard = sim.buildings.find((b) => b.team === atkTeam && b.type === 'yard');
  assert.ok(atkYard);
  const siegeChoices = new Set<string>();
  for (let i = 0; i < 6; i++) {
    const uType = solver.chooseNextUnit('vehicle', teamState, snap.myBuildings, snap.myUnits, snap, {
      goal: 'attack',
    } as unknown as AIBrainState);
    if (uType) {
      siegeChoices.add(uType);
      snap.myUnits.push({
        id: 9000 + i,
        team: atkTeam,
        type: uType,
        x: atkYard.x,
        z: atkYard.z,
        hp: 100,
        maxHp: 100,
        state: 'IDLE',
      } as SimUnitState);
    }
  }
  assert.ok(
    siegeChoices.has('siege') || siegeChoices.has('empwalker') || siegeChoices.has('railgun'),
    `expected siege-breaking armor in ${[...siegeChoices].join(',')}`
  );
});

// =========================================================================
// 3. Defender AI Profile: Defense-in-Depth, RepairBay/Alloy, Garrisons, Lockdown & Surgical Sally
// =========================================================================

test('Defender Brain suppresses cross-map attacks, preserves Alloy, and picks defensive strategy', () => {
  const sim = makeMonolithAiSim({ enableAI: false, seed: 222 });
  for (let s = 0; s < 20; s++) {
    assert.notEqual(selectPersonality(0, 'glassbone', 'brutal', s, 'defender'), 'harass');
  }

  const aiSim = asAiSim(sim);
  const brain = new AIUtilityBrain(0, 'ironbloom', AI_DIFFICULTIES.brutal, 222, 'defender');
  const perception = new AIPerception(aiSim, 0, AI_DIFFICULTIES.brutal);
  const influence = new AIInfluenceMap();

  const defYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(defYard);
  placeNearSpawn(sim, 0, 'tech', { free: true, instant: true }, -4, 4);
  for (let i = 0; i < 12; i++) {
    sim.spawnUnit(0, 'tank', defYard.x + (i % 4) * 2, defYard.z + Math.floor(i / 4) * 2, 0);
  }
  breachOuterBailey(sim, 0.5);
  sim.teams[0].credits = 2600;
  sim.teams[0].alloy = 60;

  const snap = perception.update(0.6);
  assert.ok(snap);
  influence.update(aiSim, 0, snap, true);
  const evalState = brain.evaluate(aiSim, snap, influence, 2.0);

  assert.equal(evalState.shouldAttackWave, false, 'defender never schedules cross-map attack waves');
  assert.equal(evalState.scores.harassHarvesters, 0);
  assert.equal(evalState.scores.advanceWonder, 0);

  brain.executeStrategicDecisions(aiSim, snap, evalState);
  assert.ok((sim.strategy.doctrines as Record<number, unknown>)[0], 'defender selects defensive doctrine');
  assert.ok(sim.teams[0].alloy > 60, 'defender uses Black Market to bolster low Alloy during breach');
});

test('Defender EconomicSolver immediately prioritizes RepairBay, upg_wall_t3, and Alloy buffer', () => {
  const sim = makeMonolithAiSim({ enableAI: false, seed: 515 });
  const defTeam = 0;
  sim.teams[defTeam].credits = 2000;
  sim.teams[defTeam].alloy = 200;
  sim.teams[defTeam].powerProduced = 350;
  sim.teams[defTeam].powerConsumed = 100;

  if (!sim.buildings.some((b) => b.team === defTeam && b.type === 'factory')) {
    placeNearSpawn(sim, defTeam, 'factory', { free: true, instant: true }, 4, 4);
  }
  if (!sim.buildings.some((b) => b.team === defTeam && b.type === 'tech')) {
    placeNearSpawn(sim, defTeam, 'tech', { free: true, instant: true }, -4, 4);
  }
  // Ensure Defender has comfortable power headroom so power_margin does not preempt repairbay
  placeNearSpawn(sim, defTeam, 'power', { free: true, instant: true }, -6, -4);
  placeNearSpawn(sim, defTeam, 'power', { free: true, instant: true }, -6, -6);
  sim.teams[defTeam].powerProduced = Math.max(sim.teams[defTeam].powerProduced || 0, 500);
  sim.teams[defTeam].lowPower = false;
  // Destroy any existing repairbay so rebuild priority triggers immediately
  for (const b of sim.buildings) {
    if (b.team === defTeam && b.type === 'repairbay') b.hp = 0;
  }
  sim._cleanupDead();

  const aiSim = asAiSim(sim);
  const perception = new AIPerception(aiSim, defTeam, AI_DIFFICULTIES.brutal);
  const influence = new AIInfluenceMap();
  const solver = new AIEconomicSolver(aiSim, defTeam, AI_DIFFICULTIES.brutal);
  const snap = perception.update(0.6);
  assert.ok(snap);
  influence.update(aiSim, defTeam, snap, true);

  const nextChoice = solver.chooseNextBuilding(sim.teams[defTeam], snap.myBuildings, snap.myUnits, snap, influence, {
    goal: 'defend',
    targetWaveSize: 99,
  } as unknown as AIBrainState);
  assert.equal(nextChoice?.type, 'repairbay', 'defender prioritizes rebuilding repairbay above all else');

  // Research priority puts wall fortification (upg_wall_t2 -> upg_wall_t3) first when affordable
  sim.teams[defTeam].alloy = 700;
  if (!sim.teams[defTeam].research.has('upg_wall_t2')) {
    assert.equal(
      solver.chooseNextResearch(sim.teams[defTeam], snap.myBuildings, snap.myUnits),
      'upg_wall_t2',
      'defender prioritizes wall tier 2 before tier 3'
    );
    sim.teams[defTeam].research.add('upg_wall_t2');
  }
  const resChoice = solver.chooseNextResearch(sim.teams[defTeam], snap.myBuildings, snap.myUnits);
  assert.equal(resChoice, 'upg_wall_t3', 'defender upgrades to Tier-3 Monolith walls next');

  // Alloy buffer preservation: when breached and alloy <= 140, heavy alloy-cost units are withheld
  breachOuterBailey(sim, 0.5);
  sim.teams[defTeam].alloy = 120;
  const factory = sim.buildings.find((b) => b.team === defTeam && b.type === 'factory');
  assert.ok(factory);
  const unitChoice = solver.chooseNextUnit('vehicle', sim.teams[defTeam], snap.myBuildings, snap.myUnits, snap, {
    goal: 'defend',
  } as unknown as AIBrainState);
  assert.notEqual(
    unitChoice,
    'siege',
    'defender preserves Alloy reserve instead of spending below 140 buffer during breach'
  );
});

test('Defender SquadCommander garrisons Strongpoints, locks down breached buildings, and launches surgical counter-sally without feeding', () => {
  const sim = makeMonolithAiSim({ enableAI: false, seed: 616 });
  const defTeam = 0;
  const atkTeam = 1;

  const defYard = sim.buildings.find((b) => b.team === defTeam && b.type === 'yard');
  assert.ok(defYard);

  // Place idle infantry near an open garrison_strongpoint inside Citadel perimeter
  const garrisons = (sim.map as { garrisons?: Array<{ x: number; z: number; owner: number; occupantCount: number }> })
    .garrisons;
  const strongpoint = garrisons?.find((g) => Math.hypot(g.x - defYard.x, g.z - defYard.z) <= 44);
  if (strongpoint) {
    strongpoint.owner = -1;
    strongpoint.occupantCount = 0;
    sim.spawnUnit(defTeam, 'rocket', strongpoint.x + 2, strongpoint.z + 2, 0);
    sim.spawnUnit(defTeam, 'droid', strongpoint.x - 2, strongpoint.z + 2, 0);
  }

  // Spawn 8 mobile defenders inside Citadel
  const defenders: SimUnitState[] = [];
  for (let i = 0; i < 8; i++) {
    const u = sim.spawnUnit(defTeam, i < 4 ? 'gunship' : 'tank', defYard.x + (i % 4) * 2 - 3, defYard.z + 4, 0);
    if (u) defenders.push(u);
  }

  // Pick an exposed Attacker siege Strider position 36..50u from defYard and >27u from all Citadel buildings
  const mapMax = (sim.map.size || MAP_SIZE) * TILE_SIZE - 8;
  const defBuildings = sim.buildings.filter((b) => b.team === defTeam && b.hp > 0);
  let nearPos: { x: number; z: number } | null = null;
  for (let dist = 42; dist <= 50 && !nearPos; dist += 2) {
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const cx = Math.max(8, Math.min(mapMax, defYard.x + Math.cos(ang) * dist));
      const cz = Math.max(8, Math.min(mapMax, defYard.z + Math.sin(ang) * dist));
      if (!sim.pathfinder?.isWorldWalkable?.(cx, cz, { movementClass: 'ground' })) continue;
      if (defBuildings.every((b) => Math.hypot(cx - b.x, cz - b.z) > 27.5)) {
        nearPos = { x: cx, z: cz };
        break;
      }
    }
  }
  assert.ok(nearPos, 'found open perimeter position 42..50u from Citadel yard');
  const dirX = defYard.x > WORLD_SIZE * 0.5 ? -1 : 1;
  const farX = Math.max(8, Math.min(mapMax, defYard.x + dirX * 85));
  const nearSiege = sim.spawnUnit(atkTeam, 'siege', nearPos.x, nearPos.z, 0);
  const farSiege = sim.spawnUnit(atkTeam, 'siege', farX, defYard.z, 0);
  assert.ok(nearSiege && farSiege);
  assert.ok(Math.hypot(nearSiege.x - defYard.x, nearSiege.z - defYard.z) <= 52);

  // Trigger active breach + flying enemy right over Citadel yard (avoids walkable snap pushing outside 16u)
  breachOuterBailey(sim, 0.5);
  const closeRaider = sim.spawnUnit(atkTeam, 'gunship', defYard.x + 8, defYard.z, 0);
  assert.ok(closeRaider);
  assert.ok(Math.hypot(closeRaider.x - defYard.x, closeRaider.z - defYard.z) <= 15);

  const attacks: Array<{ unitIds: number[]; targetId: number | string }> = [];
  const netCmds: Array<{ cmd: string; payload?: Record<string, unknown> }> = [];
  const origAttack = sim.issueAttack.bind(sim);
  const origNetCmd = sim.executeNetCommand.bind(sim);
  sim.issueAttack = (unitIds, targetId) => {
    attacks.push({ unitIds: Array.isArray(unitIds) ? [...unitIds] : [unitIds], targetId });
    return origAttack(unitIds, targetId);
  };
  sim.executeNetCommand = (team, cmd, payload) => {
    if (team === defTeam) netCmds.push({ cmd, payload: payload as Record<string, unknown> | undefined });
    return origNetCmd(team, cmd, payload);
  };

  (sim as unknown as { updateTeamFog: unknown }).updateTeamFog = null;
  (sim.teamFogs as unknown[])[defTeam] = createFakeFog({ alwaysVisible: true });
  const aiSim = asAiSim(sim);
  const perception = new AIPerception(aiSim, defTeam, AI_DIFFICULTIES.brutal);
  const influence = new AIInfluenceMap();
  const squad = new AISquadCommander(aiSim, defTeam, AI_DIFFICULTIES.brutal);

  // CloseRaider present -> Lockdown & Garrison checks
  let snap = perception.update(0.6);
  assert.ok(snap);
  influence.update(aiSim, defTeam, snap, true);
  squad.update(1.0, snap, influence, { goal: 'defend', scores: {} } as unknown as AIBrainState);

  assert.ok(
    netCmds.some((c) => c.cmd === 'triggerLockdown' && c.payload?.buildingId === defYard.id),
    'defender locks down threatened Citadel Yard during breach'
  );
  if (strongpoint) {
    assert.ok(
      netCmds.some((c) => c.cmd === 'garrisonUnit'),
      'defender garrisons open Citadel Strongpoint'
    );
  }

  // Remove closeRaider so direct threat clears -> surgical counter-sally targets nearSiege (<=52u), never farSiege (>58u)
  closeRaider.hp = 0;
  sim._cleanupDead();
  attacks.length = 0;
  const cleanSquad = new AISquadCommander(aiSim, defTeam, AI_DIFFICULTIES.brutal);
  for (const u of defenders) {
    u.state = 'IDLE';
    u.attackTargetId = null;
  }

  snap = perception.update(0.6);
  assert.ok(snap);
  influence.update(aiSim, defTeam, snap, true);
  cleanSquad.update(1.0, snap, influence, { goal: 'defend', scores: {} } as unknown as AIBrainState);

  const sallyOrders = attacks.filter((a) => a.targetId === nearSiege.id);
  const farOrders = attacks.filter((a) => a.targetId === farSiege.id);
  assert.ok(sallyOrders.length >= 1, 'defender dispatches surgical counter-sally to snipe exposed artillery <= 52u');
  assert.ok(
    cleanSquad.sallyUnitIds.size >= 3 && cleanSquad.sallyUnitIds.size <= 6,
    `sally squad size must stay surgical 3..6 (got ${cleanSquad.sallyUnitIds.size})`
  );
  assert.equal(farOrders.length, 0, 'defender never feeds sally units out to distant >58u artillery');
});

// =========================================================================
// 4. Headless AI vs AI Monolith Siege Stress & Determinism
// =========================================================================

test('Headless AI vs AI Monolith Siege simulation runs cleanly with zero NaNs and deterministic replay hash', () => {
  const runMatch = (ticks: number): Simulation => {
    const sim = makeMonolithAiSim({ seed: 197, mapId: 'rustbasin' });
    for (let t = 0; t < ticks; t++) {
      sim.step(SIM_DT);
      if (sim.gameOver) break;
    }
    return sim;
  };

  const simA = runMatch(2400);
  const simB = runMatch(2400);

  for (const u of simA.units) {
    assertAllFinite([u.x, u.y, u.z, u.yaw, u.hp, u.vx, u.vz], `unit(${u.id})`);
  }
  for (const b of simA.buildings) {
    assertAllFinite([b.x, b.y, b.z, b.hp, b.turretYaw, b.charge], `building(${b.id})`);
  }
  for (const p of simA.projectiles) {
    assertAllFinite([p.x, p.y, p.z, p.progress], 'projectile');
  }

  assert.ok(simA.stats[0].harvested > 20, `defender should harvest resources (got ${simA.stats[0].harvested})`);
  assert.ok(simA.stats[1].harvested > 20, `attacker should harvest resources (got ${simA.stats[1].harvested})`);
  assert.ok(
    simA.stats[1].buildingsBuilt >= 3,
    `attacker should expand staging base (got ${simA.stats[1].buildingsBuilt})`
  );
  assert.ok(
    simA.stats[1].unitsBuilt >= 4,
    `attacker should train siege/scout forces (got ${simA.stats[1].unitsBuilt})`
  );

  // Defender combat units must stay anchored around Citadel rather than wandering to Attacker base
  const defYard = simA.buildings.find((b) => b.team === 0 && b.type === 'yard');
  if (defYard) {
    const strayDefenders = simA.units.filter(
      (u) =>
        u.team === 0 &&
        u.hp > 0 &&
        u.type !== 'harvester' &&
        u.type !== 'towrig' &&
        Math.hypot(u.x - defYard.x, u.z - defYard.z) > 64
    );
    assert.equal(strayDefenders.length, 0, 'defender units must stay anchored near Citadel defense perimeter');
  }

  assert.equal(simA.rng.state, simB.rng.state, 'RNG state must remain deterministic');
  assert.equal(checkpointHash(simA), checkpointHash(simB), 'checkpoint hash must match deterministically');
});
