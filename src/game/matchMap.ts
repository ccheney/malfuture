import { MAPS } from './config.js';
import { resolveMapSeed, type ProceduralMapOptions } from './map/constants.js';
import { createMapObject } from './map/terrainSculpting.js';
import { generateMap } from './mapGen.js';

/** The map behind the lobby when the page opens. */
export const OPENING_MAP = 'rustbasin';

type GeneratedMap = ReturnType<typeof generateMap>;

/** A generated map without its functions, which can be kept, copied and sent between threads. */
export type MapData = Parameters<typeof createMapObject>[0];

/** The arguments of `generateMap` for a whole map. */
export type MapRequest = [
  mapId?: string,
  seed?: number | string,
  opts?: Omit<ProceduralMapOptions, 'previewOnly' | 'graphOnly'> | null,
];

/** The last few maps, as they were generated. The lobby draws them. A match changes its ground, so it plays a copy. */
const kept = new Map<string, MapData>();
const KEPT_MAPS = 4;

/** The name a map is kept under. It is the same however the map is asked for. */
export function mapKey(mapId: string = OPENING_MAP, seed?: MapRequest[1], opts?: MapRequest[2]): string {
  const { players, siegeSplit, theme, resources, urbanDensity, waterLevel, seed: optsSeed } = opts ?? {};
  const preset = mapId === 'procedural' ? undefined : MAPS[mapId];
  // A preset without a seed or a number of players has its own. It reads none of the other options.
  return JSON.stringify(
    preset
      ? [mapId, resolveMapSeed(mapId, seed), players ?? preset.players, siegeSplit]
      : [mapId, seed ?? optsSeed, players, siegeSplit, theme, resources, urbanDensity, waterLevel]
  );
}

export function keptMap(key: string): MapData | undefined {
  const data = kept.get(key);
  return data && keepMap(key, data);
}

export function keepMap(key: string, data: MapData): MapData {
  kept.delete(key);
  for (const oldest of kept.keys()) if (kept.size >= KEPT_MAPS) kept.delete(oldest);
  kept.set(key, data);
  return data;
}

export function generateMapData(...request: MapRequest): MapData {
  return dataOf(generateMap(...request));
}

/** A map to look at. Nothing may change it. */
export function lobbyMap(...request: MapRequest): MapData {
  const key = mapKey(...request);
  return keptMap(key) ?? keepMap(key, generateMapData(...request));
}

/** A map for a match to play. Copying one that is kept takes a fraction of the time. */
export function matchMap(...request: MapRequest): GeneratedMap {
  const key = mapKey(...request);
  const data = keptMap(key);
  if (data) return createMapObject(structuredClone(data));
  const map = generateMap(...request);
  keepMap(key, structuredClone(dataOf(map)));
  return map;
}

/** The functions read this map's own arrays, so a copy needs new ones. */
function dataOf(map: GeneratedMap): MapData {
  return Object.fromEntries(Object.entries(map).filter(([, value]) => typeof value !== 'function')) as never;
}
