import { test } from 'vitest';
import assert from 'node:assert/strict';
import { TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { SIM_DT } from '../src/game/config.js';
import { CRYSTAL_STARFIRE } from '../src/game/crystalSim.js';
import { NEUTRAL_TEAM } from '../src/game/cacheVaultSystem.js';
import { generateMap } from '../src/game/mapGen.js';
import { computeSimCheckpointHash } from '../src/game/replayManager.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { Simulation } from '../src/game/simulation.js';

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function makeSiegeSim(opts = {}) {
  const seed = opts.seed ?? 2026;
  const map = opts.map || generateMap(opts.mapId || 'quadrant_megaplex', seed);
  return new Simulation(map, {
    enableAI: opts.enableAI ?? false,
    seed,
    gameMode: 'siege_protocol',
    siegeConfig: {
      variant: 'endless',
      difficulty: 'standard',
      defeatRule: 'essential',
      graceSec: 1,
      ...(opts.siegeConfig || {}),
    },
    ...(opts.slots ? { slots: opts.slots } : {}),
    ...(opts.mutators ? { mutators: opts.mutators } : {}),
  });
}

function stepTicks(sim, ticks) {
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
  }
}

function killDirectorUnits(sim) {
  for (const u of sim.units) {
    if (u && sim.teams[u.team]?.isWaveDirector && u.hp > 0) {
      sim.damageUnit(u, u.hp + 9999, { team: 0, kind: 'building' });
    }
  }
  sim._cleanupDead();
}

function advanceWaveToClear(sim, ws, maxWavesStep = 1) {
  for (let n = 0; n < maxWavesStep; n++) {
    // Advance until spawning completes and active phase begins
    let guard = 0;
    while (ws.phase !== 'active' && guard++ < 4000) {
      stepTicks(sim, 10);
    }
    assert.equal(ws.phase, 'active', 'reached active phase');
    killDirectorUnits(sim);
    stepTicks(sim, 2);
  }
}

// =========================================================================
// 1. Deterministic Event Scheduler (every 2-3 waves)
// =========================================================================

test('event scheduler triggers curated events deterministically every 2-3 waves across identical seeds', () => {
  const mkSim = () =>
    makeSiegeSim({
      mapId: 'quadrant_megaplex',
      seed: 4401,
      siegeConfig: { variant: 'endless', difficulty: 'standard', graceSec: 1 },
    });

  const simA = mkSim();
  const simB = mkSim();

  // Clear 6 waves cleanly on both sims
  advanceWaveToClear(simA, simA.waveSurvival, 6);
  advanceWaveToClear(simB, simB.waveSurvival, 6);

  assert.equal(computeSimCheckpointHash(simA), computeSimCheckpointHash(simB));
  assert.deepEqual(simA.waveSurvival.eventHistory, simB.waveSurvival.eventHistory);
  assert.deepEqual(simA.waveSurvival.getSnapshot(), simB.waveSurvival.getSnapshot());

  const history = simA.waveSurvival.eventHistory;
  assert.ok(history.length >= 2, `expected at least 2 scheduled events in 6 waves, got ${history.length}`);
  assert.ok(history[0].wave >= 2 && history[0].wave <= 3, `first event fires on wave 2 or 3, got ${history[0].wave}`);
  for (let i = 1; i < history.length; i++) {
    const gap = history[i].wave - history[i - 1].wave;
    assert.ok(gap >= 2 && gap <= 3, `event gap must be 2-3 waves, got ${gap}`);
  }
});

// =========================================================================
// 2. Lobby Mutator Overrides (disasters: 'off', caches: 'off', relics: false)
// =========================================================================

test('event scheduler and world systems respect disasters: off, caches: off, and relics: false mutators', () => {
  // 2a. disasters: 'off' suppresses all disaster events while allowing supply/vault events
  const simNoDisasters = makeSiegeSim({
    mapId: 'rustbasin',
    seed: 5150,
    mutators: { disasters: 'off', caches: 'standard', relics: true },
  });
  assert.equal(simNoDisasters.waveSurvival.triggerWaveEvent('orbital_crash'), false);
  assert.equal(simNoDisasters.waveSurvival.triggerWaveEvent('ion_storm'), false);
  assert.equal(simNoDisasters.waveSurvival.triggerWaveEvent('acid_surge'), false);
  advanceWaveToClear(simNoDisasters, simNoDisasters.waveSurvival, 5);
  assert.equal(simNoDisasters.disasters.activeDisaster, null);
  assert.equal(simNoDisasters.disasters.history.length, 0);
  assert.ok(
    simNoDisasters.waveSurvival.eventHistory.every(
      (e) => e.type === 'orbital_supply_drop' || e.type === 'guarded_vault'
    ),
    'only cache/vault events run when disasters are off'
  );

  // 2b. caches: 'off' suppresses drop-pods, guarded vaults, and orbital_crash alloy caches
  const simNoCaches = makeSiegeSim({
    mapId: 'rustbasin',
    seed: 5151,
    mutators: { disasters: 'standard', caches: 'off', relics: true },
  });
  assert.equal(simNoCaches.caches.caches.length, 0);
  assert.equal(simNoCaches.caches.vaults.length, 0);
  assert.equal(simNoCaches.waveSurvival.triggerWaveEvent('orbital_supply_drop'), false);
  assert.equal(simNoCaches.waveSurvival.triggerWaveEvent('guarded_vault'), false);
  assert.equal(simNoCaches.waveSurvival.triggerWaveEvent('orbital_crash'), true);
  // Step orbital_crash through warning + impact -> zero alloy caches spawned
  for (let i = 0; i < 400; i++) simNoCaches.disasters.update(0.05);
  assert.equal(simNoCaches.caches.caches.length, 0, 'orbital_crash respects caches: off');

  // 2c. relics: false suppresses initial cores, bonus crash relic, and vault relic rewards
  const simNoRelics = makeSiegeSim({
    mapId: 'rustbasin',
    seed: 5152,
    mutators: { disasters: 'standard', caches: 'standard', relics: false },
  });
  assert.equal(simNoRelics.relics.relics.length, 0);
  simNoRelics.alertPings.length = 0;
  assert.equal(simNoRelics.waveSurvival.triggerWaveEvent('orbital_crash'), true);
  for (let i = 0; i < 400; i++) simNoRelics.disasters.update(0.05);
  assert.equal(simNoRelics.relics.relics.length, 0, 'orbital_crash does not spawn relic when relics: false');
  assert.equal(
    simNoRelics.alertPings.some((p) => p.kind === 'relic'),
    false,
    'no relic alert ping emitted when relics: false'
  );

  // 2d. All disabled -> zero scheduled events run across 5 waves
  const simAllOff = makeSiegeSim({
    mapId: 'rustbasin',
    seed: 5153,
    mutators: { disasters: 'off', caches: 'off', relics: false },
  });
  advanceWaveToClear(simAllOff, simAllOff.waveSurvival, 5);
  assert.equal(simAllOff.waveSurvival.eventHistory.length, 0);
  assert.equal(simAllOff.disasters.activeDisaster, null);
  assert.equal(simAllOff.caches.caches.length, 0);
  assert.equal(simAllOff.relics.relics.length, 0);
});

// =========================================================================
// 3. Wave-Synced Disasters, Suppression of Skirmish Timer & Yard-Safe Orbital Crash
// =========================================================================

test('siege_protocol suppresses random skirmish disaster timers and drops orbital_crash safely in Mid-Ring/Outer Rim away from Yards', () => {
  // Even with disasters: 'chaos', DisasterSystem never fires random unscheduled disasters in siege_protocol
  const sim = makeSiegeSim({
    mapId: 'quadrant_megaplex',
    seed: 6201,
    mutators: { disasters: 'chaos', caches: 'standard', relics: true },
  });
  assert.equal(Number.isFinite(sim.disasters.nextDisasterTimer), false);
  for (let i = 0; i < 600; i++) {
    sim.disasters.update(1.0);
  }
  assert.equal(sim.disasters.activeDisaster, null, 'skirmish auto-disaster timer suppressed in siege_protocol');
  assert.equal(sim.disasters.history.length, 0);

  // Trigger wave-synced orbital_crash on both edge-yard map AND center-yard citadel layout
  const testOrbitalSafety = (simInstance, label) => {
    const yards = simInstance.buildings.filter((b) => b.type === 'yard' && !simInstance.teams[b.team]?.isWaveDirector);
    assert.ok(yards.length >= 1, `${label}: has defender yard`);
    const relicsBefore = simInstance.relics.relics.length;
    const cachesBefore = simInstance.caches.caches.length;

    assert.equal(simInstance.waveSurvival.triggerWaveEvent('orbital_crash'), true);
    assert.equal(simInstance.waveSurvival.activeEvent, 'orbital_crash');
    assert.equal(simInstance.disasters.activeDisaster?.type, 'orbital_crash');
    assert.equal(simInstance.isCinematicLocked(), false, 'wave-synced disaster does not hard-lock co-op controls');

    const crash = simInstance.disasters.activeDisaster;
    for (const y of yards) {
      const tileDist = Math.hypot((crash.wx - y.x) / TILE_SIZE, (crash.wz - y.z) / TILE_SIZE);
      assert.ok(tileDist >= 22, `${label}: orbital_crash target ${tileDist.toFixed(1)}T from Yard >= 22T`);
    }

    // Advance until impact completes
    while (simInstance.disasters.activeDisaster) {
      stepTicks(simInstance, 5);
    }
    assert.equal(simInstance.waveSurvival.activeEvent, null, 'activeEvent clears once disaster finishes');
    assert.ok(simInstance.disasters.crashedHulks.length >= 1, `${label}: crashed hulk spawned`);
    assert.ok(simInstance.caches.caches.length > cachesBefore, `${label}: Alloy Caches spawned`);
    assert.equal(simInstance.relics.relics.length, relicsBefore + 1, `${label}: bonus Singularity Core spawned`);

    let starfireCount = 0;
    for (let i = 0; i < simInstance.crystalSim.variant.length; i++) {
      if (simInstance.crystalSim.variant[i] === CRYSTAL_STARFIRE && simInstance.crystalSim.amount[i] > 0) {
        starfireCount++;
      }
    }
    assert.ok(starfireCount > 0, `${label}: Starfire ring seeded`);
  };

  testOrbitalSafety(sim, 'edge-yard');

  // Center-citadel layout (move defender yard to map center to simulate concentric Citadel)
  const centerSim = makeSiegeSim({ mapId: 'rustbasin', seed: 6202 });
  const cYard = centerSim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  cYard.x = WORLD_SIZE * 0.5;
  cYard.z = WORLD_SIZE * 0.5;
  cYard.tx = Math.floor(cYard.x / TILE_SIZE);
  cYard.tz = Math.floor(cYard.z / TILE_SIZE);
  testOrbitalSafety(centerSim, 'center-citadel');

  // Targeted ion_storm & acid_surge beats
  assert.equal(sim.waveSurvival.triggerWaveEvent('ion_storm'), true);
  assert.equal(sim.disasters.ionStormActive, true);
  assert.equal(sim.waveSurvival.activeEvent, 'ion_storm');

  assert.equal(sim.waveSurvival.triggerWaveEvent('acid_surge'), true);
  assert.equal(sim.disasters.acidSurgeActive, true);
  assert.equal(sim.waveSurvival.activeEvent, 'acid_surge');
});

// =========================================================================
// 4. Lull Orbital Supply Pods & Guarded Corporate Vaults
// =========================================================================

test('lull supply drops land in Mid-Ring/Outer Rim with alert pings and Guarded Vaults populate & refresh in outer sectors', () => {
  const sim = makeSiegeSim({
    mapId: 'rustbasin',
    seed: 7301,
    siegeConfig: { variant: 'endless', difficulty: 'standard', graceSec: 1 },
  });
  const ws = sim.waveSurvival;
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');

  // Passive skirmish 110s dropTimer must not spawn random pods in siege_protocol
  const initialCaches = sim.caches.caches.length;
  for (let i = 0; i < 130; i++) sim.caches.update(1.0);
  assert.equal(sim.caches.caches.length, initialCaches, 'passive skirmish dropTimer suppressed in siege_protocol');

  // Force a lull supply drop scheduled via WaveSurvivalSystem
  ws.pendingLullEvent = 'orbital_supply_drop';
  ws.wave = 2;
  ws._enterLull(60);
  assert.equal(ws.activeEvent, 'orbital_supply_drop');

  const pods = sim.caches.caches.filter((c) => c.isDropPod);
  assert.equal(pods.length, 1, 'lull supply drop spawned 1 Orbital Supply Pod');
  assert.ok(['alloy_pallet', 'combat_chip', 'nano_kit'].includes(pods[0].kind), `curated pod kind: ${pods[0].kind}`);
  assert.ok(typeof pods[0].ttl === 'number' && pods[0].ttl >= 60, 'supply pod is timed with TTL');
  const podDistTiles = Math.hypot((pods[0].x - yard.x) / TILE_SIZE, (pods[0].z - yard.z) / TILE_SIZE);
  assert.ok(podDistTiles >= 18, `supply pod placed in Mid-Ring/Outer Rim (${podDistTiles.toFixed(1)}T from Yard)`);
  assert.ok(
    sim.alertPings.some((p) => p.kind === 'cache' && /ORBITAL SUPPLY POD/i.test(p.label)),
    'alert ping emitted for lull supply pod'
  );

  // Timed pod expires cleanly if uncollected past TTL
  const expiredId = pods[0].id;
  sim.caches.update(pods[0].ttl + 1);
  assert.equal(
    sim.caches.caches.some((c) => c.id === expiredId),
    false,
    'timed Orbital Supply Pod expires after TTL'
  );

  // Guarded Vault populate & refresh
  // Mark all existing vaults cracked and kill their guards, then trigger guarded_vault
  for (const v of sim.caches.vaults) {
    v.cracked = true;
    v.unlocked = true;
    for (const gid of v.guardIds) {
      sim.caches.damageNeutralEntity(gid, 9999, { team: 0 });
    }
  }
  sim.alertPings.length = 0;
  assert.equal(ws.triggerWaveEvent('guarded_vault'), true);
  assert.equal(ws.activeEvent, 'guarded_vault');
  const refreshedVault = sim.caches.vaults.find((v) => !v.cracked);
  assert.ok(refreshedVault, 'guarded_vault refreshes a cracked outer vault');
  assert.equal(refreshedVault.unlocked, false, 'refreshed vault is locked behind fresh guards');
  const aliveGuards = sim.caches.neutralEntities.filter(
    (e) => e.vaultId === refreshedVault.id && e.hp > 0 && e.team === NEUTRAL_TEAM
  );
  assert.equal(aliveGuards.length, 3, 'refreshed vault spawns 3 NEUTRAL_TEAM (-2) guards');
  assert.ok(
    sim.alertPings.some((p) => p.kind === 'vault'),
    'alert ping emitted for Guarded Corporate Vault'
  );
});

// =========================================================================
// 5. Relic Escalation Loop (3 Graduated Cores + Endless Non-Win)
// =========================================================================

test('siege_protocol spawns 3 Singularity Cores at graduated distances and scales Tier 1-3 buffs without Endless auto-win', () => {
  // 5a. Map without relicSpawns falls back to 3 graduated cores
  const noRelicsMap = generateMap('rustbasin', 8401);
  delete noRelicsMap.relicSpawns;
  const simFallback = makeSiegeSim({ map: noRelicsMap, seed: 8401 });
  assert.equal(simFallback.relics.relics.length, 3, 'spawns exactly 3 Singularity Cores on fallback');

  const yard = simFallback.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const dists = simFallback.relics.relics.map((r) => Math.hypot(r.x - yard.x, r.z - yard.z));
  assert.ok(dists[0] >= 32, 'Core 1 outside Core Citadel');
  assert.ok(dists[0] < dists[1] && dists[1] < dists[2], `graduated Mid-Ring -> Outer Rim distances: ${dists}`);

  // 5b. Map with 5 relicSpawns (orbital_graveyard) clamps to 3 graduated cores
  const sim5 = makeSiegeSim({ mapId: 'orbital_graveyard', seed: 8402 });
  assert.equal(sim5.relics.relics.length, 3, 'clamps to 3 graduated Singularity Cores in Siege Protocol');

  // 5c. Socketing 1 -> 2 -> 3 cores unlocks Tier 1 (+20% yield), Tier 2 (Apex), Tier 3 (+25% def DPS, -40% Catalyst CD)
  for (let i = 0; i < 3; i++) {
    const r = simFallback.relics.relics[i];
    r.socketBuildingId = yard.id;
    r.socketTeam = 0;
  }
  const b3 = simFallback.relics.getTeamBonuses(0);
  assert.equal(b3.tier, 3);
  assert.ok(b3.yieldMult >= 1.2);
  assert.equal(b3.apexProtocol, true);
  assert.equal(b3.defenseDamageMult, 1.25);
  assert.equal(b3.defenseFireRateMult, 1.25);
  assert.equal(b3.catalystCooldownMult, 0.6);

  // Endless mode does not force Ascendance victory
  for (let i = 0; i < 320 * 20; i++) simFallback.step(SIM_DT);
  assert.equal(simFallback.relics.ascendance.active, false);
  assert.equal(simFallback.gameOver, false);
});

// =========================================================================
// 6. Choke & Landmark Counterplay
// =========================================================================

test('wave Sappers repair broken bridges and contest unguarded Tech Landmarks while preserving defender control of chokes/cryo/transformers', () => {
  const sim = makeSiegeSim({
    mapId: 'shattered_causeway',
    seed: 9501,
    siegeConfig: { variant: 'endless', difficulty: 'standard', graceSec: 1 },
  });
  const ws = sim.waveSurvival;
  const wm = sim.worldMechanics;

  // 6a. Wave Sapper repairs demolished bridge via hackBridge
  const bridge = wm.bridges[0];
  assert.ok(bridge);
  assert.equal(wm.destroyBridge(bridge.id), true);
  const sapper1 = sim.spawnUnit(1, 'engineer', bridge.kioskX, bridge.kioskZ, 0);
  ws.waveUnits.set(sapper1.id, 4);
  ws.unitProgress.set(sapper1.id, { x: sapper1.x, z: sapper1.z, stallSec: 0, flankSide: 1 });
  ws._assignUnitDirective(sapper1, 1, true);
  assert.equal(bridge.state, 'holo', 'wave Sapper repairs demolished bridge into holo-bridge');

  // 6b. Wave Sapper contests unguarded neutral Tech Landmark (overwatch_spire / geo_reactor / nano_gantry / skydrop_pad)
  const spire = wm.techLandmarks.find((l) => l.type === 'overwatch_spire');
  assert.ok(spire);
  spire.owner = -1;
  // Reset bridge so landmark takes priority
  bridge.state = 'intact';
  const sapper2 = sim.spawnUnit(1, 'engineer', spire.x, spire.z, 0);
  ws.waveUnits.set(sapper2.id, 4);
  ws.unitProgress.set(sapper2.id, { x: sapper2.x, z: sapper2.z, stallSec: 0, flankSide: -1 });
  ws._assignUnitDirective(sapper2, -1, true);
  assert.equal(spire.owner, 1, 'wave Sapper captures unguarded neutral Tech Landmark');

  // 6c. Defender control preserved on Cryo Leaks (wave Sapper cannot auto-seal, defender Sapper can)
  if (sim.hazards.cryoLeaks.length === 0) {
    sim.hazards.cryoLeaks.push({
      id: 'cryo_test',
      tx: 30,
      tz: 30,
      x: 61,
      y: 0,
      z: 61,
      pumpX: 61,
      pumpZ: 61,
      radius: 6,
      steamRadius: 8,
      sealed: false,
      steamTimer: 0,
    });
  }
  const leak = sim.hazards.cryoLeaks[0];
  leak.sealed = false;
  const waveEngAtLeak = sim.spawnUnit(1, 'engineer', leak.pumpX, leak.pumpZ, 0);
  sim.hazards.update(SIM_DT);
  assert.equal(leak.sealed, false, 'wave Sapper must NOT seal defender Cryo Leak');
  assert.equal(sim.hazards.sealCryoLeak(waveEngAtLeak, leak.id), null);

  const defEngAtLeak = sim.spawnUnit(0, 'engineer', leak.pumpX, leak.pumpZ, 0);
  assert.ok(sim.hazards.sealCryoLeak(defEngAtLeak, leak.id), 'defender Sapper retains control to seal Cryo Leak');
  assert.equal(leak.sealed, true);

  // 6d. Defender control preserved on Collapsible Gantries & Tunnel Portals
  if (wm.collapsibleChokes.length === 0) {
    wm.collapsibleChokes.push({
      id: 'choke_test',
      kind: 'bridge',
      type: 'collapsible_gantry',
      tx: 40,
      tz: 40,
      axis: 'x',
      length: 4,
      x: 81,
      y: 0,
      z: 81,
      hp: 300,
      maxHp: 300,
      debrisHp: 350,
      debrisMaxHp: 350,
      clearTimer: 45,
      state: 'intact',
      tiles: [],
    });
  }
  const choke = wm.collapsibleChokes[0];
  choke.state = 'intact';
  choke.hp = choke.maxHp;
  assert.equal(wm.damageChoke(choke.id, 9999, { team: 1 }), false, 'wave attacker cannot collapse defender choke');
  assert.equal(choke.state, 'intact');
  assert.equal(wm.damageChoke(choke.id, 9999, { team: 0 }), true, 'defender can collapse choke');
  assert.equal(choke.state, 'collapsed');
  assert.equal(wm.damageChoke(choke.id, 9999, { team: 1 }), false, 'wave attacker cannot clear collapsed choke early');
  assert.equal(choke.state, 'collapsed');

  // 6e. Defender control preserved on Street Transformers
  if (sim.hazards.streetTransformers.length === 0) {
    sim.hazards.streetTransformers.push({
      id: 9001,
      tx: 45,
      tz: 45,
      x: 91,
      y: 0,
      z: 91,
      hp: 150,
      maxHp: 150,
      destroyed: false,
      empRadius: 10,
      empDuration: 5,
      empDamage: 40,
      hitFlash: 0,
      arcTimer: 0,
    });
  }
  const xformer = sim.hazards.streetTransformers[0];
  xformer.destroyed = false;
  xformer.hp = xformer.maxHp;
  assert.equal(
    sim.hazards.damageTransformer(xformer.id, 9999, { team: 1 }),
    null,
    'wave attacker cannot detonate defender Street Transformer'
  );
  assert.equal(xformer.destroyed, false);
  const resX = sim.hazards.damageTransformer(xformer.id, 9999, { team: 0 });
  assert.equal(resX?.destroyed, true, 'defender can detonate Street Transformer');
});

// =========================================================================
// 7. Save/Load, Replay Keyframe & NetSync Parity of Scheduled Events
// =========================================================================

test('save/load, Replay v2 keyframe, and NetSync full + delta preserve scheduled wave events and timed drop-pods', () => {
  const host = makeSiegeSim({
    mapId: 'quadrant_megaplex',
    seed: 9601,
    siegeConfig: { variant: 'endless', difficulty: 'hard', graceSec: 1 },
  });

  // Advance to wave 3 so an event has scheduled/fired
  advanceWaveToClear(host, host.waveSurvival, 3);
  host.waveSurvival.pendingLullEvent = 'orbital_supply_drop';
  host.waveSurvival._enterLull(60);
  assert.equal(host.waveSurvival.activeEvent, 'orbital_supply_drop');

  // 7a. Save/Restore parity
  const saved = clone(host.serializeState());
  const restored = new Simulation({ mapId: 'quadrant_megaplex', enableAI: false, seed: 9601 });
  assert.equal(restored.restoreState(saved), true);
  assert.deepEqual(restored.waveSurvival.getSnapshot(), host.waveSurvival.getSnapshot());
  assert.deepEqual(restored.waveSurvival.eventHistory, host.waveSurvival.eventHistory);

  // 7b. Keyframe parity
  const kf = host.captureKeyframe();
  stepTicks(host, 120);
  stepTicks(restored, 120);
  assert.equal(computeSimCheckpointHash(restored), computeSimCheckpointHash(host));

  const kfRestored = new Simulation({ mapId: 'quadrant_megaplex', enableAI: false, seed: 9601 });
  kfRestored.restoreKeyframe(kf);
  stepTicks(kfRestored, 120);
  assert.equal(computeSimCheckpointHash(kfRestored), computeSimCheckpointHash(host));

  // 7c. NetSync full + delta parity
  const guest = new Simulation({ mapId: 'quadrant_megaplex', enableAI: false, seed: 9601, isNetClient: true });
  const fullSnap = clone(host.packNetSnapshot(0));
  fullSnap.netSeq = 1;
  assert.equal(guest.applyNetSnapshot(fullSnap, 0), true);
  assert.equal(guest.waveSurvival.getSnapshot().activeEvent, host.waveSurvival.getSnapshot().activeEvent);
  assert.equal(guest.waveSurvival.getSnapshot().nextEventWave, host.waveSurvival.getSnapshot().nextEventWave);
  assert.deepEqual(guest.waveSurvival.eventHistory, host.waveSurvival.eventHistory);

  host.waveSurvival.triggerWaveEvent('ion_storm');
  const deltaSnap = clone(host.packNetSnapshot(0, fullSnap));
  deltaSnap.netSeq = 2;
  const rebuilt = reconstructFullNetSnapshot(fullSnap, deltaSnap);
  assert.equal(guest.applyNetSnapshot(rebuilt, 0), true);
  assert.equal(guest.waveSurvival.getSnapshot().activeEvent, 'ion_storm');
  assert.equal(guest.disasters.ionStormActive, true);
});
