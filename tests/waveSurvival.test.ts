import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { FACTIONS, UNITS, VETERANCY } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';
import { WaveSurvivalSystem } from '../src/game/waveSurvivalSystem.js';
import {
  asSimMap,
  checkpointHash,
  getWaveSurvival,
  getWorldMechanics,
  killDirectorUnits,
  makeWaveSurvivalSim,
  placeBuildingNearTeam,
  syncGuestFullAndDelta,
  type WaveSimOpts,
} from './modeBatchHelpers.js';
import { deepClone, stepTicks } from './testModeHelpers.js';

function makeSiegeSim(opts: WaveSimOpts = {}): Simulation {
  return makeWaveSurvivalSim({
    mapId: 'quadrant_megaplex',
    seed: 2026,
    ...opts,
    siegeConfig: { variant: 'endless', ...opts.siegeConfig },
  });
}

// =========================================================================
// 1. Determinism at ticks 600, 3600, 12000
// =========================================================================

test('two headless Siege Protocol runs with identical seed are bit-for-bit identical at ticks 600, 3600, and 12000', () => {
  const mkSim = (): Simulation => {
    const sim = new Simulation(asSimMap(generateMap('rustbasin', 4242)), {
      enableAI: false,
      seed: 4242,
      gameMode: 'siege_protocol',
      siegeConfig: {
        variant: 'endless',
        difficulty: 'standard',
        defeatRule: 'all_buildings',
        graceSec: 20,
      },
    });
    const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
    if (yard) {
      placeBuildingNearTeam(sim, 0, 'power', { free: true, instant: true }, yard);
      placeBuildingNearTeam(sim, 0, 'power', { free: true, instant: true }, yard);
      placeBuildingNearTeam(sim, 0, 'droidbay', { free: true, instant: true }, yard);
      placeBuildingNearTeam(sim, 0, 'radar', { free: true, instant: true }, yard);
      placeBuildingNearTeam(sim, 0, 'tech', { free: true, instant: true }, yard);
      placeBuildingNearTeam(sim, 0, 'obelisk', { free: true, instant: true }, yard);
      placeBuildingNearTeam(sim, 0, 'turret', { free: true, instant: true }, yard);
      sim.spawnUnit(0, 'tank', yard.x + 10, yard.z, 0);
      sim.spawnUnit(0, 'rocket', yard.x + 8, yard.z + 6, 0);
    }
    return sim;
  };
  const simA = mkSim();
  const simB = mkSim();
  const wsA = getWaveSurvival(simA);
  const wsB = getWaveSurvival(simB);

  const checkpoints = [600, 3600, 12000];
  let prevTick = 0;
  for (const targetTick of checkpoints) {
    stepTicks(simA, targetTick - prevTick);
    stepTicks(simB, targetTick - prevTick);
    prevTick = targetTick;

    assert.equal(simA.tick, targetTick);
    assert.equal(simB.tick, targetTick);
    assert.equal(checkpointHash(simA), checkpointHash(simB), `hash match at tick ${targetTick}`);
    assert.equal(wsA.rng.state, wsB.rng.state, `wave RNG match at tick ${targetTick}`);
    assert.deepEqual(wsA.getSnapshot(), wsB.getSnapshot(), `wave snapshot match at tick ${targetTick}`);
  }

  // Confirm multiple waves actually ran by tick 12000 (600s)
  const snap12k = wsA.getSnapshot();
  assert.ok(snap12k.wave >= 2, `expected wave >= 2 by tick 12000, got ${snap12k.wave}`);
  assert.ok(snap12k.ledger.survivalTimeSec > 500, 'survival time accumulated');
});

// =========================================================================
// 2. Budget & Lull Interval Math
// =========================================================================

test('quadratic wave budget B(w) and lull interval T_gap(w) match Siege Protocol formulas', () => {
  // Standard 1P: B(w) = 1000 * (1 + 0.30w + 0.045w^2)
  assert.equal(WaveSurvivalSystem.computeWaveBudget(1, 'standard', 1), 1345);
  assert.equal(WaveSurvivalSystem.computeWaveBudget(5, 'standard', 1), Math.round(1000 * (1 + 1.5 + 0.045 * 25)));
  assert.equal(WaveSurvivalSystem.computeWaveBudget(10, 'standard', 1), 8500);
  assert.equal(WaveSurvivalSystem.computeWaveBudget(20, 'standard', 1), 25000);

  // Co-op multipliers: 1.0x, 1.75x, 2.45x, 3.1x
  assert.equal(WaveSurvivalSystem.computeWaveBudget(10, 'standard', 2), Math.round(8500 * 1.75));
  assert.equal(WaveSurvivalSystem.computeWaveBudget(10, 'standard', 3), Math.round(8500 * 2.45));
  assert.equal(WaveSurvivalSystem.computeWaveBudget(10, 'standard', 4), Math.round(8500 * 3.1));

  // Difficulty escalation
  assert.ok(
    WaveSurvivalSystem.computeWaveBudget(5, 'nightmare', 1) > WaveSurvivalSystem.computeWaveBudget(5, 'brutal', 1)
  );
  assert.ok(WaveSurvivalSystem.computeWaveBudget(5, 'brutal', 1) > WaveSurvivalSystem.computeWaveBudget(5, 'hard', 1));
  assert.ok(
    WaveSurvivalSystem.computeWaveBudget(5, 'hard', 1) > WaveSurvivalSystem.computeWaveBudget(5, 'standard', 1)
  );

  // Lull interval: T_gap(w) = max(30, 95 - 3.5w)
  assert.equal(WaveSurvivalSystem.computeLullDuration(1), 91.5);
  assert.equal(WaveSurvivalSystem.computeLullDuration(10), 60);
  assert.equal(WaveSurvivalSystem.computeLullDuration(18), 32);
  assert.equal(WaveSurvivalSystem.computeLullDuration(19), 30);
  assert.equal(WaveSurvivalSystem.computeLullDuration(30), 30);
});

// =========================================================================
// 3. 5-Phase Progression, Boss Leviathans & 5-Faction Rotation
// =========================================================================

test('a solo Standard boss wave can always afford armed escorts for the unarmed flagship', () => {
  const sim = makeSiegeSim({ siegeConfig: { difficulty: 'standard', variant: 'endless', graceSec: 0 } });
  const ws = getWaveSurvival(sim);
  ws._beginTelegraph(10);
  assert.ok(ws.plannedComposition.some((item) => item.unitType === 'leviathan'));
  assert.ok(ws.plannedComposition.some((item) => UNITS[item.unitType]?.weapon));
});

test('5-phase progression unlocks units progressively, spawns Leviathan bosses on Wave 10/15/20, and rotates all 5 factions', () => {
  const sim = makeSiegeSim({
    mapId: 'quadrant_megaplex',
    seed: 9191,
    siegeConfig: { variant: 'endless', difficulty: 'brutal', graceSec: 0 },
  });
  const ws = getWaveSurvival(sim);
  const seenFactions = new Set<string>();
  const phaseUnitPools = new Map<number, Set<string>>();

  for (let w = 1; w <= 20; w++) {
    ws._beginTelegraph(w);
    const snap = ws.getSnapshot();
    seenFactions.add(snap.waveFaction);
    assert.ok(FACTIONS[snap.waveFaction as keyof typeof FACTIONS], `valid faction ${snap.waveFaction}`);

    const phaseSpec = WaveSurvivalSystem.getPhaseForWave(w);
    if (!phaseUnitPools.has(phaseSpec.phase)) phaseUnitPools.set(phaseSpec.phase, new Set());
    const allowed = new Set([...phaseSpec.units, 'engineer', 'leviathan']);
    for (const item of ws.plannedComposition) {
      assert.ok(UNITS[item.unitType as keyof typeof UNITS], `unit ${item.unitType} exists in UNITS`);
      assert.ok(allowed.has(item.unitType), `wave ${w} unit ${item.unitType} allowed in phase ${phaseSpec.phase}`);
      phaseUnitPools.get(phaseSpec.phase)?.add(item.unitType);
    }

    const expectedBoss = w === 10 || w === 15 || w === 20;
    assert.equal(snap.isBossWave, expectedBoss, `wave ${w} boss flag`);
    const leviCount = ws.plannedComposition
      .filter((c) => c.unitType === 'leviathan')
      .reduce((acc, c) => acc + c.count, 0);
    if (expectedBoss) {
      assert.ok(leviCount >= 1, `wave ${w} spawns at least 1 leviathan boss`);
      assert.equal(snap.threatClass, 'boss');
      if (w >= 20) assert.ok(leviCount >= 2, `wave ${w} spawns multi-leviathan spearhead`);
    }

    if (w >= 16) {
      assert.ok(snap.activePortals.length >= 3, `phase 5 wave ${w} uses 3+ vectors when available`);
      const hasVetOrElite = ws.plannedComposition.some((c) => (c.veterancy || 0) >= 1);
      assert.ok(hasVetOrElite, `phase 5 wave ${w} includes Veteran/Elite units`);
    }
  }

  assert.equal(seenFactions.size, 5, 'rotates across all 5 factions');
  assert.equal(phaseUnitPools.size, 5, 'exercises all 5 phases');
});

// =========================================================================
// 4. Four/Five-Phase Cycle, Sub-waves, Intel Preview & Overlap Pressure
// =========================================================================

test('cycle steps grace -> telegraph -> staggered spawning -> active -> lull with intel preview gating and overlap timeout', () => {
  const sim = makeSiegeSim({
    mapId: 'quadrant_megaplex',
    seed: 555,
    siegeConfig: { variant: 'holdout_15', difficulty: 'standard', graceSec: 2 },
  });
  const ws = getWaveSurvival(sim);

  assert.equal(ws.phase, 'grace');
  assert.equal(ws.wave, 0);
  assert.equal(ws.getSnapshot().compositionPreview, null);

  // Advance past 2s grace -> enters 30s telegraph for Wave 1
  stepTicks(sim, 40);
  assert.equal(ws.phase, 'telegraph');
  assert.equal(ws.wave, 1);

  // Without radar / overwatch_spire / orbital pass -> compositionPreview is null
  assert.equal(ws.getSnapshot().compositionPreview, null);

  // With online radar -> compositionPreview is revealed
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  assert.ok(placeBuildingNearTeam(sim, 0, 'power', { free: true, instant: true }, yard));
  assert.ok(placeBuildingNearTeam(sim, 0, 'droidbay', { free: true, instant: true }, yard));
  const radar = placeBuildingNearTeam(sim, 0, 'radar', { free: true, instant: true }, yard);
  assert.ok(radar);
  const preview = ws.getSnapshot().compositionPreview;
  assert.ok(Array.isArray(preview) && preview.length > 0, 'radar unlocks full composition preview');

  // Remove radar -> null again; activate Starshield orbital pass -> revealed again
  radar.poweredOff = true;
  assert.equal(ws.getSnapshot().compositionPreview, null);
  sim.orbitalSats[0].active = true;
  assert.ok((ws.getSnapshot().compositionPreview?.length ?? 0) > 0, 'Starshield pass unlocks composition preview');
  sim.orbitalSats[0].active = false;

  // Capture overwatch_spire -> revealed again
  if (sim.worldMechanics?.techLandmarks?.length) {
    sim.worldMechanics.techLandmarks[0] = {
      ...sim.worldMechanics.techLandmarks[0],
      type: 'overwatch_spire',
      owner: 0,
    };
    assert.ok((ws.getSnapshot().compositionPreview?.length ?? 0) > 0, 'overwatch_spire unlocks composition preview');
  }

  // Advance through 30s telegraph into spawning
  stepTicks(sim, 30 * 20);
  assert.equal(ws.phase, 'spawning');
  assert.ok(ws.subWaves.length >= 2 && ws.subWaves.length <= 3, '2-3 staggered sub-waves');
  const firstBatchCount = ws.waveUnits.size;
  assert.ok(firstBatchCount > 0, 'sub-wave 0 dispatched immediately');
  assert.ok(firstBatchCount < ws.totalWaveHostiles, 'not all units spawn in tick 1 (staggered)');

  // Step through spawning span (max 25s) -> transitions to active with all wave hostiles spawned
  stepTicks(sim, Math.ceil(ws.phaseDuration * 20) + 1);
  assert.equal(ws.phase, 'active');
  assert.equal(ws.waveUnits.size, ws.totalWaveHostiles, 'all staggered sub-waves dispatched');

  // Clearing wave early grants earlyClearBonus and enters lull
  killDirectorUnits(sim);
  stepTicks(sim, 1);
  assert.equal(ws.phase, 'lull');
  assert.equal(ws.wavesCleared, 1);
  assert.ok(ws.ledger.earlyClearBonus > 0, 'early clear bonus awarded');
  assert.equal(ws.phaseDuration, WaveSurvivalSystem.computeLullDuration(1));

  // Verify overlap timeout: advance into Wave 2 active and keep 1 straggler alive past overlap timeout
  stepTicks(sim, Math.ceil(ws.phaseTimeLeft * 20) + 30 * 20 + Math.ceil(26 * 20));
  assert.equal(ws.wave, 2);
  assert.equal(ws.phase, 'active');
  assert.ok(ws.waveUnits.size > 0);
  const stragglerId = ws.waveUnits.keys().next().value;
  assert.ok(stragglerId !== undefined);
  const straggler = sim.unitById.get(stragglerId);
  assert.ok(straggler);
  // Responding guards can give this unit enough combat XP for a promotion.
  // Keep the fixture at max rank so a stat refresh cannot reset its test HP.
  straggler.vetRank = VETERANCY[VETERANCY.length - 1].rank;
  straggler.hp = 99999;
  straggler.maxHp = 99999;
  straggler.stance = 'hold';
  straggler.state = 'IDLE';
  straggler.moveGoal = null;
  straggler.path = [];
  const preBonus = ws.ledger.earlyClearBonus;
  stepTicks(sim, Math.ceil(ws.phaseTimeLeft * 20) + 1);
  assert.equal(ws.phase, 'telegraph', 'slow clear triggers next wave telegraph directly');
  assert.equal(ws.wave, 3);
  assert.equal(ws.ledger.earlyClearBonus, preBonus, 'no early clear bonus on overlap timeout');

  // Killing the Wave 2 straggler during Wave 3 telegraph still credits Wave 2 as cleared
  killDirectorUnits(sim);
  stepTicks(sim, 1);
  assert.equal(ws.wavesCleared, 2);
});

// =========================================================================
// 5. Portal Resolution & Skirmish Fallback + Wave Directives
// =========================================================================

test('consumes explicit map breachPortals or falls back to unused skirmish spawns and rim portals', () => {
  // 5a. Explicit breachPortals
  const explicitMap = generateMap('rustbasin', 111);
  (
    explicitMap as unknown as { breachPortals?: Array<{ id: string; name: string; tx: number; tz: number }> }
  ).breachPortals = [
    { id: 'bp_north', name: 'North Gate', tx: 72, tz: 12 },
    { id: 'bp_east', name: 'East Gate', tx: 132, tz: 72 },
  ];
  const simExp = makeSiegeSim({ map: explicitMap, seed: 111 });
  assert.deepEqual(
    getWaveSurvival(simExp)
      .getPortals()
      .map((p) => p.id),
    ['bp_north', 'bp_east']
  );

  // 5b. Standard skirmish map fallback -> unused spawns
  const skirmishMap = generateMap('quadrant_megaplex', 222);
  const simFallback = makeSiegeSim({ map: skirmishMap, seed: 222 });
  const portals = getWaveSurvival(simFallback).getPortals();
  assert.equal(portals.length, skirmishMap.spawns.length - 1, 'uses all unused spawns as portals');
  for (let i = 0; i < portals.length; i++) {
    assert.equal(portals[i].tx, skirmishMap.spawns[i + 1].tx);
    assert.equal(portals[i].tz, skirmishMap.spawns[i + 1].tz);
  }

  // 5c. Full co-op lobby occupying all spawns -> rim fallback portals
  const simFullCoop = makeSiegeSim({
    mapId: 'rustbasin',
    seed: 333,
    slots: [
      { isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
      { isHuman: true, faction: 'glassbone', allianceTeam: 1 },
      { isHuman: false, isWaveDirector: true, faction: 'chitin', allianceTeam: 99 },
    ],
  });
  assert.ok(getWaveSurvival(simFullCoop).getPortals().length >= 2, 'rim fallback creates portals when all spawns used');
});

test('wave directives route engineers to broken bridges/landmarks, gunships/skimmers to flanks, and unstick stragglers', () => {
  const sim = makeSiegeSim({
    mapId: 'bridgehead',
    seed: 707,
    siegeConfig: { variant: 'endless', difficulty: 'standard', graceSec: 1 },
  });
  const ws = getWaveSurvival(sim);
  const wm = getWorldMechanics(sim);

  // Ensure a broken bridge & neutral landmark exist
  const bridge = wm.bridges[0];
  if (bridge) {
    wm.destroyBridge(bridge.id);
  }
  const landmark = wm.techLandmarks[0];
  if (landmark) {
    landmark.owner = -1;
  }

  const portal = ws.getPortals()[0];
  const px = portal.x ?? 0;
  const pz = portal.z ?? 0;

  // Spawn wave Sapper engineer -> routed to destroyed bridge kiosk (or neutral landmark)
  const eng = sim.spawnUnit(1, 'engineer', px, pz, 0);
  assert.ok(eng);
  ws.waveUnits.set(eng.id, 1);
  ws.unitProgress.set(eng.id, { x: eng.x, z: eng.z, stallSec: 0, flankSide: 1 });
  ws._assignUnitDirective(eng, 1, true);
  assert.ok(eng.moveGoal, 'engineer received move goal');
  if (bridge) {
    const bx = bridge.kioskX ?? bridge.x;
    const bz = bridge.kioskZ ?? bridge.z;
    assert.ok(Math.hypot(eng.moveGoal.x - bx, eng.moveGoal.z - bz) < 4.0, 'engineer targets destroyed bridge');
  } else if (landmark) {
    assert.ok(Math.hypot(eng.moveGoal.x - landmark.x, eng.moveGoal.z - landmark.z) < 4.0);
  }

  // Spawn gunship -> receives flank waypoint before target
  const gunship = sim.spawnUnit(1, 'gunship', px, pz, 0);
  assert.ok(gunship);
  ws.waveUnits.set(gunship.id, 1);
  ws.unitProgress.set(gunship.id, { x: gunship.x, z: gunship.z, stallSec: 0, flankSide: 1 });
  ws._assignUnitDirective(gunship, 1, true);
  assert.equal(gunship.state, 'ATTACK_MOVE');
  assert.ok(gunship.waypoints.length >= 1, 'gunship queued flank + economy target');

  // Spawn ground tank -> receives worldGraph attack-move route & stuck retargeting resets IDLE/stuckTimer
  const tank = sim.spawnUnit(1, 'tank', px, pz, 0);
  assert.ok(tank);
  ws.waveUnits.set(tank.id, 1);
  ws.unitProgress.set(tank.id, { x: tank.x, z: tank.z, stallSec: 0, flankSide: -1 });
  ws._assignUnitDirective(tank, -1, true);
  assert.equal(tank.state, 'ATTACK_MOVE');
  assert.ok(tank.moveGoal, 'tank has moveGoal');

  // Simulate stuck straggler -> director retargeting resets stuckTimer and reassigns order
  tank.state = 'IDLE';
  tank.stuckTimer = 6.0;
  tank.moveGoal = null;
  ws.directorTickAccum = 1.0;
  ws._updateDirectorUnitAI(0.05);
  assert.equal(tank.stuckTimer, 0, 'stuckTimer reset after retargeting');
  assert.equal(tank.state, 'ATTACK_MOVE', 'straggler reassigned to ATTACK_MOVE');
  assert.ok(tank.moveGoal, 'straggler given new moveGoal');
});

// =========================================================================
// 6. Score Ledger & Salvage/Kill Crediting
// =========================================================================

test('score ledger credits kills, Leviathan boss kills, wreckage reclamation, peak income, and total score', () => {
  const sim = makeSiegeSim({
    mapId: 'rustbasin',
    seed: 808,
    siegeConfig: { variant: 'endless', difficulty: 'standard', graceSec: 1 },
  });
  const ws = getWaveSurvival(sim);

  // Spawn a wave droid and a wave leviathan, damage & kill them via team 0
  const droid = sim.spawnUnit(1, 'droid', 50, 50, 0);
  const boss = sim.spawnUnit(1, 'leviathan', 54, 54, 0);
  assert.ok(droid && boss);
  ws.waveUnits.set(droid.id, 1);
  ws.waveUnits.set(boss.id, 1);

  sim.damageUnit(droid, 5000, { team: 0, kind: 'unit' });
  sim.damageUnit(boss, boss.maxHp * 2, { team: 0, kind: 'unit' });
  sim._cleanupDead();

  // Credit wreckage reclamation & simulate 6 seconds of income sampling
  sim.stats[0].earned += 600;
  ws.onWreckageReclaimed(0, 45);
  stepTicks(sim, 120);

  const snap = ws.getSnapshot();
  const ledger = snap.ledger as unknown as Record<string, unknown>;
  assert.equal(snap.ledger.kills, 2);
  assert.equal(ledger.unitsDestroyed, 2);
  assert.equal(snap.ledger.bossesDestroyed, 1);
  assert.equal(snap.ledger.wreckageReclaimed, 45);
  assert.ok(Number(ledger.peakIncomePerMin) > 0, 'tracks peak income per minute');
  assert.equal(snap.ledger.perTeam[0].kills, 2);
  assert.equal(snap.ledger.perTeam[0].bossesKilled, 1);
  assert.equal(snap.ledger.perTeam[0].wreckageReclaimed, 45);
  assert.ok(snap.ledger.perTeam[0].damageDealt >= Math.round((droid.maxHp + boss.maxHp) * 0.99));
  assert.ok(snap.score > 0 && snap.score === snap.ledger.totalScore);
});

// =========================================================================
// 7. Save/Load, Replay Keyframe, NetSync Full + Delta & Skirmish Parity
// =========================================================================

test('save/load, Replay v2 keyframe, and NetSync full + delta snapshots preserve WaveSurvivalSystem bit-for-bit', () => {
  const host = makeSiegeSim({
    mapId: 'quadrant_megaplex',
    seed: 6060,
    siegeConfig: { variant: 'holdout_20', difficulty: 'brutal', graceSec: 1 },
  });
  const hostWs = getWaveSurvival(host);

  // Step through grace (1s) + telegraph (30s) + half of spawning (~8s)
  stepTicks(host, 39 * 20);
  assert.equal(hostWs.phase, 'spawning');
  assert.ok(hostWs.waveUnits.size > 0);

  // 7a. Save & restore parity
  const saved = deepClone(host.serializeState());
  const restored = new Simulation(asSimMap(generateMap('quadrant_megaplex', 6060)), { enableAI: false, seed: 6060 });
  assert.equal(restored.restoreState(saved), true);
  const restoredWs = getWaveSurvival(restored);
  assert.deepEqual(restoredWs.getSnapshot(), hostWs.getSnapshot());

  // 7b. Keyframe capture & restore parity
  const kf = host.captureKeyframe();
  stepTicks(host, 240);
  stepTicks(restored, 240);
  assert.equal(checkpointHash(restored), checkpointHash(host));
  assert.deepEqual(restoredWs.getSnapshot(), hostWs.getSnapshot());

  const kfRestored = new Simulation(asSimMap(generateMap('quadrant_megaplex', 6060)), { enableAI: false, seed: 6060 });
  kfRestored.restoreKeyframe(kf);
  stepTicks(kfRestored, 240);
  assert.equal(checkpointHash(kfRestored), checkpointHash(host));
  assert.deepEqual(getWaveSurvival(kfRestored).getSnapshot(), hostWs.getSnapshot());

  // 7c. NetSync full + delta parity
  const guest = new Simulation(asSimMap(generateMap('quadrant_megaplex', 6060)), {
    enableAI: false,
    seed: 6060,
    isNetClient: true,
  });
  const { deltaSnap } = syncGuestFullAndDelta(host, guest, () => {
    const guestWs = getWaveSurvival(guest);
    assert.deepEqual(guestWs.getSnapshot().wave, hostWs.getSnapshot().wave);
    assert.deepEqual(guestWs.getSnapshot().phase, hostWs.getSnapshot().phase);
    stepTicks(host, 10);
  });
  assert.ok(
    (deltaSnap as unknown as Record<string, unknown>).waveSurvival,
    'dirty waveSurvival packed in delta snapshot'
  );
  assert.equal(
    getWaveSurvival(guest).getSnapshot().ledger.survivalTimeSec,
    hostWs.getSnapshot().ledger.survivalTimeSec
  );

  // 7d. Skirmish parity: waveSurvival remains null
  const skirmish = new Simulation(asSimMap(generateMap('rustbasin', 1234)), { enableAI: false, seed: 1234 });
  assert.equal(skirmish.waveSurvival, null);
  stepTicks(skirmish, 40);
  assert.equal(skirmish.waveSurvival, null);
});
