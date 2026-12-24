/** The prop behind each recent step of `propsVersion`, so a view can refresh that prop
 * instead of rechecking every prop on the map. This cache contains no game state. */
const LIMIT = 64;
interface Changes {
  version: number;
  count: number;
  props: object[];
}
const byMap = new WeakMap<object, Changes>();

export function publishPropChange(sim: { map: object; propsVersion: number }, prop: object): void {
  const version = ++sim.propsVersion;
  let changes = byMap.get(sim.map);
  if (!changes) {
    changes = { version: 0, count: 0, props: [] };
    byMap.set(sim.map, changes);
  }
  // A version step from anywhere else, like a restored save, could have changed any prop.
  changes.count = changes.version + 1 === version ? Math.min(LIMIT, changes.count + 1) : 1;
  changes.version = version;
  changes.props[version % LIMIT] = prop;
}

/** Null means the view must recheck every prop. */
export function propsChangedSince(map: object | null | undefined, from: number, to: number): object[] | null {
  const changes = map && byMap.get(map);
  if (!changes || to !== changes.version || !(from >= to - changes.count && from < to)) return null;
  const changed: object[] = [];
  for (let v = from + 1; v <= to; v++) changed.push(changes.props[v % LIMIT]);
  return changed;
}
