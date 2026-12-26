import { clamp } from '../math.js';
import { PALETTE } from '../../assets/palette.js';
import type { WeaponDef } from '../../game/types.js';
import { visibleBridgeSurface } from './bridgeSurface.js';
import { selectionColor } from './selectionMark.js';
import type { CullBounds, RenderEntityData, RenderSimulationLike, RendererContext } from './programsAndBuffers.js';

const TAU = Math.PI * 2;

/** A selected unit or building, where it is drawn this frame. */
export interface RangeSource {
  entity: RenderEntityData;
  x: number;
  z: number;
}

interface Reach {
  x: number;
  z: number;
  min: number;
  max: number;
  inner2: number;
  outer2: number;
}

interface RangeRules {
  getNewBuildingWeapon?: (team: number, type: string) => WeaponDef | null;
  _getEffectiveRange?: (team: number, weapon: WeaponDef, attacker: object) => number;
}

/** One point lookup per arc. A disk enters every cell touched by its bounding box,
 * so no radius (including a boosted one) can miss an overlap at a cell boundary. */
class RangeGrid {
  private readonly cells = new Map<number, Reach[]>();
  private readonly buckets: Reach[][] = [];
  private readonly pool: Reach[] = [];
  readonly reaches: Reach[] = [];
  private scale = 0;

  rebuild(sim: RangeRules, sources: RangeSource[]): void {
    const list = this.reaches;
    list.length = 0;
    let largest = 1;
    for (const { entity, x, z } of sources) {
      const weapon = entity.weapon as WeaponDef | null | undefined;
      if (!weapon) continue;
      // The rule notes the nearest wall on the attacker. Keep that note off the real unit.
      const max = sim._getEffectiveRange?.(entity.team ?? 0, weapon, Object.create(entity)) ?? weapon.range;
      if (!(max > 0)) continue;
      const min = weapon.minRange ?? 0;
      const item = (this.pool[list.length] ??= { x, z, min, max, inner2: 0, outer2: 0 });
      item.x = x;
      item.z = z;
      item.max = max;
      item.min = min;
      item.inner2 = (min + 0.05) ** 2;
      item.outer2 = Math.max(0, max - 0.05) ** 2;
      largest = Math.max(largest, max);
      list.push(item);
    }
    this.scale = list.length > 8 ? 1 / largest : 0;
    if (!this.scale) return;
    this.cells.clear();
    for (const reach of list) {
      const x0 = Math.floor((reach.x - reach.max) * this.scale);
      const x1 = Math.floor((reach.x + reach.max) * this.scale);
      const z0 = Math.floor((reach.z - reach.max) * this.scale);
      const z1 = Math.floor((reach.z + reach.max) * this.scale);
      for (let z = z0; z <= z1; z++)
        for (let x = x0; x <= x1; x++) {
          const key = z * 65536 + x;
          let bucket = this.cells.get(key);
          if (!bucket) {
            bucket = this.buckets[this.cells.size] ??= [];
            bucket.length = 0;
            this.cells.set(key, bucket);
          }
          bucket.push(reach);
        }
    }
  }

  covered(self: Reach, x: number, z: number): boolean {
    const candidates = this.scale
      ? this.cells.get(Math.floor(z * this.scale) * 65536 + Math.floor(x * this.scale))
      : this.reaches;
    if (!candidates) return false;
    for (let i = 0; i < candidates.length; i++) {
      const r = candidates[i];
      if (r === self) continue;
      const dx = x - r.x,
        dz = z - r.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < r.outer2 && d2 > r.inner2) return true;
    }
    return false;
  }
}

const grids = new WeakMap<RendererContext, RangeGrid>();
// Both the midpoint visibility test and endpoint placement use the same fixed ring.
const rings: Float64Array[] = [];
function ring(count: number) {
  let points = rings[count];
  if (!points) {
    points = rings[count] = new Float64Array(count * 4 + 2);
    for (let j = 0; j <= count; j++) {
      const angle = (j / count) * TAU;
      points[j * 4] = Math.cos(angle);
      points[j * 4 + 1] = Math.sin(angle);
      if (j === count) break;
      const mid = (angle + ((j + 1) / count) * TAU) / 2;
      points[j * 4 + 2] = Math.cos(mid);
      points[j * 4 + 3] = Math.sin(mid);
    }
  }
  return points;
}

/**
 * How far the selection can shoot, with a dashed inner ring around a blind spot. A battery of one kind shares
 * one outline. A mixed army draws none, because its ranges differ and the rings would bury the units.
 * Without `bounds`, the whole outline is drawn.
 */
export function drawWeaponRanges(
  ctx: RendererContext,
  sim: RenderSimulationLike,
  sources: RangeSource[],
  bounds?: CullBounds
): void {
  if (!sources.length) return;
  const { type, team } = sources[0].entity;
  if (sources.some(({ entity }) => entity.type !== type || entity.team !== team)) return;
  const yours = team === (sim.localTeam ?? sim.playerTeam ?? 0);
  const col = yours ? PALETTE.fx.explosionCore : selectionColor(ctx, sim, team ?? 0);
  let grid = grids.get(ctx);
  if (!grid) grids.set(ctx, (grid = new RangeGrid()));
  grid.rebuild(sim as RangeRules, sources);
  const bridge = visibleBridgeSurface(sim, ctx.ignoreFog);
  const height = (x: number, z: number) => {
    const y = ctx.sampleTerrainHeight(x, z);
    return (bridge?.(x, z, y, true) ?? y) + 0.12;
  };
  const fog = sim.fog as { isWorldExplored?: (x: number, z: number) => boolean } | null | undefined;
  const known = (x: number, z: number) => ctx.ignoreFog || (fog?.isWorldExplored?.(x, z) ?? true);

  for (const reach of grid.reaches) {
    for (const r of [reach.max, reach.min]) {
      if (r <= 0) continue;
      const inner = r === reach.min;
      const count = clamp(Math.round((TAU * r) / 1.2), 32, 160);
      const pts = ring(count);
      for (let i = 0; i < count * 4; i += inner ? 8 : 4) {
        const mx = reach.x + pts[i + 2] * r;
        const mz = reach.z + pts[i + 3] * r;
        if (bounds && (mx < bounds.minX - 2 || mx > bounds.maxX + 2 || mz < bounds.minZ - 2 || mz > bounds.maxZ + 2)) {
          continue;
        }
        if (!known(mx, mz) || grid.covered(reach, mx, mz)) continue;
        const ax = reach.x + pts[i] * r;
        const az = reach.z + pts[i + 1] * r;
        const bx = reach.x + pts[i + 4] * r;
        const bz = reach.z + pts[i + 5] * r;
        const ay = height(ax, az);
        const by = height(bx, bz);
        ctx._pushGroundLine(ax, ay, az, bx, by, bz, 0.2, PALETTE.ink, 0, inner ? 0.35 : 0.5);
        ctx._pushGroundLine(ax, ay, az, bx, by, bz, 0.1, col, 0.35, inner ? 0.7 : 0.95);
      }
    }
  }
}

/** How far a building could shoot from the spot where you are about to place it. */
export function drawPlacementRange(
  ctx: RendererContext,
  sim: RenderSimulationLike,
  type: string,
  x: number,
  z: number
): void {
  const team = sim.localTeam ?? sim.playerTeam ?? 0;
  const weapon = (sim as RangeRules).getNewBuildingWeapon?.(team, type);
  if (weapon) drawWeaponRanges(ctx, sim, [{ entity: { kind: 'building', type, team, x, z, weapon }, x, z }]);
}
