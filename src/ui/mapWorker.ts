/** Generates the maps chosen in the lobby away from the main thread. See `MapMaker`. */
import { generateMapData, mapKey, type MapRequest } from '../game/matchMap.js';
import type { MadeMap } from './mapMaker.js';

self.onmessage = ({ data: request }: MessageEvent<MapRequest>) => {
  self.postMessage({ key: mapKey(...request), data: generateMapData(...request) } satisfies MadeMap);
};
