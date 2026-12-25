import {
  GAUNTLET_MAPS,
  getSelectableMapPlayerCounts,
  MAP_CATALOG,
  NOMAD_MAPS,
  SIEGE_MAPS,
  SURVIVAL_MAPS,
} from '../game/config.js';
import { generateMap } from '../game/mapGen.js';
import type { MapData } from '../game/matchMap.js';
import type { MonolithSiegeSplit } from '../game/types.js';
import {
  extractWorldGraphDiagramData,
  resolveThemeAccentColor,
  type WorldGraphDiagramData,
} from './worldGraphDiagram.js';

/** What a lobby card draws: places, links and bases only, never the generated map itself. */
export interface MapCardGraph {
  data: WorldGraphDiagramData;
  accentColor: string;
}

const SIEGE_SPLITS: MonolithSiegeSplit[] = ['1v1', '1v2', '2v1', '2v2', '1v3'];

/** The name a card's graph is kept under. `players` is left out for a map that has only one number of them. */
export function cardGraphKey(mapId: string, players?: number, siegeSplit?: MonolithSiegeSplit): string {
  return players ? `${mapId}:${players}${siegeSplit ? `:${siegeSplit}` : ''}` : mapId;
}

export function cardGraphOf(map: Pick<MapData, 'worldGraph' | 'mapTheme'>, theme: string): MapCardGraph {
  const data = extractWorldGraphDiagramData(map);
  // A card shows no place names, and they would be in the language of whoever made the graph.
  for (const place of [...data.bases, ...data.districts]) place.name = '';
  return { data, accentColor: resolveThemeAccentColor(map.mapTheme || theme) };
}

/** Generates only as much of the map as its card needs. */
export function makeCardGraph(
  mapId: string,
  theme: string,
  players?: number,
  siegeSplit?: MonolithSiegeSplit
): MapCardGraph {
  return cardGraphOf(generateMap(mapId, undefined, { previewOnly: true, graphOnly: true, players, siegeSplit }), theme);
}

/** The graph of every card the map browser can show. Takes seconds: a build does it, see `presetCardGraphs`. */
export function makePresetCardGraphs(): Record<string, MapCardGraph> {
  const graphs: Record<string, MapCardGraph> = {};
  const add = (mapId: string, theme: string, players?: number, split?: MonolithSiegeSplit) => {
    graphs[cardGraphKey(mapId, players, split)] = makeCardGraph(mapId, theme, players, split);
  };
  for (const map of MAP_CATALOG) {
    if (map.id === 'procedural') continue;
    add(map.id, map.theme, getSelectableMapPlayerCounts(map) ? map.players : undefined);
  }
  for (const map of [...SURVIVAL_MAPS, ...NOMAD_MAPS, ...SIEGE_MAPS, ...GAUNTLET_MAPS]) {
    add(map.id, map.theme, map.players || 4);
  }
  for (const map of SIEGE_MAPS) for (const split of SIEGE_SPLITS) add(map.id, map.theme, map.players || 4, split);
  return graphs;
}
