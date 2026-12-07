/**
 * Hazard warning boards (#100): every map hazard carries a board within `HAZARD_BOARD_RADIUS`.
 *
 * Scene kits already stand a fence, pipe or warning row beside most hazards. This pass runs on match
 * maps after the prop fill and gives each hazard the sign list still leaves without a board a passable
 * chevron warning row on the nearest free tile. It draws no random numbers and runs after every other
 * placement, so no other prop moves.
 */
import { vectorToYaw } from './direction.js';
import {
  BIOME,
  DEAD_COLOR_STYLE,
  buildSortedRingOffsets,
  deriveStablePropId,
  isInsideSpawnBuildZone,
  type GameMapLike,
  type MapProp,
} from './constants.js';
import { HAZARD_BOARD_RADIUS, buildWayfindingSignList, collectMapHazards } from './wayfindingSigns.js';
import { isSolarpunkMap } from './solarpunkPools.js';

/** The passable warning row a hazard with no board gets. */
export const HAZARD_BOARD_FALLBACK_PROP = 'chevronPostRow';
/** Solarpunk passable marker placed beside any unboarded crystal terrace on Solarpunk maps. */
export const SOLARPUNK_HAZARD_BOARD_FALLBACK_PROP = 'spSolarBollardRow';
/** Tiles around an objective that stay clear (the prop fill's objective clear radius). */
const OBJECTIVE_CLEAR_RADIUS = 3;

/** Tile offsets within the board radius, nearest first, then by row and column. */
const BOARD_OFFSETS: ReadonlyArray<readonly [number, number]> = buildSortedRingOffsets(0, HAZARD_BOARD_RADIUS);

/**
 * Stand a warning row beside each hazard the wayfinding sign list leaves without a board. Open ground
 * (dirt, concrete, marsh) is tried before the roadside. Returns the rows placed.
 */
export function placeHazardWarningBoards(map: GameMapLike, usedTiles: ReadonlySet<number>): number {
  const signs = buildWayfindingSignList(map);
  const boarded = new Set<string>();
  for (const s of signs) if (s.kind === 'hazard' && s.hazardId !== undefined) boarded.add(String(s.hazardId));
  const missing = collectMapHazards(map).filter((h) => !boarded.has(h.id));
  if (missing.length === 0) return 0;

  const size = map.size;
  const occupied = new Set<number>();
  for (const p of map.props) {
    const t = map.worldToTile(p.x, p.z);
    occupied.add(t.tz * size + t.tx);
  }
  const sites = map.sceneSites || [];
  // An objective's capture disk stays clear, as in the prop fill.
  const objectiveClear = new Set<number>();
  for (const s of sites) {
    if (!s?.rule) continue;
    for (let dz = -OBJECTIVE_CLEAR_RADIUS; dz <= OBJECTIVE_CLEAR_RADIUS; dz++) {
      for (let dx = -OBJECTIVE_CLEAR_RADIUS; dx <= OBJECTIVE_CLEAR_RADIUS; dx++) {
        if (dx * dx + dz * dz > OBJECTIVE_CLEAR_RADIUS * OBJECTIVE_CLEAR_RADIUS) continue;
        objectiveClear.add((Math.round(s.tz) + dz) * size + Math.round(s.tx) + dx);
      }
    }
  }
  let placed = 0;
  for (const h of missing) {
    const htx = Math.round(h.tx);
    const htz = Math.round(h.tz);
    let pick = -1;
    for (let pass = 0; pass < 2 && pick < 0; pass++) {
      for (const [dx, dz] of BOARD_OFFSETS) {
        const tx = htx + dx;
        const tz = htz + dz;
        if (tx < 4 || tx >= size - 4 || tz < 4 || tz >= size - 4) continue;
        const idx = tz * size + tx;
        if (occupied.has(idx) || usedTiles.has(idx) || objectiveClear.has(idx)) continue;
        if (map.walkGrid[idx] !== 1 || isInsideSpawnBuildZone(tx, tz, map.spawns)) continue;
        const b = map.biomes[idx];
        const open = b === BIOME.DIRT || b === BIOME.CONCRETE || b === BIOME.MARSH;
        if (!(open || (pass === 1 && b === BIOME.ASPHALT))) continue;
        pick = idx;
        break;
      }
    }
    if (pick < 0) continue;
    const tx = pick % size;
    const tz = (pick - tx) / size;
    // The row belongs to the hazard's own site, else to the nearest site within the grounding reach.
    // A hazard no site grounds (an acid seep with no room for its kit) hands its row to the nearest
    // site, so every built prop still belongs to a scene.
    let site = sites.find((s) => s && s.hazardKind && s.anchorId !== undefined && String(s.anchorId) === h.id);
    if (!site) {
      let bestD2 = Infinity;
      for (const s of sites) {
        if (!s) continue;
        const d2 = (s.tx - h.tx) * (s.tx - h.tx) + (s.tz - h.tz) * (s.tz - h.tz);
        if (d2 < bestD2) {
          bestD2 = d2;
          site = s;
        }
      }
    }
    const solarpunk = isSolarpunkMap(map);
    const boardType = solarpunk ? SOLARPUNK_HAZARD_BOARD_FALLBACK_PROP : HAZARD_BOARD_FALLBACK_PROP;
    const stage = solarpunk
      ? site?.kitId?.startsWith('sp_hazard_')
        ? `scene_${site.kitId}`
        : 'hazard_board'
      : site
        ? `scene_${site.kitId}`
        : 'hazard_board';
    const { x, z } = map.tileToWorld(tx, tz);
    const prop: MapProp = {
      id: deriveStablePropId(stage, pick, 0),
      stage,
      type: boardType,
      x,
      y: map.getHeightAtWorld(x, z),
      z,
      yaw: vectorToYaw(htx - tx, htz - tz),
      scale: 1,
      colorStyle: site?.state === 'abandoned' ? DEAD_COLOR_STYLE : -1,
    };
    map.props.push(prop);
    if (site && stage.startsWith('scene_')) site.propIds.push(prop.id as number);
    occupied.add(pick);
    placed++;
  }
  return placed;
}
