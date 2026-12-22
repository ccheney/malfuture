import { softScenery } from '../../assets/environment/catalog.js';
import { clamp, TILE_SIZE } from '../math.js';
import type { CameraLike, PropBatch, RendererContext, RenderUiStateLike } from './programsAndBuffers.js';
import {
  indexCampaignCutaways,
  releaseCampaignCutaways,
  updateCampaignCutaways,
  type CoverItem,
} from './campaignCutaways.js';
import { BUILDINGS } from '../../game/config.js';

interface Plant {
  batch: PropBatch;
  array: Float32Array;
  offset: number;
  base: number;
  cell: number;
  tree: boolean;
  target: number;
  seen: number;
}

// Only the renderer owns these plants. Their per-instance matrices are
// cleared under visible structures and visibly part for a passing unit.
interface CoverState {
  cells: (Plant | undefined)[];
  touched: Plant[];
  all: Plant[];
  version: number;
  frame: number;
}
const byRenderer = new WeakMap<object, CoverState>();
export function indexGroundCover(ctx: RendererContext) {
  indexCampaignCutaways(ctx);
  const { mapSize: n } = ctx;
  const cells: (Plant | undefined)[] = new Array(n * n),
    all: Plant[] = [];
  for (const batch of ctx._propBatches) {
    if (!softScenery.has(batch.type)) continue;
    for (const chunk of batch.chunks)
      for (let i = 0; i < chunk.props.length; i++) {
        const p = chunk.props[i],
          cell = Math.floor((p.z ?? 0) / TILE_SIZE) * n + Math.floor((p.x ?? 0) / TILE_SIZE);
        const offset = i * 8 + 3;
        const plant = {
          batch,
          array: chunk.data,
          offset,
          base: chunk.data[offset],
          cell,
          tree: p.stage === 'woodland',
          target: 1,
          seen: 0,
        };
        cells[cell] = plant;
        all.push(plant);
      }
  }
  if (all.length) byRenderer.set(ctx, { cells, touched: [], all, version: -1, frame: 0 });
  else byRenderer.delete(ctx);
}
export function releaseGroundCover(ctx: RendererContext) {
  releaseCampaignCutaways(ctx);
  byRenderer.delete(ctx);
}

function coverAmount(plant: Plant, amount: number) {
  // Negative palette indices are unstyled. Fade the full-sized canopy in
  // quantized ink steps for moving actors. Buildings remove the entire plant.
  const full = plant.tree && amount > 0;
  const material = full ? -1 - Math.round(16 * (1 - amount)) / 16 : -1;
  const next = Math.fround(plant.base * (full ? 1 : amount));
  if (plant.array[plant.offset] === next && plant.array[plant.offset + 3] === material) return;
  plant.array[plant.offset + 3] = material;
  plant.array[plant.offset] = next;
  plant.batch._dirty = true;
}
export function updateGroundCover(
  ctx: RendererContext,
  drawList: readonly CoverItem[],
  ui: RenderUiStateLike | null | undefined,
  terrainVersion = 0,
  camera?: CameraLike
) {
  updateCampaignCutaways(ctx, drawList, camera);
  const state = byRenderer.get(ctx);
  if (!state) return;
  const { cells, touched, all } = state,
    n = ctx.mapSize;
  const frame = ++state.frame;
  const depths = ctx.map?.craterDepth;
  if (depths && terrainVersion !== state.version) {
    for (const p of all) {
      const buried = depths[p.cell] > 0.018;
      if (buried) coverAmount(p, 0);
      else if (!p.array[p.offset]) coverAmount(p, 1);
    }
    state.version = terrainVersion;
  }
  const cover = (x: number, z: number, w: number, d: number, ground: boolean) => {
    const x0 = clamp(Math.floor((x - w) / TILE_SIZE), 0, n - 1),
      x1 = clamp(Math.floor((x + w) / TILE_SIZE), 0, n - 1);
    const z0 = clamp(Math.floor((z - d) / TILE_SIZE), 0, n - 1),
      z1 = clamp(Math.floor((z + d) / TILE_SIZE), 0, n - 1);
    for (let tz = z0; tz <= z1; tz++)
      for (let tx = x0; tx <= x1; tx++) {
        const p = cells[tz * n + tx];
        if (!p || (depths?.[p.cell] ?? 0) > 0.018) continue;
        const dx = p.array[p.offset - 3] - x,
          dz = p.array[p.offset - 1] - z;
        const factor = ground
          ? 0
          : clamp((dx * dx + dz * dz - (p.tree ? 2.2 : 0.6)) / (p.tree ? 7.2 : 2.1), p.tree ? 0.13 : 0, 1);
        if (factor === 1) continue;
        if (p.seen !== frame) {
          if (p.seen === 0) touched.push(p);
          p.seen = frame;
          p.target = factor;
        } else p.target = Math.min(p.target, factor);
      }
  };
  for (const item of drawList) {
    const e = item.entity;
    if ((!item.inCamera && !item.inShadow) || e.flying) continue;
    // Swarm poses and rockets also carry a team color. Only units on the
    // ground should part vegetation as they pass over a tile.
    if (item.isBuilding)
      cover(item.wx, item.wz, (e.w ?? 2) * 0.5 * TILE_SIZE + 0.42, (e.h ?? 2) * 0.5 * TILE_SIZE + 0.42, true);
    else if (item.inCamera && e.kind === 'unit') cover(item.wx, item.wz, 3.12, 3.12, false);
  }
  const ghost = ui?.placement;
  if (ghost?.tx !== undefined && ghost.tz !== undefined) {
    const def = BUILDINGS[ghost.type];
    const w = ghost.w ?? def?.w ?? 2,
      h = ghost.h ?? def?.h ?? 2;
    cover((ghost.tx + 0.5 * w) * TILE_SIZE, (ghost.tz + 0.5 * h) * TILE_SIZE, w + 0.73, h + 0.73, true);
  }
  // Compare once per root after combining every overlap. A stationary
  // vehicle or building does not trigger further GPU uploads.
  let kept = 0;
  for (const p of touched) {
    const active = p.seen === frame;
    const target = (depths?.[p.cell] ?? 0) > 0.018 ? 0 : active ? p.target : 1;
    coverAmount(p, target);
    if (active) touched[kept++] = p;
    else p.seen = 0;
  }
  touched.length = kept;
}
