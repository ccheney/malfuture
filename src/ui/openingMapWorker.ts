/** Makes the map behind the lobby while the rest of the page is still loading. See `makeOpeningMapAhead`. */
import { WORK_STARTED } from '../engine/workAhead.js';
import { generateMapData, OPENING_MAP } from '../game/matchMap.js';

self.postMessage(WORK_STARTED);
self.postMessage(generateMapData(OPENING_MAP));
