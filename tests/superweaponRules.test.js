import { test } from 'vitest';
import assert from 'node:assert/strict';
import { MAP_SIZE } from '../src/engine/math.js';
import {
  BASE_ALLOY_STORAGE,
  BASE_STORAGE,
  BUILDINGS,
  RESEARCH,
  SIM_DT,
  STARTING_ALLOY,
  STARTING_CREDITS,
  SUPERWEAPON_RACE_CONFIG,
  getSuperweaponCatalystCapLimit,
  getSuperweaponEconomyMult,
  getSuperweaponTechTimeMult,
  normalizeGameModeId,
  normalizeSuperweaponRaceConfig,
} from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { computeSimCheckpointHash } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';
import { WONDER_ASCENDANCE_DURATION } from '../src/game/strategySystem.js';

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function makeDoomsdaySim(opts = {}) {
  const map = opts.map || generateMap(opts.mapId || 'rustbasin', opts.seed ?? 205);
  return new Simulation(map, {
    enableAI: opts.enableAI ?? false,
    seed: opts.seed ?? 205,
    gameMode: 'superweapon_race',
    superweaponConfig: {
      economyPace: 'fast',
      catalystCap: 2,
      catalystCooldownSec: 45,
      wonderCountdownSec: 150,
      globalTelemetry: true,
      ...(opts.superweaponConfig || {}),
    },
    ...(opts.slots ? { slots: opts.slots } : {}),
    ...(opts.mutators ? { mutators: opts.mutators } : {}),
    ...(opts.localTeam !== undefined ? { localTeam: opts.localTeam } : {}),
    ...(opts.startingCredits !== undefined ? { startingCredits: opts.startingCredits } : {}),
  });
}

function makeSkirmishSim(opts = {}) {
  const map = opts.map || generateMap(opts.mapId || 'rustbasin', opts.seed ?? 205);
  return new Simulation(map, {
    enableAI: opts.enableAI ?? false,
    seed: opts.seed ?? 205,
    gameMode: 'skirmish',
    ...(opts.localTeam !== undefined ? { localTeam: opts.localTeam } : {}),
  });
}

function findFreePlacementSpot(sim, team, type) {
  const def = BUILDINGS[type];
  assert.ok(def, `building def exists for ${type}`);
  const yard = sim.buildings.find((b) => b && b.team === team && b.type === 'yard' && b.hp > 0);
  const anchorTx = yard ? yard.tx : Math.floor(MAP_SIZE / 2);
  const anchorTz = yard ? yard.tz : Math.floor(MAP_SIZE / 2);
  for (let r = 2; r <= 24; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = anchorTx + dx;
        const tz = anchorTz + dz;
        if (sim.canPlaceBuilding(team, type, tx, tz)) {
          return { tx, tz };
        }
      }
    }
  }
  return null;
}

function placeBuildingNearTeam(sim, team, type, options = { free: true, instant: true }) {
  const spot = findFreePlacementSpot(sim, team, type);
  if (spot) {
    return sim.placeBuilding(team, type, spot.tx, spot.tz, options);
  }
  const yard = sim.buildings.find((b) => b && b.team === team && b.type === 'yard' && b.hp > 0);
  const baseTx = yard ? yard.tx : 20;
  const baseTz = yard ? yard.tz : 20;
  for (let r = 4; r <= 30; r++) {
    for (let dz = -r; dz <= r; dz += 2) {
      for (let dx = -r; dx <= r; dx += 2) {
        const b = sim.placeBuilding(team, type, baseTx + dx, baseTz + dz, {
          ignoreInfluence: true,
          ...options,
        });
        if (b) return b;
      }
    }
  }
  return null;
}

function stepSeconds(sim, seconds) {
  const ticks = Math.round(seconds / SIM_DT);
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
  }
}

// =========================================================================
// 1. Mode Contracts & Config Normalization
// =========================================================================

test('SUPERWEAPON_RACE_CONFIG defines defaults, multipliers, and normalizers', () => {
  assert.equal(normalizeGameModeId('superweapon_race'), 'superweapon_race');
  assert.equal(normalizeGameModeId('nomadic_mcv'), 'nomadic_mcv');
  assert.equal(normalizeGameModeId('unknown_mode'), 'skirmish');

  assert.equal(getSuperweaponEconomyMult('fast'), 1.75);
  assert.equal(getSuperweaponEconomyMult('overdrive'), 2.25);
  assert.equal(getSuperweaponTechTimeMult('fast'), 0.6);
  assert.equal(getSuperweaponTechTimeMult('overdrive'), 0.6);
  assert.equal(getSuperweaponCatalystCapLimit(1), 1);
  assert.equal(getSuperweaponCatalystCapLimit(2), 2);
  assert.equal(getSuperweaponCatalystCapLimit('unlimited'), null);

  assert.deepEqual(SUPERWEAPON_RACE_CONFIG.defaults, {
    economyPace: 'fast',
    catalystCap: 2,
    catalystCooldownSec: 45,
    wonderCountdownSec: 150,
    globalTelemetry: true,
  });
  assert.equal(SUPERWEAPON_RACE_CONFIG.strikeWindupSec, 2.5);

  assert.deepEqual(
    normalizeSuperweaponRaceConfig({
      economyPace: 'invalid',
      catalystCap: 99,
      catalystCooldownSec: 2,
      wonderCountdownSec: 999,
      globalTelemetry: false,
    }),
    {
      economyPace: 'fast',
      catalystCap: 2,
      catalystCooldownSec: SUPERWEAPON_RACE_CONFIG.limits.minCatalystCooldownSec,
      wonderCountdownSec: SUPERWEAPON_RACE_CONFIG.limits.maxWonderCountdownSec,
      globalTelemetry: false,
    }
  );

  assert.deepEqual(
    normalizeSuperweaponRaceConfig({
      economyPace: 'overdrive',
      catalystCap: 'unlimited',
      catalystCooldownSec: 60,
      wonderCountdownSec: 120,
      globalTelemetry: true,
    }),
    {
      economyPace: 'overdrive',
      catalystCap: 'unlimited',
      catalystCooldownSec: 60,
      wonderCountdownSec: 120,
      globalTelemetry: true,
    }
  );
});

// =========================================================================
// 2. Arms-Race Economy & Accelerated Tech / Superweapon / Wonder Build Times
// =========================================================================

test('Economy pacing applies 1.75x (fast) and 2.25x (overdrive) starting resources and harvest/salvage yields without changing Skirmish', () => {
  const skirmish = makeSkirmishSim();
  const fast = makeDoomsdaySim({ superweaponConfig: { economyPace: 'fast' } });
  const overdrive = makeDoomsdaySim({ superweaponConfig: { economyPace: 'overdrive' } });

  assert.equal(skirmish.doomsday, null);
  assert.equal(skirmish.teams[0].credits, STARTING_CREDITS);
  assert.equal(skirmish.teams[0].alloy, STARTING_ALLOY);

  assert.equal(fast.teams[0].credits, Math.round(STARTING_CREDITS * 1.75));
  assert.equal(fast.teams[0].alloy, Math.round(STARTING_ALLOY * 1.75));
  assert.ok(fast.teams[0].baseStorage >= Math.round(BASE_STORAGE * 1.75));
  assert.ok(fast.teams[0].baseAlloyStorage >= Math.round(BASE_ALLOY_STORAGE * 1.75));

  assert.equal(overdrive.teams[0].credits, Math.round(STARTING_CREDITS * 2.25));
  assert.equal(overdrive.teams[0].alloy, Math.round(STARTING_ALLOY * 2.25));
  assert.ok(overdrive.teams[0].baseStorage >= Math.round(BASE_STORAGE * 2.25));
  assert.ok(overdrive.teams[0].baseAlloyStorage >= Math.round(BASE_ALLOY_STORAGE * 2.25));

  // Verify harvest & salvage payouts scale by 1.75x / 2.25x
  for (const [sim, mult] of [
    [skirmish, 1.0],
    [fast, 1.75],
    [overdrive, 2.25],
  ]) {
    sim.teams[0].credits = 0;
    sim.teams[0].alloy = 0;
    sim.teams[0].storageCap = 20000;
    sim.teams[0].alloyStorageCap = 20000;

    const ref = sim.buildings.find((b) => b.team === 0 && b.type === 'refinery' && b.hp > 0);
    const harv = sim.units.find((u) => u.team === 0 && u.type === 'harvester');
    assert.ok(ref && harv, 'starting refinery spawns a harvester');
    harv.targetRefineryId = ref.id;
    harv.cargo = 20;
    harv.cargoValue = 200;
    harv.state = 'UNLOADING';
    harv.unloadTimer = harv.unloadTime;
    sim._updateHarvester(harv, SIM_DT);
    assert.equal(sim.teams[0].credits, Math.round(200 * mult));

    const smelter = placeBuildingNearTeam(sim, 0, 'extractor', { free: true, instant: true });
    assert.ok(smelter);
    const salvager = sim.units.find((u) => u.team === 0 && u.isSalvager);
    assert.ok(salvager, 'extractor spawns a salvager');
    salvager.targetSmelterId = smelter.id;
    salvager.cargo = 20;
    salvager.state = 'UNLOAD_SCRAP';
    salvager.unloadTimer = salvager.unloadTime;
    sim._updateSalvager(salvager, SIM_DT);
    assert.equal(sim.teams[0].alloy, Math.round(20 * mult));
  }
});

test('T2/T3 tech, superweapon, Wonder, and T2/T3 research build times are reduced by 40% while Skirmish is unchanged', () => {
  const skirmish = makeSkirmishSim();
  const doomsday = makeDoomsdaySim();

  for (const sim of [skirmish, doomsday]) {
    sim.teams[0].credits = 50000;
    sim.teams[0].alloy = 20000;
    placeBuildingNearTeam(sim, 0, 'power', { free: true, instant: true });
    placeBuildingNearTeam(sim, 0, 'power', { free: true, instant: true });
    placeBuildingNearTeam(sim, 0, 'droidbay', { free: true, instant: true });
    placeBuildingNearTeam(sim, 0, 'factory', { free: true, instant: true });
    placeBuildingNearTeam(sim, 0, 'radar', { free: true, instant: true });
    placeBuildingNearTeam(sim, 0, 'tech', { free: true, instant: true });
  }

  // Tech buildings: radar, launchpad, tech, superweapon, wonder (-40%)
  for (const bType of ['radar', 'launchpad', 'tech', 'superweapon', 'wonder']) {
    assert.equal(skirmish.queueProduction(0, 'building', bType), true);
    const skItem = skirmish.teams[0].queues.building[0];
    assert.equal(skItem.buildTime, BUILDINGS[bType].buildTime);
    skirmish.cancelProduction(0, 'building', 0);

    assert.equal(doomsday.queueProduction(0, 'building', bType), true);
    const ddItem = doomsday.teams[0].queues.building[0];
    assert.ok(Math.abs(ddItem.buildTime - BUILDINGS[bType].buildTime * 0.6) < 1e-6, `${bType} buildTime -40%`);
    doomsday.cancelProduction(0, 'building', 0);
  }

  // Non-tech buildings remain 1.0x
  assert.equal(doomsday.queueProduction(0, 'building', 'turret'), true);
  assert.equal(doomsday.teams[0].queues.building[0].buildTime, BUILDINGS.turret.buildTime);
  doomsday.cancelProduction(0, 'building', 0);

  // T2/T3 research gets -40%, T1 research (upg_rad_shield) stays 1.0x
  assert.equal(doomsday.queueResearch(0, 'upg_voltaic_ammo'), true);
  assert.ok(
    Math.abs(doomsday.teams[0].queues.research[0].buildTime - RESEARCH.upg_voltaic_ammo.buildTime * 0.6) < 1e-6
  );
  assert.equal(doomsday.queueResearch(0, 'upg_rad_shield'), true);
  assert.equal(doomsday.teams[0].queues.research[1].buildTime, RESEARCH.upg_rad_shield.buildTime);
});

// =========================================================================
// 3. Catalyst Strike Cooldown (45s -> 27s with Relic T3), Caps & Saturation Strikes
// =========================================================================

test('catalyst_strike uses 45s base cooldown stacking with Relic T3 (-40%) down to 27s, while Skirmish stays 90s/54s', () => {
  const skirmish = makeSkirmishSim();
  assert.equal(skirmish.getPowerFullCooldown(0, 'catalyst_strike'), 90);

  const doomsday = makeDoomsdaySim({ mutators: { relics: true } });
  assert.equal(doomsday.getPowerFullCooldown(0, 'catalyst_strike'), 45);

  // Socket 3 relics for team 0 -> Relic Tier 3 grants 0.6x catalystCooldownMult => 27s
  const yard0 = doomsday.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard0);
  assert.ok(doomsday.relics && doomsday.relics.relics.length >= 3);
  for (let i = 0; i < 3; i++) {
    doomsday.relics.relics[i].carrierId = null;
    doomsday.relics.relics[i].socketBuildingId = yard0.id;
    doomsday.relics.relics[i].socketTeam = 0;
  }
  const bonuses = doomsday.relics.getTeamBonuses(0);
  assert.equal(bonuses.coreCount, 3);
  assert.equal(bonuses.catalystCooldownMult, 0.6);
  assert.equal(doomsday.getPowerFullCooldown(0, 'catalyst_strike'), 27);
  assert.equal(skirmish.getPowerFullCooldown(0, 'catalyst_strike'), 90);
});

test('catalystCap enforces 1 | 2 | unlimited and independent per-launcher charge timers enable saturation strikes', () => {
  // Cap = 1 blocks queuing/placing a 2nd superweapon
  const simCap1 = makeDoomsdaySim({ superweaponConfig: { catalystCap: 1 } });
  simCap1.teams[0].credits = 50000;
  simCap1.teams[0].alloy = 20000;
  placeBuildingNearTeam(simCap1, 0, 'power', { free: true, instant: true });
  placeBuildingNearTeam(simCap1, 0, 'tech', { free: true, instant: true });
  const sw1 = placeBuildingNearTeam(simCap1, 0, 'superweapon', { free: false, instant: true });
  assert.ok(sw1);
  assert.equal(simCap1.getProductionFailureReason(0, 'building', 'superweapon')?.code, 'BUILDING_CAP');
  const spot2 = findFreePlacementSpot(simCap1, 0, 'superweapon');
  if (spot2) {
    assert.equal(simCap1.getPlacementFailureReason(0, 'superweapon', spot2.tx, spot2.tz), 'BUILDING_CAP');
  }

  // Cap = 2 allows 2 superweapons with independent charge timers, blocks 3rd
  const sim = makeDoomsdaySim({ superweaponConfig: { catalystCap: 2, catalystCooldownSec: 45 } });
  sim.teams[0].credits = 60000;
  sim.teams[0].alloy = 30000;
  for (let i = 0; i < 4; i++) placeBuildingNearTeam(sim, 0, 'power', { free: true, instant: true });
  placeBuildingNearTeam(sim, 0, 'tech', { free: true, instant: true });

  const cannonA = placeBuildingNearTeam(sim, 0, 'superweapon', { free: false, instant: true });
  const cannonB = placeBuildingNearTeam(sim, 0, 'superweapon', { free: false, instant: true });
  assert.ok(cannonA && cannonB);
  assert.equal(sim.getProductionFailureReason(0, 'building', 'superweapon')?.code, 'BUILDING_CAP');

  // Enemy Aegis Dome + superweapon target cluster
  for (let i = 0; i < 4; i++) placeBuildingNearTeam(sim, 1, 'power', { free: true, instant: true });
  placeBuildingNearTeam(sim, 1, 'tech', { free: true, instant: true });
  const enemyDome = placeBuildingNearTeam(sim, 1, 'aegis_dome', { free: true, instant: true });
  const enemyTarget = placeBuildingNearTeam(sim, 1, 'tech', { free: true, instant: true });
  assert.ok(enemyDome && enemyTarget);
  // Move enemyTarget close to enemyDome if needed
  sim.strategy.update(0.1);
  const domeState = sim.strategy.shieldDomes.get(enemyDome.id);
  assert.equal(domeState.shieldHp, 1400);

  // Fire cannonA at enemyDome -> cannonA enters 45s cooldown, cannonB remains READY (0s)
  assert.equal(sim.castPower(0, 'catalyst_strike', enemyDome.x, enemyDome.z), true);
  let state = sim.doomsday.getState(0);
  assert.equal(state.teams[0].readyCannonCount, 1);
  assert.equal(state.teams[0].cannons.filter((c) => c.status === 'charging').length, 1);
  assert.equal(sim.teams[0].powerCooldowns.catalyst_strike, 0);
  assert.equal(state.pendingStrikes.length, 1);

  // Advance 10s? No, fire saturation salvo immediately (with 0.5s stagger) so cannonB also fires!
  stepSeconds(sim, 0.5);
  assert.equal(sim.castPower(0, 'catalyst_strike', enemyDome.x, enemyDome.z), true);
  state = sim.doomsday.getState(0);
  assert.equal(state.teams[0].readyCannonCount, 0);
  assert.equal(sim.teams[0].powerCooldowns.catalyst_strike > 44, true);
  assert.equal(state.pendingStrikes.length, 2);

  // 3rd cast while both cooling must fail
  assert.equal(sim.castPower(0, 'catalyst_strike', enemyDome.x, enemyDome.z), false);

  // Unlimited cap allows 3+ cannons
  const simUnlim = makeDoomsdaySim({ superweaponConfig: { catalystCap: 'unlimited' } });
  for (let i = 0; i < 6; i++) placeBuildingNearTeam(simUnlim, 0, 'power', { free: true, instant: true });
  placeBuildingNearTeam(simUnlim, 0, 'tech', { free: true, instant: true });
  const c1 = placeBuildingNearTeam(simUnlim, 0, 'superweapon', { free: true, instant: true });
  const c2 = placeBuildingNearTeam(simUnlim, 0, 'superweapon', { free: true, instant: true });
  const c3 = placeBuildingNearTeam(simUnlim, 0, 'superweapon', { free: true, instant: true });
  assert.ok(c1 && c2 && c3);
  assert.equal(simUnlim.doomsday.getState(0).teams[0].cannonCount, 3);
  assert.equal(simUnlim.castPower(0, 'catalyst_strike', 140, 140), true);
  assert.equal(simUnlim.castPower(0, 'catalyst_strike', 142, 142), true);
  assert.equal(simUnlim.castPower(0, 'catalyst_strike', 144, 144), true);
  assert.equal(simUnlim.doomsday.getState(0).pendingStrikes.length, 3);
});

// =========================================================================
// 4. 2.5s Pre-Impact Windup, Counterplay & Saturation Overload of Aegis Dome
// =========================================================================

test('2.5s pre-impact windup delays damage for counterplay and multi-strike saturation overloads 1400 HP Aegis Dome', () => {
  const sim = makeDoomsdaySim({ superweaponConfig: { catalystCap: 'unlimited' } });
  for (let i = 0; i < 6; i++) placeBuildingNearTeam(sim, 0, 'power', { free: true, instant: true });
  placeBuildingNearTeam(sim, 0, 'tech', { free: true, instant: true });
  for (let i = 0; i < 4; i++) {
    assert.ok(placeBuildingNearTeam(sim, 0, 'superweapon', { free: true, instant: true }));
  }

  // Place enemy Aegis Dome (1400 barrier HP) + lone nearby Factory outside dome center
  for (let i = 0; i < 4; i++) placeBuildingNearTeam(sim, 1, 'power', { free: true, instant: true });
  placeBuildingNearTeam(sim, 1, 'tech', { free: true, instant: true });
  const dome = placeBuildingNearTeam(sim, 1, 'aegis_dome', { free: true, instant: true });
  assert.ok(dome);
  const domeHpBefore = dome.hp;
  sim.step(SIM_DT);
  assert.equal(sim.strategy.shieldDomes.get(dome.id).shieldHp, 1400);

  // Launch 1 strike right on the dome -> at t=2.0s (during 2.5s windup), zero damage has landed yet
  assert.equal(sim.castPower(0, 'catalyst_strike', dome.x, dome.z), true);
  stepSeconds(sim, 2.0);
  assert.equal(dome.hp, domeHpBefore, 'No damage lands before 2.5s windup completes');
  assert.equal(sim.strategy.shieldDomes.get(dome.id).shieldHp, 1400);

  // Defender triggers Compound Lockdown on the dome during the windup window!
  assert.ok(sim.executeNetCommand(1, 'triggerLockdown', { buildingId: dome.id }));
  assert.equal(sim.strategy.isBuildingLockedDown(dome), true);

  // Finish the remaining 0.55s -> strike #1 impacts, absorbed by 1400 HP dome
  stepSeconds(sim, 0.55);
  const shieldAfterOne = sim.strategy.shieldDomes.get(dome.id).shieldHp;
  assert.ok(shieldAfterOne < 1400, 'First strike drains Aegis Dome barrier');
  assert.equal(dome.hp, domeHpBefore, 'Aegis Dome barrier prevents hull damage until overloaded');

  // Fire 3 saturation strikes together to overload the remaining barrier and punch through
  assert.equal(sim.castPower(0, 'catalyst_strike', dome.x, dome.z), true);
  assert.equal(sim.castPower(0, 'catalyst_strike', dome.x, dome.z), true);
  assert.equal(sim.castPower(0, 'catalyst_strike', dome.x, dome.z), true);
  stepSeconds(sim, 2.6);
  assert.equal(sim.strategy.shieldDomes.get(dome.id).shieldHp, 0, 'Saturation strikes overload Aegis Dome to 0 HP');
  assert.ok(dome.hp < domeHpBefore, 'Overflow damage penetrates onto the Aegis Dome structure');
});

// =========================================================================
// 5. Power Brownout Disables Both Aegis Domes & Catalyst Cannons
// =========================================================================

test('requiresPower brownout pauses Catalyst Cannon charging, blocks launches, and disables Aegis Dome absorption', () => {
  const sim = makeDoomsdaySim({ superweaponConfig: { catalystCooldownSec: 45 } });
  const yard0 = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  // Provide enough power initially for tech + superweapon + aegis_dome (-50 -80 -55 = -185 + yard 40 = -145 -> 2 turbines)
  // Place aegis_dome as close as possible to yard0 so yard0 is inside its 14.0-unit shield radius
  const domeOffsets = [];
  for (let dz = -5; dz <= 6; dz++) {
    for (let dx = -5; dx <= 6; dx++) {
      domeOffsets.push([dx, dz, Math.hypot(dx - 0.5, dz - 0.5)]);
    }
  }
  domeOffsets.sort((a, b) => a[2] - b[2]);
  let dome = null;
  for (const [dx, dz] of domeOffsets) {
    dome = sim.placeBuilding(0, 'aegis_dome', yard0.tx + dx, yard0.tz + dz, {
      free: true,
      instant: true,
      ignoreInfluence: true,
    });
    if (dome) break;
  }
  const p1 = placeBuildingNearTeam(sim, 0, 'power', { free: true, instant: true });
  const p2 = placeBuildingNearTeam(sim, 0, 'power', { free: true, instant: true });
  placeBuildingNearTeam(sim, 0, 'tech', { free: true, instant: true });
  const cannon = placeBuildingNearTeam(sim, 0, 'superweapon', { free: true, instant: true });
  assert.ok(yard0 && p1 && p2 && cannon && dome);
  assert.ok(Math.hypot(dome.x - yard0.x, dome.z - yard0.z) <= 14.0, 'Dome covers yard0');

  sim.step(SIM_DT);
  assert.equal(sim.teams[0].lowPower, false);

  // Fire cannon -> enters 45s cooldown
  assert.equal(sim.castPower(0, 'catalyst_strike', 120, 120), true);
  stepSeconds(sim, 5.0);
  const cdBeforeBrownout = sim.doomsday.getState(0).teams[0].cannons[0].cooldownRemaining;
  assert.ok(cdBeforeBrownout < 41 && cdBeforeBrownout > 39);

  // Snipe power plants (cleanly remove outer grid without collateral splash) -> team 0 enters brownout
  p1._deadHandled = true;
  p1.hp = 0;
  p2._deadHandled = true;
  p2.hp = 0;
  sim._cleanupDead();
  sim.recalculateEconomy();
  assert.equal(sim.teams[0].lowPower, true);

  // Step 5s under brownout -> cannon cooldown MUST pause and status must be 'offline'
  stepSeconds(sim, 5.0);
  const brownoutState = sim.doomsday.getState(0).teams[0];
  assert.equal(brownoutState.lowPower, true);
  assert.equal(brownoutState.cannons[0].status, 'offline');
  assert.ok(
    Math.abs(brownoutState.cannons[0].cooldownRemaining - cdBeforeBrownout) < 0.05,
    'Cooldown timer pauses during brownout'
  );

  // Even if cannon cooldown were 0, lowPower blocks launching
  sim.doomsday.launchers.get(cannon.id).cooldownRemaining = 0;
  assert.equal(sim.castPower(0, 'catalyst_strike', 120, 120), false);

  // Brownout also disables Aegis Dome shield absorption in Doomsday Protocol (even with full 1400 barrier HP)
  const yardHpBefore = yard0.hp;
  const domeShieldBefore = sim.strategy.shieldDomes.get(dome.id).shieldHp;
  assert.equal(domeShieldBefore, 1400);
  sim.damageBuilding(yard0, 200);
  assert.equal(sim.strategy.shieldDomes.get(dome.id).shieldHp, domeShieldBefore, 'Browned-out dome absorbs 0 damage');
  assert.equal(yard0.hp, yardHpBefore - 200, 'Target takes full damage when dome is browned out');

  // Restore power -> cannon becomes ready and fires, dome absorbs again
  placeBuildingNearTeam(sim, 0, 'power', { free: true, instant: true });
  placeBuildingNearTeam(sim, 0, 'power', { free: true, instant: true });
  sim.recalculateEconomy();
  sim.step(SIM_DT);
  assert.equal(sim.teams[0].lowPower, false);
  assert.equal(sim.doomsday.getState(0).teams[0].cannons[0].status, 'ready');
  assert.equal(sim.castPower(0, 'catalyst_strike', 120, 120), true);

  const yardHpMid = yard0.hp;
  sim.damageBuilding(yard0, 200);
  assert.equal(yard0.hp, yardHpMid, 'Restored Aegis Dome resumes shielding');
});

// =========================================================================
// 6. Wonder Victory Shortened Countdown (150s default vs 240s Skirmish)
// =========================================================================

test('Wonder Victory uses 150s default countdown in superweapon_race (customizable) vs 240s in Skirmish', () => {
  const skirmish = makeSkirmishSim();
  assert.equal(skirmish.strategy.wonderVictory.duration, WONDER_ASCENDANCE_DURATION);

  const doomsday = makeDoomsdaySim();
  assert.equal(doomsday.strategy.wonderVictory.duration, 150);

  doomsday.teams[0].credits = 50000;
  doomsday.teams[0].alloy = 20000;
  for (let i = 0; i < 4; i++) placeBuildingNearTeam(doomsday, 0, 'power', { free: true, instant: true });
  placeBuildingNearTeam(doomsday, 0, 'tech', { free: true, instant: true });
  const wonder = placeBuildingNearTeam(doomsday, 0, 'wonder', { free: true, instant: true });
  assert.ok(wonder);

  assert.ok(doomsday.strategy.advanceWonder(0, wonder.id));
  assert.ok(doomsday.strategy.advanceWonder(0, wonder.id));
  assert.equal(doomsday.strategy.wonderVictory.active, true);
  assert.equal(doomsday.strategy.wonderVictory.duration, 150);
  assert.equal(doomsday.strategy.wonderVictory.timeLeft, 150);

  const tel = doomsday.doomsday.getState(0);
  assert.equal(tel.teams[0].wonderStage, 3);
  assert.equal(tel.teams[0].wonderCountdownDuration, 150);
  assert.ok(tel.announcements.some((a) => a.kind === 'wonder_stage' && a.stage === 3));

  stepSeconds(doomsday, 150.1);
  assert.equal(doomsday.gameOver, true);
  assert.equal(doomsday.victoryReason, 'wonder_ascendance');
  assert.equal(doomsday.winningTeam, 0);

  // Custom 120s Wonder countdown
  const fastWonderSim = makeDoomsdaySim({ superweaponConfig: { wonderCountdownSec: 120 } });
  fastWonderSim.teams[0].credits = 50000;
  fastWonderSim.teams[0].alloy = 20000;
  const w120 = placeBuildingNearTeam(fastWonderSim, 0, 'wonder', { free: true, instant: true });
  fastWonderSim.strategy.advanceWonder(0, w120.id);
  fastWonderSim.strategy.advanceWonder(0, w120.id);
  assert.equal(fastWonderSim.strategy.wonderVictory.duration, 120);
  assert.equal(fastWonderSim.strategy.wonderVictory.timeLeft, 120);
});

// =========================================================================
// 7. Global Doomsday Telemetry & Strict Fog-of-War Coordinate Privacy
// =========================================================================

test('Global Doomsday Telemetry tracks every team without leaking unrevealed coordinates under Fog of War', () => {
  const sim = makeDoomsdaySim({ localTeam: 0 });
  for (let t = 0; t < 2; t++) {
    for (let i = 0; i < 3; i++) placeBuildingNearTeam(sim, t, 'power', { free: true, instant: true });
    placeBuildingNearTeam(sim, t, 'tech', { free: true, instant: true });
  }
  const sw0 = placeBuildingNearTeam(sim, 0, 'superweapon', { free: true, instant: true });
  const sw1 = placeBuildingNearTeam(sim, 1, 'superweapon', { free: true, instant: true });
  assert.ok(sw0 && sw1);

  sim.step(SIM_DT);

  // Team 0 has NOT explored team 1's superweapon
  const view0 = sim.doomsday.getState(0);
  assert.equal(view0.teams[0].cannonCount, 1);
  assert.equal(view0.teams[0].cannons[0].revealed, true);
  assert.equal(view0.teams[0].cannons[0].x, sw0.x);

  assert.equal(view0.teams[1].cannonCount, 1);
  assert.equal(view0.teams[1].cannons[0].status, 'ready');
  assert.equal(view0.teams[1].cannons[0].revealed, false);
  assert.equal(view0.teams[1].cannons[0].x, null, 'Unrevealed enemy launcher X must stay hidden under FoW');
  assert.equal(view0.teams[1].cannons[0].z, null, 'Unrevealed enemy launcher Z must stay hidden under FoW');

  const enemyBuiltAnn = view0.announcements.find((a) => a.team === 1 && a.kind === 'doomsday_built');
  assert.ok(enemyBuiltAnn);
  assert.equal(enemyBuiltAnn.revealed, false);
  assert.equal(enemyBuiltAnn.x, null);
  assert.equal(enemyBuiltAnn.z, null);
  assert.equal(
    sim.alertPings.some((p) => Math.hypot(p.x - sw1.x, p.z - sw1.z) < 8),
    false,
    'alertPings must not leak unrevealed enemy silo coordinates'
  );

  // Observer (-1) sees all coordinates
  const observerView = sim.doomsday.getState(-1);
  assert.equal(observerView.teams[1].cannons[0].revealed, true);
  assert.equal(observerView.teams[1].cannons[0].x, sw1.x);

  // Once team 0 scouts team 1's superweapon tile, coordinates become revealed
  sim.fog.revealCircle(sw1.tx + 2, sw1.tz + 2, 6);
  const scoutedView = sim.doomsday.getState(0);
  assert.equal(scoutedView.teams[1].cannons[0].revealed, true);
  assert.equal(scoutedView.teams[1].cannons[0].x, sw1.x);
  assert.equal(scoutedView.teams[1].cannons[0].z, sw1.z);
});

// =========================================================================
// 8. Determinism, Save/Restore & NetSync Full + Delta Round-Trip Parity
// =========================================================================

test('Superweapon Race simulation is deterministic and round-trips through Save/Restore and NetSync full + delta snapshots', () => {
  const simA = makeDoomsdaySim({ seed: 90210 });
  const simB = makeDoomsdaySim({ seed: 90210 });

  for (const sim of [simA, simB]) {
    for (let t = 0; t < 2; t++) {
      for (let i = 0; i < 4; i++) placeBuildingNearTeam(sim, t, 'power', { free: true, instant: true });
      placeBuildingNearTeam(sim, t, 'tech', { free: true, instant: true });
      placeBuildingNearTeam(sim, t, 'superweapon', { free: true, instant: true });
      placeBuildingNearTeam(sim, t, 'superweapon', { free: true, instant: true });
    }
    placeBuildingNearTeam(sim, 1, 'aegis_dome', { free: true, instant: true });
  }

  const domeA = simA.buildings.find((b) => b.team === 1 && b.type === 'aegis_dome');
  const domeB = simB.buildings.find((b) => b.team === 1 && b.type === 'aegis_dome');
  assert.ok(domeA && domeB);

  simA.castPower(0, 'catalyst_strike', domeA.x, domeA.z);
  simB.castPower(0, 'catalyst_strike', domeB.x, domeB.z);
  stepSeconds(simA, 1.0);
  stepSeconds(simB, 1.0);

  // Mid-windup Save/Restore onto fresh simC (matching seed, starting in skirmish mode)
  const saved = clone(simA.serializeState());
  const simC = makeSkirmishSim({ seed: 90210 });
  assert.equal(simC.restoreState(saved), true);
  assert.equal(simC.gameMode, 'superweapon_race');
  assert.deepEqual(simC.superweaponConfig, simA.superweaponConfig);

  // Also verify Replay v2 keyframe capture & restore mid-windup
  const kf = simA.captureKeyframe();
  const kfPendingBefore = clone(simA.doomsday.getState(-1).pendingStrikes);
  stepSeconds(simA, 3.0);
  assert.equal(simA.doomsday.getState(-1).pendingStrikes.length, 0);
  assert.equal(simA.restoreKeyframe(kf), true);
  assert.deepEqual(simA.doomsday.getState(-1).pendingStrikes, kfPendingBefore);

  // Continue all 3 past windup (2.5s) and compare checkpoint hashes & telemetry
  stepSeconds(simA, 3.0);
  stepSeconds(simB, 3.0);
  stepSeconds(simC, 3.0);

  assert.equal(computeSimCheckpointHash(simA), computeSimCheckpointHash(simB));
  assert.equal(computeSimCheckpointHash(simA), computeSimCheckpointHash(simC));
  assert.deepEqual(simA.doomsday.getState(0), simC.doomsday.getState(0));

  // NetSync full + delta snapshot round-trip onto a net client
  const netGuest = new Simulation(generateMap('rustbasin', 90210), {
    enableAI: false,
    seed: 90210,
    isNetClient: true,
    localTeam: 1,
    gameMode: 'superweapon_race',
  });
  const baseSnap = clone(simA.packNetSnapshot(0));
  assert.equal(netGuest.applyNetSnapshot(baseSnap), true);
  assert.equal(netGuest.gameMode, 'superweapon_race');
  assert.deepEqual(netGuest.doomsday.getState(-1).teams[0].cannonCount, 2);

  // Fire second salvo and apply delta snapshot
  assert.equal(simA.castPower(0, 'catalyst_strike', domeA.x, domeA.z), true);
  stepSeconds(simA, 0.5);
  const deltaSnap = clone(simA.packNetSnapshot(baseSnap.eventSeq, baseSnap));
  assert.equal(deltaSnap.delta, true);
  const reconstructed = reconstructFullNetSnapshot(baseSnap, deltaSnap);
  assert.equal(netGuest.applyNetSnapshot(reconstructed), true);

  const hostTel = simA.doomsday.getState(-1);
  const guestTel = netGuest.doomsday.getState(-1);
  assert.equal(guestTel.pendingStrikes.length, hostTel.pendingStrikes.length);
  assert.equal(guestTel.pendingStrikes[0].delayRemaining, hostTel.pendingStrikes[0].delayRemaining);
  assert.equal(guestTel.teams[0].readyCannonCount, hostTel.teams[0].readyCannonCount);
});
