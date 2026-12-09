import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { SIM_DT, BUILDINGS, UNITS, FACTIONS, LAUNCHPAD_CONFIG } from '../src/game/config.js';
import { BIOME } from '../src/game/mapGen.js';
import { CRYSTAL_VOLTAIC } from '../src/game/crystalSim.js';
import { CACHE_TYPES, COLLAPSIBLE_TYPES, DISASTER_MODES, STARFIRE_CONFIG } from '../src/game/expansionConfig.js';
import { getEntityInspectorData } from '../src/game/entityStats.js';
import { describeMapObject } from '../src/game/mapObjects.js';
import { RELAY_PYLON_INFLUENCE_TILES, AEGIS_SHIELD_MAX_HP, AEGIS_SHIELD_RADIUS } from '../src/game/strategySystem.js';
import { Simulation } from '../src/game/simulation.js';
import type { FactionId } from '../src/game/types.js';
import { clearSyntheticTile, placeNearSpawn } from './helpers.js';
import {
  asSimLike,
  cachesOf,
  disastersOf,
  must,
  pathfinderOf,
  relicsOf,
  sleepersOf,
  strat,
  worldMech,
} from './simBatchHelpers.js';

function make3TeamDiploSim(factions: FactionId[] = ['ironbloom', 'aurelia', 'rustborn']) {
  return new Simulation({
    mapId: 'triad_foundry',
    enableAI: false,
    mutators: {
      diplomacy: true,
      disasters: 'standard',
      caches: 'standard',
      bridges: true,
      sceneRules: true,
    },
    slots: factions.map((f, i) => ({
      slotIndex: i,
      isHuman: true,
      faction: f,
      allianceTeam: i + 1,
      colorIndex: i,
      difficulty: 'normal',
    })),
  });
}

test('#217 Aurelia buildingHpMult & buildingShieldMult and Rustborn unitCostMult vs building/Launchpad + wreckRecoveryMult', () => {
  const sim = make3TeamDiploSim(['ironbloom', 'aurelia', 'rustborn']);
  // Team 1 = Aurelia (+15% building HP & shield)
  const auYard = must(sim.buildings.find((b) => b.team === 1 && b.type === 'yard'));
  assert.equal(auYard.maxHp, Math.round(BUILDINGS.yard.hp * 1.15));
  const auRef = placeNearSpawn(sim, 1, 'refinery', { free: true, instant: true }, 4, 0);
  assert.ok(auRef);
  assert.equal(auRef.maxHp, Math.round(BUILDINGS.refinery.hp * 1.15));

  const auDome = placeNearSpawn(sim, 1, 'aegis_dome', { free: true, instant: true }, -4, 0);
  assert.ok(auDome);
  sim.strategy.update(0.1);
  assert.equal(auDome.maxShieldHp, Math.round(1800 * 1.15));
  assert.equal(auDome.shieldMaxHp, Math.round(1800 * 1.15));

  // Team 2 = Rustborn (unitCostMult: 0.88, costMult: 1.0, wreckRecoveryMult: 1.25)
  assert.equal(sim.getEffectiveCost(2, 1000, 'unit'), 880);
  assert.equal(sim.getEffectiveCost(2, 1000, 'building'), 1000);
  assert.equal(sim.getEffectiveCost(2, 1000), 1000);

  sim.teams[2].credits = 10000;
  sim.teams[2].alloy = 2000;
  const pad = placeNearSpawn(sim, 2, 'launchpad', { free: true, instant: true }, 4, 0);
  assert.ok(pad);
  const beforePadVtx = sim.teams[2].credits;
  assert.equal(sim.launchpadAction(2, pad.id, 'build_rocket'), true);
  assert.equal(
    beforePadVtx - sim.teams[2].credits,
    LAUNCHPAD_CONFIG.rocketCost,
    'Rustborn Launchpad pays full 1.0x VTX'
  );

  // Vehicle kill grants 1.25x wreckRecoveryMult Raw Scrap
  sim.teams[2].rawScrap = 0;
  const ruTank = must(sim.spawnUnit(2, 'tank', 50, 50));
  const victimTank = must(sim.spawnUnit(0, 'tank', 52, 50));
  sim.damageUnit(victimTank, 99999, ruTank);
  assert.equal(sim.teams[2].rawScrap, Math.round(18 * 1.25));
});

test('#217 Doctrines (hpMult, regenMult, costMult/unitCostOnly), silent_grid detectRadiusMult, Chitin flying/regen & Ironbloom Drop-Bunker', () => {
  const sim = make3TeamDiploSim(['ironbloom', 'chitin', 'rustborn']);
  const s = strat(sim);
  const slps = sleepersOf(sim);
  const rels = relicsOf(sim);
  for (let t = 0; t < 3; t++) {
    sim.teams[t].credits = 20000;
    sim.teams[t].alloy = 5000;
    placeNearSpawn(sim, t, 'tech', { free: true, instant: true }, 4, 0);
    placeNearSpawn(sim, t, 'radar', { free: true, instant: true }, -4, 0);
  }

  // Team 0 Ironbloom: doctrine hpMult applies to existing and new units
  const existingTank = must(sim.spawnUnit(0, 'tank', 20, 20));
  assert.ok(s.chooseDoctrine(0, 'ironbloom_bastion'));
  assert.equal(existingTank.maxHp, Math.round(UNITS.tank.hp * FACTIONS.ironbloom.hpMult * 1.15));
  const newTank = must(sim.spawnUnit(0, 'tank', 22, 20));
  assert.equal(newTank.maxHp, existingTank.maxHp);

  // Team 2 Rustborn: diesel convoy discounts units only (0.9x), not buildings
  assert.ok(s.chooseDoctrine(2, 'rustborn_diesel_convoy'));
  assert.equal(sim.getEffectiveCost(2, 1000, 'unit'), Math.round(1000 * 0.88 * 0.9));
  assert.equal(sim.getEffectiveCost(2, 1000, 'building'), 1000);

  // Team 1 Chitin: symbiosis regenMult (1.35x) + Tier-2 Relic (2.0x) on ground Vitrix unit, skip flying
  assert.ok(s.chooseDoctrine(1, 'chitin_symbiosis'));
  const t1X = 36;
  const t1Z = 36;
  clearSyntheticTile(sim, t1X, t1Z);
  sim.crystalSim.roots[t1Z * MAP_SIZE + t1X] = 0.8;
  const w1 = sim.map.tileToWorld(t1X, t1Z);
  const groundUnit = must(sim.spawnUnit(1, 'tank', w1.x, w1.z));
  const airUnit = must(sim.spawnUnit(1, 'gunship', w1.x, w1.z));
  groundUnit.hp = Math.floor(groundUnit.maxHp * 0.5);
  airUnit.hp = Math.floor(airUnit.maxHp * 0.5);
  const groundHpBefore = groundUnit.hp;
  const airHpBefore = airUnit.hp;

  sim.relics.getTeamBonuses = () => ({ tier: 2, coreCount: 2, vitrixRegenMult: 2.0 }) as any;
  sim.step(SIM_DT);
  const expectedTickHeal = (FACTIONS.chitin.vitrixRegen ?? 0) * 2.0 * 1.35 * SIM_DT;
  assert.ok(Math.abs(groundUnit.hp - (groundHpBefore + expectedTickHeal)) < 0.05);
  assert.equal(airUnit.hp, airHpBefore, 'Airborne units must skip ground Vitrix root regen');

  // silent_grid detectRadiusMult (0.6x) shrinks enemy sensor detection on sleeper
  sim.teams[0].research.add('upg_edict_silent_grid');
  const sleeperBld = placeNearSpawn(sim, 0, 'sleeper', { free: true, instant: true }, 0, -4);
  assert.ok(sleeperBld);
  const slp = must(slps.getSleeperState(sleeperBld.id));
  slp.graceTimer = 0;
  slp.state = 'armed';
  slp.stealthed = true;
  const spotter = must(sim.spawnUnit(1, 'droid', slp.x + 3.5, slp.z));
  spotter.x = slp.x + 3.5;
  spotter.z = slp.z;
  sim._unitGridBuiltTick = -1;
  assert.equal(slps.isVisibleToTeam(slp, 1), true);
  assert.ok(s.activateDirective(0, 'silent_grid'));
  assert.equal(slps.isVisibleToTeam(slp, 1), false);
  assert.ok(spotter);

  // Ironbloom Tier-2 Drop-Bunker ignores influence when placing turret far from base
  sim.relics.getTeamBonuses = () =>
    ({
      tier: 2,
      coreCount: 2,
      apexProtocol: true,
      faction: 'ironbloom',
      vitrixRegenMult: 1.0,
    }) as any;
  clearSyntheticTile(sim, 40, 40);
  const farW = sim.map.tileToWorld(40, 40);
  const bldsBefore = sim.buildings.length;
  assert.equal(rels.triggerDropBunker(0, farW.x, farW.z), true);
  assert.ok(
    sim.buildings.slice(bldsBefore).some((b) => b.type === 'turret' && b.team === 0),
    'Drop-Bunker must place free turret outside normal base influence'
  );
});

test('#217 Wonder Stage 2 & 3 deduct VTX+Alloy immediately and Stage 3 online radiates +10% unit DMG & prod speed', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const s = strat(sim);
  sim.teams[0].credits = 2500;
  sim.teams[0].alloy = 800;
  placeNearSpawn(sim, 0, 'tech', { free: true, instant: true }, 4, 0);
  const wonder = placeNearSpawn(sim, 0, 'wonder', { free: true, instant: true }, -4, 0);
  assert.ok(wonder);

  // Stage 1 -> 2 deducts 2200 VTX + 750 Alloy
  assert.ok(s.advanceWonder(0, wonder.id));
  assert.equal(sim.teams[0].credits, 300);
  assert.equal(sim.teams[0].alloy, 50);

  // Insufficient funds refuses Stage 2 -> 3
  assert.equal(s.advanceWonder(0, wonder.id), false);

  sim.teams[0].credits = 3000;
  sim.teams[0].alloy = 1000;
  assert.ok(s.advanceWonder(0, wonder.id));
  assert.equal(sim.teams[0].credits, 800);
  assert.equal(sim.teams[0].alloy, 250);

  const onlineBonus = s.getWonderBonuses(0);
  assert.equal(onlineBonus.active, true);
  assert.equal(onlineBonus.damageMult, 1.1);
  assert.equal(onlineBonus.prodSpeedMult, 1.1);

  // Unit attack reflects +10% Stage-3 Wonder aura
  const shooter = must(sim.spawnUnit(0, 'tank', wonder.x + 4, wonder.z));
  const target = must(sim.spawnUnit(1, 'tank', wonder.x + 7, wonder.z));
  const shooterWeapon = must(shooter.weapon);
  const targetHpBefore = target.hp;
  sim._fireWeapon(shooter, shooterWeapon, target);
  for (let i = 0; i < 15; i++) sim.step(SIM_DT);
  const expectedDmg = Math.round(shooterWeapon.damage * FACTIONS[sim.teams[0].faction].damageMult * 1.1);
  assert.ok(targetHpBefore - target.hp >= expectedDmg - 1);

  // Powering off Wonder disables Stage-3 aura
  sim.toggleBuildingPower(0, wonder.id);
  assert.equal(s.getWonderBonuses(0).active, false);
  assert.equal(s.getWonderBonuses(0).damageMult, 1.0);
});

test('#217 Orbital Crash spawnAlloyCache non-NaN, Voltaic Decoy crystal chain, Nano-Kit overshield & save/net parity', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    enableAI: false,
    mutators: { disasters: 'standard', caches: 'standard' },
  });
  const caches = cachesOf(sim);
  placeNearSpawn(sim, 0, 'alloysilo', { free: true, instant: true }, 4, 0);
  sim.recalculateEconomy();

  const collector = must(sim.spawnUnit(0, 'tank', 60, 60));
  // Object arg vs numeric arg on spawnAlloyCache
  const cObj = must(
    caches.spawnAlloyCache(collector.x, collector.z, {
      amount: 245,
      highYield: true,
      source: 'orbital_crash',
    } as any)
  );
  const cNum = must(caches.spawnAlloyCache(70, 70, 190));
  assert.equal(cObj.amount, 245);
  assert.equal(cNum.amount, 190);
  const alloyBefore = sim.teams[0].alloy;
  caches.update(SIM_DT);
  assert.ok(Number.isFinite(sim.teams[0].alloy) && sim.teams[0].alloy >= alloyBefore + 245);

  // Voltaic decoy triggers crystal detonation cleanly
  clearSyntheticTile(sim, 30, 30);
  sim.crystalSim.amount[30 * MAP_SIZE + 30] = 90;
  sim.crystalSim.variant[30 * MAP_SIZE + 30] = CRYSTAL_VOLTAIC;
  const dw = sim.map.tileToWorld(30, 30);
  const decoy = must(caches.spawnCache('voltaic_decoy', dw.x, dw.z, {}));
  decoy.armed = true;
  decoy.fuseTimer = 0.01;
  caches.update(0.05);
  assert.equal(
    sim.crystalSim.amount[30 * MAP_SIZE + 30],
    0,
    'Voltaic decoy blast must detonate underlying Voltaic crystal'
  );

  // Nano-Kit overshield absorbs non-radiation damage, bypasses on radiation, and syncs through save + net
  collector.hp = 100;
  caches.spawnCache('nano_kit', collector.x, collector.z, {});
  caches.update(SIM_DT);
  assert.ok((collector.overshield ?? 0) > 0 && (collector.overshieldTimer ?? 0) > 0);

  const hpAfterHeal = collector.hp;
  const osBefore = collector.overshield ?? 0;
  sim.damageUnit(collector, 40, null);
  assert.equal(collector.hp, hpAfterHeal, 'Overshield absorbs kinetic damage before HP');
  assert.equal(collector.overshield, osBefore - 40);

  sim.damageUnit(collector, 25, null, { isRadiation: true });
  assert.equal(collector.hp, hpAfterHeal - 25, 'Radiation bypasses Nano overshield');

  // Save/restore + netSync parity for overshield & towing fields
  collector.towingTargetId = 999;
  collector.towingTargetKind = 'wreck';
  const saved = sim.serializeState();
  const simRestored = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.equal(simRestored.restoreState(saved), true);
  const rUnit = must(simRestored.unitById.get(collector.id));
  assert.equal(rUnit.overshield, collector.overshield);
  assert.ok(Math.abs((rUnit.overshieldTimer ?? 0) - (collector.overshieldTimer ?? 0)) < 0.2);
  assert.equal(rUnit.towingTargetId, 999);
  assert.equal(rUnit.towingTargetKind, 'wreck');

  const guest = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.equal(guest.applyNetSnapshot(sim.packNetSnapshot(0)), true);
  const gUnit = must(guest.units.find((u) => u.id === collector.id));
  assert.equal(gUnit.overshield, collector.overshield);
  assert.equal(gUnit.towingTargetId, 999);
  assert.equal(gUnit.towingTargetKind, 'wreck');
});

test('#217 Unified crashedHulks schema, Tow-Rig tow/salvage/repair & Acid Surge hover immunity', () => {
  const sim = make3TeamDiploSim(['ironbloom', 'aurelia', 'rustborn']);
  const ds = disastersOf(sim);
  const s = strat(sim);
  ds.triggerDisaster('orbital_crash', { tx: 40, tz: 40, skipWarning: true });
  for (let i = 0; i < 40; i++) ds.update(0.1);
  assert.equal(ds.crashedHulks.length, 1);
  const hulk = ds.crashedHulks[0];
  assert.equal(hulk.x, hulk.wx);
  assert.equal(hulk.z, hulk.wz);
  assert.equal(hulk.scrapped, false);
  assert.equal(hulk.salvaged, false);
  assert.ok(hulk.hp > 0 && hulk.maxHp > 0);
  assert.ok(describeMapObject(asSimLike(sim), { kind: 'crashed_hulk', id: hulk.id }));

  // Tow-Rig latches, moves hulk+pieces, and scraps at Yard/Refinery with salvageBonus + wreckRecoveryMult
  const rig = must(sim.spawnUnit(2, 'towrig', hulk.x + 2, hulk.z));
  assert.ok(s.towTarget(rig, hulk.id));
  const ruYard = must(sim.buildings.find((b) => b.team === 2 && b.type === 'yard'));
  rig.x = ruYard.x;
  rig.z = ruYard.z;
  const piece0Before = hulk.pieces[0].x;
  placeNearSpawn(sim, 2, 'extractor', { free: true, instant: true }, -5, -2);
  sim.recalculateEconomy();
  sim.teams[2].rawScrap = 0;
  s.update(0.1);
  assert.notEqual(hulk.pieces[0].x, piece0Before, 'Tow-Rig drag updates hulk pieces');
  assert.equal(hulk.scrapped, true);
  assert.equal(hulk.salvaged, true);
  assert.equal(hulk.hp, 0);
  assert.equal(
    describeMapObject(asSimLike(sim), { kind: 'crashed_hulk', id: hulk.id }),
    null,
    'Scrapped hulk hidden from map object inspection'
  );
  // 85 * 1.25 (Rustborn) * 1.35 (salvageBonus 0.35) = 143 Raw Scrap
  assert.equal(sim.teams[2].rawScrap, Math.round(85 * 1.25 * 1.35));

  // Idle Tow-Rig repairs nearby allied vehicle
  const hurtTank = must(sim.spawnUnit(2, 'tank', rig.x + 2, rig.z));
  hurtTank.hp = 100;
  s.update(1.0);
  assert.equal(hurtTank.hp, 118, 'Idle Tow-Rig repairs nearby allied vehicle at 18 HP/s');

  // Acid surge skips hover/maglev units (skimmer)
  const skimmer = must(sim.spawnUnit(1, 'skimmer', 40 * TILE_SIZE, 40 * TILE_SIZE));
  const skimHp = skimmer.hp;
  sim.map.biomes[40 * MAP_SIZE + 40] = BIOME.SEEP;
  ds._applyAcidSurgeHazards(0.5);
  assert.equal(skimmer.hp, skimHp, 'Hover/Maglev skimmer must be immune to Acid Surge');
});

test('#217 Sleeper hold-fire + ambushBonusMult, Relay Pylon single 16T source + turret boost, Geo-Tap +240 power', () => {
  const sim = make3TeamDiploSim(['ironbloom', 'aurelia', 'rustborn']);
  const s = strat(sim);
  const slps = sleepersOf(sim);
  const pylon = placeNearSpawn(sim, 0, 'relay_pylon', { free: true, instant: true }, 4, 0);
  assert.ok(pylon);
  let turret = null;
  for (const [dx, dz] of [
    [2, 0],
    [-2, 0],
    [0, 2],
    [0, -2],
    [2, 2],
    [-2, -2],
  ]) {
    clearSyntheticTile(sim, pylon.tx + dx, pylon.tz + dz);
    turret = sim.placeBuilding(0, 'turret', pylon.tx + dx, pylon.tz + dz, {
      free: true,
      instant: true,
    });
    if (turret) break;
  }
  assert.ok(turret);

  const infSources = sim
    .getInfluenceSources(0)
    .filter((src) => (src as { buildingId?: number }).buildingId === pylon.id);
  assert.equal(infSources.length, 1, 'Relay Pylon must appear once in getInfluenceSources');
  assert.equal(infSources[0].radiusTiles, RELAY_PYLON_INFLUENCE_TILES);
  assert.equal(RELAY_PYLON_INFLUENCE_TILES, 16);

  const adj = s.getAdjacencyBonus(turret);
  assert.ok(adj.tags.includes('relay_boost') && adj.bastionFireRateMult >= 1.15);

  sim.toggleBuildingPower(0, pylon.id);
  assert.equal(
    sim.getInfluenceSources(0).filter((src) => (src as { buildingId?: number }).buildingId === pylon.id).length,
    0
  );

  // Geo-Tap adds exactly +240 power without double-counting from hazards
  const pwrBefore = sim.teams[0].powerProduced;
  const gv = sim.hazards.geoVents[0];
  assert.ok(gv);
  const gvt = sim.map.worldToTile(gv.x, gv.z);
  const geo = sim.placeBuilding(0, 'geotap', gvt.tx, gvt.tz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(geo);
  assert.equal(sim.teams[0].powerProduced - pwrBefore, 240);

  // Sleeper holds fire in armed state, springs at ambushRadius (9.5), and applies 1.5x ambushBonusMult
  clearSyntheticTile(sim, 42, 42);
  const slpBld = must(
    sim.placeBuilding(0, 'sleeper', 42, 42, {
      free: true,
      instant: true,
      ignoreInfluence: true,
    })
  );
  const slp = must(slps.getSleeperState(slpBld.id));
  slp.graceTimer = 0;
  slp.state = 'armed';
  slpBld.sleeperState = 'armed';
  const enemy = must(sim.spawnUnit(1, 'tank', slpBld.x + 12.0, slpBld.z)); // inside weapon range (13.5), outside ambushRadius (9.5)
  enemy.x = slpBld.x + 12.0;
  enemy.z = slpBld.z;
  const enemyHpArmed = enemy.hp;
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  assert.equal(enemy.hp, enemyHpArmed, 'Sleeper must hold fire while armed');

  slps.springSleeper(0, slpBld.id);
  assert.equal(slpBld.sleeperState, 'sprung');
  assert.equal(slpBld.ambushShotsRemaining, 3);
  const enemyHpBeforeShot = enemy.hp + (enemy.shieldHp ?? 0);
  sim._fireWeapon(slpBld, must(slpBld.weapon), enemy);
  for (let i = 0; i < 15; i++) sim.step(SIM_DT);
  assert.ok(enemyHpBeforeShot - (enemy.hp + (enemy.shieldHp ?? 0)) >= Math.round(64 * 1.5) - 1);
  assert.equal(slpBld.ambushShotsRemaining, 2);
});

test('#217 Diplomacy wallgate collision, FORD smoothing, cliff findNearestWalkable, Garrisons, Holo-Bridge 45s & entityStats', () => {
  const sim = make3TeamDiploSim(['ironbloom', 'aurelia', 'rustborn']);
  const s = strat(sim);
  const wm = worldMech(sim);
  // Place Team 0 wallgate
  const gate = placeNearSpawn(sim, 0, 'wallgate', { free: true, instant: true }, 6, 0);
  assert.ok(gate);
  assert.equal(
    sim.pathfinder.isTileWalkable(gate.tx, gate.tz, {
      teamAlliance: sim._getAlliance(1),
      teamId: 1,
    }),
    false,
    'Enemy team cannot walk through wallgate while at war'
  );
  assert.ok(s.setDiplomacy(0, 1, 'ally', { force: true }));
  assert.equal(
    sim.pathfinder.isTileWalkable(gate.tx, gate.tz, {
      teamAlliance: sim._getAlliance(1),
      teamId: 1,
    }),
    true,
    'Live allied team walks through wallgate after Diplomacy ally change'
  );

  // FORD path-smoothing: A* detour around a single BIOME.FORD tile must not be straightened back across BIOME.FORD
  const pf = pathfinderOf(sim);
  const fTx = 30;
  const fTz = 30;
  for (let dz = -3; dz <= 3; dz++) {
    for (let dx = -3; dx <= 3; dx++) {
      const idx = (fTz + dz) * MAP_SIZE + (fTx + dx);
      sim.map.walkGrid[idx] = 1;
      sim.map.biomes[idx] = BIOME.DIRT;
      sim.map.heights[idx] = 1.0;
    }
  }
  sim.map.biomes[fTz * MAP_SIZE + fTx] = BIOME.FORD;
  const fordDetour = must(pf.findPath(fTx - 2, fTz, fTx + 2, fTz, { smooth: true }));
  assert.ok(
    fordDetour.every((pt) => !(pt.tx === fTx && pt.tz === fTz)),
    'Smoothed ground path must preserve A* detour around BIOME.FORD'
  );

  // findNearestWalkable cliff step check
  const cTx = 45;
  const cTz = 45;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      const idx = (cTz + dz) * MAP_SIZE + (cTx + dx);
      sim.map.walkGrid[idx] = 1;
      sim.map.biomes[idx] = BIOME.DIRT;
      sim.map.heights[idx] = dz >= 1 ? 0.0 : 5.0;
    }
  }
  sim.map.walkGrid[cTz * MAP_SIZE + cTx] = 0; // blocked plateau tile adjacent to 5.0 drop at z+1
  const nearest = pf.findNearestWalkable(cTx, cTz, 4, cTx, cTz + 3);
  assert.ok(nearest && sim.map.heights[nearest.tz * MAP_SIZE + nearest.tx] === 5.0, 'Must not cross >1.45 cliff drop');

  // Garrison pop count + eject Veteran maxHp + no double unitsBuilt
  const g = must(wm.garrisons[0]);
  const droid = must(sim.spawnUnit(0, 'droid', g.x + 1, g.z));
  droid.vetRank = 2;
  sim._recalcUnitStats(droid);
  const vetMaxHp = droid.maxHp;
  const builtBefore = sim.stats[0].unitsBuilt;
  const popBefore = sim.getPopUsage(0).used;
  assert.equal(wm.enterGarrison(droid, g.id), true);
  assert.equal(sim.getPopUsage(0).used, popBefore, 'Garrisoned unit stays counted in getPopUsage');
  const ejected = wm.ejectGarrison(0, g.id);
  assert.equal(ejected.length, 1);
  assert.equal(ejected[0].maxHp, vetMaxHp, 'Ejected Veteran keeps Veteran maxHp');
  assert.equal(sim.stats[0].unitsBuilt, builtBefore, 'ejectGarrison must not increment unitsBuilt');

  // Holo-bridge 45s expiry + NetSync + mapObjects holo status
  const brSim = new Simulation({
    mapId: 'bridgehead',
    enableAI: false,
    mutators: { bridges: true },
  });
  const brWm = worldMech(brSim);
  const br = must(brWm.bridges[0]);
  assert.equal(brWm.destroyBridge(br.id), true);
  const eng = must(brSim.spawnUnit(0, 'engineer', br.kioskX, br.kioskZ));
  eng.x = br.kioskX;
  eng.z = br.kioskZ;
  assert.ok(brWm.hackBridge(eng, br.id));
  assert.equal(br.state, 'holo');
  assert.equal(br.holoTimer, 45.0);
  const brInspect = must(describeMapObject(asSimLike(brSim), { kind: 'bridge', id: br.id }));
  assert.ok(
    (brInspect.subtitle ?? '').includes('HOLO-BRIDGE ACTIVE'),
    `Expected holo subtitle, got: ${brInspect.subtitle}`
  );
  brWm._updateBridges(45.1);
  assert.equal(br.state, 'destroyed', 'Holo-bridge must re-collapse after 45s timer');

  // entityStats & expansionConfig verification
  assert.equal(CACHE_TYPES.nano_kit.overshieldPct, 0.35);
  assert.equal(CACHE_TYPES.voltaic_decoy.blastDamage, 115);
  assert.equal(COLLAPSIBLE_TYPES.collapsible_gantry.hp, 240);
  assert.equal(STARFIRE_CONFIG.radDps, 9.5);
  assert.equal(AEGIS_SHIELD_MAX_HP, 1400);
  assert.equal(AEGIS_SHIELD_RADIUS, 14.0);
  assert.equal(DISASTER_MODES.standard.cycleInterval, 900);

  sim.teams[0].research.add('upg_armor_hp');
  const salv = must(sim.spawnUnit(0, 'salvager', 20, 20));
  const salvInfo = must(getEntityInspectorData(asSimLike(sim), salv));
  assert.equal(
    salvInfo.buffs.some((b) => b.label.includes('+20% HP')),
    false,
    'Salvager excludes upg_armor_hp'
  );

  const gv2 = sim.hazards.geoVents[0];
  assert.ok(gv2);
  const gvt2 = sim.map.worldToTile(gv2.x, gv2.z);
  const geo = sim.placeBuilding(0, 'geotap', gvt2.tx, gvt2.tz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(geo);
  const geoInfo = must(getEntityInspectorData(asSimLike(sim), geo));
  assert.ok(geoInfo.stats.some((st) => st.id === 'credits_trickle' && st.value === '+$12/s'));
  assert.ok(geoInfo.stats.some((st) => st.id === 'alloy' && st.value === '+1.5/s'));
});
