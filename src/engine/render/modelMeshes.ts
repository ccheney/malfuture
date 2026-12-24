/** The GPU handles held inside a model library: finding them, and replacing them after a lost context. */
import { uploadMesh, type CpuMeshInput } from '../gl.js';
import { hasMeshEdges } from '../meshEdges.js';

interface MutableGpuHandleHolder {
  vao?: WebGLVertexArrayObject | null;
  vbo?: WebGLBuffer | null;
  ebo?: WebGLBuffer | null;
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
  walkModelLibraryGpuMeshes(root, ({ vbo, vertices, indices }) => {
    if (!vbo || !vertices || !indices || meshes.has(vbo)) return;
    meshes.set(vbo, uploadMesh(gl, { vertices, indices } as CpuMeshInput, { edges: hasMeshEdges(vbo) }));
  });
  walkModelLibraryGpuMeshes(root, (holder) => {
    const mesh = holder.vbo ? meshes.get(holder.vbo) : undefined;
    holder.vao = mesh?.vao ?? null;
    holder.vbo = mesh?.vbo ?? null;
    holder.ebo = mesh?.ebo ?? null;
  });
}
