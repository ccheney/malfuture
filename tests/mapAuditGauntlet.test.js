import { describe, expect, test } from 'vitest';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import {
  GAUNTLET_MAPS,
  GAUNTLET_MAP_BY_ID,
  GAUNTLET_MAP_CATALOG,
  MAP_CATALOG,
  MAPS,
  SIM_DT,
  getMapsForMode,
} from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { auditGauntletMap, auditMap } from '../src/game/map/mapAudit.js';
import { GAUNTLET_MAP_SEEDS } from '../src/game/map/presetsGauntlet.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { computeSimCheckpointHash } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';
import { assertCoverRows } from './mapAuditCoverShared.js';
import {
  SWEEP_DISTRICT_KERB_ACCENT_SHARE_CEILING,
  assertPhase1Rows,
  assertPhase2aRows,
  assertPhase2bRows,
  assertPhase3Rows,
  assertPhase5Rows,
} from './mapAuditShared.js';

const GAUNTLET_IDS = ['gauntlet_blackout', 'gauntlet_cryo_pass', 'gauntlet_causeway'];
const PLAYER_COUNTS = [1, 2];

function makeGauntletSlots(players = 1) {
  if (players === 2) {
    return [
      { slotIndex: 0, isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
      { slotIndex: 1, isHuman: true, faction: 'aurelia', allianceTeam: 1 },
      { slotIndex: 2, isHuman: false, faction: 'glassbone', allianceTeam: 2 },
    ];
  }
  return [
    { slotIndex: 0, isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
    { slotIndex: 1, isHuman: false, faction: 'glassbone', allianceTeam: 2 },
  ];
}

describe('Tactical Gauntlet Curated Puzzle Operations (#211)', () => {
  test('catalog isolation preserves 21 skirmish presets and surfaces tactical_gauntlet maps via getMapsForMode', () => {
    const skirmishPresets = MAP_CATALOG.filter((m) => m.id !== 'procedural');
    expect(skirmishPresets.length).toBe(21);
    for (const id of GAUNTLET_IDS) {
      expect(skirmishPresets.some((m) => m.id === id)).toBe(false);
    }

    expect(GAUNTLET_MAPS.map((m) => m.id)).toEqual(GAUNTLET_IDS);
    expect(GAUNTLET_MAP_CATALOG.map((m) => m.id)).toEqual(GAUNTLET_IDS);

    for (const id of GAUNTLET_IDS) {
      const meta = GAUNTLET_MAP_BY_ID[id];
      expect(meta).toBeDefined();
      expect(MAPS[id]).toBeDefined();
      expect(meta.modeTags).toEqual(['tactical_gauntlet']);
      expect(meta.configurablePlayers).toEqual([1, 2]);
      expect(meta.supportedPlayers).toEqual([1, 2]);
      expect(meta.size).toBe(MAP_SIZE);
    }

    const gauntletMaps = getMapsForMode('tactical_gauntlet');
    expect(gauntletMaps.map((m) => m.id)).toEqual(GAUNTLET_IDS);

    expect(getMapsForMode('skirmish').some((m) => GAUNTLET_IDS.includes(m.id))).toBe(false);
    expect(getMapsForMode('siege_protocol').some((m) => GAUNTLET_IDS.includes(m.id))).toBe(false);
    expect(getMapsForMode('monolith_siege').some((m) => GAUNTLET_IDS.includes(m.id))).toBe(false);
    expect(getMapsForMode('nomadic_mcv').some((m) => GAUNTLET_IDS.includes(m.id))).toBe(false);
  });

  test('deterministic generation at 192x192 across 1P Solo and 2P Co-op for all 3 operations', () => {
    for (const id of GAUNTLET_IDS) {
      for (const players of PLAYER_COUNTS) {
        const a = generateMap(id, GAUNTLET_MAP_SEEDS[id], { players });
        const b = generateMap(id, GAUNTLET_MAP_SEEDS[id], { players });
        expect(a.size).toBe(MAP_SIZE);
        expect(a.gauntlet).toBe(true);
        expect(a.spawns).toEqual(b.spawns);
        expect(a.heights).toEqual(b.heights);
        expect(a.biomes).toEqual(b.biomes);
        expect(a.gauntletScript).toEqual(b.gauntletScript);
        expect(a.coverFields?.length).toBe(b.coverFields?.length);
      }
    }
  });

  for (const mapId of GAUNTLET_IDS) {
    describe(`${mapId}`, () => {
      test('passes core mapAudit, auditGauntletMap, and cover fairness invariants', () => {
        const map = generateMap(mapId, undefined, { players: 2 });
        const report = auditMap(map);
        const gReport = auditGauntletMap(map);
        const key = mapId;

        expect(map.size).toBe(MAP_SIZE);
        expect(map.gauntlet).toBe(true);
        expect(map.spawns.length).toBe(2);

        // Core mapAudit invariants
        expect(report.walkableConnectedSpawns, `${key} walkable spawns`).toBe(2);
        expect(report.roadEndsNotAtPlace, `${key} roadEndsNotAtPlace`).toBe(0);
        expect(report.orphanAsphaltFragments, `${key} orphanAsphaltFragments`).toBe(0);
        expect(report.asphaltOnWaterNoStructure, `${key} asphaltOnWaterNoStructure`).toBe(0);
        assertPhase1Rows(key, report);
        assertPhase2aRows(key, report, { lowerBounds: true });
        assertPhase2bRows(key, report, { cutCrossings: true, maxDiff: 1.5 });
        expect(report.anchorFairness.unreachableAnchorsCount, `${key} unreachableAnchors`).toBe(0);
        assertPhase3Rows(key, report, { ceiling: SWEEP_DISTRICT_KERB_ACCENT_SHARE_CEILING });
        assertPhase5Rows(key, report);
        assertCoverRows(key, map, report, true);

        // Gauntlet audit invariants
        expect(gReport.hasGauntletScript, `${key} hasGauntletScript`).toBe(true);
        expect(gReport.sectorsCount, `${key} sectorsCount`).toBeGreaterThanOrEqual(3);
        expect(gReport.unreachableSectorsCount, `${key} unreachableSectorsCount`).toBe(0);
        expect(gReport.checkpointsCount, `${key} checkpointsCount`).toBeGreaterThanOrEqual(2);
        expect(gReport.unreachableCheckpointsCount, `${key} unreachableCheckpointsCount`).toBe(0);
        expect(gReport.primaryObjectivesCount, `${key} primaryObjectivesCount`).toBeGreaterThanOrEqual(2);
        expect(gReport.secondaryObjectivesCount, `${key} secondaryObjectivesCount`).toBeGreaterThanOrEqual(1);
        expect(gReport.unreachableObjectivesCount, `${key} unreachableObjectivesCount`).toBe(0);
        expect(gReport.patrolRoutesCount, `${key} patrolRoutesCount`).toBeGreaterThanOrEqual(2);
        expect(gReport.invalidPatrolRoutesCount, `${key} invalidPatrolRoutesCount`).toBe(0);
        expect(gReport.invalidBuildingPlacementsCount, `${key} invalidBuildingPlacementsCount`).toBe(0);
        expect(gReport.powerLinksCount, `${key} powerLinksCount`).toBeGreaterThanOrEqual(1);
        expect(gReport.brokenPowerLinksCount, `${key} brokenPowerLinksCount`).toBe(0);
        expect(gReport.blackoutObjectivesCount, `${key} blackoutObjectivesCount`).toBeGreaterThanOrEqual(1);
        expect(gReport.unlinkedBlackoutObjectivesCount, `${key} unlinkedBlackoutObjectivesCount`).toBe(0);
        expect(gReport.cachesCount, `${key} cachesCount`).toBeGreaterThanOrEqual(2);
        expect(gReport.unreachableCachesCount, `${key} unreachableCachesCount`).toBe(0);
        expect(gReport.unreachableBlownBridgeKiosksCount, `${key} unreachableBlownBridgeKiosksCount`).toBe(0);
      });

      for (const players of PLAYER_COUNTS) {
        test(`bootstraps Simulation in Tactical Gauntlet (${players}P) with zero-base rules, sector director, Save/Restore & NetSync`, () => {
          const map = generateMap(mapId, undefined, { players });
          const simA = new Simulation(map, {
            enableAI: true,
            seed: map.seed,
            gameMode: 'tactical_gauntlet',
            slots: makeGauntletSlots(players),
            gauntletConfig: {
              loadout: players === 2 ? 'stealth_specops' : 'combined_arms',
            },
          });
          const simB = new Simulation(generateMap(mapId, undefined, { players }), {
            enableAI: true,
            seed: map.seed,
            gameMode: 'tactical_gauntlet',
            slots: makeGauntletSlots(players),
            gauntletConfig: {
              loadout: players === 2 ? 'stealth_specops' : 'combined_arms',
            },
          });

          expect(simA.aiControllers.length).toBe(0);
          expect(simA.tacticalGauntlet).not.toBeNull();
          const tg = simA.tacticalGauntlet;
          const st = tg.getState();
          expect(st.active).toBe(true);
          expect(st.config.operationId).toBe(mapId);
          expect(st.playerTeams.length).toBe(players);
          expect(st.hostileTeams.length).toBe(1);
          expect(st.primaryTotal).toBeGreaterThanOrEqual(2);
          expect(st.checkpoints.length).toBeGreaterThanOrEqual(2);
          expect(tg.getAllSectors().length).toBeGreaterThanOrEqual(3);

          // Every player starts with zero Yards and valid Strike Loadout slice
          for (const pTeam of st.playerTeams) {
            expect(simA.buildings.some((b) => b.team === pTeam && b.type === 'yard')).toBe(false);
            expect(simA.units.some((u) => u.team === pTeam && u.hp > 0)).toBe(true);
          }

          // Scripted building placements all landed cleanly on the map
          const expectedBuildings = (map.gauntletScript.enemyPlacements || []).filter(
            (p) => p.kind === 'building' || p.kind === 'sleeper'
          );
          const hostileTeam = st.hostileTeams[0];
          const placedHostile = simA.buildings.filter((b) => b.team === hostileTeam && b.hp > 0);
          expect(placedHostile.length).toBe(expectedBuildings.length);

          // Step deterministically & verify Save/Restore + NetSync parity
          for (let i = 0; i < 30; i++) {
            simA.step(SIM_DT);
            simB.step(SIM_DT);
          }
          expect(computeSimCheckpointHash(simA)).toBe(computeSimCheckpointHash(simB));

          const saved = JSON.parse(JSON.stringify(simA.serializeState()));
          const restored = new Simulation(generateMap(mapId, undefined, { players }), {
            enableAI: true,
            seed: map.seed,
          });
          expect(restored.restoreState(saved)).toBe(true);
          expect(computeSimCheckpointHash(restored)).toBe(computeSimCheckpointHash(simA));

          const guest = new Simulation(generateMap(mapId, undefined, { players }), {
            enableAI: false,
            seed: map.seed,
            gameMode: 'tactical_gauntlet',
            slots: makeGauntletSlots(players),
            isNetClient: true,
          });
          const snap = JSON.parse(JSON.stringify(simA.packNetSnapshot(0)));
          snap.netSeq = 1;
          expect(guest.applyNetSnapshot(snap, 0)).toBe(true);
          expect(guest.tacticalGauntlet.getAllSectors()).toEqual(tg.getAllSectors());

          // Step further and verify delta NetSync + Replay v2 keyframe round-trip
          const kf = simA.captureKeyframe();
          simA.step(SIM_DT);
          const delta = JSON.parse(JSON.stringify(simA.packNetSnapshot(0, snap)));
          const rebuilt = reconstructFullNetSnapshot(snap, delta);
          expect(guest.applyNetSnapshot(rebuilt, 1)).toBe(true);
          expect(guest.tacticalGauntlet.getState().elapsedSec).toBe(tg.getState().elapsedSec);
          expect(simA.restoreKeyframe(kf)).toBe(true);
        });
      }
    });
  }

  test('gauntlet_blackout: neon-night, Bio-Park stealth, Transformer EMP stun, power blackout & Sapper canal bridge hack', () => {
    const map = generateMap('gauntlet_blackout', undefined, { players: 1 });
    expect(map.theme).toBe('megacity');
    expect(map.forceNight).toBe(true);
    expect(map.neonRain).toBe(true);
    expect(map.stealthParks.length).toBeGreaterThanOrEqual(2);
    expect(map.streetTransformers.length).toBeGreaterThanOrEqual(2);

    const sim = new Simulation(map, {
      enableAI: true,
      seed: map.seed,
      gameMode: 'tactical_gauntlet',
      slots: makeGauntletSlots(1),
      gauntletConfig: { loadout: 'combined_arms' },
    });
    const tg = sim.tacticalGauntlet;

    // 1. Detonating outer Street Transformer stuns nearby Flak Bunker (turret)
    const tf0 = sim.hazards.streetTransformers[0];
    expect(tf0).toBeDefined();
    const res = sim.hazards.damageTransformer(tf0.id, 9999, { team: 0 });
    expect(res?.destroyed).toBe(true);
    const stunnedTurret = sim.buildings.find((b) => b.team === 1 && b.type === 'turret' && (b.empTimer || 0) > 0);
    expect(stunnedTurret).toBeDefined();

    // 2. Cutting Sector 2 power substations blacks out Sector 3 Prism Obelisks & Aegis Domes
    const innerObelisk = sim.buildings.find((b) => b.team === 1 && b.type === 'obelisk');
    const innerDome = sim.buildings.find((b) => b.team === 1 && b.type === 'aegis_dome');
    expect(innerObelisk && innerDome).toBeTruthy();
    expect(innerObelisk.poweredOff).toBe(false);
    expect(innerDome.poweredOff).toBe(false);

    const subPowers = sim.buildings.filter(
      (b) => b.team === 1 && b.type === 'power' && Math.hypot(b.x - innerObelisk.x, b.z - innerObelisk.z) > 20
    );
    expect(subPowers.length).toBeGreaterThanOrEqual(1);
    for (const pwr of subPowers) {
      sim.damageBuilding(pwr, 9999, null);
    }
    sim._cleanupDead();
    sim.step(SIM_DT);

    expect(tg.getSectorState('sec_substation_grid').blackedOut).toBe(true);
    expect(innerObelisk.poweredOff).toBe(true);
    expect(innerObelisk.lowPower).toBe(true);
    expect(innerDome.poweredOff).toBe(true);
    expect(innerDome.lowPower).toBe(true);

    // 3. Blown canal bridge starts destroyed and Sapper hacks it into a live Holo-Bridge
    const blownBridge = sim.worldMechanics.bridges.find((b) => b.state === 'destroyed');
    expect(blownBridge).toBeDefined();
    const sapper = sim.units.find((u) => u.team === 0 && u.type === 'engineer');
    expect(sapper).toBeDefined();
    sapper.x = blownBridge.kioskX;
    sapper.z = blownBridge.kioskZ;
    const hacked = sim.worldMechanics.hackBridge(sapper, blownBridge.id);
    expect(hacked?.state).toBe('holo');
    expect(map.walkGrid[blownBridge.tiles[0].idx]).toBe(1);

    // 4. Decapitating Megaplex Command Citadel completes primary objectives & triggers victory
    const citadel = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
    expect(citadel).toBeDefined();
    sim.damageBuilding(citadel, 99999, null);
    sim._cleanupDead();
    sim.step(SIM_DT);

    expect(tg.getState().allPrimaryComplete).toBe(true);
    expect(tg.getState().outcome).toBe('victory');
    expect(sim.gameOver).toBe(true);
  });

  test('gauntlet_cryo_pass: wasteland badlands, Cover Fields, Cryo-Coolant armor patrols (-40% speed), mid-canyon landmarks & boss Leviathan', () => {
    const map = generateMap('gauntlet_cryo_pass', undefined, { players: 1 });
    expect(map.theme).toBe('wasteland');
    expect(map.coverFields.length).toBeGreaterThanOrEqual(1);
    expect(map.cryoLeaks.length).toBeGreaterThanOrEqual(4);
    expect(map.garrisons.length).toBeGreaterThanOrEqual(4);

    const sim = new Simulation(map, {
      enableAI: true,
      seed: map.seed,
      gameMode: 'tactical_gauntlet',
      slots: makeGauntletSlots(1),
      gauntletConfig: { loadout: 'heavy_breacher' },
    });
    const tg = sim.tacticalGauntlet;

    // 1. Garrison Strongpoints start occupied by hostile infantry
    const occupiedGarrisons = sim.worldMechanics.garrisons.filter((g) => g.occupants.length > 0);
    expect(occupiedGarrisons.length).toBeGreaterThanOrEqual(1);

    // 2. Patrolling armor / Siege Strider entering a Cryo-Coolant Leak receives cryo chill (-40% speed)
    const cryo0 = sim.hazards.cryoLeaks[0];
    const siege = sim.units.find((u) => u.team === 1 && u.type === 'siege');
    expect(cryo0 && siege).toBeTruthy();
    siege.x = cryo0.x;
    siege.z = cryo0.z;
    sim.step(SIM_DT);
    expect(siege.inCryoLeak).toBe(true);
    expect(siege.cryoChillTimer).toBeGreaterThan(0);

    // 3. Claim mid-canyon nano_gantry & skydrop_pad, defeat boss Leviathan & destroy Canyon Citadel -> victory
    const sapper = sim.units.find((u) => u.team === 0 && u.type === 'engineer');
    const gantry = sim.worldMechanics.techLandmarks.find((l) => l.type === 'nano_gantry');
    const skydrop = sim.worldMechanics.techLandmarks.find((l) => l.type === 'skydrop_pad');
    expect(sapper && gantry && skydrop).toBeTruthy();

    sapper.x = gantry.x;
    sapper.z = gantry.z;
    expect(sim.worldMechanics.captureLandmark(sapper, gantry.id)?.owner).toBe(0);
    sapper.x = skydrop.x;
    sapper.z = skydrop.z;
    expect(sim.worldMechanics.captureLandmark(sapper, skydrop.id)?.owner).toBe(0);

    const boss = sim.units.find((u) => u.team === 1 && u.type === 'leviathan');
    const canyonYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
    expect(boss && canyonYard).toBeTruthy();
    sim.damageUnit(boss, 99999, null);
    sim.damageBuilding(canyonYard, 99999, null);
    sim._cleanupDead();
    sim.step(SIM_DT);

    expect(tg.getState().allPrimaryComplete).toBe(true);
    expect(tg.getState().outcome).toBe('victory');
  });

  test('gauntlet_causeway: acid_marsh archipelago, skimmer water flanks, blown Holo-Bridges, Sleepers, Vault caches & Catalyst Cannon array', () => {
    const map = generateMap('gauntlet_causeway', undefined, { players: 2 });
    expect(map.theme).toBe('acid_marsh');
    expect(map.bridges.length).toBeGreaterThanOrEqual(4);
    expect(map.vaultSpawns.length).toBeGreaterThanOrEqual(3);

    const sim = new Simulation(map, {
      enableAI: true,
      seed: map.seed,
      gameMode: 'tactical_gauntlet',
      slots: makeGauntletSlots(2),
      gauntletConfig: { loadout: 'stealth_specops' },
    });
    const tg = sim.tacticalGauntlet;

    // 1. Mid-sea caches (nano_kit, combat_chip, droid_squad) + Vaults present
    const cacheKinds = new Set(sim.caches.caches.map((c) => c.kind));
    expect(cacheKinds.has('nano_kit')).toBe(true);
    expect(cacheKinds.has('combat_chip')).toBe(true);
    expect(cacheKinds.has('droid_squad')).toBe(true);
    expect(sim.caches.vaults.length).toBeGreaterThanOrEqual(3);

    // 2. Armed stealthed Sleeper Ambush Pods present
    const armedSleepers = sim.sleepers.sleepers.filter((s) => s.state === 'armed' && s.stealthed);
    expect(armedSleepers.length).toBeGreaterThanOrEqual(2);

    // 3. Blown Holo-Bridges start destroyed and Sapper can repair them into Holo-Bridges
    const blownBridges = sim.worldMechanics.bridges.filter((b) => b.state === 'destroyed');
    expect(blownBridges.length).toBe(2);
    const sapper = sim.units.find((u) => u.team === 0 && u.type === 'engineer');
    expect(sapper).toBeDefined();
    sapper.x = blownBridges[0].kioskX;
    sapper.z = blownBridges[0].kioskZ;
    expect(sim.worldMechanics.hackBridge(sapper, blownBridges[0].id)?.state).toBe('holo');

    // 4. Skimmers can cross deep acid/water channels to flank island relays
    const skimmer = sim.units.find((u) => u.team === 0 && u.type === 'skimmer');
    expect(skimmer).toBeDefined();
    const waterTileIdx = map.biomes.findIndex((b) => b === 6 || b === 4);
    expect(waterTileIdx).toBeGreaterThanOrEqual(0);
    const wTx = waterTileIdx % MAP_SIZE;
    const wTz = Math.floor(waterTileIdx / MAP_SIZE);
    expect(sim.pathfinder.isTileWalkable(wTx, wTz, { movementClass: 'hover' })).toBe(true);
    expect(sim.pathfinder.isTileWalkable(wTx, wTz, { movementClass: 'ground' })).toBe(false);

    // 5. Capture 2 island relays + demolish Catalyst Cannon array (superweapons) -> victory
    const relays = sim.salvageNodes.slice(0, 2);
    expect(relays.length).toBe(2);
    for (const sn of relays) {
      sn.owner = 0;
    }
    const cannons = sim.buildings.filter((b) => b.team === 2 && b.type === 'superweapon');
    expect(cannons.length).toBe(2);
    for (const c of cannons) {
      sim.damageBuilding(c, 99999, null);
    }
    sim._cleanupDead();
    sim.step(SIM_DT);

    expect(tg.getState().allPrimaryComplete).toBe(true);
    expect(tg.getState().outcome).toBe('victory');
    expect(TILE_SIZE).toBe(2);
  });
});
