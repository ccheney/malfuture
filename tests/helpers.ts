import { MAP_SIZE } from '../src/engine/math.js';
import { BIOME } from '../src/game/mapGen.js';
import type { Simulation } from '../src/game/simulation.js';
import { WAVE4_CITY_PROP_STATS } from '../src/assets/cityPropsWave4.js';
import { WAVE5_CITY_PROP_STATS } from '../src/assets/cityPropsWave5.js';
import { WAVE6_CITY_PROP_STATS } from '../src/assets/cityPropsWave6.js';
import { WAVE7_CITY_PROP_STATS } from '../src/assets/cityPropsWave7.js';
import { SOLARPUNK_PROP_STATS } from '../src/assets/solarpunk/index.js';

export function assertAllFinite(arr: ArrayLike<number>, label: string): void {
  for (let i = 0; i < arr.length; i++) {
    if (!Number.isFinite(arr[i])) {
      throw new Error(`Non-finite value in ${label} at index ${i}: ${arr[i]}`);
    }
  }
}

export function clearSyntheticTile(sim: Simulation, tx: number, tz: number): void {
  const idx = tz * MAP_SIZE + tx;
  sim.map.walkGrid[idx] = 1;
  sim.map.biomes[idx] = BIOME.DIRT;
  if (sim.pathfinder?.propGrid) sim.pathfinder.propGrid[idx] = 0;
  if (sim.crystalObstructGrid) sim.crystalObstructGrid[idx] = 0;
}

export function placeNearSpawn(
  sim: Simulation,
  team: number,
  type: Parameters<Simulation['placeBuilding']>[1],
  opts: Parameters<Simulation['placeBuilding']>[4] = { free: true, instant: true },
  preferDx = -7,
  preferDz = -2
) {
  const sp = sim.map.spawns[team] || sim.map.spawns[0];
  const checkOpts = { free: Boolean(opts?.free), ignoreInfluence: Boolean(opts?.ignoreInfluence) };
  if (sim.canPlaceBuilding(team, type, sp.tx + preferDx, sp.tz + preferDz, checkOpts)) {
    return sim.placeBuilding(team, type, sp.tx + preferDx, sp.tz + preferDz, opts);
  }
  for (let r = 2; r <= 18; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = sp.tx + dx;
        const tz = sp.tz + dz;
        if (sim.canPlaceBuilding(team, type, tx, tz, checkOpts)) {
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
export function networkUtilitySiteKeys(map: {
  utilityPlan?: { sites?: Array<{ tap?: boolean; type: string; tx: number; tz: number }> };
}): Set<string> {
  return new Set((map.utilityPlan?.sites || []).filter((s) => !s.tap).map((s) => `${s.type}:${s.tx},${s.tz}`));
}

export const CORE_PROP_TYPES = [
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
] as const;

/** Every prop type the map generator may place: the core set and the Wave 4-7 registries. */
export const REGISTERED_PROP_TYPES: Set<string> = new Set([
  ...CORE_PROP_TYPES,
  ...Object.keys(WAVE4_CITY_PROP_STATS),
  ...Object.keys(WAVE5_CITY_PROP_STATS),
  ...Object.keys(WAVE6_CITY_PROP_STATS),
  ...Object.keys(WAVE7_CITY_PROP_STATS),
  ...Object.keys(SOLARPUNK_PROP_STATS),
]);

/** Duration of an MPEG-1/2 Layer III file from its frame headers (skips an ID3v2 tag). */
export function mp3DurationSeconds(buf: Buffer): number {
  let o = 0;
  if (buf.length > 10 && buf.toString('latin1', 0, 3) === 'ID3') {
    o = 10 + ((buf[6] << 21) | (buf[7] << 14) | (buf[8] << 7) | buf[9]);
  }
  const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  const RATES: Record<number, number[]> = {
    3: [44100, 48000, 32000],
    2: [22050, 24000, 16000],
    0: [11025, 12000, 8000],
  };
  let samples = 0;
  let rate = 0;
  while (o + 4 <= buf.length) {
    if (buf[o] !== 0xff || (buf[o + 1] & 0xe0) !== 0xe0) {
      o++;
      continue;
    }
    const version = (buf[o + 1] >> 3) & 3;
    const brIdx = buf[o + 2] >> 4;
    const srIdx = (buf[o + 2] >> 2) & 3;
    if (version === 1 || brIdx === 0 || brIdx === 15 || srIdx === 3 || ((buf[o + 1] >> 1) & 3) !== 1) {
      o++;
      continue;
    }
    rate = RATES[version][srIdx];
    const kbps = (version === 3 ? BITRATES_V1 : BITRATES_V2)[brIdx];
    const perFrame = version === 3 ? 1152 : 576;
    const len = Math.floor(((perFrame / 8) * kbps * 1000) / rate) + ((buf[o + 2] >> 1) & 1);
    samples += perFrame;
    o += len;
  }
  return rate ? samples / rate : 0;
}
