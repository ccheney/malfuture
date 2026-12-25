/** The GPU handles held inside a model library: finding them, and replacing them after a lost context. */
import { uploadMesh, uploadStoredMesh, type CpuMeshInput } from '../gl.js';
import { packWhenIdle, wantMesh, type StoredMesh } from '../meshStore.js';
import type { ModelEntryLike, RendererContext, RenderSimulationLike } from './programsAndBuffers.js';

interface MutableGpuHandleHolder {
  vao?: WebGLVertexArrayObject | null;
  vbo?: WebGLBuffer | null;
  ebo?: WebGLBuffer | null;
  stored?: StoredMesh;
  [key: string]: unknown;
}

/**
 * Recursively visit every mesh/part object holding GPU handles (`vao`/`vbo`/`ebo`)
 * inside a nested `ModelLibraryLike` tree, deduplicating shared references.
 */
export function walkModelLibraryGpuMeshes(root: unknown, visitor: (mesh: MutableGpuHandleHolder) => void): void {
  if (!root || typeof root !== 'object') return;
  const visited = new Set<object>();
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object' || ArrayBuffer.isView(cur)) continue;
    if (visited.has(cur)) continue;
    visited.add(cur);

    if (Array.isArray(cur)) {
      for (let i = 0; i < cur.length; i++) {
        stack.push(cur[i]);
      }
      continue;
    }

    const rec = cur as MutableGpuHandleHolder;
    if ('vao' in rec || 'vbo' in rec || 'ebo' in rec) {
      visitor(rec);
    }
    for (const val of Object.values(rec)) {
      if (val && typeof val === 'object' && !ArrayBuffer.isView(val)) {
        stack.push(val);
      }
    }
  }
}

/**
 * Upload every mesh again after a lost context. Copies of a part share one mesh, and units are drawn
 * together by the mesh they share, so all holders of an old mesh receive the same new one.
 */
export function reuploadModelMeshes(gl: WebGL2RenderingContext, root: unknown): void {
  const meshes = new Map<WebGLBuffer, ReturnType<typeof uploadMesh>>();
  walkModelLibraryGpuMeshes(root, ({ vbo, vertices, indices, stored }) => {
    if (!vbo || meshes.has(vbo)) return;
    if (stored) meshes.set(vbo, uploadStoredMesh(gl, stored));
    else if (vertices && indices) meshes.set(vbo, uploadMesh(gl, { vertices, indices } as CpuMeshInput));
  });
  walkModelLibraryGpuMeshes(root, (holder) => {
    const mesh = holder.vbo ? meshes.get(holder.vbo) : undefined;
    holder.vao = mesh?.vao ?? null;
    holder.vbo = mesh?.vbo ?? null;
    holder.ebo = mesh?.ebo ?? null;
  });
}

/** Shrink the page's own copy of these models while it has nothing else to do. */
export function packModelsWhenIdle(root: unknown): void {
  const meshes = new Set<StoredMesh>();
  walkModelLibraryGpuMeshes(root, ({ stored }) => stored && meshes.add(stored));
  packWhenIdle(meshes);
}

/**
 * Ask for the models of everything in a match, seen or not, so that a base or an army coming into view
 * does not have to upload them all in that frame.
 */
export function wantMatchModels(ctx: RendererContext, sim: RenderSimulationLike | null | undefined): void {
  if (!sim || (sim.tick ?? 0) % 10) return;
  const asked = new Set<ModelEntryLike | null>();
  const ask = (model: ModelEntryLike | null) => {
    if (asked.has(model)) return;
    asked.add(model);
    // The map's own models are in view first, so these wait behind them.
    if (Array.isArray(model?.parts)) for (const { vbo } of model.parts) wantMesh(ctx.gl, vbo, false);
  };
  const faction = (of: { team?: number; faction?: string }): string | undefined =>
    of.faction || sim.teams?.[of.team ?? -1]?.faction;
  for (const unit of sim.units ?? []) ask(ctx._getUnitModel(unit.type ?? '', faction(unit)));
  for (const building of sim.buildings ?? []) ask(ctx._getBuildingModel(building.type ?? '', faction(building)));
}
