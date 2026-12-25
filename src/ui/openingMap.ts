import { earlyWorker, workAhead } from '../engine/workAhead.js';
import { keepMap, mapKey, OPENING_MAP, type MapData } from '../game/matchMap.js';

/** Make the map behind the lobby in a worker, for `matchMap` to copy. Without one, `matchMap` makes it. */
export function makeOpeningMapAhead(): () => Promise<void> {
  const made = workAhead<MapData>(
    () =>
      earlyWorker('openingMapWorker') ??
      new Worker(new URL('./openingMapWorker.ts', import.meta.url), { type: 'module' })
  );
  return async () => {
    const map = await made();
    if (map) keepMap(mapKey(OPENING_MAP), map);
  };
}
