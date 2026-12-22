import { Mat4, TILE_SIZE } from '../math.js';
import type { RenderableItem, RendererContext, RenderSimulationLike } from './programsAndBuffers.js';

type BuildingModel = RenderableItem['model'];
const supportedModels = new WeakMap<BuildingModel, BuildingModel>();

/**
 * Fit one recessed skirt beneath an exposed apron. Keep it on the same draw item
 * for construction tint, picking, shadows and damage, without adding a breakable
 * part to the source model. Terrain occludes the uphill faces.
 */
export function fitBuildingFoundation(
  ctx: RendererContext,
  item: RenderableItem,
  sim: RenderSimulationLike | null | undefined,
  pool: Float32Array[],
  cursor: number
): number {
  const { w, h, tx, tz } = item.entity;
  const corners = ctx.map?.cornerHeights;
  if (!corners || !w || !h || w < 2 || h < 2 || tx == null || tz == null || !item._partMats) return cursor;
  const stride = (ctx.map?.size ?? ctx.mapSize) + 1;
  let low = item.wy;
  for (let z = tz; z <= tz + h; z++) {
    for (let x = tx; x <= tx + w; x++) low = Math.min(low, corners[z * stride + x]);
  }
  const drop = item.wy - low;
  if (!(drop > 0.075)) return cursor;

  const base = item.model;
  let supported = supportedModels.get(base);
  if (!supported) {
    const organic =
      base !== ctx.modelLibrary?.features?.campaign_quarry_loader &&
      (item.entity.faction ?? sim?.teams?.[item.entity.team ?? 0]?.faction) === 'chitin';
    const parts = ctx.modelLibrary?.features?.[organic ? 'rootBed' : 'foundation']?.parts;
    if (!Array.isArray(parts) || !parts[0]?.vao) return cursor;
    supported = { ...base, parts: [...base.parts, parts[0]] };
    supportedModels.set(base, supported);
  }
  const matrix = pool[cursor] ?? (pool[cursor] = Mat4.create());
  // The footing's top remains inside the apron even at the first construction
  // frame. Its depth is independent of the building animation's vertical scale.
  Mat4.fromTRS(
    matrix,
    item.wx,
    item.wy + 0.01,
    item.wz,
    0,
    item.yaw,
    0,
    w * TILE_SIZE - 0.38,
    drop + 0.1,
    h * TILE_SIZE - 0.38
  );
  item._partMats[base.parts.length] = matrix;
  item.model = supported;
  return cursor + 1;
}
