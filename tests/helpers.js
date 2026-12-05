import { MAP_SIZE } from '../src/engine/math.js';
import { BIOME } from '../src/game/mapGen.js';
import { WAVE4_CITY_PROP_STATS } from '../src/assets/cityPropsWave4.js';
import { WAVE5_CITY_PROP_STATS } from '../src/assets/cityPropsWave5.js';
import { WAVE6_CITY_PROP_STATS } from '../src/assets/cityPropsWave6.js';
import { WAVE7_CITY_PROP_STATS } from '../src/assets/cityPropsWave7.js';

export function assertAllFinite(arr, label) {
  for (let i = 0; i < arr.length; i++) {
    if (!Number.isFinite(arr[i])) {
      throw new Error(`Non-finite value in ${label} at index ${i}: ${arr[i]}`);
    }
  }
}

export function clearSyntheticTile(sim, tx, tz) {
  const idx = tz * MAP_SIZE + tx;
  sim.map.walkGrid[idx] = 1;
  sim.map.biomes[idx] = BIOME.DIRT;
  if (sim.pathfinder?.propGrid) sim.pathfinder.propGrid[idx] = 0;
  if (sim.crystalObstructGrid) sim.crystalObstructGrid[idx] = 0;
}

export function placeNearSpawn(sim, team, type, opts = { free: true, instant: true }, preferDx = -7, preferDz = -2) {
  const sp = sim.map.spawns[team] || sim.map.spawns[0];
  if (sim.canPlaceBuilding(team, type, sp.tx + preferDx, sp.tz + preferDz)) {
    return sim.placeBuilding(team, type, sp.tx + preferDx, sp.tz + preferDz, opts);
  }
  for (let r = 2; r <= 18; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = sp.tx + dx;
        const tz = sp.tz + dz;
        if (sim.canPlaceBuilding(team, type, tx, tz)) {
          return sim.placeBuilding(team, type, tx, tz, opts);
        }
      }
    }
  }
  return null;
}

/**
 * `type:tx,tz` of every network utility site (planned before scenes, no `tap` flag). These keep the
 * tiles master gives them, so the lane clearance checks in the map tests exempt them; scene-tap sites are held
 * to it. The audit baseline caps how many network sites stand on a lane core per map.
 */
export function networkUtilitySiteKeys(map) {
  return new Set((map.utilityPlan?.sites || []).filter((s) => !s.tap).map((s) => `${s.type}:${s.tx},${s.tz}`));
}

const CORE_PROP_TYPES = [
  'treeCluster',
  'bushMoss',
  'sporeFern',
  'megaTower',
  'cyberSpire',
  'habBlock',
  'arcologyBlock',
  'megaplexBlock',
  'skylineCitadel',
  'urbanCanopyBlock',
  'pyramidZiggurat',
  'hexArcology',
  'neonShantyStack',
  'dataMonolith',
  'domeConservatory',
  'vertSignTower',
  'refinerySiloBlock',
  'cantileverPlaza',
  'commsRelayTower',
  'transitArcade',
  'industrialComplex',
  'ruinedOverpass',
  'holoBillboard',
  'neonSign',
  'pipeBridge',
  'cyberCrateCluster',
  'cyberFence',
  'streetLamp',
  'parkedCar',
  'acidIslet',
  'skyDrone',
  'rockCrag',
  'neoPagoda',
  'holoMall',
  'skybridgeTwin',
  'ramenArcade',
  'corpPyramid',
  'neonBillboardStack',
  'monorailGantry',
  'serverVault',
];

/** Every prop type the map generator may place: the core set and the Wave 4-7 registries. */
export const REGISTERED_PROP_TYPES = new Set([
  ...CORE_PROP_TYPES,
  ...Object.keys(WAVE4_CITY_PROP_STATS),
  ...Object.keys(WAVE5_CITY_PROP_STATS),
  ...Object.keys(WAVE6_CITY_PROP_STATS),
  ...Object.keys(WAVE7_CITY_PROP_STATS),
]);
