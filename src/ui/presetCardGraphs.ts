import type { MapCardGraph } from './mapCardGraph.js';

/**
 * The graphs of the map browser's cards, ready to draw. A build fills this in with `makePresetCardGraphs`:
 * see `writeOutTables` in `vite.config.ts`. It is empty on a development server, where the page makes each graph.
 * It has a file of its own so that only a player who opens the map browser downloads it.
 */
export const presetCardGraphs: Readonly<Record<string, MapCardGraph>> = {};
