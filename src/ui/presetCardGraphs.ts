import type { MapCardGraph } from './mapCardGraph.js';

/**
 * The graphs of the map browser's cards and of the lobby's small maps, ready to draw. A build fills this in with
 * `makePresetCardGraphs`: see `writeOutTables` in `vite.config.ts`. It is empty on a development server, where the
 * page makes each graph. It has a file of its own so that it does not hold up the start button.
 */
export const presetCardGraphs: Readonly<Record<string, MapCardGraph>> = {};
