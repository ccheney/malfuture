// Crater events have a bounded lifetime. The actual ground can keep the
// imprint of thousands of earlier shells, including pads flattened later.
// Store just the changed vertices and tiles. A fresh map is the baseline.
export interface CampaignTerrain {
  readonly vertices: readonly number[];
  readonly depths: readonly number[];
  readonly pads?: { readonly walk: readonly number[]; readonly build: readonly number[] };
}

interface Grids {
  walkGrid: Uint8Array;
  buildGrid: Uint8Array;
}
// Placement can clear blocked cells permanently, even if the building
// subsequently falls. Capture the unmodified map before either army deploys.
const pristine = new WeakMap<object, Grids>();
export function rememberCampaignGrids(map: Grids): void {
  if (!pristine.has(map)) pristine.set(map, { walkGrid: map.walkGrid.slice(), buildGrid: map.buildGrid.slice() });
}

interface Surface extends Partial<Grids> {
  baseCornerHeights: Float32Array;
  cornerHeights: Float32Array;
  craterDepth: Float32Array;
}
function hasSurface(map: unknown): map is Surface {
  const m = map as Partial<Surface> | null;
  return (
    !!m &&
    m.baseCornerHeights instanceof Float32Array &&
    m.cornerHeights instanceof Float32Array &&
    m.craterDepth instanceof Float32Array &&
    m.cornerHeights.length === m.baseCornerHeights.length
  );
}
type TerrainArray = Float32Array | Uint8Array;
function changes(data: TerrainArray, initial?: TerrainArray) {
  const edits: number[] = [];
  for (let i = 0; i < data.length; i++) {
    if (data[i] !== (initial?.[i] ?? 0)) edits.push(i, data[i]);
  }
  return edits;
}
export function captureCampaignTerrain(map: unknown): CampaignTerrain | undefined {
  if (!hasSurface(map)) return;
  const base = pristine.get(map);
  return {
    vertices: changes(map.cornerHeights, map.baseCornerHeights),
    depths: changes(map.craterDepth),
    ...(base && map.walkGrid && map.buildGrid
      ? { pads: { walk: changes(map.walkGrid, base.walkGrid), build: changes(map.buildGrid, base.buildGrid) } }
      : {}),
  };
}

function valid(edits: readonly number[], data: TerrainArray) {
  const length = data.length;
  if (!Array.isArray(edits) || edits.length % 2 !== 0 || edits.length > 2 * length) return false;
  let previous = -1;
  for (let i = 0; i < edits.length; i += 2) {
    const idx = edits[i],
      v = edits[i + 1];
    if (
      !Number.isInteger(idx) ||
      idx <= previous ||
      idx >= length ||
      (data instanceof Uint8Array && v !== 0 && v !== 1) ||
      !Number.isFinite(v) ||
      !Number.isFinite(Math.fround(v))
    )
      return false;
    previous = idx;
  }
  return true;
}
function apply(data: TerrainArray, edits: readonly number[], initial?: TerrainArray) {
  let index = 0,
    changed = false;
  for (let i = 0; i < data.length; i++) {
    const edited = edits[index] === i;
    const value = edited ? edits[index + 1] : (initial?.[i] ?? 0);
    if (edited) index += 2;
    if (data[i] !== value) {
      data[i] = value;
      changed = true;
    }
  }
  return changed;
}
export function restoreCampaignTerrain(map: unknown, surface: CampaignTerrain | undefined): boolean {
  if (
    !surface ||
    !hasSurface(map) ||
    !valid(surface.vertices, map.cornerHeights) ||
    !valid(surface.depths, map.craterDepth)
  )
    return false;
  const base = pristine.get(map);
  let changed = false;
  if (surface.pads && base && map.walkGrid && map.buildGrid) {
    if (!valid(surface.pads.walk, map.walkGrid) || !valid(surface.pads.build, map.buildGrid)) return false;
    changed = apply(map.walkGrid, surface.pads.walk, base.walkGrid);
    changed = apply(map.buildGrid, surface.pads.build, base.buildGrid) || changed;
  }
  changed = apply(map.cornerHeights, surface.vertices, map.baseCornerHeights) || changed;
  return apply(map.craterDepth, surface.depths) || changed;
}
