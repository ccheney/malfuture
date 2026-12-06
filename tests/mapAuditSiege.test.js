import { describe, expect, test } from 'vitest';
import {
  BUILDINGS,
  MAP_CATALOG,
  MAPS,
  SIEGE_MAPS,
  SIEGE_MAP_BY_ID,
  SIEGE_MAP_CATALOG,
  SIM_DT,
  getMapsForMode,
} from '../src/game/config.js';
import { MAP_SIZE } from '../src/engine/math.js';
import { BIOME, generateMap } from '../src/game/mapGen.js';
import { auditMap, auditSiegeMap } from '../src/game/map/mapAudit.js';
import { SIEGE_CITADEL_HEIGHT, SIEGE_MAP_SEEDS } from '../src/game/map/presetsSiege.js';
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

const SIEGE_IDS = ['monolith_citadel', 'iron_bastion'];
const SPLITS = [
  { label: '1v1', players: 2, siegeSplit: '1v1', defCount: 1, atkCount: 1 },
  { label: '1v2', players: 3, siegeSplit: '1v2', defCount: 1, atkCount: 2 },
  { label: '2v2', players: 4, siegeSplit: '2v2', defCount: 2, atkCount: 2 },
  { label: '1v3', players: 4, siegeSplit: '1v3', defCount: 1, atkCount: 3 },
];

function makeSlotsForSplit(split) {
  const slots = [];
  for (let i = 0; i < split.defCount; i++) {
    slots.push({
      isHuman: i === 0,
      faction: i === 0 ? 'ironbloom' : 'aurelia',
      siegeRole: 'defender',
      allianceTeam: 1,
    });
  }
  const atkFactions = ['glassbone', 'chitin', 'rustborn'];
  for (let i = 0; i < split.atkCount; i++) {
    slots.push({
      isHuman: false,
      faction: atkFactions[i % atkFactions.length],
      siegeRole: 'attacker',
      allianceTeam: 2,
    });
  }
  return slots;
}

describe('Monolith Siege Asymmetric Fortress Maps (#196)', () => {
  test('catalog isolation preserves 21 skirmish presets and surfaces monolith_siege maps via getMapsForMode', () => {
    const skirmishPresets = MAP_CATALOG.filter((m) => m.id !== 'procedural');
    expect(skirmishPresets.length).toBe(21);
    for (const id of SIEGE_IDS) {
      expect(skirmishPresets.some((m) => m.id === id)).toBe(false);
    }

    expect(SIEGE_MAPS.map((m) => m.id)).toEqual(SIEGE_IDS);
    expect(SIEGE_MAP_CATALOG.map((m) => m.id)).toEqual(SIEGE_IDS);

    for (const id of SIEGE_IDS) {
      const meta = SIEGE_MAP_BY_ID[id];
      expect(meta).toBeDefined();
      expect(MAPS[id]).toBeDefined();
      expect(meta.modeTags).toEqual(['monolith_siege']);
      expect(meta.configurablePlayers).toEqual([2, 3, 4]);
    }

    const monolithMaps = getMapsForMode('monolith_siege');
    expect(monolithMaps.slice(0, 2).map((m) => m.id)).toEqual(SIEGE_IDS);
    for (const preset of skirmishPresets) {
      expect(monolithMaps.some((m) => m.id === preset.id)).toBe(true);
    }

    const skirmMaps = getMapsForMode('skirmish');
    expect(skirmMaps.some((m) => SIEGE_IDS.includes(m.id))).toBe(false);
    const siegeProtMaps = getMapsForMode('siege_protocol');
    expect(siegeProtMaps.some((m) => SIEGE_IDS.includes(m.id))).toBe(false);
    const nomadMaps = getMapsForMode('nomadic_mcv');
    expect(nomadMaps.some((m) => SIEGE_IDS.includes(m.id))).toBe(false);
  });

  test('deterministic generation at 192x192 for both signature siege maps across splits', () => {
    for (const id of SIEGE_IDS) {
      for (const split of SPLITS) {
        const a = generateMap(id, SIEGE_MAP_SEEDS[id], {
          players: split.players,
          siegeSplit: split.siegeSplit,
        });
        const b = generateMap(id, SIEGE_MAP_SEEDS[id], {
          players: split.players,
          siegeSplit: split.siegeSplit,
        });
        expect(a.size).toBe(MAP_SIZE);
        expect(a.spawns).toEqual(b.spawns);
        expect(a.roleSpawns).toEqual(b.roleSpawns);
        expect(a.citadelBlueprint).toEqual(b.citadelBlueprint);
        expect(a.heights).toEqual(b.heights);
        expect(a.biomes).toEqual(b.biomes);
        expect(a.salvageNodes.length).toBe(b.salvageNodes.length);
        expect(a.coverFields?.length).toBe(b.coverFields?.length);
      }
    }
  });

  for (const mapId of SIEGE_IDS) {
    describe(`${mapId}`, () => {
      for (const split of SPLITS) {
        test(`passes mapAudit, auditSiegeMap, cover fairness, and roleSpawns at ${split.label}`, () => {
          const map = generateMap(mapId, undefined, {
            players: split.players,
            siegeSplit: split.siegeSplit,
          });
          const report = auditMap(map);
          const siegeReport = auditSiegeMap(map);
          const key = `${mapId}:${split.label}`;

          expect(map.siege).toBe(true);
          expect(map.spawns.length).toBe(split.players);
          expect(map.roleSpawns?.defender.length).toBe(split.defCount);
          expect(map.roleSpawns?.attacker.length).toBe(split.atkCount);
          expect(map.citadelBlueprint?.structures?.length ?? 0).toBeGreaterThanOrEqual(4);

          // Core mapAudit invariants
          expect(report.walkableConnectedSpawns, `${key} walkable spawns`).toBe(split.players);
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

          // Siege-specific audit invariants
          expect(siegeReport.hasRoleSpawns, `${key} hasRoleSpawns`).toBe(true);
          expect(siegeReport.hasCitadelBlueprint, `${key} hasCitadelBlueprint`).toBe(true);
          expect(siegeReport.citadelSpawnMinHeight, `${key} citadelSpawnMinHeight`).toBeGreaterThanOrEqual(
            SIEGE_CITADEL_HEIGHT.minHighGround
          );
          expect(siegeReport.citadelBuildableTiles, `${key} citadelBuildableTiles`).toBeGreaterThanOrEqual(700);
          expect(siegeReport.blockedDefenderApronCount, `${key} blockedDefenderApronCount`).toBe(0);
          expect(siegeReport.blockedAttackerApronCount, `${key} blockedAttackerApronCount`).toBe(0);
          expect(siegeReport.unreachableAttackerSpawnsCount, `${key} unreachableAttackerSpawns`).toBe(0);
          expect(siegeReport.multiLaneAttackerReachable, `${key} multiLaneAttackerReachable`).toBe(true);
        });

        test(`bootstraps MonolithSiegeSystem cleanly across ${split.label}`, () => {
          const map = generateMap(mapId, undefined, {
            players: split.players,
            siegeSplit: split.siegeSplit,
          });
          const sim = new Simulation(map, {
            enableAI: false,
            seed: map.seed,
            gameMode: 'monolith_siege',
            slots: makeSlotsForSplit(split),
            monolithSiegeConfig: {
              siegeDurationSec: 1200,
              citadelTier: 'standard',
              defenderResources: 'boosted',
            },
          });

          const state = sim.monolithSiege.getState();
          expect(state.defenderTeams.length).toBe(split.defCount);
          expect(state.attackerTeams.length).toBe(split.atkCount);
          expect(state.integrity.phase).toBe('intact');

          // Defender 0 Yard spawned on elevated Citadel plateau & upgraded to T2
          const def0 = state.defenderTeams[0];
          const defYard = sim.buildings.find((b) => b.team === def0 && b.type === 'yard');
          expect(defYard).toBeDefined();
          expect(defYard.yardTier).toBeGreaterThanOrEqual(2);
          const defYardHeight = map.getHeightAtWorld(defYard.x, defYard.z);
          expect(defYardHeight).toBeGreaterThanOrEqual(SIEGE_CITADEL_HEIGHT.minHighGround);

          // Attackers spawned at outer roleSpawns.attacker coordinates
          for (let ai = 0; ai < state.attackerTeams.length; ai++) {
            const atkTeam = state.attackerTeams[ai];
            const atkYard = sim.buildings.find((b) => b.team === atkTeam && b.type === 'yard');
            const expectedSpawn = map.roleSpawns.attacker[ai];
            expect(atkYard).toBeDefined();
            expect(Math.hypot(atkYard.tx - expectedSpawn.tx, atkYard.tz - expectedSpawn.tz)).toBeLessThanOrEqual(4);
          }

          // Perimeter T2 walls & gates stamped + exit aprons walkable
          const walls = sim.buildings.filter((b) => b.team === def0 && BUILDINGS[b.type]?.isWall);
          expect(walls.length).toBeGreaterThanOrEqual(12);
          for (const b of sim.buildings) {
            if (!sim.hasExitApron(b.type)) continue;
            const apron = sim.getBuildingExitApron(b.type, b.tx, b.tz);
            const anyWalkable = apron.some((t) =>
              sim.pathfinder.isTileWalkable(t.tx, t.tz, { teamAlliance: sim._getAlliance(b.team), teamId: b.team })
            );
            expect(anyWalkable, `${b.type} exit apron walkable`).toBe(true);
          }

          // Defender can path out of Citadel to every Attacker spawn
          const startTile = sim.findExitTileNearBuilding(defYard);
          expect(startTile).toBeDefined();
          const startW = map.tileToWorld(startTile.tx, startTile.tz);
          for (const atkTeam of state.attackerTeams) {
            const atkYard = sim.buildings.find((b) => b.team === atkTeam && b.type === 'yard');
            const path = sim.pathfinder.findPathWorld(startW.x, startW.z, atkYard.x, atkYard.z, {
              teamAlliance: sim._getAlliance(def0),
              teamId: def0,
              movementClass: 'ground',
            });
            expect(path.length, `${mapId}:${split.label} path to attacker ${atkTeam}`).toBeGreaterThan(0);
          }

          sim.step(SIM_DT);
          expect(sim.gameOver).toBe(false);
        });
      }
    });
  }

  test('default 4P generation (without siegeSplit) supports both 1v3 and 2v2 Simulation splits', () => {
    for (const mapId of SIEGE_IDS) {
      const map = generateMap(mapId);
      expect(map.roleSpawns?.defender.length).toBe(2);
      expect(map.roleSpawns?.attacker.length).toBe(3);

      for (const split of [SPLITS[2], SPLITS[3]]) {
        const sim = new Simulation(map, {
          enableAI: false,
          seed: map.seed,
          gameMode: 'monolith_siege',
          slots: makeSlotsForSplit(split),
        });
        const state = sim.monolithSiege.getState();
        expect(state.defenderTeams.length).toBe(split.defCount);
        expect(state.attackerTeams.length).toBe(split.atkCount);
        for (let ai = 0; ai < state.attackerTeams.length; ai++) {
          const atkYard = sim.buildings.find((b) => b.team === state.attackerTeams[ai] && b.type === 'yard');
          const expected = map.roleSpawns.attacker[ai];
          expect(Math.hypot(atkYard.tx - expected.tx, atkYard.tz - expected.tz)).toBeLessThanOrEqual(4);
        }
      }
    }
  });

  test('signature map features match architectural specifications', () => {
    // 1. monolith_citadel
    const citadel = generateMap('monolith_citadel', undefined, { players: 4, siegeSplit: '1v3' });
    const citadelReport = auditSiegeMap(citadel);
    expect(citadel.theme).toBe('voltaic_caldera');
    expect(citadelReport.bridgesCount).toBe(3);
    expect(citadelReport.fordTilesCount).toBeGreaterThanOrEqual(20);
    expect(citadelReport.salvageRelaysCount).toBeGreaterThanOrEqual(4);
    expect(citadelReport.cryoLeaksCount).toBeGreaterThanOrEqual(3);
    expect(citadelReport.techLandmarkTypes).toContain('overwatch_spire');
    expect(citadelReport.techLandmarkTypes).toContain('skydrop_pad');
    expect(citadel.initialCrystals.some((c) => c.starfire || c.variant === 3)).toBe(true);
    expect(citadel.initialCrystals.some((c) => c.variant === 2)).toBe(true);

    // 2-tier elevation check: Inner Keep (~2.48) > Outer Bailey (~1.92) >= 1.8 > staging (~0.28)
    const d0 = citadel.roleSpawns.defender[0];
    const innerH = citadel.heights[d0.tz * MAP_SIZE + d0.tx];
    const outerBaileyH = citadel.heights[(d0.tz + 28) * MAP_SIZE + d0.tx];
    const a0 = citadel.roleSpawns.attacker[0];
    const stagingH = citadel.heights[a0.tz * MAP_SIZE + a0.tx];
    expect(innerH).toBeGreaterThan(outerBaileyH + 0.3);
    expect(outerBaileyH).toBeGreaterThanOrEqual(SIEGE_CITADEL_HEIGHT.minHighGround);
    expect(stagingH).toBeLessThan(1.0);

    // 2. iron_bastion
    const bastion = generateMap('iron_bastion', undefined, { players: 4, siegeSplit: '1v3' });
    const bastionReport = auditSiegeMap(bastion);
    expect(bastion.theme).toBe('megacity');
    expect(bastionReport.bridgesCount).toBe(4);
    expect(bastionReport.tunnelsCount).toBe(2);
    expect(bastionReport.garrisonsCount).toBeGreaterThanOrEqual(4);
    expect(bastionReport.transformersCount).toBeGreaterThanOrEqual(4);

    // Verify collapsible tunnel portals actually block & restore cleanly on iron_bastion
    const bastionSim = new Simulation(bastion, {
      enableAI: false,
      seed: bastion.seed,
      gameMode: 'monolith_siege',
      slots: makeSlotsForSplit(SPLITS[3]),
    });
    expect(bastionSim.map.tunnels.length).toBe(2);
    for (const tun of bastionSim.map.tunnels) {
      const choke = bastionSim.worldMechanics.collapsibleChokes.find((c) => c.id === tun.id);
      expect(choke).toBeDefined();
      expect(choke.kind).toBe('tunnel');
      expect(bastionSim.worldMechanics.collapseChoke(choke.id)).toBe(true);
      for (const tile of choke.tiles) {
        expect(bastionSim.map.walkGrid[tile.tz * MAP_SIZE + tile.tx]).toBe(0);
      }
      expect(bastionSim.worldMechanics.clearChoke(choke.id)).toBe(true);
    }

    // Verify flooded acid canal separates western staging yards from east-ridge fortress
    const westAtk = bastion.roleSpawns.attacker[0];
    const eastDef = bastion.roleSpawns.defender[0];
    expect(westAtk.tx).toBeLessThan(50);
    expect(eastDef.tx).toBeGreaterThan(130);
    expect(bastion.heights[eastDef.tz * MAP_SIZE + eastDef.tx]).toBeGreaterThanOrEqual(
      SIEGE_CITADEL_HEIGHT.minHighGround
    );
    let seepCanalTiles = 0;
    for (let tz = 20; tz < MAP_SIZE - 20; tz++) {
      for (let tx = 70; tx < 110; tx++) {
        if (bastion.biomes[tz * MAP_SIZE + tx] === BIOME.SEEP) seepCanalTiles++;
      }
    }
    expect(seepCanalTiles).toBeGreaterThan(100);
  });

  test('Skirmish-map fallback assigns Spawn 0 to Defender with auto-stamped perimeter ring and outer spawns to Attackers', () => {
    for (const [mapId, split] of [
      ['rustbasin', SPLITS[0]],
      ['triad_foundry', SPLITS[1]],
      ['quadrant_megaplex', SPLITS[2]],
      ['quadrant_megaplex', SPLITS[3]],
    ]) {
      const map = generateMap(mapId);
      expect(map.roleSpawns).toBeUndefined();
      expect(map.citadelBlueprint).toBeUndefined();

      const sim = new Simulation(map, {
        enableAI: false,
        seed: map.seed,
        gameMode: 'monolith_siege',
        slots: makeSlotsForSplit(split),
      });

      const state = sim.monolithSiege.getState();
      const def0 = state.defenderTeams[0];
      const defYard = sim.buildings.find((b) => b.team === def0 && b.type === 'yard');
      expect(defYard).toBeDefined();
      expect(Math.hypot(defYard.tx - map.spawns[0].tx, defYard.tz - map.spawns[0].tz)).toBeLessThanOrEqual(4);

      const walls = sim.buildings.filter((b) => b.team === def0 && BUILDINGS[b.type]?.isWall);
      expect(walls.length).toBeGreaterThanOrEqual(12);

      for (let i = 0; i < state.attackerTeams.length; i++) {
        const atkTeam = state.attackerTeams[i];
        const atkYard = sim.buildings.find((b) => b.team === atkTeam && b.type === 'yard');
        const expectedSpawn = map.spawns[split.defCount + i];
        expect(atkYard).toBeDefined();
        expect(Math.hypot(atkYard.tx - expectedSpawn.tx, atkYard.tz - expectedSpawn.tz)).toBeLessThanOrEqual(4);
      }

      const siegeAudit = auditSiegeMap(map);
      expect(siegeAudit.unreachableAttackerSpawnsCount).toBe(0);
    }
  });

  test('Monolith Siege 2v1 split assigns two distinct Defender spawns and one distinct Attacker spawn without collision', () => {
    const split2v1 = { label: '2v1', players: 3, siegeSplit: '2v1', defCount: 2, atkCount: 1 };
    for (const mapId of [...SIEGE_IDS, 'triad_foundry']) {
      const map = generateMap(mapId, undefined, { players: 3, siegeSplit: '2v1' });
      const sim = new Simulation(map, {
        enableAI: false,
        seed: map.seed,
        gameMode: 'monolith_siege',
        slots: makeSlotsForSplit(split2v1),
      });
      const state = sim.monolithSiege.getState();
      expect(state.defenderTeams.length).toBe(2);
      expect(state.attackerTeams.length).toBe(1);

      const yards = [
        ...state.defenderTeams.map((t) => sim.buildings.find((b) => b.team === t && b.type === 'yard')),
        ...state.attackerTeams.map((t) => sim.buildings.find((b) => b.team === t && b.type === 'yard')),
      ];
      expect(yards.every(Boolean)).toBe(true);
      const uniqueCoords = new Set(yards.map((y) => `${y.tx},${y.tz}`));
      expect(uniqueCoords.size).toBe(3);
    }
  });
});
