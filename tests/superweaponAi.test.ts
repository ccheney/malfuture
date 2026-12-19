import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { AI_DIFFICULTIES, SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import type { SimulationOptions } from '../src/game/simulation.js';
import type { GameModeId } from '../src/game/types.js';
import { AEGIS_SHIELD_MAX_HP, AEGIS_SHIELD_RADIUS } from '../src/game/strategySystem.js';
import { AIPerception, getMonolithSiegeContext } from '../src/game/ai/perception.js';
import { AIInfluenceMap } from '../src/game/ai/influenceMap.js';
import { AIUtilityBrain } from '../src/game/ai/utilityBrain.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { AISquadCommander, evaluateDoomsdayCatalystStrike } from '../src/game/ai/squadCommander.js';
import { assertAllFinite } from './helpers.js';
import { stepSeconds } from './testModeHelpers.js';
import {
  asAiSim,
  assertFairAiCommander,
  checkpointHash,
  findFreePlacementSpot,
  getAiCommander,
  getStrategy,
  makeDoomsdaySim,
  placeBuildingNearTeam,
  placeClusteredBuilding,
  type DoomsdaySimOpts,
} from './modeBatchHelpers.js';

function makeDoomsdayAiSim(opts: DoomsdaySimOpts = {}): Simulation {
  return makeDoomsdaySim({ seed: 207, difficulty: 'brutal', ...opts });
}

// =========================================================================
// 1. Strict Zero-Cheat Fog of War & Fair Economy
// =========================================================================

test('Doomsday AI preserves 1.0x fair economy, zero stipends, and strict Fog of War on unrevealed silos/domes/power', () => {
  const sim = makeDoomsdayAiSim({ seed: 207, enableAI: true, difficulty: 'brutal' });
  const ai = assertFairAiCommander(sim, 1);

  // Give player (team 0) tech + Aegis Dome + Superweapon + Power in unscouted SW corner
  for (let i = 0; i < 3; i++) placeBuildingNearTeam(sim, 0, 'power');
  placeBuildingNearTeam(sim, 0, 'tech');
  const enemyDome = placeBuildingNearTeam(sim, 0, 'aegis_dome');
  const enemySw = placeBuildingNearTeam(sim, 0, 'superweapon');
  assert.ok(enemyDome && enemySw);

  // Give AI (team 1) an active ready Superweapon & track castPower calls
  for (let i = 0; i < 3; i++) placeBuildingNearTeam(sim, 1, 'power');
  placeBuildingNearTeam(sim, 1, 'tech');
  const aiSw = placeBuildingNearTeam(sim, 1, 'superweapon');
  assert.ok(aiSw);

  const castCalls: Array<{ powerId: string; wx: number; wz: number }> = [];
  const origCast = sim.castPower.bind(sim);
  sim.castPower = (team, powerId, wx, wz) => {
    if (team === 1) castCalls.push({ powerId, wx, wz });
    return origCast(team, powerId, wx, wz);
  };

  const startCredits = sim.teams[1].credits;
  stepSeconds(sim, 3.0);

  assert.ok(sim.teams[1].credits <= startCredits, 'Fair Doomsday AI receives zero credit stipends');
  const snapBlind = ai.perception.perceive(true);
  assert.ok(snapBlind?.doomsdayIntel?.active, 'doomsdayIntel active');
  assert.equal(
    snapBlind.doomsdayIntel.enemyHasUnrevealedSuperweapon,
    true,
    'Public telemetry flags unrevealed enemy superweapon existence without leaking coords'
  );
  assert.equal(snapBlind.doomsdayIntel.enemies[0].revealedLaunchers.length, 0);
  assert.equal(snapBlind.knownEnemyBuildings.size, 0, 'Unscouted enemy buildings stay hidden');
  assert.equal(snapBlind.doomsdayIntel.knownEnemyShieldDomes.length, 0, 'Unscouted Aegis Domes stay hidden');
  assert.equal(snapBlind.doomsdayIntel.knownEnemyPowerPlants.length, 0, 'Unscouted Power plants stay hidden');
  assert.equal(
    castCalls.filter((c) => c.powerId === 'catalyst_strike').length,
    0,
    'AI must NEVER fire catalyst_strike into unscouted Fog of War'
  );

  // Legitimately scout enemy base -> dome, superweapon, power, and shieldHpEst become known
  sim.spawnUnit(1, 'scout', enemySw.x, enemySw.z);
  sim.spawnUnit(1, 'scout', enemyDome.x, enemyDome.z);
  stepSeconds(sim, 1.5);

  const snapScouted = ai.perception.perceive(true);
  assert.ok(snapScouted?.doomsdayIntel);
  assert.ok(
    snapScouted.doomsdayIntel.knownEnemySuperweapons.some((b) => b.id === enemySw.id),
    'Scouted superweapon enters doomsdayIntel.knownEnemySuperweapons'
  );
  assert.ok(
    snapScouted.doomsdayIntel.knownEnemyShieldDomes.some((b) => b.id === enemyDome.id && (b.shieldHpEst ?? 0) > 0),
    'Scouted Aegis Dome enters doomsdayIntel.knownEnemyShieldDomes with live shieldHpEst'
  );
});

// =========================================================================
// 2. Cold-War Tech Priority, Overlapping Aegis Domes & Starshield Launchpad
// =========================================================================

test('AIEconomicSolver fast-techs radar -> launchpad + tech, places overlapping Aegis Domes over superweapon/wonder/power, and builds 2nd cannon', () => {
  const sim = makeDoomsdayAiSim({
    seed: 414,
    enableAI: false,
    difficulty: 'brutal',
    superweaponConfig: { economyPace: 'overdrive', catalystCap: 2 },
  });
  const aiSim = asAiSim(sim);
  const perc = new AIPerception(aiSim, 1, AI_DIFFICULTIES.brutal);
  const imap = new AIInfluenceMap(WORLD_SIZE);
  const brain = new AIUtilityBrain(1, 'aurelia', AI_DIFFICULTIES.brutal, 414);
  const solver = new AIEconomicSolver(aiSim, 1, AI_DIFFICULTIES.brutal);

  // Give baseline T1 buildings + resources below storage cap to inspect Cold-War build-order choices
  sim.teams[1].credits = 4200;
  sim.teams[1].alloy = 1800;
  for (let i = 0; i < 4; i++) placeBuildingNearTeam(sim, 1, 'power');
  placeBuildingNearTeam(sim, 1, 'droidbay');
  placeBuildingNearTeam(sim, 1, 'extractor');
  placeBuildingNearTeam(sim, 1, 'factory');
  sim.recalculateEconomy();

  const buildOrder: string[] = [];
  for (let step = 0; step < 12; step++) {
    sim.teams[1].credits = Math.min(Math.floor((sim.teams[1].storageCap || 6000) * 0.72), 6200);
    sim.teams[1].alloy = Math.min(Math.floor((sim.teams[1].alloyStorageCap || 3000) * 0.72), 2400);
    const snap = perc.perceive(true);
    assert.ok(snap);
    imap.update(aiSim, 1, snap, true);
    const bState = brain.evaluate(aiSim, snap, imap, 1.5);
    const plan = solver.chooseNextBuilding(sim.teams[1], snap.myBuildings, snap.myUnits, snap, imap, bState);
    if (!plan || !plan.spot) break;
    buildOrder.push(plan.type);
    const placed = sim.placeBuilding(1, plan.type, plan.spot.tx, plan.spot.tz, {
      free: true,
      instant: true,
    });
    assert.ok(placed, `Placed planned building ${plan.type}`);
    sim.recalculateEconomy();
  }

  // The AI sees its whole base ring, so a geovent inside it is tapped first: that is T1 foundation too.
  assert.equal(
    buildOrder.filter((t) => t !== 'geotap')[0],
    'radar',
    'Prioritizes radar right after basic T1 foundation'
  );
  assert.ok(buildOrder.includes('launchpad'), 'Builds Orbital Launchpad for Starshield recon');
  assert.ok(buildOrder.includes('tech'), 'Builds Resonance Lab (tech)');
  assert.ok(buildOrder.indexOf('radar') < buildOrder.indexOf('launchpad'), 'radar precedes launchpad');
  assert.ok(buildOrder.indexOf('launchpad') < buildOrder.indexOf('aegis_dome'), 'launchpad precedes aegis_dome');
  assert.ok(buildOrder.indexOf('tech') < buildOrder.indexOf('aegis_dome'), 'tech precedes aegis_dome');
  assert.ok(buildOrder.includes('aegis_dome'), 'Builds Aegis Dome');
  assert.ok(
    buildOrder.filter((t) => t === 'superweapon').length >= 2,
    `Builds 2 Catalyst Cannons under catalystCap=2 (order: ${buildOrder.join(' -> ')})`
  );
  assert.ok(
    buildOrder.filter((t) => t === 'aegis_dome').length >= 2,
    `Builds 2+ overlapping Aegis Domes (order: ${buildOrder.join(' -> ')})`
  );

  // Verify Aegis Domes cover superweapons/power AND are spaced >= 7.5u apart (not stacked in 1 Catalyst blast)
  const domes = sim.buildings.filter((b) => b.team === 1 && b.type === 'aegis_dome' && b.hp > 0);
  const cannons = sim.buildings.filter((b) => b.team === 1 && b.type === 'superweapon' && b.hp > 0);
  assert.ok(domes.length >= 2 && cannons.length >= 2);
  for (const sw of cannons) {
    assert.ok(
      domes.some((d) => Math.hypot(d.x - sw.x, d.z - sw.z) <= AEGIS_SHIELD_RADIUS),
      'Every AI Catalyst Cannon is covered within 14.0u Aegis Dome shield radius'
    );
  }
  const domeDist = Math.hypot(domes[0].x - domes[1].x, domes[0].z - domes[1].z);
  assert.ok(domeDist >= 7.0, `Overlapping domes avoid single-strike splash stacking (dist=${domeDist.toFixed(1)})`);

  // Verify cap=1 is strictly respected (never plans a 2nd superweapon when catalystCap=1)
  const simCap1 = makeDoomsdayAiSim({
    seed: 415,
    enableAI: false,
    superweaponConfig: { catalystCap: 1 },
  });
  const aiSimCap1 = asAiSim(simCap1);
  const perc1 = new AIPerception(aiSimCap1, 1, AI_DIFFICULTIES.hard);
  const imap1 = new AIInfluenceMap(WORLD_SIZE);
  const brain1 = new AIUtilityBrain(1, 'ironbloom', AI_DIFFICULTIES.hard, 415);
  const solver1 = new AIEconomicSolver(aiSimCap1, 1, AI_DIFFICULTIES.hard);
  simCap1.teams[1].credits = 20000;
  simCap1.teams[1].alloy = 8000;
  for (let i = 0; i < 4; i++) placeBuildingNearTeam(simCap1, 1, 'power');
  placeBuildingNearTeam(simCap1, 1, 'droidbay');
  placeBuildingNearTeam(simCap1, 1, 'factory');
  placeBuildingNearTeam(simCap1, 1, 'radar');
  placeBuildingNearTeam(simCap1, 1, 'launchpad');
  placeBuildingNearTeam(simCap1, 1, 'tech');
  placeBuildingNearTeam(simCap1, 1, 'aegis_dome');
  placeBuildingNearTeam(simCap1, 1, 'superweapon');
  const snap1 = perc1.perceive(true);
  assert.ok(snap1);
  imap1.update(aiSimCap1, 1, snap1, true);
  const bState1 = brain1.evaluate(aiSimCap1, snap1, imap1, 1.5);
  const nextPlan = solver1.chooseNextBuilding(
    simCap1.teams[1],
    snap1.myBuildings,
    snap1.myUnits,
    snap1,
    imap1,
    bState1
  );
  assert.notEqual(nextPlan?.type, 'superweapon', 'catalystCap=1 blocks planning a 2nd superweapon');
});

// =========================================================================
// 3. FoW-Gated Recon-Before-Strike (recon_sweep & Starshield)
// =========================================================================

test('Doomsday AI dispatches recon_sweep and orbital Starshield passes to locate enemy silos/power under FoW', () => {
  const sim = makeDoomsdayAiSim({ seed: 515, enableAI: true, difficulty: 'hard' });
  const ai = getAiCommander(sim, 1);
  assert.ok(ai);

  // Give AI radar + launchpad + plenty of resources for rocket/sat build
  sim.teams[1].credits = 15000;
  sim.teams[1].alloy = 4000;
  sim.teams[1].storageCap = 25000;
  for (let i = 0; i < 3; i++) placeBuildingNearTeam(sim, 1, 'power');
  placeBuildingNearTeam(sim, 1, 'droidbay');
  placeBuildingNearTeam(sim, 1, 'factory');
  placeBuildingNearTeam(sim, 1, 'radar');
  const pad = placeBuildingNearTeam(sim, 1, 'launchpad');
  assert.ok(pad);

  // Give enemy (team 0) a superweapon in their unscouted SW base
  for (let i = 0; i < 2; i++) placeBuildingNearTeam(sim, 0, 'power');
  placeBuildingNearTeam(sim, 0, 'tech');
  const enemySw = placeBuildingNearTeam(sim, 0, 'superweapon');
  assert.ok(enemySw);

  const reconSweeps: Array<{ wx: number; wz: number }> = [];
  const origCast = sim.castPower.bind(sim);
  sim.castPower = (team, powerId, wx, wz) => {
    if (team === 1 && powerId === 'recon_sweep') reconSweeps.push({ wx, wz });
    return origCast(team, powerId, wx, wz);
  };

  let sawStarshieldLaunched = false;
  for (let t = 0; t < 1200; t++) {
    sim.step(SIM_DT);
    const sat = sim.orbitalSats?.[1];
    if (sat && ((sat.launchingRockets?.length || 0) > 0 || sat.active || (sat.passesRemaining || 0) > 0)) {
      sawStarshieldLaunched = true;
    }
    if (reconSweeps.length > 0 && sawStarshieldLaunched) break;
  }

  assert.ok(reconSweeps.length >= 1, 'AI dispatches Orbital Sat-Scan (recon_sweep)');
  const sw0 = sim.map.tileToWorld(sim.map.spawns[0].tx, sim.map.spawns[0].tz);
  assert.ok(
    reconSweeps.some((r) => Math.hypot(r.wx - sw0.x, r.wz - sw0.z) <= 36),
    'recon_sweep targets unexplored enemy spawn / base sector'
  );
  assert.equal(sawStarshieldLaunched, true, 'AI builds Starship + Starshield payload and launches orbital sweep');
});

// =========================================================================
// 4. Stalemate Breaking: No Wasted Single Strikes, Power Sniping, Raids & 2+ Saturation
// =========================================================================

test('Stalemate breaking: refuses wasted single strike on active Aegis Dome, snipes exposed power, and launches 2+ saturation salvo', () => {
  const sim = makeDoomsdayAiSim({
    seed: 616,
    enableAI: false,
    difficulty: 'brutal',
    superweaponConfig: { catalystCap: 2, catalystCooldownSec: 45 },
  });
  const aiSim = asAiSim(sim);
  assert.ok(sim.doomsday);

  // AI team 1 setup: 2 cannons
  for (let i = 0; i < 5; i++) placeBuildingNearTeam(sim, 1, 'power');
  placeBuildingNearTeam(sim, 1, 'tech');
  const aiSw1 = placeBuildingNearTeam(sim, 1, 'superweapon');
  const aiSw2 = placeBuildingNearTeam(sim, 1, 'superweapon');
  assert.ok(aiSw1 && aiSw2);

  // Enemy team 0 setup: Aegis Dome + Superweapon isolated from Yard/Refinery so 1 strike (780 dmg) cannot break 1400 HP dome
  const enemyYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(enemyYard);
  const isolatedDomeSpot = findFreePlacementSpot(
    sim,
    0,
    'aegis_dome',
    { tx: enemyYard.tx + 22, tz: enemyYard.tz - 22 },
    0,
    10
  );
  const enemyDome = isolatedDomeSpot
    ? sim.placeBuilding(0, 'aegis_dome', isolatedDomeSpot.tx, isolatedDomeSpot.tz, {
        free: true,
        instant: true,
        ignoreInfluence: true,
      })
    : placeClusteredBuilding(sim, 0, 'aegis_dome', enemyYard, 12.0);
  assert.ok(enemyDome);
  const enemySw = placeClusteredBuilding(sim, 0, 'superweapon', enemyDome, 9.5);
  assert.ok(enemySw);
  assert.ok(Math.hypot(enemyDome.x - enemySw.x, enemyDome.z - enemySw.z) <= AEGIS_SHIELD_RADIUS);

  // Ensure team 0 has sufficient power via far-away power plants (initially outside dome scout sight)
  const farPowerTx = Math.min(MAP_SIZE - 10, enemyYard.tx + 28);
  const farPowerTz = Math.min(MAP_SIZE - 10, enemyYard.tz + 26);
  const farPower1 = sim.placeBuilding(0, 'power', farPowerTx, farPowerTz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  const farPower2 = sim.placeBuilding(0, 'power', farPowerTx - 4, farPowerTz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(farPower1 && farPower2);
  sim.recalculateEconomy();
  sim.step(SIM_DT);
  assert.equal(sim.teams[0].lowPower, false);
  assert.equal(getStrategy(sim).shieldDomes.get(enemyDome.id)?.shieldHp, AEGIS_SHIELD_MAX_HP);

  // Scout ONLY the shielded dome + superweapon (power plants remain hidden)
  sim.spawnUnit(1, 'scout', enemyDome.x, enemyDome.z);
  sim.spawnUnit(1, 'scout', enemySw.x, enemySw.z);
  stepSeconds(sim, 0.5);

  const perc = new AIPerception(aiSim, 1, AI_DIFFICULTIES.brutal);
  const snapShieldedOnly = perc.perceive(true);
  assert.ok(snapShieldedOnly?.doomsdayIntel);
  assert.equal(
    snapShieldedOnly.doomsdayIntel.knownEnemyPowerPlants.length,
    0,
    'Far power plants remain unscouted during Case A'
  );

  // Case A: Only 1 cannon ready vs full-HP Aegis Dome + no exposed power -> MUST NOT waste single strike!
  const singlePlan = evaluateDoomsdayCatalystStrike(
    Array.from(snapShieldedOnly.knownEnemyBuildings.values()),
    1,
    snapShieldedOnly.doomsdayIntel,
    { x: aiSw1.x, z: aiSw1.z },
    (a, b) => sim.isAllyTeam(a, b),
    [],
    1
  );
  assert.equal(singlePlan, null, 'Refuses to waste a single Catalyst Strike on full-HP active Aegis Dome');

  // Case B: Expose enemy power plant far outside Aegis Dome (use a separate perception instance so snapShieldedOnly stays isolated)
  sim.spawnUnit(1, 'scout', farPower1.x, farPower1.z);
  stepSeconds(sim, 0.5);
  const percPower = new AIPerception(aiSim, 1, AI_DIFFICULTIES.brutal);
  const snapPowerExposed = percPower.perceive(true);
  assert.ok(snapPowerExposed?.doomsdayIntel);
  const powerPlan = evaluateDoomsdayCatalystStrike(
    Array.from(snapPowerExposed.knownEnemyBuildings.values()),
    1,
    snapPowerExposed.doomsdayIntel,
    { x: aiSw1.x, z: aiSw1.z },
    (a, b) => sim.isAllyTeam(a, b),
    [],
    1
  );
  assert.ok(powerPlan, 'Finds exposed power target when 1 cannon is ready');
  assert.equal(powerPlan.kind, 'exposed_power', 'Prioritizes power-grid snipe over shielded dome');
  assert.ok(
    Math.hypot(powerPlan.x - farPower1.x, powerPlan.z - farPower1.z) <= 7.5,
    'Strike targets exposed power plant outside dome'
  );

  // Case C: Remove exposed power from known map (or test with 2 ready cannons on shielded cluster) -> Saturation Strike!
  const shieldedOnlyList = Array.from(snapShieldedOnly.knownEnemyBuildings.values());
  const satPlan = evaluateDoomsdayCatalystStrike(
    shieldedOnlyList,
    2,
    snapShieldedOnly.doomsdayIntel,
    { x: aiSw1.x, z: aiSw1.z },
    (a, b) => sim.isAllyTeam(a, b),
    [],
    1
  );
  assert.ok(satPlan, '2 charged cannons unlock saturation strike against shielded dome+superweapon cluster');
  assert.equal(satPlan.kind, 'saturation_strike');
  assert.equal(satPlan.salvoCount, 2);

  // Execute live AISquadCommander with 2 ready cannons against shielded-only perception -> launches 2 strikes & overloads dome!
  const squad = new AISquadCommander(aiSim, 1, AI_DIFFICULTIES.brutal);
  const imap = new AIInfluenceMap(WORLD_SIZE);
  imap.update(aiSim, 1, snapShieldedOnly, true);
  const swHpBefore = enemySw.hp;
  squad._handleTacticalAbilitiesAndPowers(
    sim.teams[1],
    snapShieldedOnly.myBuildings,
    [],
    snapShieldedOnly.fog,
    snapShieldedOnly,
    { x: aiSw1.x, z: aiSw1.z }
  );

  assert.equal(sim.doomsday.pendingStrikes.length, 2, 'Saturation strike queues 2 simultaneous strikes');
  stepSeconds(sim, 2.7);
  assert.equal(
    getStrategy(sim).shieldDomes.get(enemyDome.id)?.shieldHp,
    0,
    '2-cannon saturation strike overloads 1400 HP Aegis Dome'
  );
  assert.ok(enemySw.hp < swHpBefore, 'Overflow damage from saturation strike hits shielded superweapon');
});

test('Stalemate breaking dispatches gunship power-snipers, empwalker dome-breakers, and Sapper infiltration raids', () => {
  const sim = makeDoomsdayAiSim({ seed: 717, enableAI: false, difficulty: 'brutal' });
  const aiSim = asAiSim(sim);
  const enemyYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const aiYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(enemyYard && aiYard);

  placeBuildingNearTeam(sim, 0, 'tech');
  const enemyDome = placeClusteredBuilding(sim, 0, 'aegis_dome', enemyYard, 10.0);
  const enemyPower = sim.placeBuilding(0, 'power', enemyYard.tx + 20, enemyYard.tz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(enemyDome && enemyPower);

  // Reveal enemy dome and exposed power via scouts
  sim.spawnUnit(1, 'scout', enemyDome.x, enemyDome.z);
  sim.spawnUnit(1, 'scout', enemyPower.x, enemyPower.z);
  stepSeconds(sim, 0.5);

  // Give AI team 1: gunships, empwalker + escorts, and Sapper engineer
  const g1 = sim.spawnUnit(1, 'gunship', aiYard.x + 4, aiYard.z);
  const g2 = sim.spawnUnit(1, 'gunship', aiYard.x + 6, aiYard.z);
  const emp = sim.spawnUnit(1, 'empwalker', aiYard.x - 4, aiYard.z);
  const t1 = sim.spawnUnit(1, 'tank', aiYard.x - 6, aiYard.z);
  const t2 = sim.spawnUnit(1, 'tank', aiYard.x - 8, aiYard.z);
  const d1 = sim.spawnUnit(1, 'droid', aiYard.x - 3, aiYard.z + 3);
  const d2 = sim.spawnUnit(1, 'droid', aiYard.x - 5, aiYard.z + 3);
  const sapper = sim.spawnUnit(1, 'engineer', enemyPower.x - 6, enemyPower.z);
  assert.ok(g1 && g2 && emp && t1 && t2 && d1 && d2 && sapper);

  // The AI sees its whole base ring, landmarks and vaults beside its yard included. Clear those
  // local side objectives so the Sapper and EMP Walker run the Doomsday raids under test.
  for (const lm of sim.worldMechanics?.techLandmarks ?? []) {
    if (Math.hypot(lm.x - aiYard.x, lm.z - aiYard.z) <= 64) lm.owner = 1;
  }
  if (sim.caches) {
    sim.caches.neutralEntities = [];
  }

  const perc = new AIPerception(aiSim, 1, AI_DIFFICULTIES.brutal);
  const imap = new AIInfluenceMap(WORLD_SIZE);
  const brain = new AIUtilityBrain(1, 'aurelia', AI_DIFFICULTIES.brutal, 717);
  const squad = new AISquadCommander(aiSim, 1, AI_DIFFICULTIES.brutal);

  const snap = perc.perceive(true);
  assert.ok(snap);
  imap.update(aiSim, 1, snap, true);
  const bState = brain.evaluate(aiSim, snap, imap, 1.5);
  squad.update(1.5, snap, imap, bState);

  assert.ok(
    squad.flankAssignments.has(g1.id) && squad.flankAssignments.has(g2.id),
    'Dispatches gunship wing to snipe exposed enemy power'
  );
  assert.equal(sapper.state, 'ENGINEER_ACTION', 'Sends Sapper to capture/infiltrate exposed power or dome');
  assert.equal(sapper.engineerTargetId, enemyPower.id, 'Sapper targets exposed enemy power plant');

  // Next cooldown window after gunships launched -> empwalker + escorts raid active Aegis Dome
  squad.doomsdayRaidCooldown = 0;
  squad.update(1.5, snap, imap, bState);
  assert.ok(
    squad.flankAssignments.has(emp.id),
    'Dispatches empwalker dome-breaker strike team against active Aegis Dome'
  );
});

// =========================================================================
// 5. Determinism, Headless Arms-Race Soak & Non-Doomsday Parity
// =========================================================================

test('Deterministic AI vs AI Doomsday Protocol builds Cold-War tech/shields cleanly and leaves Skirmish/Siege/Monolith/Nomadic parity intact', () => {
  const slots = [
    { isHuman: false, faction: 'aurelia', difficulty: 'hard', allianceTeam: 1 },
    { isHuman: false, faction: 'ironbloom', difficulty: 'hard', allianceTeam: 2 },
  ];
  const simA = makeDoomsdayAiSim({
    seed: 2070,
    enableAI: true,
    slots,
    superweaponConfig: { economyPace: 'overdrive', catalystCap: 2 },
  });
  const simB = makeDoomsdayAiSim({
    seed: 2070,
    enableAI: true,
    slots,
    superweaponConfig: { economyPace: 'overdrive', catalystCap: 2 },
  });

  const sawRadar = [false, false];
  const sawTechOrPad = [false, false];
  for (let t = 0; t < 7200; t++) {
    simA.step(SIM_DT);
    simB.step(SIM_DT);
    if (t % 20 === 0) {
      for (const team of [0, 1]) {
        if (simA.buildings.some((b) => b.team === team && b.type === 'radar' && b.hp > 0)) sawRadar[team] = true;
        if (simA.buildings.some((b) => b.team === team && (b.type === 'tech' || b.type === 'launchpad') && b.hp > 0)) {
          sawTechOrPad[team] = true;
        }
      }
    }
    if (simA.gameOver || (t >= 3600 && sawRadar[0] && sawRadar[1] && sawTechOrPad[0] && sawTechOrPad[1])) break;
  }

  assert.equal(simA.rng.state, simB.rng.state, 'AI vs AI Doomsday RNG stays deterministic');
  assert.equal(checkpointHash(simA), checkpointHash(simB), 'Doomsday checkpoint hashes match');

  for (const team of [0, 1]) {
    const bList = simA.buildings.filter((b) => b.team === team).map((b) => `${b.type}@${Math.round(b.hp)}`);
    const tInfo = simA.teams[team];
    const aiCtrl = getAiCommander(simA, team);
    const snapDbg = aiCtrl?.perception?.getSnapshot?.();
    const bldDbg = aiCtrl?.economy?.chooseNextBuilding?.(
      tInfo,
      snapDbg?.myBuildings || [],
      snapDbg?.myUnits || [],
      snapDbg,
      aiCtrl?.influenceMap,
      aiCtrl?.brain?.evaluate?.(asAiSim(simA), snapDbg, aiCtrl?.influenceMap, 0)
    );
    const popDbg = simA.getPopUsage?.(team);
    const harvDbg = simA.units.filter((u) => u.team === team && u.type === 'harvester').length;
    const uList = simA.units.filter((u) => u.team === team).map((u) => u.type);
    const resDone = Array.from(tInfo.research || []);
    const dbg = `tick=${simA.tick} t=${Math.round(simA.time)}s creds=${Math.round(tInfo.credits)} alloy=${Math.round(tInfo.alloy)} pow=${tInfo.powerProduced}/${tInfo.powerConsumed} pop=${popDbg?.used}/${popDbg?.cap} harvs=${harvDbg} u=${uList.join(',')} res=${resDone.join(',')} ready=${tInfo.readyBuilding} bq=${tInfo.queues?.building?.length} sy=${aiCtrl?.economy?._savingForYard?.type} sb=${aiCtrl?.economy?._savingForBuilding?.type} next=${bldDbg?.type}:${bldDbg?.reason} b=${bList.join(',')}`;
    assert.ok(sawRadar[team], `Team ${team} builds radar during Doomsday arms race (${dbg})`);
    assert.ok(sawTechOrPad[team], `Team ${team} techs up to launchpad/tech during Doomsday arms race (${dbg})`);
  }
  for (const u of simA.units) assertAllFinite([u.x, u.y, u.z, u.hp], `doomsday unit(${u.id})`);
  for (const b of simA.buildings) assertAllFinite([b.x, b.y, b.z, b.hp], `doomsday building(${b.id})`);

  // Non-Doomsday parity checks
  const parityCases: Array<[GameModeId, Partial<SimulationOptions>]> = [
    ['skirmish', {}],
    ['siege_protocol', { siegeConfig: { variant: 'holdout_15', difficulty: 'standard', defeatRule: 'essential' } }],
    ['monolith_siege', {}],
    ['nomadic_mcv', {}],
  ];
  for (const [mode, extra] of parityCases) {
    const other = new Simulation({
      mapId: 'rustbasin',
      enableAI: true,
      difficulty: 'hard',
      seed: 1337,
      gameMode: mode,
      ...extra,
    });
    const ai = getAiCommander(other, 1);
    if (ai) {
      for (let i = 0; i < 30; i++) other.step(SIM_DT);
      assert.equal(ai.perception.getSnapshot().doomsdayIntel, null, `${mode} keeps doomsdayIntel === null`);
      if (mode === 'skirmish') {
        assert.equal(getMonolithSiegeContext(other, 1), null);
      }
    }
  }
});
