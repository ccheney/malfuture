import { MAP_SIZE } from '../../engine/math.js';
import { updateSightMasks } from './sightMasks.js';

/** One artillery volley can touch several distant bases between draws. Keep the
 * individual map edits so each view can catch up without repainting the gap.
 * All bounds refer to current terrain. This cache contains no game state. */
const LIMIT = 256;
interface Changes {
  version: number;
  count: number;
  bounds: Uint16Array;
}
const byMap = new WeakMap<object, Changes>();

type Visit = (minTx: number, maxTx: number, minTz: number, maxTz: number) => void;

export function publishTerrainChange(
  map: { heights?: Float32Array },
  version: number,
  minTx: number,
  maxTx: number,
  minTz: number,
  maxTz: number
) {
  updateSightMasks(map.heights, MAP_SIZE, minTx, maxTx, minTz, maxTz);
  // Restoring a save or replay republishes the whole map. A view that missed
  // that revision must refresh once, even if more impacts have arrived since.
  if (minTx === 0 && minTz === 0 && maxTx === MAP_SIZE - 1 && maxTz === MAP_SIZE - 1) {
    byMap.delete(map);
    return;
  }
  let changes = byMap.get(map);
  if (!changes) {
    changes = { version: 0, count: 0, bounds: new Uint16Array(LIMIT * 4) };
    byMap.set(map, changes);
  }
  // Version jumps on replay restore invalidate any history from the old timeline.
  changes.count = changes.version + 1 === version ? Math.min(LIMIT, changes.count + 1) : 1;
  changes.version = version;
  const index = (version % LIMIT) * 4;
  const bounds = changes.bounds;
  bounds[index] = minTx;
  bounds[index + 1] = maxTx;
  bounds[index + 2] = minTz;
  bounds[index + 3] = maxTz;
}

/** False means the view must refresh from the accumulated bounds instead. */
export function visitTerrainChanges(map: object, from: number, to: number, visit: Visit): boolean {
  const changes = byMap.get(map);
  if (!changes || to !== changes.version || !(from >= to - changes.count && from < to)) return false;
  const bounds = changes.bounds;
  for (let v = from + 1; v <= to; v++) {
    const i = (v % LIMIT) * 4;
    visit(bounds[i], bounds[i + 1], bounds[i + 2], bounds[i + 3]);
  }
  return true;
}
