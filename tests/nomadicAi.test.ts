import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { AI_DIFFICULTIES, BUILDINGS, SIM_DT } from '../src/game/config.js';
import { CRYSTAL_STARFIRE } from '../src/game/crystalSim.js';
import { BIOME } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';
import { AIPerception } from '../src/game/ai/perception.js';
import { AIInfluenceMap } from '../src/game/ai/influenceMap.js';
import { AIUtilityBrain } from '../src/game/ai/utilityBrain.js';
import { AISquadCommander } from '../src/game/ai/squadCommander.js';
import { assertAllFinite } from './helpers.js';
import {
  asAiSim,
  assertFairAiCommander,
  checkpointHash,
  clearLocalReservesAround,
  deployStartingMcv,
  getAiCommander,
  makeNomadicSim as makeBaseNomadicSim,
  type NomadicSimOpts,
} from './modeBatchHelpers.js';

function makeNomadicSim(opts: NomadicSimOpts = {}): Simulation {
  return makeBaseNomadicSim({ mapId: 'rustbasin', seed: 202, ...opts });
}

function makeNomadicAiParts(seed: number, faction: string) {
  const sim = makeNomadicSim({ seed, enableAI: false, difficulty: 'hard' });
  const yard1 = deployStartingMcv(sim, 1, 45);
  const aiSim = asAiSim(sim);
  return {
    sim,
    yard1,
    aiSim,
    perc: new AIPerception(aiSim, 1, AI_DIFFICULTIES.hard),
    imap: new AIInfluenceMap(WORLD_SIZE),
    brain: new AIUtilityBrain(1, faction, AI_DIFFICULTIES.hard, seed),
  };
}

function seedOasisCluster(
  sim: Simulation,
  cx: number,
  cz: number,
  amount = 85,
  variant = CRYSTAL_STARFIRE
): { x: number; z: number } {
  let tx0 = Math.max(4, Math.min(MAP_SIZE - 5, Math.floor(cx / TILE_SIZE)));
  let tz0 = Math.max(4, Math.min(MAP_SIZE - 5, Math.floor(cz / TILE_SIZE)));
  let found = false;
  for (let r = 0; r <= 36 && !found; r++) {
    for (let dz = -r; dz <= r && !found; dz++) {
      for (let dx = -r; dx <= r && !found; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const candTx = Math.max(6, Math.min(MAP_SIZE - 7, tx0 + dx));
        const candTz = Math.max(6, Math.min(MAP_SIZE - 7, tz0 + dz));
        if (!sim.canDeployMcvAt(1, candTx - 2, candTz - 2)) continue;
        let crystalTiles = 0;
        for (let oz = -2; oz <= 2; oz++) {
          for (let ox = -2; ox <= 2; ox++) {
            if (Math.abs(ox) <= 1 && Math.abs(oz) <= 1) continue;
            const idx = (candTz + oz) * MAP_SIZE + (candTx + ox);
            const b = sim.map.biomes[idx];
            if (sim.map.walkGrid[idx] === 1 && b !== BIOME.CONCRETE && b !== BIOME.ASPHALT) crystalTiles++;
          }
        }
        if (crystalTiles < 8) continue;
        tx0 = candTx;
        tz0 = candTz;
        found = true;
      }
    }
  }
  const cs = sim.crystalSim;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) continue; // Keep inner 3x3 clear for MCV deploy
      const tx = tx0 + dx;
      const tz = tz0 + dz;
      const idx = tz * MAP_SIZE + tx;
      const b = sim.map.biomes[idx];
      if (sim.map.walkGrid[idx] === 1 && b !== BIOME.CONCRETE && b !== BIOME.ASPHALT) {
        cs.amount[idx] = amount;
        cs.variant[idx] = variant;
      }
    }
  }
  cs._dirty = true;
  cs.rebuildRenderData();
  return { x: (tx0 + 0.5) * TILE_SIZE, z: (tz0 + 0.5) * TILE_SIZE };
}

test('Nomadic AI enforces strict zero-cheat FoW and 1.0x fair economy', () => {
  const sim = makeNomadicSim({ seed: 101, enableAI: true, difficulty: 'brutal' });
  const ai = assertFairAiCommander(sim, 1);

  const startCredits = sim.teams[1].credits;
  const startAlloy = sim.teams[1].alloy;
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);

  assert.ok(sim.teams[1].credits <= startCredits, 'Fair AI receives zero credit stipends');
  assert.ok(sim.teams[1].alloy <= startAlloy, 'Fair AI receives zero alloy stipends');
  assert.equal(ai.knownEnemyBuildings.size, 0, 'Unscouted enemy buildings never leak');
  assert.equal(ai.knownEnemyUnits.size, 0, 'Unscouted enemy MCV/units never leak');

  // Seed an un-pinged, unexplored Starfire Oasis in mid-map -> must NOT leak into knownOasisPings or basin scoring
  const midOasis = seedOasisCluster(sim, WORLD_SIZE * 0.5, WORLD_SIZE * 0.5, 95, CRYSTAL_STARFIRE);
  // Also add an un-pinged hidden oasis in sim.nomadic mock list to verify zero-cheat gate
  assert.ok(sim.nomadic);
  (sim.nomadic.activeOases as unknown[]) = [{ id: 'secret_oasis', x: 30, z: 120, exposed: false, pinged: false }];

  const snapBefore = ai.perception.perceive(true);
  assert.ok(snapBefore?.nomadicIntel);
  const home1 = snapBefore.myBuildings[0] || ai.perception._getHomeCenter(snapBefore.myBuildings);
  assert.equal(snapBefore.nomadicIntel.knownOasisPings.length, 0, 'Un-pinged unexplored oasis does not leak');
  assert.equal(snapBefore.nomadicIntel.spottedEnemyMcvs.length, 0, 'Unscouted enemy MCV does not leak');
  assert.equal(
    ai.influenceMap.findBestRelocationBasin(home1.x, home1.z, { minDist: 48 }),
    null,
    'Basin scorer refuses unexplored map basins'
  );

  // Move team 1 scout into mid-oasis & near team 0 MCV -> intel unlocks legitimately through Fog of War
  const mcv0 = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
  assert.ok(mcv0);
  sim.spawnUnit(1, 'scout', midOasis.x, midOasis.z);
  sim.spawnUnit(1, 'scout', mcv0.x + 4, mcv0.z);
  for (let i = 0; i < 12; i++) sim.step(SIM_DT);

  const snapAfter = ai.perception.perceive(true);
  assert.ok(snapAfter?.nomadicIntel);
  assert.ok(
    snapAfter.nomadicIntel.spottedEnemyMcvs.some((m) => m.id === mcv0.id),
    'Scout reveals enemy MCV in transit via Fog of War'
  );
  ai.influenceMap.update(asAiSim(sim), 1, snapAfter, true);
  const discoveredBasin = ai.influenceMap.findBestRelocationBasin(home1.x, home1.z, {
    minDist: 48,
  });
  assert.ok(discoveredBasin, 'Explored Starfire Oasis is scored once scouted');
  assert.ok(
    Math.hypot(discoveredBasin.x - midOasis.x, discoveredBasin.z - midOasis.z) <= 18,
    'Basin scorer selects newly scouted Starfire Oasis'
  );
});

test('Depletion detection (<15%) and AIInfluenceMap basin scoring avoid heavy enemy threat zones', () => {
  const { sim, yard1, aiSim, perc, imap, brain } = makeNomadicAiParts(303, 'ironbloom');

  const snapFresh = perc.perceive(true);
  assert.ok(snapFresh?.nomadicIntel?.localReserves, 'tracks local reserves near deployed Yard');
  assert.equal(snapFresh.nomadicIntel.localReserves.depleted, false, 'fresh basin is not depleted');

  // Deplete local Vitrix & Scrap near team 1 Yard to < 10% and ensure live FoW observes the depleted local tiles
  clearLocalReservesAround(sim, yard1.x, yard1.z, 66, 66);
  const localObserverOffsets = [
    [22, 0],
    [-22, 0],
    [0, 22],
    [0, -22],
  ];
  for (const [ox, oz] of localObserverOffsets) {
    sim.spawnUnit(
      1,
      'scout',
      Math.max(8, Math.min(WORLD_SIZE - 8, yard1.x + ox)),
      Math.max(8, Math.min(WORLD_SIZE - 8, yard1.z + oz))
    );
  }
  sim.step(SIM_DT);
  const snapDepleted = perc.perceive(true);
  assert.ok(snapDepleted?.nomadicIntel?.localReserves);
  assert.equal(snapDepleted.nomadicIntel.localReserves.depleted, true, 'detects <15% reserve depletion');
  assert.ok(snapDepleted.nomadicIntel.localReserves.combinedPct < 0.15);

  const brainDepleted = brain.evaluate(aiSim, snapDepleted, imap, 1.5);
  assert.equal(brainDepleted.shouldRelocate, true, 'AIUtilityBrain flags shouldRelocate on depletion');

  // Seed two scouted candidate basins:
  // Basin A (danger): heavily defended by enemy Obelisks & Tanks
  // Basin B (safe): clean Starfire Oasis with zero enemy threat
  const dangerPos = seedOasisCluster(sim, 120, 190, 95, CRYSTAL_STARFIRE);
  const safePos = seedOasisCluster(sim, 256, 220, 85, CRYSTAL_STARFIRE);

  sim.placeBuilding(0, 'obelisk', Math.floor(dangerPos.x / TILE_SIZE) - 2, Math.floor(dangerPos.z / TILE_SIZE), {
    free: true,
    instant: true,
  });
  sim.placeBuilding(0, 'obelisk', Math.floor(dangerPos.x / TILE_SIZE) + 2, Math.floor(dangerPos.z / TILE_SIZE), {
    free: true,
    instant: true,
  });
  sim.spawnUnit(0, 'tank', dangerPos.x, dangerPos.z + 3);
  sim.spawnUnit(0, 'tank', dangerPos.x + 3, dangerPos.z);

  // Reveal both basins legitimately with team 1 scouts
  sim.spawnUnit(1, 'scout', dangerPos.x, dangerPos.z);
  sim.spawnUnit(1, 'scout', safePos.x, safePos.z);
  for (let i = 0; i < 12; i++) sim.step(SIM_DT);

  const snapBoth = perc.perceive(true);
  imap.update(aiSim, 1, snapBoth, true);
  const chosen = imap.findBestRelocationBasin(yard1.x, yard1.z, { minDist: 48 });
  assert.ok(chosen, 'returns a valid relocation basin');
  assert.ok(
    Math.hypot(chosen.x - safePos.x, chosen.z - safePos.z) < Math.hypot(chosen.x - dangerPos.x, chosen.z - dangerPos.z),
    `basin scorer avoids heavy threat zone (picked ${chosen.x.toFixed(1)},${chosen.z.toFixed(1)})`
  );
  assert.ok(chosen.threat < 4.0, 'chosen basin has low threat');
});

test('Stagnant caravans scout for fresh Vitrix even when scrap keeps combined reserves high', () => {
  const sim = makeNomadicSim({ enableAI: true });
  const ai = getAiCommander(sim, 1);
  assert.ok(ai && sim.nomadic);
  for (let i = 0; i < 200; i++) sim.step(SIM_DT);
  const snap = ai.perception.perceive(true);
  const nom = snap?.nomadicIntel;
  assert.ok(nom?.localReserves && nom.hasYard);
  const reserves = {
    ...nom.localReserves,
    vitrixBaseline: 300,
    vitrixRemaining: 90,
    vitrixPct: 0.3,
    combinedPct: 0.9,
    depleted: false,
  };
  const intel = { ...nom, localReserves: reserves, stagnantCampSec: 135, knownOasisPings: [] };
  sim.time = 135;
  // No suitable basin is known yet. The next step must be reconnaissance.
  ai.influenceMap.findBestRelocationBasin = () => null;
  const needsRecon = () => {
    ai._updateNomadicMigration({ ...snap, nomadicIntel: intel }, ai.lastGoal);
    return ai._needsBasinRecon;
  };
  sim.nomadic.setCreepingCataclysmEnabled(false);
  assert.equal(needsRecon(), false, 'no camp hazard when disasters are disabled');
  reserves.combinedPct = 0.4;
  assert.equal(needsRecon(), false, 'the advisor can still recommend staying');
  reserves.combinedPct = 0.9;
  sim.nomadic.setCreepingCataclysmEnabled(true);
  assert.equal(needsRecon(), true, 'plentiful scrap cannot substitute for dwindling Vitrix');
});

test('Caravan Start deploys MCV, builds Refinery first, then executes sell -> pack -> escort -> transit -> deploy -> rebuild', () => {
  const sim = makeNomadicSim({
    seed: 404,
    enableAI: true,
    difficulty: 'hard',
    nomadicConfig: { buildingCap: 12, packDurationSec: 4.0, salvageRefundMult: 0.85 },
  });
  const ai = getAiCommander(sim, 1);
  assert.ok(ai);
  assert.ok(sim.nomadic);

  // 1. Caravan Start initial deploy & rapid Refinery establishment
  for (let i = 0; i < 200; i++) sim.step(SIM_DT); // 10 seconds
  const initialYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard' && b.hp > 0);
  assert.ok(initialYard, 'Caravan Start AI deploys starting MCV promptly');
  assert.equal(initialYard.buildProgress, 1.0);

  // Let AI build initial Refinery + Power + DroidBay + Factory/TowRig
  for (let i = 0; i < 1600; i++) sim.step(SIM_DT); // +80s (90s total)
  const bldsBefore = sim.buildings.filter((b) => b.team === 1 && b.hp > 0);
  assert.ok(
    bldsBefore.some((b) => b.type === 'refinery'),
    'Nomadic AI prioritizes Refinery right after Caravan Start deploy'
  );
  assert.ok(bldsBefore.length >= 3, `AI established compact base (${bldsBefore.length} structures)`);

  // Add a Tow-Rig & extra escort units so we verify combat + towrig escort formation during transit
  sim.spawnUnit(1, 'towrig', initialYard.x + 6, initialYard.z + 4);
  sim.spawnUnit(1, 'tank', initialYard.x - 6, initialYard.z + 4);
  sim.spawnUnit(1, 'tank', initialYard.x + 4, initialYard.z - 6);

  // 2. Seed and scout a rich fresh Oasis across the map, then exhaust the local basin
  const targetOasis = seedOasisCluster(sim, WORLD_SIZE * 0.5, WORLD_SIZE * 0.5, 95, CRYSTAL_STARFIRE);
  sim.spawnUnit(1, 'scout', targetOasis.x, targetOasis.z);
  for (let i = 0; i < 12; i++) sim.step(SIM_DT);

  const nonYardBefore = sim.buildings.filter((b) => b.team === 1 && b.hp > 0 && b.type !== 'yard').length;
  assert.ok(nonYardBefore >= 2, 'AI has non-yard buildings to sell for 85% refund before packing');

  clearLocalReservesAround(sim, initialYard.x, initialYard.z, 66, 66);
  for (const [ox, oz] of [
    [22, 0],
    [-22, 0],
    [0, 22],
    [0, -22],
  ]) {
    sim.spawnUnit(
      1,
      'scout',
      Math.max(8, Math.min(WORLD_SIZE - 8, initialYard.x + ox)),
      Math.max(8, Math.min(WORLD_SIZE - 8, initialYard.z + oz))
    );
  }

  let observedPacking = false;
  let observedTransit = false;
  let observedEscort = false;
  let observedSellRefund = false;
  let relocDone = false;

  for (let t = 0; t < 2400; t++) {
    sim.step(SIM_DT);
    if (ai.migrationPhase === 'packing') {
      observedPacking = true;
      const nonYardNow = sim.buildings.filter((b) => b.team === 1 && b.hp > 0 && b.type !== 'yard').length;
      if (nonYardNow < nonYardBefore) observedSellRefund = true;
    }
    if (ai.migrationPhase === 'transit') {
      observedTransit = true;
      const mcv = sim.units.find((u) => u.team === 1 && u.type === 'mcv' && u.hp > 0);
      if (mcv && ai.squads.mcvEscortIds.size >= 2) {
        const hasRigEscort = Array.from(ai.squads.mcvEscortIds).some((id) => sim.unitById.get(id)?.type === 'towrig');
        if (hasRigEscort) observedEscort = true;
      }
    }
    if (
      sim.nomadic.getState().teamStats[1].relocations >= 1 &&
      sim.buildings.some((b) => b.team === 1 && b.type === 'yard' && b.buildProgress === 1.0)
    ) {
      relocDone = true;
      break;
    }
  }

  assert.equal(observedSellRefund, true, 'AI sold immobile structures before packing for 85% salvage refund');
  assert.equal(observedPacking, true, 'AI entered packing phase via packYard');
  assert.equal(observedTransit, true, 'AI entered MCV transit phase');
  assert.equal(observedEscort, true, 'AI formed MCV Escort with combat units + towrig');
  assert.equal(relocDone, true, 'AI navigated to new basin and redeployed Construction Yard');

  const newYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard' && b.hp > 0);
  assert.ok(newYard);
  assert.ok(
    Math.hypot(newYard.x - initialYard.x, newYard.z - initialYard.z) >= 24,
    'new Yard deployed at the distant Oasis basin rather than redeploying at depleted spot'
  );

  // 3. Rapid Refinery re-establishment after arriving at new Oasis without bankruptcy
  for (let i = 0; i < 700; i++) sim.step(SIM_DT);
  assert.ok(
    sim.buildings.some((b) => b.team === 1 && b.hp > 0 && b.type === 'refinery'),
    'AI rapidly re-established Refinery at the new Oasis'
  );
  assert.ok(sim.teams[1].credits >= 0 && Number.isFinite(sim.teams[1].credits), 'credits finite & non-negative');
});

test('Convoy Raiding & Protection: Oasis Bloom ping scouting, enemy MCV interception, and Sudden Death MCV defense collapse', () => {
  const { sim, yard1, aiSim, perc, imap, brain } = makeNomadicAiParts(505, 'glassbone');
  const squads = new AISquadCommander(aiSim, 1, AI_DIFFICULTIES.hard);
  // The AI sees its whole base ring, landmarks beside its yard included. Hand those to it, so the
  // scout's next job is the Oasis ping under test rather than a landmark capture next door.
  for (const lm of sim.worldMechanics?.techLandmarks ?? []) {
    if (Math.hypot(lm.x - yard1.x, lm.z - yard1.z) <= 48) lm.owner = 1;
  }

  // 1. Global Oasis Bloom radar ping -> prioritized by scouting
  const pingX = 48;
  const pingZ = 112;
  sim.pushAlertPing('oasis', pingX, pingZ, 'STARFIRE OASIS BLOOM', 'oasis_bloom', 12.0);
  const snapPing = perc.perceive(true);
  assert.ok(snapPing?.nomadicIntel);
  assert.ok(
    snapPing.nomadicIntel.knownOasisPings.some((p) => Math.hypot(p.x - pingX, p.z - pingZ) < 1 && !p.explored),
    'AIPerception captures global Oasis Bloom ping'
  );

  const scout1 = sim.units.find((u) => u.team === 1 && u.type === 'scout');
  assert.ok(scout1);
  const brainPing = brain.evaluate(aiSim, snapPing, imap, 1.5);
  squads.update(1.5, snapPing, imap, brainPing);
  assert.ok(squads.scoutingUnitIds.has(scout1.id), 'Scout dispatched immediately toward Oasis Bloom ping');
  const scoutTgt = squads.scoutTargets.get(scout1.id);
  assert.ok(scoutTgt && Math.hypot(scoutTgt.x - pingX, scoutTgt.z - pingZ) < 2.0, 'Scout targets Oasis ping coords');

  // 2. Spotted enemy MCV in transit -> intercepted by combat squad
  const mcv0 = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
  assert.ok(mcv0);
  mcv0.x = yard1.x - 28;
  mcv0.z = yard1.z + 24;
  // Place a friendly scout within vision of enemy MCV and several combat units near home
  sim.spawnUnit(1, 'scout', mcv0.x + 5, mcv0.z);
  const interceptor1 = sim.spawnUnit(1, 'skimmer', yard1.x - 10, yard1.z + 8);
  const interceptor2 = sim.spawnUnit(1, 'tank', yard1.x - 12, yard1.z + 8);
  const interceptor3 = sim.spawnUnit(1, 'tank', yard1.x - 14, yard1.z + 8);
  assert.ok(interceptor1 && interceptor2 && interceptor3);
  for (let i = 0; i < 6; i++) sim.step(SIM_DT);

  const snapMcv = perc.perceive(true);
  assert.ok(snapMcv?.nomadicIntel);
  assert.ok(
    snapMcv.nomadicIntel.spottedEnemyMcvs.some((m) => m.id === mcv0.id),
    'Spotted enemy MCV enters nomadicIntel.spottedEnemyMcvs'
  );
  imap.update(aiSim, 1, snapMcv, true);
  const brainMcv = brain.evaluate(aiSim, snapMcv, imap, 1.5);
  squads.update(1.5, snapMcv, imap, brainMcv);

  const engagedMcv = [interceptor1, interceptor2, interceptor3].some(
    (u) => u.attackTargetId === mcv0.id || squads.mcvInterceptIds.has(u.id)
  );
  assert.equal(engagedMcv, true, 'AI dispatches interceptors against spotted enemy MCV');

  // 3. Sudden Death MCV threat -> collapses distant units / recalls escorts tightly around own threatened MCV
  const soleMcv = sim.spawnUnit(1, 'mcv', 82, 82);
  assert.ok(soleMcv);
  // Pack/remove Yard so soleMcv is the Sudden Death anchor under threat
  yard1.hp = 0;
  sim._cleanupDead();

  // Enemy tank threatens our MCV inside vision, while distant friendly tank is far away
  const threatTank = sim.spawnUnit(0, 'tank', soleMcv.x + 12, soleMcv.z);
  const farDefender = sim.spawnUnit(1, 'tank', 135, 35);
  assert.ok(threatTank && farDefender);
  squads.lastWaveIds.add(farDefender.id);
  for (let i = 0; i < 4; i++) sim.step(SIM_DT);

  const snapEmergency = perc.perceive(true);
  assert.ok(snapEmergency?.nomadicIntel);
  assert.equal(snapEmergency.nomadicIntel.ownMcvThreatened, true, 'detects threat to Sudden Death MCV');
  imap.update(aiSim, 1, snapEmergency, true);
  const brainEmergency = brain.evaluate(aiSim, snapEmergency, imap, 1.5);
  assert.equal(brainEmergency.mcvEmergency, true, 'AIUtilityBrain raises mcvEmergency');
  assert.equal(brainEmergency.shouldAttackWave, false, 'offensive waves suppressed during MCV emergency');

  squads.update(1.5, snapEmergency, imap, brainEmergency);
  assert.equal(squads.mcvEscortIds.has(farDefender.id), true, 'distant unit recalled into MCV Escort');
  assert.equal(squads.lastWaveIds.has(farDefender.id), false, 'recalled unit pulled off offensive wave');
  assert.ok(
    farDefender.moveGoal && Math.hypot(farDefender.moveGoal.x - soleMcv.x, farDefender.moveGoal.z - soleMcv.z) < 6,
    'recalled unit collapses back to own threatened MCV'
  );
  assert.ok(
    [interceptor1, interceptor2, interceptor3].some(
      (u) => u.attackTargetId === threatTank.id || squads.mcvEscortIds.has(u.id)
    ),
    'escort engages threat attacking own MCV'
  );
});

test('Deterministic AI vs AI Nomadic Protocol run stays finite, synchronized, and leaves Skirmish parity intact', () => {
  const slots = [
    { isHuman: false, faction: 'ironbloom', difficulty: 'hard', allianceTeam: 1 },
    { isHuman: false, faction: 'rustborn', difficulty: 'hard', allianceTeam: 2 },
  ];
  const simA = makeNomadicSim({ seed: 2020, enableAI: true, slots });
  const simB = makeNomadicSim({ seed: 2020, enableAI: true, slots });

  for (let t = 0; t < 1800; t++) {
    simA.step(SIM_DT);
    simB.step(SIM_DT);
    if (simA.gameOver) break;
  }

  assert.equal(simA.rng.state, simB.rng.state, 'AI vs AI Nomadic RNG stays deterministic');
  assert.equal(checkpointHash(simA), checkpointHash(simB), 'Sim checkpoint hashes match');

  for (const team of [0, 1]) {
    assert.ok(
      simA.stats[team].buildingsBuilt >= 2,
      `AI team ${team} deployed & built base (${simA.stats[team].buildingsBuilt})`
    );
    assert.ok(simA.teams[team].credits >= 0 && Number.isFinite(simA.teams[team].credits));
    assert.ok(simA.teams[team].alloy >= 0 && Number.isFinite(simA.teams[team].alloy));
  }
  for (const u of simA.units) {
    assertAllFinite([u.x, u.y, u.z, u.hp], `nomadic unit(${u.id})`);
  }
  for (const b of simA.buildings) {
    assertAllFinite([b.x, b.y, b.z, b.hp], `nomadic building(${b.id})`);
  }

  // Skirmish, Siege Protocol, and Monolith Siege AI parity checks: nomadicIntel is null and migrationPhase stays settled
  const skirm = new Simulation({
    mapId: 'rustbasin',
    enableAI: true,
    difficulty: 'hard',
    seed: 1337,
  });
  const skirmAi = getAiCommander(skirm, 1);
  assert.ok(skirmAi);
  for (let i = 0; i < 40; i++) skirm.step(SIM_DT);
  assert.equal(skirmAi.perception.getSnapshot().nomadicIntel, null, 'Skirmish has null nomadicIntel');
  assert.equal(skirmAi.migrationPhase, 'settled', 'Skirmish stays settled');

  const siege = new Simulation({
    mapId: 'rustbasin',
    enableAI: true,
    difficulty: 'hard',
    seed: 1337,
    gameMode: 'siege_protocol',
    siegeConfig: { variant: 'holdout_15', difficulty: 'standard', defeatRule: 'essential' },
  });
  const siegeAi = getAiCommander(siege, 1);
  if (siegeAi) {
    for (let i = 0; i < 20; i++) siege.step(SIM_DT);
    assert.equal(siegeAi.perception.getSnapshot().nomadicIntel, null, 'Siege Protocol has null nomadicIntel');
    assert.equal(siegeAi.migrationPhase, 'settled', 'Siege Protocol stays settled');
  }

  // Tight buildingCap (6) respected cleanly by Nomadic AI without stalling
  const tightSim = makeNomadicSim({
    seed: 606,
    enableAI: true,
    difficulty: 'normal',
    nomadicConfig: { buildingCap: 6 },
  });
  for (let t = 0; t < 1000; t++) {
    tightSim.step(SIM_DT);
    const nonWall1 = tightSim.buildings.filter((b) => b.team === 1 && b.hp > 0 && !BUILDINGS[b.type]?.isWall).length;
    assert.ok(nonWall1 <= 6, `AI respects tight buildingCap=6 (got ${nonWall1})`);
  }
  assert.ok(
    tightSim.buildings.some((b) => b.team === 1 && b.type === 'refinery' && b.hp > 0),
    'AI still establishes Refinery under tight buildingCap=6'
  );
});
