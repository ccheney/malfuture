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

/** The graph of every card in the map browser and every small map in the lobby, for each number of players. Takes seconds: a build does it, see `presetCardGraphs`. */
export function makePresetCardGraphs(): Record<string, MapCardGraph> {
  const graphs: Record<string, MapCardGraph> = {};
  const add = (mapId: string, theme: string, players?: number, split?: MonolithSiegeSplit) => {
    graphs[cardGraphKey(mapId, players, split)] = makeCardGraph(mapId, theme, players, split);
  };
  for (const map of MAP_CATALOG) {
    if (map.id === 'procedural') continue;
    for (const players of getSelectableMapPlayerCounts(map) ?? [undefined]) add(map.id, map.theme, players);
  }
  for (const [maps, fewest, most] of [
    [SURVIVAL_MAPS, 1, 4],
    [NOMAD_MAPS, 2, 6],
    [SIEGE_MAPS, 2, 4],
    [GAUNTLET_MAPS, 1, 2],
  ] as const) {
    for (const map of maps) for (let players = fewest; players <= most; players++) add(map.id, map.theme, players);
  }
  for (const map of SIEGE_MAPS) for (const split of SIEGE_SPLITS) add(map.id, map.theme, map.players || 4, split);
  return graphs;
}
