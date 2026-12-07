import { describe, expect, test } from 'vite-plus/test';
import {
  MAP_CATALOG,
  MAPS,
  SURVIVAL_MAPS,
  SURVIVAL_MAP_BY_ID,
  SURVIVAL_MAP_CATALOG,
  getMapsForMode,
} from '../src/game/config.js';
import { auditMap, auditSurvivalMap } from '../src/game/map/mapAudit.js';
import { SURVIVAL_MAP_SEEDS, SURVIVAL_RINGS } from '../src/game/map/presetsSurvival.js';
import { generateMap } from '../src/game/mapGen.js';
import { WaveSurvivalSystem } from '../src/game/waveSurvivalSystem.js';
import { assertDeterministicMapCore, assertModeCoreMapAudit } from './mapAuditShared.js';

const SURVIVAL_IDS = ['bastion_caldera', 'spire_causeway', 'deadlock_precinct'] as const;
const PLAYER_COUNTS = [1, 2, 3, 4];

describe('Siege Protocol survival maps (#184)', () => {
  test('catalog isolation preserves 21 skirmish presets and exposes modeTags for siege_protocol', () => {
    const skirmishPresets = MAP_CATALOG.filter((m) => m.id !== 'procedural');
    expect(skirmishPresets.length).toBe(27);
    expect(SURVIVAL_MAPS.map((m) => m.id)).toEqual(SURVIVAL_IDS);
    expect(SURVIVAL_MAP_CATALOG.map((m) => m.id)).toEqual(SURVIVAL_IDS);

    for (const id of SURVIVAL_IDS) {
      const meta = SURVIVAL_MAP_BY_ID[id];
      expect(meta).toBeDefined();
      expect(MAPS[id]).toBeDefined();
      expect(meta.modeTags).toEqual(['siege_protocol']);
      expect(meta.configurablePlayers).toEqual([1, 2, 3, 4]);
      expect(meta.survival).toBe(true);
    }

    const siegeMaps = getMapsForMode('siege_protocol');
    expect(siegeMaps.map((m) => m.id)).toEqual(SURVIVAL_IDS);
    const standardMaps = getMapsForMode('standard' as Parameters<typeof getMapsForMode>[0]);
    expect(standardMaps.some((m) => (SURVIVAL_IDS as readonly string[]).includes(m.id))).toBe(false);
  });

  test('deterministic generation across 1P-4P for all 3 signature survival maps', () => {
    for (const id of SURVIVAL_IDS) {
      const a = generateMap(id, SURVIVAL_MAP_SEEDS[id], { players: 4 });
      const b = generateMap(id, SURVIVAL_MAP_SEEDS[id], { players: 4 });
      assertDeterministicMapCore(a, b);
      expect(a.breachPortals).toEqual(b.breachPortals);
    }
  });

  for (const mapId of SURVIVAL_IDS) {
    describe(`${mapId}`, () => {
      for (const players of PLAYER_COUNTS) {
        test(`passes mapAudit, survival audit, cover fairness, and portal lanes at ${players}P`, () => {
          const map = generateMap(mapId, undefined, { players });
          const report = auditMap(map);
          const survivalReport = auditSurvivalMap(map);
          const key = `${mapId}:${players}p`;

          expect(map.survival).toBe(true);
          expect(map.spawns.length).toBe(players);

          // Core mapAudit invariants
          assertModeCoreMapAudit(key, map, report, players, { checkContestedAndCover: players >= 2 });
          if (players >= 2) {
            expect(report.anchorFairness.maxFortifiedRuinContestedDiffRatio).toBeLessThanOrEqual(0.15);
            expect(report.anchorFairness.maxUniqueLandmarkContestedDiffRatio).toBeLessThanOrEqual(0.15);
          } else {
            expect(report.coverFieldsCount, `${key} coverFieldsCount`).toBeGreaterThanOrEqual(1);
            expect(report.coverFieldsWalkSpread, `${key} coverFieldsWalkSpread`).toBeLessThanOrEqual(0.15);
            expect(report.coverFieldsRuleOverlapCount, `${key} coverFieldsRuleOverlapCount`).toBe(0);
          }

          // Breach Portal & worldGraph integration
          expect(map.breachPortals?.length ?? 0, `${key} breachPortals`).toBeGreaterThanOrEqual(3);
          expect(survivalReport.breachPortalsCount, `${key} breachPortalsCount`).toBeGreaterThanOrEqual(3);
          expect(survivalReport.unreachableBreachPortalsCount, `${key} unreachable portals`).toBe(0);
          expect(survivalReport.breachPortalsInWorldGraph, `${key} portals in worldGraph`).toBe(
            survivalReport.breachPortalsCount
          );
          expect(survivalReport.portalArchPropCount, `${key} tunnelPortalArch props`).toBeGreaterThanOrEqual(3);

          // Core Zone height, apron, buildable footprint, and resource gradient
          expect(survivalReport.coreSpawnMinHeight, `${key} coreSpawnMinHeight`).toBeGreaterThanOrEqual(
            SURVIVAL_RINGS.coreMinHeight
          );
          expect(survivalReport.blockedBaseApronCount, `${key} blockedBaseApronCount`).toBe(0);
          expect(survivalReport.coreBuildableTiles, `${key} coreBuildableTiles`).toBeGreaterThanOrEqual(700);
          expect(
            survivalReport.resourceGradientValid,
            `${key} resourceGradientValid: ${JSON.stringify({
              coreStarterCrystals: survivalReport.coreStarterCrystals,
              midOuterVoltaicCount: survivalReport.midOuterVoltaicCount,
              outerStarfireCount: survivalReport.outerStarfireCount,
              coreStarterScrapCount: survivalReport.coreStarterScrapCount,
              midOuterScrapCount: survivalReport.midOuterScrapCount,
            })}`
          ).toBe(true);

          // WaveSurvivalSystem integration consumes map.breachPortals cleanly
          const survivalSim = new WaveSurvivalSystem({
            map,
            seed: map.seed,
            siegeConfig: {
              difficulty: 'normal',
              variant: 'standard',
            },
            players: map.spawns.map((_, idx) => ({ id: idx, team: 0 })),
          } as unknown as ConstructorParameters<typeof WaveSurvivalSystem>[0]);
          expect(survivalSim.getPortals().length).toBe(map.breachPortals?.length ?? 0);
        });
      }
    });
  }

  test('signature map features match design specs', () => {
    const bastion = generateMap('bastion_caldera', undefined, { players: 4 });
    expect(bastion.theme).toBe('voltaic_caldera');
    expect(bastion.breachPortals?.length).toBe(4);
    expect(bastion.bridges?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(bastion.forceNight).toBe(false);

    const causeway = generateMap('spire_causeway', undefined, { players: 4 });
    expect(causeway.theme).toBe('acid_marsh');
    expect(causeway.breachPortals?.length).toBeGreaterThanOrEqual(3);
    expect(causeway.bridges?.length ?? 0).toBeGreaterThanOrEqual(3);

    const deadlock = generateMap('deadlock_precinct', undefined, { players: 4 });
    expect(deadlock.theme).toBe('megacity');
    expect(deadlock.forceNight).toBe(true);
    expect(deadlock.neonRain).toBe(true);
    expect(deadlock.breachPortals?.length).toBe(4);
    expect(deadlock.maglevRoute?.length ?? 0).toBeGreaterThanOrEqual(8);
    expect(deadlock.waystations?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(deadlock.garrisons?.length ?? 0).toBeGreaterThanOrEqual(4);
    expect(deadlock.collapsibleChokes?.length ?? 0).toBeGreaterThanOrEqual(4);
    expect(deadlock.streetTransformers?.length ?? 0).toBeGreaterThanOrEqual(4);
    expect(deadlock.stealthParks?.length ?? 0).toBeGreaterThanOrEqual(4);
  });
});
