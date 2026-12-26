/** Split a building's authored geometry into rigid assemblies. Flat shading gives
 * every triangle its own vertices, so weld by position only for connectivity.
 * The draw buffers still use every original vertex, normal, UV and material. */
import { bindMeshVertices, VERTEX_STRIDE_FLOATS as STRIDE } from '../gl.js';
import { meshData, type MeshData } from '../meshStore.js';
import type { MeshBounds, ModelPartLike, RendererContext } from './programsAndBuffers.js';

interface Island extends MeshBounds {
  triangles: number[];
  x: number;
  y: number;
  z: number;
  mass: number;
}
export interface MeshSection {
  model: { parts: ModelPartLike[] };
  x: number;
  y: number;
  z: number;
  mass: number;
  anchored: boolean;
  pad: boolean;
}

function emptyIsland(): Island {
  return {
    triangles: [],
    minX: Infinity,
    minY: Infinity,
    minZ: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
    maxZ: -Infinity,
    x: 0,
    y: 0,
    z: 0,
    mass: 0,
  };
}
function finish(b: Island): void {
  b.x = (b.minX + b.maxX) / 2;
  b.y = (b.minY + b.maxY) / 2;
  b.z = (b.minZ + b.maxZ) / 2;
  const w = b.maxX - b.minX,
    h = b.maxY - b.minY,
    d = b.maxZ - b.minZ;
  b.mass = w * d + (w + d) * h;
}
function collect(b: Island, { vertices: verts, indices: ids }: MeshData, tri: number): void {
  for (let v = tri; v < tri + 3; v++) {
    const idx = ids[v];
    b.triangles.push(idx);
    const offset = idx * STRIDE;
    const x = verts[offset],
      y = verts[offset + 1],
      z = verts[offset + 2];
    b.minX = Math.min(x, b.minX);
    b.minY = Math.min(y, b.minY);
    b.minZ = Math.min(z, b.minZ);
    b.maxX = Math.max(x, b.maxX);
    b.maxY = Math.max(y, b.maxY);
    b.maxZ = Math.max(z, b.maxZ);
  }
}

export function partitionPart(part: ModelPartLike): Island[] {
  const { vertices: verts, indices } = meshData(part);
  if (!verts || !indices?.length) return [];
  const mesh = { vertices: verts, indices };
  // Dishes, turbines, cranes, doors and other animated parts leave as complete mechanisms.
  const split = part.role === 'body' || !part.role || part.role.startsWith('tier') || part.role.startsWith('onlyTier');
  if (!split) {
    const b = emptyIsland();
    for (let i = 0; i < indices.length; i += 3) collect(b, mesh, i);
    finish(b);
    return [b];
  }
  const roots = new Int32Array(indices.length / 3);
  const welded = new Map<number, number>();
  function root(id: number): number {
    while (roots[id] !== id) {
      roots[id] = roots[roots[id]];
      id = roots[id];
    }
    return id;
  }
  for (let tri = 0; tri < roots.length; tri++) {
    roots[tri] = tri;
    for (let j = 0; j < 3; j++) {
      const offset = indices[tri * 3 + j] * STRIDE;
      // One millimetre precision, packed into exact integer keys.
      const key =
        (Math.round(verts[offset] * 1000) * 131072 + Math.round(verts[offset + 1] * 1000)) * 131072 +
        Math.round(verts[offset + 2] * 1000);
      const other = welded.get(key);
      if (other === undefined) welded.set(key, tri);
      else roots[root(tri)] = root(other);
    }
  }
  const parts = new Map<number, Island>();
  for (let i = 0; i < roots.length; i++) {
    const id = root(i);
    let b = parts.get(id);
    if (!b) {
      b = emptyIsland();
      parts.set(id, b);
    }
    collect(b, mesh, i * 3);
  }
  const sorted = Array.from(parts.values());
  for (const b of sorted) finish(b);
  sorted.sort((a, b) => b.mass - a.mass);
  // Keep signs, window frames and trim on a nearby large piece.
  const groups = sorted.slice(0, Math.min(10, Math.ceil(1.6 * Math.sqrt(sorted.length))));
  for (let i = groups.length; i < sorted.length; i++) {
    const small = sorted[i];
    let best = groups[0],
      nearest = Infinity;
    for (const b of groups) {
      const dx = Math.max(0, small.x - b.maxX, b.minX - small.x);
      const dy = Math.max(0, small.y - b.maxY, b.minY - small.y);
      const dz = Math.max(0, small.z - b.maxZ, b.minZ - small.z);
      const score =
        dx * dx + dy * dy + dz * dz + 0.055 * ((small.x - b.x) ** 2 + (small.y - b.y) ** 2 + (small.z - b.z) ** 2);
      if (score < nearest) {
        nearest = score;
        best = b;
      }
    }
    for (const vertex of small.triangles) best.triangles.push(vertex);
  }
  return groups;
}

const sectionsByModel = new WeakMap<RendererContext, Map<ModelPartLike, MeshSection[]>>();

// Split only the index stream once on first use. Identical structures then
// share the vertex buffer and instance the same pieces in both render passes.
export function meshSections(ctx: RendererContext, part: ModelPartLike): MeshSection[] {
  let map = sectionsByModel.get(ctx);
  if (!map) {
    map = new Map();
    sectionsByModel.set(ctx, map);
  }
  const cached = map.get(part);
  if (cached) return cached;
  const sections: MeshSection[] = [];
  const groups = partitionPart(part);
  const gl = ctx.gl;
  for (const b of groups) {
    let mesh = part;
    if (groups.length > 1 && part.vbo && gl) {
      const vao = gl.createVertexArray();
      const ebo = gl.createBuffer();
      gl.bindVertexArray(vao);
      bindMeshVertices(gl, part.vbo);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
      const short = b.triangles.every((i) => i < 65535);
      gl.bufferData(
        gl.ELEMENT_ARRAY_BUFFER,
        short ? new Uint16Array(b.triangles) : new Uint32Array(b.triangles),
        gl.STATIC_DRAW
      );
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      mesh = {
        vao,
        vbo: part.vbo,
        ebo,
        indexCount: b.triangles.length,
        indexType: short ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT,
      };
    }
    const anchored =
      part.role === 'body' &&
      (b.maxY < 0.32 || Math.min(b.maxX - b.minX, b.maxZ - b.minZ) > 3.1 || b.maxY - b.minY > 5.3);
    sections.push({
      model: { parts: [mesh] },
      x: b.x,
      y: b.y,
      z: b.z,
      mass: b.mass,
      anchored,
      pad: part.role === 'body' && b.maxY < 0.32,
    });
  }
  map.set(part, sections);
  return sections;
}

export function disposeMeshSections(ctx: RendererContext, freeGpu: boolean): void {
  const map = sectionsByModel.get(ctx);
  if (!map) return;
  if (freeGpu && ctx.gl && !ctx.gl.isContextLost?.()) {
    for (const [source, sections] of map) {
      for (const section of sections) {
        const mesh = section.model.parts[0];
        if (mesh === source) continue;
        if (mesh.vao) ctx.gl.deleteVertexArray(mesh.vao);
        if (mesh.ebo) ctx.gl.deleteBuffer(mesh.ebo);
      }
    }
  }
  sectionsByModel.delete(ctx);
}
