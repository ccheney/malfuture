import { describe, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, SeededRNG, TILE_SIZE } from '../src/engine/math.js';
import { BUILDINGS, UNITS } from '../src/game/config.js';
import { CRYSTAL_VIRIDIAN, CRYSTAL_VOLTAIC } from '../src/game/crystalSim.js';
import { BIOME } from '../src/game/map/constants.js';
import {
  FACTION_MECHANICS_CONSTANTS,
  absorbPersonalShield,
  applyCorrosiveBile,
  applyCybertruckWeldAura,
  applyFactionCatalystEffect,
  applyFactionEmpEffect,
  applyFactionReconEffect,
  applyLinePiercingSabot,
  awardRustbornRaidBounty,
  claimRustbornBountyMark,
  computeFurnaceStacks,
  consumeCloakBurstMult,
  deployRustbornTrailer,
  digestChitinBiomass,
  factionMechanicsMethods,
  fireRustbornHarpoon,
  getCorrosionDamageTakenMult,
  getDirectionalArmorMultiplier,
  getPreyChaseSpeedMult,
  getSiegeAnchorModifiers,
  getThermalVulnerabilityMult,
  initPersonalAegisShield,
  packRustbornFacility,
  rebuildPhotonicLattice,
  resolveGlassbonePrismRefraction,
  spawnChitinDeathSporelings,
  spawnScrapCrate,
  spawnSiegeAnchorSlagPool,
  startChitinMorph,
  stepAureliaShieldsAndDividends,
  stepChitinCombatPassives,
  stepChitinMycelialCultivation,
  stepFactionMechanics,
  stepMirageDecoys,
  stepOpticalCloak,
  stepRustbornCraterMines,
  stepRustbornFacilityPacking,
  stepRustbornHarpoons,
  stepRustbornScrapCratesAndBootlegPower,
  stepSiegeAnchors,
  stepSlagPoolsAndBurns,
  toggleSiegeAnchor,
  triggerMoltenSlagBreach,
  triggerRustbornNitroCoreBlast,
  tryTriggerMirageDecoy,
  type FactionBuildingLike,
  type FactionCrystalSimLike,
  type FactionDoctrineFlags,
  type FactionMechanicsSimLike,
  type FactionTeamLike,
  type FactionUnitLike,
} from '../src/game/sim/factionMechanics.js';

function createMockCrystalSim(): FactionCrystalSimLike {
  const N = MAP_SIZE * MAP_SIZE;
  return {
    roots: new Float32Array(N),
    amount: new Uint16Array(N),
    variant: new Uint8Array(N),
    rootVariant: new Uint8Array(N),
    growthScale: new Float32Array(N),
    _dirty: false,
  };
}

function createMockSim(
  teamFactions: string[] = ['ironbloom', 'glassbone'],
  opts: {
    doctrines?: Record<number, FactionDoctrineFlags>;
    relicCores?: Record<number, number>;
    seed?: number;
  } = {}
): FactionMechanicsSimLike & { netEvents: Array<Record<string, unknown>>; effects: Array<Record<string, unknown>> } {
  const teams: FactionTeamLike[] = teamFactions.map((faction, id) => ({
    id,
    faction,
    allianceTeam: id + 1,
    credits: 2000,
    alloy: 1000,
    storageCap: 10000,
    alloyStorageCap: 5000,
    powerProduced: 100,
    powerConsumed: 50,
    defeated: false,
  }));
  const unitById = new Map<number, FactionUnitLike>();
  const buildingById = new Map<number, FactionBuildingLike>();
  const netEvents: Array<Record<string, unknown>> = [];
  const effects: Array<Record<string, unknown>> = [];
  const crystalSim = createMockCrystalSim();
  const walkGrid = new Uint8Array(MAP_SIZE * MAP_SIZE);
  walkGrid.fill(1);

  return {
    tick: 1,
    time: 1.0,
    rng: new SeededRNG(opts.seed ?? 42),
    nextEntityId: 500,
    teams,
    units: [],
    buildings: [],
    unitById,
    buildingById,
    beams: [],
    reconZones: [],
    slagPools: [],
    photonicLinks: [],
    scrapCrates: [],
    craterMines: [],
    crystalSim,
    map: {
      walkGrid,
      inBounds: (tx, tz) => tx >= 0 && tz >= 0 && tx < MAP_SIZE && tz < MAP_SIZE,
      worldToTile: (wx, wz) => ({ tx: Math.floor(wx / TILE_SIZE), tz: Math.floor(wz / TILE_SIZE) }),
      tileToWorld: (tx, tz) => ({ x: (tx + 0.5) * TILE_SIZE, z: (tz + 0.5) * TILE_SIZE }),
      getHeightAtWorld: () => 0,
    },
    strategy: {
      getDoctrineBonuses: (team) => opts.doctrines?.[team] ?? null,
    },
    relics: {
      getTeamBonuses: (team) => ({ coreCount: opts.relicCores?.[team] ?? 0, tier: opts.relicCores?.[team] ?? 0 }),
    },
    isEnemyTeam: (a, b) => a !== b,
    isAllyTeam: (a, b) => a === b,
    pushEffect: (ev) => {
      effects.push(ev);
    },
    _recordNetEvent: (ev) => {
      netEvents.push(ev);
    },
    netEvents,
    effects,
  };
}

function addUnit(
  sim: FactionMechanicsSimLike,
  u: Partial<FactionUnitLike> & { id: number; type: string; team: number }
): FactionUnitLike {
  const def = UNITS[u.type];
  const full: FactionUnitLike = {
    kind: 'unit',
    category: def?.category ?? 'vehicle',
    x: 40,
    y: 0,
    z: 40,
    vx: 0,
    vz: 0,
    yaw: 0,
    hp: def?.hp ?? 400,
    maxHp: def?.hp ?? 400,
    radius: def?.radius ?? 0.8,
    speed: def?.speed ?? 5.0,
    flying: def?.flying ?? false,
    weapon: def?.weapon ? { ...def.weapon } : null,
    empTimer: 0,
    ...u,
  };
  sim.units.push(full);
  sim.unitById?.set(full.id, full);
  return full;
}

function addBuilding(
  sim: FactionMechanicsSimLike,
  b: Partial<FactionBuildingLike> & { id: number; type: string; team: number }
): FactionBuildingLike {
  const def = BUILDINGS[b.type];
  const w = b.w ?? def?.w ?? 2;
  const h = b.h ?? def?.h ?? 2;
  const tx = b.tx ?? 20;
  const tz = b.tz ?? 20;
  const full: FactionBuildingLike = {
    kind: 'building',
    tx,
    tz,
    w,
    h,
    x: b.x ?? (tx + w * 0.5) * TILE_SIZE,
    y: 0,
    z: b.z ?? (tz + h * 0.5) * TILE_SIZE,
    hp: def?.hp ?? 1000,
    maxHp: def?.hp ?? 1000,
    buildProgress: 1.0,
    poweredOff: false,
    empTimer: 0,
    cooldown: 0,
    ...b,
  };
  sim.buildings.push(full);
  sim.buildingById?.set(full.id, full);
  return full;
}

describe('1. Ironbloom Syndicate mechanics', () => {
  test('computeFurnaceStacks counts online friendly power plants within 3 tile-gap and clamps 0..2', () => {
    const sim = createMockSim(['ironbloom', 'glassbone']);
    const factory = addBuilding(sim, { id: 1, type: 'factory', team: 0, tx: 20, tz: 20, w: 3, h: 3 });
    assert.equal(computeFurnaceStacks(sim, factory), 0);

    // 3-tile gap east: factory occupies [20..22], gap = [23,24,25], power at tx=26 -> gap 3 (counted)
    addBuilding(sim, { id: 2, type: 'power', team: 0, tx: 26, tz: 20, w: 2, h: 2 });
    assert.equal(computeFurnaceStacks(sim, factory), 1);

    // 4-tile gap south: factory occupies [20..22], power at tz=27 -> gap 4 (NOT counted)
    addBuilding(sim, { id: 3, type: 'power', team: 0, tx: 20, tz: 27, w: 2, h: 2 });
    assert.equal(computeFurnaceStacks(sim, factory), 1);

    // A 3 by 3 diagonal is over three tiles away, just as in the production preview.
    addBuilding(sim, { id: 19, type: 'power', team: 0, tx: 26, tz: 26, w: 2, h: 2 });
    assert.equal(computeFurnaceStacks(sim, factory), 1);

    // Offline power plant adjacent (NOT counted)
    addBuilding(sim, { id: 4, type: 'power', team: 0, tx: 18, tz: 20, w: 2, h: 2, poweredOff: true });
    assert.equal(computeFurnaceStacks(sim, factory), 1);

    // Two more online adjacent power plants -> clamped to 2
    addBuilding(sim, { id: 5, type: 'power', team: 0, tx: 20, tz: 17, w: 2, h: 2 });
    addBuilding(sim, { id: 6, type: 'power', team: 0, tx: 17, tz: 17, w: 2, h: 2 });
    assert.equal(computeFurnaceStacks(sim, factory), 2);

    // Non-ironbloom always returns 0
    const gbFactory = addBuilding(sim, { id: 7, type: 'factory', team: 1, tx: 40, tz: 40, w: 3, h: 3 });
    addBuilding(sim, { id: 8, type: 'power', team: 1, tx: 43, tz: 40, w: 2, h: 2 });
    assert.equal(computeFurnaceStacks(sim, gbFactory), 0);
  });

  test('triggerMoltenSlagBreach triggers on stacked/adjacent Ironbloom power plant destruction', () => {
    const sim = createMockSim(['ironbloom', 'glassbone']);
    const lonePower = addBuilding(sim, { id: 10, type: 'power', team: 0, tx: 10, tz: 10, w: 2, h: 2 });
    assert.equal(triggerMoltenSlagBreach(sim, lonePower, null), false);
    assert.equal(sim.slagPools!.length, 0);

    // Place factory adjacent to power plant and enemy unit right next to power plant
    const power2 = addBuilding(sim, { id: 11, type: 'power', team: 0, tx: 30, tz: 30, w: 2, h: 2 });
    const adjFactory = addBuilding(sim, { id: 12, type: 'factory', team: 0, tx: 33, tz: 30, w: 3, h: 3 });
    const nearbyEnemy = addUnit(sim, {
      id: 13,
      type: 'tank',
      team: 1,
      x: power2.x + 1.0,
      z: power2.z,
      hp: 500,
      maxHp: 500,
    });

    const breached = triggerMoltenSlagBreach(sim, power2, { team: 1 });
    assert.equal(breached, true);
    assert.ok(nearbyEnemy.hp < 500, 'Nearby enemy unit must take breach AoE damage');
    assert.ok(adjFactory.hp < adjFactory.maxHp, 'Adjacent building inside breach radius must take AoE damage');
    assert.equal(sim.slagPools!.length, 1);
    assert.equal(sim.slagPools![0].life, 6.0);
    assert.equal(sim.slagPools![0].dps, 14);
    assert.equal(sim.slagPools![0].slowMult, 0.75);
  });

  test('getDirectionalArmorMultiplier returns 0.75 front, 1.0 flank, 1.15 rear for Ironbloom heavy hulls', () => {
    // Facing +Z (yaw = 0 => forward vector (0, 1))
    const tank = { type: 'tank', faction: 'ironbloom', x: 10, z: 10, yaw: 0 };
    // Directly in front (+Z)
    assert.equal(getDirectionalArmorMultiplier(tank, { x: 10, z: 20 }), 0.75);
    // 55 deg off front (inside 120° arc, dot = cos(55°) ≈ 0.573 >= 0.5)
    assert.equal(
      getDirectionalArmorMultiplier(tank, {
        x: 10 + Math.sin((55 * Math.PI) / 180) * 10,
        z: 10 + Math.cos((55 * Math.PI) / 180) * 10,
      }),
      0.75
    );
    // Flank (+X, dot = 0)
    assert.equal(getDirectionalArmorMultiplier(tank, { x: 20, z: 10 }), 1.0);
    // Rear (-Z, dot = -1 <= -0.707)
    assert.equal(getDirectionalArmorMultiplier(tank, { x: 10, z: 0 }), 1.15);

    // Non-heavy hull (scout) always 1.0
    assert.equal(
      getDirectionalArmorMultiplier({ type: 'scout', faction: 'ironbloom', x: 10, z: 10, yaw: 0 }, { x: 10, z: 20 }),
      1.0
    );
    // Non-ironbloom tank always 1.0
    assert.equal(
      getDirectionalArmorMultiplier({ type: 'tank', faction: 'aurelia', x: 10, z: 10, yaw: 0 }, { x: 10, z: 20 }),
      1.0
    );
  });

  test('toggleSiegeAnchor transitions over 1.5s, applies anchor bonuses, and spawns 3.5s slag pools', () => {
    const sim = createMockSim(['ironbloom', 'glassbone']);
    const siege = addUnit(sim, { id: 20, type: 'siege', team: 0, x: 30, z: 30 });

    assert.equal(toggleSiegeAnchor(sim, 0, [20]), true);
    assert.equal(siege.anchored, false);
    assert.equal(getSiegeAnchorModifiers(siege).speedMult, 0);

    stepSiegeAnchors(sim, 0.75);
    assert.equal(siege.anchored, false);
    assert.ok(Math.abs((siege.anchorProgress ?? 0) - 0.5) < 1e-6);

    stepSiegeAnchors(sim, 0.75);
    assert.equal(siege.anchored, true);
    const mods = getSiegeAnchorModifiers(siege);
    assert.equal(mods.speedMult, 0);
    assert.equal(mods.rangeMult, 1.35);
    assert.equal(mods.splashBonus, 1.4);
    assert.equal(mods.spawnsSlagDuration, 3.5);

    const pool = spawnSiegeAnchorSlagPool(sim, siege, 48, 48);
    assert.ok(pool);
    assert.equal(pool.life, 3.5);

    // Toggle off
    assert.equal(toggleSiegeAnchor(sim, 0, 20), true);
    assert.equal(siege.anchored, false);
    stepSiegeAnchors(sim, 1.5);
    assert.equal(siege.anchorProgress, 0);
    assert.equal(getSiegeAnchorModifiers(siege).speedMult, 1.0);
  });

  test('stepSlagPoolsAndBurns damages/slows enemy ground units, scorches Vitrix roots, and ticks burns', () => {
    const sim = createMockSim(['ironbloom', 'chitin']);
    sim.slagPools!.push({
      id: 1,
      team: 0,
      x: 41,
      z: 41,
      radius: 4.5,
      life: 2.0,
      maxLife: 6.0,
      dps: 14,
      slowMult: 0.75,
    });
    const enemyGround = addUnit(sim, { id: 30, type: 'tank', team: 1, x: 41, z: 41, hp: 500, maxHp: 500 });
    const enemyAir = addUnit(sim, {
      id: 31,
      type: 'gunship',
      team: 1,
      x: 41,
      z: 41,
      hp: 350,
      maxHp: 350,
      flying: true,
    });
    const burningUnit = addUnit(sim, {
      id: 32,
      type: 'droid',
      team: 1,
      x: 90,
      z: 90,
      hp: 100,
      maxHp: 145,
      burnTimer: 1.0,
      burnDps: 20,
    });

    const tileIdx = 20 * MAP_SIZE + 20;
    sim.crystalSim!.roots[tileIdx] = 0.8;
    sim.crystalSim!.amount[tileIdx] = 30;
    sim.crystalSim!.variant[tileIdx] = CRYSTAL_VIRIDIAN;

    stepSlagPoolsAndBurns(sim, 1.0);
    assert.equal(enemyGround.hp, 500 - 14);
    assert.equal(enemyGround.slagSlowMult, 0.75);
    assert.equal(enemyAir.hp, 350, 'Air units must ignore ground slag pools');
    assert.equal(burningUnit.hp, 80);
    assert.equal(burningUnit.burnTimer, 0);
    assert.ok(sim.crystalSim!.roots[tileIdx] < 0.8, 'Slag pool must scorch Vitrix roots');
    assert.ok(sim.crystalSim!.amount[tileIdx] < 30, 'Slag pool must scorch Vitrix crystals');

    stepSlagPoolsAndBurns(sim, 1.5);
    assert.equal(sim.slagPools!.length, 0, 'Expired slag pool must be removed');
  });

  test('applyCybertruckWeldAura heals nearby damaged friendly vehicles at +6 HP/s', () => {
    const sim = createMockSim(['ironbloom', 'glassbone']);
    const scout = addUnit(sim, { id: 40, type: 'scout', team: 0, x: 50, z: 50 });
    const nearTank = addUnit(sim, { id: 41, type: 'tank', team: 0, x: 53.5, z: 50, hp: 400, maxHp: 600 });
    const farTank = addUnit(sim, { id: 42, type: 'tank', team: 0, x: 56, z: 50, hp: 400, maxHp: 600 });
    const nearDroid = addUnit(sim, { id: 43, type: 'droid', team: 0, x: 51, z: 50, hp: 100, maxHp: 145 });

    const healed = applyCybertruckWeldAura(sim, scout, 2.0);
    assert.equal(healed, 12);
    assert.equal(nearTank.hp, 412);
    assert.equal(farTank.hp, 400);
    assert.equal(nearDroid.hp, 100);
  });

  test('applyLinePiercingSabot pierces enemy units and buildings within 1.1 perpendicular distance for 0.75x damage', () => {
    const sim = createMockSim(['ironbloom', 'glassbone']);
    const rail = addUnit(sim, { id: 50, type: 'railgun', team: 0, x: 20, z: 40 });
    const primary = addUnit(sim, { id: 51, type: 'tank', team: 1, x: 40, z: 40, hp: 600, maxHp: 600 });
    const inlineUnit = addUnit(sim, { id: 52, type: 'tank', team: 1, x: 30, z: 40.9, hp: 600, maxHp: 600 });
    const offLineUnit = addUnit(sim, { id: 53, type: 'tank', team: 1, x: 30, z: 41.5, hp: 600, maxHp: 600 });
    const inlineBld = addBuilding(sim, { id: 54, type: 'turret', team: 1, x: 35, z: 40.5, hp: 800, maxHp: 800 });

    const pierced = applyLinePiercingSabot(sim, rail, UNITS.railgun.weapon, primary, 100);
    assert.deepEqual(
      pierced.sort((a, b) => a - b),
      [52, 54]
    );
    assert.equal(inlineUnit.hp, 525);
    assert.equal(inlineBld.hp, 725);
    assert.equal(offLineUnit.hp, 600);
    assert.equal(primary.hp, 600, 'Primary target is handled separately, not double-hit');
  });
});

describe('2. Glassbone Collective mechanics', () => {
  test('rebuildPhotonicLattice links online nodes <= 16 tiles and assigns harmonicTier 0..3', () => {
    const sim = createMockSim(['glassbone', 'ironbloom']);
    const yard = addBuilding(sim, { id: 1, type: 'yard', team: 0, x: 20, z: 20 });
    const pwr = addBuilding(sim, { id: 2, type: 'power', team: 0, x: 30, z: 20 });
    const relay = addBuilding(sim, { id: 3, type: 'relay_pylon', team: 0, x: 20, z: 30 });
    const obelisk = addBuilding(sim, { id: 4, type: 'obelisk', team: 0, x: 30, z: 30 });
    const farPower = addBuilding(sim, { id: 5, type: 'power', team: 0, x: 100, z: 100 });

    const links = rebuildPhotonicLattice(sim, 0);
    // 4 close nodes form a K4 (6 links); farPower has 0 links
    assert.equal(links.length, 6);
    assert.equal(sim.photonicLinks!.length, 6);
    assert.equal(yard.harmonicTier, 3);
    assert.equal(pwr.harmonicTier, 3);
    assert.equal(relay.harmonicTier, 3);
    assert.equal(obelisk.harmonicTier, 3);
    assert.equal(farPower.harmonicTier, 0);
  });

  test('stepOpticalCloak and consumeCloakBurstMult handle native stealth, Optical Veil, reveals, and fastCloak', () => {
    const sim = createMockSim(['glassbone', 'ironbloom']);
    const scout = addUnit(sim, { id: 10, type: 'scout', team: 0, x: 40, z: 40 });
    assert.equal(stepOpticalCloak(sim, scout, 2.0), false);
    assert.equal(scout.stealthed, false);
    assert.equal(stepOpticalCloak(sim, scout, 2.0), true);
    assert.equal(scout.stealthed, true);

    // First shot breaks cloak with 1.35x burst
    assert.equal(consumeCloakBurstMult(scout, null), 1.35);
    assert.equal(scout.stealthed, false);
    assert.equal(consumeCloakBurstMult(scout, null), 1.0);

    // Relic carrier cannot cloak
    const relicScout = addUnit(sim, { id: 11, type: 'scout', team: 0, x: 40, z: 40, hasRelicId: 99 });
    assert.equal(stepOpticalCloak(sim, relicScout, 5.0), false);
    assert.equal(relicScout.stealthed, false);

    // Non-stealth unit stationary inside friendly relay_pylon 10-tile Optical Veil
    addBuilding(sim, { id: 12, type: 'relay_pylon', team: 0, x: 80, z: 80 });
    const siege = addUnit(sim, { id: 13, type: 'siege', team: 0, x: 86, z: 80, vx: 0, vz: 0 });
    assert.equal(stepOpticalCloak(sim, siege, 4.0), true);
    assert.equal(siege.stealthed, true);

    // Fast Cloak doctrine: 1.8s delay and 1.50x burst
    const fastSim = createMockSim(['glassbone', 'ironbloom'], { doctrines: { 0: { fastCloak: true } } });
    const tank = addUnit(fastSim, { id: 14, type: 'tank', team: 0, x: 40, z: 40 });
    assert.equal(stepOpticalCloak(fastSim, tank, 1.8), true);
    assert.equal(consumeCloakBurstMult(tank, { fastCloak: true }), 1.5);
  });

  test('resolveGlassbonePrismRefraction amplifies with up to 2 feeders and splits to 2 (+1 with doctrine/relics) targets', () => {
    const sim = createMockSim(['glassbone', 'ironbloom'], { doctrines: { 0: { mobilePrismConduit: true } } });
    const attacker = addBuilding(sim, { id: 1, type: 'obelisk', team: 0, x: 40, z: 40 });
    const feederObelisk = addBuilding(sim, { id: 2, type: 'obelisk', team: 0, x: 46, z: 40, cooldown: 0 });
    const feederRelay = addBuilding(sim, { id: 3, type: 'relay_pylon', team: 0, x: 40, z: 48 });
    addBuilding(sim, { id: 4, type: 'relay_pylon', team: 0, x: 36, z: 40 }); // 3rd feeder ignored (max 2)

    const primary = addUnit(sim, { id: 20, type: 'tank', team: 1, x: 60, z: 40, hp: 600, maxHp: 600 });
    const sec1 = addUnit(sim, { id: 21, type: 'tank', team: 1, x: 63, z: 40, hp: 600, maxHp: 600 });
    const sec2 = addUnit(sim, { id: 22, type: 'tank', team: 1, x: 60, z: 44, hp: 600, maxHp: 600 });
    const sec3 = addUnit(sim, { id: 23, type: 'tank', team: 1, x: 64, z: 44, hp: 600, maxHp: 600 });
    const sec4 = addUnit(sim, { id: 24, type: 'tank', team: 1, x: 65, z: 45, hp: 600, maxHp: 600 });

    const res = resolveGlassbonePrismRefraction(sim, attacker, { projectile: 'prism', canHitAir: false }, primary, 100);
    assert.equal(res.feederCount, 2);
    assert.equal(res.amplifiedDmg, 150);
    assert.equal(feederObelisk.cooldown, 0.8);
    assert.equal(feederRelay.cooldown, 0);
    assert.equal(res.splitTargetIds.length, 3, '2 base splits + 1 from mobilePrismConduit');
    assert.equal(sec1.hp, 600 - 150 * 0.45);
    assert.equal(sec2.hp, 600 - 150 * 0.45);
    assert.equal(sec3.hp, 600 - 150 * 0.45);
    assert.equal(sec4.hp, 600);
    assert.equal(sim.beams!.length, 5, '2 feeder beams + 3 split beams');
    assert.equal(sim.netEvents.length, 5);
  });

  test('tryTriggerMirageDecoy spawns 6s hologram, cloaks real unit, enforces 30s cooldown, and expires', () => {
    const sim = createMockSim(['glassbone', 'ironbloom'], { doctrines: { 0: { mirageDecoy: true } } });
    const tank = addUnit(sim, { id: 30, type: 'tank', team: 0, x: 50, z: 50, hp: 300, maxHp: 600 });
    assert.equal(tryTriggerMirageDecoy(sim, tank), null, '50% HP must not trigger');

    tank.hp = 200; // < 40%
    const decoy = tryTriggerMirageDecoy(sim, tank);
    assert.ok(decoy);
    assert.equal(decoy.isDecoy, true);
    assert.equal(decoy.decoyTimer, 6.0);
    assert.equal(tank.stealthed, true);
    assert.equal(tank.mirageDecoyCooldown, 30.0);

    // Cooldown prevents immediate re-trigger
    assert.equal(tryTriggerMirageDecoy(sim, tank), null);

    // Step 6.0s -> decoy removed, cooldown decremented to 24s
    stepMirageDecoys(sim, 6.0);
    assert.equal(
      sim.units.some((u) => u.isDecoy),
      false
    );
    assert.equal(tank.mirageDecoyCooldown, 24.0);
  });
});

describe('3. Chitin Covenant mechanics', () => {
  test('cultivation clips the disk, respects occupied cells and only marks changed roots dirty', () => {
    const sim = createMockSim(['chitin']);
    addBuilding(sim, { id: 1, type: 'yard', team: 0, x: 0, z: 0 });
    const cs = sim.crystalSim!;
    const {
      rootSeedFloor,
      cultivationRadiiTiles: { yard: radius },
    } = FACTION_MECHANICS_CONSTANTS.chitin;
    cs.rootVariant![0] = CRYSTAL_VOLTAIC;
    cs.roots[1] = 1;
    const buildingGrid = new Uint8Array(MAP_SIZE * MAP_SIZE);
    sim.pathfinder = { buildingGrid };
    buildingGrid[2] = 1;
    sim.map!.walkGrid![3] = 0;
    sim.map!.inBounds = (x, z) => !(x === 4 && z === 0);
    const biomes = new Uint8Array(MAP_SIZE * MAP_SIZE);
    sim.map!.biomes = biomes;
    biomes[5] = BIOME.CONCRETE;
    biomes[6] = BIOME.ASPHALT;

    stepChitinMycelialCultivation(sim, 0.05);
    assert.equal(cs._dirty, true);
    assert.equal(cs.rootVariant![0], CRYSTAL_VOLTAIC);
    assert.equal(cs.roots[1], 1);
    assert.deepEqual(Array.from(cs.roots.slice(2, 5)), [0, 0, 0]);
    assert.equal(cs.roots[5], 0, 'Paved tiles must not briefly heal Chitin before the next crystal rebuild');
    assert.equal(cs.roots[6], 0);
    assert.ok(cs.roots[radius] >= rootSeedFloor);
    assert.equal(cs.rootVariant![radius], CRYSTAL_VIRIDIAN);
    assert.equal(cs.roots[MAP_SIZE + radius], 0);
    assert.equal(cs.roots[MAP_SIZE - 1], 0);
    cs._dirty = false;
    stepChitinMycelialCultivation(sim, 0.05);
    assert.equal(cs._dirty, false);
    buildingGrid[2] = 0;
    biomes[6] = BIOME.DIRT;
    stepChitinMycelialCultivation(sim, 0.05);
    assert.ok(cs.roots[2] >= rootSeedFloor);
    assert.ok(cs.roots[6] >= rootSeedFloor, 'Breaking up the road exposes soil for cultivation');
    assert.equal(cs._dirty, true);
  });

  test('stepChitinMycelialCultivation seeds roots, germinates Viridian crystals, and regenerates structures', () => {
    const sim = createMockSim(['chitin', 'ironbloom'], { doctrines: { 0: { voltaicImmune: true } } });
    const ref = addBuilding(sim, { id: 1, type: 'refinery', team: 0, tx: 30, tz: 30, hp: 800, maxHp: 1000 });
    const farBld = addBuilding(sim, { id: 2, type: 'turret', team: 0, tx: 80, tz: 80, hp: 500, maxHp: 800 });
    addUnit(sim, { id: 3, type: 'leviathan', team: 0, x: 120, z: 120, vx: 2.0, vz: 0 });

    // Pre-seed roots under refinery so it gets +12 HP/s; farBld has no roots (+6 HP/s)
    const refTile = sim.map!.worldToTile!(ref.x, ref.z);
    sim.crystalSim!.roots[refTile.tz * MAP_SIZE + refTile.tx] = 0.5;

    stepChitinMycelialCultivation(sim, 2.0);
    assert.equal(ref.hp, 824, 'On-roots structure heals +12 HP/s');
    assert.equal(farBld.hp, 512, 'Off-roots structure heals +6 HP/s');

    // Roots seeded within refinery radius & around moving leviathan
    const nearRefIdx = (refTile.tz + 5) * MAP_SIZE + refTile.tx;
    assert.ok(sim.crystalSim!.roots[nearRefIdx] >= 0.35);
    const leviTile = sim.map!.worldToTile!(120, 120);
    assert.ok(sim.crystalSim!.roots[(leviTile.tz + 4) * MAP_SIZE + leviTile.tx] >= 0.35);

    // With voltaicImmune (2x speed), 2.0s elapsed => 4.0s effective >= 2.5s interval -> crystal germinated!
    let crystalCount = 0;
    for (let i = 0; i < sim.crystalSim!.amount.length; i++) {
      if (sim.crystalSim!.amount[i] > 0 && sim.crystalSim!.variant[i] === CRYSTAL_VIRIDIAN) crystalCount++;
    }
    assert.ok(crystalCount >= 1, 'Expected Viridian crystal germination around Chitin refinery');
  });

  test('applyCorrosiveBile, getCorrosionDamageTakenMult, and corrosion DoT ticking', () => {
    const sim = createMockSim(['chitin', 'ironbloom']);
    const target = addUnit(sim, { id: 10, type: 'tank', team: 1, x: 40, z: 40, hp: 600, maxHp: 600 });

    assert.equal(getCorrosionDamageTakenMult(target), 1.0);
    assert.equal(applyCorrosiveBile(target, 2), 2);
    assert.equal(target.corrosionTimer, 5.0);
    assert.ok(Math.abs(getCorrosionDamageTakenMult(target) - 1.24) < 1e-6);

    assert.equal(applyCorrosiveBile(target, 5), 3, 'Capped at 3 stacks');
    assert.ok(Math.abs(getCorrosionDamageTakenMult(target) - 1.36) < 1e-6);

    // 3 stacks * 6 DPS = 18 DPS for 2s = 36 damage
    stepChitinCombatPassives(sim, 2.0);
    assert.equal(target.hp, 564);
    assert.equal(target.corrosionTimer, 3.0);

    // Expire remaining 3s (54 dmg -> hp 510)
    stepChitinCombatPassives(sim, 3.5);
    assert.equal(target.hp, 510);
    assert.equal(target.corrosionStacks, 0);
  });

  test('Mantis Stalker auto Pounce Leap and startChitinMorph 4.5s cocoon transformation', () => {
    const sim = createMockSim(['chitin', 'ironbloom']);
    const mantis = addUnit(sim, { id: 20, type: 'droid', team: 0, x: 40, z: 40 });
    const prey = addUnit(sim, { id: 21, type: 'droid', team: 1, x: 52, z: 40 });

    stepChitinCombatPassives(sim, 0.1);
    assert.ok(mantis.x > 48, 'Mantis Stalker should leap toward enemy within 7 tiles');
    assert.equal(mantis.pounceCooldown, 8.0);
    assert.ok(mantis.x < prey.x, 'Mantis must not overshoot target');

    // Morph tank -> siege
    const tank = addUnit(sim, { id: 22, type: 'tank', team: 0, x: 80, z: 80, hp: 600, maxHp: 600 });
    const creditsBefore = sim.teams[0].credits;
    const alloyBefore = sim.teams[0].alloy!;
    assert.equal(startChitinMorph(sim, 0, [22], 'siege'), true);
    assert.equal(sim.teams[0].credits, creditsBefore - (UNITS.siege.cost - UNITS.tank.cost));
    assert.equal(sim.teams[0].alloy, alloyBefore - (UNITS.siege.alloyCost - UNITS.tank.alloyCost));
    assert.ok((tank.morphProgress ?? 0) > 0);

    stepChitinCombatPassives(sim, 2.25);
    assert.equal(tank.type, 'tank');
    stepChitinCombatPassives(sim, 2.3);
    assert.equal(tank.type, 'siege');
    assert.equal(tank.morphProgress, 0);
    assert.equal(tank.morphTargetType, null);
  });

  test('spawnChitinDeathSporelings and digestChitinBiomass', () => {
    const sim = createMockSim(['chitin', 'ironbloom']);
    const chitinTank = addUnit(sim, { id: 30, type: 'tank', team: 0, x: 40, z: 40 });
    const enemy = addUnit(sim, { id: 31, type: 'tank', team: 1, x: 42, z: 40, hp: 600, maxHp: 600 });

    assert.equal(spawnChitinDeathSporelings(sim, chitinTank), true);
    assert.equal(enemy.hp, 600 - 34);
    assert.equal(enemy.corrosionStacks, 1);

    // Non-native droid only triggers with deathSporelingsAll doctrine or 2 relics
    const chitinDroid = addUnit(sim, { id: 32, type: 'droid', team: 0, x: 40, z: 40 });
    assert.equal(spawnChitinDeathSporelings(sim, chitinDroid), false);

    const docSim = createMockSim(['chitin', 'ironbloom'], { doctrines: { 0: { deathSporelingsAll: true } } });
    const docDroid = addUnit(docSim, { id: 33, type: 'droid', team: 0, x: 40, z: 40 });
    assert.equal(spawnChitinDeathSporelings(docSim, docDroid), true);

    // Biomass digestion: 20% of victim VTX cost when standing on roots/crystals
    assert.equal(digestChitinBiomass(sim, enemy, { team: 0 }), 0, 'No roots => 0 VTX');
    const tile = sim.map!.worldToTile!(enemy.x, enemy.z);
    sim.crystalSim!.roots[tile.tz * MAP_SIZE + tile.tx] = 0.5;
    const creditsBefore = sim.teams[0].credits;
    const gained = digestChitinBiomass(sim, enemy, { team: 0 });
    assert.equal(gained, Math.round(UNITS.tank.cost * 0.2));
    assert.equal(sim.teams[0].credits, creditsBefore + gained);
  });
});

describe('4. Aurelia Directorate mechanics', () => {
  test('initPersonalAegisShield and absorbPersonalShield handle 35%/50% cap, EMP 2.5x, and radiation bypass', () => {
    const sim = createMockSim(['aurelia', 'ironbloom']);
    const tank = addUnit(sim, { id: 1, type: 'tank', team: 0, hp: 600, maxHp: 600 });
    const harv = addUnit(sim, { id: 2, type: 'harvester', team: 0, hp: 880, maxHp: 880, weapon: null });
    const bld = addBuilding(sim, { id: 3, type: 'factory', team: 0, hp: 1000, maxHp: 1000 });

    assert.equal(initPersonalAegisShield(sim, tank), 210); // 35% of 600
    assert.equal(tank.shieldHp, 210);
    assert.equal(initPersonalAegisShield(sim, harv), 0, 'Non-combat unit gets no personal shield');
    assert.equal(initPersonalAegisShield(sim, bld), 350); // 35% of 1000

    // Radiation bypasses shield
    assert.equal(absorbPersonalShield(tank, 50, { isRadiation: true }), 50);
    assert.equal(tank.shieldHp, 210);

    // Standard hit: 100 absorbed, 5s regen delay
    assert.equal(absorbPersonalShield(tank, 100, { projectile: 'shell' }), 0);
    assert.equal(tank.shieldHp, 110);
    assert.equal(tank.shieldRegenDelay, 5.0);

    // EMP hit: 2.5x shield damage -> 60 raw * 2.5 = 150 shield dmg breaks remaining 110 shield
    // Raw damage absorbed = 110 / 2.5 = 44, overflow hull = 60 - 44 = 16, regen delay = 8.0
    const overflow = absorbPersonalShield(tank, 60, { projectile: 'emp' });
    assert.ok(Math.abs(overflow - 16) < 1e-6);
    assert.equal(tank.shieldHp, 0);
    assert.equal(tank.shieldRegenDelay, 8.0);

    // Doctrine 50% cap
    const docSim = createMockSim(['aurelia', 'ironbloom'], { doctrines: { 0: { shieldCap50Pct: true } } });
    const docTank = addUnit(docSim, { id: 4, type: 'tank', team: 0, hp: 600, maxHp: 600 });
    assert.equal(initPersonalAegisShield(docSim, docTank), 300);
  });

  test('stepAureliaShieldsAndDividends scales shield regen with Helios Surplus, combat regen doctrine, and dividends', () => {
    const sim = createMockSim(['aurelia', 'ironbloom'], { doctrines: { 0: { combatShieldRegen: true } } });
    sim.teams[0].powerProduced = 250;
    sim.teams[0].powerConsumed = 80; // +170 excess => Tier 2 (+35% regen, +8 VTX/s, +0.8 Alloy/s)
    const tank = addUnit(sim, { id: 1, type: 'tank', team: 0, hp: 600, maxHp: 600 });
    initPersonalAegisShield(sim, tank);
    tank.shieldHp = 0;
    tank.shieldRegenDelay = 2.0;

    const c0 = sim.teams[0].credits;
    const a0 = sim.teams[0].alloy!;
    stepAureliaShieldsAndDividends(sim, 1.0);
    // In combat delay with combatShieldRegen: 18 * 0.3 * 1.35 = 7.29
    assert.ok(Math.abs((tank.shieldHp ?? 0) - 18 * 0.3 * 1.35) < 1e-6);
    assert.equal(sim.teams[0].credits, c0 + 8);
    assert.ok(Math.abs(sim.teams[0].alloy! - (a0 + 0.8)) < 1e-6);

    // Out of combat delay: full 18 * 1.35 = 24.3/s
    tank.shieldRegenDelay = 0;
    const sBefore = tank.shieldHp!;
    stepAureliaShieldsAndDividends(sim, 1.0);
    assert.ok(Math.abs(tank.shieldHp! - (sBefore + 18 * 1.35)) < 1e-6);

    // Tier 1 (+60 excess): +4 VTX/s, 0 Alloy/s, +20% regen
    sim.teams[0].powerProduced = 140;
    sim.teams[0].powerConsumed = 80;
    const c1 = sim.teams[0].credits;
    const a1 = sim.teams[0].alloy!;
    stepAureliaShieldsAndDividends(sim, 1.0);
    assert.equal(sim.teams[0].credits, c1 + 4);
    assert.equal(sim.teams[0].alloy, a1);
  });
});

describe('5. Rustborn Nomads mechanics', () => {
  test('crate pickups preserve tie order and recheck eligibility after each upgrade', () => {
    const sim = createMockSim(['rustborn', 'ironbloom']);
    const first = addUnit(sim, { id: 1, team: 0, type: 'tank', x: 39 });
    const last = addUnit(sim, { id: 2, team: 0, type: 'tank', x: 41 });
    addUnit(sim, { id: 3, team: 0, type: 'tank', flying: true });
    addUnit(sim, { id: 4, team: 1, type: 'tank' });
    for (let i = 0; i < 3; i++) spawnScrapCrate(sim, 40, 40);
    stepRustbornScrapCratesAndBootlegPower(sim, 0.05);
    assert.equal(last.scrapTier, 2);
    assert.equal(first.scrapTier, 1);
    assert.equal(sim.scrapCrates?.length, 0);
  });

  test('spawnScrapCrate enforces 48 FIFO cap, pickup upgrades scrapTier 0->1->2, and Nitro-Core explodes', () => {
    const sim = createMockSim(['rustborn', 'ironbloom']);
    for (let i = 0; i < 52; i++) {
      spawnScrapCrate(sim, 20 + i, 20, 1);
    }
    assert.equal(sim.scrapCrates!.length, 48, 'FIFO cap must stay at 48');
    assert.equal(sim.scrapCrates![0].x, 24, 'Oldest 4 crates evicted');

    sim.scrapCrates = [];
    const tank = addUnit(sim, { id: 1, type: 'tank', team: 0, x: 50, z: 50, hp: 400, maxHp: 600 });
    spawnScrapCrate(sim, 51, 50, 1);
    stepRustbornScrapCratesAndBootlegPower(sim, 0.1);
    assert.equal(sim.scrapCrates.length, 0);
    assert.equal(tank.scrapTier, 1);
    assert.equal(tank.maxHp, 690); // 600 * 1.15
    assert.equal(tank.scrapRofMult, 1.15);

    spawnScrapCrate(sim, 50.5, 50, 1);
    stepRustbornScrapCratesAndBootlegPower(sim, 0.1);
    assert.equal(tank.scrapTier, 2);
    assert.equal(tank.maxHp, 780); // 600 * 1.30
    assert.equal(tank.scrapDmgMult, 1.25);
    assert.equal(tank.volatileNitroCore, true);

    const enemy = addUnit(sim, { id: 2, type: 'tank', team: 1, x: 52, z: 50, hp: 500, maxHp: 500 });
    assert.equal(triggerRustbornNitroCoreBlast(sim, tank), true);
    assert.equal(enemy.hp, 500 - 85);
  });

  test('Bootleg Power Siphon grants +45 Power near neutral substations or enemy powered structures', () => {
    const sim = createMockSim(['rustborn', 'ironbloom']);
    const pylonNearEnemy = addBuilding(sim, { id: 1, type: 'relay_pylon', team: 0, x: 40, z: 40 });
    const pylonIsolated = addBuilding(sim, { id: 2, type: 'relay_pylon', team: 0, x: 120, z: 120 });
    addBuilding(sim, { id: 3, type: 'power', team: 1, x: 48, z: 40 }); // 8 world units <= 5 tiles (10 world)

    stepRustbornScrapCratesAndBootlegPower(sim, 0.1);
    assert.equal(pylonNearEnemy.siphonPower, 45);
    assert.equal(pylonIsolated.siphonPower, 0);

    // Add neutral street transformer near isolated pylon
    sim.hazards = { streetTransformers: [{ id: 'st1', x: 126, z: 120, destroyed: false, hp: 200 }] };
    stepRustbornScrapCratesAndBootlegPower(sim, 0.1);
    assert.equal(pylonIsolated.siphonPower, 45);
  });

  test('awardRustbornRaidBounty pays 20% (40% under doubleRaidBounty) on enemy building/harvester kill', () => {
    const sim = createMockSim(['rustborn', 'ironbloom']);
    const enemyFactory = addBuilding(sim, { id: 1, type: 'factory', team: 1 });
    const c0 = sim.teams[0].credits;
    const a0 = sim.teams[0].alloy!;
    const res = awardRustbornRaidBounty(sim, enemyFactory, { team: 0 });
    assert.equal(res.credits, Math.round(BUILDINGS.factory.cost * 0.2));
    assert.equal(res.alloy, Math.round(BUILDINGS.factory.alloyCost * 0.2));
    assert.equal(sim.teams[0].credits, c0 + res.credits);
    assert.equal(sim.teams[0].alloy, a0 + res.alloy);

    const docSim = createMockSim(['rustborn', 'ironbloom'], { doctrines: { 0: { doubleRaidBounty: true } } });
    const enemyHarv = addUnit(docSim, { id: 2, type: 'harvester', team: 1 });
    const res2 = awardRustbornRaidBounty(docSim, enemyHarv, { team: 0 });
    assert.equal(res2.credits, Math.round(UNITS.harvester.cost * 0.4));
  });

  test('packRustbornFacility and deployRustbornTrailer pack/redeploy factory with fastPackConvoy timing', () => {
    const sim = createMockSim(['rustborn', 'ironbloom'], { doctrines: { 0: { fastPackConvoy: true } } });
    const fac = addBuilding(sim, { id: 10, type: 'factory', team: 0, tx: 25, tz: 25, hp: 500, maxHp: 1000 });
    assert.equal(packRustbornFacility(sim, 0, 10), true);
    assert.equal(fac.packDuration, 1.75);

    const spawned = stepRustbornFacilityPacking(sim, 1.75);
    assert.equal(spawned.length, 1);
    const trailer = spawned[0];
    assert.equal(trailer.packedBuildingType, 'factory');
    assert.equal(sim.buildings.length, 0);

    // Move trailer slightly and deploy back into full factory
    trailer.x = 70;
    trailer.z = 70;
    const deployed = deployRustbornTrailer(sim, 0, trailer.id);
    assert.ok(deployed);
    assert.equal(deployed.type, 'factory');
    assert.equal(sim.units.length, 0);
    assert.equal(sim.buildings.length, 1);
    assert.ok(Math.abs(deployed.hp / deployed.maxHp - 0.5) < 0.02, 'HP ratio preserved through pack/deploy');
  });

  test('fireRustbornHarpoon slows enemy vehicle -60% for 4.5s, sets 14s CD, and reels target inward', () => {
    const sim = createMockSim(['rustborn', 'ironbloom']);
    const rig = addUnit(sim, { id: 1, type: 'towrig', team: 0, x: 40, z: 40 });
    const enemyTank = addUnit(sim, { id: 2, type: 'tank', team: 1, x: 46, z: 40 });
    const enemyAir = addUnit(sim, { id: 3, type: 'gunship', team: 1, x: 44, z: 40, flying: true });

    assert.equal(fireRustbornHarpoon(sim, rig, enemyAir), false, 'Cannot harpoon flying unit');
    assert.equal(fireRustbornHarpoon(sim, rig, enemyTank), true);
    assert.equal(rig.harpoonCooldown, 14.0);
    assert.equal(enemyTank.harpoonedById, rig.id);
    assert.equal(enemyTank.harpoonTimer, 4.5);
    assert.equal(enemyTank.harpoonSlowMult, 0.4);
    assert.ok(enemyTank.x < 46, 'Initial tug reels target toward rig');

    const xAfterTug = enemyTank.x;
    stepRustbornHarpoons(sim, 1.0);
    assert.ok(enemyTank.x < xAfterTug, 'Continuous reel pulls target closer');
    assert.equal(rig.harpoonCooldown, 13.0);
  });
});

describe('6. 15 Asymmetric Commander Powers (Recon, EMP, Catalyst x 5 factions)', () => {
  test('applyFactionReconEffect applies distinct effects for all 5 factions', () => {
    // Ironbloom: Thermal vulnerability +15%
    const ib = createMockSim(['ironbloom', 'glassbone']);
    const ibTarget = addUnit(ib, { id: 1, type: 'tank', team: 1, x: 50, z: 50 });
    applyFactionReconEffect(ib, 0, 50, 50, 12, 10);
    assert.equal(getThermalVulnerabilityMult(ibTarget), 1.15);

    // Glassbone: Orbital Mirror boost on friendly units
    const gb = createMockSim(['glassbone', 'ironbloom']);
    const gbAlly = addUnit(gb, { id: 2, type: 'tank', team: 0, x: 50, z: 50 });
    applyFactionReconEffect(gb, 0, 50, 50, 12, 10);
    assert.equal(gbAlly.orbitalMirrorDmgMult, 1.2);
    assert.equal(gbAlly.orbitalMirrorRangeMult, 1.15);

    // Chitin: Prey Scent +20% chase speed
    const ch = createMockSim(['chitin', 'ironbloom']);
    const chAlly = addUnit(ch, { id: 3, type: 'droid', team: 0, x: 20, z: 20 });
    const chPrey = addUnit(ch, { id: 4, type: 'tank', team: 1, x: 50, z: 50 });
    applyFactionReconEffect(ch, 0, 50, 50, 12, 10);
    assert.ok((chPrey.preyMarkTimer ?? 0) > 0);
    assert.equal(getPreyChaseSpeedMult(chAlly), 1.2);

    // Aurelia: Regulatory Freeze (-25% enemy queue speed)
    const au = createMockSim(['aurelia', 'ironbloom']);
    addBuilding(au, { id: 5, type: 'factory', team: 1, x: 50, z: 50 });
    applyFactionReconEffect(au, 0, 50, 50, 12, 10);
    assert.equal(au.teams[1].regulatoryFreezeMult, 0.75);
    assert.equal(au.teams[1].regulatoryFreezeTimer, 10);

    // Rustborn: Bounty Mark (+50 VTX / +20 Alloy + Scrap Crate on kill)
    const rb = createMockSim(['rustborn', 'ironbloom']);
    const rbTarget = addUnit(rb, { id: 6, type: 'tank', team: 1, x: 50, z: 50 });
    applyFactionReconEffect(rb, 0, 50, 50, 12, 10);
    assert.equal(rbTarget.bountyMarkTeam, 0);
    const bounty = claimRustbornBountyMark(rb, rbTarget);
    assert.deepEqual(bounty, { credits: 50, alloy: 20 });
    assert.equal(rb.scrapCrates!.length, 1);
  });

  test('applyFactionEmpEffect applies distinct effects for all 5 factions', () => {
    // Ironbloom: 6s magnetic ground slow
    const ib = createMockSim(['ironbloom', 'glassbone']);
    const ibEnemy = addUnit(ib, { id: 1, type: 'tank', team: 1, x: 50, z: 50 });
    applyFactionEmpEffect(ib, 0, 50, 50, 10, 5);
    assert.equal(ibEnemy.magneticSlowTimer, 6.0);
    assert.equal(ibEnemy.magneticSlowMult, 0.5);

    // Glassbone: enemy sight reduction + instant ally cloak
    const gb = createMockSim(['glassbone', 'ironbloom']);
    const gbAlly = addUnit(gb, { id: 2, type: 'tank', team: 0, x: 50, z: 50, stealthed: false });
    const gbEnemy = addUnit(gb, { id: 3, type: 'tank', team: 1, x: 52, z: 50 });
    applyFactionEmpEffect(gb, 0, 50, 50, 10, 5);
    assert.equal(gbAlly.stealthed, true);
    assert.equal(gbEnemy.sightJamMult, 0.45);

    // Chitin: bio-static healing + 2 Corrosive Bile stacks
    const ch = createMockSim(['chitin', 'ironbloom']);
    const chAlly = addUnit(ch, { id: 4, type: 'tank', team: 0, x: 50, z: 50, hp: 300, maxHp: 600 });
    const chEnemy = addUnit(ch, { id: 5, type: 'tank', team: 1, x: 52, z: 50 });
    applyFactionEmpEffect(ch, 0, 50, 50, 10, 5);
    assert.equal(chAlly.hp, 365);
    assert.equal(chEnemy.corrosionStacks, 2);

    // Aurelia: global-FoW orbital EMP column + 100% shield strip
    const au = createMockSim(['aurelia', 'aurelia']);
    const auEnemy = addUnit(au, { id: 6, type: 'tank', team: 1, x: 50, z: 50, shieldHp: 210, maxShieldHp: 210 });
    applyFactionEmpEffect(au, 0, 50, 50, 10, 5);
    assert.equal(auEnemy.shieldHp, 0);
    assert.equal(auEnemy.empTimer, 5);
    assert.equal(au.reconZones!.length, 1);

    // Rustborn: 100% shield strip + 2.5-tile inward magnetic pull
    const rb = createMockSim(['rustborn', 'aurelia']);
    const rbEnemy = addUnit(rb, { id: 7, type: 'tank', team: 1, x: 58, z: 50, shieldHp: 210, maxShieldHp: 210 });
    applyFactionEmpEffect(rb, 0, 50, 50, 10, 5);
    assert.equal(rbEnemy.shieldHp, 0);
    assert.equal(rbEnemy.x, 53, 'Pulled 2.5 tiles (5 world units) inward toward (50, 50)');
  });

  test('applyFactionCatalystEffect applies distinct superweapons for all 5 factions', () => {
    // Ironbloom: 520 slag-hammer + -40% wall armor fracture + 4 Voltaic vents
    const ib = createMockSim(['ironbloom', 'glassbone']);
    const enemyWall = addBuilding(ib, { id: 1, type: 'wall', team: 1, x: 60, z: 60, hp: 1000, maxHp: 1000 });
    const ibRes = applyFactionCatalystEffect(ib, 0, 60, 60, { radiusTiles: 3.75, damage: 420 });
    assert.equal(ibRes.seededVents, 4);
    assert.equal(enemyWall.armorFractureReduction, 0.4);
    assert.ok(enemyWall.hp < 500, 'Slag-hammer deals 520+ fractured damage');
    let voltaicCount = 0;
    for (let i = 0; i < ib.crystalSim!.variant.length; i++) {
      if (ib.crystalSim!.variant[i] === CRYSTAL_VOLTAIC && ib.crystalSim!.amount[i] > 0) voltaicCount++;
    }
    assert.equal(voltaicCount, 4);

    // Glassbone: sweeping 11-tile vector laser line
    const gb = createMockSim(['glassbone', 'ironbloom']);
    addBuilding(gb, { id: 10, type: 'yard', team: 0, x: 20, z: 60 });
    const onLine = addUnit(gb, { id: 11, type: 'tank', team: 1, x: 70, z: 60, hp: 600, maxHp: 600 });
    const offLine = addUnit(gb, { id: 12, type: 'tank', team: 1, x: 60, z: 70, hp: 600, maxHp: 600 });
    const gbRes = applyFactionCatalystEffect(gb, 0, 60, 60, { radiusTiles: 3.75, damage: 420 });
    assert.equal(gbRes.hits, 1);
    assert.equal(onLine.hp, 180);
    assert.equal(offLine.hp, 600);
    assert.equal(gb.beams!.length, 1);

    // Chitin: Vitrix crystal bed terraforming + 6 volatile broodling bursts
    const ch = createMockSim(['chitin', 'ironbloom']);
    const chEnemy = addUnit(ch, { id: 20, type: 'tank', team: 1, x: 64, z: 60, hp: 600, maxHp: 600 });
    const chRes = applyFactionCatalystEffect(ch, 0, 60, 60, { radiusTiles: 3.75, damage: 420 });
    assert.ok(chRes.hits >= 1);
    assert.ok(chEnemy.hp < 600);
    assert.ok((chEnemy.corrosionStacks ?? 0) >= 1);
    const cTile = ch.map!.worldToTile!(60, 60);
    assert.ok(ch.crystalSim!.roots[cTile.tz * MAP_SIZE + cTile.tx] >= 0.9);
    assert.ok(ch.crystalSim!.amount[cTile.tz * MAP_SIZE + cTile.tx] >= 45);

    // Aurelia: 3-shot tracking pinpoint orbital lances on highest-value targets
    const au = createMockSim(['aurelia', 'ironbloom']);
    const levi = addUnit(au, { id: 30, type: 'leviathan', team: 1, x: 65, z: 60, hp: 2000, maxHp: 2000 });
    const rail = addUnit(au, { id: 31, type: 'railgun', team: 1, x: 58, z: 62, hp: 740, maxHp: 740 });
    const tank = addUnit(au, { id: 32, type: 'tank', team: 1, x: 60, z: 58, hp: 600, maxHp: 600 });
    const droid = addUnit(au, { id: 33, type: 'droid', team: 1, x: 61, z: 61, hp: 145, maxHp: 145 });
    const lanceDmg = FACTION_MECHANICS_CONSTANTS.aurelia.catalystLanceDamage;
    const auRes = applyFactionCatalystEffect(au, 0, 60, 60, { radiusTiles: 3.75, damage: 800 });
    assert.equal(auRes.lancesFired, 3);
    assert.equal(levi.hp, 2000 - lanceDmg);
    assert.equal(rail.hp, 740 - lanceDmg);
    assert.equal(tank.hp, 600 - lanceDmg);
    assert.equal(droid.hp, 145, 'Lowest-value droid ignored in favor of top 3 high-value targets');

    // Rustborn: 14-shell staggered cluster barrage + crater mines
    const rb = createMockSim(['rustborn', 'ironbloom']);
    const rbEnemy = addUnit(rb, { id: 40, type: 'tank', team: 1, x: 60, z: 60, hp: 600, maxHp: 600 });
    const rbRes = applyFactionCatalystEffect(rb, 0, 60, 60, { radiusTiles: 3.75, damage: 420 });
    assert.equal(rbRes.shellsFired, 14);
    assert.equal(rbRes.minesPlaced, 6);
    assert.ok(rbEnemy.hp < 600);
    assert.equal(rb.craterMines!.length, 6);

    // Crater mine triggers when enemy steps on it
    const firstMine = rb.craterMines![0];
    const walker = addUnit(rb, { id: 41, type: 'tank', team: 1, x: firstMine.x, z: firstMine.z, hp: 500, maxHp: 500 });
    stepRustbornCraterMines(rb, 0.1);
    assert.equal(walker.hp, 500 - 75);
    assert.equal(rb.craterMines!.length, 5);
  });
});

describe('7. Unified tick driver, mixin facade, and determinism', () => {
  test('stepFactionMechanics & factionMechanicsMethods run deterministically across identical seeds', () => {
    assert.equal(FACTION_MECHANICS_CONSTANTS.ironbloom.furnaceMaxStacks, 2);
    assert.equal(typeof factionMechanicsMethods.toggleSiegeAnchor, 'function');
    assert.equal(typeof factionMechanicsMethods.rebuildPhotonicLattice, 'function');
    assert.equal(typeof factionMechanicsMethods.startChitinMorph, 'function');
    assert.equal(typeof factionMechanicsMethods.packRustbornFacility, 'function');
    assert.equal(typeof factionMechanicsMethods.deployRustbornTrailer, 'function');
    assert.equal(typeof factionMechanicsMethods.fireRustbornHarpoon, 'function');

    const runScenario = () => {
      const sim = createMockSim(['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'], { seed: 9001 });
      addUnit(sim, { id: 1, type: 'scout', team: 0, x: 30, z: 30 });
      addUnit(sim, { id: 2, type: 'tank', team: 0, x: 32, z: 30, hp: 400, maxHp: 600 });
      addUnit(sim, { id: 3, type: 'scout', team: 1, x: 60, z: 60 });
      addBuilding(sim, { id: 4, type: 'refinery', team: 2, tx: 45, tz: 45, hp: 700, maxHp: 1000 });
      const auTank = addUnit(sim, { id: 5, type: 'tank', team: 3, x: 90, z: 90, hp: 600, maxHp: 600 });
      initPersonalAegisShield(sim, auTank);
      auTank.shieldHp = 100;
      spawnScrapCrate(sim, 120, 120, 1);
      addUnit(sim, { id: 6, type: 'tank', team: 4, x: 121, z: 120, hp: 500, maxHp: 600 });

      for (let i = 0; i < 40; i++) {
        stepFactionMechanics(sim, 0.05);
      }
      return {
        ibTankHp: sim.unitById!.get(2)!.hp,
        gbCloak: sim.unitById!.get(3)!.cloakTimer,
        chRefHp: sim.buildingById!.get(4)!.hp,
        auShield: auTank.shieldHp,
        rbTier: sim.unitById!.get(6)!.scrapTier,
      };
    };

    const a = runScenario();
    const b = runScenario();
    assert.deepEqual(a, b);
    assert.ok(Number.isFinite(a.ibTankHp) && a.ibTankHp > 400);
    assert.ok(Number.isFinite(a.auShield!) && a.auShield! > 100);
    assert.equal(a.rbTier, 1);
  });
});
